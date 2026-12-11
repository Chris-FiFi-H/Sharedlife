import unittest

from forecast import compare_asset_snapshots


def snapshot(year, month, value):
    return {"year": year, "month": month, "TWD": value}


def flow(kind, amount, year, month, **settings):
    return {
        "flow_type": kind,
        "amount": amount,
        "start_year": year,
        "start_month": month,
        **settings,
    }


class CompareAssetSnapshotsTests(unittest.TestCase):
    def test_adjacent_snapshots_keep_one_month_comparison(self):
        flows = [
            flow("income", 100, 2026, 1),
            flow("expense", 25, 2026, 1),
            flow("investment", 20, 2026, 1),
        ]
        result = compare_asset_snapshots(
            flows, snapshot(2026, 1, 1000), snapshot(2026, 2, 1080)
        )

        self.assertEqual(result, {
            "income": 100, "expense": 25, "investment": 20, "saving": 75,
            "months": 1, "actual": 80, "difference": 5,
        })

    def test_missing_months_across_year_use_each_months_active_flows(self):
        flows = [
            flow("income", 100, 2025, 12, end_year=2026, end_month=1),
            flow("income", 200, 2026, 2),
            flow("expense", 2, 2026, 1, currency="USD", exchange_rate=30),
            flow("income", 999, 2025, 12, is_active=False),
        ]
        result = compare_asset_snapshots(
            flows, snapshot(2025, 12, 1000), snapshot(2026, 3, 1350)
        )

        self.assertEqual(result, {
            "income": 500, "expense": 180, "investment": 0, "saving": 320,
            "months": 3, "actual": 350, "difference": 30,
        })

    def test_rejects_non_increasing_snapshot_dates(self):
        for end_month in (1, 2):
            with self.subTest(end_month=end_month), self.assertRaises(ValueError):
                compare_asset_snapshots(
                    [], snapshot(2026, 2, 1000), snapshot(2026, end_month, 900)
                )
