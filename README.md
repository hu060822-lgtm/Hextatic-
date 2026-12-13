# Hextatic 聯盟戰棋攻略小工具

一個繁體中文的聯盟戰棋（TFT）攻略小工具，提供：

- **陣容**：OP.GG 陣容評級（S/A/B/C）、平均名次、前四率、吃雞率、場次、羈絆、棋子與主力出裝；可釘選這局要玩的陣容
- **推薦站位與完整出裝**：每個陣容的六角棋盤站位，以及每位英雄的星級與三件裝備；顯示 OP.GG 綜合評級（OP 評級與分數）
- **菁英推薦**：高牌階玩家整理的陣容，濾掉和統計陣容重複的；重複的會在統計陣容上標「菁英推薦」
- **過渡陣容與解鎖路線**：從大成往回推前期怎麼排；大成裡有需要解鎖的英雄（例如斯米奇要等級 9、啟動 9 項羈絆）時，會多一站「解鎖站」，給出能達成解鎖條件的陣容，人口依條件彈性調整
- **陣容實驗室**：用排列組合自創羈絆完整的新陣容，可指定想玩的英雄
- **陣容規劃器**：自己挑英雄、擺站位（可拖曳）、設定星級 1～3 與每位英雄的裝備，即時算羈絆（含徽章）與總花費；可從熱門陣容或實驗室結果複製過來改，存成「我的陣容」，也能釘選到精簡模式
- **散件反查**：選手上的散件，列出能合的裝備與適合走的陣容
- **英雄**：每位英雄出現的陣容與推薦出裝
- **裝備**：成裝依平均名次排序，附合成配方、前四率、場次與常見持有者
- **海克斯**：海克斯強化 OP/S/A/B/C 評級與效果說明，可依銀色／金色／稜彩篩選
- **精簡模式**：只顯示釘選的陣容，適合邊玩邊看

同一份程式有兩種用法：

| 用法 | 說明 |
| --- | --- |
| **Windows 桌面版 (.exe)** | 置頂小視窗，可蓋在遊戲上面看攻略。到 [Releases](https://github.com/hu060822-lgtm/Hextatic-/releases/latest) 下載 |
| 網頁 | 部署在 GitHub Pages：`https://hu060822-lgtm.github.io/Hextatic-/` |
| Chrome / Edge 擴充功能 | 點瀏覽器工具列圖示就能開啟的小視窗；每次開啟都會讀 GitHub 上最新的資料，資料更新後不必重裝 |

## 桌面版 (.exe)

到 [Releases](https://github.com/hu060822-lgtm/Hextatic-/releases/latest) 下載安裝版（`Hextatic-Setup-*.exe`）或免安裝版（`Hextatic-Portable-*.exe`）。程式沒有數位簽章，第一次執行時若出現「Windows 已保護您的電腦」，請點「其他資訊」→「仍要執行」。

| 快捷鍵 | 功能 |
| --- | --- |
| `Ctrl+Shift+T` | 顯示／隱藏視窗 |
| `Ctrl+Shift+X` | 切換滑鼠穿透（開啟後滑鼠可以直接點到後面的遊戲） |
| `Ctrl+Shift+↑ / ↓` | 調整透明度 |

**功能**：陣容（可釘選）、散件反查（點選手上的散件，列出能合的裝備與適合的陣容）、英雄頁、裝備、海克斯。右上角的「精簡模式」會把視窗縮成一小條，只顯示釘選的陣容和出裝，適合邊玩邊看。

**更新**：攻略資料每次開啟與每小時自動從網路更新；程式本身用安裝版的話會自動下載新版，關閉程式時安裝。免安裝版會提示有新版，需手動下載。

系統匣圖示的右鍵選單也能切換這些功能、重設視窗位置或結束程式。遊戲請設定為 **無邊框視窗** 模式，置頂視窗才蓋得上去（獨佔全螢幕會蓋不住）。

**與 Vanguard / Riot 規範的關係**：桌面版只是一個顯示攻略資料的視窗，**不讀取或修改遊戲記憶體、不注入遊戲、不擷取遊戲畫面、不模擬滑鼠鍵盤、不自動操作**，跟開著瀏覽器看攻略是一樣的。Riot 已預設封鎖未經核准的程式存取遊戲記憶體，本工具也完全不需要這類權限。不過 Riot 政策可能變動，使用前請自行留意官方公告。

## 安裝擴充功能

1. 下載此 repo（Code → Download ZIP）並解壓縮
2. 開啟 `chrome://extensions`（Edge 為 `edge://extensions`），打開右上角「開發人員模式」
3. 點「載入未封裝項目」，選擇 `app` 資料夾

## 自動更新

`.github/workflows/update-data.yml` 每 6 小時執行一次檢查：

- **偵測到改版**（OP.GG 頁面上的版本號，例如 19.1b → 19.1c，或 Riot Data Dragon 版本號改變）→ 立即抓取新資料
- **版本沒變** → 距上次更新滿 **3 天** 才重新抓取
- 也可以到 Actions → 「更新攻略資料」→ Run workflow 手動強制更新

抓到的資料寫進 `app/data/*.json` 並自動提交，接著重新部署網頁。若抓到的資料量異常（例如 OP.GG 改版導致解析失敗），會中止並保留舊資料。

## 資料來源

- 陣容、裝備、海克斯統計：OP.GG 為機器讀取提供的 Markdown 資料頁（`op.gg/zh-tw/tft/meta-trends/comps.md`、`augments.md`、`item.md`），優先抓繁中版，失敗時退回英文版。OP.GG 的 robots.txt 允許抓取這些頁面；本工具每次更新只發出 3 個請求，並在介面標示資料來源。
- 英雄與裝備圖示：[Community Dragon](https://communitydragon.org)（取不到時以文字顯示）
- 版本偵測：Riot Data Dragon `versions.json`

本工具非 Riot Games 官方產品，與 OP.GG 亦無合作關係。

## 開發

```bash
npm test                         # 解析程式單元測試
node scripts/fetch-data.mjs      # 抓取並寫入 app/data/
node scripts/fetch-data.mjs --dry    # 只抓取驗證，不寫檔
node scripts/fetch-data.mjs --check  # 只判斷是否需要更新
npm run serve                    # 本機預覽 http://localhost:8080

cd desktop && npm install
npm start                        # 本機執行桌面版
npm run dist                     # 在 Windows 上打包 .exe（GitHub Actions 會自動做）
```

**發佈桌面版新版本**：修改 `desktop/package.json` 的 `version`（例如 1.1.0 → 1.2.0）並合併到 main，GitHub Actions 會打包、在 Windows 上測試後發佈到 Releases，已安裝的使用者會自動更新。

可用環境變數：`OPGG_LOCALE`（預設 `zh-tw`）、`REFRESH_DAYS`（預設 `3`）。
