package com.billiardtrainer.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothClass;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothServerSocket;
import android.bluetooth.BluetoothSocket;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.provider.Settings;

import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.NoRouteToHostException;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * Moves lines of text between two devices: TCP on the local network (with a UDP beacon to find rooms) or Bluetooth RFCOMM.
 * The Wi-Fi half speaks exactly what electron-link.js speaks, so a phone can play a PC. See docs/CONTRACT.md, Round 8.
 * State is guarded by `this`; anything that blocks runs on a thread of its own and checks, under the lock, that it is still wanted.
 */
@SuppressLint("MissingPermission") // every Bluetooth path goes through withBluetooth() or canBluetooth()
@CapacitorPlugin(
    name = "PeerLink",
    permissions = {
        // Android 12 and later: "nearby devices"
        @Permission(alias = "nearby", strings = {
            "android.permission.BLUETOOTH_SCAN", "android.permission.BLUETOOTH_CONNECT", "android.permission.BLUETOOTH_ADVERTISE" }),
        // before that, looking for Bluetooth devices counts as location
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION })
    }
)
public class PeerLinkPlugin extends Plugin {
    private static final int TCP_PORT = 47821;
    private static final int UDP_PORT = 47820;
    private static final String APP = "billiard-trainer";
    private static final UUID SERVICE = UUID.fromString("7b1f4e0a-52c6-4c1e-9d53-b1a57e0c2a47");
    private static final int MAX_LINE = 65536;
    private static final int MAX_QUEUED = 1 << 20; // unsent bytes: a peer this far behind is gone
    private static final int MAX_PEERS = 32;
    private static final int CONNECT_MS = 6000;
    private static final int BT_CONNECT_MS = 40000; // includes the time people take to answer the pairing dialog
    private static final int BEACON_MS = 1000;
    private static final int PEER_TTL_MS = 4000;
    private static final int FLUSH_MS = 1000;
    private static final int VISIBLE_S = 300;

    // ---- one end of a connection, whatever carries it
    private static final class Conn {
        final Closeable socket;
        final InputStream in;
        final OutputStream out;
        final LinkedBlockingQueue<byte[]> queue = new LinkedBlockingQueue<>();
        int queued = 0;               // bytes, guarded by the plugin
        volatile boolean closing = false;
        WifiManager.WifiLock lock;    // guarded by the plugin

        Conn(Closeable socket, InputStream in, OutputStream out) {
            this.socket = socket;
            this.in = in;
            this.out = out;
        }
    }

    /** Something that runs until it is stopped: a room, or a search. */
    private static final class Job {
        final List<Closeable> open = new ArrayList<>();
        BroadcastReceiver receiver;
        WifiManager.MulticastLock lock;
        volatile boolean stopped = false;
    }

    private Job hosting = null;
    private Job scanning = null;
    private Conn conn = null;
    private Closeable pending = null;  // socket of a connect in progress
    private int hostGen = 0;           // a stop() while a dialog is open cancels what the dialog was for
    private int scanGen = 0;

    // ================================================================ methods for JavaScript
    @PluginMethod
    public void caps(PluginCall call) {
        JSObject r = new JSObject();
        r.put("wifi", true);
        r.put("bluetooth", adapter() != null);
        r.put("deviceName", deviceName());
        call.resolve(r);
    }

    @PluginMethod
    public void host(PluginCall call) {
        stopAll();
        if (isBluetooth(call)) {
            call.getData().put("gen", hostGen());
            withBluetooth(call, "hostPermission");
        } else {
            final int gen = hostGen();
            thread("host", () -> hostWifi(call, gen));
        }
    }

