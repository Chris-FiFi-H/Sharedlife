import importlib.util
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch


class SessionState(dict):
    __setattr__ = dict.__setitem__
    __getattr__ = dict.__getitem__


class CookieLoginTests(unittest.TestCase):
    def setUp(self):
        self.streamlit = SimpleNamespace(session_state=SessionState(), query_params={})
        self.cookies = Mock()
        self.cookies.get_all.return_value = {}
        self.auth = Mock()
        self.streamlit.session_state["supabase_client"] = SimpleNamespace(auth=self.auth)
        dependencies = {
            "streamlit": self.streamlit,
            "supabase": SimpleNamespace(create_client=Mock(), Client=object),
            "extra_streamlit_components": SimpleNamespace(
                CookieManager=Mock(return_value=self.cookies)
            ),
        }
        spec = importlib.util.spec_from_file_location(
            "cookie_login_utils", Path(__file__).resolve().parents[1] / "utils.py"
        )
        self.utils = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, dependencies):
            spec.loader.exec_module(self.utils)

    def test_old_link_is_cleaned_without_using_its_token(self):
        self.streamlit.query_params.update(sl="legacy-token", month="12")
        self.assertEqual(self.utils.try_auto_login(), "waiting")
        self.assertEqual(self.utils.try_auto_login(), "no_cookie")
        self.assertEqual(self.streamlit.query_params, {"month": "12"})
        self.auth.refresh_session.assert_not_called()

    def test_cookie_login_rotates_token_without_writing_to_url(self):
        self.streamlit.query_params["sl"] = "legacy-token"
        self.cookies.get_all.return_value = {"sl_refresh": "cookie-token"}
        self.auth.refresh_session.return_value = SimpleNamespace(
            user=SimpleNamespace(id="user-id", email="user@example.com", user_metadata={}),
            session=SimpleNamespace(access_token="access", refresh_token="rotated"),
        )
        self.assertEqual(self.utils.try_auto_login(), "success")
        self.auth.refresh_session.assert_called_once_with("cookie-token")
        self.assertEqual(self.cookies.set.call_args.args, ("sl_refresh", "rotated"))
        self.assertEqual(self.streamlit.session_state["user"]["id"], "user-id")
        self.assertEqual(self.streamlit.query_params, {})

    def test_protected_page_cleans_old_url_for_signed_in_user(self):
        self.streamlit.session_state["user"] = {"id": "user-id"}
        self.streamlit.query_params["sl"] = "legacy-token"
        self.utils.require_login()
        self.assertEqual(self.streamlit.query_params, {})
        self.auth.refresh_session.assert_not_called()

    def test_logout_clears_cookie_and_local_client_if_sign_out_fails(self):
        self.streamlit.session_state["user"] = {"id": "user-id"}
        self.auth.sign_out.side_effect = RuntimeError("unavailable")
        self.utils.logout()
        self.cookies.delete.assert_called_once()
        self.assertEqual(self.cookies.delete.call_args.args, ("sl_refresh",))
        self.assertNotIn("user", self.streamlit.session_state)
        self.assertNotIn("supabase_client", self.streamlit.session_state)
