package com.antigravity.discordmod;

import android.app.Application;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.res.AssetManager;
import android.os.Build;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Set;
import java.util.WeakHashMap;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

import de.robv.android.xposed.IXposedHookLoadPackage;
import de.robv.android.xposed.IXposedHookZygoteInit;
import de.robv.android.xposed.XC_MethodHook;
import de.robv.android.xposed.XposedBridge;
import de.robv.android.xposed.XposedHelpers;
import de.robv.android.xposed.callbacks.XC_LoadPackage;

public class MainHook implements IXposedHookZygoteInit, IXposedHookLoadPackage {
    private static final String TAG = "[DiscordMod] ";
    private static final String TARGET_PKG = "com.discord";
    private static final String MODULE_PKG = "com.antigravity.discordmod";
    private static final String PRE_TAG = "discord_mod_pre.js";
    private static final String MAIN_TAG = "discord_mod_main.js";
    private static final String CMD_TAG = "discord_mod_cmd.js";
    private static final String STORE_FILE_NAME = "discord_mod_store.json";
    private static final String PUSH_CACHE_FILE_NAME = "discord_mod_push_cache.json";
    private static final String BRIDGE_PREFIX = "dcmod://sync/";
    private static final String LOG_BRIDGE_PREFIX = "dcmod://log/";
    private static final java.util.concurrent.atomic.AtomicInteger sCmdSeq = new java.util.concurrent.atomic.AtomicInteger(0);

    private static String sModulePath;
    private static volatile Context sAppContext;
    private static volatile WeakReference<Object> sLastTarget;
    private static volatile boolean sLastTargetIsDelegate = true;
    private static volatile String sLastSourceURL = "assets://index.android.bundle";
    private static volatile boolean sReceiverRegistered = false;

    private static final Set<Object> sPreInjected = Collections.newSetFromMap(new WeakHashMap<>());
    private static final Set<Object> sMainInjected = Collections.newSetFromMap(new WeakHashMap<>());
    private static volatile long sLastPreInjectMs = 0L;
    private static volatile long sLastMainInjectMs = 0L;

    @Override
    public void initZygote(StartupParam startupParam) {
        sModulePath = startupParam.modulePath;
    }

    @Override
    public void handleLoadPackage(XC_LoadPackage.LoadPackageParam lpparam) {
        if (!TARGET_PKG.equals(lpparam.packageName)) return;
        if (!TARGET_PKG.equals(lpparam.processName)) return;

        XposedBridge.log(TAG + "Loaded in com.discord (modulePath=" + sModulePath + ")");

        // Capture Application Context & register command receiver
        try {
            XposedHelpers.findAndHookMethod(
                Application.class,
                "onCreate",
                new XC_MethodHook() {
                    @Override
                    protected void afterHookedMethod(MethodHookParam param) {
                        if (sAppContext == null && param.thisObject instanceof Context) {
                            sAppContext = ((Context) param.thisObject).getApplicationContext();
                            registerCommandReceiver(sAppContext);
                        }
                    }
                }
            );
        } catch (Throwable t) {
            XposedBridge.log(TAG + "Application.onCreate hook error: " + t);
        }

        // Hook IntentModule.openURL as lightweight JS -> Java sync bridge
        hookIntentBridge(lpparam.classLoader);

        // Hook Discord's FCM push service so messages received while Discord is closed
        // can still be recovered if deleted before the user opens the app.
        hookPushNotifications(lpparam.classLoader);

        // Hook BOTH h8.d and ReactInstance native JNI methods:
        // ART bg-dexopt can inline h8.d's 1-line wrapper into its caller, whereas
        // ReactInstance's native loadJSBundleFrom* methods can never be inlined.
        // Deduplication inside injectPreIfNeeded/injectMainIfNeeded prevents double injection.
        hookDelegateClass(lpparam.classLoader, "h8.d");
        hookReactInstanceFallback(lpparam.classLoader);
    }

