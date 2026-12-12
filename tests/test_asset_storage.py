import unittest
from unittest.mock import Mock

from asset_storage import replace_monthly_assets


class ReplaceMonthlyAssetsTests(unittest.TestCase):
    def test_sends_all_months_in_one_request_without_client_owner(self):
        client = Mock()
        client.rpc.return_value.execute.return_value.data = 2
        rows = [
            {"user_id": "client-id", "year": 2026, "month": 1, "category_id": 1},
            {"user_id": "client-id", "year": 2026, "month": 2, "category_id": 1},
        ]

        self.assertEqual(replace_monthly_assets(client, rows), 2)

        client.rpc.assert_called_once_with("replace_monthly_assets", {"p_rows": [
            {"year": 2026, "month": 1, "category_id": 1},
            {"year": 2026, "month": 2, "category_id": 1},
        ]})
        client.table.assert_not_called()
        self.assertEqual(rows[0]["user_id"], "client-id")

    def test_empty_batch_does_not_call_database(self):
        client = Mock()
        with self.assertRaises(ValueError):
            replace_monthly_assets(client, [])
        client.rpc.assert_not_called()

    def test_database_failure_propagates_without_fallback_writes(self):
        client = Mock()
        client.rpc.return_value.execute.side_effect = RuntimeError("write failed")
        with self.assertRaisesRegex(RuntimeError, "write failed"):
            replace_monthly_assets(client, [{"category_id": 1}])
        client.table.assert_not_called()
