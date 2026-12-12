# Telegram 私聊記帳

使用同一個 Supabase 專案，沿用 transactions 表及其分享規則。原始設定允許所有登入成員讀取帳目。請先確認群組成員及資料可見範圍。此版本只新增收支，改帳或刪除請回「我的記帳」。

1. 在 Supabase SQL Editor 執行本目錄 setup.sql。只新增去重表及寫入函式，請勿重跑全套建表腳本。
2. 在 Telegram 官方 @BotFather 使用 /newbot 建立專用機器人。請勿與其他 webhook 或輪詢服務共用。
3. 在常駐 Linux 背景服務設定下列環境變數。使用 Python 3.10 以上及系統時區資料，不需 pip 套件。Streamlit 網頁程序可維持原樣。金鑰只放在背景服務的 Secrets，不要提交到 Git 或貼到對話中。
   - TELEGRAM_BOT_TOKEN 為 BotFather 核發的 token
   - SUPABASE_URL 為現有專案 HTTPS URL
   - SUPABASE_SERVICE_ROLE_KEY 為舊版 service_role JWT，擁有繞過 RLS 的權限，僅供受信任的伺服器使用
   - BOT_TZ 預設 Asia/Taipei，依訊息送出時間記帳
4. 從專案根目錄啟動單一實例 `python telegram/bot.py`。首次不設定 TELEGRAM_USERS，私聊 /start 取得自己的數字 ID。管理員核對本人及 Supabase Authentication → Users 的 UUID 後，設定 TELEGRAM_USERS，例如 `{"123456789":"00000000-0000-0000-0000-000000000001"}`。換成真實值後重啟。移除授權也需重啟。
5. 私聊「午餐 120」、「薪水 30000」或「收入 兼職 800」。未指定類型時，薪水、獎金、禮金開頭視為收入，其餘視為支出。金額前請留空格。重新整理網頁核對。重送同一則 Telegram 事件不重複寫入，手動再傳一次會算新帳。若網路異常或未收到回覆，請先核對帳本。

本機測試用 `python -m unittest discover -s telegram`。建議先用測試專案驗證 SQL、帳號對應及重複事件處理。
