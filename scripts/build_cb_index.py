# -*- coding: utf-8 -*-
"""可轉債指數 (簡易平均版) 全量重建 → data/cb_index.json

從本機資料夾讀所有 RSta0113.YYYYMMDD-C.csv (可多個資料夾,例如 2026 每日檔 + 2004 起歷史檔),
依日期排序逐日累加。每日增量更新由 parse_and_export.py Phase 4.97 處理 (lib/cb_index.append_day)。

跑法:
  python scripts/build_cb_index.py                       # 預設讀 Drive 本機同步資料夾
  python scripts/build_cb_index.py --dir D:/xxx --dir E:/yyy
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lib import cb_index  # noqa: E402

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "cb_index.json"
DEFAULT_DIRS = [Path("Y:/我的雲端硬碟/xlsx_uploads/轉(交)換債日統計報表")]
PAT = re.compile(r"RSta0113\.(\d{8})-C\.csv$", re.I)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dir", action="append", type=Path,
                    help="RSta0113 檔所在資料夾 (可重複;會遞迴找)")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args(argv)
    dirs = args.dir or DEFAULT_DIRS

    files: dict[str, Path] = {}
    for d in dirs:
        if not d.exists():
            print(f"⚠️  資料夾不存在: {d}")
            continue
        for p in d.rglob("RSta0113.*-C.csv"):
            m = PAT.search(p.name)
            if m:
                files[m.group(1)] = p          # 同日多份 → 後面資料夾優先
    if not files:
        print("❌ 找不到任何 RSta0113 檔")
        return 2

    idx = cb_index.empty()
    skipped = []
    for i, date in enumerate(sorted(files), 1):
        rows = cb_index.parse_rsta(files[date].read_bytes())
        if not cb_index.append_day(idx, date, rows):
            skipped.append(date)
        if i % 250 == 0:
            print(f"  … {i}/{len(files)} ({date})")

    cb_index.save(idx, args.out, source="RSta0113 (TPEx 轉(交)換公司債日統計)")
    m = idx["_meta"]
    print(f"✓ {args.out.relative_to(ROOT) if args.out.is_relative_to(ROOT) else args.out}: "
          f"{m['days']} 交易日 {m['first']}~{m['last']}  (跳過空殼/假日 {len(skipped)} 檔)")
    if idx["d"]:
        print(f"  最新 {idx['d'][-1]}: 指數 {idx['c'][-1]}  全體 {idx['n'][-1]} 檔  "
              f"≥150 {idx['p150'][-1]}  破100 {idx['b100'][-1]}/{idx['b100n'][-1]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
