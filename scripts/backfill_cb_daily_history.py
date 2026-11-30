#!/usr/bin/env python3
"""
補齊櫃買中心「轉(交)換公司債買賣斷交易行情表」RSta0113 每日歷史檔 (2004-01 ~ 2025-12)。

來源:
  * 2007-01 起: TPEx 新站月清單 API
      GET https://www.tpex.org.tw/www/zh-tw/bond/cbDaily?date=YYYY/MM/01&fileCode=rsta0113&response=json
    列出當月每個交易日的 CSV 連結,樣式:
      https://www.tpex.org.tw/storage/bond_zone/tradeinfo/cb/YYYY/YYYYMM/RSta0113.YYYYMMDD-C.csv
    原檔(cp950)直接存,格式與 2026 年起的檔完全相同。
  * 2003-06 ~ 2006-12: 舊歷史站 Oracle Reports HTML
      https://hist.tpex.org.tw/Hist/BOND_TRADING_INFO/BONDS_INFO/DAILY/CB{民國yymmdd}.HTML
    伺服器端中文已損毀(變成 U+FFFD),只有代號與數字可用。本程式解析版面格線,
    轉成與 2026 版相同欄位的 RSta0113 CSV(cp950);名稱以 2007+ 檔的代號→名稱對照補,
    查不到則留空。不存在的日期會 302 到 error.htm,直接跳過。

輸出: Y:/我的雲端硬碟/xlsx_uploads/轉(交)換債日統計報表/RSta0113.YYYYMMDD-C.csv

用法:
  python scripts/backfill_cb_daily_history.py                 # 2004-01-01 ~ 2025-12-31 全跑
  python scripts/backfill_cb_daily_history.py --start 20040101 --end 20061231
  python scripts/backfill_cb_daily_history.py --out D:/tmp/cb  # 換輸出資料夾
可重複執行:已存在且 BODY 列數 >= MIN_BODY 的檔直接跳過。
"""
import argparse
import datetime as dt
import glob
import html
import os
import re
import sys
import time

import requests

OUT_DIR = "Y:/我的雲端硬碟/xlsx_uploads/轉(交)換債日統計報表"
LIST_API = "https://www.tpex.org.tw/www/zh-tw/bond/cbDaily"
BASE = "https://www.tpex.org.tw"
HIST_URL = "https://hist.tpex.org.tw/Hist/BOND_TRADING_INFO/BONDS_INFO/DAILY/CB{roc}.HTML"
HIST_LAST = dt.date(2006, 12, 31)
MIN_BODY = 20          # 有效檔至少要有這麼多 BODY 列(每檔 2 列),假日空殼會被擋
DELAY = 1.6
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

S = requests.Session()
S.headers["User-Agent"] = UA
_last = [0.0]


def log(*a):
    print(*a, flush=True)


def get(url, params=None, allow_redirects=True):
    """限速 + 403/429/5xx 退避。"""
    backoff = 30
    for attempt in range(8):
        wait = DELAY - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        try:
            r = S.get(url, params=params, timeout=60, allow_redirects=allow_redirects)
        except requests.RequestException as e:
            log(f"  ! {e.__class__.__name__} {url}; retry in {backoff}s")
            time.sleep(backoff)
            backoff = min(backoff * 2, 600)
            continue
        if r.status_code in (403, 429) or r.status_code >= 500:
            log(f"  ! HTTP {r.status_code} {url}; backoff {backoff}s")
            time.sleep(backoff)
            backoff = min(backoff * 2, 600)
            continue
        return r
    raise RuntimeError(f"giving up: {url}")


def body_count_bytes(b):
    try:
        t = b.decode("cp950")
    except UnicodeDecodeError:
        t = b.decode("cp950", "replace")
    return sum(1 for ln in t.splitlines() if ln.startswith("BODY,"))


def out_path(out_dir, d):
    return os.path.join(out_dir, f"RSta0113.{d:%Y%m%d}-C.csv")


def existing_ok(path):
    if not os.path.exists(path):
        return False
    with open(path, "rb") as f:
        return body_count_bytes(f.read()) >= MIN_BODY


def write_atomic(path, data):
    tmp = path + ".part"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, path)


