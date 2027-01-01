package com.antigravity.discordmod;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.PorterDuff;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;

public class MainActivity extends Activity {
    private static final String TARGET_PACKAGE = "com.discord";

    // Exact KernelSU / PixivPro / DuelLinkPro Dark OLED Palette
    private static final int BG_DARK = 0xFF000000;
    private static final int SURFACE_DARK = 0xFF1A1A1C;
    private static final int SURFACE_ELEVATED = 0xFF242529;
    private static final int BLUE_ACCENT = 0xFF4A90E2;
    private static final int PIXIV_BLUE = 0xFF0096FA;
    private static final int GREEN_OK = 0xFF34D399;
    private static final int RED_WARN = 0xFFF85149;
    private static final int AMBER_WARN = 0xFFE5B84B;
    private static final int PURPLE_ACCENT = 0xFFB388FF;
    private static final int ICON_TINT_DEFAULT = 0xFFD0D4DC;
    private static final int TEXT_PRIMARY = 0xFFFFFFFF;
    private static final int TEXT_SECONDARY = 0xFF8E9299;
    private static final int DIVIDER_DARK = 0xFF2A2C32;

    private static final int TAB_HOME = 0;
    private static final int TAB_FEATURES = 1;
    private static final int TAB_ACCOUNTS = 2;
    private static final int TAB_ABOUT = 3;

    private static final int SUB_NONE = 0;
    private static final int SUB_UI = 1;
    private static final int SUB_MESSAGE = 2;
    private static final int SUB_PROFILE = 3;
    private static final int SUB_DIAGNOSTICS = 4;

    private ModuleConfig config;
    private int currentTab = TAB_HOME;
    private int currentSubPage = SUB_NONE;

