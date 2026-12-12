"""Pure calculations for recurring flows and asset comparisons."""


def to_twd(amount, currency, rate):
    if amount is None:
        return 0.0
    if currency == "USD":
        return float(amount) * float(rate or 0)
    return float(amount)


def ym_int(y, m):
    """把年月轉成可排序整數 YYYYMM。"""
    return int(y) * 100 + int(m)


def flow_active_in(flow, y, m):
    """檢查某 flow 在指定年月是否仍生效。"""
    start = ym_int(flow["start_year"], flow["start_month"])
    target = ym_int(y, m)
    if target < start:
        return False
    if flow.get("end_year") and flow.get("end_month"):
        end = ym_int(flow["end_year"], flow["end_month"])
        if target > end:
            return False
    return flow.get("is_active", True)


def flow_twd_amount(flow):
    """把 flow 月額換成台幣。"""
    return to_twd(flow["amount"], flow.get("currency") or "TWD", flow.get("exchange_rate") or 1)


def calc_expected_monthly_saving(flows, y=None, m=None):
    """
    計算預期月儲蓄(台幣)。
    = sum(income 月額) - sum(expense 月額)
    investment 流入算是「轉成資產」,不會增減儲蓄
    """
    if y is not None and m is not None:
        active = [f for f in flows if flow_active_in(f, y, m)]
    else:
        active = [f for f in flows if f.get("is_active", True)]

    income = sum(flow_twd_amount(f) for f in active if f["flow_type"] == "income")
    expense = sum(flow_twd_amount(f) for f in active if f["flow_type"] == "expense")
    investment = sum(flow_twd_amount(f) for f in active if f["flow_type"] == "investment")
    return {
        "income": income,
        "expense": expense,
        "investment": investment,
        "saving": income - expense,  # 月儲蓄(含投資成本)
    }


def compare_asset_snapshots(flows, previous, current):
    """Compare snapshots and sum scheduled flows after the first snapshot."""
    start = int(previous["year"]) * 12 + int(previous["month"]) - 1
    end = int(current["year"]) * 12 + int(current["month"]) - 1
    if end <= start:
        raise ValueError("Snapshots must be in chronological order")

    totals = dict.fromkeys(("income", "expense", "investment", "saving"), 0)
    for month_index in range(start + 1, end + 1):
        year, month_offset = divmod(month_index, 12)
        monthly = calc_expected_monthly_saving(flows, year, month_offset + 1)
        for key in totals:
            totals[key] += monthly[key]

    actual = current["TWD"] - previous["TWD"]
    return {
        **totals,
        "months": end - start,
        "actual": actual,
        "difference": actual - totals["saving"],
    }
