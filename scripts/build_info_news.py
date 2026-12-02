#!/usr/bin/env python3
"""資訊整合系統｜全市場個股新聞 → data/info/news.json

來源: Yahoo 股市公開 RSS  https://tw.stock.yahoo.com/rss?s=<代號>  (每檔一次請求)
RSS 會夾帶大盤新聞 (例:「櫃買盤後」) → 只留標題或摘要提到該股名稱 / 代號的則數。
每檔保留最新 8 則: {code: [[YYYY-MM-DD HH:MM (台灣時間), 標題, 連結, 來源], ...]}
既有檔案就是資料庫 (新的併入、依時間排序、去重)。

用法: python scripts/build_info_news.py [--codes 2330,3105] [--delay 0.4]
"""
from __future__ import annotations

import argparse
import html
import json
import re
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "info" / "news.json"
INDUSTRY = ROOT / "data" / "info" / "industry.json"
TPE = timezone(timedelta(hours=8))
KEEP = 8
SRC_RE = re.compile(r"^[（(]([^）)]{2,8}?)(?:台北|記者|綜合|新聞|報導|\d)")


def fetch(code: str) -> list[dict]:
    req = urllib.request.Request(f"https://tw.stock.yahoo.com/rss?s={code}", headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        x = r.read().decode("utf-8", "replace")
    out = []
    for it in re.findall(r"<item>(.*?)</item>", x, re.S):
        g = lambda tag: (re.search(rf"<{tag}>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</{tag}>", it, re.S) or [None, ""])[1]
        title, link, pub, desc = html.unescape(g("title")).strip(), g("link").strip(), g("pubDate"), html.unescape(g("description"))
        try:
            ts = parsedate_to_datetime(pub).astimezone(TPE).strftime("%Y-%m-%d %H:%M")
        except Exception:  # noqa: BLE001
            continue
        m = SRC_RE.match(desc.strip())
        out.append({"ts": ts, "title": title, "link": link, "desc": desc, "src": m.group(1) if m else "Yahoo股市"})
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--codes", default="")
    ap.add_argument("--delay", type=float, default=0.4)
    args = ap.parse_args()
    ind = json.loads(INDUSTRY.read_text(encoding="utf-8"))["stocks"]
    codes = args.codes.split(",") if args.codes else sorted(ind)
    db = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    ok = fail = added = 0
    for k, code in enumerate(codes):
        name = (ind.get(code) or {}).get("n", "")
        short = re.sub(r"[-*].*$", "", name)  # 「大拓-KY」→「大拓」
        try:
            items = fetch(code)
            ok += 1
        except Exception as e:  # noqa: BLE001
            fail += 1
            if fail <= 5:
                print(f"  ⚠ {code}: {e}")
            time.sleep(args.delay * 3)
            continue
        keep = [i for i in items if code in i["title"] or (short and (short in i["title"] or short in i["desc"][:80]))]
        arr = db.get(code, [])
        seen = {a[2] for a in arr}
        for i in keep:
            if i["link"] not in seen:
                arr.append([i["ts"], i["title"], i["link"], i["src"]])
                added += 1
        arr.sort(key=lambda a: a[0], reverse=True)
        if arr:
            db[code] = arr[:KEEP]
        if (k + 1) % 200 == 0:
            print(f"  {k + 1}/{len(codes)}", flush=True)
        time.sleep(args.delay)
    OUT.write_text(json.dumps(db, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✓ news.json: {len(db)} 檔有新聞 (本次成功 {ok}、失敗 {fail}、新增 {added} 則)")
    return 0


if __name__ == "__main__":
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass
    sys.exit(main())
