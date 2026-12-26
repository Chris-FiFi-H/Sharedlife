import assert from "node:assert/strict";
import { handle, parse } from "../supabase/functions/telegram-ledger/index.ts";
const env = {
  TELEGRAM_WEBHOOK_SECRET: "x".repeat(64),
  TELEGRAM_OWNER_ID: "42",
  SHAREDLIFE_USER_ID: "member",
  SUPABASE_URL: "https://example.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "test",
};
const msg = {
  from: { id: 42, is_bot: false },
  chat: { type: "private", id: 42 },
  message_id: 1,
  date: 57600,
  text: "午餐 120",
};
const writes = [];
const run = (patch = {}, secret = env.TELEGRAM_WEBHOOK_SECRET) =>
  handle(
    new Request("https://example.invalid", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": secret },
      body: JSON.stringify({ message: { ...msg, ...patch } }),
    }),
    env,
    async (_, init) => {
      writes.push(JSON.parse(init.body));
      return Response.json(
        writes.length === 1
          ? {
            status: "saved",
            action: "add",
            rows: [{ id: 1, transaction_date: "1970-01-02", type: "expense", amount: 120 }],
            summary: { today: 120, month: 120, today_income: 0, month_income: 0 },
          }
          : { status: "repeat" },
      );
    },
  );
assert.equal((await run({}, "bad")).status, 403);
for (
  const patch of [
    { chat: { type: "group", id: 42 } },
    { from: { id: 7, is_bot: false }, chat: { id: 7, type: "private" } },
    { chat: { id: 8, type: "private" } },
    { forward_origin: {} },
  ]
) assert.equal((await run(patch)).status, 204);
await run({ text: "/start" });
assert.equal(writes.length, 0);
assert.match((await (await run()).json()).text, /已記帳/);
assert.match((await (await run()).json()).text, /未重複/);
assert.deepEqual(writes[0], writes[1]);
assert.deepEqual(writes[0], {
  member: "member",
  event_id: "42:1",
  request: {
    action: "add",
    items: [{
      day_recorded: "1970-01-02",
      kind: "expense",
      category_name: "飲食",
      memo: "午餐",
      total: "120",
    }],
  },
});
assert.equal(parse("收入 兼職 800").kind, "income");
for (const input of ["早餐 0", "午餐 -10", "晚餐 1.123"]) assert.equal(parse(input), null);

const query = async (text, data, opts = {}, checkUrl = () => {}) => {
  const res = await handle(
    new Request("https://example.invalid", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": env.TELEGRAM_WEBHOOK_SECRET },
      body: JSON.stringify({ message: { ...msg, text } }),
    }),
    { ...env, ...opts },
    async (url, init) => {
      assert.match(url, /user_id=eq.member/);
      checkUrl(new URL(url));
      assert.equal(init.method ?? "GET", "GET");
      return Response.json(data);
    },
  );
  return res.json();
};
const tx = [{ id: 9, category: "飲食", amount: 120, type: "expense" }, {
  category: "薪水",
  amount: 600,
  type: "income",
}];
assert.match((await query("本月統計", tx)).text, /結餘 480/);
assert.match((await query("今天花多少", tx)).text, /合計 120/);
assert.match((await query("本月飲食", tx)).text, /飲食 120/);
assert.match((await query("本月預測", [])).text, /儲蓄.* 0/);
assert.match((await query("我的資產", [])).text, /沒有資產/);
const button =
  (await query("更新這個月資產", [], { SHAREDLIFE_APP_URL: "https://example.org/?sl=old" })).reply_markup
    .inline_keyboard[0][0];
