# DiscordPro (LSPosed Module)

適用於 Android 版 Discord 的 LSPosed 增強模組（已針對 `Discord 359.24 - Stable` 適配與驗證），透過 React Native / Hermes 執行階段掛載提供多項介面、訊息與帳號管理功能。

## 主要功能

### 1. 介面設定（服務器列表）
- **服務器置頂**：長按服務器圖示即可置頂或取消置頂，置頂區塊與一般列表以分隔線區隔。
- **一鍵收合未置頂服務器**：點擊列表分隔列按鈕即可收合全部未置頂服務器，僅保留置頂服務器。

### 2. 訊息管理
- **防撤回（Anti-Recall）**：攔截 `MESSAGE_DELETE` / `MESSAGE_DELETE_BULK` 事件並持久化保留訊息快照，於重開或重載頻道時自動回填；同時掛鉤 FCM 推播服務（`PhoenixPushService`），支援**離線收到通知後被收回**的訊息補回，並以 `(delete)` 與淡紅色底塊標記。
- **訊息翻譯系統**：支援於應用程式內設定翻譯模式（手動長按翻譯／自動雙語對照／自動替換譯文）、預設目標語言（繁中、簡中、英、日、韓、法、德、西）與翻譯引擎（Google 翻譯／MyMemory 備援），設定可即時套用；於 Discord 長按任意訊息即可一鍵在「原文 ｜ 雙語對照 ｜ 僅譯文」之間快速切換。

### 3. 個人檔案與查詢
- **強制顯示共同好友 / 共同服務器入口**：在個人資料面板強制顯示共同資訊入口，點擊可檢視共同好友（可點擊開啟個人檔案）與共同服務器（可點擊直接跳轉）。
- **精準封鎖偵測提示**：於非好友對象且「API 無法取得共同服務器但本地比對存在」或「原生未顯示共同好友但 API 探測存在」時，自動顯示「對方可能封鎖了你」提示。
- **本地確認共同服務器（含快取）**：逐一搜尋已加入服務器的成員列表以確認目標使用者是否存在，結果依帳號快取並記錄上次掃描時間，支援手動重新掃描。
- **掃描公開留言**：依共同服務器（含本地掃描結果）搜尋目標使用者的公開發言，先彙總各服務器則數與最後發言時間，點擊可進入單一服務器結果並跳轉至原訊息。

### 4. 多帳號快捷切換
- **快捷切換按鈕**：於右下角通知按鈕右側新增 `⇄` 快捷切換鈕，無須重新啟動即可切換已儲存帳號。
- **模組內帳號管理**：支援儲存目前登入帳號 Token、輸入 Token 驗證匯入，以及**帳密登入提取**（不登出目前帳號直接提取 Token）。
- **獨立資料隔離**：置頂服務器、收合狀態與本地共同服務器快取皆依帳號獨立儲存。

### 5. 自動更新
- 啟動時自動向 GitHub Releases 檢查最新版本，亦可於「關於 → 檢查更新（GitHub Release）」手動檢查並一鍵下載安裝。

## 安裝與使用

1. 前往 [Releases](https://github.com/Barian0517/Discordpro-lsposed/releases) 下載最新版 `DiscordPro-v*.apk` 並安裝。
2. 於 LSPosed 管理器啟用 **DiscordPro**，勾選作用域 **`Discord` (`com.discord`)**。
3. 強制停止並重新啟動 Discord，再開啟 DiscordPro 應用程式調整各項設定。

## 自動編譯與發布（GitHub Actions）

本專案採用按需觸發的自動發布流程（一般 commit 不會觸發編譯）：
- **推送版本標籤**：推送 `v*` 格式的 Tag（例如 `git tag v1.2.0 && git push origin v1.2.0`）將自動編譯 APK 並建立 GitHub Release。
- **手動觸發**：亦可於 GitHub Actions 頁面選擇 `Build and Release APK` 手動執行 `workflow_dispatch`。

## 專案結構

- `module/src/com/antigravity/discordmod/`：Xposed Hook、設定頁 UI、帳號與設定同步、GitHub 自動更新管理器。
- `module/assets/`：Hermes / React Native 執行階段注入腳本（`discord_mod_pre.js`、`discord_mod_main.js`）。
- `build-ci.sh`：跨環境標準 Android SDK 編譯腳本（GitHub Actions 使用）。
- `build.sh`：本機環境編譯腳本。
