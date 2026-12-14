import datetime as dt
from decimal import InvalidOperation
import io
import json
import urllib.error
import unittest
from unittest.mock import patch

import csrc_nav as nav


class CsrcTests(unittest.TestCase):
    code = '900001'
    start = dt.date(2026, 12, 1)
    end = dt.date(2026, 12, 11)
    row = dict(code=code, valuationDate='2026-12-10', shareNetValue='1.2345', totalNetValue=4.5)

    def decode(self, data):
        return nav.parse(json.dumps(data).encode(), self.code, self.start, self.end)

    def test_unit_nav(self):
        rows = self.decode(dict(aaData=[self.row], iTotalDisplayRecords='1'))
        self.assertEqual(rows, [dict(code=self.code, day='2026-12-10', nav=12345)])

    def test_access_block_stops_without_retry_or_write(self):
        body = io.BytesIO('您的访问被阻断 {"traceid":"abc123456789"} private-content'.encode())
        error = urllib.error.HTTPError(nav.ENDPOINT, 405, 'Denied', {}, body)
        with patch.object(nav, 'request_page', side_effect=error) as request, patch.object(nav, 'sql') as sql:
            with self.assertRaisesRegex(ValueError, r'access blocked.*request_id=abc123456789') as raised:
                nav.fetch(self.code, self.start, self.end)
            self.assertNotIn('private-content', str(raised.exception))
            request.assert_called_once()
            sql.assert_not_called()
            self.assertTrue(body.closed)

    def test_http_diagnostics_do_not_assume_every_405_is_a_block(self):
        for status, headers, detail in [(405, {'Allow': 'POST'}, 'Allow=POST'),
                                        (429, {'Retry-After': '60'}, 'retry_after_seconds=60')]:
            with urllib.error.HTTPError(nav.ENDPOINT, status, '', headers, io.BytesIO()) as error:
                reason = str(nav.http_failure(error))
                self.assertIn(detail, reason)
                self.assertNotIn('access blocked', reason)

    def test_bad_data_never_published(self):
        for document in [dict(aaData=[self.row, self.row]), dict(aaData=[self.row], iTotalDisplayRecords=5),
                         {}, *[dict(aaData=[{**self.row, **changes}]) for changes in [
                             dict(code='513100'), dict(valuationDate='2026-12-12'),
                             dict(shareNetValue='1.11223'), dict(shareNetValue=None),
                             dict(shareNetValue='NaN'), dict(shareNetValue=0)]]]:
            with self.subTest(document=document), patch.object(nav, 'sql') as sql:
                with self.assertRaises((InvalidOperation, ValueError)):
                    nav.publish(json.dumps(document).encode(), self.code, self.start, self.end)
                sql.assert_not_called()

    def test_empty_or_non_json(self):
        with patch.object(nav, 'sql') as sql:
            self.assertEqual(nav.publish(b'{"aaData":[]}', self.code, self.start, self.end), {'empty': True})
            with self.assertRaises(ValueError):
                nav.publish(b'<title>405</title>', self.code, self.start, self.end)
            sql.assert_not_called()
