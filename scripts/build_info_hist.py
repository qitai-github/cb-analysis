#!/usr/bin/env python3
"""資訊整合系統｜全市場每日資料 → data/info/hist/{px,ch}_YYYYMM.json (月分片)

為什麼月分片: 全市場 (~1950 檔個股) 歷史只在 Drive 每日原始 CSV。把它拼成「每月一檔」後:
  - 已結束的月份不再變動 → git diff 只動當月那檔,瀏覽器也能長期快取舊月份
  - 前端要幾個月就抓幾個月 (頁面預設 3 個月;技術面篩選/K 線才抓到 13+ 個月)
  - 這些分片本身就是資料庫: 每日增量只下載「分片裡還沒有」或「法人/融資當時還沒公布」的交易日

來源 (Drive, Service Account,與 build_universe / build_sector_flow 相同):
  STOCK_PRICE_TWSE/TPEX   TWSE-Daily-YYYYMMDD.csv / TPEx-EW-YYYYMMDD.csv   價量
  STOCK_INST_TWSE/TPEX    TWSE_T86_YYYYMMDD.csv / TPEx_T86_YYYYMMDD.csv     三大法人
  MARGIN_TWSE/TPEX        MI_MARGN_STOCK_YYYYMMDD.csv / RSTA3106_YYYYMMDD.csv 融資融券 (~21:00 才有)

輸出格式 (rows 與 dates 對齊;該日無資料 = null):
  px_YYYYMM.json  {"m":"202611","dates":[...],"names":{code:name},"mk":{code:"T"|"O"},
                   "s":{code:[[開,高,低,收,量(張),成交金額(萬元)], ...]}}
  ch_YYYYMM.json  {"m":"202611","dates":[...],"inst":[bool..],"margin":[bool..],
                   "agg":{"T":[Σ融資餘額張×1000×收盤 (含 ETF)...],"O":[...]},
                   "s":{code:[[外資,投信,自營 (張), 資買,資賣,現償,資餘,券餘 (張)], ...]}}
  法人金額 (億) = 張 × 1000 × 收盤 / 1e8 (與 build_sector_flow 同一近似法)

個股範圍: 4 碼純數字、非 00 開頭 (排除 ETF/權證/TDR) + 產業分類表內的所有代號。

用法:
  python scripts/build_info_hist.py                    # 增量 (每日)
  python scripts/build_info_hist.py --since 20250101   # 首次全量回補
  python scripts/build_info_hist.py --redo 20261201    # 強制重抓某日
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_universe as bu  # noqa: E402  Drive 列檔/下載/憑證沿用
from parsers import margin_trading, stock_inst, stock_price  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
HIST = ROOT / "data" / "info" / "hist"
INDUSTRY = ROOT / "data" / "info" / "industry.json"
MIN_ROWS = {"TWSE": 800, "TPEX": 500}      # 假日/抓取失敗的空殼價量檔
MIN_INST = {"TWSE": 500, "TPEX": 300}
MIN_MARGIN = {"TWSE": 500, "TPEX": 300}
RECHECK_DAYS = 6                             # 最近幾個交易日若缺法人/融資 → 重試

FILE_RE = {
    "PX_TWSE": re.compile(r"TWSE-Daily-(\d{8})\.csv$", re.I),
    "PX_TPEX": re.compile(r"TPEx-EW-(\d{8})\.csv$", re.I),
    "IN_TWSE": re.compile(r"TWSE_T86_(\d{8})\.csv$", re.I),
    "IN_TPEX": re.compile(r"TPEx_T86_(\d{8})\.csv$", re.I),
    "MG_TWSE": re.compile(r"MI_MARGN_STOCK_(\d{8})\.csv$", re.I),
    "MG_TPEX": re.compile(r"RSTA3106_(\d{8})\.csv$", re.I),
}
FOLDER_KEY = {"PX_TWSE": "STOCK_PRICE_TWSE", "PX_TPEX": "STOCK_PRICE_TPEX",
              "IN_TWSE": "STOCK_INST_TWSE", "IN_TPEX": "STOCK_INST_TPEX",
              "MG_TWSE": "MARGIN_TWSE", "MG_TPEX": "MARGIN_TPEX"}


def is_stock(code: str, extra: set[str]) -> bool:
    return code in extra or (len(code) == 4 and code.isdigit() and not code.startswith("00"))


def drive_index() -> dict[str, dict[str, str]]:
    """{kind: {YYYYMMDD: file_id}}"""
    fid = bu.folder_ids()
    try:
        extra = json.loads(os.environ.get("DRIVE_FOLDERS", "") or "{}")
    except json.JSONDecodeError:
        extra = {}
    out = {}
    for kind, key in FOLDER_KEY.items():
        folder = fid.get(key) or extra.get(key)
        if not folder:
            print(f"⚠ 沒有 {key} 資料夾設定,略過 {kind}")
            out[kind] = {}
            continue
        out[kind] = {m.group(1): f["id"] for f in bu.list_folder(folder) if (m := FILE_RE[kind].search(f["name"]))}
        print(f"  {key}: {len(out[kind])} 檔", flush=True)
    return out


def _r(x, nd=2):
    if x is None:
        return None
    x = round(float(x), nd)
    return int(x) if x == int(x) else x


def load_day(d: str, idx: dict, extra: set[str]) -> dict | None:
    """一個交易日 → {"px":{code:row}, "ch":{code:row}, "inst":bool, "margin":bool, "agg":{T,O}}
    價量檔缺/空殼 → None (視為非交易日)。"""
    px, names, mk, close_all = {}, {}, {}, {}
    for m, kind in (("TWSE", "PX_TWSE"), ("TPEX", "PX_TPEX")):
        fid = idx[kind].get(d)
        if not fid:
            return None
        res = stock_price.parse(bu.download_bytes(fid), market=m, trade_date=d)
        if len(res.db_rows) < MIN_ROWS[m]:
            return None
        for r in res.db_rows:
            code = r["stock_id"]
            c = r["close_price"]
            if c:
                close_all[code] = (c, m)
            if not is_stock(code, extra):
                continue
            names[code] = r["stock_name"]
            mk[code] = "T" if m == "TWSE" else "O"
            if not c:
                px[code] = None  # 停牌/無成交 (前端 forward-fill)
                continue
            vol = r["volume_lots"] if r.get("volume_lots") is not None else round((r["volume_shares"] or 0) / 1000)
            amt = round((r["turnover"] or 0) / 1e4)
            px[code] = [_r(r["open_price"] or c), _r(r["high_price"] or c), _r(r["low_price"] or c), _r(c),
                        int(vol or 0), int(amt)]

    ch: dict[str, list] = {}
    inst_ok = margin_ok = True
    for m, kind in (("TWSE", "IN_TWSE"), ("TPEX", "IN_TPEX")):
        fid = idx[kind].get(d)
        rows = stock_inst.parse(bu.download_bytes(fid), market=m, trade_date=d).db_rows if fid else []
        if len(rows) < MIN_INST[m]:
            inst_ok = False
            continue
        for r in rows:
            code = r["stock_id"]
            if code not in names:
                continue
            row = ch.setdefault(code, [None] * 8)
            row[0] = round((r["foreign_net"] or 0) / 1000, 3)  # 股數/1000 (保留到股: 參考站法人金額用股數×收盤)
            row[1] = round((r["investment_net"] or 0) / 1000, 3)
            row[2] = round((r["dealer_net"] or 0) / 1000, 3)

    agg = {"T": 0.0, "O": 0.0}
    for m, kind in (("TWSE", "MG_TWSE"), ("TPEX", "MG_TPEX")):
        fid = idx[kind].get(d)
        rows = []
        if fid:
            try:
                rows = margin_trading.parse(bu.download_bytes(fid), market=m, trade_date=d).db_rows
            except ValueError as e:  # header 日期不符 (服務 hiccup)
                print(f"  ⚠ {d} {m} 融資檔: {e}")
        if len(rows) < MIN_MARGIN[m]:
            margin_ok = False
            continue
        key = "T" if m == "TWSE" else "O"
        for r in rows:
            code = r["stock_id"]
            bal = r["margin_balance"] or 0
            if code in close_all and bal:
                agg[key] += bal * 1000 * close_all[code][0]
            if code not in names:
                continue
            row = ch.setdefault(code, [None] * 8)
            row[3] = r["margin_buy"]
            row[4] = r["margin_sell"]
            row[5] = r["margin_cash_repay"]
            row[6] = r["margin_balance"]
            row[7] = r["short_balance"]
    return {"px": px, "ch": ch, "names": names, "mk": mk, "inst": inst_ok, "margin": margin_ok,
            "agg": {k: (round(v / 1e8, 2) if margin_ok else None) for k, v in agg.items()}}


# ── 分片讀寫 ──────────────────────────────────────────────────────────
def shard_path(kind: str, month: str) -> Path:
    return HIST / f"{kind}_{month}.json"


def read_shards() -> dict[str, dict]:
    """{month: {"px":{...}, "ch":{...}}}"""
    out = {}
    for p in sorted(HIST.glob("px_*.json")):
        m = p.stem.split("_")[1]
        px = json.loads(p.read_text(encoding="utf-8"))
        cp = shard_path("ch", m)
        ch = json.loads(cp.read_text(encoding="utf-8")) if cp.exists() else None
        out[m] = {"px": px, "ch": ch}
    return out


def shard_to_days(month: str, sh: dict) -> dict[str, dict]:
    """月分片 → {date: day dict} (與 load_day 同結構),方便增量合併後重寫。"""
    px, ch = sh["px"], sh["ch"]
    days = {}
    for i, d in enumerate(px["dates"]):
        days[d] = {"px": {c: rows[i] for c, rows in px["s"].items() if i < len(rows) and (rows[i] is not None or c in px["names"])},
                   "ch": {}, "names": px["names"], "mk": px["mk"],
                   "inst": True, "margin": True, "agg": {"T": None, "O": None}}
        if ch and d in ch["dates"]:
            j = ch["dates"].index(d)
            days[d]["ch"] = {c: rows[j] for c, rows in ch["s"].items() if j < len(rows) and rows[j] is not None}
            days[d]["inst"] = ch["inst"][j]
            days[d]["margin"] = ch["margin"][j]
            days[d]["agg"] = {k: ch["agg"][k][j] for k in ("T", "O")}
    return days


def write_month(month: str, days: dict[str, dict]) -> None:
    dates = sorted(days)
    names, mk = {}, {}
    for d in dates:
        names.update(days[d]["names"])
        mk.update(days[d]["mk"])
    codes = sorted(names)
    px_s, ch_s = {}, {}
    for c in codes:
        rows = [days[d]["px"].get(c) for d in dates]
        if any(r is not None for r in rows):
            px_s[c] = rows
        crow = [days[d]["ch"].get(c) for d in dates]
        if any(r is not None for r in crow):
            ch_s[c] = crow
    px = {"m": month, "dates": dates, "names": {c: names[c] for c in px_s}, "mk": {c: mk[c] for c in px_s}, "s": px_s}
    ch = {"m": month, "dates": dates, "inst": [days[d]["inst"] for d in dates],
          "margin": [days[d]["margin"] for d in dates],
          "agg": {k: [days[d]["agg"][k] for d in dates] for k in ("T", "O")}, "s": ch_s}
    HIST.mkdir(parents=True, exist_ok=True)
    for kind, obj in (("px", px), ("ch", ch)):
        shard_path(kind, month).write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def write_index() -> None:
    months = sorted(p.stem.split("_")[1] for p in HIST.glob("px_*.json"))
    last = json.loads(shard_path("px", months[-1]).read_text(encoding="utf-8")) if months else None
    ch_last = json.loads(shard_path("ch", months[-1]).read_text(encoding="utf-8")) if months else None
    idx = {"months": months, "lastDate": last["dates"][-1] if last else None,
           "instDate": next((d for d, ok in zip(reversed(ch_last["dates"]), reversed(ch_last["inst"])) if ok), None) if ch_last else None,
           "marginDate": next((d for d, ok in zip(reversed(ch_last["dates"]), reversed(ch_last["margin"])) if ok), None) if ch_last else None}
    (HIST / "index.json").write_text(json.dumps(idx, ensure_ascii=False), encoding="utf-8")
    print(f"✓ index: {len(months)} 個月, 最新 {idx['lastDate']} (法人 {idx['instDate']} / 融資 {idx['marginDate']})")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--since", default="", help="YYYYMMDD,全量回補起日 (預設只做增量)")
    ap.add_argument("--redo", default="", help="逗號分隔 YYYYMMDD,強制重抓")
    ap.add_argument("--redo-all", action="store_true", help="既有分片全部重抓 (改欄位精度時用)")
    ap.add_argument("--workers", type=int, default=8)
    args = ap.parse_args()
    bu.load_env()

    extra = set()
    if INDUSTRY.exists():
        extra = set(json.loads(INDUSTRY.read_text(encoding="utf-8"))["stocks"])

    shards = read_shards()
    have: dict[str, dict] = {}
    for m, sh in shards.items():
        have.update(shard_to_days(m, sh))

    idx = drive_index()
    avail = sorted(set(idx["PX_TWSE"]) & set(idx["PX_TPEX"]))
    since = args.since or (min(have) if have else "")
    if not since:
        raise SystemExit("沒有既有分片,首次請加 --since YYYYMMDD")
    redo = {d for d in args.redo.split(",") if d}
    if args.redo_all:
        redo |= set(have)
    recent = sorted(have)[-RECHECK_DAYS:]
    todo = [d for d in avail if d >= since and (d not in have or d in redo
            or (d in recent and not (have[d]["inst"] and have[d]["margin"])))]
    if not todo:
        print(f"沒有要更新的交易日 (最新 {max(have) if have else '-'})")
        write_index()
        return 0
    print(f"要處理 {len(todo)} 個交易日: {todo[0]} ~ {todo[-1]}", flush=True)

    done = 0

    def job(d):
        try:
            return d, load_day(d, idx, extra)
        except Exception as e:  # noqa: BLE001
            print(f"  ✗ {d}: {e}", flush=True)
            return d, "ERR"

    touched = set()
    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        for d, day in ex.map(job, todo):
            done += 1
            if day == "ERR":
                continue
            if day is None:
                have.pop(d, None)  # 空殼/非交易日
            else:
                have[d] = day
            touched.add(d[:6])
            if done % 20 == 0:
                print(f"  {done}/{len(todo)} ({d})", flush=True)
    for m in sorted(touched):
        days = {d: v for d, v in have.items() if d[:6] == m}
        if days:
            write_month(m, days)
            print(f"  寫入 {m}: {len(days)} 日", flush=True)
    write_index()
    return 0


if __name__ == "__main__":
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass
    sys.exit(main())
