#!/usr/bin/env python3
"""資訊整合系統｜全市場財報 + 月營收 → data/info/fundamentals.json / data/info/revenue.json

來源: 公開資訊觀測站 (mopsov.twse.com.tw) 彙總報表,一次一整個市場、一季
  ajax_t163sb04  綜合損益表   (損益/現金流是「年初至該季累計」,單季要自己相減)
  ajax_t163sb05  資產負債表   (季底時點)
  ajax_t163sb20  現金流量表   (累計)
  nas/t21/{sii,otc}/t21sc03_{民國年}_{月}_0.html  每月營業收入彙總 (當月營收,仟元)
⚠ 每個彙總查詢要 1~3 分鐘才傳完 (伺服器慢),timeout 要放寬;一律單執行緒 + 間隔,不要狂打。

fundamentals.json:
  {"q":["2020Q1",...], "f":[欄位...], "s":{code:[[值...] or null, ...]}}   單位: 仟元 (eps 元)
  欄位 (累計值 = 原始申報數字;前端換算單季):
    rev 營收  cost 營業成本  gp 毛利  opex 營業費用  op 營業利益  ni 本期淨利  nip 歸屬母公司淨利  eps
    ca 流動資產  nca 非流動資產  ta 資產總計  cl 流動負債  ncl 非流動負債  tl 負債總計  te 權益總計  tep 母公司權益  cap 股本
    ocf 營業現金流  icf 投資現金流  fcf 籌資現金流
  資本支出、合約負債: 彙總報表沒有,目前為 null (前端顯示「—」)。
revenue.json:
  {"m":["2023-01",...], "s":{code:[當月營收(仟元) or null,...]}}

增量: 既有輸出就是資料庫;每次只重抓「最近 --recent 季」與「最近 --recent-months 個月」。
本機另有原始快取 scripts/cache/info/mops/ (gitignore),--since 全量回補可中斷續跑。

用法:
  python scripts/build_info_fundamentals.py --since 2020 --months-since 2023-01   # 首次 (數小時)
  python scripts/build_info_fundamentals.py                                        # 例行增量
  python scripts/build_info_fundamentals.py --revenue-only
"""
from __future__ import annotations

import argparse
import json
import re
import ssl
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INFO = ROOT / "data" / "info"
OUT_F = INFO / "fundamentals.json"
OUT_R = INFO / "revenue.json"
CACHE = Path(__file__).resolve().parent / "cache" / "info" / "mops"
TPE = timezone(timedelta(hours=8))
BASE = "https://mopsov.twse.com.tw"
_CTX = ssl.create_default_context()
# mopsov 部分後端只支援舊 cipher → OpenSSL 3 預設會 SSLV3_ALERT_HANDSHAKE_FAILURE (實測預設 0/6、放寬 6/6)
_CTX.set_ciphers("DEFAULT:@SECLEVEL=1")
_CTX.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0x4)

FIELDS = ["rev", "cost", "gp", "opex", "op", "ni", "nip", "eps",
          "ca", "nca", "ta", "cl", "ncl", "tl", "te", "tep", "cap",
          "ocf", "icf", "fcf"]
# 欄位 → 候選表頭 (依產業格式不同;第一個找到的為準)
CAND = {
    "rev": ["營業收入", "收益", "淨收益", "收入"],
    "cost": ["營業成本"],
    "gp": ["營業毛利（毛損）淨額", "營業毛利（毛損）"],
    "opex": ["營業費用", "支出及費用"],
    "op": ["營業利益（損失）", "營業利益"],
    "ni": ["本期淨利（淨損）", "本期稅後淨利（淨損）"],
    "nip": ["淨利（淨損）歸屬於母公司業主", "淨利（損）歸屬於母公司業主"],
    "eps": ["基本每股盈餘（元）"],
    "ca": ["流動資產"], "nca": ["非流動資產"], "ta": ["資產總計", "資產總額"],
    "cl": ["流動負債"], "ncl": ["非流動負債"], "tl": ["負債總計", "負債總額"],
    "te": ["權益總計", "權益總額"], "tep": ["歸屬於母公司業主權益合計", "歸屬於母公司業主之權益合計"],
    "cap": ["股本"],
    "ocf": ["營業活動之淨現金流入（流出）"], "icf": ["投資活動之淨現金流入（流出）"],
    "fcf": ["籌資活動之淨現金流入（流出）"],
}
MIN_FULL = {"sii": 850, "otc": 650}  # 一季完整的家數下限 (2021~2026 上市 ~950-1080、上櫃 ~780-830)
REPORTS = {"is": "t163sb04", "bs": "t163sb05", "cf": "t163sb20"}
REP_FIELDS = {"is": ["rev", "cost", "gp", "opex", "op", "ni", "nip", "eps"],
              "bs": ["ca", "nca", "ta", "cl", "ncl", "tl", "te", "tep", "cap"],
              "cf": ["ocf", "icf", "fcf"]}


