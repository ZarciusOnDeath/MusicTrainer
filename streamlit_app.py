"""Streamlit wrapper for VoiceCoach.

VoiceCoach is a static HTML/JS app (all audio processing runs in the browser).
This script inlines index.html + its CSS/JS into one document and renders it in a
Streamlit component frame, which allows microphone access.

Run locally:   streamlit run streamlit_app.py
Deploy:        push to GitHub and create an app on https://share.streamlit.io
               with main file `streamlit_app.py`.
"""
import re
from pathlib import Path

import streamlit as st
import streamlit.components.v1 as components

ROOT = Path(__file__).parent

st.set_page_config(page_title="VoiceCoach", page_icon="🎤", layout="wide", initial_sidebar_state="collapsed")

# Strip Streamlit's page padding so the app fills the window.
st.markdown(
    """
    <style>
      .block-container { padding: 0 !important; max-width: 100% !important; }
      header[data-testid="stHeader"] { display: none; }
      #MainMenu, footer { visibility: hidden; }
      iframe { display: block; }
    </style>
    """,
    unsafe_allow_html=True,
)


@st.cache_data
def build_page() -> str:
    html = (ROOT / "index.html").read_text(encoding="utf-8")

    def inline_css(m: re.Match) -> str:
        return "<style>\n" + (ROOT / m.group(1)).read_text(encoding="utf-8") + "\n</style>"

    def inline_js(m: re.Match) -> str:
        code = (ROOT / m.group(1)).read_text(encoding="utf-8")
        return "<script>\n" + code.replace("</script", "<\\/script") + "\n</script>"

    html = re.sub(r'<link rel="stylesheet" href="([^"]+)">', inline_css, html)
    html = re.sub(r'<script src="([^"]+)"></script>', inline_js, html)
    return html


height = st.query_params.get("height", "1000")
components.html(build_page(), height=int(height) if str(height).isdigit() else 1000, scrolling=True)
