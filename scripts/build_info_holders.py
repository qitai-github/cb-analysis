#!/usr/bin/env python3
"""資訊整合系統｜集保大戶持股 (全市場) → data/info/holders.json

  p400   400 張以上持股比例 (%) = 持股分級 12~15 的「占集保庫存數比例%」加總
  p1000  1000 張以上持股比例 (%) = 分級 15
  people 總股東人數 (分級 17 合計)
  lots   集保總張數 (分級 17 股數 / 1000)

輸出 (rows 與 dates 對齊,缺 = null;本檔就是資料庫,每週增量併入):
  {"dates":[YYYYMMDD...], "s":{code:[[p400,p1000,people,lots], ...]}}

來源 (依序合併,同日期後者覆蓋前者):
  1. data/shareholding.json         既有 444 檔 (網頁標的) 的長歷史 (逐檔回補)
  2. 週 CSV 目錄 (--dir)              全市場 TDCC_OD_1-5_YYYYMMDD.csv (本機 Drive 同步資料夾)
  3. TDCC OpenData 最新一週 (--fetch)  全市場,每週六 GitHub Actions 跑

用法:
  python scripts/build_info_holders.py --rebuild --dir "Y:/我的雲端硬碟/Telegram Bot/股權分散表"   # 首次
  python scripts/build_info_holders.py --fetch                                                       # 每週
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "info" / "holders.json"
LEGACY = ROOT / "data" / "shareholding.json"
KEEP_WEEKS = 60


def parse_csv_text(text: str) -> tuple[str | None, dict]:
    """→ (資料日期, {code: [p400,p1000,people,lots]})"""
    acc: dict[str, dict] = {}
    date = None
    for row in csv.DictReader(io.StringIO(text)):
        code = (row.get("證券代號") or "").strip()
        d = (row.get("資料日期") or "").strip()
        if not code or not (len(d) == 8 and d.isdigit()):
            continue
        date = date or d
        try:
            lvl = int(row.get("持股分級") or 0)
        except ValueError:
            continue
        a = acc.setdefault(code, {"p400": 0.0, "p1000": 0.0, "people": None, "shares": None})
        try:
            ratio = float(row.get("占集保庫存數比例%") or 0)
        except ValueError:
            ratio = 0.0
        if 12 <= lvl <= 15:
            a["p400"] += ratio
        if lvl == 15:
            a["p1000"] = ratio
        if lvl == 17:
            try:
                a["people"] = int(float(row.get("人數") or 0))
                a["shares"] = int(float(row.get("股數") or 0))
            except ValueError:
                pass
    out = {c: [round(a["p400"], 2), round(a["p1000"], 2), a["people"],
               round(a["shares"] / 1000) if a["shares"] else None] for c, a in acc.items()}
    return date, out


def load_db() -> dict[str, dict[str, list]]:
    """→ {date: {code: row}}"""
    if not OUT.exists():
        return {}
    j = json.loads(OUT.read_text(encoding="utf-8"))
    db: dict[str, dict] = {d: {} for d in j["dates"]}
    for code, rows in j["s"].items():
        for d, r in zip(j["dates"], rows):
            if r is not None:
                db[d][code] = r
    return db


def load_legacy(db: dict) -> None:
    if not LEGACY.exists():
        return
    j = json.loads(LEGACY.read_text(encoding="utf-8"))
    for code, s in j["stocks"].items():
        for i, d in enumerate(s["dates"]):
            ratio = s["ratio"][i] if i < len(s["ratio"]) else None
            if not ratio:
                continue
            p400 = sum(x or 0 for x in ratio[11:15])
            p1000 = ratio[14] or 0
            people = s["totalPeople"][i] if i < len(s.get("totalPeople", [])) else None
            shares = s["totalShares"][i] if i < len(s.get("totalShares", [])) else None
            db.setdefault(d, {}).setdefault(code, [round(p400, 2), round(p1000, 2), people,
                                                    round(shares / 1000) if shares else None])


def load_tdcc_cache(db: dict) -> int:
    """backfill_tdcc.py 逐檔快取 scripts/cache/tdcc/{code}.json (網站保留約 51 週);週 CSV 優先"""
    cdir = Path(__file__).resolve().parent / "cache" / "tdcc"
    n = 0
    for f in sorted(cdir.glob("*.json")) if cdir.is_dir() else []:
        try:
            rec = json.loads(f.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            continue
        for d, v in (rec.get("dates") or {}).items():
            ratio = v.get("ratio") or []
            if len(ratio) < 15 or f.stem in db.get(d, {}):
                continue
            shares = v.get("totalShares")
            db.setdefault(d, {})[f.stem] = [round(sum(x or 0 for x in ratio[11:15]), 2), round(ratio[14] or 0, 2),
                                            v.get("totalPeople"), round(shares / 1000) if shares else None]
            n += 1
    return n


def save(db: dict) -> None:
    dates = sorted(d for d in db if db[d])[-KEEP_WEEKS:]
    codes = sorted({c for d in dates for c in db[d] if len(c) == 4 and c.isdigit() and not c.startswith("00")})
    s = {c: [db[d].get(c) for d in dates] for c in codes}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"dates": dates, "s": s}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    full = sum(1 for d in dates if len(db[d]) > 1500)
    print(f"✓ holders.json: {len(dates)} 週 ({dates[0]}~{dates[-1]}), {len(codes)} 檔, 全市場週數 {full}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--rebuild", action="store_true", help="不讀既有 holders.json,從 shareholding.json + 目錄重建")
    ap.add_argument("--dir", default="", help="TDCC_OD_1-5_*.csv 所在目錄")
    ap.add_argument("--csv", default="", help="單一週 CSV 檔")
    ap.add_argument("--fetch", action="store_true", help="抓 TDCC OpenData 最新一週")
    ap.add_argument("--tdcc-cache", action="store_true", help="併入 backfill_tdcc.py 的逐檔快取")
    args = ap.parse_args()

    db = {} if args.rebuild else load_db()
    if args.rebuild:
        load_legacy(db)
    paths = []
    if args.dir:
        paths += sorted(Path(args.dir).glob("TDCC_OD_1-5_*.csv"))
    if args.csv:
        paths.append(Path(args.csv))
    for p in paths:
        if p.stat().st_size < 1000:
            continue
        d, rows = parse_csv_text(p.read_bytes().decode("utf-8-sig", errors="replace"))
        if d and len(rows) > 1000:
            db[d] = {**db.get(d, {}), **rows}
            print(f"  {p.name}: {d} {len(rows)} 檔")
    if args.tdcc_cache:
        print(f"  TDCC 逐檔快取: {load_tdcc_cache(db)} 筆")
    if args.fetch:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import fetch_tdcc  # noqa: E402  沿用同一支下載 (憑證/重試已處理)
        raw = fetch_tdcc.fetch_csv()
        d, rows = parse_csv_text(raw.decode("utf-8-sig", errors="replace"))
        if d and len(rows) > 1000:
            db[d] = {**db.get(d, {}), **rows}
            print(f"  OpenData: {d} {len(rows)} 檔")
        else:
            print("⚠ OpenData 內容異常,不併入")
    if not db:
        print("沒有資料")
        return 1
    save(db)
    return 0


if __name__ == "__main__":
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass
    sys.exit(main())
