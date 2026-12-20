import assert from "node:assert/strict";
import { handle } from "../supabase/functions/telegram-ledger/index.ts";

const env = {
  TELEGRAM_WEBHOOK_SECRET: "x".repeat(64),
  TELEGRAM_OWNER_ID: "42",
  SHAREDLIFE_USER_ID: "member",
  SUPABASE_URL: "https://example.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "test",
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
assert.match(help.text, /約略位置.*OpenStreetMap/);
assert.equal(help.reply_markup.keyboard[0][0].request_location, true);

assert.match((await json({ location: { latitude: 200, longitude: 121 } })).text, /無法讀取定位/);

const position = { latitude: 25.047829, longitude: 121.517021 };
for (const fields of [
  { chat: { type: "group", id: -1 }, location: position },
  { from: { id: 43, is_bot: false }, chat: { type: "private", id: 43 }, location: position },
  { forward_origin: { type: "user" }, location: position },
]) assert.equal((await call(fields)).status, 204);

const ramen = {
  type: "node", id: 123, lat: 25.0483, lon: 121.517,
  tags: { name: "測試拉麵", amenity: "restaurant", cuisine: "ramen" },
};
const cafe = {
  type: "way", id: 456, center: { lat: 25.0471, lon: 121.517 },
  tags: { name: "測試咖啡", amenity: "cafe" },
};
const nearbyResult = () => Response.json({ elements: [cafe, ramen] });
const nearby = await json({ location: position }, async (url, init) => {
  assert.equal(url.origin, "https://overpass.openstreetmap.fr");
  assert.match(init.body.get("data"), /around:1000,25.048,121.517/);
  assert.ok(!init.body.get("data").includes(String(position.latitude)));
  return nearbyResult();
});
assert.match(nearby.text, /OpenStreetMap contributors[\s\S]*1\. 測試拉麵[\s\S]*直線約 33 公尺[\s\S]*2\. 測試咖啡/);
assert.equal(nearby.reply_markup.inline_keyboard[0][0].url, "https://www.openstreetmap.org/node/123");
assert.equal(nearby.reply_markup.inline_keyboard[1][0].url, "https://www.openstreetmap.org/way/456");

const landmark = { text: "附近美食 台北火車站 / 拉麵" };
const geocode = { features: [{ geometry: { coordinates: [121.517, 25.048] } }] };
const lookup = (data) => async (url) => {
  if (url.hostname === "photon.komoot.io") {
    assert.equal(url.searchParams.get("q"), "台北火車站");
    return Response.json(geocode);
  }
  assert.ok(!String(url).includes(encodeURIComponent("拉麵")));
  return Response.json(data);
};
const result = await json(landmark, lookup({ elements: [cafe, ramen] }));
assert.match(result.text, /測試拉麵/);
assert.doesNotMatch(result.text, /測試咖啡/);
assert.match((await json(landmark, async () => Response.json({ features: [] }))).text, /找不到.*地標/);
assert.match((await json(landmark, lookup({ elements: [cafe] }))).text, /查不到/);
assert.match((await json(landmark, lookup({ elements: [], remark: "timeout" }))).text, /暫時無法/);
assert.match((await json(landmark, async () => new Response(null, { status: 429 }))).text, /暫時無法/);
const fallback = await json({ text: "附近美食 臺北車站 / 拉麵" }, async (url) => {
  if (url.hostname === "overpass.openstreetmap.fr") return new Response(null, { status: 503 });
  assert.equal(url.pathname, "/reverse");
  assert.equal(url.searchParams.get("lat"), "25.048");
  assert.deepEqual(url.searchParams.getAll("osm_tag"), ["amenity:restaurant", "amenity:cafe", "amenity:fast_food"]);
  return Response.json({ features: [{
    geometry: { coordinates: [121.517, 25.0483] },
    properties: { osm_type: "N", osm_id: 123, osm_value: "restaurant", name: "附近餐廳" },
  }] });
});
assert.match(fallback.text, /備援資料無法確認餐點關鍵字/);
assert.match(fallback.text, /附近餐廳/);
assert.equal(fallback.reply_markup.inline_keyboard[0][0].url, "https://www.openstreetmap.org/node/123");
console.log("Food search webhook tests passed");