assert.equal(button.url, "https://example.org/?view=monthly");
await run({ text: "早餐50 午餐120" });
assert.equal(writes.at(-1).request.items.length, 2);
const editMenu = await query("修改 #123", []);
assert.ok(editMenu.reply_markup.keyboard.flat().includes("修改 #123 分類"));
const amountHelp = await query("修改 #123 金額", []);
assert.equal(amountHelp.reply_markup.inline_keyboard[0][0].copy_text.text, "修改 #123 金額 ");
const categoryMenu = await query("修改 #123 分類", []);
assert.ok(categoryMenu.reply_markup.keyboard.flat().includes("修改 #123 分類 交通"));
assert.ok(categoryMenu.reply_markup.keyboard.flat().includes("修改 #123 分類 其他收入"));
await run({ text: "修改 #123 分類 交通" });
assert.equal(writes.at(-1).request.action, "edit");
assert.equal(writes.at(-1).request.id, "123");
assert.equal(writes.at(-1).request.category, "交通");
await run({ text: "修改 #123 金額 50" });
assert.equal(writes.at(-1).request.amount, "50");
await run({ text: "撤銷 #123" });
assert.equal(writes.at(-1).request.action, "undo");
for (const command of ["更新這個月資產", "更新本月資產", "/assets"]) {
  const form = await query(command, []);
  assert.equal(
    form.reply_markup.inline_keyboard[0][0].url,
    "https://sharedlife-fifi.streamlit.app/?view=monthly",
  );
}

import { verifyMini } from "../supabase/functions/telegram-ledger/index.ts";
const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
const pub = Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("hex");
const params = new URLSearchParams({
  auth_date: String(Math.floor(Date.now() / 1000)),
  query_id: "q123",
  user: '{"id":42}',
});
const signed = "9167180377:WebAppData\n" + Array.from(params, ([k, v]) => k + "=" + v).join("\n");
params.set(
  "signature",
  Buffer.from(await crypto.subtle.sign("Ed25519", pair.privateKey, new TextEncoder().encode(signed)))
    .toString("base64url"),
);
assert.ok(await verifyMini(params.toString(), "42", pub));
assert.ok(!await verifyMini(params.toString(), "42"));
assert.ok(!await verifyMini(params.toString(), "43", pub));
params.set("query_id", "changed");
assert.ok(!await verifyMini(params.toString(), "42", pub));
assert.equal(
  (await query("修改資產", [])).reply_markup.inline_keyboard[1][0].web_app.url,
  "https://chris-fifi-h.github.io/Sharedlife/assets.html",
);
const asset = { id: "6", name: "現金", value: "100", rate: "1", currency: "TWD", cost: "10", version: "v1" };
let saved = [];
async function assetCmd(text) {
  const res = await handle(
    new Request("https://example.invalid", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": env.TELEGRAM_WEBHOOK_SECRET },
      body: JSON.stringify({ message: { ...msg, text } }),
    }),
    env,
    async (url, init) => {
      assert.match(url, /rpc\/telegram_assets_v9$/);
      const payload = JSON.parse(init.body);
      assert.equal(payload.member, "member");
      if (payload.edits.length) saved.push(payload.edits);
      return Response.json({ rows: [asset], period: payload.target });
    },
  );
  return res.json();
}
for (const [arg, n] of [["-50", 50], ["+50", 150], ["3000", 3000]]) {
  const preview = await assetCmd("資產 現金 " + arg);
  const button = preview.reply_markup.keyboard[0][0];
  assert.equal(saved.length, 0);
  await assetCmd(button + "9");
  assert.equal(saved.length, 0);
  await assetCmd(button);
  assert.equal(saved[0][0].cost, "10");
  assert.equal(+saved.pop()[0].value, n);
}
asset.value = null;
assert.match((await assetCmd("資產 現金 +50")).text, /還沒有/);
assert.match((await assetCmd("資產 現金 800 USD")).text, /幣別/);
assert.equal(saved.length, 0);

