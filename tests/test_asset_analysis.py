import unittest

import pandas as pd

from asset_analysis import asset_month_quality, comparable_asset_range, monthly_asset_changes


class AssetAnalysisTest(unittest.TestCase):
    def analyze(self, rows, active=(1,)):
        columns = ["年月", "category_id", "current_value", "currency", "exchange_rate", "TWD", "section_name"]
        groups, coverage = asset_month_quality(pd.DataFrame(rows, columns=columns), active)
        return coverage, monthly_asset_changes(groups, coverage)

    def test_cross_year_chart_and_account_details_agree(self):
        coverage, (bars, details, skipped) = self.analyze([
            ("2026-12", 1, 10, "USD", 30, 300, "證券"),
            ("2027-01", 1, 10, "USD", 32, 320, "證券"),
        ])
        self.assertTrue(comparable_asset_range(coverage))
        self.assertFalse(skipped)
        self.assertEqual(bars[0]["變動 (NT$)"], 20)
        self.assertEqual(details["2027-01"]["變動 (NT$)"].tolist(), [20])

    def test_bad_months_cannot_create_deltas(self):
        coverage, (bars, details, skipped) = self.analyze([
            ("2026-10", 1, 10, "TWD", None, 10, "銀行"),
            ("2026-12", 1, 10, "USD", None, 0, "銀行"),
            ("2027-01", 2, 10, "TWD", None, 10, "銀行"),
        ])
        self.assertFalse(comparable_asset_range(coverage))
        self.assertFalse(bars or details)
        self.assertEqual([row["不可比較原因"] for row in skipped], [
            "無月度紀錄", "金額或匯率不完整", "缺少 1 個啟用帳戶",
        ])

    def test_empty_input(self):
        coverage, result = self.analyze([])
        self.assertFalse(comparable_asset_range(coverage))
        self.assertEqual(result, ([], {}, []))
