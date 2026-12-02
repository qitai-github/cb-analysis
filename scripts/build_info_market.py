#!/usr/bin/env python3
"""資訊整合系統｜台股大盤 → data/info/market.json

內容 (每個序列都是 {date: value} 轉成平行陣列):
  dates
  taiex / tpex          加權 / 櫃買指數 [開,高,低,收]       TWSE MI_5MINS_HIST、TPEx indexInfo/inx (月查詢)
  mamt  {T:[],O:[]}      上市 / 上櫃 融資金額 (億元)          TWSE MI_MARGN selectType=MS、TPEx margin/balance summary
  mval  {T:[],O:[]}      Σ(各檔融資餘額張 × 1000 × 收盤) (億元, 含 ETF)  ← build_info_hist 的 ch 分片 agg
  mmth  {T:[[站上,有效檔數]],O:[...]}  一般股收盤 > 200MA 的檔數 / 有完整 200 日資料的檔數 ← hist px 分片

增量: 指數每次重抓最近 2 個月;融資金額只補缺的日期 (每次最多 --margin-max 天,TWSE 有頻率限制)。

用法: python scripts/build_info_market.py [--margin-max 40]
"""
from __future__ import annotations

import argparse
import json
import ssl
import sys
import time
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INFO = ROOT / "data" / "info"
HIST = INFO / "hist"
OUT = INFO / "market.json"
TPE = timezone(timedelta(hours=8))
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}
_CTX = ssl.create_default_context()
_CTX.check_hostname = False
_CTX.verify_mode = ssl.CERT_NONE  # TPEx 憑證缺 SKI (同 FEATURES §13)


def get_json(url: str, tries: int = 3):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=30, context=_CTX) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            if k == tries - 1:
                print(f"  ⚠ {url[:90]}… {e}")
                return None
            time.sleep(3 + 3 * k)


def num(s):
    try:
        return float(str(s).replace(",", ""))
    except (TypeError, ValueError):
        return None


def months_between(a: str, b: str) -> list[str]:
    y, m = int(a[:4]), int(a[4:6])
    out = []
    while f"{y:04d}{m:02d}" <= b[:6]:
        out.append(f"{y:04d}{m:02d}")
        m += 1
        if m > 12:
            y, m = y + 1, 1
    return out


def fetch_taiex(month: str) -> dict:
    j = get_json(f"https://www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_HIST?date={month}01&response=json")
    out = {}
    for row in (j or {}).get("data", []) or []:
        y, mm, dd = row[0].split("/")
        d = f"{int(y) + 1911:04d}{int(mm):02d}{int(dd):02d}"
        out[d] = [num(row[1]), num(row[2]), num(row[3]), num(row[4])]
    return out


def fetch_tpex_index(month: str) -> dict:
    q = urllib.parse.quote(f"{month[:4]}/{month[4:6]}/01")
    j = get_json(f"https://www.tpex.org.tw/www/zh-tw/indexInfo/inx?date={q}&response=json")
    out = {}
    for t in (j or {}).get("tables", []) or []:
        for row in t.get("data", []) or []:
            y, mm, dd = row[0].split("/")
            out[f"{int(y):04d}{int(mm):02d}{int(dd):02d}"] = [num(row[1]), num(row[2]), num(row[3]), num(row[4])]
    return out


def fetch_margin_amt(d: str) -> tuple[float | None, float | None]:
    """(上市融資金額億, 上櫃融資金額億)"""
    t = o = None
    j = get_json(f"https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date={d}&selectType=MS&response=json")
    for tb in (j or {}).get("tables", []) or []:
        for row in tb.get("data", []) or []:
            if "融資金額" in str(row[0]):
                v = num(row[5])
                t = round(v / 1e5, 2) if v else None  # 仟元 → 億
    time.sleep(2)
    q = urllib.parse.quote(f"{d[:4]}/{d[4:6]}/{d[6:]}")
    j = get_json(f"https://www.tpex.org.tw/www/zh-tw/margin/balance?date={q}&response=json")
    for tb in (j or {}).get("tables", []) or []:
        if (tb.get("date") or "").replace("/", "") != f"{int(d[:4]) - 1911}{d[4:]}":
            continue  # 回傳日期不是要的那天 (假日/尚未公布會回最近一日)
        for row in tb.get("summary", []) or []:
            if len(row) > 6 and "融資金" in str(row[1]):
                v = num(row[6])
                o = round(v / 1e5, 2) if v else None
    time.sleep(2)
    return t, o


