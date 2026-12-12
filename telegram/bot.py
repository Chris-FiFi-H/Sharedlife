"""Single-process Telegram polling worker for Sharedlife."""
import json
import os
import re
import time
from datetime import datetime
from urllib.request import Request, urlopen
from uuid import UUID
from zoneinfo import ZoneInfo

HELP = "私聊輸入「午餐 120」或「收入 兼職 800」。薪水、獎金、禮金預設為收入。金額須大於零，最多兩位小數。帳目會依 Sharedlife 原有權限分享給成員。"
EXPENSE = {
    "飲食": "飲食 早餐 午餐 晚餐 宵夜 咖啡 飲料 餐費",
    "交通": "交通 捷運 公車 車票 加油 計程車",
    "娛樂": "娛樂 電影 遊戲", "購物": "購物 衣服",
    "房租水電": "房租 水費 電費 水電", "醫療": "醫療 看診 掛號 藥費",
    "教育": "教育 學費 課程",
}
INCOME = {k: k for k in ("薪水", "獎金", "投資", "禮金")}


def parse(text):
    match = re.fullmatch(r"(.{1,100}?)\s+([0-9]{1,10}(?:\.[0-9]{1,2})?)", text.strip())
    if not match or not float(match[2]) or text.strip().startswith("/"):
        return None
    memo, amount = match[1].strip(), match[2]
    if not memo:
        return None
    income = memo.startswith(("收入", "薪水", "獎金", "禮金"))
    memo = re.sub(r"^(收入|支出)\s*", "", memo) or memo
    groups = INCOME if income else EXPENSE
    category = next((k for k, words in groups.items() if any(
        w in memo for w in words.split())), "其他收入" if income else "其他支出")
    return dict(total=amount, kind="income" if income else "expense",
                category_name=category, memo=memo)


def handle(msg, members, zone, save):
    chat = msg["chat"]
    uid = str(chat["id"])
    if chat["type"] != "private" or chat["id"] != msg.get("from", {}).get("id"):
        return None
    if uid not in members:
        return f"尚未綁定。你的 Telegram ID 為 {uid}，請交給管理員核對。"
    entry = parse(msg.get("text", ""))
    if not entry:
        return HELP
    day = datetime.fromtimestamp(msg["date"], zone).date().isoformat()
    if not save(dict(entry, member=members[uid], day_recorded=day,
                     event=f"{uid}:{msg['message_id']}")):
        return "此訊息已處理，未重複入帳。"
    kind = "收入" if entry["kind"] == "income" else "支出"
    return f"已記帳 · {day}\n{kind} {entry['total']} · {entry['category_name']} · {entry['memo']}"


def post(url, payload, headers=None):
    req = Request(url, json.dumps(payload).encode(),
                  {"Content-Type": "application/json", **(headers or {})})
    with urlopen(req, timeout=45) as response:
        return json.load(response)


def main():
    token = os.environ["TELEGRAM_BOT_TOKEN"]
    url = os.environ["SUPABASE_URL"].rstrip("/")
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    zone = ZoneInfo(os.getenv("BOT_TZ", "Asia/Taipei"))
    members = {str(int(k)): str(UUID(v)) for k, v in
               json.loads(os.getenv("TELEGRAM_USERS", "{}")).items()}

    def api(method, **data):
        return post(f"https://api.telegram.org/bot{token}/{method}", data)["result"]

    def save(row):
        return post(url + "/rest/v1/rpc/record_telegram", row,
                    {"apikey": key, "Authorization": "Bearer " + key})

    offset = 0
    while True:
        try:
            for update in api("getUpdates", offset=offset, timeout=25,
                              allowed_updates=["message"]):
                msg = update.get("message")
                if msg:
                    try:
                        reply = handle(msg, members, zone, save)
                    except Exception:
                        reply = "無法確認入帳結果，請先到 Sharedlife 核對後再補記。"
                    if reply:
                        try:
                            api("sendMessage", chat_id=msg["chat"]["id"], text=reply)
                        except Exception:
                            print("Reply failed. Check ledger.", flush=True)
                offset = update["update_id"] + 1
        except Exception as exc:
            print("Polling failed", type(exc).__name__, flush=True)
            time.sleep(5)


if __name__ == "__main__":
    main()
