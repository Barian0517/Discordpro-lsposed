package com.antigravity.discordmod;

import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;

public class ModuleConfig {
    public static final String PREFS_NAME = "discord_mod_prefs";
    public static final String KEY_ANTI_RECALL = "anti_recall";
    public static final String KEY_PIN_COLLAPSE = "pin_collapse";
    public static final String KEY_FORCE_MUTUALS = "force_mutuals";
    public static final String KEY_BLOCKED_WARN = "blocked_warn";
    public static final String KEY_PUBLIC_MSG_SCAN = "public_msg_scan";
    public static final String KEY_ACCOUNT_SWITCHER = "account_switcher";
    public static final String KEY_DEBUG_LOG = "debug_log";
    public static final String KEY_LAST_SYNC_AT = "last_sync_at";

    public static final Uri CONFIG_URI = Uri.parse("content://com.antigravity.discordmod.config/settings");

    public boolean antiRecall = true;
    public boolean pinCollapse = true;
    public boolean forceMutuals = true;
    public boolean blockedWarn = true;
    public boolean publicMsgScan = true;
    public boolean accountSwitcher = true;
    public boolean debugLog = true;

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

    public String toJsConfigHeader() {
        return "globalThis.__DC_MOD_CONFIG = {"
            + "antiRecall:" + antiRecall + ","
            + "pinCollapse:" + pinCollapse + ","
            + "forceMutuals:" + forceMutuals + ","
            + "blockedWarn:" + blockedWarn + ","
            + "publicMsgScan:" + publicMsgScan + ","
            + "accountSwitcher:" + accountSwitcher + ","
            + "debugLog:" + debugLog
            + "};\n";
    }
}
