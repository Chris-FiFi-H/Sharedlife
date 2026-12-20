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
type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_type?: string;
    osm_id?: number;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
  };
};

const landmarkAliases: Record<string, Point> = {
  台北車站: { latitude: 25.048, longitude: 121.517 },
  台北101: { latitude: 25.034, longitude: 121.565 },
  中山站: { latitude: 25.053, longitude: 121.521 },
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
  const normalized = landmark.replace(/臺/g, "台").replace(/\s/g, "");
  if (Object.hasOwn(landmarkAliases, normalized)) return landmarkAliases[normalized];
  const url = new URL("https://photon.komoot.io/api/");
  url.search = new URLSearchParams({
    q: landmark, limit: "1", bbox: "121.25,24.8,121.95,25.35",
  }).toString();
  const response = await send(url, {
    headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(4000), redirect: "error",
  });
  if (!response.ok) throw new LookupFailure("photon-landmark", response.status);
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

class LookupFailure extends Error {
  readonly source: string;
  readonly status: number;

  constructor(source: string, status: number) {
    super("Food provider failed");
    this.source = source;
    this.status = status;
  }
}

async function overpassRestaurants(center: Point, send: typeof fetch): Promise<OsmElement[]> {
  const query = `[out:json][timeout:4];nwr(around:1000,${center.latitude},${center.longitude})` +
    '["amenity"~"^(restaurant|cafe|fast_food)$"]["name"];out center;';
  const response = await send(new URL("https://overpass.openstreetmap.fr/api/interpreter"), {
    method: "POST",
    headers: { "User-Agent": userAgent },
    body: new URLSearchParams({ data: query }),
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  if (!response.ok) throw new LookupFailure("overpass", response.status);
  const { elements, remark }: { elements?: OsmElement[]; remark?: string } = await response.json();
  if (!Array.isArray(elements) || remark) throw new Error("Incomplete restaurant response");

  return elements;
}

async function photonRestaurants(center: Point, send: typeof fetch): Promise<OsmElement[]> {
  const url = new URL("https://photon.komoot.io/reverse");
  url.search = new URLSearchParams({
    lat: String(center.latitude), lon: String(center.longitude), radius: "1", limit: "50",
  }).toString();
  for (const category of Object.keys(categories)) url.searchParams.append("osm_tag", "amenity:" + category);
  const response = await send(url, {
    headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(5000), redirect: "error",
  });
  if (!response.ok) throw new LookupFailure("photon-nearby", response.status);
  const { features }: { features?: PhotonFeature[] } = await response.json();
  if (!Array.isArray(features)) throw new Error("Invalid nearby response");
  const types = { N: "node", W: "way", R: "relation" } as const;
  return features.flatMap(({ geometry, properties }) => {
    const type = types[properties?.osm_type as keyof typeof types];
    const id = properties?.osm_id;
    const name = properties?.name;
    const amenity = properties?.osm_value;
    const [lon, lat] = geometry?.coordinates ?? [];
    if (!type || typeof id !== "number" || !name || !amenity || !Object.hasOwn(categories, amenity)) return [];
    return [{
      type, id, lon, lat,
      tags: { name, amenity, "addr:street": properties?.street ?? "", "addr:housenumber": properties?.housenumber ?? "" },
    }];
  });
}

export function logFoodFailure(stage: string, error: unknown) {
  if (error instanceof LookupFailure) {
    console.warn("Food lookup", stage, error.source, error.status);
  } else {
    console.warn("Food lookup", stage, error instanceof DOMException && error.name === "TimeoutError" ? "timeout" : "unavailable");
  }
}

export async function findFood(search: FoodSearch, send: typeof fetch) {
  const center = "point" in search ? approximateLocation(search.point) : await locateLandmark(search.landmark, send);
  if (!center) return null;
  const keyword = "keyword" in search ? search.keyword?.normalize("NFKC").toLowerCase() : undefined;
  let elements: OsmElement[];
  let fallback = false;
  try {
    elements = await overpassRestaurants(center, send);
  } catch (error) {
    logFoodFailure("primary nearby", error);
    elements = await photonRestaurants(center, send);
    fallback = true;
  }

  const places = elements.flatMap(({ type, id, tags, lat, lon, center: geometry }) => {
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
    const matches = !keyword || matchText.includes(keyword);
    const address = tags["addr:full"] || [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ");
    return [{
      matches, name: name.slice(0, 120), address: address.slice(0, 180), distance,
      category: [category, ...cuisine].join(" · ").slice(0, 90),
      mapUrl: `https://www.openstreetmap.org/${type}/${id}`,
    }];
  }).sort((a, b) => a.distance - b.distance);
  const matches = places.filter((place) => place.matches);
  const relaxed = fallback && !!keyword && !matches.length && places.length > 0;
  return { places: (relaxed ? places : matches).slice(0, 5), relaxed };
}
