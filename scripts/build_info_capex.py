#!/usr/bin/env python3
"""資訊整合系統｜資本支出 + 合約負債 → data/info/capex.json

MOPS 彙總報表沒有這兩項;全市場 XBRL zip 下載太慢 (~30KB/s)。改用 FinMind 逐檔:
  TaiwanStockCashFlowsStatement  type=PropertyAndPlantAndEquipment   取得不動產廠房及設備 (年初累計,負值,元)
  TaiwanStockBalanceSheet        type=CurrentContractLiabilities (+ NoncurrentContractLiabilities)  季底
已驗證累計口徑與 MOPS 一致 (2330 2026Q1 營業現金流兩邊相同)。

capex.json: {"q":["2020Q1",...], "s":{code:[[資本支出累計(仟元,正值), 合約負債(仟元)] or null, ...]}}
前端併進 fundamentals: 資本支出 % = 單季資本支出 ÷ 單季營收;合約負債佔營收 = 合約負債 ÷ 單季營收。

FinMind 匿名額度約 300 次/小時 → 預設每次請求間隔 12 秒;遇到額度用完 (HTTP 402/429 或 msg 提示) 就存檔結束,
下次從「最舊/缺最新一季」的股票接著抓 (可中斷續跑)。有 FINMIND_TOKEN 環境變數會帶上 (額度較高)。

用法:
  python scripts/build_info_capex.py --max 3000          # 本機首次 (約 10 小時,可中斷)
  python scripts/build_info_capex.py --max 200           # 例行 (GitHub Actions 每天輪一批)
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "info" / "capex.json"
INDUSTRY = ROOT / "data" / "info" / "industry.json"
TPE = timezone(timedelta(hours=8))
API = "https://api.finmindtrade.com/api/v4/data"
START = "2020-01-01"


class Quota(Exception):
    pass


def get(dataset: str, code: str) -> list[dict]:
    url = f"{API}?dataset={dataset}&data_id={code}&start_date={START}"
    tok = os.environ.get("FINMIND_TOKEN", "").strip()
    headers = {"User-Agent": "info-system/1.0"}
    if tok:
        headers["Authorization"] = f"Bearer {tok}"
    for k in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60) as r:
                j = json.loads(r.read().decode("utf-8"))
            if j.get("status") not in (200, None) or "limit" in str(j.get("msg", "")).lower():
                raise Quota(j.get("msg"))
            return j.get("data", [])
        except urllib.error.HTTPError as e:
            if e.code in (402, 429):
                raise Quota(f"HTTP {e.code}")
            time.sleep(5 * (k + 1))
        except (urllib.error.URLError, TimeoutError):
            time.sleep(5 * (k + 1))
    return []


def q_of(date: str) -> str | None:
    m = {"03-31": 1, "06-30": 2, "09-30": 3, "12-31": 4}.get(date[5:10])
    return f"{date[:4]}Q{m}" if m else None


def expected_latest(now: datetime) -> str:
    """依申報期限推算「大部分公司應該已經有」的最新一季"""
    y, md = now.year, now.strftime("%m%d")
    if md >= "1115":
        return f"{y}Q3"
    if md >= "0815":
        return f"{y}Q2"
    if md >= "0516":
        return f"{y}Q1"
    if md >= "0401":
        return f"{y - 1}Q4"
    return f"{y - 1}Q3"


def load() -> tuple[dict, dict]:
    if not OUT.exists():
        return {}, {}
    j = json.loads(OUT.read_text(encoding="utf-8"))
    db = {}
    for code, rows in j["s"].items():
        db[code] = {q: r for q, r in zip(j["q"], rows) if r is not None}
    return db, j.get("checked", {})


def save(db: dict, checked: dict) -> None:
    qs = sorted({q for v in db.values() for q in v})
    s = {c: [v.get(q) for q in qs] for c, v in sorted(db.items()) if v}
    OUT.write_text(json.dumps({"q": qs, "s": s, "checked": checked}, ensure_ascii=False, separators=(",", ":")),
                   encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--max", type=int, default=200, help="本次最多抓幾檔")
    ap.add_argument("--sleep", type=float, default=12.0)
    ap.add_argument("--codes", default="")
    args = ap.parse_args()
    db, checked = load()
    want = expected_latest(datetime.now(TPE))
    if args.codes:
        codes = args.codes.split(",")
    else:
        allc = sorted(json.loads(INDUSTRY.read_text(encoding="utf-8"))["stocks"])
        # 排序: 從沒抓過 → 最新一季落後 → 最久沒檢查;已是最新季且 7 天內檢查過的跳過
        today = datetime.now(TPE).strftime("%Y%m%d")
        cutoff = (datetime.now(TPE) - timedelta(days=7)).strftime("%Y%m%d")

        def key(c):
            have = max(db.get(c, {}) or [""])
            return (c in db, have >= want, checked.get(c, ""))
        codes = [c for c in sorted(allc, key=key)
                 if not (max(db.get(c, {}) or [""]) >= want and checked.get(c, "") >= cutoff)]
        del today
    codes = codes[:args.max]
    print(f"目標最新季 {want}; 本次 {len(codes)} 檔", flush=True)
    done = 0
    try:
        for code in codes:
            cf = get("TaiwanStockCashFlowsStatement", code)
            time.sleep(args.sleep)
            bs = get("TaiwanStockBalanceSheet", code)
            time.sleep(args.sleep)
            rec: dict[str, list] = {}
            for r in cf:
                q = q_of(r["date"])
                if q and r["type"] == "PropertyAndPlantAndEquipment":
                    rec.setdefault(q, [None, None])[0] = round(-r["value"] / 1000)
            for r in bs:
                q = q_of(r["date"])
                if q and r["type"] in ("CurrentContractLiabilities", "NoncurrentContractLiabilities"):
                    cur = rec.setdefault(q, [None, None])
                    cur[1] = (cur[1] or 0) + round(r["value"] / 1000)
            if rec:
                db[code] = {**db.get(code, {}), **rec}
            checked[code] = datetime.now(TPE).strftime("%Y%m%d")
            done += 1
            if done % 20 == 0:
                save(db, checked)
                print(f"  {done}/{len(codes)} ({code})", flush=True)
    except Quota as e:
        print(f"⚠ FinMind 額度用完 ({e}),先存檔,下次接著抓", flush=True)
    save(db, checked)
    print(f"✓ capex.json: {len(db)} 檔 (本次 {done})")
    return 0


if __name__ == "__main__":
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass
    sys.exit(main())
