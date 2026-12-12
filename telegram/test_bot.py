import unittest
from unittest.mock import Mock
from zoneinfo import ZoneInfo
from bot import handle, parse


class BotTests(unittest.TestCase):
    def test_parser(self):
        self.assertEqual(parse("午餐 120")["category_name"], "飲食")
        self.assertEqual(parse("薪水 30000")["kind"], "income")
        self.assertEqual(parse("收入 兼職 800.50")["total"], "800.50")
        self.assertEqual(parse("支出 禮金 500")["kind"], "expense")
        for text in ["午餐 0", "午餐 -1", "早餐 1.123", "/start", "120"]:
            self.assertIsNone(parse(text))

    def test_private_only(self):
        save = Mock()
        msg = dict(chat=dict(type="private", id=42), message_id=9,
                   date=57600, text="捷運 30")
        msg["from"] = {"id": 42}
        zone = ZoneInfo("Asia/Taipei")
        members = {"42": "member"}
        self.assertIn("尚未綁定", handle(msg, {}, zone, save))
        group = dict(msg, chat=dict(type="group", id=42))
        self.assertIsNone(handle(group, members, zone, save))
        save.assert_not_called()
        save.side_effect = [True, False]
        self.assertIn("1970-01-02", handle(msg, members, zone, save))
        self.assertIn("未重複", handle(msg, members, zone, save))
        self.assertEqual(save.call_args_list[0], save.call_args_list[1])
        self.assertEqual(save.call_args.args[0]["member"], "member")
