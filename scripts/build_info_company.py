#!/usr/bin/env python3
"""資訊整合系統｜公司資料: 重大訊息 / 法說會 / 上市櫃日期 → data/info/company.json、data/info/profile.json

  重大訊息  TWSE OpenAPI t187ap04_L (上市當日) + TPEx OpenAPI mopsfin_t187ap04_O (上櫃當日)
            第一次另併入既有 data/mops_news.json (網頁標的的歷史)
  法說會    MOPS ajax_t100sb02_1 (全市場、整年;一次 2~3 分鐘),簡報 PDF = mopsov /nas/STR/<檔名>
  上市櫃日  TWSE OpenAPI t187ap03_L「上市日期」、TPEx OpenAPI mopsfin_t187ap03_O「上櫃日期」

company.json  {"news":{code:[[YYYY-MM-DD,HH:MM,標題,說明(截 400 字)],...最新 8 則]},
               "conf":{code:[[YYYY-MM-DD,HH:MM,摘要,中文PDF,英文PDF],...最新 6 場]}}
profile.json  {code:{"list":"YYYYMMDD","cap":股本(億)}}

用法: python scripts/build_info_company.py [--no-conf] [--no-profile]
"""
from __future__ import annotations

import argparse
import html as htmllib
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
OUT_C = INFO / "company.json"
OUT_P = INFO / "profile.json"
LEGACY = ROOT / "data" / "mops_news.json"
TPE = timezone(timedelta(hours=8))
_CTX = ssl.create_default_context()
_CTX.check_hostname = False
_CTX.verify_mode = ssl.CERT_NONE
_CTX.set_ciphers("DEFAULT:@SECLEVEL=1")  # mopsov 舊 cipher
_CTX.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0x4)
KEEP_NEWS, KEEP_CONF = 8, 6


def http(url: str, data: dict | None = None, timeout: int = 300, tries: int = 3) -> str | None:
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
            print(f"  ⚠ {url[:80]} 第 {k + 1} 次: {e}", flush=True)
            time.sleep(10 * (k + 1))
    return None


def roc_date(s: str) -> str:
    s = (s or "").strip().replace("/", "")
    if len(s) == 7 and s.isdigit():
        return f"{int(s[:3]) + 1911:04d}-{s[3:5]}-{s[5:]}"
    return ""


def hhmm(s: str) -> str:
    s = (s or "").strip().replace(":", "").zfill(6)
    return f"{s[:2]}:{s[2:4]}" if s.isdigit() else ""


def fetch_news() -> list[tuple[str, list]]:
    out = []
    for url in ("https://openapi.twse.com.tw/v1/opendata/t187ap04_L",
                "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap04_O"):
        t = http(url, timeout=120)
        try:
            rows = json.loads(t) if t else []
        except json.JSONDecodeError:
            rows = []
        for r in rows:
            r = {k.strip(): v for k, v in r.items()}
            code = (r.get("公司代號") or r.get("SecuritiesCompanyCode") or "").strip()
            title = (r.get("主旨") or r.get("Subject") or "").strip()
            if not code or not title:
                continue
            d = roc_date(r.get("發言日期") or r.get("Date") or "")
            out.append((code, [d, hhmm(r.get("發言時間") or r.get("Time") or ""), title,
                               (r.get("說明") or r.get("Description") or "").strip()[:400]]))
        print(f"  重訊 {url.rsplit('/', 1)[-1]}: {len(rows)} 則", flush=True)
    return out


