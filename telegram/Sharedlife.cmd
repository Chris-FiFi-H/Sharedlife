@echo off
setlocal
set "SL_FILE=%~f0"
chcp 65001 >nul
powershell.exe -NoProfile -Command "$s=[IO.File]::ReadAllText($env:SL_FILE); & ([scriptblock]::Create($s.Substring($s.LastIndexOf('#BEGIN-PS')+9)))"
pause
exit /b
#BEGIN-PS
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
function Invoke-BotApi($method,$data=@{}) {
    $response=Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$token/$method" -ContentType application/json -Body ($data | ConvertTo-Json -Compress) -TimeoutSec 20 -MaximumRedirection 0
    if (!$response.ok) { throw 'Telegram' }
    return $response.result
}
function New-PairKey {
    $bytes=New-Object byte[] 32
    $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return [BitConverter]::ToString($bytes).Replace('-','').ToLowerInvariant()
}
try {
    Write-Host 'Sharedlife  |  @Share0606_bot 個人記帳配對' -ForegroundColor Cyan
    Write-Host '請勿分享畫面。關閉視窗即可離開。'
    $project=(Read-Host '貼上 Supabase Project Reference ID 或 telegram-ledger 函式網址').Trim()
    if ($project -cnotmatch '^(?:https://)?([a-z0-9]{20})(?:\.supabase\.co(?:/functions/v1/telegram-ledger)?/?)?$') {
        Write-Host '格式錯誤。請複製專案設定中的 20 碼 Reference ID。'
        return
    }
    $url="https://$($Matches[1]).supabase.co/functions/v1/telegram-ledger"
    Write-Host "請核對自己的函式網址 $url"
    $inputKey=Read-Host '貼上 BotFather Token（輸入會遮蔽）' -AsSecureString
    $token=([Net.NetworkCredential]::new('bot',$inputKey)).Password.Trim()
    if ($token -cnotmatch '^[0-9]+:[A-Za-z0-9_-]{20,}$') { Write-Host 'Token 格式錯誤。'; return }
    $stage='檢查 Token 與 Telegram 連線'
    if ((Invoke-BotApi getMe).username -ne 'Share0606_bot') { Write-Host '機器人帳號不符，已停止。'; return }
    if ((Invoke-BotApi getWebhookInfo).url) { Write-Host '已有 Webhook，未覆寫。請先私聊 /start 檢查。'; return }
    $code='/pair '+(New-PairKey).Substring(0,24)
    Write-Host '請用自己的 Telegram 私聊 @Share0606_bot，傳送下方整行指令。此時不會收到回覆。'
    Write-Host $code -ForegroundColor Yellow
    $stage='查詢配對訊息'
    do {
        if ((Read-Host '傳送後按 Enter 檢查，或輸入 Q 離開') -eq 'Q') { return }
        $owner=$null
        foreach ($u in (Invoke-BotApi getUpdates @{limit=100;timeout=2})) {
            $m=$u.message
            if ($m.text -ceq $code -and $m.chat.type -eq 'private' -and !$m.from.is_bot -and !$m.forward_origin -and $m.chat.id -eq $m.from.id -and "$($m.from.id)" -match '^[1-9]\d{0,15}$') {
                $owner=[string]$m.from.id
                break
            }
        }
        if (!$owner) { Write-Host '找不到配對訊息，請確認發送的文字及帳號。' }
    } until ($owner)
    $secret=New-PairKey
    Write-Host '在 Supabase 的 Edge Functions > Secrets 新增並儲存以下兩筆，保留 SHAREDLIFE_USER_ID。'
    Write-Host "TELEGRAM_OWNER_ID = $owner"
    Write-Host "TELEGRAM_WEBHOOK_SECRET = $secret"
    Write-Host "目標 $url"
    $stage='確認函式設定。請檢查函式網址、三項 Secrets、JWT 是否關閉'
    do {
        if ((Read-Host '確認網址正確且已儲存，按 Enter 測試（不寫帳），Q 離開') -eq 'Q') { return }
        $probe=@{message=@{chat=@{type='private';id=[long]$owner};from=@{id=[long]$owner;is_bot=$false};message_id=1;date=1700000000;text='/start'}}
        $ready=$false
        try {
            $reply=Invoke-RestMethod -Uri $url -Method Post -Headers @{'X-Telegram-Bot-Api-Secret-Token'=$secret} -ContentType application/json -Body ($probe | ConvertTo-Json -Depth 6) -MaximumRedirection 0 -TimeoutSec 15
            $ready=($reply.method -eq 'sendMessage' -and "$($reply.chat_id)" -eq $owner)
        } catch { $ready=$false }
        if (!$ready) { Write-Host "測試未通過。$stage，稍候再試。" }
    } until ($ready)
    if ((Read-Host '測試通過。啟用會清除機器人尚未處理的舊訊息，輸入 YES 確認') -cne 'YES') { return }
    $stage='登記 Webhook，請私聊 /start 確認狀態'
    if ((Invoke-BotApi getWebhookInfo).url) { Write-Host '已有 Webhook，未覆寫。'; return }
    $ok=Invoke-BotApi setWebhook @{url=$url;secret_token=$secret;allowed_updates=@('message');drop_pending_updates=$true}
    if (!$ok -or (Invoke-BotApi getWebhookInfo).url -cne $url) { throw 'Webhook' }
    Write-Host 'Webhook 已登記。現在請私聊 /start，收到記帳說明後即可關閉視窗。' -ForegroundColor Green
} catch {
    Write-Host "無法完成。$stage。請勿分享金鑰。" -ForegroundColor Yellow
} finally {
    $token=$null
    if ($inputKey) { $inputKey.Dispose() }
}