    @PluginMethod
    public void scan(PluginCall call) {
        stopAll();
        if (isBluetooth(call)) {
            call.getData().put("gen", scanGen());
            withBluetooth(call, "scanPermission");
        } else {
            final int gen = scanGen();
            thread("scan", () -> scanWifi(call, gen));
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopAll();
        call.resolve();
    }

    @PluginMethod
    public void connect(PluginCall call) {
        synchronized (this) {
            if (conn != null) {
                call.reject("already connected", "failed");
                return;
            }
        }
        cancelPending();
        if (isBluetooth(call)) thread("connect", () -> connectBluetooth(call));
        else thread("connect", () -> connectWifi(call));
    }

    @PluginMethod
    public void send(PluginCall call) {
        String line = call.getString("line");
        byte[] bytes = line == null || line.indexOf('\n') >= 0 ? null : (line + "\n").getBytes(StandardCharsets.UTF_8);
        if (bytes == null || bytes.length > MAX_LINE + 1) {
            call.reject("bad line", "failed");
            return;
        }
        Conn full = null;
        synchronized (this) {
            if (conn == null) {
                call.reject("not connected", "failed");
                return;
            }
            conn.queued += bytes.length;
            conn.queue.add(bytes);
            if (conn.queued > MAX_QUEUED) full = conn;
        }
        if (full != null) finish(full, "lost");
        call.resolve();
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        leave();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        stopAll();
        leave();
    }

    // ================================================================ the connection
    private void leave() {
        cancelPending();
        Conn c;
        synchronized (this) {
            c = conn;
        }
        if (c != null) finish(c, "left");
    }

    private void cancelPending() {
        Closeable p;
        synchronized (this) {
            p = pending;
            pending = null;
        }
        close(p); // its connect() call fails and rejects
    }

    /** Takes a fresh socket as THE connection; false = there already is one, or the attempt was cancelled. */
    private boolean adopt(Closeable socket, InputStream in, OutputStream out, Closeable expected) {
        final Conn c = new Conn(socket, in, out);
        synchronized (this) {
            if (conn != null || pending != expected) return false;
            pending = null;
            conn = c;
            if (socket instanceof Socket) c.lock = awake();
            // under the lock: no line and no 'closed' can overtake it
            notifyListeners("connected", new JSObject());
        }
        thread("read", () -> readLoop(c));
        thread("write", () -> writeLoop(c));
        return true;
    }

    /** Between two packets a phone puts its Wi-Fi to sleep, and the next one waits up to a tenth of a second or more: not during a match. */
    private WifiManager.WifiLock awake() {
        try {
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wifi == null) return null;
            WifiManager.WifiLock l = wifi.createWifiLock(Build.VERSION.SDK_INT >= 29 ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF, APP);
            l.setReferenceCounted(false);
            l.acquire();
            return l;
        } catch (RuntimeException e) {
            return null; // it works without, only slower
        }
    }

    private void readLoop(Conn c) {
        byte[] buf = new byte[8192];
        ByteArrayOutputStream line = new ByteArrayOutputStream();
        String reason = "lost";
        try {
            int n;
            read:
            while ((n = c.in.read(buf)) >= 0) {
                int start = 0;
                for (int i = 0; i < n; i++) {
                    if (buf[i] != '\n') continue;
                    line.write(buf, start, i - start);
                    start = i + 1;
                    if (line.size() > MAX_LINE) {
                        reason = "error";
                        break read;
                    }
                    String s = new String(line.toByteArray(), StandardCharsets.UTF_8);
                    line.reset();
                    if (s.endsWith("\r")) s = s.substring(0, s.length() - 1);
                    JSObject e = new JSObject();
                    e.put("line", s);
                    synchronized (this) {
                        if (conn != c) return;
                        notifyListeners("line", e);
                    }
                }
                line.write(buf, start, n - start);
                if (line.size() > MAX_LINE) {
                    reason = "error";
                    break;
                }
            }
        } catch (IOException e) {
            // reset or closed: the same as the end of the stream
        }
        finish(c, reason);
    }

    private void writeLoop(Conn c) {
        try {
            while (true) {
                byte[] b = c.queue.poll(200, TimeUnit.MILLISECONDS);
                if (b == null) {
                    if (c.closing) break; // everything queued before the close (the 'bye') is out
                    continue;
                }
                c.out.write(b);
                c.out.flush();
                synchronized (this) {
                    c.queued -= b.length;
                }
            }
            if (c.socket instanceof BluetoothSocket) Thread.sleep(300); // close() drops what the radio has not sent yet
        } catch (IOException | InterruptedException e) {
            finish(c, "lost");
        }
        close(c.socket);
    }