def fetch_etf_margin_value(d: str) -> float | None:
    """上市 ETF 的 Σ(融資餘額張 × 1000 × 收盤) (億)。Drive 的 MI_MARGN_STOCK 只有個股,
    參考站「收盤價含 ETF」→ 另抓 TWSE MI_MARGN selectType=0099P + MI_INDEX type=0099P (ETF 收盤)"""
    j = get_json(f"https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date={d}&selectType=0099P&response=json")
    bal = {}
    for tb in (j or {}).get("tables", []) or []:
        for row in tb.get("data", []) or []:
            code = str(row[0]).strip()
            if code and code[0].isdigit():
                bal[code] = num(row[6]) or 0
    time.sleep(2)
    if not bal:
        return None
    j = get_json(f"https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date={d}&type=0099P&response=json")
    close = {}
    for tb in (j or {}).get("tables", []) or []:
        f = tb.get("fields") or []
        if "收盤價" not in f:
            continue
        ci = f.index("收盤價")
        for row in tb.get("data", []) or []:
            close[str(row[0]).strip()] = num(row[ci])
    time.sleep(2)
    if not close:
        return None
    return round(sum(b * 1000 * close[c] for c, b in bal.items() if close.get(c)) / 1e8, 2)


# ── 由 hist 分片計算 ───────────────────────────────────────────────────
KEEP_START = "20260803"  # 證交所臺股儀表板 全市場擔保維持率 起始日


def fetch_keep_rate(have: dict, today: str) -> dict:
    """證交所臺股儀表板「全市場擔保維持率」(上市+上櫃、融資+融券整戶,官方)
    API 一次最多回 60 個交易日 → 從今天往回分段抓,直到已有資料或 2026-08-03 起始日。"""
    out = {}
    end = today
    for _ in range(12):
        j = get_json(f"https://www.twse.com.tw/rwd/zh/marginTrading/BFIJ3U_TREND?response=json&days=60&date={end}")
        rows = (j or {}).get("data") or []
        if not rows:
            break
        for r in rows:
            if r.get("keepRate") is not None:
                out[r["date"]] = float(r["keepRate"])
        first = rows[0]["date"]
        if first <= KEEP_START or first in have:
            break
        end = (datetime.strptime(first, "%Y%m%d") - timedelta(days=1)).strftime("%Y%m%d")
        time.sleep(2)
    return out


def load_hist():
    idx = json.loads((HIST / "index.json").read_text(encoding="utf-8"))
    dates, closes, mk, agg = [], {}, {}, {"T": {}, "O": {}}
    for m in idx["months"]:
        px = json.loads((HIST / f"px_{m}.json").read_text(encoding="utf-8"))
        ch = json.loads((HIST / f"ch_{m}.json").read_text(encoding="utf-8"))
        base = len(dates)
        n = len(px["dates"])
        dates.extend(px["dates"])
        for code, rows in px["s"].items():
            arr = closes.setdefault(code, [None] * base)
            arr.extend([None] * (base - len(arr)))
            arr.extend(r[3] if r else None for r in rows)
            mk[code] = px["mk"][code]
        for k in ("T", "O"):
            for d, v in zip(ch["dates"], ch["agg"][k]):
                agg[k][d] = v
        for arr in closes.values():
            arr.extend([None] * (base + n - len(arr)))
    return dates, closes, mk, agg


