package com.antigravity.discordmod;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;

public class ConfigProvider extends ContentProvider {
    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        MatrixCursor cursor = new MatrixCursor(new String[]{
            ModuleConfig.KEY_ANTI_RECALL,
            ModuleConfig.KEY_PIN_COLLAPSE,
            ModuleConfig.KEY_FORCE_MUTUALS,
            ModuleConfig.KEY_BLOCKED_WARN,
            ModuleConfig.KEY_PUBLIC_MSG_SCAN,
            ModuleConfig.KEY_ACCOUNT_SWITCHER,
            ModuleConfig.KEY_DEBUG_LOG,
            ModuleConfig.KEY_TRANSLATE_ENABLED,
            ModuleConfig.KEY_TRANSLATE_MODE,
            ModuleConfig.KEY_TRANSLATE_TARGET_LANG,
            ModuleConfig.KEY_TRANSLATE_PROVIDER
        });
        if (getContext() != null) {
            ModuleConfig cfg = ModuleConfig.loadFromPrefs(getContext());
            cursor.addRow(new Object[]{
                cfg.antiRecall ? 1 : 0,
                cfg.pinCollapse ? 1 : 0,
                cfg.forceMutuals ? 1 : 0,
                cfg.blockedWarn ? 1 : 0,
                cfg.publicMsgScan ? 1 : 0,
                cfg.accountSwitcher ? 1 : 0,
                cfg.debugLog ? 1 : 0,
                cfg.translateEnabled ? 1 : 0,
                cfg.translateMode,
                cfg.translateTargetLang,
                cfg.translateProvider
            });
        }
        return cursor;
    }

    @Override
    public String getType(Uri uri) {
        return "vnd.android.cursor.item/vnd.com.antigravity.discordmod.config";
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
