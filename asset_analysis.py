"""Monthly asset analysis independent of Streamlit and Supabase."""

import pandas as pd


def asset_month_quality(records, active_ids):
    groups = {month: group for month, group in records.groupby("年月")}
    if not groups:
        return {}, {}
    coverage = {}
    required = set(active_ids)
    for period in pd.period_range(min(groups), max(groups), freq="M"):
        month = str(period)
        rows = groups.get(month)
        if rows is None:
            coverage[month] = ("無月度紀錄", set())
            continue
        ids = set(rows["category_id"])
        numeric = pd.to_numeric(rows["current_value"], errors="coerce")
        fx = pd.to_numeric(rows["exchange_rate"], errors="coerce")
        valid = numeric.notna() & ~numeric.isin([float("inf"), float("-inf")]) & (
            rows["currency"].eq("TWD") | (rows["currency"].eq("USD") & fx.gt(0) & fx.lt(float("inf")))
        )
        reason = ""
        if not valid.all():
            reason = "金額或匯率不完整"
        elif len(ids) != len(rows):
            reason = "同一帳戶有重複紀錄"
        elif not required.issubset(ids):
            reason = f"缺少 {len(required - ids)} 個啟用帳戶"
        coverage[month] = (reason, ids)
    return groups, coverage


def monthly_asset_changes(groups, coverage):
    changes = []
    details = {}
    skipped = []
    for month, (reason, ids) in coverage.items():
        prior = str(pd.Period(month, freq="M") - 1)
        if prior not in coverage:
            continue
        prior_reason, prior_ids = coverage[prior]
        why = reason or (f"上月{prior_reason}" if prior_reason else "")
        if why or ids != prior_ids:
            skipped.append({"月份": month, "不可比較原因": why or "兩月帳戶不同"})
            continue
        current, previous = groups[month], groups[prior]
        pair = pd.concat([current.assign(direction=1), previous.assign(direction=-1)])
        delta = (pair["TWD"] * pair["direction"]).groupby(pair["section_name"].fillna("其他項目")).sum()
        changes.extend({"月份": str(month), "分類": name, "變動 (NT$)": amount} for name, amount in delta.items())
        comparison = current.merge(previous[["category_id", "TWD"]], on="category_id", suffixes=("", "_previous"))
        comparison["變動 (NT$)"] = comparison["TWD"] - comparison["TWD_previous"]
        details[str(month)] = comparison
    return changes, details, skipped


def comparable_asset_range(coverage):
    """Require two or more consecutive, complete months with the same accounts."""
    if len(coverage) < 2:
        return False
    first_ids = next(iter(coverage.values()))[1]
    return all(not reason and ids == first_ids for reason, ids in coverage.values())