def calc_mmth(dates, closes, mk) -> dict:
    """{T:{date:[above, total]}, O:{...}} 只算一般股 (4 碼非 00)

    對齊參考站 (2026-12-02 實測 加權 16.2/17.7、櫃買 13.0/15.2 → 本法 16.2/17.7、13.1/15.2):
      - 當天要有成交 (有收盤價)
      - 第一筆收盤距今 ≥ 200 個交易日 (上市滿 200 日)
      - 200 日均線 = 視窗內「有成交日」收盤的平均 (冷門股沒成交的日子不算進分母)
    舊版要求連續 200 日都有收盤 → 冷門上櫃股大量被排除,櫃買 MMTH 低估約 2 個百分點。
    """
    n = len(dates)
    cnt = {"T": [[0, 0] for _ in range(n)], "O": [[0, 0] for _ in range(n)]}
    for code, arr in closes.items():
        if not (len(code) == 4 and code.isdigit() and not code.startswith("00")):
            continue
        k = mk.get(code, "T")
        first = next((j for j, x in enumerate(arr) if x is not None), None)
        if first is None:
            continue
        ps, pc = [0.0], [0]
        for x in arr:
            ps.append(ps[-1] + (x or 0))
            pc.append(pc[-1] + (1 if x is not None else 0))
        for i in range(max(199, first + 199), n):
            c = arr[i]
            m = pc[i + 1] - pc[i - 199]
            if c is None or not m:
                continue
            cnt[k][i][1] += 1
            if c > (ps[i + 1] - ps[i - 199]) / m:
                cnt[k][i][0] += 1
    return {k: {dates[i]: cnt[k][i] for i in range(n) if cnt[k][i][1]} for k in ("T", "O")}


