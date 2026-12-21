const cities = {
  台北: [25.04, 121.56], 新北: [25.01, 121.46], 基隆: [25.13, 121.74],
  桃園: [24.99, 121.30], 新竹: [24.81, 120.97], 台中: [24.16, 120.65],
  嘉義: [23.48, 120.45], 台南: [22.99, 120.20], 高雄: [22.63, 120.30],
  宜蘭: [24.76, 121.75], 花蓮: [23.99, 121.61], 台東: [22.76, 121.15],
} as const;

const days = { 今天: 0, 明天: 1, 後天: 2 } as const;
const help = "請指定城市和日期，例如「天氣 台北 明天」。支援今天、明天、後天的整日預報。";
const source = "https://open-meteo.com/";
const weatherQuestion = new RegExp(
  "^(今天|明天|後天)?(?:(" + Object.keys(cities).join("|") + ")市?)?" +
  "(今天|明天|後天)?(?:天氣(?:如何|怎樣|怎麼樣)?|會下雨嗎|會不會下雨|需要帶傘嗎)[？?。]?$"
);

function parseWeather(command: string) {
  const ai = /^(?:湯圓|問 Gemini(?=\s|$)|\/gemini(?=\s|$))\s*/i.exec(command);
  const text = command.slice(ai?.[0].length ?? 0);
  const prefix = /^天氣(?:\s+|[:：]|$)/.exec(text);
  const query = (prefix ? text.slice(prefix[0].length) + "天氣" : text).replace(/\s+/g, "").replace(/臺/g, "台");
  const match = weatherQuestion.exec(query);
  if (!prefix && !match) return undefined;
  if (!match?.[2] || (match[1] && match[3])) return null;
  const city = match[2] as keyof typeof cities;
  const offset = days[(match[1] || match[3] || "今天") as keyof typeof days];
  return { city, offset };
}

export async function weatherCommand(command: string, now: Date, send: typeof fetch) {
  const request = parseWeather(command);
  if (request === undefined) return;
  if (!request) return help;
  const requestedDate = new Date(now.getTime() + request.offset * 86400000);
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei" }).format(requestedDate);
  const [latitude, longitude] = cities[request.city];
  const query = new URL("https://api.open-meteo.com/v1/forecast");
  query.search = new URLSearchParams({
    latitude: String(latitude), longitude: String(longitude),
    daily: "temperature_2m_min,temperature_2m_max,precipitation_probability_max",
    timezone: "Asia/Taipei",
    forecast_days: "3",
  }).toString();
  try {
    const response = await send(query, { signal: AbortSignal.timeout(5000), redirect: "error" });
    if (!response.ok) throw new Error("Forecast unavailable");
    const { daily } = await response.json();
    const index = Array.isArray(daily?.time) ? daily.time.indexOf(day) : -1;
    const low = daily?.temperature_2m_min?.[index];
    const high = daily?.temperature_2m_max?.[index];
    const rain = daily?.precipitation_probability_max?.[index];
    if (![low, high, rain].every(Number.isFinite) || low > high || rain < 0 || rain > 100) {
      return "目前沒有這一天的完整預報。\n來源 " + source;
    }
    return [
      request.city + "天氣 · " + day + "（台灣時間）",
      "整日氣溫 " + low + "～" + high + " °C",
      "整日最高降雨機率 " + rain + "%",
      "資料來源 Open-Meteo · " + source,
    ].join("\n");
  } catch {
    return "天氣服務暫時無法使用，請稍後再試。\n來源 " + source;
  }
}
