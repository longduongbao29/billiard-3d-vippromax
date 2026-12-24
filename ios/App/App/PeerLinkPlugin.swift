import Capacitor
import Foundation
import Network
import UIKit

/// Full-screen web view that knows the two-player link.
class GameViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PeerLinkPlugin())
        webView?.scrollView.bounces = false
        webView?.scrollView.contentInsetAdjustmentBehavior = .never
        UIApplication.shared.isIdleTimerDisabled = true
    }
    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
}

/// Lines of text between two devices over Wi-Fi, the same wire as electron-link.js and PeerLinkPlugin.java
/// (docs/CONTRACT.md, Round 8). iOS gives broadcasts only to apps with a special entitlement, so an iPhone sends its
/// beacon to every address of its /24 one by one, and hears the other hosts because they do the same.
@objc(PeerLinkPlugin)
class PeerLinkPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PeerLinkPlugin"
    let jsName = "PeerLink"
    let pluginMethods: [CAPPluginMethod] = ["caps", "host", "scan", "stop", "connect", "send", "disconnect"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }

    private static let tcpPort: UInt16 = 47821
    private static let udpPort: UInt16 = 47820
    private static let maxLine = 65536
    private static let maxQueued = 1 << 20
    private static let maxPeers = 32

    private final class Conn {
        let nw: NWConnection
        var buffer = Data()
        var queued = 0
        init(_ nw: NWConnection) { self.nw = nw }
    }
    private struct Peer { var name: String; var address: String; var port: Int; var seen: Date }

    /// Everything below is touched on this queue only.
    private let q = DispatchQueue(label: "peerlink")
    private var conn: Conn?
    private var pending: (conn: Conn, call: CAPPluginCall)?
    private var listener: NWListener?
    private var beacon: DispatchSourceTimer?
    private var beaconSocket: Int32 = -1
    private var scanSource: DispatchSourceRead?
    private var scanTimer: DispatchSourceTimer?
    private var peers: [String: Peer] = [:]

    // MARK: - methods

    @objc func caps(_ call: CAPPluginCall) {
        call.resolve(["wifi": true, "bluetooth": false, "deviceName": UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "iPhone"])
    }

    @objc func host(_ call: CAPPluginCall) {
        guard wifi(call) else { return }
        let name = String((call.getString("name") ?? "").prefix(20))
        q.async {
            self.stopAll()
            guard !Self.networks().isEmpty else { return call.reject("not connected to any network", "no-network") }
            self.listen(call, name, port: Self.tcpPort)
        }
    }

    @objc func scan(_ call: CAPPluginCall) {
        guard wifi(call) else { return }
        q.async {
            self.stopAll()
            self.startScan(call)
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        q.async { self.stopAll(); call.resolve() }
    }

    @objc func connect(_ call: CAPPluginCall) {
        guard wifi(call) else { return }
        let address = call.getString("address") ?? ""
        let port = call.getInt("port") ?? 0
        guard let ip = IPv4Address(address), ip.rawValue[0] != 0, ip.rawValue[0] < 224,
              (1...65535).contains(port), let p = NWEndpoint.Port(rawValue: UInt16(port)) else {
            return call.reject("not a device address", "failed")
        }
        q.async {
            guard self.conn == nil else { return call.reject("already connected", "failed") }
            self.endPending("failed", "connect was cancelled")
            let c = Conn(NWConnection(host: .ipv4(ip), port: p, using: Self.tcp()))
            self.pending = (c, call)
            c.nw.stateUpdateHandler = { [weak self] state in
                guard let self = self, self.pending?.conn === c else { return }
                switch state {
                case .ready:
                    self.pending = nil
                    self.adopt(c)
                    call.resolve()
                // "waiting" is where a refused connection ends up too; iOS would silently try again for ever
                case .waiting(let e):
                    // the question about the local network is still open: the timeout below decides
                    if Self.code(e) != "permission" { self.endPending(Self.code(e), e.localizedDescription) }
                case .failed(let e): self.endPending(Self.code(e), e.localizedDescription)
                default: break
                }
            }
            c.nw.start(queue: self.q)
            self.q.asyncAfter(deadline: .now() + 6) { [weak self] in
                if self?.pending?.conn === c { self?.endPending("timeout", "the other device did not answer") }
            }
        }
    }

    @objc func send(_ call: CAPPluginCall) {
        guard let line = call.getString("line"), !line.contains("\n"), line.utf8.count <= Self.maxLine else {
            return call.reject("bad line", "failed")
        }
        q.async {
            guard let c = self.conn else { return call.reject("not connected", "failed") }
            let data = Data((line + "\n").utf8)
            c.queued += data.count
            c.nw.send(content: data, completion: .contentProcessed { [weak self] error in
                c.queued -= data.count
                if error != nil { self?.finish(c, "lost") }
            })
            if c.queued > Self.maxQueued { self.finish(c, "lost") }
            call.resolve()
        }
    }

    @objc func disconnect(_ call: CAPPluginCall) {
        q.async {
            self.endPending("failed", "connect was cancelled")
            if let c = self.conn { self.finish(c, "left") }
            call.resolve()
        }
    }

    // MARK: - connection

    private static func tcp() -> NWParameters {
        let o = NWProtocolTCP.Options()
        o.noDelay = true
        let p = NWParameters(tls: nil, tcp: o)
        (p.defaultProtocolStack.internetProtocol as? NWProtocolIP.Options)?.version = .v4
        p.prohibitedInterfaceTypes = [.cellular]
        return p
    }

    private func endPending(_ code: String, _ message: String) {
        guard let p = pending else { return }
        pending = nil
        p.conn.nw.cancel()
        p.call.reject(message, code)
    }

    private func adopt(_ c: Conn) {
        conn = c
        c.nw.stateUpdateHandler = { [weak self] state in
            switch state {
            case .failed, .cancelled: self?.finish(c, "lost")
            default: break
            }
        }
        notifyListeners("connected", data: [:])
        receive(c)
    }

    private func receive(_ c: Conn) {
        c.nw.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, done, error in
            guard let self = self, self.conn === c else { return }
            if let data = data { c.buffer.append(data) }
            while let nl = c.buffer.firstIndex(of: 10) {
                let raw = c.buffer[c.buffer.startIndex..<nl]
                if raw.count > Self.maxLine { return self.finish(c, "error") }
                var line = String(decoding: raw, as: UTF8.self)
                if line.hasSuffix("\r") { line.removeLast() }
                c.buffer = Data(c.buffer[c.buffer.index(after: nl)...])
                self.notifyListeners("line", data: ["line": line])
            }
            if c.buffer.count > Self.maxLine { return self.finish(c, "error") }
            if done || error != nil { return self.finish(c, "lost") }
            self.receive(c)
        }
    }

    private func finish(_ c: Conn, _ reason: String) {
        guard conn === c else { return }
        conn = nil
        if reason == "left" {
            // what is queued (the 'bye') still goes out, then the line is closed
            c.nw.send(content: nil, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { _ in })
            q.asyncAfter(deadline: .now() + 1) { c.nw.cancel() }
        } else {
            c.nw.cancel()
        }
        notifyListeners("closed", data: ["reason": reason])
    }

    // MARK: - room

    private func listen(_ call: CAPPluginCall, _ name: String, port: UInt16) {
        let l: NWListener
        let params = Self.tcp()
        params.allowLocalEndpointReuse = true // the port of the last match may still be closing
        do { l = try NWListener(using: params, on: port == 0 ? .any : NWEndpoint.Port(rawValue: port)!) } catch {
            return call.reject(error.localizedDescription, "failed")
        }
        listener = l
        var answered = false
        l.newConnectionHandler = { [weak self] nw in
            guard let self = self, self.listener === l, self.conn == nil, self.pending == nil else { return nw.cancel() } // one peer only
            let c = Conn(nw)
            nw.start(queue: self.q)
            self.adopt(c)
        }
        l.stateUpdateHandler = { [weak self] state in
            guard let self = self else { return }
            switch state {
            case .ready:
                guard !answered, self.listener === l, let p = l.port?.rawValue else { return }
                answered = true
                self.startBeacon(name, port: Int(p))
                call.resolve(["addresses": Self.networks(), "port": Int(p)])
            case .failed(let e), .waiting(let e):
                if case .waiting = state, answered { return } // the network went away and may come back
                l.cancel()
                guard self.listener === l else { return }
                self.listener = nil
                if answered {
                    self.stopAll()
                    self.notifyListeners("error", data: ["code": Self.code(e), "message": e.localizedDescription])
                } else if port != 0 { // taken by another app: any free port will do
                    answered = true
                    self.listen(call, name, port: 0)
                } else {
                    answered = true
                    call.reject(e.localizedDescription, Self.code(e))
                }
            case .cancelled:
                if !answered { answered = true; call.reject("hosting was cancelled", "failed") }
            default: break
            }
        }
        l.start(queue: q)
    }

    private func startBeacon(_ name: String, port: Int) {
        let id = UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(16).lowercased()
        guard let msg = try? JSONSerialization.data(withJSONObject: ["app": "billiard-trainer", "v": 1, "id": id, "name": name, "port": port]) else { return }
        beaconSocket = socket(AF_INET, SOCK_DGRAM, 0)
        let fd = beaconSocket
        guard fd >= 0 else { return }
        _ = fcntl(fd, F_SETFL, O_NONBLOCK)
        let t = DispatchSource.makeTimerSource(queue: q)
        t.schedule(deadline: .now(), repeating: 2)
        t.setEventHandler { [weak self] in
            guard let self = self, self.conn == nil else { return } // a busy room is not advertised
            for own in Self.networks() {
                let base = own.split(separator: ".").dropLast().joined(separator: ".")
                for n in 1...254 where "\(base).\(n)" != own { Self.sendTo(fd, "\(base).\(n)", msg) }
            }
        }
        t.setCancelHandler { close(fd) }
        beacon = t
        t.resume()
    }

    private static func sendTo(_ fd: Int32, _ address: String, _ data: Data) {
        var a = sockaddr_in()
        a.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        a.sin_family = sa_family_t(AF_INET)
        a.sin_port = udpPort.bigEndian
        guard inet_pton(AF_INET, address, &a.sin_addr) == 1 else { return }
        data.withUnsafeBytes { bytes in
            withUnsafePointer(to: &a) {
                $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                    _ = sendto(fd, bytes.baseAddress, data.count, 0, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
                }
            }
        }
    }

    // MARK: - search

    private func startScan(_ call: CAPPluginCall) {
        let fd = socket(AF_INET, SOCK_DGRAM, 0)
        guard fd >= 0 else { return call.reject("no socket", "failed") }
        var on: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, socklen_t(MemoryLayout<Int32>.size))
        _ = fcntl(fd, F_SETFL, O_NONBLOCK)
        var a = sockaddr_in()
        a.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        a.sin_family = sa_family_t(AF_INET)
        a.sin_port = Self.udpPort.bigEndian
        a.sin_addr.s_addr = INADDR_ANY
        let bound = withUnsafePointer(to: &a) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
        }
        guard bound == 0 else { close(fd); return call.reject("port is taken", "failed") }
        // iOS asks for the local network at the first packet that leaves, not at the first one that arrives
        for own in Self.networks() {
            Self.sendTo(fd, own.split(separator: ".").dropLast().joined(separator: ".") + ".1", Data("{}".utf8))
        }
        let source = DispatchSource.makeReadSource(fileDescriptor: fd, queue: q)
        source.setEventHandler { [weak self] in
            var buf = [UInt8](repeating: 0, count: 1025)
            var from = sockaddr_in()
            var size = socklen_t(MemoryLayout<sockaddr_in>.size)
            let n = withUnsafeMutablePointer(to: &from) {
                $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { recvfrom(fd, &buf, buf.count, 0, $0, &size) }
            }
            guard n > 0, n <= 1024 else { return }
            var text = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
            inet_ntop(AF_INET, &from.sin_addr, &text, socklen_t(INET_ADDRSTRLEN))
            self?.heard(Data(buf[0..<n]), String(cString: text))
        }
        source.setCancelHandler { close(fd) }
        scanSource = source
        source.resume()
        let t = DispatchSource.makeTimerSource(queue: q)
        t.schedule(deadline: .now() + 0.5, repeating: 0.5)
        t.setEventHandler { [weak self] in
            guard let self = self else { return }
            for (id, p) in self.peers where Date().timeIntervalSince(p.seen) > 8 {
                self.peers[id] = nil
                self.notifyListeners("lost", data: ["id": id])
            }
        }
        scanTimer = t
        t.resume()
        call.resolve()
    }

    private func heard(_ data: Data, _ address: String) {
        guard scanSource != nil, let m = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              m["app"] as? String == "billiard-trainer", m["v"] as? Int == 1,
              let id = m["id"] as? String, !id.isEmpty, id.count <= 64,
              let full = m["name"] as? String, let port = m["port"] as? Int, (1...65535).contains(port) else { return }
        let name = String(full.prefix(20))
        let old = peers[id]
        if let old = old, old.address != address { return } // heard on several addresses: keep the first
        if old == nil && peers.count >= Self.maxPeers { return }
        peers[id] = Peer(name: name, address: address, port: port, seen: Date())
        if old == nil || old!.name != name || old!.port != port {
            notifyListeners("found", data: ["kind": "wifi", "id": id, "name": name, "address": address, "port": port])
        }
    }

    // MARK: - helpers

    private func stopAll() {
        listener?.cancel(); listener = nil
        beacon?.cancel(); beacon = nil
        scanSource?.cancel(); scanSource = nil
        scanTimer?.cancel(); scanTimer = nil
        peers = [:]
    }

    private func wifi(_ call: CAPPluginCall) -> Bool {
        if call.getString("kind") == "wifi" { return true }
        call.reject("only Wi-Fi is available on this device", "failed")
        return false
    }

    private static func code(_ e: NWError) -> String {
        switch e {
        case .posix(let p):
            switch p {
            case .ECONNREFUSED: return "refused"
            case .ETIMEDOUT: return "timeout"
            case .ENETUNREACH, .EHOSTUNREACH, .ENETDOWN, .EADDRNOTAVAIL: return "no-network"
            case .EACCES, .EPERM: return "permission"
            default: return "failed"
            }
        case .dns(let d): return d == -65570 ? "permission" : "failed" // kDNSServiceErr_PolicyDenied
        default: return "failed"
        }
    }

    /// Own IPv4 addresses on Wi-Fi, a cable or the hotspot of this phone; no mobile data, no VPN.
    private static func networks() -> [String] {
        var out: [String] = []
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0 else { return out }
        defer { freeifaddrs(list) }
        var p = list
        while let i = p {
            defer { p = i.pointee.ifa_next }
            let name = String(cString: i.pointee.ifa_name)
            guard let sa = i.pointee.ifa_addr, sa.pointee.sa_family == sa_family_t(AF_INET),
                  name.hasPrefix("en") || name.hasPrefix("bridge") else { continue }
            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            guard getnameinfo(sa, socklen_t(sa.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 else { continue }
            let address = String(cString: host)
            if !address.hasPrefix("169.254.") { out.append(address) }
        }
        return out
    }
}
