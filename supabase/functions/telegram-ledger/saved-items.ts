type Context = { base: string; key: string; member: string; send: typeof fetch };
type SavedRow = { item_key: string; value: string };
type Result = { text?: string; markup?: object; entry?: string };

export async function savedItemsCommand(
  command: string,
  { base, key, member, send }: Context,
  validEntry: (entry: string) => boolean,
): Promise<Result | undefined> {
  const match = /^(美食收藏|收藏美食|移除美食|常用記帳|設定常用|移除常用|使用常用)(?:\s+([^\r\n]*))?$/.exec(command);
  if (!match) return;
  const [, action, raw = ""] = match;
  const detail = raw.trim();
  const kind = action.includes("美食") ? "food" : "preset";
  const endpoint = new URL(base + "telegram_saved_items");
  endpoint.searchParams.set("owner_id", "eq." + member);
  endpoint.searchParams.set("kind", "eq." + kind);
  const headers = { apikey: key, Authorization: "Bearer " + key };
  const request = (url: URL, init: RequestInit = {}) =>
    send(url, { ...init, headers: { ...headers, ...init.headers }, signal: AbortSignal.timeout(5000) });
  try {
    if (action === "美食收藏" || action === "常用記帳") {
      endpoint.searchParams.set("select", "item_key,value");
      endpoint.searchParams.set("order", "item_key.asc");
      endpoint.searchParams.set("limit", "20");
      const response = await request(endpoint);
      if (!response.ok) throw Error();
      const rows: SavedRow[] = await response.json();
      if (kind === "food") {
        const help = "查附近美食後可複製收藏指令，再貼上送出。移除例：移除美食 node/123";
        return {
          text: ["美食收藏 · 最多顯示 20 筆", ...rows.map((r) => r.value + " · " + r.item_key),
            ...(rows.length ? ["© OpenStreetMap contributors"] : []), help].join("\n"),
          markup: rows.length ? { inline_keyboard: rows.map((r, i) => [{
            text: "查看地圖 " + (i + 1), url: "https://www.openstreetmap.org/" + r.item_key,
          }]) } : undefined,
        };
      }
      return {
        text: ["常用記帳 · 最多顯示 20 筆", ...rows.map((r) => r.item_key + " · " + r.value),
          "設定例：設定常用 通勤 / 捷運30", "移除例：移除常用 通勤", "選取後先核對，確認才入帳。"].join("\n"),
        markup: rows.length ? { keyboard: [...rows.map((r) => ["使用常用 " + r.item_key]), ["功能選單"]], resize_keyboard: true } : undefined,
      };
    }
    const food = /^(node|way|relation)\/[1-9]\d{0,17}/.exec(detail)?.[0];
    const preset = /^([\p{L}\p{N}_-]{1,20})(?:\s*\/\s*(.+))?$/u.exec(detail);
    const itemKey = kind === "food" ? food : preset?.[1];
    const value = kind === "food" ? detail.slice(food?.length ?? 0).trim() : preset?.[2]?.trim();
    const saving = action === "收藏美食" || action === "設定常用";
    const validFood = !food || (saving ? detail.startsWith(food + " ") : detail === food);
    if (!itemKey || !validFood || (saving && (!value || value.length > 100 || (kind === "preset" && !validEntry(value)))) ||
      (!saving && kind === "preset" && !!value)) {
      return { text: kind === "food" ? "請使用店家結果裡的收藏指令。移除格式：移除美食 node/123" :
        "設定格式：設定常用 通勤 / 捷運30。使用格式：使用常用 通勤。" };
    }
    if (saving) {
      const response = await request(new URL(base + "telegram_saved_items"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ owner_id: member, kind, item_key: itemKey, value }),
      });
      if (!response.ok) throw Error();
      return { text: kind === "food" ? "已收藏 " + value : "已設定常用記帳 " + itemKey };
    }
    endpoint.searchParams.set("item_key", "eq." + itemKey);
    if (action === "使用常用") {
      endpoint.searchParams.set("select", "value");
      const response = await request(endpoint);
      if (!response.ok) throw Error();
      const rows: SavedRow[] = await response.json();
      return rows[0] ? { entry: rows[0].value } : { text: "找不到這筆常用記帳。" };
    }
    const response = await request(endpoint, { method: "DELETE" });
    if (!response.ok) throw Error();
    return { text: "已從清單移除 " + itemKey };
  } catch {
    return { text: "目前無法讀寫清單，請稍後再試。" };
  }
}