# ---------------------------------------------------------------- 2007+
def month_iter(start, end):
    y, m = start.year, start.month
    while (y, m) <= (end.year, end.month):
        yield y, m
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def run_storage(start, end, out_dir, stats):
    for y, m in month_iter(max(start, dt.date(2007, 1, 1)), end):
        r = get(LIST_API, params={"date": f"{y}/{m:02d}/01", "fileCode": "rsta0113", "response": "json"})
        try:
            rows = r.json()["tables"][0]["data"]
        except Exception:
            log(f"  ! month list parse fail {y}-{m:02d}: {r.text[:200]}")
            stats["fail"].append(f"{y}{m:02d}(list)")
            continue
        items = []
        for row in rows:
            href = row[1]
            mm = re.search(r"RSta0113\.(\d{8})-C\.csv", href)
            if not mm:
                continue
            d = dt.datetime.strptime(mm.group(1), "%Y%m%d").date()
            if start <= d <= end:
                items.append((d, href))
        items.sort()
        got = 0
        for d, href in items:
            p = out_path(out_dir, d)
            if existing_ok(p):
                stats["skip"] += 1
                continue
            rr = get(BASE + href if href.startswith("/") else href, allow_redirects=False)
            n = body_count_bytes(rr.content) if rr.status_code == 200 else 0
            if rr.status_code != 200 or n < MIN_BODY:
                log(f"  ! {d} HTTP {rr.status_code} body={n}, not saved")
                stats["fail"].append(f"{d:%Y%m%d}")
                continue
            write_atomic(p, rr.content)
            got += 1
            stats["new"] += 1
        log(f"{y}-{m:02d}: listed {len(items)}, new {got}")


# ---------------------------------------------------------------- 2004-2006 (hist HTML)
HDR_KEYS = [
    ("code", "(ID)"), ("name", "(Security Name)"), ("type", "(Trade Type)"),
    ("close", "(Closed)"), ("chg", "(Price Changed)"), ("open", "(Open)"),
    ("high", "(Highest)"), ("low", "(Lowest)"), ("cnt", "(Trans. Count)"),
    ("units", "(Units)"), ("amt", "(Amount)"), ("avg", "(Average)"),
    ("ref", "(Ref. Price)"), ("ceil", "(Ceiling)"), ("floor", "(Floor)"),
]
TRADE_FIELDS = ["close", "chg", "open", "high", "low", "cnt", "units", "amt"]
BOND_FIELDS = ["avg", "ref", "ceil", "floor"]
TD_RE = re.compile(r"<td([^>]*)>(.*?)(?=<td|<tr|</table|\Z)", re.S | re.I)
TT_RE = re.compile(r"<tt>(.*?)</tt>", re.S | re.I)


def _attr(attrs, name):
    m = re.search(name + r"\s*=\s*\"?(\d+)", attrs, re.I)
    return int(m.group(1)) if m else 1


def parse_table_grid(tbl):
    """回傳 [(row, col, colspan, [texts])] 只含有 <tt> 的格。"""
    occ = set()
    cells = []
    for r, tr in enumerate(re.split(r"<tr[^>]*>", tbl, flags=re.I)[1:]):
        c = 0
        for m in TD_RE.finditer(tr):
            attrs, inner = m.group(1), m.group(2)
            cs, rs = _attr(attrs, "colspan"), _attr(attrs, "rowspan")
            while (r, c) in occ:
                c += 1
            for rr in range(r, r + rs):
                for cc in range(c, c + cs):
                    occ.add((rr, cc))
            tts = [html.unescape(t).strip() for t in TT_RE.findall(inner)]
            if tts:
                cells.append((r, c, cs, tts))
            c += cs
    return cells