import { periodOf } from "../supabase/functions/telegram-ledger/index.ts";
for (
  const [input, expected] of [
    ["上月", "2025-12"],
    ["2024年2月29日", "2024-02-29"],
    ["11/5", "2026-11-05"],
    ["2/29", null],
    ["11月", "2026-11"],
    ["2024-13", null],
    ["2026-04-31", null],
  ]
) {
  assert.equal(periodOf(input, "2026-01-03"), expected);
}
assert.match(
  (await query("修改資產 2025-02-02", [])).reply_markup.inline_keyboard[1][0].web_app.url,
  /target=2025-02-02/,
);
assert.match((await query("修改資產 2月30日", [])).text, /有效日期/);
asset.source = { date: "2024-04-22", value: "200", cost: "20", rate: "1" };
const proposal = await assetCmd("資產 2024-05-01 現金 +50");
assert.match(proposal.text, /帶入 2024-04-22/);
const ok = proposal.reply_markup.keyboard[0][0];
await assetCmd(ok.replace("2024-05-01", "2024-05-02"));
assert.equal(saved.length, 0);
await assetCmd(ok);
assert.equal(+saved[0][0].value, 250);

import { parseEntries } from "../supabase/functions/telegram-ledger/index.ts";
const dated = (t) => parseEntries(t, "2026-01-01");
assert.equal(dated("午餐120")[0].total, "120");
assert.equal(dated("前天 晚餐 100")[0].day_recorded, "2025-12-30");
assert.deepEqual(dated("昨天早餐50 午餐120 飲料60；今天 薪水 50000").map((r) => r.day_recorded), [
  "2025-12-31",
  "2025-12-31",
  "2025-12-31",
  "2026-01-01",
]);
assert.equal(dated("2024-02-29 加油 103.50")[0].day_recorded, "2024-02-29");
assert.equal(dated("12/10加油1200")[0].day_recorded, "2026-12-10");
for (
  const bad of [
    "2/30 早餐50",
    "晚餐-20",
    "咖啡0",
    "早餐20 午餐",
    "早餐100 雞蛋-2",
    "早餐1.345",
    "午餐1000元",
    "午餐1,200",
    "/start",
    "今天 50",
    "午餐50 昨天",
    "早餐50 ".repeat(11),
  ]
) assert.equal(dated(bad), null, bad);
const buttons = async (text) => (await query(text, [])).reply_markup.keyboard.flat();
const mainButtons = await buttons("/start");
for (const label of ["✍️ 快速記帳", "修改資產", "問 Gemini"]) assert.ok(mainButtons.includes(label));
assert.ok((await buttons("收支查詢")).includes("搜尋帳目"));
assert.ok((await buttons("資產管理")).includes("更新本月資產"));
for (const label of (await buttons("快速記帳")).slice(0, -1)) {
  for (const item of (await buttons(label)).slice(0, 3)) assert.equal(dated(item)[0].memo, label);
}
const sample = [{
  id: 9,
  description: "午餐",
  category: "飲食",
  amount: 120,
  type: "expense",
  transaction_date: "2026-11-15",
}];
for (const text of ["搜尋 午餐", "搜尋 2026-11-15", "最近10筆"]) {
  assert.match((await query(text, sample)).text, /#9 2026-11-15 − 120 飲食 午餐/);
}
assert.match((await query("搜尋 2026-02-30", sample)).text, /有效日期/);
assert.match((await query("搜尋 *,id.eq.9", sample)).text, /最多顯示/);
const flowTest = [{ type: "income", amount: "100", transaction_date: "1970-01-01" }, {
  type: "expense",
  amount: "30",
  category: "飲食",
  transaction_date: "1970-01-01",
}];
assert.match((await query("📊 財務總覽", flowTest)).text, /儲蓄率 70.0%/);
assert.match((await query("🍩 消費分布", flowTest)).text, /飲食 30  100.0%/);
assert.match((await query("財務總覽", [])).text, /儲蓄率 —/);
assert.match((await query("財務總覽 2026-13", [])).text, /月份/);
import { charts } from "../supabase/functions/telegram-ledger/index.ts";
const fixture = await charts(
  async (table) =>
    table === "transactions"
      ? [
        { type: "expense", amount: 40, transaction_date: "2024-02-29" },
        { type: "expense", amount: 50, transaction_date: "2024-03-01" },
      ]
      : [
        {
          year: 2024,
          month: 3,
          current_value: "10",
          currency: "USD",
          exchange_rate: "32",
          asset_categories: { section: "investment" },
        },
        { year: 2024, month: 3, current_value: "-50", currency: "TWD" },
      ],
  "2024-03",
  "2024-03-31",
);
assert.equal(fixture.previousEnd, 29);
assert.equal(fixture.previous, 40);
assert.equal(fixture.days[0], 50);
assert.equal(fixture.months[11].net, 270);
assert.equal(fixture.months[10].net, null);
assert.equal(fixture.debt, 50);
assert.deepEqual(fixture.assets, [["證券／投資", 320]]);
assert.match((await query("每日支出", flowTest)).text, /1日  30/);
assert.match((await query("月份比較", flowTest)).text, /支出差額 30/);
assert.match((await query("資產配置", [])).text, /未填/);
assert.ok((await buttons("📈 統計圖表")).includes("資產成長"));
assert.match((await query("互動儀表板", [])).reply_markup.inline_keyboard[0][0].web_app.url, /charts\.html/);
assert.equal(
  (await handle(
    new Request("https://example.invalid/?mini=1", {
      method: "POST",
      headers: { origin: "https://sharedlife-fifi.streamlit.app" },
      body: JSON.stringify({ dashboard: true, init: "bad" }),
    }),
    env,
    () => assert.fail(),
  )).status,
  403,
);
assert.match(
  (await query("搜尋 2026-12 午餐", sample, {}, (url) => {
    assert.deepEqual(url.searchParams.getAll("transaction_date"), ["gte.2026-12-01", "lt.2027-01-01"]);
    assert.equal(url.searchParams.get("or"), "(description.ilike.*午餐*,category.ilike.*午餐*)");
  })).text,
  /#9/,
);
assert.match(
  (await query("搜尋 2024-02-29 ~ 2024-03-01", sample, {}, (url) => {
    assert.deepEqual(url.searchParams.getAll("transaction_date"), ["gte.2024-02-29", "lte.2024-03-01"]);
  })).text,
  /#9/,
);
assert.match((await query("搜尋 2026-11-15~2026-11-01", [])).text, /起日/);
assert.match((await query("搜尋 2026-13", [])).text, /有效月份/);
for (const [origin, status] of [["https://chris-fifi-h.github.io", 204], ["https://example.org", 403]]) {
  const url = "https://example.invalid/?mini=1";
  const preflight = await handle(
    new Request(url, { method: "OPTIONS", headers: { origin } }),
    env,
    () => assert.fail(),
  );
  assert.equal(preflight.status, status);
  if (status === 204) assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  const unsigned = await handle(
    new Request(url, {
      method: "POST",
      headers: { origin },
      body: JSON.stringify({ dashboard: true, init: "invalid" }),
    }),
    env,
    () => assert.fail(),
  );
  assert.equal(unsigned.status, 403);
}

const geminiQuestion = async (text, upstream = 200) => {
  let calls = 0;
  const response = await handle(
    new Request("https://example.invalid", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": env.TELEGRAM_WEBHOOK_SECRET },
      body: JSON.stringify({ message: { ...msg, text } }),
    }),
    { ...env, GEMINI_API_KEY: "fixture" },
    async (url, init) => {
      calls++;
      assert.match(url, /^https:\/\/generativelanguage.googleapis.com\//);
      assert.deepEqual(JSON.parse(init.body).contents, [{ parts: [{ text: "什麼是匯率？" }] }]);
      return Response.json({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: "貨幣之間的換算比率。" }] } }],
      }, { status: upstream });
    },
  );
  return { text: (await response.json()).text, calls };
};
assert.match((await geminiQuestion("湯圓什麼是匯率？")).text, /貨幣之間/);
assert.match((await geminiQuestion("湯圓 什麼是匯率？", 429)).text, /稍後重試/);
assert.equal((await geminiQuestion("湯圓")).calls, 0);

