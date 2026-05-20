"""
週期性收支 + 試算 + 預測:
- 管理月薪 / 定期定額投資 / 固定支出
- 對比實際資產增長 vs 預期(從週期性收支算)
- 10 年資產預測試算機(調整年化報酬率、月儲蓄)
"""
import streamlit as st
import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
from datetime import date
from utils import (
    get_supabase,
    get_current_user,
    require_login,
    render_sidebar,
    metric_card,
    inject_metric_card_css,
)


st.set_page_config(page_title="收支與預測", page_icon="💼", layout="wide")

require_login()
inject_metric_card_css()
render_sidebar()
me = get_current_user()

st.title("💼 收支與預測")
st.caption("管理每月固定收支、對比實際與預期變化、試算未來資產")


FLOW_TYPE_OPTIONS = [
    ("income", "💰 收入"),
    ("investment", "📈 定期投資"),
    ("expense", "💸 支出"),
]
FLOW_TYPE_LABELS = dict(FLOW_TYPE_OPTIONS)
FLOW_TYPE_VALUES = [v[0] for v in FLOW_TYPE_OPTIONS]


# ====== 共用工具 ======

def get_my_flows():
    try:
        result = (
            get_supabase()
            .table("recurring_flows")
            .select("*")
            .eq("user_id", me["id"])
            .order("flow_type")
            .order("name")
            .execute()
        )
        return result.data or []
    except Exception as e:
        st.error(f"讀取週期性收支失敗:{e}")
        return []


def get_my_monthly_assets():
    try:
        result = (
            get_supabase()
            .table("monthly_assets")
            .select("year, month, currency, exchange_rate, current_value, cost, asset_categories(has_cost_value)")
            .eq("user_id", me["id"])
            .order("year")
            .order("month")
            .execute()
        )
        return result.data or []
    except Exception as e:
        st.error(f"讀取月度資產失敗:{e}")
        return []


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


# ====== 三個 Tab ======
tab_flows, tab_compare, tab_forecast = st.tabs(
    ["📋 收支設定", "⚖️ 實際 vs 預期", "🔮 十年預測"]
)


