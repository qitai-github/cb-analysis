#!/usr/bin/env python3
"""資訊整合系統｜產業分類 → data/info/industry.json

來源: 使用者的 Google Sheet「產業範圍」(gid=0) + 「成分股」(gid=1),公開 CSV 匯出 (不需憑證)。
  https://docs.google.com/spreadsheets/d/1o2aH-Z_ml_u9jU3ryS_yRMvk3htnHiJm1rdB868JPAA

三層: 主產業 (01~13 + 「—」其他) → 子產業 (類群｜細項) → 成分股 (一檔只屬一個子產業)

輸出:
{
  "_meta": {generatedAt, source, subs, stocks},
  "mains": [{"id":"01","name":"底層能源與基礎設施","subs":[0,1]}, ...],
  "subs":  [{"i":0,"main":"01","name":"重電與電網建設","group":"重電與電網建設","item":"",
             "codes":["1519",...]}, ...],
  "stocks": {"1519": {"n":"華城","m":"上市","s":0}, ...}
}

用法: python scripts/build_info_industry.py
分類改了 (Sheet 更新) 就重跑;每日 workflow 也會跑一次 (很便宜),Sheet 抓不到時保留舊檔。
"""
from __future__ import annotations

import csv
import io
import json
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

SHEET_ID = "1o2aH-Z_ml_u9jU3ryS_yRMvk3htnHiJm1rdB868JPAA"
URL = "https://docs.google.com/spreadsheets/d/{id}/export?format=csv&gid={gid}"
OUT = Path(__file__).resolve().parent.parent / "data" / "info" / "industry.json"
TPE = timezone(timedelta(hours=8))


def fetch(gid: int) -> list[dict]:
    req = urllib.request.Request(URL.format(id=SHEET_ID, gid=gid), headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        text = r.read().decode("utf-8-sig")
    return list(csv.DictReader(io.StringIO(text)))


def build() -> dict:
    ranges = fetch(0)
    members = fetch(1)
    mains: dict[str, dict] = {}
    subs = []
    key2i = {}
    for row in ranges:
        mid = (row.get("產業別編號") or "").strip()
        name = (row.get("子產業（完整名稱）") or "").strip()
        if not mid or not name:
            continue
        i = len(subs)
        subs.append({"i": i, "main": mid, "name": name,
                     "group": (row.get("子產業類群") or "").strip(),
                     "item": (row.get("子產業細項") or "").strip(), "codes": []})
        key2i[(mid, name)] = i
        m = mains.setdefault(mid, {"id": mid, "name": (row.get("主產業") or "").strip(), "subs": []})
        m["subs"].append(i)

    stocks = {}
    miss = 0
    for row in members:
        code = (row.get("股票代號") or "").strip()
        mid = (row.get("產業別編號") or "").strip()
        sname = (row.get("子產業") or "").strip()
        i = key2i.get((mid, sname))
        if i is None:  # 備援: 用「子產業序號」(1-based, 與產業範圍列序一致)
            try:
                i = int(row.get("子產業序號") or 0) - 1
            except ValueError:
                i = -1
            if not (0 <= i < len(subs)):
                miss += 1
                continue
        if not code or code in stocks:
            continue
        stocks[code] = {"n": (row.get("股票名稱") or "").strip(), "m": (row.get("市場別") or "").strip(), "s": i}
        subs[i]["codes"].append(code)
    if miss:
        print(f"⚠ {miss} 列成分股對不到子產業,已略過")
    order = sorted(mains.values(), key=lambda m: (m["id"] == "—", m["id"]))
    return {
        "_meta": {"generatedAt": datetime.now(TPE).isoformat(timespec="seconds"),
                  "source": f"Google Sheet {SHEET_ID}", "subs": len(subs), "stocks": len(stocks)},
        "mains": order, "subs": subs, "stocks": stocks,
    }


def main() -> int:
    try:
        data = build()
    except Exception as e:  # noqa: BLE001
        print(f"⚠ 抓產業分類失敗: {e}")
        return 0 if OUT.exists() else 1
    if data["_meta"]["subs"] < 50 or data["_meta"]["stocks"] < 500:
        print(f"⚠ 產業分類筆數異常 {data['_meta']},不覆寫")
        return 0 if OUT.exists() else 1
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✓ {OUT.name}: {data['_meta']['subs']} 子產業 / {data['_meta']['stocks']} 檔")
    return 0


if __name__ == "__main__":
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass
    sys.exit(main())
