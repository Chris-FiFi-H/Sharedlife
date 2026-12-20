type Point = { latitude: number; longitude: number };

export type FoodSearch = { point: Point } | { landmark: string; keyword?: string };

type OsmElement = {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

const cuisineNames: Record<string, string> = {
  ramen: "拉麵", noodle: "麵食", japanese: "日式", chinese: "中式",
  taiwanese: "台式", korean: "韓式", coffee_shop: "咖啡",
  burger: "漢堡", hot_pot: "火鍋", vegetarian: "素食",
};
const userAgent = "Sharedlife/1.0 (https://github.com/Chris-FiFi-H/Sharedlife)";
const categories: Record<string, string> = { restaurant: "餐廳", cafe: "咖啡", fast_food: "速食" };

export function approximateLocation(value: unknown): Point | null {
  if (!value || typeof value !== "object") return null;
  const { latitude, longitude } = value as Point;
  if (
    !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
    !Number.isFinite(longitude) || Math.abs(longitude) > 180
  ) return null;
  return {
    latitude: Math.round(latitude * 1000) / 1000,
    longitude: Math.round(longitude * 1000) / 1000,
  };
}

async function locateLandmark(landmark: string, send: typeof fetch): Promise<Point | null> {
  const url = new URL("https://photon.komoot.io/api/");
  url.search = new URLSearchParams({
    q: landmark, limit: "1", bbox: "121.25,24.8,121.95,25.35",
  }).toString();
  const response = await send(url, {
    headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(4000), redirect: "error",
  });
  if (!response.ok) throw new Error("Landmark lookup failed");
  const { features } = await response.json();
  if (!Array.isArray(features)) throw new Error("Invalid landmark response");
  const [longitude, latitude] = features[0]?.geometry?.coordinates ?? [];
  return approximateLocation({ latitude, longitude });
}

function distanceMeters(from: Point, lat: number, lon: number) {
  const rad = Math.PI / 180;
  const latitudeDelta = (lat - from.latitude) * rad;
  const longitudeDelta = (lon - from.longitude) * rad;
  const a = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(from.latitude * rad) * Math.cos(lat * rad) * Math.sin(longitudeDelta / 2) ** 2;
  return Math.round(12742000 * Math.asin(Math.min(1, Math.sqrt(a))));
}

export async function findFood(search: FoodSearch, send: typeof fetch) {
  const center = "point" in search ? approximateLocation(search.point) : await locateLandmark(search.landmark, send);
  if (!center) return null;
  const keyword = "keyword" in search ? search.keyword?.normalize("NFKC").toLowerCase() : undefined;
  const query = `[out:json][timeout:8];nwr(around:1000,${center.latitude},${center.longitude})` +
    '["amenity"~"^(restaurant|cafe|fast_food)$"]["name"];out center;';
  const response = await send(new URL("https://overpass.openstreetmap.fr/api/interpreter"), {
    method: "POST",
    headers: { "User-Agent": userAgent },
    body: new URLSearchParams({ data: query }),
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Restaurant lookup failed");
  const { elements, remark }: { elements?: OsmElement[]; remark?: string } = await response.json();
  if (!Array.isArray(elements) || remark) throw new Error("Incomplete restaurant response");

  return elements.flatMap(({ type, id, tags, lat, lon, center: geometry }) => {
    const latitude = geometry?.lat ?? lat;
    const longitude = geometry?.lon ?? lon;
    const name = (tags?.["name:zh-Hant"] || tags?.["name:zh"] || tags?.name)?.trim();
    if (!tags || !name || !Number.isSafeInteger(id) || !["node", "way", "relation"].includes(type) ||
      typeof latitude !== "number" || !Number.isFinite(latitude) ||
      typeof longitude !== "number" || !Number.isFinite(longitude)) return [];
    const distance = distanceMeters(center, latitude, longitude);
    if (distance > 1000) return [];
    const cuisine = (tags.cuisine || "").split(";").map((tag) => cuisineNames[tag] ?? tag).filter(Boolean);
    const category = categories[tags.amenity] ?? "餐飲";
    const matchText = [name, tags.name, tags.cuisine, category, ...cuisine].join(" ").normalize("NFKC").toLowerCase();
    if (keyword && !matchText.includes(keyword)) return [];
    const address = tags["addr:full"] || [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ");
    return [{
      name: name.slice(0, 120), address: address.slice(0, 180), distance,
      category: [category, ...cuisine].join(" · ").slice(0, 90),
      mapUrl: `https://www.openstreetmap.org/${type}/${id}`,
    }];
  }).sort((a, b) => a.distance - b.distance).slice(0, 5);
}
