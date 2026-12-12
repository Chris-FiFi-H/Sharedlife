const expense = {
  飲食: /飲食|早餐|午餐|晚餐|宵夜|咖啡|飲料|餐費/,
  交通: /交通|捷運|公車|車票|加油|計程車/,
  娛樂: /娛樂|電影|遊戲/, 購物: /購物|衣服/, 房租水電: /房租|水費|電費|水電/,
  醫療: /醫療|看診|掛號|藥費/, 教育: /教育|學費|課程/,
}
const income = {薪水:/薪水/, 獎金:/獎金/, 投資:/投資/, 禮金:/禮金/}

export function parse(text: string) {
  const match = /^([^/\r\n][^\r\n]{0,99}?)\s+([0-9]{1,10}(?:\.[0-9]{1,2})?)$/.exec(text.trim())
  if (!match || Number(match[2]) <= 0) return null
  const incoming = /^(收入|薪水|獎金|禮金)/.test(match[1])
  const memo = match[1].replace(/^(收入|支出)\s*/, "") || match[1]
  const group = Object.entries(incoming ? income : expense).find(([, re]) => re.test(memo))
  return {memo, total: match[2], kind: incoming ? "income" : "expense",
    category_name: group?.[0] ?? (incoming ? "其他收入" : "其他支出")}
}

export async function handle(req: Request, env: Record<string,string>, send = fetch) {
  if (req.method !== "POST") return new Response(null, {status:405})
  const secret = env.TELEGRAM_WEBHOOK_SECRET
  if (!secret || secret.length < 32 ||
      req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secret)
    return new Response(null, {status:403})

  const owner = env.TELEGRAM_OWNER_ID
  const member = env.SHAREDLIFE_USER_ID
  if (!/^[1-9]\d{0,15}$/.test(owner) || !member || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_URL)
    return new Response(null, {status:503})

  const update = await req.json().catch(() => null)
  const m = update?.message
  if (m?.chat?.type !== "private" || m.from?.is_bot !== false ||
      String(m.from.id) !== owner || m.chat.id !== m.from.id ||
      !Number.isSafeInteger(m.message_id) || !Number.isSafeInteger(m.date) ||
      m.forward_origin || m.via_bot || m.business_connection_id)
    return new Response(null, {status:204})

  const reply = (text: string) => Response.json({method:"sendMessage", chat_id:m.chat.id, text})
  const entry = parse(m.text ?? "")
  if (!entry) return reply("請輸入「午餐 120」或「收入 兼職 800」。帳目沿用 Sharedlife 的分享權限。")
  const day = new Intl.DateTimeFormat("sv-SE", {timeZone:env.BOT_TZ || "Asia/Taipei"})
    .format(new Date(m.date * 1000))
  const key = env.SUPABASE_SERVICE_ROLE_KEY
  try {
    const result = await send(env.SUPABASE_URL + "/rest/v1/rpc/record_telegram", {
      method:"POST", headers:{"Content-Type":"application/json", apikey:key, Authorization:"Bearer " + key},
      body:JSON.stringify({...entry, member, day_recorded:day, event:owner + ":" + m.message_id}),
      signal:AbortSignal.timeout(6000)
    })
    if (!result.ok) throw new Error()
    const inserted = await result.json()
    if (inserted === false) return reply("這則訊息已處理，未重複入帳。")
    if (inserted !== true) throw new Error()
    const kind = entry.kind === "income" ? "收入" : "支出"
    return reply(`已記帳 · ${day}\n${kind} ${entry.total} · ${entry.category_name} · ${entry.memo}`)
  } catch {
    return reply("無法確認結果，請先到 Sharedlife 核對再補記。")
  }
}

if (import.meta.main && "Deno" in globalThis) {
  const env = Deno.env.toObject()
  Deno.serve((req: Request) => handle(req, env))
}