def http(url: str, data: dict | None = None, timeout: int = 400, tries: int = 5) -> str | None:
    body = urllib.parse.urlencode(data).encode() if data else None
    for k in range(tries):
        try:
            req = urllib.request.Request(url, data=body, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=timeout, context=_CTX) as r:
                raw = r.read()
            for enc in ("utf-8", "cp950"):
                try:
                    return raw.decode(enc)
                except UnicodeDecodeError:
                    pass
            return raw.decode("utf-8", "replace")
        except Exception as e:  # noqa: BLE001
            print(f"  ⚠ {url.rsplit('/', 1)[-1]} {data or ''} 第 {k + 1} 次失敗: {e}", flush=True)
            time.sleep(20 * (k + 1))
    return None


def num(s: str):
    s = s.replace(",", "").replace("&nbsp;", "").strip()
    if s in ("", "--", "-", "N/A"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def parse_tables(html: str) -> list[tuple[list[str], list[list[str]]]]:
    """→ [(headers, rows)];MOPS 最後一張表常沒有 </table>,所以用 <table 切段"""
    out = []
    for seg in re.split(r"<table", html)[1:]:
        rows = re.findall(r"<tr[^>]*>(.*?)(?=<tr|</table>|$)", seg, re.S)
        parsed = []
        for r in rows:
            cells = [re.sub(r"<[^>]+>", "", c).replace("&nbsp;", "").strip()
                     for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", r, re.S)]
            if cells:
                parsed.append(cells)
        if not parsed or not parsed[0] or not parsed[0][0].startswith("公司"):
            continue
        heads = [h.replace(" ", "") for h in parsed[0]]
        out.append((heads, [p for p in parsed[1:] if p and re.fullmatch(r"\d{4}[A-Z]?", p[0])]))
    return out


def fetch_report(rep: str, market: str, year: int, season: int) -> dict | None:
    """→ {code: {field: value}};有快取讀快取"""
    CACHE.mkdir(parents=True, exist_ok=True)
    cp = CACHE / f"{rep}_{market}_{year}Q{season}.json"
    full = MIN_FULL[market]
    if cp.exists():
        cached = json.loads(cp.read_text(encoding="utf-8"))
        if len(cached) >= full:
            return cached
        print(f"  ⚠ 快取 {cp.name} 只有 {len(cached)} 家 (傳輸被截斷),重抓", flush=True)
    html = http(f"{BASE}/mops/web/ajax_{REPORTS[rep]}",
                {"encodeURIComponent": 1, "step": 1, "firstin": 1, "off": 1, "isQuery": "Y",
                 "TYPEK": market, "year": year - 1911, "season": f"{season:02d}"})
    if html is None:
        return None
    if "查無" in html and "公司代號" not in html:
        return {}
    if "查詢過於頻繁" in html or "FOR SECURITY" in html.upper():
        print("  ⚠ MOPS 要求降速,稍後再跑")
        return None
    res: dict[str, dict] = {}
    for heads, rows in parse_tables(html):
        col = {}
        for f in REP_FIELDS[rep]:
            for c in CAND[f]:
                if c in heads:
                    col[f] = heads.index(c)
                    break
        bank = "利息淨收益" in heads
        for r in rows:
            v = {f: (num(r[i]) if i < len(r) else None) for f, i in col.items()}
            if rep == "is" and bank and v.get("rev") is None:
                a = num(r[heads.index("利息淨收益")])
                b = num(r[heads.index("利息以外淨損益")]) if "利息以外淨損益" in heads else 0
                v["rev"] = (a or 0) + (b or 0) if a is not None else None
            res[r[0]] = v
    if len(res) < 50:
        print(f"  ⚠ {rep} {market} {year}Q{season} 只解析到 {len(res)} 家 (可能尚未公布),不快取")
        return res
    if len(res) < full:
        print(f"  ⚠ {rep} {market} {year}Q{season} 只有 {len(res)} 家 (< {full},可能傳輸被截斷),不快取", flush=True)
        return res
    # 已過申報期限的季才快取 (當季可能還有公司陸續公布)
    deadline = {1: (5, 31), 2: (8, 31), 3: (11, 30), 4: (4, 5)}[season]
    dy = year + (1 if season == 4 else 0)
    if datetime.now(TPE).date() > datetime(dy, *deadline).date() + timedelta(days=10):
        cp.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return res


def latest_season(now: datetime) -> tuple[int, int]:
    """依日期推算「至少已開始公布」的最新一季"""
    y, m, d = now.year, now.month, now.day
    if (m, d) >= (11, 1):
        return y, 3
    if (m, d) >= (8, 1):
        return y, 2
    if (m, d) >= (5, 1):
        return y, 1
    if (m, d) >= (3, 1):
        return y - 1, 4
    return y - 1, 3


def seasons_from(y0: int, last: tuple[int, int]) -> list[tuple[int, int]]:
    out = []
    y, s = y0, 1
    while (y, s) <= last:
        out.append((y, s))
        s += 1
        if s > 4:
            y, s = y + 1, 1
    return out


def run_fundamentals(args) -> None:
    now = datetime.now(TPE)
    last = latest_season(now)
    old = json.loads(OUT_F.read_text(encoding="utf-8")) if OUT_F.exists() else None
    db: dict[str, dict[str, list]] = {}
    if old:
        for code, rows in old["s"].items():
            for q, r in zip(old["q"], rows):
                if r is not None:
                    db.setdefault(q, {})[code] = r
    if args.since:
        todo = seasons_from(int(args.since), last)
        if args.until:
            todo = [t for t in todo if t[0] <= int(args.until)]
    else:
        todo = seasons_from(last[0] - 1, last)[-args.recent:]
        if db:  # 補洞: 資料庫範圍內缺的季
            first = min(db)
            holes = [t for t in seasons_from(int(first[:4]), last) if f"{t[0]}Q{t[1]}" not in db and f"{t[0]}Q{t[1]}" >= first]
            todo = sorted(set(todo) | set(holes))
    print(f"財報: {len(todo)} 季 {todo[0]}~{todo[-1]}", flush=True)
    for y, s in todo:
        q = f"{y}Q{s}"
        merged: dict[str, dict] = {}
        ok = True
        for rep in ("is", "bs", "cf"):
            for mk in ("sii", "otc"):
                t0 = time.time()
                r = fetch_report(rep, mk, y, s)
                if r is None:
                    ok = False
                    continue
                for code, v in r.items():
                    merged.setdefault(code, {}).update(v)
                print(f"  {q} {rep} {mk}: {len(r)} 家 ({time.time() - t0:.0f}s)", flush=True)
                time.sleep(args.sleep)
        if merged:
            db[q] = {**db.get(q, {}), **{c: [v.get(f) for f in FIELDS] for c, v in merged.items()}}
        if not ok:
            print(f"  ⚠ {q} 部分報表沒抓到,保留舊值")
        save_fundamentals(db)


def save_fundamentals(db: dict) -> None:
    # 讀回磁碟上的版本併入 (允許兩個回補程序分段平行跑)
    if OUT_F.exists():
        cur = json.loads(OUT_F.read_text(encoding="utf-8"))
        for code, rows in cur["s"].items():
            for q, r in zip(cur["q"], rows):
                if r is not None and code not in db.get(q, {}):
                    db.setdefault(q, {})[code] = r
    qs = sorted(db)
    codes = sorted({c for q in qs for c in db[q]})
    s = {c: [db[q].get(c) for q in qs] for c in codes}
    INFO.mkdir(parents=True, exist_ok=True)
    OUT_F.write_text(json.dumps({"q": qs, "f": FIELDS, "s": s}, ensure_ascii=False, separators=(",", ":")),
                     encoding="utf-8")
    print(f"✓ fundamentals.json: {len(qs)} 季, {len(codes)} 家", flush=True)


# ── 月營收 ────────────────────────────────────────────────────────────
def fetch_revenue_month(mk: str, y: int, m: int) -> dict[str, float]:
    html = http(f"{BASE}/nas/t21/{mk}/t21sc03_{y - 1911}_{m}_0.html", timeout=120)
    out = {}
    if not html:
        return out
    for row in re.findall(r"<tr[^>]*>(.*?)</tr>", html, re.S):
        cells = [re.sub(r"<[^>]+>", "", c).replace("&nbsp;", "").strip()
                 for c in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)]
        if len(cells) >= 3 and re.fullmatch(r"\d{4}[A-Z]?", cells[0]):
            v = num(cells[2])
            if v is not None:
                out[cells[0]] = v
    return out


def run_revenue(args) -> None:
    now = datetime.now(TPE)
    old = json.loads(OUT_R.read_text(encoding="utf-8")) if OUT_R.exists() else None
    db: dict[str, dict] = {}
    if old:
        for code, rows in old["s"].items():
            for mm, v in zip(old["m"], rows):
                if v is not None:
                    db.setdefault(mm, {})[code] = v
    # 上個月 (當月營收下個月 10 日前公布)
    y, m = now.year, now.month - 1
    if m == 0:
        y, m = y - 1, 12
    months = []
    if args.months_since:
        yy, mo = map(int, args.months_since.split("-"))
        while (yy, mo) <= (y, m):
            months.append((yy, mo))
            mo += 1
            if mo > 12:
                yy, mo = yy + 1, 1
    else:
        for k in range(args.recent_months):
            yy, mo = y, m - k
            while mo <= 0:
                yy, mo = yy - 1, mo + 12
            months.append((yy, mo))
        # 補洞: 既有資料庫範圍內缺的月份 (MOPS 偶發 SSL 拒絕連線會留下空月)
        if db:
            yy, mo = map(int, min(db).split("-"))
            while (yy, mo) <= (y, m):
                # 整月缺、或只有一個市場 (上市+上櫃完整約 1,780~1,870 家;單一市場 ~860~1,000) 都要補
                if len(db.get(f"{yy}-{mo:02d}", {})) < 1500 and (yy, mo) not in months:
                    months.append((yy, mo))
                mo += 1
                if mo > 12:
                    yy, mo = yy + 1, 1
    for yy, mo in sorted(months):
        key = f"{yy}-{mo:02d}"
        got = {}
        for mk in ("sii", "otc"):
            r = fetch_revenue_month(mk, yy, mo)
            if not r:
                print(f"  ⚠ 營收 {key} {mk} 抓取失敗 (下次例行執行會再補)", flush=True)
            got.update(r)
            time.sleep(2)
        # 合併而非覆蓋: 某個市場這次失敗時保留舊資料
        if got:
            db.setdefault(key, {}).update(got)
        print(f"  營收 {key}: 本次 {len(got)} 家 → 共 {len(db.get(key, {}))} 家", flush=True)
    ms = sorted(db)
    codes = sorted({c for k in ms for c in db[k]})
    OUT_R.write_text(json.dumps({"m": ms, "s": {c: [db[k].get(c) for k in ms] for c in codes}},
                                ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✓ revenue.json: {len(ms)} 個月, {len(codes)} 家")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--since", default="", help="財報全量回補起始年 (例 2020)")
    ap.add_argument("--until", default="", help="回補結束年 (含)")
    ap.add_argument("--recent", type=int, default=2, help="增量時重抓最近幾季")
    ap.add_argument("--months-since", default="", help="月營收全量回補起月 YYYY-MM")
    ap.add_argument("--recent-months", type=int, default=2)
    ap.add_argument("--sleep", type=float, default=5)
    ap.add_argument("--revenue-only", action="store_true")
    ap.add_argument("--fin-only", action="store_true")
    args = ap.parse_args()
    if not args.fin_only:
        run_revenue(args)
    if not args.revenue_only:
        run_fundamentals(args)
    return 0


if __name__ == "__main__":
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass
    sys.exit(main())
