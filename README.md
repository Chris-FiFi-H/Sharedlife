# 💰 記帳日誌

一個給 2-3 人小團體用的記帳 + 日誌共用 Web App。

## 系統架構

```mermaid
flowchart LR
    member["成員瀏覽器"]
    subgraph streamlit["Streamlit 應用程式"]
        home["app.py<br/>Email／密碼登入與註冊"]
        pages["pages/<br/>六個功能頁與應用邏輯"]
        utils["utils.py<br/>登入狀態與 Supabase client"]
        charts["pandas + Plotly<br/>資料彙總與互動圖表"]
        home --> utils
        pages --> utils
        pages --> charts
    end
    subgraph supabase["Supabase"]
        auth["Auth<br/>帳號與工作階段"]
        api["REST API"]
        db[("PostgreSQL + RLS<br/>個人資料、記帳、日誌、資產、固定收支")]
        auth -->|註冊時建立個人資料| db
        api --> db
    end
    actions["GitHub Actions<br/>每日保活排程"]
    member --> home
    member --> pages
    utils --> auth
    utils -->|帶入登入憑證存取資料| api
    actions -.->|查詢 profiles| api
```

部署說明以 [Streamlit Community Cloud](https://share.streamlit.io/) 為例。GitHub Actions 的保活排程獨立於使用者登入流程。

## 功能地圖

```mermaid
flowchart TB
    home["登入首頁<br/>註冊、登入與登出"]
    home --> ledger["我的記帳<br/>新增、刪除、日期篩選與收支摘要"]
    home --> journal["我的日誌<br/>新增、編輯與刪除"]
    home --> overview["公開總覽<br/>登入後瀏覽成員記帳、日誌與統計"]
    home --> analysis["圖表分析<br/>每日與月度趨勢、支出分類、成員比較與累計結餘"]
    home --> assets["資產模板"]
    home --> forecast["收支與預測"]
    assets --> monthly["本月資產<br/>多幣別、投資成本與帶入上月資料"]
    assets --> tracking["資產走勢與共同資產"]
    assets --> io["CSV 匯入匯出與類別管理"]
    forecast --> flows["收支設定<br/>固定收入、投資與支出"]
    forecast --> comparison["實際與預期<br/>比較資產變化與預期儲蓄"]
    forecast --> projection["資產試算<br/>1–30 年、報酬率與通膨情境"]
```

「圖表分析」使用逐筆記帳資料，「收支與預測」使用月度資產快照與固定收支設定。月度快照在「資產模板」填寫。
「收支與預測 → 收支設定」按類型列出每筆固定收支的金額、期間與備註，手機上會自動換行。點「刪除」後可取消或確認刪除。

---

## 一、設定 Supabase(約 10 分鐘)

### 1. 建立 Supabase 專案

1. 到 https://supabase.com/ 註冊(用 GitHub 帳號最快)
2. 點 **"New project"**
3. 填:
   - Project name:隨便取,例如 `accounting-journal`
   - Database password:**點「Generate a password」並把它存起來**(這份不是給 App 用的,但忘了會麻煩)
   - Region:選 **Northeast Asia (Tokyo / Singapore)** 對台灣最快
4. 等大約 1-2 分鐘建立完成

### 2. 建立資料表

1. 在左側選單點 **SQL Editor**(那個 `</>` 圖示)
2. 點 **"New query"**
3. 新專案先貼上 `supabase_schema_ALL.sql`，建立基本資料表與資產表
4. 右下角點 **"Run"**(或 Ctrl+Enter)
5. 再用一個新查詢執行 `supabase_schema_v6.sql`，建立「收支與預測」使用的固定收支表
6. 執行 `supabase_schema_v7.sql`，安裝本月資產儲存與 CSV 整月覆蓋使用的函式。既有專案請在部署新版 App 前先執行這份 SQL。

> 資產類別管理有「指定成員」分享介面。這個功能另需 `asset_categories.visibility` 欄位、`asset_category_shares` 資料表與相應的 RLS 規則。repo 內的 SQL 提供公開／私人設定，尚未包含指定分享的完整建表與權限設定。

### 3. 關掉 email 確認(2-3 人小團體建議關)

預設情況下,註冊後 Supabase 會寄確認信,點了才能登入。對小團體來說太麻煩,可以關掉:

1. 左側選單 → **Authentication** → **Providers**
2. 找到 **Email**,點開
3. 把 **"Confirm email"** 切到關閉
4. 點 **Save**

> 之後就可以註冊完直接登入。

### 4. 取得 API 金鑰

1. 左側選單最下面 → **Project Settings** → **API Keys**
2. 你會看到兩個東西需要記下來:
   - **Project URL**:類似 `https://abcdefgh.supabase.co`
   - **anon public** key:很長一串以 `eyJ...` 開頭的字串

> ⚠️ **不要用 service_role key**,那個有完整權限,用了就等於把資料庫全開。一律用 **anon** key。

---

## 二、本地測試(約 5 分鐘)

### 1. 安裝 Python(如果還沒裝)

下載 Python 3.9 或更新版本:https://www.python.org/downloads/

> Windows 安裝時記得勾「Add Python to PATH」

開終端機(Windows 按 `Win+R` 輸入 `cmd`;Mac 開「終端機」),確認:

```bash
python --version
# 應該看到 Python 3.9 以上
```

### 2. 進入專案資料夾、建立虛擬環境

```bash
cd accounting_journal_app

# 建虛擬環境(就是一個獨立的 Python 環境,不會弄髒你電腦的全域環境)
python -m venv venv

# 啟動虛擬環境
# Windows:
venv\Scripts\activate
# Mac/Linux:
source venv/bin/activate
```

啟動後你的命令列前面會出現 `(venv)` 字樣。

### 3. 安裝套件

```bash
pip install -r requirements.txt
```

第一次會跑個一兩分鐘,下載 Streamlit、Supabase 等套件。

### 4. 設定 Supabase 金鑰

把 `.streamlit/secrets.toml.example` 複製成 `.streamlit/secrets.toml`:

```bash
# Mac/Linux:
cp .streamlit/secrets.toml.example .streamlit/secrets.toml

# Windows (PowerShell):
Copy-Item .streamlit/secrets.toml.example .streamlit/secrets.toml
```

打開 `.streamlit/secrets.toml`,填入剛剛從 Supabase 拿到的 URL 和 anon key:

```toml
SUPABASE_URL = "https://abcdefgh.supabase.co"
SUPABASE_ANON_KEY = "eyJhbGc..."
```

### 5. 跑起來

```bash
streamlit run app.py
```

瀏覽器會自動開 `http://localhost:8501`,看到登入頁就成功了!

第一次先點「註冊」建一個帳號,然後登入就可以開始用。

---

## 三、部署到 Streamlit Cloud(免費,約 5 分鐘)

讓你跟朋友從手機就能用。

### 1. 推到 GitHub

如果還沒裝 Git:https://git-scm.com/downloads

```bash
# 在專案資料夾內
git init
git add .
git commit -m "first commit"
```

到 https://github.com 建一個新 repo(可以選 private,不會被別人看到),按照頁面指示推上去:

```bash
git remote add origin https://github.com/你的帳號/repo名字.git
git branch -M main
git push -u origin main
```

> ✅ `secrets.toml` 已經被 `.gitignore` 擋掉,不會被推上去。

### 2. 部署

1. 到 https://share.streamlit.io/
2. 用 GitHub 帳號登入
3. 點 **"New app"**
4. 選你剛剛推的 repo
5. **Main file path** 填 `app.py`
6. 點 **"Advanced settings"**,在 **Secrets** 欄位貼上:

   ```toml
   SUPABASE_URL = "https://abcdefgh.supabase.co"
   SUPABASE_ANON_KEY = "eyJhbGc..."
   ```

7. 點 **"Deploy"**

等個 1-3 分鐘,你會拿到一個網址像 `https://你的-app-名.streamlit.app`,把它傳給你的 2-3 個朋友就能一起用了。

手機開這網址就能用,加到主畫面變成 PWA 體驗也行。

---

## 四、檔案結構說明

```
accounting_journal_app/
├── app.py                        ← 入口檔(登入/註冊)
├── utils.py                      ← 共用函式(Supabase 連線、登入檢查)
├── pages/                        ← Streamlit 自動把這裡的檔案變成左側選單
│   ├── 1_💰_我的記帳.py
│   ├── 2_📔_我的日誌.py
│   ├── 3_🌐_公開總覽.py
│   ├── 4_📊_圖表分析.py
│   ├── 5_📋_資產模板.py
│   └── 6_💼_收支與預測.py
├── .streamlit/
│   ├── secrets.toml.example      ← 設定範本
│   └── secrets.toml              ← 你自己的設定(.gitignore 會擋)
├── supabase_schema_ALL.sql       ← 基本資料表與資產表（合併 v1–v3）
├── supabase_schema_v6.sql        ← 固定收支資料表
├── .github/workflows/
│   └── keep-supabase-alive.yml    ← Supabase 保活排程
├── requirements.txt              ← Python 套件清單
├── .gitignore
└── README.md
```

---

## 五、想自己改怎麼做?

幾個常見的客製化:

### 改分類項目
打開 `pages/1_💰_我的記帳.py`,改最上面這兩個 list:

```python
CATEGORIES_EXPENSE = ["飲食", "交通", "娛樂", ...]   # 改這裡
CATEGORIES_INCOME = ["薪水", "獎金", ...]            # 跟這裡
```

### 加新欄位(例如「付款方式」)
1. 到 Supabase SQL Editor 執行:
   ```sql
   alter table transactions add column payment_method text;
   ```
2. 在 `pages/1_💰_我的記帳.py` 的新增表單加一個 `st.selectbox`
3. 在 insert 時把它放進去

### 加新頁面
在 `pages/` 資料夾新增一個檔案,命名格式 `<數字>_<emoji>_<頁面名>.py`,Streamlit 會自動偵測加到左側選單。

---

## 六、常見問題

**Q:登入時跳「Email not confirmed」**
A:Supabase Dashboard → Authentication → Providers → Email,把 **Confirm email** 關掉。

**Q:註冊後在公開頁看不到自己的名字**
A:檢查 `supabase_schema.sql` 是不是有完整跑成功(尤其是最後的 trigger)。可以到 Supabase → Table Editor → profiles 看你的帳號有沒有出現。

**Q:Streamlit Cloud 上跑不起來**
A:檢查兩件事 ——(1) Secrets 有沒有貼對 (2) `requirements.txt` 有沒有推上 GitHub。

**Q:可以從手機用嗎?**
A:可以,Streamlit 預設就響應式設計。直接在手機瀏覽器開網址就好,iOS/Android 都能加到主畫面。

---

## 七、資源限額(都很夠 2-3 人用)

| 服務 | 免費額度 | 你會用到的 |
|------|---------|-----------|
| Supabase | 500 MB 資料庫、50K MAU、5 GB 流量/月 | <1% |
| Streamlit Cloud | 無限 app、1 GB 記憶體、社群 cluster | 完全夠 |

只要不是要做給 1000 個人用,免費用一輩子都不會超過。

## 資產比較與圖表架構

```mermaid
flowchart LR
    Web[Streamlit 資產走勢] --> DB[(Supabase 月資產與帳戶分類)]
    Bot[Telegram 私聊與功能選單] --> Edge[telegram-ledger Edge Function]
    Bot -->|帶入起月與迄月| Mini[GitHub Pages Telegram Mini App]
    Mini -->|驗證 Telegram 私聊身分| Edge
    Edge --> DB
    Edge -->|資產分類彙總或明確提交的問題| AI[Gemini]
```

- 網站以 Python、Streamlit、pandas 和 Plotly 顯示資產增減及分類明細。
- Telegram 由 Deno Edge Function 接收指令。Mini App 使用原生 HTML 和 JavaScript，透過既有 Supabase 端點查詢同一帳本。
- Edge Function 的 `assetRate` 和 `sameCoverage` 集中處理換算與月份比較，供資產圖表和 Gemini 資產分析使用。網站按相同原則檢查資料。
- 差額需要相鄰月份有相同帳戶、有效金額和匯率。個人視圖還會檢查當前啟用的帳戶。Mini App 的已填小計可展開核對帳戶與匯率，缺漏或不可比較時會提示。
- 驗證可執行 `python -m unittest discover -s tests`、`node telegram/test.mjs`、`node telegram/monthly-test.mjs` 及 `node telegram/charts-test.mjs`。圖表測試需要 jsdom。

### Mini App 獨立部署
- 在 GitHub 的 Settings → Pages 將 Source 設為 GitHub Actions，再執行 Telegram Mini App Pages 工作流程。
- 工作流程只發布圖表及資產表單的 HTML，並填入公開 API 端點。資產資料仍由 Edge Function 驗證 Telegram 簽章與擁有者後提供。
- 先確認 Pages 的圖表與表單回傳 HTTP 200，再發布更新後的 telegram-ledger，讓機器人開始使用新網址。

網站的亮色與深色配色和基準字級由 `.streamlit/config.toml` 管理。首頁與功能頁使用 `utils.py` 的共用樣式管理手機留白、按鈕觸控區和指標卡的欄數。

網站的 `asset_analysis.py` 同時供月度來源圖及區間摘要判斷月份是否可比較。畫面可展開查看缺月、缺帳戶或無效匯率等原因。

```mermaid
flowchart LR
    DB[(Supabase)] --> Page[Streamlit 資產頁]
    Page --> Analysis[asset_analysis.py]
    Analysis --> Summary[區間比較]
    Analysis --> Detail[月度增減與帳戶明細]
    Tests[Python 單元測試] --> Analysis
```

### Telegram 問 Gemini

在綁定帳號的 Telegram 私聊輸入「功能選單」。點「修改資產」可開啟本月表單，並在 Mini App 內切換月份或日期。點「問 Gemini」會顯示用法。送出「湯圓 什麼是匯率？」、「問 Gemini 什麼是匯率？」或 `/gemini 什麼是匯率？` 時，Edge Function 會把問題正文交給 Google Gemini。資產資料比較仍使用「分析資產」。

網站採用深摩卡與暖米白主題。亮色和深色的配色由 `.streamlit/config.toml` 管理，手機首頁使用單欄入口、桌面使用雙欄，響應式規則集中於共用網站樣式。


### Telegram 附近美食

在私人對話選「附近美食」後分享位置，或輸入 `附近美食 台北車站 / 拉麵`。
分享的位置先取約略座標，再用 OpenStreetMap 資料查詢約一公里內的餐廳。手動輸入的地標限大台北地區。
機器人不保存位置。店家清單最多五筆，包含可取得的地址、餐飲類型、估計直線距離與地圖連結。營業狀態請向店家確認。

```mermaid
flowchart LR
    Chat["Telegram 私聊"] --> Edge["telegram-ledger · 既有帳號檢查"]
    Edge --> Food["food-command.ts · 指令與回覆"]
    Food --> Places["food-places.ts · 店家查詢"]
    Places --> Photon["Photon · 地標定位"]
    Places --> Overpass["Overpass · OpenStreetMap 店家資料"]
```

部署與設定方式見 [Telegram 附近美食設定](telegram/README.md#附近美食)。

## 介面模板與功能規劃

網站的共用標題和導覽卡片在 `web_layout.py`，版面在 `web_layout.css`，深摩卡配色維持由 `.streamlit/config.toml` 管理。首頁、「我的記帳」、「資產模板」及「圖表分析」共用標題模板。圖表篩選在手機上以單欄排列。

| 順序 | 改善 | 驗收 |
| --- | --- | --- |
| 1 | 首頁與記帳共用版型 | 360、390、1280 px 驗證導航與欄位 |
| 2 | Telegram 改帳捷徑 | 分類可點選，沿用原有確認與撤銷；金額提示可複製 |
| 3 | [Telegram 即時天氣](telegram/README.md#即時取得天氣預報) | 支援城市、日期、氣溫、降雨機率及預報來源 |
| 4 | [美食收藏及常用記帳](telegram/README.md#美食收藏與常用記帳) | OpenStreetMap 收藏去重，常用記帳確認後才寫入 |
| 5 | 資產追問與收據草稿 | 沿用比較區間與資料覆蓋檢查；收據須確認後才記帳 |

## 獨立前端

`frontend/` 提供可部署到靜態主機的 Sharedlife 首頁與個人記帳。現有 Supabase 負責登入與帳目，Telegram Webhook 仍由 Edge Function 處理。

```mermaid
flowchart LR
    Web["Sharedlife · React / Vite"] --> Auth["Supabase Auth"]
    Web -->|"登入帳號篩選 · RLS"| Ledger["transactions"]
    Telegram["Telegram 機器人"] --> Edge["Supabase Edge Function"]
    Edge --> Ledger
```

[開啟獨立前端](https://chris-fifi-h.github.io/Sharedlife/web/) · [本機示範、設定與部署](frontend/README.md)
