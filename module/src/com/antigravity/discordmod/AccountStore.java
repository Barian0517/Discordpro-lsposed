package com.antigravity.discordmod;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public class AccountStore {
    public static final String KEY_ACCOUNTS_JSON = "saved_accounts_json";
    public static final String KEY_CURRENT_ACCOUNT_JSON = "current_account_json";

    public static class Account {
        public String id = "";
        public String username = "";
        public String displayName = "";
        public String avatar = "";
        public String token = "";

        public JSONObject toJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("id", id == null ? "" : id);
                o.put("username", username == null ? "" : username);
                o.put("displayName", displayName == null ? "" : displayName);
                o.put("avatar", avatar == null ? "" : avatar);
                o.put("token", token == null ? "" : token);
            } catch (Throwable ignored) {}
            return o;
        }

        public static Account fromJson(JSONObject o) {
            if (o == null) return null;
            Account a = new Account();
            a.id = o.optString("id", "");
            a.username = o.optString("username", "");
            a.displayName = o.optString("displayName", "");
            if (a.displayName.isEmpty()) a.displayName = o.optString("global_name", "");
            if (a.displayName.isEmpty()) a.displayName = a.username;
            a.avatar = o.optString("avatar", "");
            a.token = o.optString("token", "");
            return a;
        }

        public String label() {
            String dn = (displayName != null && !displayName.isEmpty()) ? displayName : username;
            if (username != null && !username.isEmpty() && !username.equals(dn)) {
                return dn + " (@" + username + ")";
            }
            return dn != null && !dn.isEmpty() ? dn : id;
        }

        public String maskedToken() {
            if (token == null || token.length() < 12) return "***";
            return token.substring(0, 8) + "..." + token.substring(token.length() - 4);
        }
    }

    public static List<Account> loadAccounts(Context ctx) {
        List<Account> list = new ArrayList<>();
        try {
            SharedPreferences sp = ctx.getSharedPreferences(ModuleConfig.PREFS_NAME, Context.MODE_PRIVATE);
            String raw = sp.getString(KEY_ACCOUNTS_JSON, "[]");
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                Account a = Account.fromJson(arr.optJSONObject(i));
                if (a != null && a.token != null && !a.token.isEmpty()) {
                    list.add(a);
                }
            }
        } catch (Throwable ignored) {}
        return list;
    }

    public static String loadAccountsJson(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences(ModuleConfig.PREFS_NAME, Context.MODE_PRIVATE);
        return sp.getString(KEY_ACCOUNTS_JSON, "[]");
    }

    public static void saveAccounts(Context ctx, List<Account> list) {
        JSONArray arr = new JSONArray();
        for (Account a : list) {
            arr.put(a.toJson());
        }
        SharedPreferences sp = ctx.getSharedPreferences(ModuleConfig.PREFS_NAME, Context.MODE_PRIVATE);
        sp.edit().putString(KEY_ACCOUNTS_JSON, arr.toString()).apply();
    }

    public static void upsertAccount(Context ctx, Account acc) {
        if (acc == null || acc.token == null || acc.token.isEmpty()) return;
        List<Account> list = loadAccounts(ctx);
        boolean replaced = false;
        for (int i = 0; i < list.size(); i++) {
            Account existing = list.get(i);
            if ((!acc.id.isEmpty() && acc.id.equals(existing.id)) || acc.token.equals(existing.token)) {
                list.set(i, acc);
                replaced = true;
                break;
            }
        }
        if (!replaced) {
            list.add(acc);
        }
        saveAccounts(ctx, list);
    }

    public static void removeAccount(Context ctx, String idOrToken) {
        List<Account> list = loadAccounts(ctx);
        List<Account> next = new ArrayList<>();
        for (Account a : list) {
            if (idOrToken.equals(a.id) || idOrToken.equals(a.token)) continue;
            next.add(a);
        }
        saveAccounts(ctx, next);
    }

    public static Account loadCurrentAccount(Context ctx) {
        try {
            SharedPreferences sp = ctx.getSharedPreferences(ModuleConfig.PREFS_NAME, Context.MODE_PRIVATE);
            String raw = sp.getString(KEY_CURRENT_ACCOUNT_JSON, "");
            if (raw == null || raw.isEmpty()) return null;
            return Account.fromJson(new JSONObject(raw));
        } catch (Throwable ignored) {
            return null;
        }
    }

    public static void saveCurrentAccountJson(Context ctx, String json) {
        if (json == null || json.isEmpty()) return;
        SharedPreferences sp = ctx.getSharedPreferences(ModuleConfig.PREFS_NAME, Context.MODE_PRIVATE);
        sp.edit().putString(KEY_CURRENT_ACCOUNT_JSON, json).apply();
    }

    public static void mergeAccountsFromJson(Context ctx, String accountsJson) {
        if (accountsJson == null || accountsJson.isEmpty()) return;
        try {
            JSONArray arr = new JSONArray(accountsJson);
            for (int i = 0; i < arr.length(); i++) {
                Account a = Account.fromJson(arr.optJSONObject(i));
                if (a != null && a.token != null && !a.token.isEmpty()) {
                    upsertAccount(ctx, a);
                }
            }
        } catch (Throwable ignored) {}
    }
}
