# -*- coding: utf-8 -*-
"""可轉債指數 (簡易平均版) — RSta0113 每日檔 → data/cb_index.json

算法 (2026-11 回推外部「可轉債指數歷史波動」圖得出,見 docs/FEATURES.md):
  指數收盤 = 當日全體掛牌 CB「明日參考價」簡單平均
  指數開/高/低 = 每檔 CB 有成交用其開/高/低,沒成交用參考價,再取平均
  高價 CB 佔比 = 參考價 ≥150 / ≥200 / ≥300 的檔數 ÷ 全體檔數 (已驗證與原圖 24/10/2 檔吻合)
  破 100 佔比  = 近 20 個交易日有成交的 CB 中,參考價 < 100 的檔數 ÷ 該集合檔數
  成交量/金額 = 等價 + 議價 合計

JSON 採欄位陣列 (columnar) 省空間:
  {"_meta":{...}, "d":[YYYYMMDD...], "o":[], "h":[], "l":[], "c":[],
   "n":[全體檔數], "nt":[當日成交檔數], "vol":[張], "amt":[億元],
   "p150":[], "p200":[], "p300":[], "b100":[破100檔數], "b100n":[分母],
   "_recent": {"d":[最近 20 日], "codes":[[當日成交代號]...]}}  ← 增量更新用
"""

from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

WINDOW_TRADED = 20          # 破 100 佔比分母:近 N 個交易日有成交
MIN_ROWS = 20               # 少於這個檔數視為空殼/假日檔
COLS = ["o", "h", "l", "c", "n", "nt", "vol", "amt",
        "p150", "p200", "p300", "b100", "b100n"]


def _f(s: str):
    s = (s or "").replace(",", "").strip()
    try:
        return float(s)
    except ValueError:
        return None


def parse_rsta(blob: bytes) -> list[dict]:
    """RSta0113 (cp950) → [{code, close, open, high, low, vol, amt, ref}]
    等價列為主,緊接的議價列 (代號空白) 量/金額併入同一檔。"""
    text = blob.decode("cp950", errors="replace")
    out: list[dict] = []
    cur = None
    for r in csv.reader(io.StringIO(text)):
        if len(r) < 14 or r[0] != "BODY":
            continue
        code = r[1].strip().replace("=", "").replace('"', "")
        if code[:1].isdigit():
            cur = dict(code=code, close=_f(r[4]), open=_f(r[6]),
                       high=_f(r[7]), low=_f(r[8]),
                       vol=_f(r[10]) or 0.0, amt=_f(r[11]) or 0.0,
                       ref=_f(r[13]))
            out.append(cur)
        elif cur is not None and not code:
            cur["vol"] += _f(r[10]) or 0.0
            cur["amt"] += _f(r[11]) or 0.0
    return out


def day_stats(rows: list[dict]) -> dict | None:
    """單日 → 指數 OHLC 與計數 (不含破 100,那個要跨日)。資料太少回 None。"""
    base = [x for x in rows if x["ref"]]
    # 封關/假日檔仍會列出參考價但全無成交 (如 2026-02-12/13) → 以成交檔數判斷
    if len(base) < MIN_ROWS or sum(1 for x in rows if x["close"]) < 5:
        return None
    o = h = l = c = 0.0
    for x in base:
        ref = x["ref"]
        traded = bool(x["close"])
        o += x["open"] if traded and x["open"] else ref
        h += max(x["high"], ref) if traded and x["high"] else ref
        l += min(x["low"], ref) if traded and x["low"] else ref
        c += ref
    n = len(base)
    refs = [x["ref"] for x in base]
    return {
        "o": round(o / n, 2), "h": round(h / n, 2),
        "l": round(l / n, 2), "c": round(c / n, 2),
        "n": n,
        "nt": sum(1 for x in rows if x["close"]),
        "vol": int(sum(x["vol"] for x in rows)),
        "amt": round(sum(x["amt"] for x in rows) / 1e8, 2),
        "p150": sum(r >= 150 for r in refs),
        "p200": sum(r >= 200 for r in refs),
        "p300": sum(r >= 300 for r in refs),
        "_traded": sorted(x["code"] for x in rows if x["close"]),
        "_ref": {x["code"]: x["ref"] for x in base},
    }


def empty() -> dict:
    d = {"_meta": {}, "d": []}
    for k in COLS:
        d[k] = []
    d["_recent"] = {"d": [], "codes": []}
    return d


def load(path: Path) -> dict:
    if path.exists():
        with open(path, "r", encoding="utf-8") as fh:
            return json.load(fh)
    return empty()


def append_day(idx: dict, date: str, rows: list[dict]) -> bool:
    """把一天併進 idx (date 必須 ≥ 既有最後一天;同日則覆蓋)。回傳是否寫入。"""
    st = day_stats(rows)
    if st is None:
        return False
    days = idx["d"]
    if days and date < days[-1]:
        raise ValueError(f"append_day 只能往後加 ({date} < {days[-1]}),請整批重建")
    if days and date == days[-1]:            # 同日重跑 → 先移除
        for k in ["d", *COLS]:
            idx[k].pop()
        rc = idx["_recent"]
        if rc["d"] and rc["d"][-1] == date:
            rc["d"].pop()
            rc["codes"].pop()

    rc = idx["_recent"]
    rc["d"].append(date)
    rc["codes"].append(st["_traded"])
    rc["d"] = rc["d"][-WINDOW_TRADED:]
    rc["codes"] = rc["codes"][-WINDOW_TRADED:]
    active = set().union(*map(set, rc["codes"]))
    refs = st["_ref"]
    pool = [refs[c] for c in active if c in refs]
    st["b100"] = sum(r < 100 for r in pool)
    st["b100n"] = len(pool)

    idx["d"].append(date)
    for k in COLS:
        idx[k].append(st[k])
    return True


def save(idx: dict, path: Path, *, source: str) -> None:
    tz = timezone(timedelta(hours=8))
    idx["_meta"] = {
        "updated": datetime.now(tz).strftime("%Y-%m-%d %H:%M"),
        "source": source,
        "method": "簡單平均:全體掛牌 CB 明日參考價平均",
        "first": idx["d"][0] if idx["d"] else None,
        "last": idx["d"][-1] if idx["d"] else None,
        "days": len(idx["d"]),
        "window_traded": WINDOW_TRADED,
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(idx, fh, ensure_ascii=False, separators=(",", ":"))
