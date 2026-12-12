const expense = {
  飲食: /飲食|早餐|午餐|晚餐|宵夜|咖啡|飲料|餐費/,
  交通: /交通|捷運|公車|車票|加油|計程車/,
  娛樂: /娛樂|電影|遊戲/,
  購物: /購物|衣服/,
  房租水電: /房租|水費|電費|水電/,
  醫療: /醫療|看診|掛號|藥費/,
  教育: /教育|學費|課程/,
};
const income = { 薪水: /薪水/, 獎金: /獎金/, 投資: /投資/, 禮金: /禮金/ };

export function parse(text: string) {
  const match = /^([^/\r\n][^\r\n]{0,99}?)\s+([0-9]{1,10}(?:\.[0-9]{1,2})?)$/.exec(text.trim());
  if (!match || Number(match[2]) <= 0) return null;
  const incoming = /^(收入|薪水|獎金|禮金)/.test(match[1]);
  const memo = match[1].replace(/^(收入|支出)\s*/, "") || match[1];
  const group = Object.entries(incoming ? income : expense).find(([, re]) => re.test(memo));
  return {
    memo,
    total: match[2],
    kind: incoming ? "income" : "expense",
    category_name: group?.[0] ?? (incoming ? "其他收入" : "其他支出"),
  };
}