# =====================================================================
#  Tab 1:收支設定
# =====================================================================
with tab_flows:
    st.caption(
        "在這裡登記每月固定的收入(月薪)、定期投資(0050 月扣)、固定支出(房租水電)。"
        "這些資料只有你自己看得到,會用在『實際 vs 預期』比對與『十年預測』。"
    )

    flows = get_my_flows()

    # ----- 新增 -----
    with st.expander("➕ 新增一筆", expanded=not flows):
        with st.form("add_flow", clear_on_submit=True):
            c1, c2, c3 = st.columns([2, 2, 1])
            new_name = c1.text_input("名稱", placeholder="例如:月薪、0050 定扣、房租")
            new_type = c2.selectbox(
                "類型",
                FLOW_TYPE_VALUES,
                format_func=lambda v: FLOW_TYPE_LABELS[v],
            )
            new_currency = c3.selectbox("幣別", ["TWD", "USD"])

            c4, c5, c6 = st.columns(3)
            new_amount = c4.number_input(
                "月額", min_value=0, step=100, value=0, format="%d",
                help="固定每月金額(原幣)。系統會自動處理收入加 / 支出減。",
            )
            if new_currency == "USD":
                new_rate = c5.number_input(
                    "匯率", min_value=0.0, step=0.1, value=31.5,
                    help="USD → TWD",
                )
            else:
                c5.markdown("&nbsp;<br>&nbsp;", unsafe_allow_html=True)
                new_rate = 1.0
            new_notes = c6.text_input("備註(可選)")

            c7, c8 = st.columns(2)
            today = date.today()
            with c7:
                st.markdown("**開始月份**")
                cc1, cc2 = st.columns(2)
                new_sy = cc1.number_input(
                    "年", min_value=2000, max_value=2100,
                    value=today.year, step=1, key="new_sy",
                )
                new_sm = cc2.selectbox(
                    "月",
                    list(range(1, 13)),
                    index=today.month - 1,
                    format_func=lambda x: f"{x:02d}",
                    key="new_sm",
                )
            with c8:
                has_end = st.checkbox("有結束月份(否則持續進行中)")
                if has_end:
                    cc3, cc4 = st.columns(2)
                    new_ey = cc3.number_input(
                        "年", min_value=2000, max_value=2100,
                        value=today.year, step=1, key="new_ey",
                    )
                    new_em = cc4.selectbox(
                        "月",
                        list(range(1, 13)),
                        index=today.month - 1,
                        format_func=lambda x: f"{x:02d}",
                        key="new_em",
                    )
                else:
                    new_ey = None
                    new_em = None

            if st.form_submit_button("新增", type="primary", use_container_width=True):
                if not new_name.strip():
                    st.error("請填名稱")
                elif new_amount <= 0:
                    st.error("月額要 > 0(收入/投資/支出都填正數,系統自動處理符號)")
                else:
                    try:
                        get_supabase().table("recurring_flows").insert({
                            "user_id": me["id"],
                            "name": new_name.strip(),
                            "flow_type": new_type,
                            "amount": new_amount,
                            "currency": new_currency,
                            "exchange_rate": float(new_rate),
                            "start_year": int(new_sy),
                            "start_month": int(new_sm),
                            "end_year": int(new_ey) if new_ey else None,
                            "end_month": int(new_em) if new_em else None,
                            "is_active": True,
                            "notes": new_notes.strip() or None,
                        }).execute()
                        st.success("已新增 ✅")
                        st.rerun()
                    except Exception as e:
                        st.error(f"新增失敗:{e}")

    # ----- 現有清單 -----
    if not flows:
        st.info("👋 還沒有任何收支設定,先用上方表單新增一筆吧!"
                "\n\n常見範例:\n"
                "- 💰 月薪 / 兼職收入\n"
                "- 📈 0050 定扣、VOO 定扣\n"
                "- 💸 房租、保費、貸款月付\n")
    else:
        st.markdown(f"### 目前有 **{len(flows)}** 筆設定")

        # 摘要
        summary = calc_expected_monthly_saving(flows)
        s1, s2, s3, s4 = st.columns(4)
        metric_card(s1, "💰 月收入", f"NT$ {summary['income']:,.0f}")
        metric_card(s2, "💸 月支出", f"NT$ {summary['expense']:,.0f}")
        metric_card(s3, "📈 月投資", f"NT$ {summary['investment']:,.0f}")
        save_color = (
            "(健康)" if summary["saving"] > 0
            else "(警告)" if summary["saving"] == 0
            else "(透支)"
        )
        metric_card(
            s4, "💎 預期月儲蓄",
            f"NT$ {summary['saving']:,.0f}",
            delta=save_color,
            delta_color="off",
        )

        st.divider()

        # 清單
        for ftype, ftype_label in FLOW_TYPE_OPTIONS:
            ftype_flows = [f for f in flows if f["flow_type"] == ftype]
            if not ftype_flows:
                continue
            st.markdown(f"#### {ftype_label}")
            for f in ftype_flows:
                with st.container():
                    cols = st.columns([2, 1.5, 1.5, 1.5, 1, 0.6])
                    cols[0].markdown(f"**{f['name']}**")

                    amt_str = f"{f['currency']} {f['amount']:,.0f}"
                    if f["currency"] == "USD":
                        amt_str += f" (NT$ {flow_twd_amount(f):,.0f})"
                    cols[1].markdown(amt_str)

                    period = f"{f['start_year']}/{f['start_month']:02d} ~ "
                    period += (
                        f"{f['end_year']}/{f['end_month']:02d}"
                        if f.get("end_year") else "進行中"
                    )
                    cols[2].markdown(f"<small>{period}</small>", unsafe_allow_html=True)

                    cols[3].markdown(
                        f"<small>{f.get('notes') or ''}</small>",
                        unsafe_allow_html=True,
                    )

                    # active toggle
                    active_key = f"active_{f['id']}"
                    def _toggle_active(fid=f["id"], key=active_key):
                        new_val = st.session_state[key]
                        try:
                            get_supabase().table("recurring_flows").update(
                                {"is_active": new_val}
                            ).eq("id", fid).execute()
                            st.toast(f"已{'啟用' if new_val else '停用'}", icon="✅")
                        except Exception as e:
                            st.error(f"更新失敗:{e}")

                    cols[4].toggle(
                        "啟用",
                        value=f.get("is_active", True),
                        key=active_key,
                        on_change=_toggle_active,
                        label_visibility="collapsed",
                    )

                    # 刪除(二次確認)
                    confirm_key = f"confirm_del_flow_{f['id']}"
                    if st.session_state.get(confirm_key):
                        if cols[5].button("✓", key=f"yes_{f['id']}", type="primary"):
                            try:
                                get_supabase().table("recurring_flows").delete().eq(
                                    "id", f["id"]
                                ).execute()
                                st.session_state.pop(confirm_key, None)
                                st.toast("已刪除", icon="✅")
                                st.rerun()
                            except Exception as e:
                                st.error(f"刪除失敗:{e}")
                    else:
                        if cols[5].button("🗑️", key=f"del_{f['id']}"):
                            st.session_state[confirm_key] = True
                            st.rerun()


