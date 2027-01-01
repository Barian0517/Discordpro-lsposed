package com.antigravity.discordmod;

import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;

import org.json.JSONObject;

public class ModuleConfig {
    public static final String PREFS_NAME = "discord_mod_prefs";
    public static final String KEY_ANTI_RECALL = "anti_recall";
    public static final String KEY_PIN_COLLAPSE = "pin_collapse";
    public static final String KEY_FORCE_MUTUALS = "force_mutuals";
    public static final String KEY_BLOCKED_WARN = "blocked_warn";
    public static final String KEY_PUBLIC_MSG_SCAN = "public_msg_scan";
    public static final String KEY_ACCOUNT_SWITCHER = "account_switcher";
    public static final String KEY_DEBUG_LOG = "debug_log";
    public static final String KEY_TRANSLATE_ENABLED = "translate_enabled";
    public static final String KEY_TRANSLATE_MODE = "translate_mode";
    public static final String KEY_TRANSLATE_TARGET_LANG = "translate_target_lang";
    public static final String KEY_TRANSLATE_PROVIDER = "translate_provider";
    public static final String KEY_LAST_SYNC_AT = "last_sync_at";

    public static final String MODE_MANUAL = "manual";
    public static final String MODE_AUTO_BILINGUAL = "auto_bilingual";
    public static final String MODE_AUTO_REPLACE = "auto_replace";

    public static final String PROVIDER_GOOGLE = "google";
    public static final String PROVIDER_MYMEMORY = "mymemory";

    public static final Uri CONFIG_URI = Uri.parse("content://com.antigravity.discordmod.config/settings");

    public boolean antiRecall = true;
    public boolean pinCollapse = true;
    public boolean forceMutuals = true;
    public boolean blockedWarn = true;
    public boolean publicMsgScan = true;
    public boolean accountSwitcher = true;
    public boolean debugLog = true;
    public boolean translateEnabled = true;
    public String translateMode = MODE_MANUAL;
    public String translateTargetLang = "zh-TW";
    public String translateProvider = PROVIDER_GOOGLE;

    public static ModuleConfig loadFromPrefs(Context ctx) {
        ModuleConfig cfg = new ModuleConfig();
        SharedPreferences sp = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        cfg.antiRecall = sp.getBoolean(KEY_ANTI_RECALL, true);
        cfg.pinCollapse = sp.getBoolean(KEY_PIN_COLLAPSE, true);
        cfg.forceMutuals = sp.getBoolean(KEY_FORCE_MUTUALS, true);
        cfg.blockedWarn = sp.getBoolean(KEY_BLOCKED_WARN, true);
        cfg.publicMsgScan = sp.getBoolean(KEY_PUBLIC_MSG_SCAN, true);
        cfg.accountSwitcher = sp.getBoolean(KEY_ACCOUNT_SWITCHER, true);
        cfg.debugLog = sp.getBoolean(KEY_DEBUG_LOG, true);
        cfg.translateEnabled = sp.getBoolean(KEY_TRANSLATE_ENABLED, true);
        cfg.translateMode = sp.getString(KEY_TRANSLATE_MODE, MODE_MANUAL);
        cfg.translateTargetLang = sp.getString(KEY_TRANSLATE_TARGET_LANG, "zh-TW");
        cfg.translateProvider = sp.getString(KEY_TRANSLATE_PROVIDER, PROVIDER_GOOGLE);
        return cfg;
    }

