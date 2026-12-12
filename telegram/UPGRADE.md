# 個人財務助理與本月資產表

適用已完成 Telegram 私聊綁定的 Sharedlife。沿用既有表格，無須 v7、重設 Webhook 或重新配對。

1. 先讓 Streamlit 部署新版 app.py 與 monthly_form.py。開啟首頁登入並確認「更新本月資產」可用。
2. 預設連至 https://sharedlife-fifi.streamlit.app/?view=monthly ，無須新增 Secret。若已設定 SHAREDLIFE_APP_URL，會優先使用該 HTTPS 網址，請確認指向正確的 Sharedlife 首頁。
3. 在原本 telegram-ledger 函式編輯器以 [index.ts](../supabase/functions/telegram-ledger/index.ts) 全文替換並部署。沿用既有密鑰及 JWT 設定。請先用 /start、功能選單、本月統計測試，不必重複輸入先前的帳目。
4. 私聊「更新這個月資產」，按「開啟本月資產表」。登入自己的 Sharedlife 帳號，核對電子郵件。上月同幣別數字只供參考，填現值，美元另填匯率，成本可選。勾選確認再儲存，回 Telegram 詢問「我的資產」。資產月份依台北時間，原有分享權限不變。請避免同時在兩個視窗修改同一項資產。

按「功能選單」顯示快捷鍵。支援今天花多少、昨天花多少、本月統計、本月飲食、最近10筆、我的資產、資產變化（最新快照與前一個月）、本月預測（依 v6 固定收支）。資料僅查綁定帳號，但 Telegram 私聊會保留回覆，請留意通知預覽。

「取消上一筆」會顯示帳本最近新增的紀錄，含網站新增的項目。只有按下五分鐘內有效且對應該紀錄的確認鍵才會永久刪除。若不想刪除，請勿按確認。
