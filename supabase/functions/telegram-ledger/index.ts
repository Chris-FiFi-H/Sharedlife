import { savedItemsCommand } from "./saved-items.ts";
import { weatherCommand } from "./weather.ts";
import { foodCommand } from "./food-command.ts";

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
  const match = /^([^/\d\r\n][^\d\r\n]{0,99}?)\s*([0-9]{1,10}(?:\.[0-9]{1,2})?)$/.exec(text.trim());
  if (
    !match || Number(match[2]) <= 0 || !/[\p{L}]/u.test(match[1]) ||
    /[+.,\-\/，。:]$/.test(match[1].trim()) ||
    /^(搜尋|查詢|修改|撤銷|確認|每日支出|月份比較|收支趨勢|資產成長|資產配置|財務總覽|消費分布|放棄操作|取消|最近|本月|上月|更新|轉帳)/
      .test(match[1])
  ) return null;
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

type Entry = NonNullable<ReturnType<typeof parse>> & { day_recorded: string };
export function parseEntries(text: string, today: string): Entry[] | null {
  const entries: Entry[] = [];
  let current = today;
  for (const chunk of text.trim().split(/[;；、，\n]+/)) {
    let pending = "";
    for (let token of chunk.trim().split(/\s+/)) {
      const date = /^(今天|昨天|前天|(?:\d{4}[-年/])?\d{1,2}[-月/]\d{1,2}日?)(?=$|[^\d/.-])/.exec(token);
      if (date) {
        if (pending) return null;
        const value = date[1];
        const offset = ["今天", "昨天", "前天"].indexOf(value);
        const d = offset < 0
          ? periodOf(value, today)
          : new Date(Date.parse(today) - 86400000 * offset).toISOString().slice(0, 10);
        if (!d || d.length !== 10) return null;
        current = d;
        token = token.slice(value.length);
        if (!token) {
          pending = " ";
          continue;
        }
      }
      pending = (pending + " " + token).trim();
      if (!/\d/.test(token)) continue;
      const row = parse(pending);
      if (!row || entries.length >= 10) return null;
      entries.push({ ...row, day_recorded: current });
      pending = "";
    }
    if (pending || !chunk.trim()) return null;
  }
  return entries.length ? entries : null;
}