    public static void saveToPrefs(Context ctx, ModuleConfig cfg) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        sp.edit()
            .putBoolean(KEY_ANTI_RECALL, cfg.antiRecall)
            .putBoolean(KEY_PIN_COLLAPSE, cfg.pinCollapse)
            .putBoolean(KEY_FORCE_MUTUALS, cfg.forceMutuals)
            .putBoolean(KEY_BLOCKED_WARN, cfg.blockedWarn)
            .putBoolean(KEY_PUBLIC_MSG_SCAN, cfg.publicMsgScan)
            .putBoolean(KEY_ACCOUNT_SWITCHER, cfg.accountSwitcher)
            .putBoolean(KEY_DEBUG_LOG, cfg.debugLog)
            .putBoolean(KEY_TRANSLATE_ENABLED, cfg.translateEnabled)
            .putString(KEY_TRANSLATE_MODE, cfg.translateMode != null ? cfg.translateMode : MODE_MANUAL)
            .putString(KEY_TRANSLATE_TARGET_LANG, cfg.translateTargetLang != null ? cfg.translateTargetLang : "zh-TW")
            .putString(KEY_TRANSLATE_PROVIDER, cfg.translateProvider != null ? cfg.translateProvider : PROVIDER_GOOGLE)
            .apply();
    }

    public static long loadLastSyncAt(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return sp.getLong(KEY_LAST_SYNC_AT, 0L);
    }

    public static void saveLastSyncAt(Context ctx, long ts) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        sp.edit().putLong(KEY_LAST_SYNC_AT, ts).apply();
    }

    public static ModuleConfig loadFromProvider(Context ctx) {
        ModuleConfig cfg = new ModuleConfig();
        if (ctx == null) return cfg;
        Cursor c = null;
        try {
            c = ctx.getContentResolver().query(CONFIG_URI, null, null, null, null);
            if (c != null && c.moveToFirst()) {
                cfg.antiRecall = getBoolCol(c, KEY_ANTI_RECALL, true);
                cfg.pinCollapse = getBoolCol(c, KEY_PIN_COLLAPSE, true);
                cfg.forceMutuals = getBoolCol(c, KEY_FORCE_MUTUALS, true);
                cfg.blockedWarn = getBoolCol(c, KEY_BLOCKED_WARN, true);
                cfg.publicMsgScan = getBoolCol(c, KEY_PUBLIC_MSG_SCAN, true);
                cfg.accountSwitcher = getBoolCol(c, KEY_ACCOUNT_SWITCHER, true);
                cfg.debugLog = getBoolCol(c, KEY_DEBUG_LOG, true);
                cfg.translateEnabled = getBoolCol(c, KEY_TRANSLATE_ENABLED, true);
                cfg.translateMode = getStrCol(c, KEY_TRANSLATE_MODE, MODE_MANUAL);
                cfg.translateTargetLang = getStrCol(c, KEY_TRANSLATE_TARGET_LANG, "zh-TW");
                cfg.translateProvider = getStrCol(c, KEY_TRANSLATE_PROVIDER, PROVIDER_GOOGLE);
            }
        } catch (Throwable ignored) {
        } finally {
            if (c != null) {
                try { c.close(); } catch (Throwable ignored) {}
            }
        }
        return cfg;
    }

    private static boolean getBoolCol(Cursor c, String key, boolean defVal) {
        int idx = c.getColumnIndex(key);
        return idx >= 0 ? c.getInt(idx) != 0 : defVal;
    }

    private static String getStrCol(Cursor c, String key, String defVal) {
        int idx = c.getColumnIndex(key);
        if (idx < 0) return defVal;
        String val = c.getString(idx);
        return (val != null && !val.isEmpty()) ? val : defVal;
    }

    public String toJsConfigHeader() {
        return "globalThis.__DC_MOD_CONFIG = {"
            + "antiRecall:" + antiRecall + ","
            + "pinCollapse:" + pinCollapse + ","
            + "forceMutuals:" + forceMutuals + ","
            + "blockedWarn:" + blockedWarn + ","
            + "publicMsgScan:" + publicMsgScan + ","
            + "accountSwitcher:" + accountSwitcher + ","
            + "debugLog:" + debugLog + ","
            + "translateEnabled:" + translateEnabled + ","
            + "translateMode:" + JSONObject.quote(translateMode != null ? translateMode : MODE_MANUAL) + ","
            + "translateTargetLang:" + JSONObject.quote(translateTargetLang != null ? translateTargetLang : "zh-TW") + ","
            + "translateProvider:" + JSONObject.quote(translateProvider != null ? translateProvider : PROVIDER_GOOGLE)
            + "};\n";
    }
}
