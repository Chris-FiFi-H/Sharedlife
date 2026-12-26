# @Share0606_bot 個人記帳

限一個 Telegram 數字 ID 的私聊。帳目固定寫入一個 Sharedlife 使用者名下。沿用原網站權限，原始 SQL 允許所有登入成員查看帳目。不要同時執行輪詢服務。

## 初次啟用

1. 在現有 Supabase 專案 SQL Editor 執行本目錄 setup.sql 一次。新增去重表及寫入函式，勿重跑整套建表腳本。
2. 在 Authentication → Users 找出自己登入 Sharedlife 的 email 對應的 UUID。在 Edge Functions → Secrets 新增 SHAREDLIFE_USER_ID，填入該 UUID。函式使用平台提供的 SUPABASE_URL 和 SUPABASE_SERVICE_ROLE_KEY，需啟用舊版 service_role JWT。
3. 在 Edge Functions 建立 telegram-ledger，貼入 [index.ts](../supabase/functions/telegram-ledger/index.ts) 全文。僅對此函式關閉 Verify JWT 並部署。Telegram 使用獨立的密鑰標頭，缺少設定時拒絕寫入。
4. 下載此分支，在自己的電腦執行 `python3 telegram/connect.py`。填入 Project Reference ID 和 BotFather Token。只在自己的終端機輸入 Token，勿截圖或提交金鑰。使用自己的 Telegram 帳號依提示配對，將工具顯示的 TELEGRAM_OWNER_ID 及 TELEGRAM_WEBHOOK_SECRET 存入同一專案的 Secrets。核對網址後輸入 YES。這會丟棄此機器人尚未處理的訊息。若已有 Webhook，工具會停止。
5. 私聊 /start 應收到說明且不會入帳。再用一筆真實消費核對「我的記帳」。預設 Asia/Taipei，可用 BOT_TZ 修改。若未收到確認，先核對再補記。相同事件只寫一次，手動再傳會視為新帳。要停用寫入可移除 TELEGRAM_OWNER_ID。

輸入「午餐 120」、「薪水 30000」或「收入 兼職 800」。薪水、獎金、禮金及收入開頭視為收入，其餘為支出。金額前留空格，最多兩位小數。

記帳成功後按「修改 #編號」可選「金額」或「分類」。金額可以複製指令填入，分類可以直接點選。修改與撤銷送出後，仍需確認才會生效。

離線測試使用 Node 24 在根目錄執行 `node telegram/test.mjs`。測試模擬 Supabase 回應，不會異動線上帳目。


## 附近美食

附近美食使用 Photon 辨識大台北地標，並用 Overpass 讀取 OpenStreetMap 店家資料。一般個人使用不需要 API 金鑰或計費帳戶。公共服務可能限流或暫停。Overpass 無法使用時，會以 Photon 補查附近店家。若備援資料不足以確認餐點關鍵字，回覆會標示並提供一般附近清單。

1. 從 repo 根目錄部署完整函式目錄，包含 `index.ts`、`food-command.ts` 和 `food-places.ts`。使用 Supabase CLI 時執行 `supabase functions deploy telegram-ledger --project-ref <project-ref> --no-verify-jwt`，沿用既有 Telegram webhook 驗證。使用 Dashboard 時，請在部署前將三個檔案放入函式編輯器。
2. 在綁定的私人對話輸入 `功能選單`，確認出現「附近美食」。送出 `附近美食 台北車站` 查附近店家，或送 `附近美食 台北車站 / 拉麵` 篩選店名與類型。用 Telegram 手機版的「分享目前位置」驗證定位。
3. 若舊版已設定 `GOOGLE_PLACES_API_KEY`，此功能已不使用該金鑰。

定位先四捨五入到小數點後三位，再查一公里內的餐廳、咖啡館與速食店。手動查詢只將地標交給 Photon，餐點關鍵字在函式內篩選。清單提供估計直線距離與 OpenStreetMap 連結，營業時間以店家公告為準。附近美食不寫入 Sharedlife 資料庫，也不會呼叫 Gemini。

離線驗證使用 Node 24 執行 `node telegram/food-test.mjs`。

## 即時取得天氣預報

輸入 `天氣 台北 明天`，或詢問 `湯圓 明天台北會下雨嗎？`。支援台北、新北、基隆、桃園、新竹、台中、嘉義、台南、高雄、宜蘭、花蓮和台東的三日城市預報。回覆顯示台灣日期、全日最低與最高溫及全日最高降雨機率。

`weather.ts` 辨識支援的查詢並直接向 Open-Meteo 取得預報。個人非商業用途不需額外 API 金鑰。城市天氣問題會送出對應城市的固定座標，普通 Gemini 問答沿用原流程。發布時隨 Edge Function 一起部署 `weather.ts`。

## 美食收藏與常用記帳

先套用根目錄的 `supabase_schema_v11.sql`，再發布 Edge Function。新增的 `saved-items.ts` 需隨整個函式一起部署。原有 V10 SQL 需先完成。

- 點店家下方的「複製收藏指令」，將指令貼回私聊送出。用「美食收藏」查看清單，或輸入 `移除美食 node/123` 移除。重複收藏同一個地圖項目只保留一筆。
- 輸入 `設定常用 通勤 / 捷運30` 設定一筆。選「常用記帳」後點「使用常用 通勤」，收到預覽後再確認入帳。用 `移除常用 通勤` 刪除捷徑。
- Supabase 只保存收藏店家名稱與 OpenStreetMap 項目編號，或使用者設定的記帳指令。每筆依綁定的 Sharedlife 帳號保存。
