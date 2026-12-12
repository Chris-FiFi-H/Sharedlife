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
