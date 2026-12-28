# Sharedlife 獨立前端

第一版包含登入、月度財務首頁、記帳新增／修改／刪除、月份與類型篩選，以及分類與備註搜尋。手機用底部導覽，桌機用側欄。

- `src/main.jsx` 負責頁面、表單與使用者回饋。
- `src/data.js` 集中登入客戶端與帳目讀寫。使用既有 Supabase Auth 和 `transactions` 表。每次讀寫都限定目前登入者，寫入仍由 Supabase RLS 驗證。
- `src/ledger.js` 集中月份、分類與收支彙總。以台灣時間決定預設日期。
- `src/style.css` 管理共用深摩卡版型和手機導覽。

## 本機驗證

在此目錄安裝 Node 依賴並啟動。

```sh
npm ci
npm run dev:demo
npm run build
```

示範模式用當次頁面內的資料，重新整理會還原。正式預設建置不啟動示範。

## 正式發布

GitHub Actions 共用既有的 Pages 發布流程。推送 `frontend/` 至 `master` 後會發布 [獨立前端](https://chris-fifi-h.github.io/Sharedlife/web/)，同一份產物也包含 Telegram 的 `assets.html` 和 `charts.html`，保留原有網址。

### 部署到其他靜態主機

1. 確認使用的是現有 Sharedlife Supabase 專案。以 `.env.example` 的欄位設定 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY`。瀏覽器只能使用 publishable 或舊版 anon 公開金鑰。
2. 用 `npm ci` 與 `npm run build` 建置，將 `dist/` 放到靜態網站主機。頁面導覽使用 hash，可直接重新整理記帳頁。靜態前端不依賴 Streamlit 啟動。
3. 用受控帳號驗證登入、本人帳目的新增、更新、刪除、登出，以及手機和桌機顯示。此階段先保留原站入口；正式驗證成功後再決定切換網址。

新版財務首頁的「原站功能」直接連到 Streamlit 的資產、圖表、預測、日誌與公開總覽。兩站的登入工作階段各自管理。

後續可依使用頻率增加資產與圖表，沿用前端資料模組與共用樣式。