def parse_hist(text):
    bonds = []   # dict(code, eq{}, ng{}, bond{})
    totals = {}
    for mm in re.finditer(r"Total (Transactions|Units|Amount)\)[^<]*</tt>.*?<tt>\s*([\d,]+)\s*</tt>", text, re.S):
        totals[{"Transactions": "cnt", "Units": "units", "Amount": "amt"}[mm.group(1)]] = mm.group(2)
    for tbl in re.split(r"<table", text, flags=re.I)[1:]:
        cells = parse_table_grid(tbl)
        cols = {}
        hdr_row = None
        for r, c, cs, tts in cells:
            joined = " ".join(tts)
            for k, key in HDR_KEYS:
                if key in joined and k not in cols:
                    cols[k] = (c, c + cs)
                    hdr_row = r if hdr_row is None else max(hdr_row, r)
        if len(cols) < len(HDR_KEYS):
            continue

        num_cols = TRADE_FIELDS + BOND_FIELDS

        def col_of(c, cs, txt=""):
            # 數字靠右對齊:以右緣最接近的數值欄為準;單獨的 +/- 號屬漲跌欄
            if txt in ("+", "-"):
                return "chg"
            if c < cols["name"][0]:
                return "code"
            if re.fullmatch(r"[\d,]+(\.\d+)?", txt):
                return min(num_cols, key=lambda k: abs(cols[k][1] - (c + cs)))
            mid = c + cs / 2.0
            best, bo = None, 0
            for k, (a, b) in cols.items():
                ov = min(b, c + cs) - max(a, c)
                if ov > bo:
                    best, bo = k, ov
            if best is None:
                for k, (a, b) in cols.items():
                    if a <= mid < b:
                        return k
            return best

        data = sorted([x for x in cells if x[0] > hdr_row], key=lambda x: (x[0], x[1]))
        cur = None
        for r, c, cs, tts in data:
            txt = " ".join(t for t in tts if t)
            if "Total" in txt or "NT$" in txt or "Based On" in txt:
                cur = None   # 頁尾合計區之後不再屬於任何債券
                continue
            k = col_of(c, cs, txt)
            if k == "code" and re.fullmatch(r"[0-9A-Z]{4,6}", txt):
                cur = {"code": txt, "r0": r, "rn": None, "eq": {}, "ng": {}, "bond": {}}
                bonds.append(cur)
                continue
            if cur is None or not txt:
                continue
            if k == "type":
                if r > cur["r0"]:
                    cur["rn"] = r
                continue
            if k in ("code", "name"):
                continue
            if k in num_cols and not re.fullmatch(r"[+-]?[\d,]*(\.\d+)?", txt):
                continue
            if k in BOND_FIELDS:
                cur["bond"].setdefault(k, txt)
            elif k in TRADE_FIELDS:
                seg = "ng" if (cur["rn"] is not None and r >= cur["rn"]) else "eq"
                cur[seg][k] = (cur[seg].get(k, "") + txt) if k == "chg" else txt
    return bonds, totals


def fmt_price(s):
    s = s.replace(",", "").strip()
    if not s:
        return ""
    try:
        return f"{float(s):.2f}"
    except ValueError:
        return s


def fmt_chg(s):
    s = s.replace(" ", "")
    if not s:
        return ""
    sign = s[0] if s[0] in "+-" else ""
    v = s[1:] if sign else s
    try:
        v = f"{float(v):.2f}"
    except ValueError:
        pass
    return sign + v if v not in ("0.00",) else ("0.00" if not sign else sign + v)


def q(s):
    return '"' + s.replace('"', "'") + '"'


def hist_to_csv(d, bonds, totals, names):
    roc = d.year - 1911
    lines = [
        "TITLE,櫃檯買賣轉(交)換公司債買賣斷交易行情表-含議價及鉅額交易",
        f"DATADATE,日期:{roc:3d}年{d.month:02d}月{d.day:02d}日",
        "ALIGN,C,L,C,R,R,R,R,R,R,R,R,R,R,R,R",
        "HEADER,代號,名稱,交易,收市,漲跌,開市,最高,最低,筆數,單位,金額,均價,明日參價,明日漲停,明日跌停",
    ]

    def trade_vals(seg):
        return [fmt_price(seg.get("close", "")), fmt_chg(seg.get("chg", "")),
                fmt_price(seg.get("open", "")), fmt_price(seg.get("high", "")),
                fmt_price(seg.get("low", "")), seg.get("cnt", ""), seg.get("units", ""), seg.get("amt", "")]

    for b in bonds:
        eq = [b["code"], names.get(b["code"], ""), "等價"] + trade_vals(b["eq"]) + \
             [fmt_price(b["bond"].get(k, "")) for k in BOND_FIELDS]
        ng = ["", "", "議價"] + trade_vals(b["ng"]) + ["", "", "", ""]
        lines.append("BODY," + ",".join(q(x) for x in eq))
        lines.append("BODY," + ",".join(q(x) for x in ng))
    lines.append("BODY," + ",".join(q(x) for x in ["合計", "", "", "", "", "", "", "",
                                                  totals.get("cnt", ""), totals.get("units", ""), totals.get("amt", ""),
                                                  "", "", "", ""]))
    lines.append('GLOSS,"＊轉(交)換公司債以面額新台幣十萬元為一成交單位"')
    lines.append('GLOSS,"＊轉(交)換公司債價格一律以百元價格計算"')
    lines.append('GLOSS,"＊2006年(含)以前資料轉自 hist.tpex.org.tw 舊版 HTML,原始中文已損毀,名稱由後續年度檔對照補入"')
    return ("\r\n".join(lines) + "\r\n").encode("cp950", "replace")


