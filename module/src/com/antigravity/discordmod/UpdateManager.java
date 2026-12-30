package com.antigravity.discordmod;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * GitHub Release automatic update checker & APK downloader/installer,
 * modeled after PixivPro's UpdateManager.
 */
public final class UpdateManager {
    public static final String GITHUB_REPO = "Barian0517/Discordpro-lsposed";
    public static final String GITHUB_REPO_URL = "https://github.com/" + GITHUB_REPO;
    private static final String LATEST_RELEASE_API = "https://api.github.com/repos/" + GITHUB_REPO + "/releases/latest";

    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    public static final class ReleaseInfo {
        public final String tagName;
        public final String versionName;
        public final String title;
        public final String body;
        public final String htmlUrl;
        public final String apkName;
        public final String apkUrl;
        public final long apkSize;

        public ReleaseInfo(String tagName, String versionName, String title, String body,
                           String htmlUrl, String apkName, String apkUrl, long apkSize) {
            this.tagName = tagName;
            this.versionName = versionName;
            this.title = title;
            this.body = body;
            this.htmlUrl = htmlUrl;
            this.apkName = apkName;
            this.apkUrl = apkUrl;
            this.apkSize = apkSize;
        }
    }

    public interface CheckCallback {
        void onUpdateAvailable(String currentVersion, ReleaseInfo release);
        void onUpToDate(String currentVersion, String latestVersion);
        void onError(String message);
    }

    public interface DownloadCallback {
        void onProgress(float progress, String label);
        void onSuccess(File apkFile);
        void onError(String message);
    }

    public static String currentVersionName(Context ctx) {
        try {
            String ver = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName;
            return (ver != null && !ver.isEmpty()) ? ver : "0.0.0";
        } catch (Throwable ignored) {
            return "0.0.0";
        }
    }

    public static boolean isNewerVersion(String remote, String local) {
        List<Integer> rParts = parseVersionParts(remote);
        List<Integer> lParts = parseVersionParts(local);
        int maxLen = Math.max(rParts.size(), lParts.size());
        for (int i = 0; i < maxLen; i++) {
            int rv = i < rParts.size() ? rParts.get(i) : 0;
            int lv = i < lParts.size() ? lParts.get(i) : 0;
            if (rv != lv) return rv > lv;
        }
        return false;
    }

    private static List<Integer> parseVersionParts(String ver) {
        List<Integer> out = new ArrayList<>();
        if (ver == null) return out;
        String clean = ver.trim();
        if (clean.startsWith("v") || clean.startsWith("V")) {
            clean = clean.substring(1);
        }
        String[] tokens = clean.split("[.\\-_+]");
        for (String t : tokens) {
            try {
                out.add(Integer.parseInt(t));
            } catch (NumberFormatException ignored) {
                // Stop or ignore non-numeric suffix like "-beta"
            }
        }
        return out;
    }

