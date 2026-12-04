"""產業族群 v2 行情: 每檔近 N 個有效交易日 [成交億, 漲跌%, 三大法人淨買超億] → data/sector_v2/market.json
與分類獨立更新。缺資料 = null (不補 0);零成交與缺成交可區分 (turnover 為 0 記 0,無該日列記 null)。
讀取方式沿用 build_sector_flow.py (Drive 每日 CSV,Service Account)。
用法: python scripts/build_sector_v2_market.py [--days 61]
"""
import argparse, json, sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_sector_flow as bsf  # noqa: E402
import build_universe as bu  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "sector_v2"


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--days", type=int, default=61)
    n = ap.parse_args().days
    bu.load_env()
    tax = json.loads((OUT / "taxonomy.json").read_text(encoding="utf-8"))
    codes = [c["code"] for c in tax["companies"]]
    files = bsf.drive_days()
    avail = sorted(set(files["TWSE"]) & set(files["TPEX"]))[-(n + 15):]
    with ThreadPoolExecutor(max_workers=6) as ex:
        loaded = [(d, r) for d, r in ex.map(lambda d: (d, bsf.load_day(d, files)), avail) if r is not None]
    loaded = loaded[-n:]
    dates = [d for d, _ in loaded]
    stk = {c: [[], [], []] for c in codes}
    inst_days = []
    for d, rows in loaded:
        has_inst = any(r["inst_net"] is not None for r in rows.values())
        inst_days.append(has_inst)
        for c in codes:
            r = rows.get(c)
            if not r or r.get("turnover") is None or r["close_price"] is None or r["change_amt"] is None:
                for i in range(3): stk[c][i].append(None)
                continue
            prev = r["close_price"] - r["change_amt"]
            pct = round(r["change_amt"] / prev * 100, 2) if prev > 0 else None
            stk[c][0].append(round(r["turnover"] / 1e8, 3)); stk[c][1].append(pct)
            stk[c][2].append(round(r["inst_net"] / 1e8, 2) if r["inst_net"] is not None else None)
    cover = sum(1 for c in codes if stk[c][0] and stk[c][0][-1] is not None)
    tz = timezone(timedelta(hours=8))
    out = {"asOf": dates[-1], "dates": dates, "instAvailable": inst_days, "generatedAt": datetime.now(tz).isoformat(timespec="seconds"),
           "classifiedCount": len(codes), "withQuoteToday": cover, "stk": stk}
    (OUT / "market.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{dates[0]}~{dates[-1]} {len(dates)} 日; 今日有行情 {cover}/{len(codes)}; 缺法人日 {inst_days.count(False)}")


if __name__ == "__main__":
    main()
