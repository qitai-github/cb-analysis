#!/usr/bin/env python3
"""資訊整合系統｜美股大盤 → data/info/us.json

  四張指數卡: ETF (DIA/SPY/QQQ/SOXX) 價格 + 盤中 5 分 K (含盤前盤後) + 指數 + 期貨
  四張寬度卡: 成分股收盤 > 200 日均線比例 (上市不滿 200 個交易日的不算)
     S5TH  S&P 500      成分股: Wikipedia List_of_S&P_500_companies
     NDTH  Nasdaq-100   成分股: api.nasdaq.com list-type/nasdaq100
     SOX   費半 30       成分股: Wikipedia PHLX_Semiconductor_Sector
     MMTH  美股綜合      = 以上三者聯集 (原站 MMTH 定義待確認,這裡不是 NYSE 全體)
  股價: Yahoo Finance chart / spark API (批次 20 檔)

成分股清單另存 data/info/us_members.json,抓不到時沿用舊清單。

用法: python scripts/build_info_us.py
排程: 台灣早上 06:30 (美股收盤後) 跑完整版;晚上 21:00 再跑一次更新盤前/期貨 (--quotes-only)。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INFO = ROOT / "data" / "info"
OUT = INFO / "us.json"
MEMBERS = INFO / "us_members.json"
TPE = timezone(timedelta(hours=8))
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Accept": "application/json,text/html"}

CARDS = [
    {"key": "dji", "name": "道瓊工業指數", "etf": "DIA", "index": "^DJI", "fut": "YM=F"},
    {"key": "spx", "name": "標普 500 指數", "etf": "SPY", "index": "^GSPC", "fut": "ES=F"},
    {"key": "ixic", "name": "那斯達克綜合指數", "etf": "QQQ", "index": "^IXIC", "fut": "NQ=F"},
    {"key": "sox", "name": "費城半導體指數", "etf": "SOXX", "index": "^SOX", "fut": None},
]


def http(url: str, tries: int = 3, headers: dict | None = None) -> bytes | None:
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers or UA), timeout=40) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            if k == tries - 1:
                print(f"  ⚠ {url[:100]}: {e}")
                return None
            time.sleep(2 + 2 * k)


def yahoo_sym(s: str) -> str:
    return s.strip().upper().replace(".", "-")


def members_sp500() -> list[str]:
    b = http("https://en.wikipedia.org/wiki/List_of_S%26P_500_companies")
    if not b:
        return []
    t = b.decode("utf-8", "replace")
    m = re.search(r'<table[^>]*id="constituents".*?</table>', t, re.S)
    if not m:
        return []
    out = []
    for row in re.findall(r"<tr.*?</tr>", m.group(0), re.S)[1:]:
        cells = re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)
        if cells:
            out.append(yahoo_sym(re.sub(r"<[^>]+>", "", cells[0])))
    return out


def members_ndx() -> list[str]:
    """英文 Wikipedia 已拿掉成分股表 → 用德文 Wikipedia NASDAQ-100 (第一欄 Symbol)"""
    b = http("https://de.wikipedia.org/wiki/NASDAQ-100")
    if not b:
        return []
    t = b.decode("utf-8", "replace")
    for tb in re.findall(r"<table.*?</table>", t, re.S):
        rows = re.findall(r"<tr.*?</tr>", tb, re.S)
        head = re.sub(r"<[^>]+>", "", rows[0]) if rows else ""
        if len(rows) < 90 or "Symbol" not in head:
            continue
        out = []
        for row in rows[1:]:
            cells = re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)
            if cells:
                sym = re.sub(r"<[^>]+>", "", cells[0]).strip()
                if re.fullmatch(r"[A-Z.]{1,6}", sym):
                    out.append(yahoo_sym(sym))
        return out
    return []


def members_sox() -> list[str]:
    b = http("https://en.wikipedia.org/wiki/PHLX_Semiconductor_Sector")
    if not b:
        return []
    t = b.decode("utf-8", "replace")
    i = t.find("omponents")
    seg = t[i:i + 20000]
    seg = seg[:seg.find("</ul>")] if "</ul>" in seg else seg
    out = []
    for li in re.findall(r"<li[^>]*>(.*?)</li>", seg, re.S):
        txt = re.sub(r"<[^>]+>", "", li).strip()
        m = re.search(r",\s*([A-Z.]{1,6})\s*$", txt)
        if m:
            out.append(yahoo_sym(m.group(1)))
    return out


def load_members(refresh: bool) -> dict:
    old = json.loads(MEMBERS.read_text(encoding="utf-8")) if MEMBERS.exists() else {}
    stale = not old or old.get("updated", "") < (datetime.now(TPE) - timedelta(days=7)).strftime("%Y%m%d")
    if not (refresh or stale):
        return old
    new = {"sp500": members_sp500(), "ndx": members_ndx(), "sox": members_sox()}
    mins = {"sp500": 480, "ndx": 95, "sox": 25}
    out = {"updated": datetime.now(TPE).strftime("%Y%m%d")}
    for k, v in new.items():
        if len(v) >= mins[k]:
            out[k] = v
        else:
            print(f"  ⚠ {k} 成分股只抓到 {len(v)} 檔,沿用舊清單 ({len(old.get(k, []))})")
            out[k] = old.get(k, v)
    MEMBERS.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    print(f"✓ 成分股: S&P500 {len(out['sp500'])} / NDX {len(out['ndx'])} / SOX {len(out['sox'])}")
    return out


def spark(symbols: list[str], rng: str = "2y") -> dict[str, tuple[list, list]]:
    """{sym: (timestamps, closes)}"""
    out = {}
    for i in range(0, len(symbols), 20):
        chunk = symbols[i:i + 20]
        b = http("https://query1.finance.yahoo.com/v7/finance/spark?symbols=" + ",".join(chunk)
                 + f"&range={rng}&interval=1d")
        if not b:
            continue
        try:
            for r in json.loads(b)["spark"]["result"]:
                resp = (r.get("response") or [{}])[0]
                ts = resp.get("timestamp") or []
                cl = ((resp.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
                out[r["symbol"]] = (ts, cl)
        except Exception as e:  # noqa: BLE001
            print(f"  ⚠ spark 解析失敗 {chunk[:3]}…: {e}")
        time.sleep(0.6)
    return out


COMMON_EXCLUDE = re.compile(r"warrant|\bright|\bunit|preferred|pfd|depositary share[s]? representing.*preferred|\bnotes?\b|debenture|\bbond|perpetual|subordinated|%", re.I)


def members_all_common() -> list[str]:
    """MMTH 母體: Nasdaq 公布的全美上市普通股 (nasdaqlisted + otherlisted),
    排除 ETF、測試代號、權證、權利、單位、特別股、債券類 (價格 > 2 美元在算寬度時逐日判斷)。"""
    out = []
    for url, sym_col, etf_col, test_col in (
            ("https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt", 0, 6, 3),
            ("https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt", 0, 4, 6)):
        b = http(url, headers={"User-Agent": "curl/8.4.0", "Accept": "*/*"})  # 瀏覽器 UA 會回 406
        if not b:
            continue
        for line in b.decode("utf-8", "replace").splitlines()[1:]:
            f = line.split("|")
            if len(f) <= max(etf_col, test_col) or line.startswith("File Creation"):
                continue
            sym, name = f[sym_col].strip(), f[1]
            if f[etf_col] == "Y" or f[test_col] == "Y" or not sym or COMMON_EXCLUDE.search(name):
                continue
            # 只留證券名稱寫明普通股的 (ADR/存託憑證、SPAC 單位等排除;實測最接近參考站 MMTH)
            if not re.search(r"common stock|common shares", name, re.I):
                continue
            if "$" in sym or (len(sym) == 5 and sym[-1] in "WRU" and sym[:4].isalpha() and "Common" not in name):
                continue
            out.append(yahoo_sym(sym))
    return sorted(set(out))


def breadth_fast(series: dict, members: list[str], keep: int = 70, min_price: float | None = None,
                 fixed_total: int | None = None, need_hist: bool = False) -> dict:
    """{dates, above, total}: 收盤 > 200 日均線 (需 200 個交易日資料) 的檔數。
    min_price: 當天收盤要高於此價才算進母體 (MMTH 用 2 美元);fixed_total: 分母固定 (費半 30 檔)。"""
    per = {}
    for s in members:
        if s in series:
            ts, cl = series[s]
            m = {ny_date(t): c for t, c in zip(ts, cl) if c is not None}
            if m:
                per[s] = m
    all_dates = sorted({d for m in per.values() for d in m})
    if not all_dates:
        return {"dates": [], "above": [], "total": [], "members": len(members)}
    want = all_dates[-keep:]
    above = {d: 0 for d in want}
    total = {d: 0 for d in want}
    wset = set(want)
    for m in per.values():
        ds = sorted(m)
        cs = [m[d] for d in ds]
        pre = [0.0]
        for c in cs:
            pre.append(pre[-1] + c)
        for k, d in enumerate(ds):
            if d not in wset:
                continue
            c = cs[k]
            if min_price is not None and c <= min_price:
                continue
            if need_hist and k < 199:  # 上市不滿 200 個交易日的不進母體
                continue
            total[d] += 1
            if k >= 199 and c > (pre[k + 1] - pre[k - 199]) / 200:
                above[d] += 1
    return {"dates": want, "above": [above[d] for d in want],
            "total": [fixed_total or total[d] for d in want], "members": len(members)}


def ny_date(ts: int) -> str:
    # 美東收盤日 (UTC-5 近似;只取日期)
    return datetime.fromtimestamp(ts, tz=timezone(timedelta(hours=-5))).strftime("%Y%m%d")


def breadth(series: dict[str, tuple[list, list]], members: list[str], keep: int = 70) -> dict:
    """{dates:[...], above:[...], total:[...]}"""
    per = {}
    for s in members:
        if s not in series:
            continue
        ts, cl = series[s]
        per[s] = {ny_date(t): c for t, c in zip(ts, cl) if c is not None}
    all_dates = sorted({d for m in per.values() for d in m})
    res_d, res_a, res_t = [], [], []
    for d in all_dates[-keep:]:
        a = t = 0
        for m in per.values():
            ds = [x for x in m if x <= d]
            if len(ds) < 200 or ds[-1] != d:
                continue
            ds = ds[-200:]
            ma = sum(m[x] for x in ds) / 200
            t += 1
            if m[d] > ma:
                a += 1
        res_d.append(d)
        res_a.append(a)
        res_t.append(t)
    return {"dates": res_d, "above": res_a, "total": res_t, "members": len(members)}


def chart(sym: str, rng: str, interval: str, prepost: bool = False):
    q = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.request.quote(sym)}?range={rng}&interval={interval}"
    if prepost:
        q += "&includePrePost=true"
    b = http(q)
    try:
        r = json.loads(b)["chart"]["result"][0]
    except Exception:  # noqa: BLE001
        return None
    q0 = r["indicators"]["quote"][0]
    return {"meta": r["meta"], "ts": r.get("timestamp") or [], "c": q0.get("close") or []}


def quote_block(sym: str | None) -> dict | None:
    if not sym:
        return None
    c = chart(sym, "5d", "1d")
    if not c:
        return None
    meta = c["meta"]
    closes = [x for x in c["c"] if x is not None]
    price = meta.get("regularMarketPrice") or (closes[-1] if closes else None)
    prev = closes[-2] if len(closes) >= 2 else meta.get("chartPreviousClose")
    t = meta.get("regularMarketTime")
    return {"price": price, "prev": prev,
            "pct": round((price / prev - 1) * 100, 2) if price and prev else None,
            "time": datetime.fromtimestamp(t, tz=TPE).strftime("%m/%d %H:%M") if t else None}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh-members", action="store_true")
    ap.add_argument("--quotes-only", action="store_true", help="只更新報價/分時/期貨,不重算寬度")
    args = ap.parse_args()
    INFO.mkdir(parents=True, exist_ok=True)
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}

    cards = []
    for cd in CARDS:
        intr = chart(cd["index"], "1d", "5m")
        etf_q = quote_block(cd["etf"])
        item = {**{k: cd[k] for k in ("key", "name", "etf")}, "etfQuote": etf_q,
                "index": quote_block(cd["index"]), "fut": quote_block(cd["fut"]),
                "intraday": None}
        if intr and intr["ts"]:
            reg = ((intr["meta"].get("currentTradingPeriod") or {}).get("regular") or {})
            item["intraday"] = {"ts": intr["ts"], "c": [round(x, 2) if x is not None else None for x in intr["c"]],
                                "prev": intr["meta"].get("chartPreviousClose"),
                                "start": reg.get("start"), "end": reg.get("end")}
        cards.append(item)
        time.sleep(0.5)
    print("✓ 指數卡: " + ", ".join(f"{c['etf']} {c['etfQuote']['price'] if c['etfQuote'] else '-'}" for c in cards))

    if args.quotes_only and old.get("breadth"):
        br = old["breadth"]
    else:
        mem = load_members(args.refresh_members)
        common = members_all_common()
        print(f"  全美普通股母體 {len(common)} 檔 (Nasdaq 清單)")
        uni = sorted(set(mem.get("sp500", [])) | set(mem.get("ndx", [])) | set(mem.get("sox", [])) | set(common))
        series = spark(uni)
        print(f"  取得 {len(series)}/{len(uni)} 檔日線")
        br = {"s5th": breadth_fast(series, mem.get("sp500", [])),
              "ndth": breadth_fast(series, mem.get("ndx", [])),
              "soxth": breadth_fast(series, mem.get("sox", []), fixed_total=len(mem.get("sox", [])) or None),
              "mmth": breadth_fast(series, common, min_price=2.0, need_hist=True)}
        for k, v in br.items():
            if v["total"]:
                print(f"  {k}: {v['dates'][-1]} {v['above'][-1]}/{v['total'][-1]}")

    out = {"_meta": {"generatedAt": datetime.now(TPE).isoformat(timespec="seconds"),
                     "note": "MMTH=Nasdaq 全美上市普通股 (排除 ETF/權證/特別股/單位) 且收盤>2 美元;費半分母固定 30"},
           "cards": cards, "breadth": br}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✓ {OUT.name}")
    return 0


if __name__ == "__main__":
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass
    sys.exit(main())