    public static void checkForUpdateAsync(final Context ctx, final CheckCallback cb) {
        final Context appCtx = ctx.getApplicationContext();
        final String currentVer = currentVersionName(appCtx);
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(LATEST_RELEASE_API).openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("Accept", "application/vnd.github+json");
                conn.setRequestProperty("User-Agent", "DiscordPro-Updater/" + currentVer);

                int code = conn.getResponseCode();
                if (code == 404) {
                    MAIN.post(() -> cb.onUpToDate(currentVer, currentVer));
                    return;
                }
                if (code < 200 || code >= 300) {
                    final int finalCode = code;
                    MAIN.post(() -> cb.onError("GitHub 回應代碼 HTTP " + finalCode));
                    return;
                }

                StringBuilder sb = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), "UTF-8"))) {
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line).append('\n');
                }

                JSONObject json = new JSONObject(sb.toString());
                String tagName = json.optString("tag_name", "").trim();
                String cleanVer = tagName;
                if (cleanVer.startsWith("v") || cleanVer.startsWith("V")) {
                    cleanVer = cleanVer.substring(1).trim();
                }
                String title = json.optString("name", tagName).trim();
                if (title.isEmpty()) title = tagName;
                String body = json.optString("body", "").trim();
                String htmlUrl = json.optString("html_url", GITHUB_REPO_URL + "/releases/latest");

                String apkName = null;
                String apkUrl = null;
                long apkSize = 0L;
                JSONArray assets = json.optJSONArray("assets");
                if (assets != null) {
                    for (int i = 0; i < assets.length(); i++) {
                        JSONObject a = assets.optJSONObject(i);
                        if (a == null) continue;
                        String name = a.optString("name", "");
                        if (name.toLowerCase(Locale.US).endsWith(".apk")) {
                            apkName = name;
                            apkUrl = a.optString("browser_download_url", "");
                            apkSize = a.optLong("size", 0L);
                            break;
                        }
                    }
                }

                if (!cleanVer.isEmpty() && isNewerVersion(cleanVer, currentVer)) {
                    final ReleaseInfo info = new ReleaseInfo(
                        tagName, cleanVer, title, body, htmlUrl, apkName, apkUrl, apkSize
                    );
                    MAIN.post(() -> cb.onUpdateAvailable(currentVer, info));
                } else {
                    final String latest = cleanVer.isEmpty() ? currentVer : cleanVer;
                    MAIN.post(() -> cb.onUpToDate(currentVer, latest));
                }
            } catch (Throwable e) {
                final String msg = (e.getMessage() != null && !e.getMessage().isEmpty())
                    ? e.getMessage() : "連線失敗";
                MAIN.post(() -> cb.onError(msg));
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    public static void downloadApkAsync(final Context ctx, final String downloadUrl,
                                        final String fileName, final DownloadCallback cb) {
        final Context appCtx = ctx.getApplicationContext();
        new Thread(() -> {
            HttpURLConnection activeConn = null;
            try {
                File dir = new File(appCtx.getCacheDir(), "updates");
                if (!dir.exists()) dir.mkdirs();
                File[] existing = dir.listFiles();
                if (existing != null) {
                    for (File f : existing) {
                        try { f.delete(); } catch (Throwable ignored) {}
                    }
                }
                String safeName = (fileName != null && !fileName.trim().isEmpty())
                    ? fileName.trim().replace("/", "_").replace("\\", "_")
                    : "DiscordPro-update.apk";
                if (!safeName.toLowerCase(Locale.US).endsWith(".apk")) {
                    safeName += ".apk";
                }
                File outFile = new File(dir, safeName);

                String currentUrl = downloadUrl;
                int redirects = 0;
                while (redirects < 6) {
                    HttpURLConnection c = (HttpURLConnection) new URL(currentUrl).openConnection();
                    c.setRequestMethod("GET");
                    c.setConnectTimeout(12000);
                    c.setReadTimeout(30000);
                    c.setInstanceFollowRedirects(false);
                    c.setRequestProperty("User-Agent", "DiscordPro-Updater");
                    int code = c.getResponseCode();
                    if (code >= 300 && code < 400) {
                        String loc = c.getHeaderField("Location");
                        c.disconnect();
                        if (loc == null || loc.isEmpty()) {
                            throw new IllegalStateException("無效的重導向網址");
                        }
                        currentUrl = loc;
                        redirects++;
                    } else if (code >= 200 && code < 300) {
                        activeConn = c;
                        break;
                    } else {
                        c.disconnect();
                        throw new IllegalStateException("下載失敗 (HTTP " + code + ")");
                    }
                }
                if (activeConn == null) {
                    throw new IllegalStateException("重導向次數過多");
                }

                final long total = activeConn.getContentLengthLong();
                try (InputStream input = activeConn.getInputStream();
                     FileOutputStream output = new FileOutputStream(outFile)) {
                    byte[] buf = new byte[16 * 1024];
                    long readTotal = 0L;
                    long lastNotify = 0L;
                    int n;
                    while ((n = input.read(buf)) > 0) {
                        output.write(buf, 0, n);
                        readTotal += n;
                        long now = System.currentTimeMillis();
                        if (now - lastNotify >= 80L || (total > 0 && readTotal >= total)) {
                            lastNotify = now;
                            final float p = total > 0
                                ? Math.max(0f, Math.min(1f, (float) readTotal / (float) total))
                                : -1f;
                            final String label;
                            if (total > 0) {
                                label = String.format(Locale.US, "%.2f / %.2f MB (%.0f%%)",
                                    readTotal / (1024f * 1024f), total / (1024f * 1024f), p * 100f);
                            } else {
                                label = String.format(Locale.US, "已下載 %.2f MB", readTotal / (1024f * 1024f));
                            }
                            MAIN.post(() -> cb.onProgress(p, label));
                        }
                    }
                    output.flush();
                }
                final File resultFile = outFile;
                MAIN.post(() -> cb.onSuccess(resultFile));
            } catch (Throwable e) {
                final String msg = (e.getMessage() != null && !e.getMessage().isEmpty())
                    ? e.getMessage() : "下載更新檔失敗";
                MAIN.post(() -> cb.onError(msg));
            } finally {
                if (activeConn != null) activeConn.disconnect();
            }
        }).start();
    }

    public static boolean installApk(Context ctx, File apkFile) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !ctx.getPackageManager().canRequestPackageInstalls()) {
            try {
                Intent permIntent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(permIntent);
            } catch (Throwable ignored) {}
            return false;
        }
        Uri uri = ApkFileProvider.getUriForApk(ctx, apkFile);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        ctx.startActivity(intent);
        return true;
    }
}