export async function handle(req: Request, env: Record<string, string>, send = fetch) {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  const secret = env.TELEGRAM_WEBHOOK_SECRET;
  if (
    !secret || secret.length < 32 ||
    req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secret
  ) {
    return new Response(null, { status: 403 });
  }

  const owner = env.TELEGRAM_OWNER_ID;
  const member = env.SHAREDLIFE_USER_ID;
  if (!/^[1-9]\d{0,15}$/.test(owner) || !member || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_URL) {
    return new Response(null, { status: 503 });
  }

  const update = await req.json().catch(() => null);
  const m = update?.message;
  if (
    m?.chat?.type !== "private" || m.from?.is_bot !== false ||
    String(m.from.id) !== owner || m.chat.id !== m.from.id ||
    !Number.isSafeInteger(m.message_id) || !Number.isSafeInteger(m.date) ||
    m.forward_origin || m.via_bot || m.business_connection_id
  ) {
    return new Response(null, { status: 204 });
  }

  const menu = {
    keyboard: [["更新本月資產", "我的資產", "資產變化"], ["今天花多少", "昨天花多少", "本月統計"], [
      "本月預測",
      "最近10筆",
      "取消上一筆",
    ]],
    resize_keyboard: true,
  };
  const reply = (text: string, reply_markup: object = menu) =>
    Response.json({ method: "sendMessage", chat_id: m.chat.id, text: text.slice(0, 4000), reply_markup });
  const cmd = String(m.text ?? "").trim();
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: env.BOT_TZ || "Asia/Taipei" })
    .format(new Date(m.date * 1000));
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const base = env.SUPABASE_URL + "/rest/v1/";
  const [year, month] = day.split("-").map(Number);
  const ym = year * 100 + month;
  const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
  const money = (n: number) => n.toLocaleString("zh-TW", { maximumFractionDigits: 2 });
  type Row = Record<string, any>;
  const read = async (table: string, query: string, limit = 0) => {
    const rows: Row[] = [];
    for (;;) {
      const res = await send(
        base + table + "?user_id=eq." + encodeURIComponent(member) + "&" + query +
          "&limit=" + (limit || 500) + "&offset=" + rows.length,
        {
          headers: { apikey: key, Authorization: "Bearer " + key, Prefer: "count=exact" },
          signal: AbortSignal.timeout(6000),
        },
      );
      if (!res.ok) throw Error();
      const part = await res.json();
      if (!Array.isArray(part)) throw Error();
      rows.push(...part);
      const count = Number(res.headers.get("content-range")?.split("/")[1]);
      if (limit || rows.length >= count || part.length < 500 && !Number.isFinite(count)) return rows;
      if (!part.length || rows.length >= 50000) throw Error();
    }
  };
  const line = (r: Row) =>
    [
      r.transaction_date,
      r.type === "income" ? "+" : "−",
      money(+r.amount),
      r.category,
      String(r.description || "").replace(/[\r\n]/g, " ").slice(0, 90),
    ].join(" ");
  const twd = (r: Row, n: number) => {
    if (r.currency === "USD" && !(r.exchange_rate > 0)) throw Error();
    return Number(n) * (r.currency === "USD" ? r.exchange_rate : 1);
  };
  if (/^(更新(這個月|本月|當月)?資產|填寫資產|\/assets)$/.test(cmd)) {
    const fallback = "請登入 Sharedlife 首頁，點「更新本月資產」。";
    if (!env.SHAREDLIFE_APP_URL) return reply(fallback);
    try {
      const url = new URL(env.SHAREDLIFE_APP_URL);
      if (url.protocol !== "https:" || url.username || url.password) return reply(fallback);
      url.search = "?view=monthly";
      url.hash = "";
      return reply("登入後填寫本月現值，只儲存有修改的項目。", {
        inline_keyboard: [[{ text: "開啟本月資產表", url: url.href }]],
      });
    } catch {
      return reply(fallback);
    }
  }
  try {
    if (cmd === "最近10筆" || cmd === "最近十筆") {
      const rows = await read("transactions", "select=*&order=created_at.desc,id.desc", 10);
      return reply(rows.map(line).join("\n") || "還沒有收支紀錄。");
    }
    if (cmd === "取消上一筆" || cmd === "撤銷上一筆" || cmd.startsWith("確認撤銷")) {
      const [last] = await read("transactions", "select=*&order=created_at.desc,id.desc", 1);
      if (!last) return reply("還沒有收支紀錄。");
      const expires = Math.floor(Date.now() / 1000) + 300;
      const sign = async (period: number) => {
        const enc = new TextEncoder();
        const k = await crypto.subtle.importKey(
          "raw",
          enc.encode(secret),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"],
        );
        const bytes = await crypto.subtle.sign("HMAC", k, enc.encode(JSON.stringify([member, last, period])));
        return Array.from(new Uint8Array(bytes).slice(0, 6), (b) => b.toString(16).padStart(2, "0")).join("");
      };
      if (!cmd.startsWith("確認撤銷")) {
        return reply(
          "將永久刪除帳本最新一筆（包含網站新增的帳目）\n" + line(last) + "\n請核對後在 5 分鐘內按下確認。",
          {
            keyboard: [["確認撤銷 " + expires + " " + await sign(expires)], ["功能選單"]],
            one_time_keyboard: true,
            resize_keyboard: true,
          },
        );
      }
      const until = Number(cmd.split(" ")[1]);
      if (
        !Number.isSafeInteger(until) || until * 1000 < Date.now() || until > expires ||
        cmd !== "確認撤銷 " + until + " " + await sign(until)
      ) {
        return reply("確認碼已失效或帳目已變更，未刪除。");
      }
      const del = await send(
        base + "transactions?user_id=eq." + encodeURIComponent(member) + "&id=eq." + last.id,
        {
          method: "DELETE",
          headers: { apikey: key, Authorization: "Bearer " + key, Prefer: "return=representation" },
        },
      );
      if (!del.ok || (await del.json()).length !== 1) throw Error();
      return reply("已撤銷 " + line(last));
    }
    if (cmd === "我的資產" || cmd === "資產變化") {
      const [latest] = await read("monthly_assets", "select=year,month&order=year.desc,month.desc", 1);
      if (!latest) return reply("還沒有資產紀錄，請點「更新本月資產」。");
      const y = +latest.year, mo = +latest.month;
      const assets = (a: number, b: number) =>
        read("monthly_assets", "select=*,asset_categories(name)&order=id&year=eq." + a + "&month=eq." + b);
      const now = await assets(y, mo);
      const total = (rows: Row[]) => rows.reduce((s, r) => s + twd(r, r.current_value), 0);
      const title = y + " 年 " + mo + " 月 · 資產合計 NT$ " + money(total(now));
      if (cmd === "我的資產") {
        return reply([
          title,
          ...now.map((r) =>
            (r.asset_categories?.name || "資產") + " · " + r.currency + " " + money(+r.current_value)
          ),
        ].join("\n"));
      }
      const prev = await assets(mo === 1 ? y - 1 : y, mo === 1 ? 12 : mo - 1);
      return reply(
        title +
          (prev.length
            ? "\n較前月增減 NT$ " + money(total(now) - total(prev))
            : "\n前月沒有快照，無法比較。"),
      );
    }
    if (cmd === "本月預測") {
      const flows = await read("recurring_flows", "select=*&is_active=eq.true&order=id");
      const sum = (type: string) =>
        flows.filter((r) =>
          r.flow_type === type && r.start_year * 100 + Number(r.start_month) <= ym &&
          (!r.end_year || r.end_year * 100 + Number(r.end_month) >= ym)
        ).reduce((s, r) => s + twd(r, r.amount), 0);
      return reply(
        [
          "本月固定收支預測 · NT$",
          "收入 " + money(sum("income")),
          "支出 " + money(sum("expense")),
          "投資 " + money(sum("investment")),
          "預期儲蓄（含投資） " + money(sum("income") - sum("expense")),
        ].join("\n"),
      );
    }
    const report =
      /^(今天|今日|昨天|昨日|本月|這個月)(花多少|花了多少|統計|收支|收入|支出|飲食|交通|娛樂|購物|房租水電|醫療|教育|其他支出|薪水|獎金|投資|禮金|其他收入)?$/
        .exec(cmd);
    if (report) {
      const monthly = report[1].includes("月");
      const start = monthly
        ? day.slice(0, 7) + "-01"
        : cmd.startsWith("昨")
        ? iso(Date.parse(day) - 86400000)
        : day;
      const end = monthly ? iso(Date.UTC(year, month, 1)) : iso(Date.parse(start) + 86400000);
      const label = report[2] || "統計";
      const rows = await read(
        "transactions",
        "select=amount,category,type&order=id&transaction_date=gte." + start + "&transaction_date=lt." + end,
      );
      const sums: Record<string, number> = { income: 0, expense: 0 };
      const groups = new Map<string, number>();
      let count = 0;
      for (const r of rows) {
        if (
          label === "收入"
            ? r.type !== "income"
            : /^(花多少|花了多少|支出)$/.test(label)
            ? r.type !== "expense"
            : !["統計", "收支"].includes(label) && label !== r.category
        ) continue;
        count++;
        sums[r.type] += Number(r.amount);
        groups.set(r.category, (groups.get(r.category) || 0) + Number(r.amount));
      }
      const lines = [(monthly ? start.slice(0, 7) : start) + " · " + label + " · " + count + " 筆"];
      if (["統計", "收支"].includes(label)) {
        lines.push(
          "收入 " + money(sums.income),
          "支出 " + money(sums.expense),
          "結餘 " + money(sums.income - sums.expense),
        );
        if (sums.income > 0) {
          lines.push("儲蓄率 " + ((1 - sums.expense / sums.income) * 100).toFixed(1) + "%");
        }
      } else lines.push("合計 " + money(sums.income + sums.expense));
      return reply([...lines, ...Array.from(groups, ([k, v]) => k + " " + money(v))].join("\n"));
    }
  } catch {
    return reply("無法確認結果，請到 Sharedlife 核對帳目。");
  }
  const entry = parse(cmd);
  if (!entry) {
    return reply(
      "輸入「午餐 120」或「收入 兼職 800」記帳，也可查「本月飲食」。帳目沿用 Sharedlife 的分享權限。",
    );
  }
  try {
    const result = await send(env.SUPABASE_URL + "/rest/v1/rpc/record_telegram", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key, Authorization: "Bearer " + key },
      body: JSON.stringify({ ...entry, member, day_recorded: day, event: owner + ":" + m.message_id }),
      signal: AbortSignal.timeout(6000),
    });
    if (!result.ok) throw new Error();
    const inserted = await result.json();
    if (inserted === false) return reply("這則訊息已處理，未重複入帳。");
    if (inserted !== true) throw new Error();
    const kind = entry.kind === "income" ? "收入" : "支出";
    return reply(`已記帳 · ${day}\n${kind} ${entry.total} · ${entry.category_name} · ${entry.memo}`);
  } catch {
    return reply("無法確認結果，請先到 Sharedlife 核對再補記。");
  }
}

if (import.meta.main && "Deno" in globalThis) {
  const env = Deno.env.toObject();
  Deno.serve((req: Request) => handle(req, env));
}