    /** Ends a connection once; the event always fires before anything else can use the slot. */
    private void finish(Conn c, String reason) {
        synchronized (this) {
            if (conn != c) return;
            conn = null;
            if (c.lock != null && c.lock.isHeld()) c.lock.release();
            JSObject e = new JSObject();
            e.put("reason", reason);
            notifyListeners("closed", e);
        }
        c.closing = true;
        if (!"left".equals(reason)) {
            c.queue.clear();
            close(c.socket);
            return;
        }
        thread("flush", () -> { // the writer closes the socket when it is done; this is for a peer that takes nothing any more
            sleep(FLUSH_MS);
            close(c.socket);
        });
    }

    // ================================================================ rooms and searches
    private synchronized int hostGen() {
        return hostGen;
    }

    private synchronized int scanGen() {
        return scanGen;
    }

    private void stopAll() {
        Job h, s;
        synchronized (this) {
            hostGen++;
            scanGen++;
            h = hosting;
            s = scanning;
            hosting = null;
            scanning = null;
        }
        end(h);
        end(s);
    }

    private void end(Job j) {
        if (j == null) return;
        j.stopped = true;
        for (Closeable c : j.open) close(c);
        if (j.lock != null && j.lock.isHeld()) j.lock.release();
        if (j.receiver != null) {
            try {
                getContext().unregisterReceiver(j.receiver);
            } catch (IllegalArgumentException e) {
                // never registered
            }
            BluetoothAdapter a = adapter();
            if (a != null && canBluetooth()) a.cancelDiscovery();
        }
    }

    /** Makes a prepared job the current one, unless stop() came while it was being prepared. */
    private boolean start(Job j, boolean host, int gen) {
        synchronized (this) {
            if (gen == (host ? hostGen : scanGen)) {
                if (host) hosting = j;
                else scanning = j;
                return true;
            }
        }
        end(j);
        return false;
    }

    // ---------------------------------------------------------------- Wi-Fi
    private void hostWifi(PluginCall call, int gen) {
        final List<InterfaceAddress> nets = networks();
        if (nets.isEmpty()) {
            call.reject("not connected to any network", "no-network");
            return;
        }
        final Job j = new Job();
        final ServerSocket server;
        final DatagramSocket udp;
        try {
            ServerSocket s;
            try {
                s = listen(TCP_PORT);
            } catch (IOException e) {
                s = listen(0);
            }
            server = s;
            j.open.add(server);
            udp = new DatagramSocket();
            j.open.add(udp);
            udp.setBroadcast(true);
        } catch (IOException e) {
            end(j);
            call.reject(String.valueOf(e.getMessage()), "failed");
            return;
        }
        if (!start(j, true, gen)) {
            call.reject("hosting was cancelled", "failed");
            return;
        }
        JSArray addresses = new JSArray();
        for (InterfaceAddress a : nets) addresses.put(a.getAddress().getHostAddress());
        JSObject r = new JSObject();
        r.put("addresses", addresses);
        r.put("port", server.getLocalPort());
        call.resolve(r);

        final String name = cut(call.getString("name", ""));
        thread("beacon", () -> beacon(j, udp, name, server.getLocalPort()));
        thread("accept", () -> {
            while (!j.stopped) {
                Socket s;
                try {
                    s = server.accept();
                } catch (IOException e) {
                    if (!j.stopped) error("failed", e.getMessage());
                    return;
                }
                try {
                    s.setTcpNoDelay(true);
                    // one peer only: anyone else is dropped at once and the match is not touched
                    if (!adopt(s, s.getInputStream(), s.getOutputStream(), null)) close(s);
                } catch (IOException e) {
                    close(s);
                }
            }
        });
    }

    private static ServerSocket listen(int port) throws IOException {
        ServerSocket s = new ServerSocket();
        try {
            s.setReuseAddress(true);
            s.bind(new InetSocketAddress(port), 4);
            return s;
        } catch (IOException e) {
            close(s);
            throw e;
        }
    }

