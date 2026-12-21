"""
首頁:登入 / 註冊
登入後會在 session_state 存使用者資訊,然後可以從左側選單進入其他頁面。
有 cookie 持續登入機制,30 天內免再次輸入密碼。
"""
import streamlit as st
from web_layout import navigation_card, page_header
from utils import (
    get_supabase,
    inject_metric_card_css,
    get_current_user,
    logout,
    render_sidebar,
    try_auto_login,
    save_session_cookie,
    get_cookie_manager,
)


st.set_page_config(
    page_title="Sharedlife",
    page_icon="💰",
    layout="centered",
    initial_sidebar_state="auto",
)

if st.query_params.get("view") in ("tg", "charts"):
    from pathlib import Path
    import re
    endpoint = st.secrets["SUPABASE_URL"].rstrip("/")
    if re.fullmatch(r"https://[a-z0-9]+[.]supabase[.]co", endpoint):
        filename = "charts.html" if st.query_params.get("view") == "charts" else "assets.html"
        template = Path(__file__).with_name("telegram").joinpath(filename).read_text(encoding="utf-8")
        st.html(template.replace("__FUNCTION_URL__", endpoint + "/functions/v1/telegram-ledger"),
                unsafe_allow_javascript=True)
    st.link_button("使用 Sharedlife 網站登入", "https://sharedlife-fifi.streamlit.app/?view=monthly")
    st.stop()

inject_metric_card_css()

# Cookie manager 必須在這裡初始化(讓 component 開始載入)
get_cookie_manager()

# 嘗試從 cookie 自動登入並移除舊連結的登入憑證
auth_result = try_auto_login()
if auth_result == "success":
    st.rerun()
elif auth_result == "waiting":
    st.info("⏳ 載入中...")
    import time
    time.sleep(0.3)
    st.rerun()

# ---------- 已登入狀態 ----------
if get_current_user():
    user = get_current_user()
    if st.query_params.get("view") == "monthly":
        from monthly_form import render
        page_header("本月資產")
        st.caption(f"目前帳號 · {user.get('email', '')}")
        try:
            render(get_supabase(), user["id"])
        except Exception:
            st.error("資產連線失敗，請重新整理並核對資料。")
        if st.button("返回首頁"):
            del st.query_params["view"]
            st.rerun()
        st.stop()
    name = user.get("display_name") or user.get("email", "")
    page_header("Sharedlife", f"歡迎回來，{name}")
    st.subheader("快速操作")
    if st.button("更新本月資產", type="primary", use_container_width=True):
        st.query_params["view"] = "monthly"
        st.rerun()

    with st.container(key="home_navigation"):
        cards = [
            ("pages/1_💰_我的記帳.py", "我的記帳", "💰", "新增收支、查歷史紀錄"),
            ("pages/5_📋_資產模板.py", "資產走勢與明細", "📋", "比較月份、查看帳戶變動"),
            ("pages/4_📊_圖表分析.py", "收支圖表", "📊", "查看趨勢與支出分類"),
            ("pages/6_💼_收支與預測.py", "收支與預測", "💼", "管理固定收支、試算未來資產"),
            ("pages/2_📔_我的日誌.py", "我的日誌", "📔", "新增與編輯日誌"),
            ("pages/3_🌐_公開總覽.py", "公開總覽", "🌐", "查看成員分享的記帳與日誌"),
        ]
        for index in range(0, len(cards), 2):
            left, right = st.columns(2)
            with left:
                navigation_card(*cards[index])
            with right:
                navigation_card(*cards[index + 1])

    render_sidebar()

# ---------- 未登入狀態:登入 / 註冊 ----------
else:
    page_header("Sharedlife", "記帳、追蹤資產、查看財務圖表。")

    tab_login, tab_register = st.tabs(["🔑 登入", "📝 註冊"])

    # ===== 登入 =====
    with tab_login:
        with st.form("login_form"):
            email = st.text_input("Email")
            password = st.text_input("密碼", type="password")
            submit = st.form_submit_button("登入", type="primary", use_container_width=True)

            if submit:
                if not email or not password:
                    st.error("請輸入 email 和密碼")
                else:
                    try:
                        client = get_supabase()
                        response = client.auth.sign_in_with_password(
                            {"email": email, "password": password}
                        )
                        # 取顯示名稱:metadata 裡有就用,否則用 email 前綴
                        display_name = (
                            (response.user.user_metadata or {}).get("display_name")
                            or email.split("@")[0]
                        )
                        st.session_state.user = {
                            "id": response.user.id,
                            "email": response.user.email,
                            "display_name": display_name,
                        }
                        st.session_state.auth_session = {
                            "access_token": response.session.access_token,
                            "refresh_token": response.session.refresh_token,
                        }
                        save_session_cookie(response.session.refresh_token)
                        st.success("登入成功!")
                        st.rerun()
                    except Exception as e:
                        st.error(f"登入失敗:{e}")

    # ===== 註冊 =====
    with tab_register:
        with st.form("register_form"):
            display_name = st.text_input(
                "顯示名稱",
                help="會出現在公開頁面,可以是中文或英文,例如「小明」",
            )
            email = st.text_input("Email", key="reg_email")
            password = st.text_input(
                "密碼(至少 6 個字元)",
                type="password",
                key="reg_pw",
            )
            submit = st.form_submit_button("註冊", type="primary", use_container_width=True)

            if submit:
                if not all([display_name, email, password]):
                    st.error("請填寫所有欄位")
                elif len(password) < 6:
                    st.error("密碼至少要 6 個字元")
                else:
                    try:
                        client = get_supabase()
                        response = client.auth.sign_up(
                            {
                                "email": email,
                                "password": password,
                                "options": {"data": {"display_name": display_name}},
                            }
                        )
                        if response.user:
                            st.success("註冊成功!請切到「登入」分頁登入。")
                            st.info(
                                "如果 Supabase 開啟了 email 確認,"
                                "請先到信箱點確認連結再登入。"
                                "(可以在 Supabase Dashboard → Authentication → Providers → Email 把 Confirm email 關掉,適合小團體使用)"
                            )
                    except Exception as e:
                        st.error(f"註冊失敗:{e}")
