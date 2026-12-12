"""Persistence for whole-month asset replacements."""


def replace_monthly_assets(client, rows):
    """Replace all months in the batch with one Supabase RPC call."""
    if not rows:
        raise ValueError("至少需要一筆資產資料")
    payload = [
        {key: value for key, value in row.items() if key != "user_id"}
        for row in rows
    ]
    return client.rpc("replace_monthly_assets", {"p_rows": payload}).execute().data


def replacement_preview(client, owner, rows, skipped):
    if skipped or not rows:
        raise ValueError("整月覆蓋不能略過資料，請修正 CSV 後再試。")
    keys = {(r["year"], r["month"], r["category_id"]) for r in rows}
    if len(keys) != len(rows):
        raise ValueError("同月同類別有重複資料，請先合併。")
    counts = {}
    for year, month in sorted({(y, m) for y, m, _ in keys}):
        result = (client.table("monthly_assets").select("id", count="exact")
                  .eq("user_id", owner).eq("year", year).eq("month", month)
                  .limit(1).execute())
        if result.count is None:
            raise ValueError("無法確認原有筆數。")
        counts[f"{year}-{month:02d}"] = result.count
    return counts