for (const alias of ["問 Gemini", "/gemini"]) {
  const help = await geminiQuestion(alias);
  assert.match(help.text, /湯圓 你的問題.*Google Gemini/);
  assert.equal(help.calls, 0);
  const answer = await geminiQuestion(alias + " 什麼是匯率？");
  assert.match(answer.text, /貨幣之間/);
  assert.equal(answer.calls, 1);
}

const weatherMessage = async (text, fixture) => {
  const response = await handle(
    new Request("https://example.invalid", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": env.TELEGRAM_WEBHOOK_SECRET },
      body: JSON.stringify({
        message: { ...msg, date: Date.parse("2026-12-20T16:30:00Z") / 1000, text },
      }),
    }),
    { ...env, GEMINI_API_KEY: "fixture" },
    async (url) => {
      assert.ok(fixture, "no upstream call for missing city");
      assert.equal(url.origin, "https://api.open-meteo.com");
      assert.equal(url.searchParams.get("latitude"), "25.04");
      assert.equal(url.searchParams.get("timezone"), "Asia/Taipei");
      return fixture();
    },
  );
  return (await response.json()).text;
};
const forecast = () => Response.json({
  daily: {
    time: ["2026-12-21", "2026-12-22"],
    temperature_2m_min: [15, 16],
    temperature_2m_max: [20, 22],
    precipitation_probability_max: [0, 80],
  },
});
for (const command of ["天氣 台北 明天", "湯圓 明天臺北會下雨嗎？"]) {
  assert.match(await weatherMessage(command, forecast), /2026-12-22[\s\S]*16～22 °C[\s\S]*80%[\s\S]*Open-Meteo/);
}
assert.match(await weatherMessage("天氣 台北 今天", forecast), /降雨機率 0%/);
assert.match(await weatherMessage("天氣 台北 後天", forecast), /沒有這一天/);
assert.match(await weatherMessage("湯圓 明天會下雨嗎？"), /指定城市/);
assert.match(await weatherMessage("天氣 台北 明天", () => new Response(null, { status: 429 })), /暫時無法/);
assert.match(await geminiQuestion("湯圓 什麼是匯率？").then((result) => result.text), /貨幣之間/);

