import { approximateLocation, findFood, logFoodFailure } from "./food-places.ts";

const shortcuts = {
  keyboard: [[{ text: "分享目前位置", request_location: true }], ["功能選單"]],
  resize_keyboard: true,
  one_time_keyboard: true,
};

export async function foodCommand(
  command: string,
  location: unknown,
  send: typeof fetch,
) {
  const match = /^附近美食(?:\s+([\s\S]+))?$/.exec(command);
  if (!match && location === undefined) return;
  const sample = "也可輸入「附近美食 台北車站 / 拉麵」，用地標查詢。";
  const input = match?.[1]?.trim() ?? "";
  if (input.length > 100) return { text: "地標與餐點關鍵字最多 100 字。" };
  const [landmark, ...keywords] = input.split("/").map((part) => part.trim());
  const keyword = keywords.join("/");
  if (input && !landmark) return { text: "請先輸入地標。" + sample };
  const point = location === undefined ? null : approximateLocation(location);
  if (location !== undefined && !point) return { text: "無法讀取定位。" + sample };
  const search = point ? { point } : landmark ? { landmark, keyword } : null;
  if (!search) {
    return {
      text: "點「分享目前位置」，機器人會使用約略位置向 OpenStreetMap 的公共查詢服務查詢附近餐廳。" + sample,
      markup: shortcuts,
    };
  }
  try {
    const result = await findFood(search, send);
    if (!result) return { text: "找不到這個大台北地標。請換個名稱或分享目前位置。" };
    const { places, relaxed } = result;
    if (!places.length) return { text: "查不到符合條件的店家。試試其他地標或餐點關鍵字。" };
    const lines = places.map(({ name, address, distance, category }, i) =>
      [`${i + 1}. ${name}`, address, `直線約 ${distance} 公尺 · ${category}`]
        .filter(Boolean).join("\n")
    );
    return {
      text: ["附近美食｜© OpenStreetMap contributors", ...(relaxed ? ["備援資料無法確認餐點關鍵字，以下是附近店家。"] : []), ...lines, "距離為估算。營業時間請向店家確認。"].join("\n\n"),
      markup: { inline_keyboard: places.map(({ mapUrl, name }, i) => [
        { text: `查看地圖 ${i + 1}`, url: mapUrl },
        { text: `複製收藏指令 ${i + 1}`, copy_text: {
          text: `收藏美食 ${new URL(mapUrl).pathname.slice(1)} ${name.replace(/\s+/g, " ").slice(0, 60)}`,
        } },
      ]) },
    };
  } catch (error) {
    logFoodFailure("request", error);
    return { text: "店家查詢暫時無法使用，請稍後再試。" };
  }
}
