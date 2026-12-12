"""Authenticated, partial monthly updates. No delete or service key."""
from datetime import datetime
from zoneinfo import ZoneInfo
from math import isfinite


def changes(rows, edited, owner, year, month):
    result = []
    for source, edit in zip(rows, edited, strict=True):
        value, cost, rate = (edit[k] for k in ("現值", "成本", "匯率"))
        before = source["before"]
        if (value, cost, rate) == before:
            continue
        if value is None:
            raise ValueError("請填現值。若餘額為零，請輸入 0。")
        if source["幣別"] == "TWD":
            if rate != 1:
                raise ValueError("台幣匯率請維持 1。")
        if not rate or rate <= 0 or not all(isfinite(x) for x in (value, rate)):
            raise ValueError("請填有效的現值與正數匯率。")
        if cost is not None and (not isfinite(cost) or cost < 0):
            raise ValueError("成本須為非負數。")
        if before[1] is not None and cost is None:
            raise ValueError("請保留原有成本，或改填 0。")
        result.append(dict(user_id=owner, category_id=source["category_id"], year=year,
                           month=month, currency=source["幣別"], current_value=value,
                           cost=cost, exchange_rate=rate))
    return result


def read_rows(db, owner, year, month):
    cats = db.table("asset_categories").select("id,name,default_currency,display_order").eq(
        "user_id", owner).eq("is_active", True).order("display_order").order("id").execute().data
    def snapshot(y, m):
        data = db.table("monthly_assets").select("category_id,current_value,cost,currency,exchange_rate").eq(
            "user_id", owner).eq("year", y).eq("month", m).execute().data
        return {r["category_id"]: r for r in data}
    current = snapshot(year, month)
    last = snapshot(year if month > 1 else year-1, month-1 or 12)
    rows = []
    for c in cats:
        key = c["id"]
        now, old = current.get(key, {}), last.get(key, {})
        currency = now.get("currency") or c["default_currency"] or "TWD"
        rate = 1 if currency == "TWD" else now.get("exchange_rate")
        prev = old.get("current_value") if old.get("currency") == currency else None
        rows.append({"category_id": key, "項目": c["name"], "幣別": currency,
                     "上月": prev, "before": (now.get("current_value"), now.get("cost"), rate)})
    return rows


def render(db, owner):
    import streamlit as st
    import pandas as pd
    from hashlib import sha256
    today = datetime.now(ZoneInfo("Asia/Taipei"))
    period = owner, today.year, today.month
    st.subheader(f"{today:%Y 年 %m 月} · 更新資產")
    st.caption("依原幣填寫，美元請填台幣匯率。上月同幣別金額僅供參考。未填的新項目不儲存。")
    state = st.session_state
    if state.pop("monthly_saved", False):
        st.success("已更新本月資產。")
    if state.get("monthly_period") != period:
        state.monthly_rows = read_rows(db, *period)
        state.monthly_period = period
    rows = state.monthly_rows
    if not rows:
        st.info("請先到「資產模板」新增或啟用資產類別。")
        return
    df = pd.DataFrame([[r["項目"], r["幣別"], r["上月"], *r["before"]] for r in rows],
                      columns=["項目","幣別","上月","現值","成本","匯率"])
    for col in df.columns[2:]:
        df[col] = df[col].astype(float)
    version = sha256(str((period, rows, state.get("monthly_revision", 0))).encode()).hexdigest()
    edited = st.data_editor(df, disabled=["項目","幣別","上月"], hide_index=True,
        column_order=["項目","現值","幣別","上月","成本","匯率"],
        use_container_width=True, key="assets_"+version)
    try:
        batch = changes(rows, edited.astype(object).where(edited.notna(), None).to_dict("records"), *period)
    except ValueError as exc:
        st.warning(str(exc))
        batch = []
    if batch:
        names = {r["category_id"]: r["項目"] for r in rows}
        st.write("將更新 " + "、".join(names[r["category_id"]] for r in batch))
        checked = st.checkbox("已核對金額、幣別與成本", key=sha256(str(batch).encode()).hexdigest())
        if st.button(f"儲存 {len(batch)} 筆", disabled=not checked, type="primary") and checked:
            if read_rows(db, *period) != rows:
                st.warning("資料已變更，請重新載入再填寫。")
            else:
                db.table("monthly_assets").upsert(batch, on_conflict="user_id,category_id,year,month").execute()
                state.monthly_saved = True
                state.pop("monthly_period", None)
                st.rerun()
    if st.button("放棄修改並重新載入"):
        state.pop("monthly_period", None)
        state.monthly_revision = state.get("monthly_revision", 0) + 1
        st.rerun()
