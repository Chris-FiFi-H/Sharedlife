# @Share0606_bot 個人記帳

限一個 Telegram 數字 ID 的私聊。帳目固定寫入一個 Sharedlife 使用者名下。沿用原網站權限，原始 SQL 允許所有登入成員查看帳目。不要同時執行輪詢服務。

## 初次啟用

1. 在現有 Supabase 專案 SQL Editor 執行本目錄 setup.sql 一次。新增去重表及寫入函式，勿重跑整套建表腳本。
2. 在 Authentication → Users 找出自己登入 Sharedlife 的 email 對應的 UUID。在 Edge Functions → Secrets 新增 SHAREDLIFE_USER_ID，填入該 UUID。函式使用平台提供的 SUPABASE_URL 和 SUPABASE_SERVICE_ROLE_KEY，需啟用舊版 service_role JWT。
3. 在 Edge Functions 建立 telegram-ledger，貼入 [index.ts](../supabase/functions/telegram-ledger/index.ts) 全文。僅對此函式關閉 Verify JWT 並部署。Telegram 使用獨立的密鑰標頭，缺少設定時拒絕寫入。
4. 下載此分支，在自己的電腦執行 `python3 telegram/connect.py`。填入 Project Reference ID 和 BotFather Token。只在自己的終端機輸入 Token，勿截圖或提交金鑰。使用自己的 Telegram 帳號依提示配對，將工具顯示的 TELEGRAM_OWNER_ID 及 TELEGRAM_WEBHOOK_SECRET 存入同一專案的 Secrets。核對網址後輸入 YES。這會丟棄此機器人尚未處理的訊息。若已有 Webhook，工具會停止。
5. 私聊 /start 應收到說明且不會入帳。再用一筆真實消費核對「我的記帳」。預設 Asia/Taipei，可用 BOT_TZ 修改。若未收到確認，先核對再補記。相同事件只寫一次，手動再傳會視為新帳。要停用寫入可移除 TELEGRAM_OWNER_ID。

輸入「午餐 120」、「薪水 30000」或「收入 兼職 800」。薪水、獎金、禮金及收入開頭視為收入，其餘為支出。金額前留空格，最多兩位小數。

離線測試使用 Node 24 在根目錄執行 `node telegram/test.mjs`。測試模擬 Supabase 回應，不會異動線上帳目。