def load_names(out_dir):
    names = {}
    files = sorted(glob.glob(os.path.join(out_dir, "RSta0113.20[0-9][0-9]*-C.csv")))
    files = [f for f in files if os.path.basename(f) >= "RSta0113.20070101"]
    # 每月取一檔,夠覆蓋多數代號
    seen_m = set()
    for f in files:
        ym = os.path.basename(f)[9:15]
        if ym in seen_m:
            continue
        seen_m.add(ym)
        try:
            t = open(f, "rb").read().decode("cp950", "replace")
        except OSError:
            continue
        for ln in t.splitlines():
            if ln.startswith('BODY,"') and not ln.startswith('BODY,""'):
                p = ln.split('","')
                code = p[0][6:].strip()
                if re.fullmatch(r"[0-9A-Z]{4,6}", code) and code not in names:
                    names[code] = p[1].strip()
    return names


def run_hist(start, end, out_dir, stats):
    end = min(end, HIST_LAST)
    if start > end:
        return
    names = load_names(out_dir)
    log(f"hist: name map {len(names)} codes")
    d = start
    month_new = 0
    while d <= end:
        if d.weekday() < 6:  # 週一~週六(早年有週六交易/補班)
            p = out_path(out_dir, d)
            if existing_ok(p):
                stats["skip"] += 1
            else:
                roc = f"{d.year - 1911:02d}{d.month:02d}{d.day:02d}"
                r = get(HIST_URL.format(roc=roc), allow_redirects=False)
                if r.status_code == 200 and b"RSTA0113" in r.content:
                    bonds, totals = parse_hist(r.content.decode("utf-8", "replace"))
                    n_ref = sum(1 for b in bonds if b["bond"].get("ref"))
                    if len(bonds) * 2 >= MIN_BODY and n_ref >= len(bonds) * 0.8:
                        write_atomic(p, hist_to_csv(d, bonds, totals, names))
                        stats["new"] += 1
                        month_new += 1
                    else:
                        log(f"  ! {d} parsed {len(bonds)} bonds, ref {n_ref}; not saved")
                        stats["fail"].append(f"{d:%Y%m%d}")
        nd = d + dt.timedelta(days=1)
        if nd.month != d.month or nd > end:
            log(f"{d:%Y-%m}: new {month_new}")
            month_new = 0
        d = nd


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", default="20040101")
    ap.add_argument("--end", default="20251231")
    ap.add_argument("--out", default=OUT_DIR)
    ap.add_argument("--only", choices=["hist", "storage"], default=None)
    a = ap.parse_args()
    start = dt.datetime.strptime(a.start, "%Y%m%d").date()
    end = dt.datetime.strptime(a.end, "%Y%m%d").date()
    os.makedirs(a.out, exist_ok=True)
    stats = {"new": 0, "skip": 0, "fail": []}
    # 先跑 2007+,讓 hist 有名稱對照可用
    if a.only in (None, "storage"):
        run_storage(start, end, a.out, stats)
    if a.only in (None, "hist"):
        run_hist(start, end, a.out, stats)
    log(f"DONE new={stats['new']} skip={stats['skip']} fail={len(stats['fail'])} {stats['fail'][:50]}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
