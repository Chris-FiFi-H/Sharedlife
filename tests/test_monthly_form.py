import unittest
from monthly_form import changes, read_rows
from unittest.mock import MagicMock


class Monthly(unittest.TestCase):
    def test_partial(self):
        rows = [{"category_id": i, "before": (None, None, 1), "幣別":"TWD"} for i in [1, 2]]
        blank = {"現值":None, "成本":None, "匯率":1}
        edited = [blank, dict(blank, 現值=0)]
        result = changes(rows, edited, "me", 2026, 1)
        self.assertEqual([r["category_id"] for r in result], [2])
        self.assertNotIn("notes", result[0])
        self.assertEqual(result[0]["user_id"], "me")

    def test_currency(self):
        rows = [{"category_id":1, "before": (100, 50, 32), "幣別":"USD"}]
        for edit in [(None, 50, 32), (100, None, 32), (100, 50, 0)]:
            with self.assertRaises(ValueError):
                changes(rows, [dict(zip(("現值","成本","匯率"), edit))], "me", 2026, 1)

    def test_previous_year(self):
        db = MagicMock()
        query = db.table.return_value.select.return_value
        query.eq.return_value = query
        query.order.return_value = query
        data = [[dict(id=7, name="銀行", default_currency="TWD")], [],
                [dict(category_id=7, currency="TWD", current_value=99)]]
        query.execute.side_effect = [MagicMock(data=x) for x in data]
        row = read_rows(db, "me", 2026, 1)[0]
        self.assertEqual(row["上月"], 99)
        self.assertIsNone(row["before"][0])
        query.eq.assert_any_call("year", 2025)
        query.eq.assert_any_call("month", 12)