    private LinearLayout topBarContainer;
    private FrameLayout contentContainer;
    private LinearLayout bottomBarContainer;
    private BroadcastReceiver uiRefreshReceiver;
    private Bitmap cachedAuthorAvatar;
    private boolean checkingUpdate = false;
    private String updateStatusSub = null;
    private UpdateManager.ReleaseInfo pendingRelease = null;

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density + 0.5f);
    }

    private GradientDrawable roundedBox(int fillColor, int radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fillColor);
        d.setCornerRadius(dp(radiusDp));
        return d;
    }

    private GradientDrawable roundedBoxBorder(int fillColor, int radiusDp, int strokeColor, int strokeDp) {
        GradientDrawable d = roundedBox(fillColor, radiusDp);
        d.setStroke(dp(strokeDp), strokeColor);
        return d;
    }

    private ImageView makeVectorIcon(int resId, int sizeDp, int tintColor) {
        ImageView iv = new ImageView(this);
        Drawable d = getDrawable(resId);
        if (d != null) {
            d = d.mutate();
            d.setColorFilter(tintColor, PorterDuff.Mode.SRC_IN);
            iv.setImageDrawable(d);
        }
        iv.setLayoutParams(new LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp)));
        iv.setScaleType(ImageView.ScaleType.FIT_CENTER);
        return iv;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        config = ModuleConfig.loadFromPrefs(this);

        Window win = getWindow();
        if (win != null) {
            win.setStatusBarColor(BG_DARK);
            win.setNavigationBarColor(BG_DARK);
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG_DARK);

        LinearLayout mainColumn = new LinearLayout(this);
        mainColumn.setOrientation(LinearLayout.VERTICAL);
        mainColumn.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        topBarContainer = new LinearLayout(this);
        topBarContainer.setOrientation(LinearLayout.HORIZONTAL);
        topBarContainer.setGravity(Gravity.CENTER_VERTICAL);
        topBarContainer.setPadding(dp(20), dp(16), dp(20), dp(10));
        mainColumn.addView(topBarContainer);

        contentContainer = new FrameLayout(this);
        contentContainer.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        mainColumn.addView(contentContainer);

        root.addView(mainColumn);

        // KsuFloatingBottomBar (exact match to PixivPro & DuelLinkPro)
        bottomBarContainer = new LinearLayout(this);
        bottomBarContainer.setOrientation(LinearLayout.HORIZONTAL);
        bottomBarContainer.setGravity(Gravity.CENTER_VERTICAL);
        bottomBarContainer.setBackground(roundedBoxBorder(0xF01C1D21, 32, 0xFF2C2E35, 1));
        bottomBarContainer.setElevation(dp(14));
        bottomBarContainer.setPadding(dp(6), dp(8), dp(6), dp(8));
        FrameLayout.LayoutParams bblp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bblp.gravity = Gravity.BOTTOM;
        bblp.leftMargin = dp(16);
        bblp.rightMargin = dp(16);
        bblp.bottomMargin = dp(14);
        bottomBarContainer.setLayoutParams(bblp);
        root.addView(bottomBarContainer);

        setContentView(root);
        renderAll();

        uiRefreshReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                renderAll();
            }
        };
        IntentFilter filter = new IntentFilter(SyncReceiver.ACTION_UI_REFRESH);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(uiRefreshReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(uiRefreshReceiver, filter);
        }

        // Silent GitHub Release update check on startup
        checkUpdate(true);
    }

    @Override
    protected void onResume() {
        super.onResume();
        config = ModuleConfig.loadFromPrefs(this);
        renderAll();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (uiRefreshReceiver != null) {
            try { unregisterReceiver(uiRefreshReceiver); } catch (Throwable ignored) {}
        }
    }

    @Override
    public void onBackPressed() {
        if (currentTab == TAB_FEATURES && currentSubPage != SUB_NONE) {
            currentSubPage = SUB_NONE;
            renderAll();
            return;
        }
        if (currentTab != TAB_HOME) {
            currentTab = TAB_HOME;
            currentSubPage = SUB_NONE;
            renderAll();
            return;
        }
        super.onBackPressed();
    }

    private void switchTab(int tab, int subPage) {
        currentTab = tab;
        currentSubPage = subPage;
        renderAll();
    }

    private void renderAll() {
        renderTopBar();
        renderContent();
        renderBottomBar();
    }

    private void renderTopBar() {
        topBarContainer.removeAllViews();

        if (currentTab == TAB_FEATURES && currentSubPage != SUB_NONE) {
            ImageView backIv = makeVectorIcon(R.drawable.ic_arrow_back, 22, TEXT_PRIMARY);
            LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(dp(24), dp(24));
            blp.rightMargin = dp(14);
            backIv.setLayoutParams(blp);
            backIv.setOnClickListener(v -> {
                currentSubPage = SUB_NONE;
                renderAll();
            });
            topBarContainer.addView(backIv);
        }

        String headerTitle;
        if (currentTab == TAB_HOME) headerTitle = "DiscordPro";
        else if (currentTab == TAB_ACCOUNTS) headerTitle = "帳號管理";
        else if (currentTab == TAB_ABOUT) headerTitle = "關於";
        else {
            switch (currentSubPage) {
                case SUB_UI: headerTitle = "介面設定"; break;
                case SUB_MESSAGE: headerTitle = "訊息管理"; break;
                case SUB_PROFILE: headerTitle = "個人檔案與查詢"; break;
                case SUB_DIAGNOSTICS: headerTitle = "診斷與日誌"; break;
                default: headerTitle = "功能設定"; break;
            }
        }

        TextView tvTitle = new TextView(this);
        tvTitle.setText(headerTitle);
        tvTitle.setTextSize(24);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setTextColor(TEXT_PRIMARY);
        tvTitle.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        topBarContainer.addView(tvTitle);
    }

    private void renderContent() {
        contentContainer.removeAllViews();

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setVerticalScrollBarEnabled(false);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(16), dp(8), dp(16), dp(112));
        scroll.addView(page);

        if (currentTab == TAB_HOME) {
            buildHomeStatusPage(page);
        } else if (currentTab == TAB_FEATURES) {
            if (currentSubPage == SUB_NONE) {
                buildFeaturesHubPage(page);
            } else {
                buildFeatureSubPage(page, currentSubPage);
            }
        } else if (currentTab == TAB_ACCOUNTS) {
            buildAccountsPage(page);
        } else if (currentTab == TAB_ABOUT) {
            buildAboutPage(page);
        }

        contentContainer.addView(scroll);
    }

    private void renderBottomBar() {
        bottomBarContainer.removeAllViews();
        int savedCount = AccountStore.loadAccounts(this).size();

        int[] iconRes = {R.drawable.ic_home, R.drawable.ic_tune, R.drawable.ic_swap, R.drawable.ic_info};
        String[] labels = {"首頁", "功能", "帳號", "關於"};

        for (int i = 0; i < 4; i++) {
            final int idx = i;
            boolean selected = (currentTab == idx);
            int tint = selected ? BLUE_ACCENT : 0xFFA0A4AE;

            LinearLayout item = new LinearLayout(this);
            item.setOrientation(LinearLayout.VERTICAL);
            item.setGravity(Gravity.CENTER_HORIZONTAL);
            item.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            item.setPadding(0, dp(4), 0, dp(4));
            item.setOnClickListener(v -> switchTab(idx, SUB_NONE));

            FrameLayout iconWrap = new FrameLayout(this);
            iconWrap.setClipChildren(false);
            iconWrap.setClipToPadding(false);
            LinearLayout.LayoutParams iwlp = new LinearLayout.LayoutParams(dp(44), dp(26));
            iwlp.gravity = Gravity.CENTER_HORIZONTAL;
            iconWrap.setLayoutParams(iwlp);

            ImageView iv = makeVectorIcon(iconRes[i], 23, tint);
            FrameLayout.LayoutParams ivlp = new FrameLayout.LayoutParams(dp(23), dp(23));
            ivlp.gravity = Gravity.CENTER;
            iv.setLayoutParams(ivlp);
            iconWrap.addView(iv);

            if (i == TAB_ACCOUNTS && savedCount > 0) {
                TextView badge = new TextView(this);
                badge.setText(savedCount > 99 ? "99+" : String.valueOf(savedCount));
                badge.setTextSize(9);
                badge.setTypeface(null, Typeface.BOLD);
                badge.setTextColor(Color.WHITE);
                badge.setPadding(dp(4), dp(1), dp(4), dp(1));
                badge.setBackground(roundedBox(BLUE_ACCENT, 10));
                FrameLayout.LayoutParams blp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                blp.gravity = Gravity.TOP | Gravity.END;
                badge.setLayoutParams(blp);
                badge.setTranslationY(-dp(2));
                iconWrap.addView(badge);
            }

            item.addView(iconWrap);

            TextView tvLabel = new TextView(this);
            tvLabel.setText(labels[i]);
            tvLabel.setTextSize(10.5f);
            tvLabel.setTypeface(null, selected ? Typeface.BOLD : Typeface.NORMAL);
            tvLabel.setTextColor(tint);
            tvLabel.setGravity(Gravity.CENTER);
            tvLabel.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            tvLabel.setPadding(0, dp(2), 0, 0);
            item.addView(tvLabel);

            bottomBarContainer.addView(item);
        }
    }

    // =========================================================================
    // Page 1: Home Status Page (Exact match to PixivPro / DuelLinkPro)
    // =========================================================================
    private void buildHomeStatusPage(LinearLayout page) {
        long lastSync = ModuleConfig.loadLastSyncAt(this);
        AccountStore.Account currentAcc = AccountStore.loadCurrentAccount(this);
        List<AccountStore.Account> savedList = AccountStore.loadAccounts(this);
        boolean active = lastSync > 0 || (currentAcc != null && !currentAcc.token.isEmpty());

        int heroBg = active ? 0xFF1C3B28 : 0xFF3A1E1E;
        int heroAccent = active ? GREEN_OK : RED_WARN;

        // KSU Style Hero Status Card with 116dp bottom-right watermark icon
        FrameLayout heroFrame = new FrameLayout(this);
        heroFrame.setBackground(roundedBox(heroBg, 24));
        heroFrame.setClipToOutline(true);
        LinearLayout.LayoutParams hflp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hflp.bottomMargin = dp(14);
        heroFrame.setLayoutParams(hflp);

        ImageView watermark = makeVectorIcon(
            active ? R.drawable.ic_check_circle : R.drawable.ic_error_outline,
            116,
            (heroAccent & 0x00FFFFFF) | 0x40000000
        );
        FrameLayout.LayoutParams wlp = new FrameLayout.LayoutParams(dp(116), dp(116));
        wlp.gravity = Gravity.BOTTOM | Gravity.END;
        watermark.setLayoutParams(wlp);
        watermark.setTranslationX(dp(18));
        watermark.setTranslationY(dp(26));
        heroFrame.addView(watermark);

        LinearLayout heroCol = new LinearLayout(this);
        heroCol.setOrientation(LinearLayout.VERTICAL);
        heroCol.setPadding(dp(20), dp(22), dp(20), dp(22));

        TextView heroTitle = new TextView(this);
        heroTitle.setText(active ? "已開始運作 [LSPosed 模組]" : "模組尚未啟用");
        heroTitle.setTextSize(21);
        heroTitle.setTypeface(null, Typeface.BOLD);
        heroTitle.setTextColor(Color.WHITE);
        heroCol.addView(heroTitle);

        TextView heroSub = new TextView(this);
        heroSub.setText(active
            ? "已掛載 Discord (" + TARGET_PACKAGE + ")"
            : "請於 LSPosed 啟用並勾選 Discord");
        heroSub.setTextSize(13.5f);
        heroSub.setTextColor(active ? 0xFFD0E6D8 : 0xFFE6D0D0);
        heroSub.setPadding(0, dp(8), 0, dp(8));
        heroCol.addView(heroSub);

        LinearLayout chips = new LinearLayout(this);
        chips.setOrientation(LinearLayout.HORIZONTAL);
        int uiEnabled = (config.pinCollapse ? 1 : 0) + (config.accountSwitcher ? 1 : 0);
        chips.addView(makeStatusChip("介面增強 · " + uiEnabled + "/2", heroAccent));
        chips.addView(makeStatusChip(config.antiRecall ? "防撤回：啟用" : "防撤回：停用", PIXIV_BLUE));
        heroCol.addView(chips);

        TextView heroFoot = new TextView(this);
        heroFoot.setText(lastSync > 0
            ? "Hermes 執行階段掛載 · 雙向同步 · 上次通訊 " + formatTime(lastSync)
            : "Hermes 執行階段掛載 · 雙向同步 · 等待 Discord 啟動");
        heroFoot.setTextSize(12);
        heroFoot.setTextColor(active ? 0xFFA7C4B3 : 0xFFC4A7A7);
        heroFoot.setPadding(0, dp(10), 0, 0);
        heroCol.addView(heroFoot);

        heroFrame.addView(heroCol);
        page.addView(heroFrame);

        // KSU Style Info Card (clean spacing, NO dividers, exact match to PixivPro / DuelLinkPro)
        LinearLayout infoCard = new LinearLayout(this);
        infoCard.setOrientation(LinearLayout.VERTICAL);
        infoCard.setBackground(roundedBox(SURFACE_DARK, 22));
        infoCard.setPadding(dp(18), dp(16), dp(18), dp(16));

        addSpacedInfoRow(infoCard, false,
            R.drawable.ic_dashboard, "介面設定",
            "服務器列表：" + (config.pinCollapse ? "啟用" : "停用")
                + " · 快捷帳號切換入口：" + (config.accountSwitcher ? "啟用" : "停用"),
            v -> switchTab(TAB_FEATURES, SUB_UI)
        );

        addSpacedInfoRow(infoCard, true,
            R.drawable.ic_shield, "訊息管理",
            "訊息防撤回：" + (config.antiRecall ? "啟用" : "停用"),
            v -> switchTab(TAB_FEATURES, SUB_MESSAGE)
        );

        int profEnabled = (config.forceMutuals ? 1 : 0) + (config.blockedWarn ? 1 : 0) + (config.publicMsgScan ? 1 : 0);
        addSpacedInfoRow(infoCard, true,
            R.drawable.ic_person_search, "個人檔案與查詢",
            "已啟用 " + profEnabled + " / 3 項 · 共同關係入口 / 封鎖警示 / 公開發言查詢",
            v -> switchTab(TAB_FEATURES, SUB_PROFILE)
        );

        addSpacedInfoRow(infoCard, true,
            R.drawable.ic_swap, "帳號管理",
            (currentAcc != null ? "目前帳號：" + currentAcc.label() : "尚未同步目前帳號")
                + " · 已儲存 " + savedList.size() + " 組憑證",
            v -> switchTab(TAB_ACCOUNTS, SUB_NONE)
        );

        addSpacedInfoRow(infoCard, true,
            R.drawable.ic_apps, "目標應用版本（Discord）",
            queryDiscordAppInfo(),
            v -> launchDiscord()
        );

        addSpacedInfoRow(infoCard, true,
            R.drawable.ic_phone, "裝置與模組資訊",
            Build.MANUFACTURER + " " + Build.MODEL + " · Android " + Build.VERSION.RELEASE + " · DiscordPro " + querySelfVersion(),
            null
        );

        page.addView(infoCard);
    }

    private void addSpacedInfoRow(
        LinearLayout parent, boolean topSpace, int iconRes,
        String title, String subtitle, View.OnClickListener onClick
    ) {
        LinearLayout row = makeInfoRow(iconRes, title, subtitle, onClick);
        if (topSpace) {
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.topMargin = dp(16);
            row.setLayoutParams(lp);
        }
        parent.addView(row);
    }

    // =========================================================================
    // Page 2: Features Hub (Categorized Cards -> Sub-Pages)
    // =========================================================================
    private void buildFeaturesHubPage(LinearLayout page) {
        int uiCnt = (config.pinCollapse ? 1 : 0) + (config.accountSwitcher ? 1 : 0);
        page.addView(makeCategoryCard(
            R.drawable.ic_dashboard, uiCnt > 0 ? BLUE_ACCENT : TEXT_SECONDARY,
            "介面設定",
            "自訂服務器列表置頂、分隔線與一鍵折疊行為，以及底部導覽列快捷帳號切換入口。",
            "已啟用 " + uiCnt + " / 2 項",
            uiCnt > 0 ? BLUE_ACCENT : TEXT_SECONDARY,
            v -> switchTab(TAB_FEATURES, SUB_UI)
        ));

        int msgCnt = (config.antiRecall ? 1 : 0) + (config.translateEnabled ? 1 : 0);
        page.addView(makeCategoryCard(
            R.drawable.ic_shield, msgCnt > 0 ? GREEN_OK : TEXT_SECONDARY,
            "訊息管理",
            "管理訊息防撤回（含離線推播補回）以及多語言即時翻譯、原文與譯文快捷切換。",
            "已啟用 " + msgCnt + " / 2 項",
            msgCnt > 0 ? GREEN_OK : TEXT_SECONDARY,
            v -> switchTab(TAB_FEATURES, SUB_MESSAGE)
        ));

        int profCnt = (config.forceMutuals ? 1 : 0) + (config.blockedWarn ? 1 : 0) + (config.publicMsgScan ? 1 : 0);
        page.addView(makeCategoryCard(
            R.drawable.ic_person_search, profCnt > 0 ? AMBER_WARN : TEXT_SECONDARY,
            "個人檔案與查詢",
            "管理共同好友與共同服務器強制顯示、封鎖狀態警示提示、本地成員確認與公開發言查詢。",
            "已啟用 " + profCnt + " / 3 項",
            profCnt > 0 ? AMBER_WARN : TEXT_SECONDARY,
            v -> switchTab(TAB_FEATURES, SUB_PROFILE)
        ));

        page.addView(makeCategoryCard(
            R.drawable.ic_bug, config.debugLog ? PURPLE_ACCENT : TEXT_SECONDARY,
            "診斷與日誌",
            "控制模組執行階段除錯日誌輸出。",
            config.debugLog ? "日誌輸出：啟用" : "日誌輸出：停用",
            config.debugLog ? PURPLE_ACCENT : TEXT_SECONDARY,
            v -> switchTab(TAB_FEATURES, SUB_DIAGNOSTICS)
        ));
    }

    private void buildFeatureSubPage(LinearLayout page, int subPage) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(roundedBox(SURFACE_DARK, 22));
        card.setPadding(dp(18), dp(8), dp(18), dp(8));

        if (subPage == SUB_UI) {
            card.addView(makeSwitchRow(
                "服務器列表置頂與折疊",
                "於服務器長按選單新增「置頂／取消置頂」項目，於置頂與未置頂區域間顯示分隔線，並於列表上方提供一鍵收合與展開未置頂服務器之控制按鈕。",
                config.pinCollapse,
                checked -> {
                    config.pinCollapse = checked;
                    ModuleConfig.saveToPrefs(this, config);
                    toastRestart();
                }
            ));
            card.addView(makeDivider());
            card.addView(makeSwitchRow(
                "快捷帳號切換入口",
                "於底部導覽列通知圖示右側新增帳號切換按鈕，支援快速切換與管理已儲存之憑證。",
                config.accountSwitcher,
                checked -> {
                    config.accountSwitcher = checked;
                    ModuleConfig.saveToPrefs(this, config);
                    toastRestart();
                }
            ));
        } else if (subPage == SUB_MESSAGE) {
            card.addView(makeSwitchRow(
                "訊息防撤回",
                "攔截訊息刪除事件（MESSAGE_DELETE / MESSAGE_DELETE_BULK）與離線推播收回，保留原始文字、圖片與附件，並以 (delete) 與淡紅色底塊標記。",
                config.antiRecall,
                checked -> {
                    config.antiRecall = checked;
                    ModuleConfig.saveToPrefs(this, config);
                    toastRestart();
                }
            ));
            card.addView(makeDivider());
            card.addView(makeSwitchRow(
                "訊息翻譯系統",
                "支援長按訊息一鍵翻譯，並可於「原文／雙語對照／僅譯文」之間即時切換。",
                config.translateEnabled,
                checked -> {
                    config.translateEnabled = checked;
                    ModuleConfig.saveToPrefs(this, config);
                    pushTranslateConfigToDiscord();
                    renderAll();
                }
            ));
            card.addView(makeDivider());
            card.addView(makeSelectorRow(
                "翻譯模式",
                translateModeLabel(config.translateMode) + " · " + translateModeDesc(config.translateMode),
                v -> showTranslateModeDialog()
            ));
            card.addView(makeDivider());
            card.addView(makeSelectorRow(
                "預設目標語言",
                translateLangLabel(config.translateTargetLang),
                v -> showTranslateLangDialog()
            ));
            card.addView(makeDivider());
            card.addView(makeSelectorRow(
                "翻譯引擎",
                ModuleConfig.PROVIDER_MYMEMORY.equals(config.translateProvider)
                    ? "MyMemory 翻譯（備援引擎）"
                    : "Google 翻譯（推薦 · 免費免金鑰）",
                v -> showTranslateProviderDialog()
            ));
        } else if (subPage == SUB_PROFILE) {
            card.addView(makeSwitchRow(
                "強制顯示共同關係入口",
                "於用戶個人檔案面板強制顯示共同好友與共同服務器入口，支援直接檢視對象檔案、跳轉至服務器，以及本機逐服成員確認與結果快取。",
                config.forceMutuals,
                checked -> {
                    config.forceMutuals = checked;
                    ModuleConfig.saveToPrefs(this, config);
                    toastRestart();
                }
            ));
            card.addView(makeDivider());
            card.addView(makeSwitchRow(
                "封鎖狀態警示提示",
                "當無法從個人檔案取得共同服務器但本機成員比對有結果，或原生未顯示共同好友入口但 API 查詢到共同好友時，於檔案面板顯示警示提示框。",
                config.blockedWarn,
                checked -> {
                    config.blockedWarn = checked;
                    ModuleConfig.saveToPrefs(this, config);
                    toastRestart();
                }
            ));
            card.addView(makeDivider());
            card.addView(makeSwitchRow(
                "公開發言紀錄查詢",
                "於共同關係入口下方新增公開留言掃描按鈕，依共同服務器清單以發送者 ID 查詢公開發言總數與最後發言時間，並支援檢視與定位訊息。",
                config.publicMsgScan,
                checked -> {
                    config.publicMsgScan = checked;
                    ModuleConfig.saveToPrefs(this, config);
                    toastRestart();
                }
            ));
        } else if (subPage == SUB_DIAGNOSTICS) {
            card.addView(makeSwitchRow(
                "除錯日誌輸出 (Logcat)",
                "將模組初始化狀態、Hook 命中結果與例外資訊輸出至 ReactNativeJS 系統日誌。",
                config.debugLog,
                checked -> {
                    config.debugLog = checked;
                    ModuleConfig.saveToPrefs(this, config);
                    toastRestart();
                }
            ));
        }

        page.addView(card);

        TextView note = new TextView(this);
        note.setText("變更設定後需重新啟動 Discord 以套用。");
        note.setTextSize(12);
        note.setTextColor(TEXT_SECONDARY);
        note.setPadding(dp(6), dp(12), dp(6), 0);
        page.addView(note);
    }

    // =========================================================================
    // Page 3: Accounts Management Page
    // =========================================================================
    private void buildAccountsPage(LinearLayout page) {
        AccountStore.Account current = AccountStore.loadCurrentAccount(this);
        List<AccountStore.Account> list = AccountStore.loadAccounts(this);

        LinearLayout curCard = new LinearLayout(this);
        curCard.setOrientation(LinearLayout.VERTICAL);
        curCard.setBackground(roundedBox(SURFACE_DARK, 22));
        curCard.setPadding(dp(18), dp(18), dp(18), dp(18));
        LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        clp.bottomMargin = dp(14);
        curCard.setLayoutParams(clp);

        TextView curLabel = new TextView(this);
        curLabel.setText("目前登入帳號");
        curLabel.setTextSize(12);
        curLabel.setTextColor(TEXT_SECONDARY);
        curCard.addView(curLabel);

        TextView curName = new TextView(this);
        if (current != null && current.token != null && !current.token.isEmpty()) {
            curName.setText(current.label());
            curName.setTextColor(Color.WHITE);
        } else {
            curName.setText("尚未同步帳號資訊");
            curName.setTextColor(AMBER_WARN);
        }
        curName.setTextSize(18);
        curName.setTypeface(null, Typeface.BOLD);
        curName.setPadding(0, dp(4), 0, dp(2));
        curCard.addView(curName);

        if (current != null && current.id != null && !current.id.isEmpty()) {
            TextView curId = new TextView(this);
            curId.setText("使用者 ID：" + current.id + " · " + current.maskedToken());
            curId.setTextSize(12);
            curId.setTextColor(TEXT_SECONDARY);
            curId.setPadding(0, 0, 0, dp(14));
            curCard.addView(curId);
        } else {
            View spacer = new View(this);
            spacer.setLayoutParams(new LinearLayout.LayoutParams(1, dp(10)));
            curCard.addView(spacer);
        }

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);

        Button btnSaveCur = makePillButton("儲存目前憑證", BLUE_ACCENT);
        LinearLayout.LayoutParams b1p = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        b1p.rightMargin = dp(6);
        btnSaveCur.setLayoutParams(b1p);
        btnSaveCur.setOnClickListener(v -> saveCurrentAccount());
        btnRow.addView(btnSaveCur);

        Button btnAddToken = makePillButton("新增憑證", SURFACE_ELEVATED);
        LinearLayout.LayoutParams b2p = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        b2p.leftMargin = dp(6);
        btnAddToken.setLayoutParams(b2p);
        btnAddToken.setOnClickListener(v -> showAddTokenDialog());
        btnRow.addView(btnAddToken);

        curCard.addView(btnRow);

        Button btnCredLogin = makePillButton("正規帳密登入提取（不登出目前帳號）", 0xFF248046);
        LinearLayout.LayoutParams b3p = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        b3p.topMargin = dp(8);
        btnCredLogin.setLayoutParams(b3p);
        btnCredLogin.setOnClickListener(v -> showCredentialLoginDialog());
        curCard.addView(btnCredLogin);

        page.addView(curCard);

        LinearLayout listCard = new LinearLayout(this);
        listCard.setOrientation(LinearLayout.VERTICAL);
        listCard.setBackground(roundedBox(SURFACE_DARK, 22));
        listCard.setPadding(dp(16), dp(16), dp(16), dp(12));

        TextView listHeader = new TextView(this);
        listHeader.setText("已儲存帳號 (" + list.size() + ")");
        listHeader.setTextSize(14);
        listHeader.setTypeface(null, Typeface.BOLD);
        listHeader.setTextColor(Color.WHITE);
        listHeader.setPadding(dp(2), 0, dp(2), dp(12));
        listCard.addView(listHeader);

        if (list.isEmpty()) {
            TextView empty = new TextView(this);
            empty.setText("尚未儲存任何帳號憑證。");
            empty.setTextSize(12.5f);
            empty.setTextColor(TEXT_SECONDARY);
            empty.setPadding(dp(2), dp(4), dp(2), dp(8));
            listCard.addView(empty);
        } else {
            for (final AccountStore.Account acc : list) {
                boolean isCurrent = current != null && (
                    (!acc.id.isEmpty() && acc.id.equals(current.id)) ||
                    acc.token.equals(current.token)
                );

                LinearLayout row = new LinearLayout(this);
                row.setOrientation(LinearLayout.HORIZONTAL);
                row.setGravity(Gravity.CENTER_VERTICAL);
                row.setPadding(dp(12), dp(11), dp(12), dp(11));
                row.setBackground(isCurrent
                    ? roundedBoxBorder(SURFACE_ELEVATED, 14, BLUE_ACCENT, 1)
                    : roundedBox(0xFF121316, 14));
                LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                rlp.bottomMargin = dp(8);
                row.setLayoutParams(rlp);

                LinearLayout infoCol = new LinearLayout(this);
                infoCol.setOrientation(LinearLayout.VERTICAL);
                infoCol.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

                TextView tvName = new TextView(this);
                tvName.setText(acc.label());
                tvName.setTextSize(14.5f);
                tvName.setTypeface(null, Typeface.BOLD);
                tvName.setTextColor(Color.WHITE);
                infoCol.addView(tvName);

                TextView tvSub = new TextView(this);
                tvSub.setText(isCurrent ? "使用中 · " + acc.maskedToken() : acc.maskedToken());
                tvSub.setTextSize(11);
                tvSub.setTextColor(isCurrent ? GREEN_OK : TEXT_SECONDARY);
                infoCol.addView(tvSub);

                row.addView(infoCol);

                if (!isCurrent) {
                    Button btnSwitch = makePillButton("切換", BLUE_ACCENT);
                    LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                    slp.rightMargin = dp(6);
                    btnSwitch.setLayoutParams(slp);
                    btnSwitch.setOnClickListener(v -> sendSwitchTokenToDiscord(acc.token, acc.label()));
                    row.addView(btnSwitch);
                }

                Button btnDel = makePillButton("移除", 0xFF3A1E1E);
                btnDel.setTextColor(RED_WARN);
                btnDel.setOnClickListener(v -> {
                    AccountStore.removeAccount(this, acc.id.isEmpty() ? acc.token : acc.id);
                    syncAccountsToDiscord();
                    renderAll();
                    Toast.makeText(this, "已移除帳號：" + acc.label(), Toast.LENGTH_SHORT).show();
                });
                row.addView(btnDel);

                listCard.addView(row);
            }
        }

        page.addView(listCard);
    }

    // =========================================================================
    // Page 4: About Page (Exact match to PixivPro / DuelLinkPro)
    // =========================================================================
    private void buildAboutPage(LinearLayout page) {
        LinearLayout infoCard = new LinearLayout(this);
        infoCard.setOrientation(LinearLayout.VERTICAL);
        infoCard.setBackground(roundedBox(SURFACE_DARK, 22));
        infoCard.setPadding(dp(18), dp(14), dp(18), dp(14));
        LinearLayout.LayoutParams ilp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        ilp.bottomMargin = dp(14);
        infoCard.setLayoutParams(ilp);

        infoCard.addView(makeInfoRow(
            R.drawable.ic_info, "DiscordPro " + querySelfVersion(),
            "套件名稱：" + getPackageName() + " · 目標：" + TARGET_PACKAGE,
            null
        ));
        infoCard.addView(makeSpacedDivider());

        infoCard.addView(makeInfoRow(
            R.drawable.ic_apps, "目標應用程式：Discord",
            queryDiscordAppInfo(),
            v -> launchDiscord()
        ));
        infoCard.addView(makeSpacedDivider());

        infoCard.addView(makeInfoRow(
            R.drawable.ic_tune, "執行架構",
            "LSPosed · React Native Hermes 執行階段掛載",
            null
        ));
        infoCard.addView(makeSpacedDivider());

        String updateSub;
        if (checkingUpdate) {
            updateSub = "正在連線 GitHub 檢查最新發布...";
        } else if (pendingRelease != null) {
            updateSub = "發現新版本 " + pendingRelease.tagName + " · 點擊檢視與更新";
        } else if (updateStatusSub != null) {
            updateSub = updateStatusSub;
        } else {
            updateSub = "目前版本 v" + UpdateManager.currentVersionName(this) + " · 點擊檢查最新發布";
        }
        infoCard.addView(makeInfoRow(
            R.drawable.ic_update, "檢查更新（GitHub Release）",
            updateSub,
            v -> {
                if (pendingRelease != null) {
                    showUpdateDialog(UpdateManager.currentVersionName(this), pendingRelease);
                } else {
                    checkUpdate(false);
                }
            }
        ));
        infoCard.addView(makeSpacedDivider());

        infoCard.addView(makeInfoRow(
            R.drawable.ic_github, "開源專案頁面",
            UpdateManager.GITHUB_REPO,
            v -> openUrl(UpdateManager.GITHUB_REPO_URL)
        ));

        page.addView(infoCard);

        page.addView(makeAuthorProfileCard());
    }

    private void checkUpdate(final boolean silent) {
        if (checkingUpdate) return;
        checkingUpdate = true;
        if (!silent) {
            updateStatusSub = null;
            renderAll();
        }
        UpdateManager.checkForUpdateAsync(this, new UpdateManager.CheckCallback() {
            @Override
            public void onUpdateAvailable(String currentVersion, UpdateManager.ReleaseInfo release) {
                checkingUpdate = false;
                pendingRelease = release;
                updateStatusSub = "發現新版本 " + release.tagName + " · 點擊立即更新";
                renderAll();
                if (!isFinishing()) {
                    showUpdateDialog(currentVersion, release);
                }
            }

            @Override
            public void onUpToDate(String currentVersion, String latestVersion) {
                checkingUpdate = false;
                pendingRelease = null;
                updateStatusSub = "已是最新版本（v" + currentVersion + "）";
                renderAll();
                if (!silent) {
                    Toast.makeText(MainActivity.this, "目前已是最新版本 v" + currentVersion, Toast.LENGTH_SHORT).show();
                }
            }

            @Override
            public void onError(String message) {
                checkingUpdate = false;
                if (!silent) {
                    updateStatusSub = "檢查失敗：" + message;
                    renderAll();
                    Toast.makeText(MainActivity.this, "檢查更新失敗：" + message, Toast.LENGTH_LONG).show();
                }
            }
        });
    }

    private void showUpdateDialog(final String currentVersion, final UpdateManager.ReleaseInfo release) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(22), dp(14), dp(22), dp(8));

        String sizeText = release.apkSize > 0
            ? String.format(Locale.US, " · %.2f MB", release.apkSize / (1024f * 1024f))
            : "";
        TextView tvVer = new TextView(this);
        tvVer.setText("目前 v" + currentVersion + " → 最新 v" + release.versionName + sizeText);
        tvVer.setTextSize(12.5f);
        tvVer.setTextColor(0xFF9EA6B8);
        tvVer.setPadding(0, 0, 0, dp(10));
        box.addView(tvVer);

        ScrollView sv = new ScrollView(this);
        LinearLayout.LayoutParams svLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sv.setLayoutParams(svLp);

        TextView tvNotes = new TextView(this);
        tvNotes.setText(release.body.isEmpty() ? "包含功能改進與問題修復。" : release.body);
        tvNotes.setTextSize(13.5f);
        tvNotes.setLineSpacing(dp(3), 1f);
        tvNotes.setTextColor(0xFFDCE1EA);
        sv.addView(tvNotes);
        box.addView(sv);

        final LinearLayout progBox = new LinearLayout(this);
        progBox.setOrientation(LinearLayout.VERTICAL);
        progBox.setPadding(0, dp(12), 0, 0);
        progBox.setVisibility(View.GONE);

        final ProgressBar pb = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        pb.setMax(100);
        pb.setProgress(0);
        progBox.addView(pb);

        final TextView tvProg = new TextView(this);
        tvProg.setText("準備下載更新檔...");
        tvProg.setTextSize(12);
        tvProg.setTextColor(0xFF9EA6B8);
        tvProg.setPadding(0, dp(4), 0, 0);
        progBox.addView(tvProg);
        box.addView(progBox);

        final TextView tvErr = new TextView(this);
        tvErr.setTextSize(12.5f);
        tvErr.setTextColor(RED_WARN);
        tvErr.setPadding(0, dp(8), 0, 0);
        tvErr.setVisibility(View.GONE);
        box.addView(tvErr);

        final boolean hasApk = release.apkUrl != null && !release.apkUrl.isEmpty();
        final AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle("發現新版本 " + release.tagName)
            .setView(box)
            .setPositiveButton(hasApk ? "立即更新" : "前往 Release 頁面", null)
            .setNeutralButton("瀏覽器", (d, w) -> openUrl(release.htmlUrl))
            .setNegativeButton("稍後", null)
            .create();

        dialog.setOnShowListener(di -> {
            final Button posBtn = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            final Button negBtn = dialog.getButton(AlertDialog.BUTTON_NEGATIVE);
            final Button neuBtn = dialog.getButton(AlertDialog.BUTTON_NEUTRAL);
            posBtn.setOnClickListener(v -> {
                if (!hasApk) {
                    dialog.dismiss();
                    openUrl(release.htmlUrl);
                    return;
                }
                posBtn.setEnabled(false);
                posBtn.setText("下載中...");
                negBtn.setEnabled(false);
                neuBtn.setEnabled(false);
                dialog.setCancelable(false);
                tvErr.setVisibility(View.GONE);
                progBox.setVisibility(View.VISIBLE);
                pb.setIndeterminate(true);
                tvProg.setText("正在連線下載更新檔...");

                UpdateManager.downloadApkAsync(this, release.apkUrl, release.apkName,
                    new UpdateManager.DownloadCallback() {
                        @Override
                        public void onProgress(float progress, String label) {
                            if (progress >= 0f) {
                                pb.setIndeterminate(false);
                                pb.setProgress((int) (progress * 100f));
                            } else {
                                pb.setIndeterminate(true);
                            }
                            tvProg.setText(label);
                        }

                        @Override
                        public void onSuccess(File apkFile) {
                            posBtn.setEnabled(true);
                            posBtn.setText("安裝更新");
                            negBtn.setEnabled(true);
                            neuBtn.setEnabled(true);
                            dialog.setCancelable(true);
                            tvProg.setText("下載完成，正在啟動安裝程式...");
                            boolean started = UpdateManager.installApk(MainActivity.this, apkFile);
                            if (started) {
                                dialog.dismiss();
                            } else {
                                tvErr.setText("請先允許「安裝未知應用程式」權限，授權後再點擊「安裝更新」。");
                                tvErr.setVisibility(View.VISIBLE);
                            }
                        }

                        @Override
                        public void onError(String message) {
                            posBtn.setEnabled(true);
                            posBtn.setText("重試下載");
                            negBtn.setEnabled(true);
                            neuBtn.setEnabled(true);
                            dialog.setCancelable(true);
                            progBox.setVisibility(View.GONE);
                            tvErr.setText("下載失敗：" + message);
                            tvErr.setVisibility(View.VISIBLE);
                        }
                    });
            });
        });

        dialog.show();
    }

    private LinearLayout makeAuthorProfileCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setBackground(roundedBoxBorder(0xFF151419, 22, 0xFF2B2932, 1));
        card.setPadding(dp(18), dp(18), dp(18), dp(18));
        card.setOnClickListener(v -> openUrl("https://home.barian.moe"));

        final ImageView avatar = new ImageView(this);
        LinearLayout.LayoutParams avlp = new LinearLayout.LayoutParams(dp(78), dp(78));
        avlp.rightMargin = dp(18);
        avatar.setLayoutParams(avlp);
        avatar.setScaleType(ImageView.ScaleType.CENTER_CROP);
        avatar.setBackground(roundedBoxBorder(SURFACE_ELEVATED, 16, 0x55FFFFFF, 1));
        avatar.setClipToOutline(true);
        if (cachedAuthorAvatar != null) {
            avatar.setImageBitmap(cachedAuthorAvatar);
        } else {
            loadAuthorAvatarAsync(avatar);
        }
        card.addView(avatar);

        LinearLayout rightCol = new LinearLayout(this);
        rightCol.setOrientation(LinearLayout.VERTICAL);
        rightCol.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView name = new TextView(this);
        name.setText("幽影櫻");
        name.setTextSize(22);
        name.setTypeface(null, Typeface.BOLD);
        name.setTextColor(Color.WHITE);
        name.setPadding(0, 0, 0, dp(12));
        rightCol.addView(name);

        LinearLayout linkRow = new LinearLayout(this);
        linkRow.setOrientation(LinearLayout.HORIZONTAL);

        FrameLayout webBtn = makeCircleIconLink(R.drawable.ic_globe, "https://home.barian.moe");
        LinearLayout.LayoutParams wlp = new LinearLayout.LayoutParams(dp(40), dp(40));
        wlp.rightMargin = dp(12);
        webBtn.setLayoutParams(wlp);
        linkRow.addView(webBtn);

        FrameLayout ghBtn = makeCircleIconLink(R.drawable.ic_github, "https://github.com/Barian0517");
        ghBtn.setLayoutParams(new LinearLayout.LayoutParams(dp(40), dp(40)));
        linkRow.addView(ghBtn);

        rightCol.addView(linkRow);
        card.addView(rightCol);
        return card;
    }

    private LinearLayout makeSelectorRow(String label, String valueDesc, View.OnClickListener onClick) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, dp(12), 0, dp(12));
        row.setOnClickListener(onClick);

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvTitle = new TextView(this);
        tvTitle.setText(label);
        tvTitle.setTextSize(15.5f);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setTextColor(Color.WHITE);
        col.addView(tvTitle);

        TextView tvSub = new TextView(this);
        tvSub.setText(valueDesc);
        tvSub.setTextSize(12);
        tvSub.setLineSpacing(dp(2), 1f);
        tvSub.setTextColor(BLUE_ACCENT);
        tvSub.setPadding(0, dp(4), 0, 0);
        col.addView(tvSub);

        row.addView(col);

        ImageView chev = makeVectorIcon(R.drawable.ic_chevron_right, 18, TEXT_SECONDARY);
        LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(dp(18), dp(18));
        clp.leftMargin = dp(8);
        chev.setLayoutParams(clp);
        row.addView(chev);
        return row;
    }

    private String translateModeLabel(String mode) {
        if (ModuleConfig.MODE_AUTO_BILINGUAL.equals(mode)) return "自動雙語對照";
        if (ModuleConfig.MODE_AUTO_REPLACE.equals(mode)) return "自動替換譯文";
        return "手動長按翻譯";
    }

    private String translateModeDesc(String mode) {
        if (ModuleConfig.MODE_AUTO_BILINGUAL.equals(mode)) return "外語訊息自動於原文下方附加譯文";
        if (ModuleConfig.MODE_AUTO_REPLACE.equals(mode)) return "外語訊息自動替換為目標語言譯文";
        return "長按訊息時點擊翻譯，不自動消耗流量";
    }

    private static final String[][] TRANSLATE_LANGS = new String[][]{
        {"zh-TW", "繁體中文 (zh-TW)"},
        {"zh-CN", "簡體中文 (zh-CN)"},
        {"en", "English (en)"},
        {"ja", "日本語 (ja)"},
        {"ko", "한국어 (ko)"},
        {"fr", "Français (fr)"},
        {"de", "Deutsch (de)"},
        {"es", "Español (es)"},
    };

    private String translateLangLabel(String code) {
        for (String[] pair : TRANSLATE_LANGS) {
            if (pair[0].equalsIgnoreCase(code)) return pair[1];
        }
        return code != null ? code : "zh-TW";
    }

    private void showTranslateModeDialog() {
        final String[] keys = {
            ModuleConfig.MODE_MANUAL,
            ModuleConfig.MODE_AUTO_BILINGUAL,
            ModuleConfig.MODE_AUTO_REPLACE
        };
        final String[] labels = {
            "手動長按翻譯（按需翻譯，不自動請求）",
            "自動雙語對照（保留原文 + 下方顯示譯文）",
            "自動替換譯文（直接以譯文顯示，可切回原文）"
        };
        int checked = 0;
        for (int i = 0; i < keys.length; i++) {
            if (keys[i].equals(config.translateMode)) {
                checked = i;
                break;
            }
        }
        new AlertDialog.Builder(this)
            .setTitle("選擇翻譯模式")
            .setSingleChoiceItems(labels, checked, (dialog, which) -> {
                config.translateMode = keys[which];
                ModuleConfig.saveToPrefs(this, config);
                pushTranslateConfigToDiscord();
                renderAll();
                dialog.dismiss();
                Toast.makeText(this, "翻譯模式已更新為：" + translateModeLabel(config.translateMode), Toast.LENGTH_SHORT).show();
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private void showTranslateLangDialog() {
        final String[] labels = new String[TRANSLATE_LANGS.length];
        int checked = 0;
        for (int i = 0; i < TRANSLATE_LANGS.length; i++) {
            labels[i] = TRANSLATE_LANGS[i][1];
            if (TRANSLATE_LANGS[i][0].equalsIgnoreCase(config.translateTargetLang)) {
                checked = i;
            }
        }
        new AlertDialog.Builder(this)
            .setTitle("選擇預設目標語言")
            .setSingleChoiceItems(labels, checked, (dialog, which) -> {
                config.translateTargetLang = TRANSLATE_LANGS[which][0];
                ModuleConfig.saveToPrefs(this, config);
                pushTranslateConfigToDiscord();
                renderAll();
                dialog.dismiss();
                Toast.makeText(this, "目標語言已設為：" + TRANSLATE_LANGS[which][1], Toast.LENGTH_SHORT).show();
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private void showTranslateProviderDialog() {
        final String[] keys = {ModuleConfig.PROVIDER_GOOGLE, ModuleConfig.PROVIDER_MYMEMORY};
        final String[] labels = {
            "Google 翻譯（推薦 · 速度快、免費免金鑰）",
            "MyMemory 翻譯（備援引擎）"
        };
        int checked = ModuleConfig.PROVIDER_MYMEMORY.equals(config.translateProvider) ? 1 : 0;
        new AlertDialog.Builder(this)
            .setTitle("選擇翻譯引擎")
            .setSingleChoiceItems(labels, checked, (dialog, which) -> {
                config.translateProvider = keys[which];
                ModuleConfig.saveToPrefs(this, config);
                pushTranslateConfigToDiscord();
                renderAll();
                dialog.dismiss();
                Toast.makeText(this, "翻譯引擎已更新", Toast.LENGTH_SHORT).show();
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private void pushTranslateConfigToDiscord() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("translateEnabled", config.translateEnabled);
            obj.put("translateMode", config.translateMode);
            obj.put("translateTargetLang", config.translateTargetLang);
            obj.put("translateProvider", config.translateProvider);
            Intent intent = new Intent(SyncReceiver.ACTION_CMD_TO_DISCORD);
            intent.setPackage(TARGET_PACKAGE);
            intent.putExtra("cmd", "UPDATE_TRANSLATE_CONFIG");
            intent.putExtra("translate_config_json", obj.toString());
            sendBroadcast(intent);
        } catch (Throwable ignored) {}
    }

    private FrameLayout makeCircleIconLink(int iconRes, final String url) {
        FrameLayout box = new FrameLayout(this);
        box.setBackground(roundedBoxBorder(0xFF1F1E24, 20, 0xFF3A3842, 1));
        ImageView iv = makeVectorIcon(iconRes, 20, 0xFFE0E0E6);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(dp(20), dp(20));
        lp.gravity = Gravity.CENTER;
        iv.setLayoutParams(lp);
        box.addView(iv);
        box.setOnClickListener(v -> openUrl(url));
        return box;
    }

    private void loadAuthorAvatarAsync(final ImageView target) {
        new Thread(() -> {
            try {
                File cacheFile = new File(getCacheDir(), "author_avatar.jpg");
                Bitmap bmp = null;
                if (cacheFile.exists() && cacheFile.length() > 128) {
                    bmp = BitmapFactory.decodeFile(cacheFile.getAbsolutePath());
                }
                if (bmp == null) {
                    HttpURLConnection conn = (HttpURLConnection) new URL("https://home.barian.moe/avatar.jpg").openConnection();
                    conn.setConnectTimeout(5000);
                    conn.setReadTimeout(5000);
                    conn.setInstanceFollowRedirects(true);
                    if (conn.getResponseCode() == 200) {
                        try (InputStream is = conn.getInputStream();
                             FileOutputStream fos = new FileOutputStream(cacheFile)) {
                            byte[] buf = new byte[4096];
                            int n;
                            while ((n = is.read(buf)) != -1) fos.write(buf, 0, n);
                        }
                        bmp = BitmapFactory.decodeFile(cacheFile.getAbsolutePath());
                    }
                    conn.disconnect();
                }
                if (bmp != null) {
                    cachedAuthorAvatar = bmp;
                    final Bitmap finalBmp = bmp;
                    runOnUiThread(() -> target.setImageBitmap(finalBmp));
                }
            } catch (Throwable ignored) {}
        }).start();
    }

    // =========================================================================
    // Reusable KSU UI Builders
    // =========================================================================
    private TextView makeStatusChip(String text, int accent) {
        TextView chip = new TextView(this);
        chip.setText(text);
        chip.setTextSize(11);
        chip.setTypeface(null, Typeface.BOLD);
        chip.setTextColor(accent);
        chip.setPadding(dp(8), dp(3), dp(8), dp(3));
        int bg = (accent & 0x00FFFFFF) | 0x38000000;
        chip.setBackground(roundedBox(bg, 8));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.rightMargin = dp(8);
        chip.setLayoutParams(lp);
        return chip;
    }

    private LinearLayout makeInfoRow(int iconRes, String title, String subtitle, View.OnClickListener onClick) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        if (onClick != null) row.setOnClickListener(onClick);

        ImageView icon = makeVectorIcon(iconRes, 22, ICON_TINT_DEFAULT);
        LinearLayout.LayoutParams ilp = new LinearLayout.LayoutParams(dp(22), dp(22));
        ilp.rightMargin = dp(16);
        icon.setLayoutParams(ilp);
        row.addView(icon);

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvTitle = new TextView(this);
        tvTitle.setText(title);
        tvTitle.setTextSize(15);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setTextColor(Color.WHITE);
        col.addView(tvTitle);

        TextView tvSub = new TextView(this);
        tvSub.setText(subtitle);
        tvSub.setTextSize(12.5f);
        tvSub.setTextColor(TEXT_SECONDARY);
        tvSub.setPadding(0, dp(2), 0, 0);
        col.addView(tvSub);

        row.addView(col);

        if (onClick != null) {
            ImageView chev = makeVectorIcon(R.drawable.ic_chevron_right, 18, TEXT_SECONDARY);
            LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(dp(18), dp(18));
            clp.leftMargin = dp(8);
            chev.setLayoutParams(clp);
            row.addView(chev);
        }

        return row;
    }

    private LinearLayout makeCategoryCard(
        int iconRes, int iconTint, String title, String desc,
        String badgeText, int badgeAccent, View.OnClickListener onClick
    ) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(roundedBox(SURFACE_DARK, 22));
        card.setPadding(dp(18), dp(16), dp(18), dp(16));
        LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        clp.bottomMargin = dp(14);
        card.setLayoutParams(clp);
        card.setOnClickListener(onClick);

        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.setGravity(Gravity.CENTER_VERTICAL);

        FrameLayout iconBox = new FrameLayout(this);
        iconBox.setBackground(roundedBox((iconTint & 0x00FFFFFF) | 0x24000000, 14));
        LinearLayout.LayoutParams iblp = new LinearLayout.LayoutParams(dp(42), dp(42));
        iblp.rightMargin = dp(14);
        iconBox.setLayoutParams(iblp);
        ImageView iv = makeVectorIcon(iconRes, 22, iconTint);
        FrameLayout.LayoutParams ivlp = new FrameLayout.LayoutParams(dp(22), dp(22));
        ivlp.gravity = Gravity.CENTER;
        iv.setLayoutParams(ivlp);
        iconBox.addView(iv);
        top.addView(iconBox);

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        titleCol.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvTitle = new TextView(this);
        tvTitle.setText(title);
        tvTitle.setTextSize(16);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setTextColor(Color.WHITE);
        titleCol.addView(tvTitle);

        TextView badge = makeStatusChip(badgeText, badgeAccent);
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        blp.topMargin = dp(4);
        badge.setLayoutParams(blp);
        titleCol.addView(badge);

        top.addView(titleCol);

        ImageView chev = makeVectorIcon(R.drawable.ic_chevron_right, 20, TEXT_SECONDARY);
        top.addView(chev);

        card.addView(top);

        TextView tvDesc = new TextView(this);
        tvDesc.setText(desc);
        tvDesc.setTextSize(12.5f);
        tvDesc.setTextColor(TEXT_SECONDARY);
        tvDesc.setLineSpacing(dp(3), 1f);
        tvDesc.setPadding(0, dp(10), 0, 0);
        card.addView(tvDesc);

        return card;
    }

    private interface OnToggle {
        void onChanged(boolean checked);
    }

    // Material 3 style Pill Switch
    private FrameLayout makeM3Switch(boolean initial, final OnToggle listener) {
        final boolean[] state = {initial};
        final FrameLayout track = new FrameLayout(this);
        track.setLayoutParams(new LinearLayout.LayoutParams(dp(48), dp(28)));

        final View thumb = new View(this);
        final FrameLayout.LayoutParams tlp = new FrameLayout.LayoutParams(dp(20), dp(20));
        tlp.gravity = Gravity.CENTER_VERTICAL;
        thumb.setLayoutParams(tlp);
        track.addView(thumb);

        final Runnable applyVisual = () -> {
            if (state[0]) {
                track.setBackground(roundedBox(BLUE_ACCENT, 14));
                thumb.setBackground(roundedBox(Color.WHITE, 10));
                thumb.setTranslationX(dp(24));
            } else {
                track.setBackground(roundedBoxBorder(0xFF2C2E35, 14, 0xFF5A5D66, 1));
                thumb.setBackground(roundedBox(0xFF9BA7B4, 10));
                thumb.setTranslationX(dp(4));
            }
        };
        applyVisual.run();

        track.setOnClickListener(v -> {
            state[0] = !state[0];
            applyVisual.run();
            listener.onChanged(state[0]);
        });
        return track;
    }

    private LinearLayout makeSwitchRow(String label, String desc, boolean initial, OnToggle listener) {
        LinearLayout wrap = new LinearLayout(this);
        wrap.setOrientation(LinearLayout.VERTICAL);
        wrap.setPadding(0, dp(12), 0, dp(12));

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);

        TextView tvTitle = new TextView(this);
        tvTitle.setText(label);
        tvTitle.setTextSize(15.5f);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setTextColor(Color.WHITE);
        tvTitle.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        row.addView(tvTitle);

        row.addView(makeM3Switch(initial, listener));
        wrap.addView(row);

        TextView tvDesc = new TextView(this);
        tvDesc.setText(desc);
        tvDesc.setTextSize(12);
        tvDesc.setLineSpacing(dp(2), 1f);
        tvDesc.setTextColor(TEXT_SECONDARY);
        tvDesc.setPadding(0, dp(6), 0, 0);
        wrap.addView(tvDesc);

        return wrap;
    }

    private View makeDivider() {
        View v = new View(this);
        v.setBackgroundColor(DIVIDER_DARK);
        v.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)));
        return v;
    }

    private View makeSpacedDivider() {
        View v = new View(this);
        v.setBackgroundColor(DIVIDER_DARK);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1));
        lp.topMargin = dp(14);
        lp.bottomMargin = dp(14);
        v.setLayoutParams(lp);
        return v;
    }

    private Button makePillButton(String text, int color) {
        Button btn = new Button(this);
        btn.setText(text);
        btn.setAllCaps(false);
        btn.setTextColor(Color.WHITE);
        btn.setTextSize(13);
        btn.setTypeface(null, Typeface.BOLD);
        btn.setPadding(dp(12), dp(8), dp(12), dp(8));
        btn.setBackground(roundedBox(color, 12));
        return btn;
    }

    // =========================================================================
    // Account Actions & System Helpers
    // =========================================================================
    private void saveCurrentAccount() {
        AccountStore.Account current = AccountStore.loadCurrentAccount(this);
        if (current == null || current.token == null || current.token.isEmpty()) {
            Toast.makeText(this, "尚未同步目前帳號，請先啟動 Discord", Toast.LENGTH_LONG).show();
            return;
        }
        AccountStore.upsertAccount(this, current);
        syncAccountsToDiscord();
        renderAll();
        Toast.makeText(this, "已儲存帳號：" + current.label(), Toast.LENGTH_SHORT).show();
    }

    private void showAddTokenDialog() {
        final EditText input = new EditText(this);
        input.setHint("輸入 Discord Token");
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setSingleLine(true);

        new AlertDialog.Builder(this)
            .setTitle("新增帳號憑證")
            .setMessage("驗證 Token 後將自動取得帳號名稱與使用者 ID。")
            .setView(input)
            .setPositiveButton("驗證並儲存", (dialog, which) -> {
                String rawToken = input.getText().toString().trim().replace("\"", "").replace("'", "");
                if (rawToken.isEmpty()) {
                    Toast.makeText(this, "請輸入有效的 Token", Toast.LENGTH_SHORT).show();
                    return;
                }
                fetchAndSaveToken(rawToken, false);
            })
            .setNeutralButton("帳密登入提取", (dialog, which) -> showCredentialLoginDialog())
            .setNegativeButton("取消", null)
            .show();
    }

    private void showCredentialLoginDialog() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(20), dp(12), dp(20), dp(4));

        final EditText etLogin = new EditText(this);
        etLogin.setHint("電子郵件或手機號碼");
        etLogin.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        etLogin.setSingleLine(true);
        box.addView(etLogin);

        final EditText etPass = new EditText(this);
        etPass.setHint("密碼");
        etPass.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        etPass.setSingleLine(true);
        LinearLayout.LayoutParams plp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        plp.topMargin = dp(8);
        etPass.setLayoutParams(plp);
        box.addView(etPass);

        new AlertDialog.Builder(this)
            .setTitle("正規帳密登入提取")
            .setMessage("不會登出目前登入中的帳號，直接登入並提取目標帳號 Token。")
            .setView(box)
            .setPositiveButton("登入並儲存", (dialog, which) -> {
                String login = etLogin.getText().toString().trim();
                String pass = etPass.getText().toString();
                if (login.isEmpty() || pass.isEmpty()) {
                    Toast.makeText(this, "請輸入帳號與密碼", Toast.LENGTH_SHORT).show();
                    return;
                }
                performCredentialLogin(login, pass, false);
            })
            .setNeutralButton("登入並立即切換", (dialog, which) -> {
                String login = etLogin.getText().toString().trim();
                String pass = etPass.getText().toString();
                if (login.isEmpty() || pass.isEmpty()) {
                    Toast.makeText(this, "請輸入帳號與密碼", Toast.LENGTH_SHORT).show();
                    return;
                }
                performCredentialLogin(login, pass, true);
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private void showMfaDialog(final String ticket, final boolean switchImmediately) {
        final EditText etCode = new EditText(this);
        etCode.setHint("輸入 6 位數驗證碼或備用碼");
        etCode.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        etCode.setSingleLine(true);

        new AlertDialog.Builder(this)
            .setTitle("兩步驟驗證 (2FA)")
            .setMessage("此帳號已啟用兩步驟驗證，請輸入驗證器 6 位數代碼。")
            .setView(etCode)
            .setPositiveButton("驗證", (dialog, which) -> {
                String code = etCode.getText().toString().trim();
                if (code.isEmpty()) {
                    Toast.makeText(this, "驗證碼不能為空", Toast.LENGTH_SHORT).show();
                    return;
                }
                performMfaTotp(ticket, code, switchImmediately);
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private void performCredentialLogin(final String login, final String password, final boolean switchImmediately) {
        Toast.makeText(this, "正在登入並提取 Token...", Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL("https://discord.com/api/v9/auth/login");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setConnectTimeout(12000);
                conn.setReadTimeout(12000);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setRequestProperty("User-Agent", "Discord-Android/359024");

                JSONObject body = new JSONObject();
                body.put("login", login);
                body.put("password", password);
                body.put("undelete", false);
                byte[] outBytes = body.toString().getBytes("UTF-8");
                conn.getOutputStream().write(outBytes);

                int code = conn.getResponseCode();
                InputStream is = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
                StringBuilder sb = new StringBuilder();
                if (is != null) {
                    try (BufferedReader br = new BufferedReader(new InputStreamReader(is))) {
                        String line;
                        while ((line = br.readLine()) != null) sb.append(line);
                    }
                }
                JSONObject resp = new JSONObject(sb.toString());
                if (resp.has("captcha_key")) {
                    runOnUiThread(() -> Toast.makeText(
                        this,
                        "Discord 要求進行人機驗證，請先於正常登入完成驗證或改用 Token 匯入",
                        Toast.LENGTH_LONG
                    ).show());
                    return;
                }
                if (resp.optBoolean("mfa", false) && !resp.optString("ticket", "").isEmpty()) {
                    final String ticket = resp.optString("ticket", "");
                    runOnUiThread(() -> showMfaDialog(ticket, switchImmediately));
                    return;
                }
                String token = resp.optString("token", "");
                if (!token.isEmpty()) {
                    runOnUiThread(() -> fetchAndSaveToken(token, switchImmediately));
                    return;
                }
                final String errMsg = resp.optString("message", "登入失敗 (HTTP " + code + ")");
                runOnUiThread(() -> Toast.makeText(this, errMsg, Toast.LENGTH_LONG).show());
            } catch (Throwable t) {
                final String msg = "登入錯誤：" + t.getMessage();
                runOnUiThread(() -> Toast.makeText(this, msg, Toast.LENGTH_LONG).show());
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private void performMfaTotp(final String ticket, final String mfaCode, final boolean switchImmediately) {
        Toast.makeText(this, "正在驗證 2FA...", Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL("https://discord.com/api/v9/auth/mfa/totp");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setConnectTimeout(12000);
                conn.setReadTimeout(12000);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setRequestProperty("User-Agent", "Discord-Android/359024");

                JSONObject body = new JSONObject();
                body.put("code", mfaCode);
                body.put("ticket", ticket);
                conn.getOutputStream().write(body.toString().getBytes("UTF-8"));

                int code = conn.getResponseCode();
                InputStream is = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
                StringBuilder sb = new StringBuilder();
                if (is != null) {
                    try (BufferedReader br = new BufferedReader(new InputStreamReader(is))) {
                        String line;
                        while ((line = br.readLine()) != null) sb.append(line);
                    }
                }
                JSONObject resp = new JSONObject(sb.toString());
                String token = resp.optString("token", "");
                if (!token.isEmpty()) {
                    runOnUiThread(() -> fetchAndSaveToken(token, switchImmediately));
                    return;
                }
                final String errMsg = resp.optString("message", "2FA 驗證失敗 (HTTP " + code + ")");
                runOnUiThread(() -> Toast.makeText(this, errMsg, Toast.LENGTH_LONG).show());
            } catch (Throwable t) {
                final String msg = "2FA 驗證錯誤：" + t.getMessage();
                runOnUiThread(() -> Toast.makeText(this, msg, Toast.LENGTH_LONG).show());
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private void fetchAndSaveToken(final String token, final boolean switchImmediately) {
        Toast.makeText(this, "正在驗證憑證...", Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL("https://discord.com/api/v9/users/@me");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);
                conn.setRequestProperty("Authorization", token);
                conn.setRequestProperty("User-Agent", "Discord-Android/359024");
                int code = conn.getResponseCode();
                InputStream is = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
                StringBuilder sb = new StringBuilder();
                if (is != null) {
                    try (BufferedReader br = new BufferedReader(new InputStreamReader(is))) {
                        String line;
                        while ((line = br.readLine()) != null) sb.append(line);
                    }
                }
                if (code < 200 || code >= 300) {
                    final String errMsg = "驗證失敗 (HTTP " + code + ")";
                    runOnUiThread(() -> Toast.makeText(this, errMsg, Toast.LENGTH_LONG).show());
                    return;
                }
                JSONObject obj = new JSONObject(sb.toString());
                AccountStore.Account acc = new AccountStore.Account();
                acc.id = obj.optString("id", "");
                acc.username = obj.optString("username", "");
                acc.displayName = obj.optString("global_name", "");
                if (acc.displayName.isEmpty() || "null".equals(acc.displayName)) {
                    acc.displayName = acc.username;
                }
                acc.avatar = obj.optString("avatar", "");
                if ("null".equals(acc.avatar)) acc.avatar = "";
                acc.token = token;

                AccountStore.upsertAccount(this, acc);
                runOnUiThread(() -> {
                    syncAccountsToDiscord();
                    renderAll();
                    Toast.makeText(this, "已新增帳號：" + acc.label(), Toast.LENGTH_SHORT).show();
                    if (switchImmediately) {
                        sendSwitchTokenToDiscord(acc.token, acc.label());
                    }
                });
            } catch (Throwable t) {
                final String msg = "驗證失敗：" + t.getMessage();
                runOnUiThread(() -> Toast.makeText(this, msg, Toast.LENGTH_LONG).show());
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private void syncAccountsToDiscord() {
        Intent intent = new Intent(SyncReceiver.ACTION_CMD_TO_DISCORD);
        intent.setPackage(TARGET_PACKAGE);
        intent.putExtra("cmd", "SYNC_ACCOUNTS");
        intent.putExtra("accounts_json", AccountStore.loadAccountsJson(this));
        sendBroadcast(intent);
    }

    private void sendSwitchTokenToDiscord(String token, String label) {
        Intent intent = new Intent(SyncReceiver.ACTION_CMD_TO_DISCORD);
        intent.setPackage(TARGET_PACKAGE);
        intent.putExtra("cmd", "SWITCH_TOKEN");
        intent.putExtra("token", token);
        intent.putExtra("accounts_json", AccountStore.loadAccountsJson(this));
        sendBroadcast(intent);
        Toast.makeText(this, "正在切換至：" + label, Toast.LENGTH_SHORT).show();
        launchDiscord();
    }

    private void launchDiscord() {
        try {
            Intent launch = getPackageManager().getLaunchIntentForPackage(TARGET_PACKAGE);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(launch);
            } else {
                Toast.makeText(this, "未安裝 Discord (" + TARGET_PACKAGE + ")", Toast.LENGTH_SHORT).show();
            }
        } catch (Throwable ignored) {}
    }

    private void openUrl(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Throwable ignored) {}
    }

    private String queryDiscordAppInfo() {
        try {
            PackageInfo pkg = getPackageManager().getPackageInfo(TARGET_PACKAGE, 0);
            String verName = pkg.versionName != null ? pkg.versionName : "未知";
            long verCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? pkg.getLongVersionCode() : pkg.versionCode;
            return "v" + verName + " (" + verCode + ") · 已安裝";
        } catch (Throwable t) {
            return "尚未安裝 " + TARGET_PACKAGE;
        }
    }

    private String querySelfVersion() {
        try {
            PackageInfo pkg = getPackageManager().getPackageInfo(getPackageName(), 0);
            return "v" + (pkg.versionName != null ? pkg.versionName : "1.2.0");
        } catch (Throwable t) {
            return "v1.2.0";
        }
    }

    private String formatTime(long ts) {
        if (ts <= 0L) return "--";
        return new SimpleDateFormat("MM-dd HH:mm", Locale.getDefault()).format(new Date(ts));
    }

    private void toastRestart() {
        Toast.makeText(this, "設定已儲存，重新啟動 Discord 後生效", Toast.LENGTH_SHORT).show();
    }
}
