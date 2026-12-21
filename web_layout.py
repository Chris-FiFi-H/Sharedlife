"""Reusable Streamlit page templates for Sharedlife."""
from pathlib import Path

import streamlit as st


_STYLE = Path(__file__).with_name("web_layout.css")


def page_header(title, description=""):
    st.html(f"<style>{_STYLE.read_text(encoding='utf-8')}</style>")
    with st.container(key="sl_page_header"):
        st.title(title)
        if description:
            st.caption(description)


def navigation_card(page, title, icon, description):
    with st.container(key=f"sl_nav_{Path(page).name.split('_', 1)[0]}", border=True):
        st.page_link(page, label=title, icon=icon, width="stretch")
        st.caption(description)