const savedCommand = async (text, upstream) => {
  const response = await handle(new Request("https://example.invalid", {
    method: "POST",
    headers: { "X-Telegram-Bot-Api-Secret-Token": env.TELEGRAM_WEBHOOK_SECRET },
    body: JSON.stringify({ message: { ...msg, text } }),
  }), env, upstream);
  return (await response.json()).text;
};
assert.match(await savedCommand("收藏美食 node/123 豆花", (url, init) => {
  assert.equal(url.pathname, "/rest/v1/telegram_saved_items");
  assert.match(init.headers.Prefer, /merge-duplicates/);
  assert.deepEqual(JSON.parse(init.body), { owner_id: "member", kind: "food", item_key: "node/123", value: "豆花" });
  return new Response(null, { status: 201 });
}), /已收藏/);
assert.match(await savedCommand("移除美食 node/123", (url, init) => {
  assert.equal(init.method, "DELETE");
  assert.equal(url.searchParams.get("owner_id"), "eq.member");
  assert.equal(url.searchParams.get("item_key"), "eq.node/123");
  return new Response(null, { status: 204 });
}), /已從清單移除/);
let staged = 0;
const presetPreview = await savedCommand("使用常用 通勤", (url, init) => {
  if (url instanceof URL) {
    assert.equal(url.searchParams.get("kind"), "eq.preset");
    assert.equal(url.searchParams.get("item_key"), "eq.通勤");
    return Response.json([{ value: "捷運30" }]);
  }
  assert.match(url, /\/rpc\/telegram_ledger_v11$/);
  const { request } = JSON.parse(init.body);
  assert.equal(request.force_confirmation, true);
  assert.equal(request.items[0].memo, "捷運");
  staged += 1;
  return Response.json({ status: "preview", code: "a".repeat(12), task: request });
});
assert.equal(staged, 1);
assert.match(presetPreview, /5 分鐘內按確認/);
