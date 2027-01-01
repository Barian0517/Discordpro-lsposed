package com.antigravity.discordmod;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class SyncReceiver extends BroadcastReceiver {
    public static final String ACTION_SYNC_FROM_DISCORD = "com.antigravity.discordmod.SYNC_FROM_DISCORD";
    public static final String ACTION_CMD_TO_DISCORD = "com.antigravity.discordmod.CMD_TO_DISCORD";
    public static final String ACTION_UI_REFRESH = "com.antigravity.discordmod.UI_REFRESH";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        if (!ACTION_SYNC_FROM_DISCORD.equals(intent.getAction())) return;

        ModuleConfig.saveLastSyncAt(context, System.currentTimeMillis());

        String currentJson = intent.getStringExtra("current_account_json");
        if (currentJson != null && !currentJson.isEmpty()) {
            AccountStore.saveCurrentAccountJson(context, currentJson);
        }

        String accountsJson = intent.getStringExtra("accounts_json");
        if (accountsJson != null && !accountsJson.isEmpty()) {
            AccountStore.mergeAccountsFromJson(context, accountsJson);
        }

        // Only push merged account list back to Discord if DiscordPro has accounts
        // that Discord didn't already send (prevents infinite sync ping-pong!).
        try {
            String mergedJson = AccountStore.loadAccountsJson(context);
            boolean needPushBack = mergedJson != null
                && !mergedJson.equals("[]")
                && (accountsJson == null || accountsJson.isEmpty() || !mergedJson.equals(accountsJson));
            if (needPushBack) {
                Intent reply = new Intent(ACTION_CMD_TO_DISCORD);
                reply.setPackage("com.discord");
                reply.putExtra("cmd", "SYNC_ACCOUNTS");
                reply.putExtra("accounts_json", mergedJson);
                context.sendBroadcast(reply);
            }
        } catch (Throwable ignored) {}

        Intent uiIntent = new Intent(ACTION_UI_REFRESH);
        uiIntent.setPackage(context.getPackageName());
        context.sendBroadcast(uiIntent);
    }
}
