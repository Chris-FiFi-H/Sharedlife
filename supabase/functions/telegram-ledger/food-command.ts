import { approximateLocation, findFood } from "./food-places.ts";

const shortcuts = {
  keyboard: [[{ text: "分享目前位置", request_location: true }], ["功能選單"]],
  resize_keyboard: true,
  one_time_keyboard: true,
};

export async function foodCommand(
  command: string,
  location: unknown,
  apiKey: string | undefined,
  send: typeof fetch,
) {
  const match = /^附近美食(?:\s+([\s\S]+))?$/.exec(command);
  if (!match && location === undefined) return;
  const sample = "也可輸入「附近美食 台北車站 拉麵」，用地標查詢。";
  const key = apiKey?.trim();
  if (!key) return { text: "附近美食尚未設定店家查詢服務。" };
  const landmark = match?.[1]?.trim();
  const point = location === undefined ? null : approximateLocation(location);
  if (location !== undefined && !point) return { text: "無法讀取定位。" + sample };
  const search = point ? { point } : landmark ? { landmark } : null;
  if (!search) {
    return {
      text: "點「分享目前位置」，機器人會使用約略位置向 Google Maps 查詢附近餐廳。" + sample,
      markup: shortcuts,
    };
  }
  if (landmark && landmark.length > 100) return { text: "地標與餐點關鍵字最多 100 字。" };
  try {
    const places = await findFood(search, key, send);
    if (!places.length) return { text: "查不到符合條件的店家。試試其他地標或餐點關鍵字。" };
    const lines = places.map(({ name, address, rating, hours }, i) =>
      [`${i + 1}. ${name}`, address, [hours, rating == null ? null : `評分 ${rating}/5`].filter(Boolean).join(" · ")]
        .filter(Boolean).join("\n")
    );
    return {
      text: ["附近美食｜Google Maps", ...lines].join("\n\n"),
      markup: { inline_keyboard: places.map(({ mapUrl }, i) => [{ text: `查看地圖 ${i + 1}`, url: mapUrl }]) },
    };
  } catch {
    return { text: "店家查詢暫時無法使用，請稍後再試。" };
  }
}