# =====================================================================
#  Tab 2:實際 vs 預期(每月)
# =====================================================================
with tab_compare:
    st.caption(
        "把『實際的資產月變化』跟『按你登記的收支推算的預期變化』放在一起,"
        "差額代表額外的事件:投資未實現損益、額外收入、計劃外開支。"
    )

    flows = get_my_flows()
    assets = get_my_monthly_assets()

    if not flows:
        st.info("👈 請先到「📋 收支設定」分頁登記至少一筆月薪 / 投資 / 支出")
    elif not assets:
        st.info("👈 請先到「📋 資產模板 → 本月資產」儲存幾個月的資料")
    else:
        # ---- 整理 月→總TWD ----
        df = pd.DataFrame(assets)
        df["TWD"] = df.apply(
            lambda r: to_twd(r["current_value"], r["currency"], r["exchange_rate"]),
            axis=1,
        )
        df["年月"] = df.apply(lambda r: f"{r['year']:04d}-{r['month']:02d}", axis=1)
        monthly_total = df.groupby(["年月", "year", "month"])["TWD"].sum().reset_index()
        monthly_total = monthly_total.sort_values("年月").reset_index(drop=True)

        if len(monthly_total) < 2:
            st.warning("至少需要 2 個月的資產資料才能比對(目前只有 1 個月)")
        else:
            # 計算每月「實際變化」「預期變化(按當月生效的 flow)」
            rows = []
            for i in range(1, len(monthly_total)):
                cur = monthly_total.iloc[i]
                prev = monthly_total.iloc[i - 1]
                actual = cur["TWD"] - prev["TWD"]
                # 預期 = 當月的預期儲蓄(income - expense)
                # 投資定額已經透過資產欄位反映,所以不重複計算
                expected_summary = calc_expected_monthly_saving(
                    flows, y=int(cur["year"]), m=int(cur["month"])
                )
                expected = expected_summary["saving"]
                diff = actual - expected
                rows.append({
                    "年月": cur["年月"],
                    "資產總額": cur["TWD"],
                    "實際變化": actual,
                    "預期儲蓄": expected,
                    "差額": diff,
                    "月收入": expected_summary["income"],
                    "月支出": expected_summary["expense"],
                    "月投資": expected_summary["investment"],
                })
            cmp_df = pd.DataFrame(rows)

            # KPI:近 6 個月平均
            recent = cmp_df.tail(6)
            avg_actual = recent["實際變化"].mean()
            avg_expected = recent["預期儲蓄"].mean()
            avg_diff = recent["差額"].mean()

            st.markdown("### 📊 近 6 個月平均")
            k1, k2, k3, k4 = st.columns(4)
            metric_card(k1, "實際變化", f"NT$ {avg_actual:+,.0f}/月")
            metric_card(k2, "預期儲蓄", f"NT$ {avg_expected:+,.0f}/月")
            growth_status = "🟢 正成長" if avg_actual > 0 else "🔴 負成長"
            metric_card(k3, "狀態", growth_status)
            metric_card(
                k4, "額外因素",
                f"NT$ {avg_diff:+,.0f}/月",
                delta="(投資損益、計劃外收支)" if avg_diff != 0 else None,
                delta_color="off",
            )

            st.divider()

            # 圖表:實際 vs 預期 雙線
            st.markdown("### 📈 實際 vs 預期(每月變化)")
            fig = go.Figure()
            fig.add_trace(go.Bar(
                x=cmp_df["年月"], y=cmp_df["實際變化"],
                name="實際變化",
                marker_color=[
                    "#10b981" if v >= 0 else "#ef4444"
                    for v in cmp_df["實際變化"]
                ],
                opacity=0.85,
                text=cmp_df["實際變化"].apply(lambda v: f"{v:+,.0f}"),
                textposition="outside",
            ))
            fig.add_trace(go.Scatter(
                x=cmp_df["年月"], y=cmp_df["預期儲蓄"],
                name="預期儲蓄",
                mode="lines+markers",
                line=dict(color="#3b82f6", width=3, dash="dash"),
            ))
            fig.add_hline(y=0, line_color="gray", line_dash="dot", opacity=0.4)
            fig.update_layout(height=400, hovermode="x unified",
                              yaxis_title="台幣變化")
            st.plotly_chart(fig, use_container_width=True, key="cmp_actual_expected")

            # 圖表:差額(額外因素)
            st.markdown("### 🔍 差額(額外因素)")
            st.caption(
                "正數 = 比預期賺更多(投資增值、額外收入)/ 負數 = 比預期少(損失、超支)"
            )
            fig2 = go.Figure()
            fig2.add_trace(go.Bar(
                x=cmp_df["年月"], y=cmp_df["差額"],
                marker_color=[
                    "#10b981" if v >= 0 else "#ef4444"
                    for v in cmp_df["差額"]
                ],
                text=cmp_df["差額"].apply(lambda v: f"{v:+,.0f}"),
                textposition="outside",
            ))
            fig2.update_layout(height=320, hovermode="x unified",
                               yaxis_title="台幣", showlegend=False)
            st.plotly_chart(fig2, use_container_width=True, key="cmp_diff")

            # 細表
            with st.expander("📋 每月明細"):
                show = cmp_df.copy()
                for col in ["資產總額", "實際變化", "預期儲蓄", "差額",
                            "月收入", "月支出", "月投資"]:
                    show[col] = show[col].apply(lambda v: f"{v:,.0f}")
                st.dataframe(show, use_container_width=True, hide_index=True)


