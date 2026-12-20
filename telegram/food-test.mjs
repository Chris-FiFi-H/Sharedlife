import assert from "node:assert/strict";
import { handle } from "../supabase/functions/telegram-ledger/index.ts";

const env = {
  TELEGRAM_WEBHOOK_SECRET: "x".repeat(64),
  TELEGRAM_OWNER_ID: "42",
  SHAREDLIFE_USER_ID: "member",
  SUPABASE_URL: "https://example.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "test",
  GOOGLE_PLACES_API_KEY: "places-fixture",
};
const message = {
  from: { id: 42, is_bot: false },
  chat: { type: "private", id: 42 },
  message_id: 1,
  date: 57600,
};
const call = (fields, send = () => assert.fail("unexpected upstream call"), settings = env) =>
  handle(new Request("https://example.invalid", {
    method: "POST",
    headers: { "X-Telegram-Bot-Api-Secret-Token": settings.TELEGRAM_WEBHOOK_SECRET },
    body: JSON.stringify({ message: { ...message, ...fields } }),
  }), settings, send);
const json = async (...args) => (await call(...args)).json();

const menu = await json({ text: "/start" });
assert.ok(menu.reply_markup.keyboard.flat().includes("附近美食"));
const help = await json({ text: "附近美食" });
assert.match(help.text, /約略位置.*Google Maps/);
assert.equal(help.reply_markup.keyboard[0][0].request_location, true);

const disabled = { ...env, GOOGLE_PLACES_API_KEY: "" };
assert.match((await json({ text: "附近美食" }, undefined, disabled)).text, /尚未設定/);
assert.ok(!(await json({ text: "/start" }, undefined, disabled)).reply_markup.keyboard.flat().includes("附近美食"));
assert.match((await json({ location: { latitude: 200, longitude: 121 } })).text, /無法讀取定位/);

const position = { latitude: 25.047829, longitude: 121.517021 };
for (const fields of [
  { chat: { type: "group", id: -1 }, location: position },
  { from: { id: 43, is_bot: false }, chat: { type: "private", id: 43 }, location: position },
  { forward_origin: { type: "user" }, location: position },
]) assert.equal((await call(fields)).status, 204);

const place = { id: "fixture-id", displayName: { text: "測試拉麵" }, rating: 4.3 };
const nearby = await json({ location: position }, async (url, init) => {
  assert.equal(url, "https://places.googleapis.com/v1/places:searchNearby");
  assert.equal(init.headers["X-Goog-Api-Key"], env.GOOGLE_PLACES_API_KEY);
  assert.deepEqual(JSON.parse(init.body).locationRestriction.circle, {
    center: { latitude: 25.048, longitude: 121.517 },
    radius: 1000,
  });
  assert.ok(!init.body.includes("member"));
  return Response.json({ places: [place] });
});
assert.match(nearby.text, /測試拉麵[\s\S]*未確認 · 評分 4.3\/5/);
const map = new URL(nearby.reply_markup.inline_keyboard[0][0].url);
assert.equal(map.origin, "https://www.google.com");
assert.equal(map.searchParams.get("query_place_id"), "fixture-id");

const landmark = { text: "附近美食 台北車站 拉麵" };
const result = await json(landmark, async (url, init) => {
  assert.equal(url, "https://places.googleapis.com/v1/places:searchText");
  assert.match(JSON.parse(init.body).textQuery, /台北車站 拉麵/);
  return Response.json({ places: [{ ...place, currentOpeningHours: { openNow: false } }] });
});
assert.match(result.text, /目前未營業/);
assert.match((await json(landmark, async () => Response.json({}))).text, /查不到/);
assert.match((await json(landmark, async () => new Response(null, { status: 429 }))).text, /暫時無法/);
console.log("Food search webhook tests passed");