export function periodOf(input: string, day: string): string | null {
  const s = input.trim();
  if (!s || s === "本月") return day.slice(0, 7);
  if (s === "今天") return day;
  if (s === "上月" || s === "上個月") {
    return new Date(Date.parse(day.slice(0, 7) + "-01") - 86400000).toISOString().slice(0, 7);
  }
  const m = /^(?:(\d{4})[-年/])?(\d{1,2})(?:月|(?:月|[-/])(\d{1,2})日?)?$/.exec(s);
  if (!m) return null;
  const t = (m[1] || day.slice(0, 4)) + "-" + m[2].padStart(2, "0") + "-" + (m[3] || "1").padStart(2, "0");
  if (!Number.isFinite(Date.parse(t)) || new Date(t).toISOString().slice(0, 10) !== t || t[0] === "0") {
    return null;
  }
  return m[3] ? t : t.slice(0, 7);
}
type Asset = {
  syncMonth?: boolean;
  source?: { date: string; value: string; rate: string; cost: string | null };
  id: string;
  name: string;
  currency: string;
  version: string;
  value: string | null;
  cost: string | null;
  rate: string | null;
};
type Edit = Pick<Asset, "id" | "version" | "value" | "rate" | "cost">;
type Snapshot = { period: string; rows: Asset[]; duplicate?: boolean };
const encoder = new TextEncoder();
const prod = "e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d";
const origin = "https://sharedlife-fifi.streamlit.app";
const miniRoot = "https://chris-fifi-h.github.io/Sharedlife/";
const miniOrigin = new URL(miniRoot).origin;
export async function verifyMini(raw: string, owner: string, publicHex = prod) {
  try {
    const p = new URLSearchParams(raw);
    if (!owner || !p.get("query_id") || new Set(p.keys()).size !== Array.from(p.keys()).length) return false;
    const age = Date.now() / 1000 - Number(p.get("auth_date"));
    if (!(age >= -30 && age < 900) || String(JSON.parse(p.get("user") || "{}").id) !== owner) return false;
    const sig = (p.get("signature") || "").replace(/-/g, "+").replace(/_/g, "/");
    p.delete("signature");
    p.delete("hash");
    p.sort();
    const data = "9167180377:WebAppData\n" + Array.from(p, ([k, v]) => k + "=" + v).join("\n");
    const key = await crypto.subtle.importKey(
      "raw",
      Uint8Array.from(publicHex.match(/../g)!, (x) => parseInt(x, 16)),
      "Ed25519",
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      "Ed25519",
      key,
      Uint8Array.from(atob(sig), (x) => x.charCodeAt(0)),
      encoder.encode(data),
    );
  } catch {
    return false;
  }
}
async function assets(
  env: Record<string, string>,
  send: typeof fetch,
  edits: Edit[] = [],
  event: string | null = null,
  target: string | null = null,
): Promise<Snapshot> {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await send(env.SUPABASE_URL + "/rest/v1/rpc/telegram_assets_v9", {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ member: env.SHAREDLIFE_USER_ID, edits, target, event_key_in: event }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw Error();
  return r.json();
}
type Row = Record<string, any>;
function reader(env: Record<string, string>, send: typeof fetch) {
  const member = env.SHAREDLIFE_USER_ID,
    key = env.SUPABASE_SERVICE_ROLE_KEY,
    base = env.SUPABASE_URL + "/rest/v1/";
  if (!member || !key) throw Error();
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
  return read;
}
const validMonth = (p: string, t: string) => /^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(p) && p <= t.slice(0, 7);
type Reader = ReturnType<typeof reader>;
type AssetAccount = { id: string; name: string; currency: string; rate: number; twd: number };
type AssetCoverage = { complete: boolean; accountIds: Set<string> };
function sameCoverage(a: AssetCoverage, b: AssetCoverage) {
  return a.complete && b.complete && a.accountIds.size === b.accountIds.size &&
    [...a.accountIds].every((id) => b.accountIds.has(id));
}
function assetRate(row: Row): number | null {
  if (row.current_value == null || !Number.isFinite(Number(row.current_value))) return null;
  if (row.currency === "TWD") return 1;
  const rate = Number(row.exchange_rate);
  return row.currency === "USD" && Number.isFinite(rate) && rate > 0 ? rate : null;
}
export async function charts(read: Reader, period: string, today: string, scope = "all") {
  const date = (offset: number, d = 1) =>
    new Date(Date.UTC(+period.slice(0, 4), +period.slice(5) - 1 + offset, d)).toISOString().slice(0, 10);
  const end = period === today.slice(0, 7) ? today : date(1, 0);
  const months = Array.from(
    { length: 12 },
    (_, i) => ({ month: date(i - 11).slice(0, 7), income: 0, expense: 0, net: null as number | null }),
  );
  const days = Array.from({ length: +end.slice(-2) }, () => 0);
  const categories = new Map<string, number>(), assets = new Map<string, number>();
  const previousEnd = period === today.slice(0, 7)
    ? Math.min(days.length, +date(0, 0).slice(-2))
    : +date(0, 0).slice(-2);
  let previous = 0, debt = 0;
  const assetDetails: Record<string, { missing: string[]; accounts: AssetAccount[]; compare: boolean }> = {};
  if (scope !== "assets") {
    const flows = await read(
      "transactions",
      "select=transaction_date,type,category,amount&order=id&transaction_date=gte." + date(-11) +
        "&transaction_date=lte." + end,
    );
    for (const r of flows) {
      const row = months.find((m) => m.month === r.transaction_date.slice(0, 7));
      if (!row) continue;
      const d = +r.transaction_date.slice(-2);
      if (r.type === "income") row.income += +r.amount;
      if (r.type !== "expense") continue;
      row.expense += +r.amount;
      if (row === months[10] && d <= previousEnd) previous += +r.amount;
      if (row !== months[11] || d > days.length) continue;
      days[d - 1] += +r.amount;
      const k = r.category || "未分類";
      categories.set(k, (categories.get(k) || 0) + +r.amount);
    }
  }
  if (scope !== "flows") {
    const [data, active] = await Promise.all([
      read(
        "monthly_assets",
        "select=category_id,year,month,current_value,exchange_rate,currency,asset_categories(section,name)&order=id&year=gte." +
          date(-11).slice(0, 4) + "&year=lte." + period.slice(0, 4),
      ),
      read("asset_categories", "select=id,name&is_active=eq.true&order=id"),
    ]);
    const rowsByMonth = new Map(
      months.map((m) => [m.month, { accounts: [] as AssetAccount[], invalid: [] as string[] }]),
    );
    for (const r of data) {
      const row = months.find((m) => m.month === r.year + "-" + String(r.month).padStart(2, "0"));
      if (!row) continue;
      const group = rowsByMonth.get(row.month)!;
      const name = String(r.asset_categories?.name ?? r.category_id ?? "未命名帳戶");
      const rate = assetRate(r);
      if (rate === null) {
        group.invalid.push(name);
        continue;
      }
      const value = +r.current_value * rate;
      group.accounts.push({ id: String(r.category_id), name, currency: r.currency, rate, twd: value });
      row.net = (row.net ?? 0) + value;
      if (row !== months[11]) continue;
      if (value < 0) {
        debt -= value;
        continue;
      }
      const key = new Map([["bank", "銀行存款"], ["investment", "證券／投資"], ["credit_card", "信用卡"], [
        "other",
        "其他資產",
      ]]).get(r.asset_categories?.section) || "其他資產";
      assets.set(key, (assets.get(key) || 0) + value);
    }
    let previousCoverage: AssetCoverage | undefined;
    for (const [month, group] of rowsByMonth) {
      const ids = new Set(group.accounts.map((a) => a.id));
      const missing = [
        ...new Set([
          ...group.invalid,
          ...active.filter((a) => !ids.has(String(a.id))).map((a) => String(a.name)),
        ]),
      ];
      const coverage = { complete: ids.size > 0 && !missing.length, accountIds: ids };
      assetDetails[month] = {
        missing,
        accounts: group.accounts,
        compare: !!previousCoverage && sameCoverage(coverage, previousCoverage),
      };
      previousCoverage = coverage;
    }
  }
  return {
    period,
    today,
    end,
    months,
    days,
    previous,
    previousEnd,
    debt,
    categories: [...categories],
    assets: [...assets],
    assetDetails,
  };
}
async function mini(req: Request, env: Record<string, string>, send: typeof fetch) {
  const caller = req.headers.get("origin");
  const headers = {
    "Access-Control-Allow-Origin": caller === miniOrigin ? miniOrigin : origin,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Cache-Control": "no-store",
  };
  const fail = (status: number) => new Response(null, { status, headers });
  if (caller !== origin && caller !== miniOrigin) return fail(403);
  if (req.method === "OPTIONS") return fail(204);
  if (req.method !== "POST") return fail(405);
  try {
    const { init, edits, event, target = null, dashboard } = await req.json();
    if (typeof init !== "string" || !await verifyMini(init, env.TELEGRAM_OWNER_ID)) return fail(403);
    if (dashboard === true) {
      const today = new Intl.DateTimeFormat("sv-SE", { timeZone: env.BOT_TZ || "Asia/Taipei" }).format(
        new Date(),
      );
      const period = target ?? today.slice(0, 7);
      if (typeof period !== "string" || !validMonth(period, today) || edits !== undefined) return fail(400);
      return Response.json(await charts(reader(env, send), period, today), { headers });
    }
    if (
      !Array.isArray(edits) || edits.length > 250 || !edits.every((e) =>
        /^\d+$/.test(e.id) && /^[a-f0-9]{32}$/.test(e.version) &&
        /^-?\d{1,15}(\.\d+)?$/.test(e.value) && /^\d+(\.\d+)?$/.test(e.rate) &&
        (e.cost === null || /^\d+(\.\d+)?$/.test(e.cost))
      ) ||
      !/^[-\da-f]{36}$/.test(event)
    ) {
      return fail(400);
    }
    if (target !== null && (typeof target !== "string" || !/^\d{4}-\d{2}(-\d{2})?$/.test(target))) {
      return fail(400);
    }
    return Response.json(await assets(env, send, edits, "mini:" + event, target), { headers });
  } catch {
    return fail(409);
  }
}
async function seal(secret: string, data: unknown) {
  const k = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = await crypto.subtle.sign("HMAC", k, encoder.encode(JSON.stringify(data)));
  return Array.from(new Uint8Array(bytes).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

const prior = (p: string) =>
  new Date(Date.UTC(+p.slice(0, 4), +p.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
export function reportPeriod(cmd: string, day: string) {
  const current = day.slice(0, 7);
  if (/^(財務月報|月報|上月月報|重新結算)$/.test(cmd)) return prior(current);
  if (cmd === "本月月報") return current;
  const short = /^(\d{1,2})月月?報$/.exec(cmd);
  const p = short
    ? String(+day.slice(0, 4) - Number(+short[1] > +day.slice(5, 7))) + "-" + short[1].padStart(2, "0")
    : /^(?:月報|重新結算)\s*(\d{4}-\d\d)$/.exec(cmd)?.[1] || "";
  return validMonth(p, day) ? p : null;
}
type InvestmentChange = { currency: string; currentTwd: number; changeTwd: number; fxEffectTwd: number };

type AssetDelta = { category: string; previous: number; current: number; change: number };

async function geminiAssetNote(
  key: string | undefined,
  summary: {
    month: string;
    previousMonth: string;
    netChange: number;
    complete: boolean;
    categories: AssetDelta[];
    investments?: InvestmentChange[];
  } | {
    complete: true;
    months: {
      month: string;
      net: number;
      categories: Record<string, number>;
      provisional: boolean;
      investments?: InvestmentChange[];
    }[];
  },
  send: typeof fetch,
): Promise<string | null> {
  return generateGeminiText(
    key,
    send,
    JSON.stringify(summary),
    "用繁體中文分成三段，每段一至兩句，標題為「整體趨勢」「存款與證券」「台股／美股與匯率」。說明最大的變化、逐月轉折，以及銀行存款和證券是否同方向。存款餘額變化不等於收支結餘。investments 按計價幣別彙總，fxEffectTwd 是用本期原幣市值估算的匯率換算影響。可描述台幣或美元計價證券及匯率方向，不能把幣別當市場歸屬，也不能猜測台股、美股、入出金或市場價格造成的比例。沒有持倉、市場標籤與交易資料就直說無法判定。暫定月份應指出。金額由程式顯示，請勿重述數字。禁止投資建議。",
    950,
  );
}

async function generateGeminiText(
  key: string | undefined,
  send: typeof fetch,
  input: string,
  instruction: string,
  maxLength: number,
): Promise<string | null> {
  if (!key?.trim()) return null;
  try {
    const response = await send(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      {
        method: "POST",
        headers: { "x-goog-api-key": key.trim(), "Content-Type": "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text: instruction,
            }],
          },
          contents: [{ parts: [{ text: input }] }],
          generationConfig: { maxOutputTokens: 768 },
        }),
      },
    );
    if (!response.ok) return null;
    const part = (await response.json()).candidates?.[0];
    if (part?.finishReason !== "STOP") return null;
    const note = part.content?.parts?.find((p: { thought?: boolean; text?: string }) => !p.thought)?.text;
    return typeof note === "string" && note.trim().length <= maxLength
      ? note.replace(/[ \t]+/g, " ").trim() || null
      : null;
  } catch {
    return null;
  }
}

export async function monthly(
  read: Reader,
  p: string,
  day: string,
  reminder = false,
  ai?: { key?: string; send: typeof fetch; assetOnly?: boolean; range?: string[] },
) {
  const fmt = (n: number) => n.toLocaleString("zh-TW", { maximumFractionDigits: 2 });
  const signed = (n: number) => (n > 0 ? "+" : "") + fmt(n);
  const names = new Map([["bank", "銀行"], ["investment", "證券／投資"], ["other", "其他資產"], [
    "credit_card",
    "信用卡",
  ]]);
  const label = (a: Row) =>
    (names.get(a.section) || "其他") + "｜" + String(a.name).replace(/[\r\n]/g, " ").slice(0, 35);
  const start = ai?.range?.[0] ?? prior(prior(prior(prior(prior(p)))));
  const [cats, assets] = await Promise.all([
    read("asset_categories", "select=id,name,section&is_active=eq.true&order=id"),
    read(
      "monthly_assets",
      "select=category_id,year,month,currency,current_value,cost,exchange_rate,asset_categories(section,name)&year=gte." +
        start.slice(0, 4) + "&year=lte." + p.slice(0, 4) + "&order=id",
    ),
  ]);
  const snapshots = (period: string) => {
    const rows = assets.filter((a) => a.year + "-" + String(a.month).padStart(2, "0") === period);
    const valid = rows.filter((a) => assetRate(a) !== null);
    const missing = cats.filter((c) => !valid.some((a) => String(a.category_id) === String(c.id)));
    const parts = new Map<string, number>();
    let total = 0;
    const investments: string[] = [];
    const securities = new Map<string, { currency: string; amount: number; rate: number }>();
    for (const a of valid) {
      const rate = a.currency === "USD" ? +a.exchange_rate : 1;
      const value = +a.current_value * rate;
      const cat = a.asset_categories || cats.find((c) => String(c.id) === String(a.category_id)) || {};
      const k = names.get(cat.section) || "其他";
      total += value;
      parts.set(k, (parts.get(k) || 0) + value);
      if (cat.section === "investment") {
        securities.set(String(a.category_id), { currency: a.currency, amount: +a.current_value, rate });
        const cost = a.cost == null ? null : +a.cost * rate;
        investments.push(
          label(cat) + " 市值 " + fmt(value) +
            (cost == null ? " · 成本未填" : " · 成本 " + fmt(cost) + " · 損益 " + signed(value - cost) +
              (cost > 0 ? "（" + ((value / cost - 1) * 100).toFixed(1) + "%）" : "")),
        );
      }
    }
    return {
      missing,
      accountIds: new Set(valid.map((a) => String(a.category_id))),
      total,
      parts,
      investments,
      securities,
      complete: valid.length > 0 && !missing.length && valid.length === rows.length,
    };
  };
  function investmentChanges(current: ReturnType<typeof snapshots>, previous: ReturnType<typeof snapshots>) {
    const totals = new Map<string, InvestmentChange>();
    if (current.securities.size !== previous.securities.size) return undefined;
    for (const [id, item] of current.securities) {
      const before = previous.securities.get(id);
      if (!before || before.currency !== item.currency) return undefined;
      const total = totals.get(item.currency) ??
        { currency: item.currency, currentTwd: 0, changeTwd: 0, fxEffectTwd: 0 };
      total.currentTwd += item.amount * item.rate;
      total.changeTwd += item.amount * item.rate - before.amount * before.rate;
      total.fxEffectTwd += item.amount * (item.rate - before.rate);
      totals.set(item.currency, total);
    }
    return [...totals.values()].map((entry) => ({
      currency: entry.currency,
      currentTwd: Math.round(entry.currentTwd * 100) / 100,
      changeTwd: Math.round(entry.changeTwd * 100) / 100,
      fxEffectTwd: Math.round(entry.fxEffectTwd * 100) / 100,
    }));
  }
  const now = snapshots(p), last = snapshots(prior(p));
  const notice = now.missing.length
    ? "待補金額或匯率（依目前啟用帳戶）\n" + now.missing.slice(0, 12).map(label).join("、") +
      (now.missing.length > 12 ? " 等 " + now.missing.length + " 項" : "")
    : now.complete
    ? "啟用帳戶皆有紀錄，請核對月底餘額。"
    : "沒有完整資產紀錄，請核對帳戶與匯率。";
  const buttons = {
    keyboard: [["修改資產 " + p, "重新結算 " + p], ["月報 " + prior(p), "互動儀表板"], ["功能選單"]],
    resize_keyboard: true,
  };
  if (reminder) return { text: "📅 " + p + " 月底資產提醒\n" + notice, reply_markup: buttons };
  if (ai?.range) {
    const snapshotsByMonth = ai.range.map((month) => ({ month, ...snapshots(month) }));
    const first = snapshotsByMonth[0];
    const comparableRange = snapshotsByMonth.every((m) =>
      m.complete && m.accountIds.size === first.accountIds.size &&
      [...m.accountIds].every((id) => first.accountIds.has(id))
    );
    const series = snapshotsByMonth.map((m, index) => ({
      month: m.month,
      net: m.total,
      categories: Object.fromEntries(m.parts),
      investments: index ? investmentChanges(m, snapshotsByMonth[index - 1]) : undefined,
      provisional: m.month === day.slice(0, 7),
    }));
    const lines = ["資產區間分析 · " + first.month + " ～ " + p + " · NT$"];
    for (const [index, m] of snapshotsByMonth.entries()) {
      const previous = snapshotsByMonth[index - 1];
      lines.push(
        m.month + (series[index].provisional ? "（暫定）" : "") + " ｜ " +
          (m.complete ? fmt(m.total) : "資料未齊") +
          (comparableRange && previous ? "（較上月 " + signed(m.total - previous.total) + "）" : ""),
      );
    }
    if (comparableRange) {
      lines.push("區間淨變動 " + signed(now.total - first.total));
      for (const category of new Set(series.flatMap((m) => Object.keys(m.categories)))) {
        lines.push(category + " ｜ " + series.map((m) => fmt(m.categories[category] ?? 0)).join(" → "));
      }
      const note = await geminiAssetNote(ai.key, { complete: true, months: series }, ai.send);
      lines.push(note ? "Gemini 觀察｜" + note : "Gemini 解讀暫時無法取得。");
      lines.push("幣別只能反映計價方式。台股／美股的影響需核對持倉、入出金與交易。");
    } else lines.push("區間資料未齊或涵蓋帳戶不同，請先核對資產紀錄。");
    return { text: lines.join("\n"), reply_markup: buttons };
  }
  const comparable = sameCoverage(now, last);
  const categoriesDelta: AssetDelta[] = [...new Set([...now.parts.keys(), ...last.parts.keys()])].map(
    (category) => {
      const previous = last.parts.get(category) ?? 0;
      const current = now.parts.get(category) ?? 0;
      return { category, previous, current, change: current - previous };
    },
  );
  const note = ai && comparable
    ? await geminiAssetNote(ai.key, {
      month: p,
      previousMonth: prior(p),
      netChange: now.total - last.total,
      complete: comparable,
      categories: categoriesDelta,
      investments: investmentChanges(now, last),
    }, ai.send)
    : null;
  if (ai?.assetOnly) {
    const lines = ["資產分析 · " + p + " 對比 " + prior(p) + " · NT$", notice];
    if (comparable) {
      lines.push(
        "淨資產 " + fmt(last.total) + " → " + fmt(now.total) + "（" + signed(now.total - last.total) + "）",
      );
      for (const entry of categoriesDelta) {
        lines.push(
          entry.category + " " + fmt(entry.previous) + " → " + fmt(entry.current) + "（" +
            signed(entry.change) + "）",
        );
      }
      lines.push("證券市值差額可能包含入金、出金及匯率變動。");
      lines.push(note ? "Gemini 觀察｜" + note : "Gemini 解讀暫時無法取得。");
    } else lines.push("兩期資料未齊或涵蓋帳戶不同，請先核對資產紀錄。");
    return { text: lines.join("\n"), reply_markup: buttons };
  }
  const { months, days, categories, end } = await charts(read, p, day, "flows");
  const m = months[11], l = months[10], peak = Math.max(...days);
  const partial = p === day.slice(0, 7);
  const lines = [
    "📊 " + p + " 財務月報" + (partial || !now.complete ? "（暫定）" : "") + " · NT$",
    "收支截至 " + end + (partial ? "" : " · 括號為較上月增減"),
  ];
  for (
    const [name, v, old] of [["收入", m.income, l.income], ["支出", m.expense, l.expense], [
      "結餘",
      m.income - m.expense,
      l.income - l.expense,
    ]] as const
  ) lines.push(name + " " + fmt(v) + (partial ? "" : "（" + signed(v - old) + "）"));
  lines.push(
    "儲蓄率 " + (m.income ? (100 * (1 - m.expense / m.income)).toFixed(1) + "%" : "—"),
    "日均支出 " + fmt(m.expense / days.length) +
      (peak ? " · 最高 " + (days.indexOf(peak) + 1) + " 日 " + fmt(peak) : ""),
  );
  if (m.expense > 0) {
    lines.push("\n消費前五類");
    for (const [k, v] of categories.sort((a, b) => b[1] - a[1]).slice(0, 5)) {
      lines.push(String(k).slice(0, 30) + " " + fmt(v) + " · " + (100 * v / m.expense).toFixed(1) + "%");
    }
  }
  lines.push("\n🏦 " + (now.complete ? "淨資產 " + fmt(now.total) : "資產未齊，暫不計淨資產"), notice);
  const compare = comparable;
  if (compare) {
    lines.push(
      "較上月 " + signed(now.total - last.total) +
        (last.total > 0 ? "（" + ((now.total / last.total - 1) * 100).toFixed(1) + "%）" : ""),
    );
  }
  for (const k of new Set([...now.parts.keys(), ...last.parts.keys()])) {
    lines.push(
      k + " " + (compare ? fmt(last.parts.get(k) || 0) + " → " : "") +
        (now.parts.has(k) ? fmt(now.parts.get(k)!) : "未填"),
    );
  }
  if (now.investments.length) {
    lines.push("\n📈 帳面損益（按當月匯率，非單月報酬）", ...now.investments.slice(0, 10));
  }
  const history = months.slice(-6).map((x) => ({ p: x.month, ...snapshots(x.month) }));
  lines.push(
    "\n近六月淨資產",
    history.map((h) => h.p + "　" + (h.complete ? fmt(h.total) : "未齊")).join("\n"),
  );
  if (history.every((h) => h.complete) && history.slice(0, -1).every((h) => h.total < now.total)) {
    lines.push("淨資產創近六月新高");
  }
  let streak = 0;
  for (const x of [...months].reverse()) {
    if (x.income <= x.expense) break;
    streak++;
  }
  if (streak > 1) lines.push("連續 " + streak + " 個月正結餘（最多回看 12 個月）");
  lines.push("補登後請按重新結算。歷史查詢可輸入「11月月報」或「月報 2026-11」。");
  const aiSection = note ? "\n\nGemini 資產觀察｜" + note : "";
  return { text: lines.join("\n").slice(0, 3900 - aiSection.length) + aiSection, reply_markup: buttons };
}
export async function dispatchMonthly(req: Request, env: Record<string, string>, send: typeof fetch) {
  const done = (status: number) => new Response(null, { status });
  if (req.method !== "POST") return done(405);
  try {
    const { ticket } = await req.json();
    if (typeof ticket !== "string" || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(ticket)) {
      return done(403);
    }
    const key = env.SUPABASE_SERVICE_ROLE_KEY,
      owner = env.TELEGRAM_OWNER_ID,
      token = env.TELEGRAM_BOT_TOKEN?.trim();
    if (!/^9167180377:[a-zA-Z0-9_-]{25,}$/.test(token || "") || !/^[1-9]\d{0,15}$/.test(owner) || !key) {
      return done(503);
    }
    const base = env.SUPABASE_URL + "/rest/v1/telegram_monthly_jobs?ticket=eq." + ticket;
    async function job(from: string, to?: string) {
      const res = await send(
        base + "&state=eq." + from + "&select=period,kind" + (from === "pending" ? "&expires=gt.now" : ""),
        {
          method: to ? "PATCH" : "GET",
          headers: {
            apikey: key,
            Authorization: "Bearer " + key,
            "Content-Type": "application/json",
            Prefer: "return=representation",
          },
          body: to ? JSON.stringify({ state: to }) : undefined,
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) throw Error();
      return (await res.json())[0];
    }
    const task = await job("pending");
    if (!task) return done(403);
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei" }).format(new Date());
    if (!validMonth(task.period, today)) return done(400);
    const message = await monthly(reader(env, send), task.period, today, task.kind === "reminder", {
      key: env.GEMINI_API_KEY,
      send,
    });
    if (!await job("pending", "sending")) return done(204);
    let state = "unknown";
    try {
      const res = await send("https://api.telegram.org/bot" + token + "/sendMessage", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...message,
          chat_id: owner,
          protect_content: true,
          link_preview_options: { is_disabled: true },
        }),
      });
      const out = await res.json();
      if (res.ok && out.ok === true) state = "sent";
      else if (out.ok === false && res.status >= 400 && res.status < 500) state = "pending";
    } catch { /* Delivery may have succeeded. Avoid duplicate pushes. */ }
    await job("sending", state);
    return done(state === "sent" ? 204 : 502);
  } catch {
    return done(503);
  }
}
export async function handle(req: Request, env: Record<string, string>, send = fetch) {
  if (new URL(req.url).searchParams.get("monthly") === "1") return dispatchMonthly(req, env, send);
  if (new URL(req.url).searchParams.get("mini") === "1") return mini(req, env, send);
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

  const keys = (...keyboard: string[][]) => ({ keyboard, resize_keyboard: true });
  const menu = keys(["✍️ 快速記帳", "📊 財務總覽"], ["🔍 收支查詢", "💰 資產管理"], [
    "📈 統計圖表",
    "📖 記帳說明",
  ], ["📅 財務月報"], ["修改資產", "問 Gemini"],
    ["附近美食", "天氣"],
    ["美食收藏", "常用記帳"],
  );
  const reply = (text: string, reply_markup: object = menu) =>
    Response.json({ method: "sendMessage", chat_id: m.chat.id, text: text.slice(0, 4000), reply_markup });
  const cmd = String(m.text ?? "").trim().replace(/^(?:✍️|📊|🔍|💰|🍩|📈|📖|📅) /, "");
  const food = await foodCommand(cmd, m.location, send);
  if (food) return reply(food.text, food.markup);
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: env.BOT_TZ || "Asia/Taipei" })
    .format(new Date(m.date * 1000));
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const base = env.SUPABASE_URL + "/rest/v1/";
  const [year, month] = day.split("-").map(Number);
  const ym = year * 100 + month;
  const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
  const money = (n: number) => n.toLocaleString("zh-TW", { maximumFractionDigits: 2 });
  type Row = Record<string, any>;
  const read = reader(env, send);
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
  const ledger = async (request: Row, rpc = "telegram_ledger_v10") => {
    try {
      const result = await send(base + "rpc/" + rpc, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: key, Authorization: "Bearer " + key },
        body: JSON.stringify({ member, event_id: owner + ":" + m.message_id, request }),
        signal: AbortSignal.timeout(8000),
      });
      if (!result.ok) throw Error();
      const out = await result.json();
      if (out.status === "repeat") return reply("這則訊息已處理，未重複入帳。");
      if (out.status === "expired") return reply("確認已過期或已使用，未重複操作。");
      if (out.status === "cancelled") return reply("已取消，帳目沒有變更。");
      if (out.status === "wrong_kind") return reply("請選擇相同收支類型的分類。");
      if (out.status === "stale") return reply("帳目已變更或不存在，未修改或刪除。");
      if (out.status === "preview") {
        const t = out.task;
        const before = t.original ? ["原紀錄 #" + t.id + " " + line(t.original)] : [];
        const rows = t.items.map((r: Row) =>
          [r.day_recorded, r.kind === "income" ? "+" : "−", r.total, r.category_name, r.memo].join(" ")
        );
        return reply(
          [
            t.action === "undo"
              ? "確認後永久刪除此筆"
              : t.action === "edit"
              ? "核對修改"
              : "核對 " + rows.length + " 筆",
            ...(out.duplicate ? ["注意：同日有同項目、同金額與同類型紀錄。"] : []),
            ...before,
            ...rows,
            "5 分鐘內按確認才會生效。",
          ].join("\n"),
          {
            keyboard: [["確認記帳 " + out.code], ["放棄操作 " + out.code]],
            resize_keyboard: true,
            one_time_keyboard: true,
          },
        );
      }
      if (out.status !== "saved") throw Error();
      const s = out.summary;
      const details = out.rows.map((r: Row) => "#" + r.id + " " + line(r));
      const keyboard = out.action === "undo"
        ? []
        : out.rows.map((r: Row) => ["修改 #" + r.id, "撤銷 #" + r.id]);
      return reply(
        [
          out.action === "undo"
            ? "已撤銷"
            : out.action === "edit"
            ? "已修改"
            : "已記帳 · " + details.length + " 筆",
          ...details,
          "今日支出 " + money(s.today) + " ｜ 收入 " + money(s.today_income),
          "本月支出 " + money(s.month) + " ｜ 收入 " + money(s.month_income),
        ].join("\n"),
        { keyboard: [...keyboard, ["快速記帳", "功能選單"]], resize_keyboard: true },
      );
    } catch {
      return reply("無法確認結果，請先查詢「最近10筆」，核對後再補記。");
    }
  };
  const saved = await savedItemsCommand(cmd, { base, key, member, send },
    (entry) => parseEntries(entry, day)?.length === 1 && !!parse(entry));
  if (saved?.entry) {
    const items = parseEntries(saved.entry, day);
    if (items?.length === 1) return ledger({ action: "add", items, force_confirmation: true }, "telegram_ledger_v11");
    return reply("這筆常用項目格式不正確，請重新設定。");
  }
  if (saved?.text) return reply(saved.text, saved.markup);
  const forecast = await weatherCommand(cmd, new Date(m.date * 1000), send);
  if (forecast) return reply(forecast);
  const geminiCommand = /^(?:湯圓|(?:問 Gemini|\/gemini)(?=\s|$))([\s\S]*)$/i.exec(cmd);
  if (geminiCommand) {
    const question = geminiCommand[1]?.trim();
    if (!question) return reply("請輸入「湯圓 你的問題」。問題內容會送給 Google Gemini。");
    if (question.length > 1000) return reply("問題最多 1,000 字，請縮短後再試。");
    if (!env.GEMINI_API_KEY?.trim()) return reply("Gemini 尚未設定。");
    const answer = await generateGeminiText(
      env.GEMINI_API_KEY,
      send,
      question,
      "以繁體中文直接回答問題。以千字內為目標，保留重要限制，遇到不確定的資訊就說明。你無法存取使用者的帳本或執行任何操作。",
      3500,
    );
    return reply(answer ? "Gemini 回覆\n\n" + answer : "Gemini 暫時沒有回應，請稍後重試。");
  }
  const back = ["功能選單"];
  if (/^(\/start|\/help|功能選單|主選單)$/.test(cmd)) return reply("選擇功能，或直接輸入「午餐120」。");

  if (/^分析資產(?:\s|$)/.test(cmd)) {
    const input = cmd.slice("分析資產".length).trim() || prior(day.slice(0, 7));
    const endpoints = /^(\d{4}-\d{2})\s*[~～]\s*(\d{4}-\d{2})$/.exec(input) ??
      /^(\d{4})\s+(\d{1,2})\s*[~～]\s*(\d{1,2})\s*月$/.exec(input)?.map(
        (v, i, fields) =>
          i === 1
            ? fields[1] + "-" + fields[2].padStart(2, "0")
            : i === 2
            ? fields[1] + "-" + fields[3].padStart(2, "0")
            : v,
      );
    const p = endpoints?.[2] ?? input;
    let range: string[] | undefined;
    if (!validMonth(p, day)) return reply("請輸入「分析資產 2026-11」或「分析資產 2026-10~2026-12」。");
    if (endpoints) {
      const start = endpoints[1];
      if (!validMonth(start, day) || start >= p) return reply("請選擇有效月份，且起月須早於迄月。");
      range = [];
      for (let month = p; month >= start && range.length <= 12; month = prior(month)) range.unshift(month);
      if (range.length > 12) return reply("一次最多分析 12 個月。");
    }
    try {
      const out = await monthly(read, p, day, false, {
        key: env.GEMINI_API_KEY,
        send,
        assetOnly: true,
        range,
      });
      return reply(out.text, {
        inline_keyboard: [[{
          text: "查看資產比較圖表",
          web_app: {
            url: miniRoot + "charts.html?tab=assets&month=" + p + "&from=" + (range?.[0] ?? prior(p)),
          },
        }]],
      });
    } catch {
      return reply("資產分析讀取失敗，請稍後重試。");
    }
  }
  if (/^(?:(?:財務|本月|上月|\d{1,2}月?)?月報|重新結算)/.test(cmd)) {
    const p = reportPeriod(cmd, day);
    if (!p) return reply("請輸入「月報 2026-11」查詢已開始的月份。");
    try {
      const out = await monthly(read, p, day, false, { key: env.GEMINI_API_KEY, send });
      return reply(out.text, out.reply_markup);
    } catch {
      return reply("月報讀取失敗，請稍後重新結算。");
    }
  }
  if (cmd === "互動儀表板") {
    return reply("在 Telegram 內查看收支與資產圖表。", {
      inline_keyboard: [[{ text: "開啟財務儀表板", web_app: { url: miniRoot + "charts.html" } }]],
    });
  }
  if (cmd === "統計圖表") {
    return reply(
      "選擇圖表，或輸入「每日支出 2026-11」指定月份。",
      keys(["互動儀表板"], ["消費分布", "每日支出"], ["月份比較", "收支趨勢"], ["資產成長", "資產配置"], [
        "功能選單",
      ]),
    );
  }
  const chart = /^(每日支出|月份比較|收支趨勢|資產成長|資產配置)(?: (.*))?$/.exec(cmd);
  if (chart) {
    const [, name, p = day.slice(0, 7)] = chart;
    if (!validMonth(p, day)) return reply("請指定已開始的月份，例如 2026-11。");
    try {
      const { months, days, previous, previousEnd, debt, assets, end } = await charts(
        read,
        p,
        day,
        name.startsWith("資產") ? "assets" : "flows",
      );
      const current = months[11];
      const lines = [name + " · " + p + " · NT$"];
      function bars(values: [string, number | null][]) {
        const max = Math.max(1, ...values.map(([, v]) => Math.abs(v ?? 0)));
        for (const [k, v] of values) {
          lines.push(
            k + "  " +
              (v === null
                ? "未填"
                : money(v) + (v ? " " + "▰".repeat(Math.max(1, Math.round(Math.abs(v) / max * 10))) : "")),
          );
        }
      }
      if (name === "每日支出") bars(days.map((v, i) => [i + 1 + "日", v]));
      if (name === "月份比較") {
        bars([[months[10].month + " 至 " + previousEnd + " 日", previous], [
          p + " 至 " + end.slice(-2) + " 日",
          current.expense,
        ]]);
        lines.push("支出差額 " + money(current.expense - previous));
      }
      if (name === "收支趨勢") {
        lines.push("月份 ｜ 收入 ／ 支出 ｜ 儲蓄率");
        for (const m of months) {
          lines.push(
            m.month + " ｜ " + money(m.income) + " ／ " + money(m.expense) + " ｜ " +
              (m.income ? ((1 - m.expense / m.income) * 100).toFixed(1) + "%" : "—"),
          );
        }
      }
      if (name === "資產成長") bars(months.map((m) => [m.month, m.net]));
      if (name === "資產配置") {
        if (current.net === null) lines.push("本月未填資產");
        else {
          const total = assets.reduce((s, [, v]) => s + v, 0);
          bars(assets.map(([k, v]) => [k + " " + (total ? v / total * 100 : 0).toFixed(1) + "%", v]));
          lines.push("負債 " + money(debt) + " ｜ 淨資產 " + money(current.net));
        }
      }
      const shifted = (n: number) => iso(Date.UTC(+p.slice(0, 4), +p.slice(5) - 1 + n, 1)).slice(0, 7);
      return reply(
        lines.join("\n"),
        keys([name + " " + shifted(-1), ...(p < day.slice(0, 7) ? [name + " " + shifted(1)] : [])], [
          "統計圖表",
          "功能選單",
        ]),
      );
    } catch {
      return reply("無法讀取圖表，請檢查美元匯率或稍後再試。");
    }
  }
  if (/^(財務總覽|消費分布)(?: |$)/.test(cmd)) {
    const target = cmd.split(/ +/)[1] || day.slice(0, 7);
    if (!/^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(target) || target > day.slice(0, 7)) {
      return reply("請輸入已開始的月份，例如「財務總覽 2026-11」。");
    }
    try {
      const end = target === day.slice(0, 7) ? day : iso(Date.UTC(+target.slice(0, 4), +target.slice(5), 0));
      const flows = await read(
        "transactions",
        "select=amount,category,type,transaction_date&order=id&transaction_date=gte." + target +
          "-01&transaction_date=lte." + end,
      );
      const categories = new Map<string, number>();
      let income = 0, expense = 0;
      for (const r of flows) {
        if (r.type === "income") income += +r.amount;
        if (r.type !== "expense") continue;
        expense += +r.amount;
        const k = r.category || "未分類";
        categories.set(k, (categories.get(k) || 0) + +r.amount);
      }
      const lines = ["📊 " + target + " · 截至 " + end.slice(-2) + " 日 · NT$"];
      if (cmd.startsWith("財務總覽")) {
        lines.push(
          "收入 " + money(income) + "　支出 " + money(expense),
          "結餘 " + money(income - expense) + "　儲蓄率 " +
            (income > 0 ? ((income - expense) * 100 / income).toFixed(1) + "%" : "—"),
        );
      }
      lines.push("", expense ? "🍩 支出分布" : "本月還沒有支出");
      for (const [k, v] of [...categories].sort((a, b) => b[1] - a[1])) {
        if (expense > 0) {
          lines.push(
            k + " " + money(v) + "  " + (v * 100 / expense).toFixed(1) + "%\n" +
              "▰".repeat(Math.min(12, Math.max(1, Math.round(12 * v / expense)))),
          );
        }
      }
      return reply(lines.join("\n"));
    } catch {
      return reply("讀取失敗，請稍後再試。");
    }
  }
  if (cmd === "收支查詢") {
    return reply(
      "選擇報表，或輸入「搜尋 午餐」。",
      keys(["今天花多少", "昨天花多少"], ["本月統計", "本月預測"], ["最近10筆", "搜尋帳目"], [
        "取消上一筆",
        "功能選單",
      ]),
    );
  }
  if (cmd === "資產管理") {
    return reply(
      "可輸入「修改資產 11/15」指定日期。",
      keys(["更新本月資產"], ["我的資產", "資產變化"], ["分析資產"], back),
    );
  }
  if (cmd === "記帳說明") {
    return reply(
      "午餐120\n昨天早餐50 午餐120\n2026-11-15 捷運30\n收入 兼職800\n一次最多 10 筆。多筆或疑似重複時，請在 5 分鐘內確認。\n查編號請用「最近10筆」，再輸入「修改 #123 金額 150」或「撤銷 #123」。",
    );
  }
  const presets = new Map([
    ["早餐", [50, 65, 80]],
    ["午餐", [80, 100, 120]],
    ["晚餐", [100, 150, 200]],
    ["咖啡", [45, 60, 80]],
    ["捷運", [20, 25, 30]],
    ["飲料", [35, 50, 65]],
  ]);
  if (cmd === "快速記帳") {
    const labels = [...presets.keys()];
    return reply("選擇常用項目，再選金額。", keys(labels.slice(0, 3), labels.slice(3), back));
  }
  const prices = presets.get(cmd);
  if (prices) {
    return reply(
      "點金額就會記入今天的支出。自訂金額請輸入「" + cmd + "95」。",
      keys(prices.map((n) => cmd + " " + n), ["快速記帳", "功能選單"]),
    );
  }
  const history = (rows: Row[]) =>
    reply(
      rows.map((r) => "#" + r.id + " " + line(r)).join("\n") || "找不到符合的收支紀錄。",
      keys(["搜尋帳目", "收支查詢"], back),
    );
  if (cmd.startsWith("搜尋")) {
    const term = cmd.replace(/^搜尋(帳目)?/, "").trim();
    const help =
      "可輸入「搜尋 午餐」、「搜尋 2026-11」或「搜尋 2026-11-01~2026-11-15 午餐」。最多顯示最近 10 筆。";
    const datePattern = String.raw`\d{4}-\d{2}-\d{2}`;
    const period = new RegExp(
      "^(" + datePattern + "(?:\\s*~\\s*" + datePattern +
        ")?|\\d{4}-\\d{2})(?:\\s+(.+))?$",
    ).exec(term);
    const dateValid = (value: string) =>
      Number.isFinite(Date.parse(value)) && iso(Date.parse(value)) === value;
    const filters: string[] = [];
    const keyword = period ? period[2] : term;
    if (period) {
      const [first, last] = period[1].split(/\s*~\s*/);
      if (first.length === 7) {
        const start = first + "-01";
        if (!dateValid(start)) return reply("請輸入有效月份。");
        const end = new Date(start);
        end.setUTCMonth(end.getUTCMonth() + 1);
        filters.push(
          "transaction_date=gte." + start,
          "transaction_date=lt." + end.toISOString().slice(0, 10),
        );
      } else {
        if (!dateValid(first) || (last && (!dateValid(last) || first > last))) {
          return reply("請輸入有效日期，且起日須早於或等於迄日。");
        }
        if (last) filters.push("transaction_date=gte." + first, "transaction_date=lte." + last);
        else filters.push("transaction_date=eq." + first);
      }
    }
    if (keyword) {
      if (!/^[\p{L}\p{N} -]{1,50}$/u.test(keyword)) return reply(help);
      const pattern = "ilike.*" + encodeURIComponent(keyword) + "*";
      filters.push("or=(description." + pattern + ",category." + pattern + ")");
    }
    if (!filters.length) return reply(help);
    try {
      return history(
        await read(
          "transactions",
          "select=id,transaction_date,type,amount,category,description&" + filters.join("&") +
            "&order=transaction_date.desc,id.desc",
          10,
        ),
      );
    } catch {
      return reply("搜尋失敗，請稍後再試。");
    }
  }
  const choice = /^(確認記帳|放棄操作) ([a-f0-9]{12})$/.exec(cmd);
  if (choice) return ledger({ action: choice[1] === "確認記帳" ? "confirm" : "cancel", code: choice[2] });
  const change = /^(修改|撤銷)\s*#?(\d{1,18})(?:\s+(.+))?$/.exec(cmd);
  if (change) {
    const [, action, id, details] = change;
    if (action === "撤銷" && !details) return ledger({ action: "undo", id, items: [] });
    const editCommand = "修改 #" + id;
    if (action === "修改" && details === "金額") {
      return reply(
        "輸入新金額，例如「" + editCommand + " 金額 150」。送出後會先請你核對。",
        { inline_keyboard: [[{ text: "複製金額指令", copy_text: { text: editCommand + " 金額 " } }]] },
      );
    }
    const expenseCategories = [...Object.keys(expense), "其他支出"];
    const incomeCategories = [...Object.keys(income), "其他收入"];
    if (action === "修改" && details === "分類") {
      return reply(
        "選擇 #" + id + " 的新分類。送出後會先請你核對。",
        keys(
          ...[expenseCategories, incomeCategories].flatMap((categories) =>
            categories.map((category) => [editCommand + " 分類 " + category])
          ),
          [editCommand, "功能選單"],
        ),
      );
    }
    if (action === "修改" && details) {
      const amount = /^金額\s*(\d{1,10}(?:\.\d{1,2})?)$/.exec(details);
      const category = /^分類\s*(.+)$/.exec(details)?.[1];
      if (amount && Number(amount[1]) > 0) {
        return ledger({ action: "edit", id, amount: amount[1], items: [] });
      }
      if (
        category &&
        [...expenseCategories, ...incomeCategories].includes(category)
      ) {
        return ledger({ action: "edit", id, category, items: [] });
      }
      const replacement = parseEntries(details, day);
      if (!category && !amount && replacement?.length === 1) {
        const dated = /^(今天|昨天|前天|\d+[-年月/])/.test(details);
        return ledger({ action: "edit", id, items: replacement, keep_day: !dated });
      }
    }
    return reply(
      "編輯 #" + id + "，可輸入：\n修改 #" + id + " 金額 150\n修改 #" + id + " 分類 交通\n修改 #" + id +
        " 昨天 午餐150\n未指定日期會保留原日期。",
      keys([editCommand + " 金額", editCommand + " 分類"], ["撤銷 #" + id, "功能選單"]),
    );
  }
  const formCmd = /^(修改資產|更新(這個月|本月|當月)?資產|填寫資產|\/assets)(?:\s*(.*))?$/.exec(cmd);
  const dateHelp = "請輸入有效日期，例如「修改資產 11月」、「修改資產 11/15」或「修改資產 2025-11-15」。";
  if (/^(資產(?!變化)|確認資產)/.test(cmd)) {
    const help =
      "請輸入「資產 現金 3000」設定本月現值，或「資產 11/15 現金 3000」指定日期，或「資產 現金 +500」增減。美元可加 USD，首次請先用表格填匯率。";
    try {
      const match = /^資產\s+(.+?)\s+([+-]?)(\d{1,12}(?:\.\d{1,2})?)(?:\s+(USD|TWD))?$/i.exec(cmd);
      const confirm = /^確認資產 (\d+) (\d+) (-?\d+(?:\.\d+)?) ([a-f0-9]{32}) (\d{4}-\d{2}(?:-\d{2})?)$/.exec(
        cmd,
      );
      if (!match && !confirm) return reply(help);
      const parts = match?.[1].trim().split(/\s+/) ?? [];
      const spec = parts.length > 1 && /^(?:今天|上月|本月|上個月|\d+[-年月/])/.test(parts[0])
        ? parts.shift()!
        : "";
      const target = periodOf(confirm?.[5] || spec, day);
      if (!target) return reply(dateHelp);
      const snap = await assets(env, send, [], null, target);
      const found = snap.rows.filter((a) => confirm ? a.id === confirm[2] : a.name === parts.join(" "));
      if (found.length !== 1) return reply("找不到唯一的同名資產，請用「更新本月資產」查看完整名稱。");
      const row = found[0];
      const carry = row.value === null ? row.source : null;
      const a = carry ? { ...row, value: carry.value, cost: carry.cost, rate: carry.rate } : row;
      if (!a.rate || Number(a.rate) <= 0 || (match?.[4] && match[4].toUpperCase() !== a.currency)) {
        return reply("請用表格確認該項目的幣別和匯率。");
      }
      if (match?.[2] && a.value === null) return reply("本月還沒有這筆餘額，請先設定現值，再使用加減。");
      const expires = confirm ? Number(confirm[1]) : Math.floor(Date.now() / 1000) + 300;
      const value = confirm
        ? confirm[3]
        : match![2]
        ? (Number(a.value) + Number(match![2] + match![3])).toFixed(2)
        : match![3];
      const tag = await seal(secret, ["asset", member, owner, snap.period, a.id, a.version, value, expires]);
      if (!confirm) {
        return reply(
          [
            snap.period + " · " + a.name + " (" + a.currency + ")",
            (carry ? "帶入 " + carry.date + " 的現值 " : "原現值 ") + (a.value ?? "未填"),
            "新現值 " + value,
            a.syncMonth === false ? "此日之後已有紀錄，只更新指定日。" : "會同步月報。",
            "5 分鐘內按確認才會儲存。",
          ].join("\n"),
          {
            keyboard: [["確認資產 " + expires + " " + a.id + " " + value + " " + tag + " " + snap.period], [
              "功能選單",
            ]],
            one_time_keyboard: true,
            resize_keyboard: true,
          },
        );
      }
      if (expires * 1000 < Date.now() || tag !== confirm[4]) {
        return reply("資料已變更或確認已逾時，請重新輸入。");
      }
      const saved = await assets(
        env,
        send,
        [{
          id: a.id,
          version: a.version,
          value,
          rate: a.rate,
          cost: a.cost,
        }],
        "chat:" + tag,
        snap.period,
      );
      if (saved.duplicate) return reply("已處理過這次更新。");
      return reply("已更新 " + snap.period + " · " + a.name + " " + a.currency + " " + value);
    } catch {
      return reply("無法確認異動，請先查詢「我的資產」。");
    }
  }
  if (formCmd) {
    const target = periodOf(formCmd[3] || "", day);
    if (!target) return reply(dateHelp);
    const fallback = "請登入 Sharedlife 首頁，點「更新本月資產」。";
    try {
      const url = new URL(env.SHAREDLIFE_APP_URL?.trim() || "https://sharedlife-fifi.streamlit.app/");
      if (url.protocol !== "https:" || url.username || url.password) return reply(fallback);
      url.search = "?view=monthly";
      url.hash = "";
      return reply(
        target +
          " · 點「在 Telegram 內修改」可切換月份或日期，並帶入最近資料。也可輸入「資產 11/15 現金 3000」。",
        {
          inline_keyboard: [[{ text: "網站版（本月）", url: url.href }], [{
            text: "在 Telegram 內修改",
            web_app: { url: miniRoot + "assets.html" + (formCmd[3] ? "?target=" + target : "") },
          }]],
        },
      );
    } catch {
      return reply(fallback);
    }
  }
  try {
    if (cmd === "最近10筆" || cmd === "最近十筆") {
      const rows = await read("transactions", "select=*&order=created_at.desc,id.desc", 10);
      return history(rows);
    }
    if (cmd === "取消上一筆" || cmd === "撤銷上一筆") {
      const [last] = await read("transactions", "select=id&order=created_at.desc,id.desc", 1);
      return last ? ledger({ action: "undo", id: String(last.id), items: [] }) : reply("還沒有收支紀錄。");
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
  const parsed = parseEntries(cmd, day);
  if (!parsed) {
    return reply("請輸入「午餐120」、「昨天 晚餐350」或「早餐50 午餐120」。每次最多 10 筆。未入帳。");
  }
  return ledger({ action: "add", items: parsed });
}

if (import.meta.main && "Deno" in globalThis) {
  const env = Deno.env.toObject();
  Deno.serve((req: Request) => handle(req, env));
}
