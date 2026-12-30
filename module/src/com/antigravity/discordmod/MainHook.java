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
    private static final String BRIDGE_PREFIX = "dcmod://sync/";

    private static String sModulePath;
    private static volatile Context sAppContext;
    private static volatile WeakReference<Object> sLastTarget;
    private static volatile boolean sLastTargetIsDelegate = true;
    private static volatile String sLastSourceURL = "assets://index.android.bundle";
    private static volatile boolean sReceiverRegistered = false;

    private static final Set<Object> sPreInjected = Collections.newSetFromMap(new WeakHashMap<>());
    private static final Set<Object> sMainInjected = Collections.newSetFromMap(new WeakHashMap<>());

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

        boolean hookedDelegate = hookDelegateClass(lpparam.classLoader, "h8.d");
        if (!hookedDelegate) {
            XposedBridge.log(TAG + "h8.d not found, falling back to ReactInstance JNI hooks");
            hookReactInstanceFallback(lpparam.classLoader);
        }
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
                        if (cmd != null) payload.put("cmd", cmd);
                        if (token != null) payload.put("token", token);
                        if (accountsJson != null) {
                            payload.put("accountsJson", accountsJson);
                            updateStoredAccountsInFile(accountsJson);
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
            File out = writeTempJs(CMD_TAG, js);
            if (out == null) return;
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
                        if (url == null || !url.startsWith(BRIDGE_PREFIX)) return;
                        try {
                            String encoded = url.substring(BRIDGE_PREFIX.length());
                            String jsonStr = URLDecoder.decode(encoded, "UTF-8");
                            JSONObject obj = new JSONObject(jsonStr);
                            String storeJson = obj.optString("storeJson", "");
                            if (!storeJson.isEmpty()) {
                                writeStoreJson(storeJson);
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
                    protected void afterHookedMethod(MethodHookParam param) {
                        String assetURL = (String) param.args[1];
                        if (!isMainBundlePath(assetURL)) return;
                        injectMainIfNeeded(param.thisObject, false, assetURL);
                    }
                }
            );
            XposedBridge.log(TAG + "Hooked ReactInstance fallback successfully");
        } catch (Throwable t) {
            XposedBridge.log(TAG + "ReactInstance fallback hook error: " + t);
        }
    }

    private synchronized void injectPreIfNeeded(Object target, boolean isDelegate, String origSourceURL) {
        if (sPreInjected.contains(target)) return;
        sPreInjected.add(target);
        try {
            String js = readAssetFromModule("assets/" + PRE_TAG);
            if (js == null) return;
            File out = writeTempJs(PRE_TAG, js);
            if (out == null) return;
            String preserveURL = (origSourceURL != null && !origSourceURL.isEmpty())
                ? origSourceURL
                : "assets://index.android.bundle";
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
        if (sMainInjected.contains(target)) return;
        sMainInjected.add(target);
        try {
            ModuleConfig cfg = ModuleConfig.loadFromProvider(sAppContext);
            String js = readAssetFromModule("assets/" + MAIN_TAG);
            if (js == null) return;
            String initialStore = readStoreJson();
            String storeHeader = "globalThis.__DC_MOD_INITIAL_STORE = " + initialStore + ";\n";
            String fullJs = cfg.toJsConfigHeader() + storeHeader + js;
            File out = writeTempJs(MAIN_TAG, fullJs);
            if (out == null) return;
            String preserveURL = (origSourceURL != null && !origSourceURL.isEmpty())
                ? origSourceURL
                : "assets://index.android.bundle";

            sLastTarget = new WeakReference<>(target);
            sLastTargetIsDelegate = isDelegate;
            sLastSourceURL = preserveURL;

            XposedBridge.log(TAG + "Injecting main JS (" + fullJs.length() + " bytes) preserving sourceURL=" + preserveURL);
            if (isDelegate) {
                XposedHelpers.callMethod(target, "loadScriptFromFile", out.getAbsolutePath(), preserveURL, false);
            } else {
                XposedHelpers.callMethod(target, "loadJSBundleFromFile", out.getAbsolutePath(), preserveURL);
            }
        } catch (Throwable t) {
            XposedBridge.log(TAG + "injectMain error: " + t);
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
            try (FileOutputStream fos = new FileOutputStream(f)) {
                fos.write(content.getBytes(StandardCharsets.UTF_8));
            }
            return f;
        } catch (Throwable t) {
            XposedBridge.log(TAG + "writeTempJs error: " + t);
            return null;
        }
    }

    private String readAssetFromModule(String entryPath) {
        if (sModulePath == null) {
            XposedBridge.log(TAG + "sModulePath is null!");
            return null;
        }
        try (ZipFile zf = new ZipFile(sModulePath)) {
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
