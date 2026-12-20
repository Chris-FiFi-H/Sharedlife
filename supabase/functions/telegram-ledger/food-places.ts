type Point = { latitude: number; longitude: number };

export type FoodSearch = { point: Point } | { landmark: string };

type Place = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  rating?: number;
  currentOpeningHours?: { openNow?: boolean };
};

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

export async function findFood(search: FoodSearch, key: string, send: typeof fetch) {
  const fields = "places.id,places.displayName,places.formattedAddress,places.rating,places.currentOpeningHours.openNow";
  const nearby = "point" in search;
  const body = nearby
    ? {
      includedTypes: ["restaurant"],
      maxResultCount: 5,
      rankPreference: "DISTANCE",
      locationRestriction: { circle: { center: search.point, radius: 1000 } },
    }
    : { textQuery: `${search.landmark} 附近美食 台灣`, pageSize: 5, regionCode: "TW" };
  const method = nearby ? "searchNearby" : "searchText";
  const response = await send(`https://places.googleapis.com/v1/places:${method}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": fields,
    },
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    body: JSON.stringify({ ...body, languageCode: "zh-TW" }),
  });
  if (!response.ok) throw new Error("Places search failed");
  const { places = [] }: { places?: Place[] } = await response.json();
  return places.slice(0, 5).flatMap((place) => {
    const name = place.displayName?.text?.trim();
    if (!name || !place.id) return [];
    const map = new URL("https://www.google.com/maps/search/");
    map.search = new URLSearchParams({ api: "1", query: name, query_place_id: place.id }).toString();
    const open = place.currentOpeningHours?.openNow;
    return [{
      name: name.slice(0, 120),
      address: place.formattedAddress?.slice(0, 180),
      rating: place.rating,
      hours: open === undefined ? "營業狀態未確認" : open ? "目前營業" : "目前未營業",
      mapUrl: map.href,
    }];
  });
}