def calc_margin_cost(mamt: dict, keep: int = 70) -> dict:
    """個股融資維持率 (推估) → {"dates":[...], "s":{code:[[維持率%, 平均成本], ...]}}

    官方沒有逐檔融資成本 → 逐日重播:
      買進 B 張以當日收盤計入成本池;賣出 S + 現償 R 依平均成本等比例扣除;
      每日再把張數校正到官方融資餘額 (券資相抵等差異) 而保持平均成本。
      融資金額 = 平均成本 × 張 × 1000 × 60% (融資成數)
    再依市場別把 Σ推估融資金額 校正到官方融資金額 (k = 官方 / 推估),
      維持率 = 收盤 × 張 × 1000 / (推估融資金額 × k) × 100
    """
    idx = json.loads((HIST / "index.json").read_text(encoding="utf-8"))
    pool: dict[str, list] = {}  # code: [lots, cost_total(元)]
    out_dates, out = [], {}
    last_close: dict[str, float] = {}
    n_total = 0
    all_dates = []
    for m in idx["months"]:
        all_dates += json.loads((HIST / f"px_{m}.json").read_text(encoding="utf-8"))["dates"]
    keep_from = all_dates[-keep] if len(all_dates) >= keep else all_dates[0]
    for m in idx["months"]:
        px = json.loads((HIST / f"px_{m}.json").read_text(encoding="utf-8"))
        ch = json.loads((HIST / f"ch_{m}.json").read_text(encoding="utf-8"))
        for i, d in enumerate(px["dates"]):
            n_total += 1
            for code, rows in px["s"].items():
                r = rows[i]
                if r:
                    last_close[code] = r[3]
            if not ch["margin"][i]:
                continue
            est = {"T": 0.0, "O": 0.0}
            for code, rows in ch["s"].items():
                r = rows[i]
                c = last_close.get(code)
                if not r or r[6] is None or not c:
                    continue
                buy, sell, repay, bal = r[3] or 0, r[4] or 0, r[5] or 0, r[6]
                p = pool.get(code)
                if p is None:
                    p = pool[code] = [bal, bal * 1000 * c]  # 起始: 以當日收盤當成本
                else:
                    lots, cost = p
                    avg = cost / lots if lots > 0 else c * 1000
                    lots = max(lots - sell - repay, 0)
                    cost = avg * lots + buy * 1000 * c
                    lots += buy
                    avg2 = cost / lots if lots > 0 else c * 1000
                    p[0], p[1] = bal, avg2 * bal
                if bal > 0:
                    est[px["mk"].get(code, "T")] += p[1] * 0.6
            if d < keep_from:
                continue
            k = {mk: ((mamt[mk].get(d) or 0) * 1e8 / est[mk]) if est[mk] and mamt[mk].get(d) else 1.0
                 for mk in ("T", "O")}
            out_dates.append(d)
            j = len(out_dates) - 1
            for code, (lots, cost) in pool.items():
                c = last_close.get(code)
                if not lots or not c or code not in px["mk"]:
                    continue
                loan = cost * 0.6 * k[px["mk"][code]]
                arr = out.setdefault(code, [None] * j)
                arr.extend([None] * (j - len(arr)))
                arr.append([round(c * lots * 1000 / loan * 100, 1), round(cost / lots / 1000, 2)])
    for arr in out.values():
        arr.extend([None] * (len(out_dates) - len(arr)))
    return {"dates": out_dates, "s": out}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--since", default="20250101")
    ap.add_argument("--margin-max", type=int, default=40, help="每次最多補幾天融資金額")
    ap.add_argument("--margin-days", type=int, default=90, help="融資金額保留/回補最近幾個交易日")
    args = ap.parse_args()

    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}

    def to_map(key, sub=None):
        if not old:
            return {}
        arr = old.get(key) if sub is None else old.get(key, {}).get(sub)
        return {d: v for d, v in zip(old["dates"], arr or []) if v is not None}

    taiex, tpex = to_map("taiex"), to_map("tpex")
    mamt = {"T": to_map("mamt", "T"), "O": to_map("mamt", "O")}
    metf = to_map("metf")
    keep = to_map("keep")

    today = datetime.now(TPE).strftime("%Y%m%d")
    months = months_between(args.since, today)
    refetch = months if not taiex else months[-2:]
    for m in refetch:
        taiex.update(fetch_taiex(m))
        time.sleep(2)
        tpex.update(fetch_tpex_index(m))
        time.sleep(1)
    print(f"✓ 指數: 加權 {len(taiex)} 日 / 櫃買 {len(tpex)} 日 (最新 {max(taiex) if taiex else '-'})")

    dates, closes, mk, agg = load_hist()
    # 融資金額: 只補最近 margin-days 個 (hist 有融資資料的) 交易日
    want = [d for d in dates[-args.margin_days:] if agg["T"].get(d) is not None]
    miss = [d for d in want if d not in mamt["T"] or d not in mamt["O"]]
    miss = miss[-args.margin_max:]
    if miss:
        print(f"  補融資金額 {len(miss)} 天: {miss[0]} ~ {miss[-1]}")
    for d in miss:
        t, o = fetch_margin_amt(d)
        if t:
            mamt["T"][d] = t
        if o:
            mamt["O"][d] = o

    emiss = [d for d in want if d not in metf][-args.margin_max:]
    if emiss:
        print(f"  補 ETF 融資市值 {len(emiss)} 天")
    for d in emiss:
        v = fetch_etf_margin_value(d)
        if v is not None:
            metf[d] = v

    try:
        keep.update(fetch_keep_rate(keep, today))
        print(f"✓ 全市場擔保維持率(官方): {len(keep)} 日 (最新 {max(keep) if keep else '-'})")
    except Exception as e:  # noqa: BLE001
        print(f"  ⚠ 全市場擔保維持率抓取失敗: {e}")

    mmth = calc_mmth(dates, closes, mk)
    print(f"✓ MMTH: 上市 {len(mmth['T'])} 日 / 上櫃 {len(mmth['O'])} 日")

    all_dates = sorted(set(dates) | set(taiex))
    all_dates = [d for d in all_dates if d >= args.since]
    out = {
        "_meta": {"generatedAt": datetime.now(TPE).isoformat(timespec="seconds"),
                  "note": "mval=Σ融資餘額×收盤 (上市=個股+ETF, 上櫃=Drive 檔);融資維持率推估=mval/mamt×100"},
        "dates": all_dates,
        "taiex": [taiex.get(d) for d in all_dates],
        "tpex": [tpex.get(d) for d in all_dates],
        "mamt": {k: [mamt[k].get(d) for d in all_dates] for k in ("T", "O")},
        "mval": {"T": [round(agg["T"][d] + metf[d], 2) if agg["T"].get(d) is not None and d in metf else None for d in all_dates],
                 "O": [agg["O"].get(d) for d in all_dates]},
        "metf": [metf.get(d) for d in all_dates],
        "mmth": {k: [mmth[k].get(d) for d in all_dates] for k in ("T", "O")},
        "keep": [keep.get(d) for d in all_dates],
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    mc = calc_margin_cost(mamt)
    (INFO / "margin_cost.json").write_text(json.dumps(mc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✓ margin_cost.json: {len(mc['dates'])} 日, {len(mc['s'])} 檔"
          + (f" (2330 最新 {mc['s'].get('2330', [None])[-1]})" if mc["s"] else ""))
    last = all_dates[-1]
    i = len(all_dates) - 1
    print(f"✓ market.json 最新 {last}: 加權 {out['taiex'][i]} 融資金額 {out['mamt']['T'][i]} 估值 {out['mval']['T'][i]}")
    return 0


if __name__ == "__main__":
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass
    sys.exit(main())
