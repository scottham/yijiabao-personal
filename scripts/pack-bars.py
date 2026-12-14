"""Pack verified exchange data, preserving share counts and 0.001 / 0.0001 precision.
Input directory contains day-refs.json keyed by symbol/date with O,H,L,C,volume,IOPV,amount and
a <code>.json with [minute of day, O,H,L,C,IOPV,volume] rows per date.
"""
import gzip
import json
from collections import defaultdict
from pathlib import Path
import sys

import re
if not __debug__:
    raise RuntimeError('Validation requires Python without -O')
src = Path(sys.argv[1])
out = src/'archive'
out.mkdir(exist_ok=True)

def varint(x):
    assert 0 <= x < 2**32 and isinstance(x, int)
    while x >= 128:
        yield x % 128 + 128
        x >>= 7
    yield x

def signed(x):
    return x * 2 if x >= 0 else -x * 2 - 1

def price(x):
    i = round(x*1000)
    assert i / 1000 == x and x > 0
    return i

def encode(date, rows, check):
    observed = [rows[0][1],max(x[2] for x in rows),min(x[3] for x in rows),rows[-1][4],sum(x[-1] for x in rows)]
    assert observed == check, (code,date)
    prev = nav = clock = 0
    columns = [bytearray() for _ in range(7)]
    for minute, op, hi, lo, cl, ref, vol in rows:
        o,h,l,c = map(price, (op,hi,lo,cl))
        n = round(ref*10000)
        assert n / 10000 == ref and n > 0 and vol > 0
        assert minute > clock and l <= min(o,c) and h >= max(o,c)
        # Encode exact volumes, including odd lots.
        values = (minute-clock, signed(n-nav), signed(o-prev), signed(c-o),
                  h-max(o,c), min(o,c)-l, vol*2+1 if vol%100 else vol//100*2)
        for col, value in zip(columns,values):
            col.extend(varint(value))
        prev, nav, clock = c, n, minute
    return bytes(varint(int(date.replace('-','')))) + bytes(varint(len(rows))) + b''.join(columns)

daily = json.loads((src/'day-refs.json').read_text())
total = 0
for fund in json.loads((src/'data.json').read_text())['funds']:
    code = fund['code']
    assert re.fullmatch('[0-9]{6}', code)
    data = json.loads((src/(code+'.json')).read_text())
    assert sorted(data) == fund['minuteHistory']['dates']
    assert all(daily[code][r['date']][3]==r['close'] for r in fund['rows'])
    assert all(len(r)==7 and r[2]*r[4]-1 <= r[6] <= r[1]*r[4]+1 for r in daily[code].values())
    chunks = defaultdict(bytearray)
    for date in sorted(data):
        assert len(data[date]) <= 241 and re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}',date)
        chunks[date[:7]].extend(encode(date, data[date], daily[code][date][:5]))
        total += len(data[date])
    for month, chunk in chunks.items():
        (out/(code+'-'+month+'.gz')).write_bytes(gzip.compress(chunk,mtime=0))
    (out/(code+'-days.gz')).write_bytes(gzip.compress(json.dumps(daily[code],separators=(',',':')).encode(),mtime=0))
print(total,'bars validated.',sum(x.stat().st_size for x in out.glob('*.gz')),'bytes')
