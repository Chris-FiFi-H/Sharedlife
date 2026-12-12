"""Local setup only. Never store the token or print Telegram responses."""
import getpass
import json
import re
import secrets
from urllib.request import Request, urlopen


def main():
    ref = input("Supabase Project Reference ID: ").strip()
    if not re.fullmatch("[a-z0-9]{20}", ref):
        raise ValueError()
    token = getpass.getpass("BotFather Token: ").strip()

    def api(method, **params):
        req = Request(f"https://api.telegram.org/bot{token}/{method}",
                      json.dumps(params).encode(), {"Content-Type": "application/json"})
        with urlopen(req, timeout=20) as response:
            return json.load(response)["result"]

    if api("getMe")["username"].lower() != "share0606_bot":
        print("Token 不屬於 @Share0606_bot，已停止。")
        return
    if api("getWebhookInfo")["url"]:
        print("已有 Webhook，請先核對現有設定。本工具不會覆寫。")
        return
    code = "/pair " + secrets.token_hex(12)
    print("請在自己的 Telegram 私聊 @Share0606_bot，傳送以下完整訊息：", code)
    input("傳送後按 Enter ")
    for update in api("getUpdates", limit=100):
        m = update.get("message", {})
        if (m.get("text") == code and m["chat"]["type"] == "private"
                and m["from"]["id"] == m["chat"]["id"] and not m.get("forward_origin")):
            break
    else:
        print("未找到配對訊息，請確認後重試。")
        return
    secret = secrets.token_urlsafe(32)
    print("請在 Supabase Edge Functions Secrets 設定以下兩項，不要分享：")
    print("TELEGRAM_OWNER_ID =", m["from"]["id"])
    print("TELEGRAM_WEBHOOK_SECRET =", secret)
    url = f"https://{ref}.supabase.co/functions/v1/telegram-ledger"
    print("目標", url)
    if input("確認已設定三項 Secrets 並部署函式，輸入 YES 啟用並清除待處理舊訊息：") != "YES":
        return
    if api("setWebhook", url=url, secret_token=secret, allowed_updates=["message"],
           drop_pending_updates=True) and api("getWebhookInfo")["url"] == url:
        print("已登記 Webhook，請私聊 /start 測試。")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("未完成確認，請核對專案、Token、網路與 Webhook 狀態。")