    private void beacon(Job j, DatagramSocket udp, String name, int port) {
        byte[] msg;
        try {
            JSONObject o = new JSONObject();
            o.put("app", APP);
            o.put("v", 1);
            o.put("id", UUID.randomUUID().toString().replace("-", "").substring(0, 16));
            o.put("name", name);
            o.put("port", port);
            msg = o.toString().getBytes(StandardCharsets.UTF_8);
        } catch (org.json.JSONException e) {
            return;
        }
        for (int round = 0; !j.stopped; round++) {
            boolean busy;
            synchronized (this) {
                busy = conn != null; // a busy room is not advertised
            }
            if (!busy) {
                Set<String> to = new HashSet<>();
                to.add("255.255.255.255");
                for (InterfaceAddress a : networks()) if (a.getBroadcast() != null) to.add(a.getBroadcast().getHostAddress());
                if (round % 3 == 0) { // iPhones do not get broadcasts: every address of the /24 as well
                    for (InterfaceAddress a : networks()) {
                        String own = a.getAddress().getHostAddress();
                        String base = own.substring(0, own.lastIndexOf('.') + 1);
                        for (int n = 1; n < 255; n++) if (!own.equals(base + n)) to.add(base + n);
                    }
                }
                for (String address : to) {
                    try {
                        udp.send(new DatagramPacket(msg, msg.length, InetAddress.getByName(address), UDP_PORT));
                    } catch (IOException e) {
                        // some networks refuse broadcast; the other addresses still carry it
                    }
                }
            }
            sleep(BEACON_MS);
        }
    }

    private static final class Peer {
        String name, address;
        int port;
        long seen;
    }

    private void scanWifi(PluginCall call, int gen) {
        final Job j = new Job();
        final DatagramSocket udp;
        try {
            udp = new DatagramSocket(null);
            j.open.add(udp);
            udp.setReuseAddress(true);
            udp.setBroadcast(true);
            udp.bind(new InetSocketAddress(UDP_PORT));
            udp.setSoTimeout(500);
        } catch (IOException e) {
            end(j);
            call.reject(String.valueOf(e.getMessage()), "failed");
            return;
        }
        // without it many phones drop broadcast packets to save power
        WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wifi != null) {
            j.lock = wifi.createMulticastLock(APP);
            j.lock.setReferenceCounted(false);
            j.lock.acquire();
        }
        if (!start(j, false, gen)) {
            call.reject("scan was cancelled", "failed");
            return;
        }
        call.resolve();