    private void registerCommandReceiver(Context ctx) {
        if (sReceiverRegistered || ctx == null) return;
        sReceiverRegistered = true;
        try {
            BroadcastReceiver receiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (intent == null) return;
                    if (!SyncReceiver.ACTION_CMD_TO_DISCORD.equals(intent.getAction())) return;
                    try {
                        JSONObject payload = new JSONObject();
                        String cmd = intent.getStringExtra("cmd");
                        String token = intent.getStringExtra("token");
                        String accountsJson = intent.getStringExtra("accounts_json");
                        String translateConfigJson = intent.getStringExtra("translate_config_json");
                        if (cmd != null) payload.put("cmd", cmd);
                        if (token != null) payload.put("token", token);
                        if (accountsJson != null) {
                            payload.put("accountsJson", accountsJson);
                            updateStoredAccountsInFile(accountsJson);
                        }
                        if (translateConfigJson != null) {
                            payload.put("translateConfigJson", translateConfigJson);
                        }
                        XposedBridge.log(TAG + "Received CMD_TO_DISCORD: cmd=" + cmd);
                        executeJsCommand(payload.toString());
                    } catch (Throwable t) {
                        XposedBridge.log(TAG + "CMD_TO_DISCORD error: " + t);
                    }
                }
            };
            IntentFilter filter = new IntentFilter(SyncReceiver.ACTION_CMD_TO_DISCORD);
            if (Build.VERSION.SDK_INT >= 33) {
                ctx.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
            } else {
                ctx.registerReceiver(receiver, filter);
            }
            XposedBridge.log(TAG + "Registered CMD_TO_DISCORD receiver");
        } catch (Throwable t) {
            XposedBridge.log(TAG + "registerCommandReceiver error: " + t);
        }
    }

    private void executeJsCommand(String jsonPayload) {
        Object target = sLastTarget != null ? sLastTarget.get() : null;
        if (target == null) {
            XposedBridge.log(TAG + "executeJsCommand: no active React target");
            return;
        }
        try {
            String js = "try{globalThis.__DC_MOD_ON_NATIVE_CMD&&globalThis.__DC_MOD_ON_NATIVE_CMD("
                + JSONObject.quote(jsonPayload)
                + ");}catch(e){console.warn('[DiscordMod] cmd err: '+e);}\n";
            int seq = sCmdSeq.incrementAndGet();
            String rollingName = "discord_mod_cmd_" + seq + ".js";
            File out = writeTempJs(rollingName, js);
            if (out == null) return;
            // Clean up older cmd files (>5 back) without touching anything currently mmapped
            if (seq > 5) {
                try {
                    File old = new File(out.getParentFile(), "discord_mod_cmd_" + (seq - 5) + ".js");
                    if (old.exists()) old.delete();
                } catch (Throwable ignored) {}
            }
            if (sLastTargetIsDelegate) {
                XposedHelpers.callMethod(target, "loadScriptFromFile", out.getAbsolutePath(), sLastSourceURL, false);
            } else {
                XposedHelpers.callMethod(target, "loadJSBundleFromFile", out.getAbsolutePath(), sLastSourceURL);
            }
        } catch (Throwable t) {
            XposedBridge.log(TAG + "executeJsCommand error: " + t);
        }
    }

    private void hookIntentBridge(ClassLoader cl) {
        try {
            Class<?> intentModCls = XposedHelpers.findClass("com.facebook.react.modules.intent.IntentModule", cl);
            Class<?> promiseCls = XposedHelpers.findClass("com.facebook.react.bridge.Promise", cl);
            XposedHelpers.findAndHookMethod(
                intentModCls,
                "openURL",
                String.class, promiseCls,
                new XC_MethodHook() {
                    @Override
                    protected void beforeHookedMethod(MethodHookParam param) {
                        String url = (String) param.args[0];
                        if (url == null) return;
                        if (url.startsWith(LOG_BRIDGE_PREFIX)) {
                            try {
                                String msg = URLDecoder.decode(url.substring(LOG_BRIDGE_PREFIX.length()), "UTF-8");
                                XposedBridge.log(TAG + "[JS] " + msg);
                                Object promise = param.args[1];
                                if (promise != null) {
                                    XposedHelpers.callMethod(promise, "resolve", Boolean.TRUE);
                                }
                            } catch (Throwable ignored) {}
                            param.setResult(null);
                            return;
                        }
                        if (!url.startsWith(BRIDGE_PREFIX)) return;
                        try {
                            String encoded = url.substring(BRIDGE_PREFIX.length());
                            String jsonStr = URLDecoder.decode(encoded, "UTF-8");
                            JSONObject obj = new JSONObject(jsonStr);
                            String storeJson = obj.optString("storeJson", "");
                            if (!storeJson.isEmpty()) {
                                writeStoreJson(storeJson);
                            }
                            String pushCacheJson = obj.optString("pushCacheJson", "");
                            if (!pushCacheJson.isEmpty()) {
                                writePushCacheJson(pushCacheJson);
                            }
                            String currentJson = obj.optString("currentAccountJson", "");
                            String accountsJson = obj.optString("accountsJson", "");

                            if (sAppContext != null) {
                                Intent broadcast = new Intent(SyncReceiver.ACTION_SYNC_FROM_DISCORD);
                                broadcast.setComponent(new ComponentName(MODULE_PKG, MODULE_PKG + ".SyncReceiver"));
                                if (!currentJson.isEmpty()) {
                                    broadcast.putExtra("current_account_json", currentJson);
                                }
                                if (!accountsJson.isEmpty()) {
                                    broadcast.putExtra("accounts_json", accountsJson);
                                }
                                sAppContext.sendBroadcast(broadcast);
                            }

                            Object promise = param.args[1];
                            if (promise != null) {
                                XposedHelpers.callMethod(promise, "resolve", Boolean.TRUE);
                            }
                        } catch (Throwable t) {
                            XposedBridge.log(TAG + "IntentBridge error: " + t);
                        }
                        param.setResult(null);
                    }
                }
            );
            XposedBridge.log(TAG + "Hooked IntentModule.openURL sync bridge");
        } catch (Throwable t) {
            XposedBridge.log(TAG + "hookIntentBridge error: " + t);
        }
    }

    private boolean isMainBundlePath(String path) {
        if (path == null) return false;
        if (path.contains(PRE_TAG) || path.contains(MAIN_TAG) || path.contains(CMD_TAG)) return false;
        if (path.contains("revenge") || path.contains("vendetta") || path.contains("bunny")) return false;
        return path.contains("index.android.bundle")
            || path.contains("/otas/")
            || path.endsWith(".bundle")
            || path.endsWith(".hbc");
    }

    private boolean hookDelegateClass(ClassLoader cl, String className) {
        try {
            Class<?> delegateCls = XposedHelpers.findClass(className, cl);

            XposedHelpers.findAndHookMethod(
                delegateCls,
                "loadScriptFromFile",
                String.class, String.class, boolean.class,
                new XC_MethodHook() {
                    @Override
                    protected void beforeHookedMethod(MethodHookParam param) {
                        String fileName = (String) param.args[0];
                        String sourceURL = (String) param.args[1];
                        if (!isMainBundlePath(fileName)) return;
                        injectPreIfNeeded(param.thisObject, true, sourceURL);
                    }

                    @Override
                    protected void afterHookedMethod(MethodHookParam param) {
                        String fileName = (String) param.args[0];
                        String sourceURL = (String) param.args[1];
                        if (!isMainBundlePath(fileName)) return;
                        injectMainIfNeeded(param.thisObject, true, sourceURL);
                    }
                }
            );

            XposedHelpers.findAndHookMethod(
                delegateCls,
                "loadScriptFromAssets",
                AssetManager.class, String.class, boolean.class,
                new XC_MethodHook() {
                    @Override
                    protected void beforeHookedMethod(MethodHookParam param) {
                        String assetURL = (String) param.args[1];
                        if (!isMainBundlePath(assetURL)) return;
                        injectPreIfNeeded(param.thisObject, true, assetURL);
                    }

                    @Override
                    protected void afterHookedMethod(MethodHookParam param) {
                        String assetURL = (String) param.args[1];
                        if (!isMainBundlePath(assetURL)) return;
                        injectMainIfNeeded(param.thisObject, true, assetURL);
                    }
                }
            );

            XposedBridge.log(TAG + "Hooked JSBundleLoaderDelegate: " + className);
            return true;
        } catch (Throwable t) {
            XposedBridge.log(TAG + "Failed to hook " + className + ": " + t);
            return false;
        }
    }

    private void hookReactInstanceFallback(ClassLoader cl) {
        try {
            Class<?> riCls = XposedHelpers.findClass("com.facebook.react.runtime.ReactInstance", cl);
            XposedHelpers.findAndHookMethod(
                riCls,
                "loadJSBundleFromFile",
                String.class, String.class,
                new XC_MethodHook() {
                    @Override
                    protected void beforeHookedMethod(MethodHookParam param) {
                        String fileName = (String) param.args[0];
                        String sourceURL = (String) param.args[1];
                        if (!isMainBundlePath(fileName)) return;
                        injectPreIfNeeded(param.thisObject, false, sourceURL);
                    }

                    @Override
                    protected void afterHookedMethod(MethodHookParam param) {
                        String fileName = (String) param.args[0];
                        String sourceURL = (String) param.args[1];
                        if (!isMainBundlePath(fileName)) return;
                        injectMainIfNeeded(param.thisObject, false, sourceURL);
                    }
                }
            );
            XposedHelpers.findAndHookMethod(
                riCls,
                "loadJSBundleFromAssets",
                AssetManager.class, String.class,
                new XC_MethodHook() {
                    @Override
                    protected void beforeHookedMethod(MethodHookParam param) {
                        String assetURL = (String) param.args[1];
                        if (!isMainBundlePath(assetURL)) return;
                        injectPreIfNeeded(param.thisObject, false, assetURL);
                    }

                    @Override
                    protected void afterHookedMethod(MethodHookParam param) {
                        String assetURL = (String) param.args[1];
                        if (!isMainBundlePath(assetURL)) return;
                        injectMainIfNeeded(param.thisObject, false, assetURL);
                    }
                }
            );
            XposedBridge.log(TAG + "Hooked ReactInstance JNI methods successfully");
        } catch (Throwable t) {
            XposedBridge.log(TAG + "ReactInstance JNI hook error: " + t);
        }
    }

    private synchronized void injectPreIfNeeded(Object target, boolean isDelegate, String origSourceURL) {
        long now = System.currentTimeMillis();
        if (sPreInjected.contains(target) || (now - sLastPreInjectMs) < 3000L) return;
        sPreInjected.add(target);
        sLastPreInjectMs = now;
        try {
            String js = readAssetFromModule("assets/" + PRE_TAG);
            if (js == null) return;
            File out = writeTempJs(PRE_TAG, js);
            if (out == null) return;
            String preserveURL = (origSourceURL != null && !origSourceURL.isEmpty())
                ? origSourceURL
                : "assets://index.android.bundle";
            XposedBridge.log(TAG + "Injecting pre JS via " + (isDelegate ? "delegate" : "ReactInstance"));
            if (isDelegate) {
                XposedHelpers.callMethod(target, "loadScriptFromFile", out.getAbsolutePath(), preserveURL, false);
            } else {
                XposedHelpers.callMethod(target, "loadJSBundleFromFile", out.getAbsolutePath(), preserveURL);
            }
        } catch (Throwable t) {
            XposedBridge.log(TAG + "injectPre error: " + t);
        }
    }

    private synchronized void injectMainIfNeeded(Object target, boolean isDelegate, String origSourceURL) {
        long now = System.currentTimeMillis();
        if (sMainInjected.contains(target) || (now - sLastMainInjectMs) < 3000L) return;
        sMainInjected.add(target);
        sLastMainInjectMs = now;
        try {
            ModuleConfig cfg = ModuleConfig.loadFromProvider(sAppContext);
            String js = readAssetFromModule("assets/" + MAIN_TAG);
            if (js == null) return;
            String initialStore = readStoreJson();
            String pushCache = readPushCacheJson();
            String storeHeader = "globalThis.__DC_MOD_INITIAL_STORE = " + initialStore + ";\n"
                + "globalThis.__DC_MOD_PUSH_CACHE = " + pushCache + ";\n";
            String fullJs = cfg.toJsConfigHeader() + storeHeader + js;
            File out = writeTempJs(MAIN_TAG, fullJs);
            if (out == null) return;
            String preserveURL = (origSourceURL != null && !origSourceURL.isEmpty())
                ? origSourceURL
                : "assets://index.android.bundle";

            sLastTarget = new WeakReference<>(target);
            sLastTargetIsDelegate = isDelegate;
            sLastSourceURL = preserveURL;

            XposedBridge.log(TAG + "Injecting main JS (" + fullJs.length() + " bytes) via "
                + (isDelegate ? "delegate" : "ReactInstance") + " preserving sourceURL=" + preserveURL);
            if (isDelegate) {
                XposedHelpers.callMethod(target, "loadScriptFromFile", out.getAbsolutePath(), preserveURL, false);
            } else {
                XposedHelpers.callMethod(target, "loadJSBundleFromFile", out.getAbsolutePath(), preserveURL);
            }
        } catch (Throwable t) {
            XposedBridge.log(TAG + "injectMain error: " + t);
        }
    }

    private File getPushCacheFile() {
        File dir;
        if (sAppContext != null) {
            dir = sAppContext.getFilesDir();
        } else {
            dir = new File("/data/user/0/com.discord/files");
        }
        if (!dir.exists()) dir.mkdirs();
        return new File(dir, PUSH_CACHE_FILE_NAME);
    }

    private synchronized String readPushCacheJson() {
        try {
            File f = getPushCacheFile();
            if (!f.exists() || f.length() < 2) return "{}";
            try (InputStream is = new java.io.FileInputStream(f);
                 ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = is.read(buf)) != -1) baos.write(buf, 0, n);
                String s = new String(baos.toByteArray(), StandardCharsets.UTF_8).trim();
                if (s.startsWith("{") && s.endsWith("}")) return s;
            }
        } catch (Throwable t) {
            XposedBridge.log(TAG + "readPushCacheJson error: " + t);
        }
        return "{}";
    }

    private synchronized void writePushCacheJson(String json) {
        try {
            if (json == null || !json.trim().startsWith("{")) return;
            File f = getPushCacheFile();
            File tmp = new File(f.getParentFile(), PUSH_CACHE_FILE_NAME + "." + System.nanoTime() + ".tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(json.getBytes(StandardCharsets.UTF_8));
            }
            if (!tmp.renameTo(f)) {
                try (FileOutputStream fos = new FileOutputStream(f)) {
                    fos.write(json.getBytes(StandardCharsets.UTF_8));
                }
                tmp.delete();
            }
        } catch (Throwable t) {
            XposedBridge.log(TAG + "writePushCacheJson error: " + t);
        }
    }

    private static String mapStr(java.util.Map<?, ?> map, String key) {
        Object v = map.get(key);
        return v != null ? String.valueOf(v).trim() : "";
    }

    private static String snowflakeToIso(String snowflake) {
        try {
            long id = Long.parseLong(snowflake);
            long ms = (id >>> 22) + 1420070400000L;
            java.text.SimpleDateFormat sdf = new java.text.SimpleDateFormat(
                "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US);
            sdf.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            return sdf.format(new java.util.Date(ms));
        } catch (Throwable ignored) {
            java.text.SimpleDateFormat sdf = new java.text.SimpleDateFormat(
                "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US);
            sdf.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            return sdf.format(new java.util.Date());
        }
    }

    private synchronized void recordPushNotificationData(java.util.Map<?, ?> data) {
        if (data == null || data.isEmpty()) return;
        try {
            String chId = mapStr(data, "channel_id");
            String msgId = mapStr(data, "message_id");
            if (chId.isEmpty() || msgId.isEmpty()) return;

            String content = mapStr(data, "message_content");
            if (content.isEmpty()) content = mapStr(data, "content");
            if (content.isEmpty()) content = mapStr(data, "body");

            String userId = mapStr(data, "user_id");
            String username = mapStr(data, "user_username");
            String globalName = mapStr(data, "user_global_name");
            if (globalName.isEmpty()) globalName = mapStr(data, "sender_display_name");
            String avatar = mapStr(data, "user_avatar");
            String guildId = mapStr(data, "guild_id");
            String ts = mapStr(data, "timestamp");
            if (ts.isEmpty()) ts = snowflakeToIso(msgId);

            int msgType = 0;
            try {
                String mt = mapStr(data, "message_type");
                if (!mt.isEmpty()) msgType = Integer.parseInt(mt);
            } catch (Throwable ignored) {}

            // Fallback: some push payloads include a JSON-encoded "message" field
            String rawMsgJson = mapStr(data, "message");
            JSONObject parsedMsg = null;
            if (rawMsgJson.startsWith("{")) {
                try {
                    parsedMsg = new JSONObject(rawMsgJson);
                    if (content.isEmpty()) content = parsedMsg.optString("content", "");
                    JSONObject a = parsedMsg.optJSONObject("author");
                    if (a != null) {
                        if (userId.isEmpty()) userId = a.optString("id", "");
                        if (username.isEmpty()) username = a.optString("username", "");
                        if (globalName.isEmpty()) globalName = a.optString("global_name", "");
                        if (avatar.isEmpty()) avatar = a.optString("avatar", "");
                    }
                } catch (Throwable ignored) {}
            }

            if (userId.isEmpty()) userId = "0";
            if (username.isEmpty()) username = !globalName.isEmpty() ? globalName : "Unknown";

            JSONObject author = new JSONObject();
            author.put("id", userId);
            author.put("username", username);
            author.put("discriminator", "0");
            author.put("avatar", avatar.isEmpty() ? JSONObject.NULL : avatar);
            author.put("global_name", globalName.isEmpty() ? JSONObject.NULL : globalName);
            author.put("bot", false);
            author.put("public_flags", 0);

            JSONObject msgObj = new JSONObject();
            msgObj.put("id", msgId);
            msgObj.put("channel_id", chId);
            if (!guildId.isEmpty()) msgObj.put("guild_id", guildId);
            msgObj.put("content", content);
            msgObj.put("author", author);
            msgObj.put("timestamp", ts);
            msgObj.put("edited_timestamp", JSONObject.NULL);
            msgObj.put("tts", false);
            msgObj.put("mention_everyone", false);
            msgObj.put("mentions", new org.json.JSONArray());
            msgObj.put("mention_roles", new org.json.JSONArray());
            msgObj.put("attachments", parsedMsg != null && parsedMsg.optJSONArray("attachments") != null
                ? parsedMsg.optJSONArray("attachments") : new org.json.JSONArray());
            msgObj.put("embeds", parsedMsg != null && parsedMsg.optJSONArray("embeds") != null
                ? parsedMsg.optJSONArray("embeds") : new org.json.JSONArray());
            msgObj.put("pinned", false);
            msgObj.put("type", msgType);
            msgObj.put("flags", 0);
            msgObj.put("_dcPushAt", System.currentTimeMillis());

            JSONObject cache = new JSONObject(readPushCacheJson());
            JSONObject chMap = cache.optJSONObject(chId);
            if (chMap == null) {
                chMap = new JSONObject();
                cache.put(chId, chMap);
            }
            chMap.put(msgId, msgObj);

            // Prune to at most 150 cached push messages total
            java.util.List<String[]> entries = new java.util.ArrayList<>();
            java.util.Iterator<String> chIt = cache.keys();
            while (chIt.hasNext()) {
                String ck = chIt.next();
                JSONObject cm = cache.optJSONObject(ck);
                if (cm == null) continue;
                java.util.Iterator<String> mIt = cm.keys();
                while (mIt.hasNext()) {
                    String mk = mIt.next();
                    JSONObject item = cm.optJSONObject(mk);
                    long t = item != null ? item.optLong("_dcPushAt", 0L) : 0L;
                    entries.add(new String[]{ck, mk, String.valueOf(t)});
                }
            }
            if (entries.size() > 150) {
                java.util.Collections.sort(entries, (a, b) -> Long.compare(Long.parseLong(a[2]), Long.parseLong(b[2])));
                int removeCount = entries.size() - 150;
                for (int i = 0; i < removeCount; i++) {
                    String[] e = entries.get(i);
                    JSONObject cm = cache.optJSONObject(e[0]);
                    if (cm != null) {
                        cm.remove(e[1]);
                        if (cm.length() == 0) cache.remove(e[0]);
                    }
                }
            }

            writePushCacheJson(cache.toString());
            XposedBridge.log(TAG + "Cached offline push msg id=" + msgId + " ch=" + chId + " len=" + content.length());
        } catch (Throwable t) {
            XposedBridge.log(TAG + "recordPushNotificationData error: " + t);
        }
    }

    private static java.util.Map<String, String> extractRemoteMessageData(Object remoteMsg) {
        java.util.Map<String, String> out = new java.util.HashMap<>();
        if (remoteMsg == null) return out;
        try {
            // 1. Try any 0-arg method returning java.util.Map (handles R8-renamed getData())
            for (java.lang.reflect.Method m : remoteMsg.getClass().getDeclaredMethods()) {
                if (m.getParameterTypes().length == 0
                        && java.util.Map.class.isAssignableFrom(m.getReturnType())) {
                    m.setAccessible(true);
                    Object res = m.invoke(remoteMsg);
                    if (res instanceof java.util.Map) {
                        java.util.Map<?, ?> map = (java.util.Map<?, ?>) res;
                        for (java.util.Map.Entry<?, ?> e : map.entrySet()) {
                            if (e.getKey() != null && e.getValue() != null) {
                                out.put(String.valueOf(e.getKey()), String.valueOf(e.getValue()));
                            }
                        }
                        if (!out.isEmpty()) return out;
                    }
                }
            }
            // 2. Fallback: inspect android.os.Bundle field directly
            for (java.lang.reflect.Field f : remoteMsg.getClass().getDeclaredFields()) {
                if (android.os.Bundle.class.isAssignableFrom(f.getType())) {
                    f.setAccessible(true);
                    Object bObj = f.get(remoteMsg);
                    if (bObj instanceof android.os.Bundle) {
                        android.os.Bundle b = (android.os.Bundle) bObj;
                        for (String k : b.keySet()) {
                            Object v = b.get(k);
                            if (v instanceof String) {
                                out.put(k, (String) v);
                            }
                        }
                        if (!out.isEmpty()) return out;
                    }
                }
            }
        } catch (Throwable t) {
            XposedBridge.log(TAG + "extractRemoteMessageData error: " + t);
        }
        return out;
    }

    private void hookPushNotifications(ClassLoader cl) {
        try {
            Class<?> pushSvcCls = XposedHelpers.findClass("com.discord.phoenix_launch.PhoenixPushService", cl);
            XposedBridge.hookAllMethods(pushSvcCls, "onMessageReceived", new XC_MethodHook() {
                @Override
                protected void beforeHookedMethod(MethodHookParam param) {
                    try {
                        if (param.args == null || param.args.length == 0 || param.args[0] == null) return;
                        java.util.Map<String, String> data = extractRemoteMessageData(param.args[0]);
                        if (!data.isEmpty()) {
                            recordPushNotificationData(data);
                        }
                    } catch (Throwable t) {
                        XposedBridge.log(TAG + "PhoenixPushService hook error: " + t);
                    }
                }
            });
            XposedBridge.log(TAG + "Hooked PhoenixPushService.onMessageReceived for offline anti-recall");
        } catch (Throwable t) {
            XposedBridge.log(TAG + "hookPushNotifications error: " + t);
        }
    }

    private File getStoreFile() {
        File dir;
        if (sAppContext != null) {
            dir = sAppContext.getFilesDir();
        } else {
            dir = new File("/data/user/0/com.discord/files");
        }
        if (!dir.exists()) dir.mkdirs();
        return new File(dir, STORE_FILE_NAME);
    }

    private synchronized String readStoreJson() {
        try {
            File f = getStoreFile();
            if (!f.exists() || f.length() < 2) return "{}";
            try (InputStream is = new java.io.FileInputStream(f);
                 ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = is.read(buf)) != -1) baos.write(buf, 0, n);
                String s = new String(baos.toByteArray(), StandardCharsets.UTF_8).trim();
                if (s.startsWith("{") && s.endsWith("}")) return s;
            }
        } catch (Throwable t) {
            XposedBridge.log(TAG + "readStoreJson error: " + t);
        }
        return "{}";
    }

    private synchronized void writeStoreJson(String json) {
        try {
            if (json == null || !json.trim().startsWith("{")) return;
            File f = getStoreFile();
            try (FileOutputStream fos = new FileOutputStream(f)) {
                fos.write(json.getBytes(StandardCharsets.UTF_8));
            }
        } catch (Throwable t) {
            XposedBridge.log(TAG + "writeStoreJson error: " + t);
        }
    }

    private synchronized void updateStoredAccountsInFile(String accountsJson) {
        try {
            JSONObject store = new JSONObject(readStoreJson());
            store.put("accounts", new org.json.JSONArray(accountsJson));
            writeStoreJson(store.toString());
        } catch (Throwable t) {
            XposedBridge.log(TAG + "updateStoredAccountsInFile error: " + t);
        }
    }

    private File writeTempJs(String fileName, String content) {
        try {
            File dir;
            if (sAppContext != null) {
                dir = new File(sAppContext.getCacheDir(), "discord_mod");
            } else {
                dir = new File("/data/data/com.discord/cache/discord_mod");
            }
            if (!dir.exists()) dir.mkdirs();
            File f = new File(dir, fileName);
            File tmp = new File(dir, fileName + "." + System.nanoTime() + ".tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(content.getBytes(StandardCharsets.UTF_8));
            }
            if (!tmp.renameTo(f)) {
                try (FileOutputStream fos = new FileOutputStream(f)) {
                    fos.write(content.getBytes(StandardCharsets.UTF_8));
                }
                tmp.delete();
            }
            return f;
        } catch (Throwable t) {
            XposedBridge.log(TAG + "writeTempJs error: " + t);
            return null;
        }
    }

    private String resolveModuleApkPath() {
        if (sModulePath != null && new File(sModulePath).exists()) {
            return sModulePath;
        }
        try {
            if (sAppContext != null) {
                String livePath = sAppContext.getPackageManager()
                    .getApplicationInfo(MODULE_PKG, 0).sourceDir;
                if (livePath != null && new File(livePath).exists()) {
                    sModulePath = livePath;
                    return livePath;
                }
            }
        } catch (Throwable ignored) {}
        return sModulePath;
    }

    private String readAssetFromModule(String entryPath) {
        String apkPath = resolveModuleApkPath();
        if (apkPath == null) {
            XposedBridge.log(TAG + "sModulePath is null!");
            return null;
        }
        try (ZipFile zf = new ZipFile(apkPath)) {
            ZipEntry entry = zf.getEntry(entryPath);
            if (entry == null) {
                XposedBridge.log(TAG + "Missing asset in module APK: " + entryPath);
                return null;
            }
            try (InputStream is = zf.getInputStream(entry);
                 ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = is.read(buf)) != -1) {
                    baos.write(buf, 0, n);
                }
                return new String(baos.toByteArray(), StandardCharsets.UTF_8);
            }
        } catch (Throwable t) {
            XposedBridge.log(TAG + "readAssetFromModule error: " + t);
            return null;
        }
    }
}