# =====================================================================
#  Tab 3:十年預測
# =====================================================================
with tab_forecast:
    st.caption(
        "假設你接下來幾年都維持目前的收支水準,搭配特定年化報酬率,"
        "資產會長到多少?可以調整參數試算不同情境。"
    )

    flows = get_my_flows()
    assets = get_my_monthly_assets()

    # ---- 取目前資產 + 預設月儲蓄 ----
    if assets:
        df_a = pd.DataFrame(assets)
        df_a["TWD"] = df_a.apply(
            lambda r: to_twd(r["current_value"], r["currency"], r["exchange_rate"]),
            axis=1,
        )
        df_a["年月"] = df_a.apply(lambda r: f"{r['year']:04d}-{r['month']:02d}", axis=1)
        latest_ym = df_a["年月"].max()
        starting_assets = df_a[df_a["年月"] == latest_ym]["TWD"].sum()
    else:
        latest_ym = None
        starting_assets = 0

    expected_monthly_saving = (
        calc_expected_monthly_saving(flows)["saving"] if flows else 0
    )

    # ---- 試算機參數 ----
    st.markdown("### ⚙️ 試算參數")

    c1, c2 = st.columns(2)
    with c1:
        start_total = st.number_input(
            "起始資產(台幣)",
            value=int(starting_assets),
            step=10000,
            format="%d",
            help=f"預設為你最新一筆資產總額(目前 {latest_ym or '無資料'})",
        )
    with c2:
        monthly_save = st.number_input(
            "每月新增儲蓄(台幣)",
            value=int(expected_monthly_saving),
            step=1000,
            format="%d",
            help="預設為你登記的收支推算月儲蓄。可調整試算其他情境。",
        )

    c3, c4, c5 = st.columns(3)
    with c3:
        annual_return = st.slider(
            "年化報酬率(%)",
            min_value=-5.0,
            max_value=15.0,
            value=5.0,
            step=0.5,
            help="股票市場長期約 6-8%,定存約 1-2%。可拉桿看不同情境。",
        )
    with c4:
        years = st.slider("預測幾年", min_value=1, max_value=30, value=10)
    with c5:
        inflation = st.slider(
            "通膨率(%)",
            min_value=0.0,
            max_value=5.0,
            value=2.0,
            step=0.5,
            help="會顯示『今日購買力』的折算值(虛線)",
        )

    # ---- 試算邏輯 ----
    months = years * 12
    monthly_rate = (1 + annual_return / 100) ** (1 / 12) - 1
    monthly_infl = (1 + inflation / 100) ** (1 / 12) - 1

    today = pd.Timestamp.today().to_period("M").to_timestamp()
    timeline = []
    asset_no_invest = []  # 不投資只存
    asset_with_invest = []  # 有投資
    asset_real = []  # 折算今日購買力
    cumulative_contrib = []  # 累積投入

    current_with = float(start_total)
    current_without = float(start_total)
    total_contrib = float(start_total)

    for i in range(months + 1):
        ts = today + pd.DateOffset(months=i)
        timeline.append(ts)

        if i > 0:
            # 先加上月儲蓄,再算成長
            current_with = current_with * (1 + monthly_rate) + monthly_save
            current_without = current_without + monthly_save
            total_contrib += monthly_save

        # 折算回今日購買力
        real_with = current_with / ((1 + monthly_infl) ** i)

        asset_with_invest.append(current_with)
        asset_no_invest.append(current_without)
        asset_real.append(real_with)
        cumulative_contrib.append(total_contrib)

    # ---- KPI ----
    final_with = asset_with_invest[-1]
    final_without = asset_no_invest[-1]
    final_real = asset_real[-1]
    total_invested = cumulative_contrib[-1]
    investment_gain = final_with - total_invested

    st.markdown(f"### 💎 {years} 年後預測")
    k1, k2, k3, k4 = st.columns(4)
    metric_card(
        k1, f"資產(含投資 {annual_return}%)",
        f"NT$ {final_with:,.0f}",
        delta=f"+{(final_with / start_total - 1) * 100:.0f}%" if start_total > 0 else None,
    )
    metric_card(k2, "資產(只存不投資)", f"NT$ {final_without:,.0f}")
    metric_card(
        k3, "投資累積收益",
        f"NT$ {investment_gain:,.0f}",
        delta=f"{(investment_gain / total_invested * 100):.0f}% 報酬率"
        if total_invested > 0 else None,
    )
    metric_card(
        k4, f"今日購買力(扣 {inflation}% 通膨)",
        f"NT$ {final_real:,.0f}",
        delta="實質購買力",
        delta_color="off",
    )

    # ---- 圖表 ----
    st.markdown("### 📈 資產成長預測")
    fig = go.Figure()

    fig.add_trace(go.Scatter(
        x=timeline, y=asset_with_invest,
        name=f"含投資 {annual_return}%",
        mode="lines",
        line=dict(color="#10b981", width=4),
        fill="tonexty",
        fillcolor="rgba(16,185,129,0.1)",
    ))
    fig.add_trace(go.Scatter(
        x=timeline, y=asset_no_invest,
        name="只存不投資",
        mode="lines",
        line=dict(color="#94a3b8", width=2, dash="dash"),
    ))
    fig.add_trace(go.Scatter(
        x=timeline, y=cumulative_contrib,
        name="累積投入(本金)",
        mode="lines",
        line=dict(color="#3b82f6", width=2, dash="dot"),
    ))
    fig.add_trace(go.Scatter(
        x=timeline, y=asset_real,
        name=f"折算今日購買力",
        mode="lines",
        line=dict(color="#f59e0b", width=2, dash="dashdot"),
        opacity=0.7,
    ))
    fig.update_layout(
        height=450,
        hovermode="x unified",
        xaxis_title="年月",
        yaxis_title="台幣",
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1),
    )
    st.plotly_chart(fig, use_container_width=True, key="forecast_main")

    # ---- 多情境比較 ----
    st.markdown("### 🎲 多情境年化報酬率比較")
    st.caption(f"假設每月固定存 NT$ {monthly_save:,},維持 {years} 年")

    scenarios = [
        ("悲觀(2%)", 2.0, "#94a3b8"),
        ("保守(5%)", 5.0, "#3b82f6"),
        ("中等(7%)", 7.0, "#10b981"),
        ("樂觀(10%)", 10.0, "#f59e0b"),
    ]

    fig2 = go.Figure()
    scenario_finals = []
    for label, rate, color in scenarios:
        m_rate = (1 + rate / 100) ** (1 / 12) - 1
        cur = float(start_total)
        ys = []
        for i in range(months + 1):
            if i > 0:
                cur = cur * (1 + m_rate) + monthly_save
            ys.append(cur)
        fig2.add_trace(go.Scatter(
            x=timeline, y=ys,
            name=label,
            mode="lines",
            line=dict(color=color, width=2.5),
        ))
        scenario_finals.append((label, ys[-1]))

    fig2.update_layout(
        height=380,
        hovermode="x unified",
        xaxis_title="年月",
        yaxis_title="台幣",
    )
    st.plotly_chart(fig2, use_container_width=True, key="forecast_scenarios")

    # 各情境終值表
    st.markdown(f"### 📋 {years} 年後終值對比")
    s_cols = st.columns(len(scenarios))
    for (label, final), col in zip(scenario_finals, s_cols):
        metric_card(col, label, f"NT$ {final:,.0f}")

    # 提醒
    st.divider()
    st.info(
        "💡 **怎麼解讀**\n\n"
        "- 綠色實線(含投資)= 把每月儲蓄全部投入年化 X% 的資產\n"
        "- 灰色虛線(只存不投資)= 同樣月儲蓄但只放定存,看複利的威力差距\n"
        "- 藍色點線(累積投入)= 你總共投了多少本金,綠線跟它的差距 = 投資收益\n"
        "- 橘色虛點線(實質購買力)= 扣掉通膨後相當於今天值多少\n\n"
        "💡 **使用建議**\n\n"
        "- 把「年化報酬率」調到 0% 看「光靠存錢能存多少」\n"
        "- 把「每月儲蓄」改大或改小,看儲蓄率對終值的影響\n"
        "- 通膨率調 0% 跟 3% 看實質購買力差多少\n\n"
        "⚠️ 試算不等於保證。投資有風險,過去報酬不代表未來。"
    )