        Map<String, Peer> peers = new HashMap<>();
        byte[] buf = new byte[1025];
        while (!j.stopped) {
            DatagramPacket p = new DatagramPacket(buf, buf.length);
            try {
                udp.receive(p);
                if (p.getLength() <= 1024) heard(j, peers, new String(buf, 0, p.getLength(), StandardCharsets.UTF_8), p.getAddress().getHostAddress());
            } catch (SocketTimeoutException e) {
                // nobody spoke: only the housekeeping below
            } catch (IOException e) {
                if (!j.stopped) error("failed", e.getMessage());
                return;
            }
            long now = System.nanoTime() / 1000000;
            for (Iterator<Map.Entry<String, Peer>> it = peers.entrySet().iterator(); it.hasNext(); ) {
                Map.Entry<String, Peer> e = it.next();
                if (now - e.getValue().seen < PEER_TTL_MS) continue;
                it.remove();
                JSObject o = new JSObject();
                o.put("id", e.getKey());
                if (!j.stopped) notifyListeners("lost", o);
            }
        }
    }

    private void heard(Job j, Map<String, Peer> peers, String text, String address) {
        String id, name;
        int port;
        try {
            JSONObject m = new JSONObject(text);
            if (!APP.equals(m.opt("app")) || m.optInt("v") != 1) return;
            Object i = m.opt("id"), n = m.opt("name");
            if (!(i instanceof String) || !(n instanceof String)) return;
            id = (String) i;
            name = cut((String) n);
            port = m.optInt("port");
        } catch (org.json.JSONException e) {
            return;
        }
        if (id.isEmpty() || id.length() > 64 || port < 1 || port > 65535) return;
        Peer old = peers.get(id);
        // one host is heard on several of its addresses: keep the first until it falls silent
        if (old != null && !old.address.equals(address)) return;
        if (old == null && peers.size() >= MAX_PEERS) return;
        boolean news = old == null || !old.name.equals(name) || old.port != port;
        Peer p = old == null ? new Peer() : old;
        p.name = name;
        p.address = address;
        p.port = port;
        p.seen = System.nanoTime() / 1000000;
        peers.put(id, p);
        if (news && !j.stopped) found("wifi", id, name, address, port);
    }

    private void connectWifi(PluginCall call) {
        String address = call.getString("address", "");
        int port = call.getInt("port", 0);
        InetAddress to = ipv4(address);
        if (to == null || port < 1 || port > 65535) {
            call.reject("not a device address", "failed");
            return;
        }
        Socket s = new Socket();
        if (!begin(s)) {
            call.reject("already connecting", "failed");
            return;
        }
        try {
            s.connect(new InetSocketAddress(to, port), CONNECT_MS);
            s.setTcpNoDelay(true);
            if (!adopt(s, s.getInputStream(), s.getOutputStream(), s)) throw new IOException("connect was cancelled");
            call.resolve();
        } catch (IOException e) {
            dropPending(s);
            close(s);
            call.reject(String.valueOf(e.getMessage()), wifiCode(e));
        }
    }

    private static String wifiCode(IOException e) {
        String m = String.valueOf(e.getMessage());
        if (e instanceof SocketTimeoutException || m.contains("ETIMEDOUT")) return "timeout";
        if (e instanceof NoRouteToHostException || m.contains("ENETUNREACH") || m.contains("EHOSTUNREACH")) return "no-network";
        if (e instanceof ConnectException) return "refused";
        return "failed";
    }

    /** Four numbers and nothing else: a name would be looked up on the internet. */
    private static InetAddress ipv4(String s) {
        String[] p = s.split("\\.", -1);
        if (p.length != 4) return null;
        byte[] b = new byte[4];
        for (int i = 0; i < 4; i++) {
            if (!p[i].matches("\\d{1,3}")) return null;
            int v = Integer.parseInt(p[i]);
            if (v > 255 || (i == 0 && (v == 0 || v >= 224))) return null;
            b[i] = (byte) v;
        }
        try {
            return InetAddress.getByAddress(b);
        } catch (IOException e) {
            return null;
        }
    }

    /** IPv4 of the local networks (Wi-Fi, a hotspot of this phone, a cable), without mobile data and VPNs. */
    private static List<InterfaceAddress> networks() {
        List<InterfaceAddress> out = new ArrayList<>();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback() || n.isPointToPoint() || n.getName().matches("(rmnet|ccmni|pdp|tun|ppp|dummy|v4-|clat).*")) continue;
                for (InterfaceAddress a : n.getInterfaceAddresses()) {
                    if (!(a.getAddress() instanceof Inet4Address)) continue;
                    if (n.getName().startsWith("wlan")) out.add(0, a);
                    else out.add(a);
                }
            }
        } catch (IOException | RuntimeException e) {
            // no list = no network
        }
        return out;
    }

    // ---------------------------------------------------------------- Bluetooth
    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    private static String alias() {
        return Build.VERSION.SDK_INT >= 31 ? "nearby" : "location";
    }

    private boolean canBluetooth() {
        return Build.VERSION.SDK_INT < 31 || getPermissionState("nearby") == PermissionState.GRANTED;
    }

    private void withBluetooth(PluginCall call, String callback) {
        if (adapter() == null) {
            call.reject("no Bluetooth", "failed");
            return;
        }
        // before Android 12 only the search needs a permission
        boolean needed = Build.VERSION.SDK_INT >= 31 || callback.equals("scanPermission");
        if (needed && getPermissionState(alias()) != PermissionState.GRANTED) requestPermissionForAlias(alias(), call, callback);
        else if (callback.equals("hostPermission")) hostPermission(call);
        else scanPermission(call);
    }

    @PermissionCallback
    private void hostPermission(PluginCall call) {
        if (!canBluetooth()) {
            call.reject("Bluetooth permission refused", "permission");
            return;
        }
        BluetoothAdapter a = adapter();
        if (a.getScanMode() == BluetoothAdapter.SCAN_MODE_CONNECTABLE_DISCOVERABLE) {
            openRoom(call);
            return;
        }
        // one system dialog that both turns Bluetooth on and lets the other phone see this one
        Intent i = new Intent(BluetoothAdapter.ACTION_REQUEST_DISCOVERABLE).putExtra(BluetoothAdapter.EXTRA_DISCOVERABLE_DURATION, VISIBLE_S);
        try {
            startActivityForResult(call, i, "visible");
        } catch (RuntimeException e) {
            openRoom(call); // no such dialog on this phone: phones that are already paired still find it
        }
    }

    @ActivityCallback
    private void visible(PluginCall call, ActivityResult result) {
        if (call != null) openRoom(call); // refused: a paired phone can still join, if Bluetooth is on
    }

    private void openRoom(PluginCall call) {
        final BluetoothAdapter a = adapter();
        if (!a.isEnabled()) {
            call.reject("Bluetooth is off", "bt-off");
            return;
        }
        final int gen = call.getInt("gen", -1);
        thread("bt-host", () -> {
            final Job j = new Job();
            final BluetoothServerSocket server;
            try {
                server = a.listenUsingRfcommWithServiceRecord(APP, SERVICE);
                j.open.add(server);
            } catch (IOException | SecurityException e) {
                call.reject(String.valueOf(e.getMessage()), e instanceof SecurityException ? "permission" : "failed");
                return;
            }
            if (!start(j, true, gen)) {
                call.reject("hosting was cancelled", "failed");
                return;
            }
            JSObject r = new JSObject();
            JSArray names = new JSArray();
            names.put(deviceName()); // the other phone lists this phone under its Bluetooth name
            r.put("addresses", names);
            r.put("port", 0);
            call.resolve(r);
            while (!j.stopped) {
                BluetoothSocket s;
                try {
                    s = server.accept();
                } catch (IOException e) {
                    if (!j.stopped) error(a.isEnabled() ? "failed" : "bt-off", e.getMessage());
                    return;
                }
                try {
                    if (!adopt(s, s.getInputStream(), s.getOutputStream(), null)) close(s);
                } catch (IOException e) {
                    close(s);
                }
            }
        });
    }

    @PermissionCallback
    private void scanPermission(PluginCall call) {
        if (getPermissionState(alias()) != PermissionState.GRANTED) {
            call.reject("Bluetooth permission refused", "permission");
            return;
        }
        if (adapter().isEnabled()) {
            search(call);
            return;
        }
        try {
            startActivityForResult(call, new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), "enabled");
        } catch (RuntimeException e) {
            call.reject("Bluetooth is off", "bt-off");
        }
    }

    @ActivityCallback
    private void enabled(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() == Activity.RESULT_OK && adapter().isEnabled()) search(call);
        else call.reject("Bluetooth is off", "bt-off");
    }

    private void search(PluginCall call) {
        final BluetoothAdapter a = adapter();
        final Job j = new Job();
        final Set<String> seen = new HashSet<>();
        j.receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (j.stopped) return;
                if (BluetoothDevice.ACTION_FOUND.equals(intent.getAction())) {
                    BluetoothDevice d = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                    if (d != null) show(d, intent.getStringExtra(BluetoothDevice.EXTRA_NAME), seen);
                } else if (BluetoothAdapter.ACTION_DISCOVERY_FINISHED.equals(intent.getAction())) {
                    boolean idle;
                    synchronized (PeerLinkPlugin.this) {
                        idle = conn == null && pending == null; // a search in the background slows a connection down
                    }
                    if (idle) a.startDiscovery(); // one round takes 12 s; keep looking until stop()
                }
            }
        };
        IntentFilter f = new IntentFilter(BluetoothDevice.ACTION_FOUND);
        f.addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED);
        try {
            ContextCompat.registerReceiver(getContext(), j.receiver, f, ContextCompat.RECEIVER_EXPORTED);
            if (!start(j, false, call.getInt("gen", -1))) {
                call.reject("scan was cancelled", "failed");
                return;
            }
            call.resolve();
            for (BluetoothDevice d : a.getBondedDevices()) show(d, null, seen); // paired phones need not be visible
            a.startDiscovery();
        } catch (SecurityException e) {
            stopAll();
            call.reject("Bluetooth permission refused", "permission");
        }
    }

    /** Phones and tablets only: a list full of headphones and televisions helps nobody. */
    private void show(BluetoothDevice d, String name, Set<String> seen) {
        BluetoothClass c = d.getBluetoothClass();
        int major = c == null ? BluetoothClass.Device.Major.UNCATEGORIZED : c.getMajorDeviceClass();
        if (major != BluetoothClass.Device.Major.PHONE && major != BluetoothClass.Device.Major.COMPUTER && major != BluetoothClass.Device.Major.UNCATEGORIZED) return;
        String n = name != null ? name : d.getName();
        if (n == null || n.trim().isEmpty() || seen.size() >= MAX_PEERS || !seen.add(d.getAddress())) return;
        found("bluetooth", d.getAddress(), n, d.getAddress(), 0);
    }

    private void connectBluetooth(PluginCall call) {
        BluetoothAdapter a = adapter();
        String address = call.getString("address", "");
        if (address.isEmpty()) address = call.getString("id", "");
        if (a == null || !BluetoothAdapter.checkBluetoothAddress(address)) {
            call.reject("not a device address", "failed");
            return;
        }
        if (!canBluetooth()) {
            call.reject("Bluetooth permission refused", "permission");
            return;
        }
        if (!a.isEnabled()) {
            call.reject("Bluetooth is off", "bt-off");
            return;
        }
        final BluetoothSocket s;
        try {
            s = a.getRemoteDevice(address).createRfcommSocketToServiceRecord(SERVICE);
        } catch (IOException | SecurityException e) {
            call.reject(String.valueOf(e.getMessage()), e instanceof SecurityException ? "permission" : "failed");
            return;
        }
        if (!begin(s)) {
            close(s);
            call.reject("already connecting", "failed");
            return;
        }
        final boolean[] late = { false };
        thread("bt-timeout", () -> {
            sleep(BT_CONNECT_MS);
            synchronized (this) {
                if (pending != s) return;
                late[0] = true;
            }
            close(s);
        });
        try {
            if (Build.VERSION.SDK_INT < 31 || getPermissionState("nearby") == PermissionState.GRANTED) a.cancelDiscovery();
            s.connect(); // the pairing dialog comes up here
            if (!adopt(s, s.getInputStream(), s.getOutputStream(), s)) throw new IOException("connect was cancelled");
            call.resolve();
        } catch (IOException | SecurityException e) {
            boolean timedOut;
            synchronized (this) {
                timedOut = late[0];
            }
            dropPending(s);
            close(s);
            call.reject(String.valueOf(e.getMessage()), e instanceof SecurityException ? "permission" : timedOut ? "timeout" : "failed");
        }
    }

    // ================================================================ helpers
    private synchronized boolean begin(Closeable s) {
        if (pending != null || conn != null) return false;
        pending = s;
        return true;
    }

    private synchronized void dropPending(Closeable s) {
        if (pending == s) pending = null;
    }

    private void found(String kind, String id, String name, String address, int port) {
        JSObject o = new JSObject();
        o.put("kind", kind);
        o.put("id", id);
        o.put("name", name);
        o.put("address", address);
        o.put("port", port);
        notifyListeners("found", o);
    }

    private void error(String code, String message) {
        JSObject o = new JSObject();
        o.put("code", code);
        o.put("message", String.valueOf(message));
        notifyListeners("error", o);
    }

    private String deviceName() {
        String n = null;
        try {
            if (canBluetooth() && adapter() != null) n = adapter().getName();
        } catch (SecurityException e) {
            // not allowed yet: the next best name
        }
        if ((n == null || n.isEmpty()) && Build.VERSION.SDK_INT >= 25) n = Settings.Global.getString(getContext().getContentResolver(), Settings.Global.DEVICE_NAME);
        return n == null || n.isEmpty() ? Build.MODEL : n;
    }

    private static boolean isBluetooth(PluginCall call) {
        return "bluetooth".equals(call.getString("kind"));
    }

    private static String cut(String s) {
        return s.codePointCount(0, s.length()) <= 20 ? s : s.substring(0, s.offsetByCodePoints(0, 20));
    }

    private static void close(Closeable c) {
        if (c == null) return;
        try {
            c.close();
        } catch (IOException e) {
            // already gone
        }
    }

    private static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static void thread(String name, Runnable r) {
        Thread t = new Thread(r, "peerlink-" + name);
        t.setDaemon(true);
        t.start();
    }
}