def fetch_conf(year: int) -> list[tuple[str, list]]:
    out = []
    for mk in ("sii", "otc"):
        t0 = time.time()
        html = http("https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1",
                    {"encodeURIComponent": 1, "step": 1, "firstin": 1, "off": 1, "TYPEK": mk,
                     "year": year - 1911, "month": "all", "co_id": ""})
        n = 0
        for row in re.findall(r"<tr[^>]*>(.*?)</tr>", html or "", re.S):
            cells = [htmllib.unescape(re.sub(r"<[^>]+>", "", c)).strip() for c in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)]
            if len(cells) >= 8 and re.fullmatch(r"\d{4}[A-Z]?", cells[0]):
                d = cells[2].replace("/", "")
                d = f"{int(d[:3]) + 1911:04d}-{d[3:5]}-{d[5:7]}" if len(d) >= 7 and d[:3].isdigit() else ""
                pdf_c = cells[6] if cells[6].lower().endswith(".pdf") else ""
                pdf_e = cells[7] if cells[7].lower().endswith(".pdf") else ""
                out.append((cells[0], [d, cells[3], re.sub(r"\s+", " ", cells[5])[:120], pdf_c, pdf_e]))
                n += 1
        print(f"  法說 {year} {mk}: {n} 場 ({time.time() - t0:.0f}s)", flush=True)
        time.sleep(5)
    return out


def fetch_profile() -> dict:
    prof = {}
    for url, key in (("https://openapi.twse.com.tw/v1/opendata/t187ap03_L", "上市日期"),
                     ("https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O", "上櫃日期")):
        t = http(url, timeout=180)
        try:
            rows = json.loads(t) if t else []
        except json.JSONDecodeError:
            rows = []
        for r in rows:
            r = {k.strip(): v for k, v in r.items()}
            code = (r.get("公司代號") or r.get("SecuritiesCompanyCode") or "").strip()
            d = (r.get(key) or r.get("DateOfListing") or "").strip()
            cap = r.get("實收資本額") or r.get("Paidin.Capital.NTDollars") or ""
            try:
                cap = round(float(str(cap).replace(",", "")) / 1e8, 2)
            except ValueError:
                cap = None
            if code and len(d) == 8 and d.isdigit():
                prof[code] = {"list": d, "cap": cap}
        print(f"  公司基本資料 {url.rsplit('/', 1)[-1]}: {len(rows)} 家", flush=True)
    return prof


def merge(store: dict, items: list[tuple[str, list]], keep: int) -> None:
    for code, it in items:
        arr = store.setdefault(code, [])
        key = (it[0], it[1], it[2])
        if any((x[0], x[1], x[2]) == key for x in arr):
            continue
        arr.append(it)
    for code, arr in store.items():
        arr.sort(key=lambda x: (x[0], x[1]), reverse=True)
        del arr[keep:]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-conf", action="store_true")
    ap.add_argument("--no-profile", action="store_true")
    args = ap.parse_args()
    INFO.mkdir(parents=True, exist_ok=True)
    comp = json.loads(OUT_C.read_text(encoding="utf-8")) if OUT_C.exists() else {"news": {}, "conf": {}}
    for arr in comp["conf"].values():  # 舊版沒做 HTML unescape
        for it in arr:
            it[2] = htmllib.unescape(it[2])
    if not comp["news"] and LEGACY.exists():
        leg = json.loads(LEGACY.read_text(encoding="utf-8"))
        merge(comp["news"], [(i["code"], [i["date"], (i.get("time") or "")[:5], i["title"], (i.get("detail") or "")[:400]])
                             for i in leg.get("items", []) if i.get("code")], KEEP_NEWS)
    merge(comp["news"], fetch_news(), KEEP_NEWS)
    if not args.no_conf:
        now = datetime.now(TPE)
        years = [now.year] + ([now.year - 1] if now.month <= 3 or not comp["conf"] else [])
        for y in years:
            merge(comp["conf"], fetch_conf(y), KEEP_CONF)
    OUT_C.write_text(json.dumps(comp, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✓ company.json: 重訊 {len(comp['news'])} 家 / 法說 {len(comp['conf'])} 家")
    if not args.no_profile:
        prof = fetch_profile()
        if len(prof) > 1000:
            OUT_P.write_text(json.dumps(prof, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            print(f"✓ profile.json: {len(prof)} 家")
        else:
            print(f"⚠ 公司基本資料只有 {len(prof)} 家,不覆寫")
    return 0


if __name__ == "__main__":
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass
    sys.exit(main())
