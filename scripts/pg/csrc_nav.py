"""Collect unit NAV from CSRC EID. Fail closed on access errors or incomplete pages."""
import argparse
import datetime as dt
from decimal import Decimal, InvalidOperation
import hashlib
import json
import os
import re
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ENDPOINT = 'https://eid.csrc.gov.cn/fund/disclose/getPublicFundJZInfoMore.do'
PAGE_SIZE = 300
MAX_BYTES = 8 * 1024 * 1024


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError('Unexpected redirect from CSRC')


def http_failure(exc):
    """Keep support diagnostics out of the NAV pipeline. Never log response HTML or cookies."""
    when = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec='seconds')
    parts = [when, f'CSRC HTTP {exc.code}']
    if exc.code in (403, 405, 429):
        body = exc.read(16384).decode('utf-8', errors='replace')
        if '您的访问被阻断' in body or 'your request has been blocked' in body.lower():
            parts.append('site access blocked')
            match = re.search(r'"traceid"\s*:\s*"([a-zA-Z0-9_-]{8,96})"', body)
            if match:
                parts.append('request_id=' + match[1])
        elif exc.code == 405:
            allowed = exc.headers.get('Allow', '')
            if re.fullmatch('[A-Z, ]{1,100}', allowed):
                parts.append('Allow=' + allowed)
        delay = exc.headers.get('Retry-After', '')
        if re.fullmatch('[0-9]{1,10}', delay):
            parts.append('retry_after_seconds=' + delay)
    return ValueError(' | '.join(parts))


def fetch(code, start, end):
    # urllib's socket timeout is per address / read. Bound the entire CLI request as well.
    def expired(*_):
        raise ValueError('CSRC request exceeded 35s')

    previous = signal.signal(signal.SIGALRM, expired)
    signal.alarm(35)
    try:
        return request_page(code, start, end)
    except urllib.error.HTTPError as exc:
        with exc:
            raise http_failure(exc) from None
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, previous)


def request_page(code, start, end):
    fields = dict(sEcho='1', iColumns='5', sColumns='', iDisplayStart='0',
                  iDisplayLength=str(PAGE_SIZE), mDataProp_0='fund1', mDataProp_1='fund1',
                  mDataProp_2='fund1', mDataProp_3='fund1', mDataProp_4='valuationDate',
                  fundType='', fundCompanyShortName='', fundCode=code, fundName='',
                  startDate=start.isoformat(), endDate=end.isoformat())
    query = json.dumps([dict(name=k, value=v) for k, v in fields.items()], separators=(',', ':'))
    url = ENDPOINT + '?' + urllib.parse.urlencode({'aoData': query})
    req = urllib.request.Request(url, headers={
        'User-Agent': 'YIJIABAO/1.0', 'Accept': 'application/json',
        'Referer': 'https://eid.csrc.gov.cn/fund/disclose/index.html',
    })
    with urllib.request.build_opener(NoRedirect).open(req, timeout=25) as response:
        raw = response.read(MAX_BYTES + 1)
        if response.status != 200 or len(raw) > MAX_BYTES:
            raise ValueError('Unexpected CSRC response')
        return raw


def parse(raw, code, start, end):
    doc = json.loads(raw, parse_float=Decimal)
    rows = doc.get('aaData') if isinstance(doc, dict) else None
    if not isinstance(rows, list) or len(rows) >= PAGE_SIZE:
        raise ValueError('Missing or truncated CSRC results')
    count = doc.get('iTotalDisplayRecords', doc.get('iTotalRecords'))
    if count is not None and str(count) != str(len(rows)):
        raise ValueError('Incomplete CSRC result count')
    seen = set()
    batch = []
    for r in rows:
        if not isinstance(r, dict) or r.get('code') != code:
            raise ValueError('Unexpected fund code')
        day = dt.date.fromisoformat(str(r.get('valuationDate')))
        if day in seen or not start <= day <= end:
            raise ValueError('Duplicate or out-of-range valuation date')
        seen.add(day)
        # shareNetValue is the unit NAV. Never substitute totalNetValue or IOPV.
        value = Decimal(str(r.get('shareNetValue')))
        if not value.is_finite() or not 0 < value <= Decimal('214748.3647'):
            raise ValueError('Invalid unit NAV')
        units = value * 10000
        if units != int(units) or value != Decimal(int(units)) / 10000:
            raise ValueError('Unexpected NAV precision')
        batch.append(dict(code=code, day=day.isoformat(), nav=int(units)))
    return batch


def sql(statement):
    if not re.fullmatch('yjb[a-z0-9_]*', os.environ.get('PGDATABASE', '')):
        raise ValueError('Set PGDATABASE to a YJB database')
    return subprocess.run(['psql', '-XqAt', '-v', 'ON_ERROR_STOP=1'], input=statement,
                          text=True, stdout=subprocess.PIPE, check=True).stdout.strip()


def publish(raw, code, start, end):
    rows = parse(raw, code, start, end)
    if not rows:
        return {'empty': True}
    # No external strings are interpolated into SQL. Dates are canonical and code is validated.
    if not re.fullmatch('[0-9]{6}', code):
        raise ValueError('Invalid code')
    digest = hashlib.sha256(raw).hexdigest()
    data = json.dumps(rows).encode().hex()
    result = sql(f"""SELECT accept_csrc_nav('{code}','{start.isoformat()}','{end.isoformat()}',
      '{digest}',convert_from(decode('{data}','hex'),'UTF8')::jsonb);""")
    return json.loads(result)


def main():
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date()
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--code')
    p.add_argument('--start', type=dt.date.fromisoformat)
    p.add_argument('--end', type=dt.date.fromisoformat, default=today)
    p.add_argument('--check', action='store_true', help='Fetch and validate only')
    args = p.parse_args()
    if args.end > today or (args.start and args.start > args.end):
        p.error('Invalid date interval')
    targets = json.loads(sql('SELECT json_agg(t ORDER BY code) FROM csrc_nav_targets t;')) or []
    targets = [t for t in targets if args.code is None or t['code'] == args.code]
    if not targets:
        p.error('No matching CSRC NAV targets')
    requests = 0
    processed = 0
    for t in targets:
        code = t['code']
        if t['endpoint'] != ENDPOINT or not re.fullmatch('[0-9]{6}', code):
            raise ValueError('Invalid CSRC target')
        start = max(args.start or args.end - dt.timedelta(days=13), dt.date.fromisoformat(t['first_day']))
        while start <= args.end:
            # A single window cannot exceed one page at one observation per day.
            end = min(start + dt.timedelta(days=249), args.end)
            if requests:
                time.sleep(6)
            requests += 1
            print(code, start, end, flush=True)
            raw = fetch(code, start, end)
            if args.check:
                result = {'validated': len(parse(raw, code, start, end))}
            else:
                result = publish(raw, code, start, end)
            print(result, flush=True)
            if not result.get('empty') and result.get('validated') != 0:
                processed += 1
            start = end + dt.timedelta(days=1)
    if not processed:
        raise ValueError('No CSRC observations returned')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, InvalidOperation, subprocess.CalledProcessError) as exc:
        sys.exit('CSRC NAV sync stopped: ' + str(exc))
