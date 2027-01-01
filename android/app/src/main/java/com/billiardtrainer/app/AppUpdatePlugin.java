package com.billiardtrainer.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Fetches the new APK from the GitHub release and hands it to the system installer. See docs/CONTRACT.md, Updates.
 * Every file is touched on the executor, under FILES: never on the main thread, never two at once.
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    private static final String DOWNLOADS = "https://github.com/longduongbao29/billiard-3d-vippromax/releases/download/";
    private static final double MAX_SIZE = 600e6;
    private static final int TIMEOUT_MS = 30000;
    private static final int PROGRESS_MS = 250;

    // static: a recreated activity gets a new plugin while the old one's thread may still be writing
    private static final Object FILES = new Object();
    private static final AtomicBoolean DOWNLOADING = new AtomicBoolean();

    private static final class Fail extends Exception {
        final String code;

        Fail(String code, String message) {
            super(message);
            this.code = code;
        }
    }

    /** What new.apk was when it last passed every check. */
    private static final class Apk {
        final long size;
        final String sha256;

        Apk(long size, String sha256) {
            this.size = size;
            this.sha256 = sha256;
        }
    }

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile boolean closed = false;
    private volatile Apk verified = null; // only what this process has checked itself is ever installed

    @Override
    public void load() {
        // queued first, so it is over before any download starts
        worker.execute(() -> {
            synchronized (FILES) {
                removeInstalled(updateDir(getContext().getCacheDir()));
                if (Build.VERSION.SDK_INT < 24) removeInstalled(updateDir(getContext().getExternalCacheDir()));
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        closed = true;
        worker.shutdown();
    }

    // ================================================================ methods for JavaScript
    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String sha256 = call.getString("sha256");
        // not getLong: it gives null for a number that JSON read as an Integer
        Object raw = call.getData().opt("size");
        double size = raw instanceof Number ? ((Number) raw).doubleValue() : -1;
        if (!isDownloadUrl(url) || sha256 == null || !sha256.matches("[0-9a-f]{64}")
                || !(size > 0 && size <= MAX_SIZE && size == Math.floor(size))) {
            call.reject("Thông tin bản cập nhật không hợp lệ.", "BAD_ARGS");
            return;
        }
        if (!DOWNLOADING.compareAndSet(false, true)) {
            call.reject("Đang tải bản cập nhật rồi.", "BUSY");
            return;
        }
        Apk wanted = new Apk((long) size, sha256);
        boolean queued = submit(call, () -> {
            Fail failed = null;
            try {
                synchronized (FILES) {
                    fetch(url, wanted);
                }
            } catch (Fail e) {
                failed = e;
            } catch (Exception e) {
                failed = new Fail("FAILED", "Không tải được bản cập nhật.");
            } finally {
                DOWNLOADING.set(false); // before answering: the page may call again from its error handler
            }
            if (failed == null) call.resolve();
            else call.reject(failed.getMessage(), failed.code);
        });
        if (!queued) DOWNLOADING.set(false);
    }

    @PluginMethod
    public void install(PluginCall call) {
        if (DOWNLOADING.get()) {
            call.reject("Đang tải bản cập nhật, hãy đợi tải xong.", "BUSY");
            return;
        }
        proceed(call, true);
    }

    @ActivityCallback
    private void allowInstallResult(PluginCall call, ActivityResult result) {
        // the settings screen reports nothing useful: proceed() asks the system again
        if (call != null) proceed(call, false);
    }

    // ================================================================ download
    private static boolean isDownloadUrl(String url) {
        return url != null && url.startsWith(DOWNLOADS) && url.endsWith(".apk") && !url.contains("..")
            && url.substring(DOWNLOADS.length()).matches("[\\w.\\-/]+");
    }

    private void fetch(String url, Apk wanted) throws Fail {
        File dir = updateDir(getContext().getCacheDir());
        if (dir == null || (!dir.isDirectory() && !dir.mkdirs())) throw storage();
        File apk = new File(dir, "new.apk");
        File part = new File(dir, "new.apk.part");
        verified = null;
        if (matches(apk, wanted)) {
            accept(apk, wanted);
            return;
        }
        apk.delete();
        part.delete();
        if (dir.getUsableSpace() < wanted.size) throw storage();
        try {
            stream(url, wanted, part);
            if (!part.renameTo(apk)) throw storage();
            accept(apk, wanted);
        } finally {
            part.delete(); // already gone after a success
        }
    }

    /** The url into `part`, refusing anything that is not exactly the announced file. */
    private void stream(String url, Apk wanted, File part) throws Fail {
        HttpURLConnection http = null;
        InputStream in = null;
        FileOutputStream out = null;
        try {
            MessageDigest digest = sha256();
            try {
                http = (HttpURLConnection) new URL(url).openConnection();
                http.setConnectTimeout(TIMEOUT_MS);
                http.setReadTimeout(TIMEOUT_MS);
                http.setInstanceFollowRedirects(true);
                http.setRequestProperty("Accept-Encoding", "identity"); // the size and hash are of the file itself
                int status = http.getResponseCode();
                if (!"https".equalsIgnoreCase(http.getURL().getProtocol()) || status != HttpURLConnection.HTTP_OK) throw network();
                in = http.getInputStream();
            } catch (IOException e) {
                throw network();
            }
            try {
                out = new FileOutputStream(part);
            } catch (IOException e) {
                throw storage();
            }
            byte[] buffer = new byte[1 << 16];
            long done = 0, told = 0;
            while (true) {
                if (closed) throw new Fail("FAILED", "Đã dừng tải bản cập nhật.");
                int n;
                try {
                    n = in.read(buffer);
                } catch (IOException e) {
                    throw network();
                }
                if (n < 0) break;
                done += n;
                if (done > wanted.size) throw checksum();
                digest.update(buffer, 0, n);
                try {
                    out.write(buffer, 0, n);
                } catch (IOException e) {
                    throw storage();
                }
                long now = SystemClock.elapsedRealtime();
                if (now - told >= PROGRESS_MS) {
                    told = now;
                    progress((double) done / wanted.size);
                }
            }
            // a short file is a dropped connection far more often than a wrong file
            if (done < wanted.size) throw network();
            if (!hex(digest.digest()).equals(wanted.sha256)) throw checksum();
            try {
                out.getFD().sync();
                out.close();
            } catch (IOException e) {
                throw storage();
            }
            progress(1);
        } finally {
            close(out);
            close(in);
            if (http != null) http.disconnect();
        }
    }

    private void progress(double share) {
        JSObject r = new JSObject();
        r.put("share", share);
        notifyListeners("progress", r);
    }

    /** The hash only says the file is the released one: it must also be a newer build of this app. */
    private void accept(File apk, Apk wanted) throws Fail {
        PackageInfo next = getContext().getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
        if (next == null || !getContext().getPackageName().equals(next.packageName)) {
            apk.delete();
            throw new Fail("BAD_APK", "Tệp tải về không phải bản cài của trò chơi này.");
        }
        if (PackageInfoCompat.getLongVersionCode(next) <= installedVersion()) {
            apk.delete();
            throw new Fail("NOT_NEWER", "Bản tải về không mới hơn bản đang cài.");
        }
        verified = wanted;
    }

    // ================================================================ install
    /** Checks the file again, asks for the permission if it may, then opens the installer. */
    private void proceed(PluginCall call, boolean mayAsk) {
        submit(call, () -> {
            try {
                File apk;
                synchronized (FILES) {
                    Apk wanted = verified;
                    File dir = updateDir(getContext().getCacheDir());
                    apk = dir == null ? null : new File(dir, "new.apk");
                    if (wanted == null || apk == null || !matches(apk, wanted)) {
                        throw new Fail("NOT_READY", "Chưa có bản cập nhật, hãy tải lại.");
                    }
                }
                if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
                    if (!mayAsk) throw new Fail("DENIED", "Bạn chưa cho phép trò chơi cài bản cập nhật.");
                    askToAllow(call);
                    return;
                }
                Uri uri;
                if (Build.VERSION.SDK_INT >= 24) {
                    uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                } else {
                    synchronized (FILES) {
                        uri = Uri.fromFile(shared(apk, verified));
                    }
                }
                open(call, uri);
            } catch (Fail e) {
                call.reject(e.getMessage(), e.code);
            } catch (Exception e) {
                call.reject("Không mở được trình cài đặt.", "FAILED");
            }
        });
    }

    private void askToAllow(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName()));
                startActivityForResult(call, intent, "allowInstallResult");
            } catch (Exception e) {
                call.reject("Không mở được phần cài đặt quyền.", "FAILED");
            }
        });
    }

    private void open(PluginCall call, Uri uri) {
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(uri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(intent);
                call.resolve();
            } catch (Exception e) {
                call.reject("Không mở được trình cài đặt.", "FAILED");
            }
        });
    }

    /** Before Android 7 the installer takes only file:// addresses, and it cannot read our private cache. */
    private File shared(File apk, Apk wanted) throws Fail {
        File dir = updateDir(getContext().getExternalCacheDir());
        if (dir == null) throw new Fail("UNSUPPORTED", "Máy này không cài được tự động, hãy tải bản mới từ GitHub.");
        if (!dir.isDirectory() && !dir.mkdirs()) throw storage();
        File copy = new File(dir, "new.apk");
        InputStream in = null;
        OutputStream out = null;
        try {
            in = new FileInputStream(apk);
            out = new FileOutputStream(copy);
            byte[] buffer = new byte[1 << 16];
            for (int n; (n = in.read(buffer)) >= 0; ) out.write(buffer, 0, n);
            out.close();
        } catch (IOException e) {
            throw storage();
        } finally {
            close(in);
            close(out);
        }
        // other apps can write there: install only what still matches
        if (wanted == null || !matches(copy, wanted)) throw checksum();
        return copy;
    }

    // ================================================================ files
    private boolean submit(PluginCall call, Runnable task) {
        try {
            worker.execute(task);
            return true;
        } catch (RejectedExecutionException e) {
            call.reject("Trò chơi đang đóng.", "FAILED");
            return false;
        }
    }

    private static File updateDir(File cache) {
        return cache == null ? null : new File(cache, "update");
    }

    /** Throws away what an earlier run left, unless it is an update still waiting to be installed. */
    private void removeInstalled(File dir) {
        if (dir == null || !dir.isDirectory()) return;
        File apk = new File(dir, "new.apk");
        PackageInfo info = apk.isFile() ? getContext().getPackageManager().getPackageArchiveInfo(apk.getPath(), 0) : null;
        if (info != null && PackageInfoCompat.getLongVersionCode(info) > installedVersion()) return;
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) f.delete();
        dir.delete();
    }

    private long installedVersion() {
        try {
            Context c = getContext();
            return PackageInfoCompat.getLongVersionCode(c.getPackageManager().getPackageInfo(c.getPackageName(), 0));
        } catch (PackageManager.NameNotFoundException e) {
            return Long.MAX_VALUE; // unknown: then nothing counts as newer
        }
    }

    private static boolean matches(File file, Apk wanted) {
        if (!file.isFile() || file.length() != wanted.size) return false;
        InputStream in = null;
        try {
            in = new FileInputStream(file);
            MessageDigest digest = sha256();
            byte[] buffer = new byte[1 << 16];
            for (int n; (n = in.read(buffer)) >= 0; ) digest.update(buffer, 0, n);
            return hex(digest.digest()).equals(wanted.sha256);
        } catch (IOException e) {
            return false;
        } finally {
            close(in);
        }
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e); // every Android has it
        }
    }

    private static String hex(byte[] bytes) {
        StringBuilder s = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) s.append(Character.forDigit((b >> 4) & 15, 16)).append(Character.forDigit(b & 15, 16));
        return s.toString();
    }

    private static void close(java.io.Closeable c) {
        if (c == null) return;
        try {
            c.close();
        } catch (IOException ignored) {
            // nothing left to save at this point
        }
    }

    private static Fail network() {
        return new Fail("NETWORK", "Mất kết nối khi tải bản cập nhật, hãy thử lại.");
    }

    private static Fail storage() {
        return new Fail("STORAGE", "Không ghi được tệp, hãy kiểm tra dung lượng còn trống.");
    }

    private static Fail checksum() {
        return new Fail("CHECKSUM", "Tệp tải về bị sai, hãy thử lại.");
    }
}
