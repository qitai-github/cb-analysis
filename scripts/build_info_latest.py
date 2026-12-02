#!/usr/bin/env python3
"""資訊整合系統｜最新資訊 (政策專區 + 重大新聞) → data/info/latest.json

政策專區 (英文標題 + 中文翻譯)
  白宮   https://www.whitehouse.gov/news/feed/            Releases/Articles→新聞稿、Fact Sheets→重點說明、Briefings & Statements→聲明
  IEA    https://www.iea.org/news (新聞稿 / 評論→分析)、https://www.iea.org/reports (報告→分析)   (IEA 沒有 RSS,解析列表頁)
  BIS    https://www.bis.org/doclist/*.rss                  新聞稿、央行演講、研究 (工作論文/FSI/Research Hub)、分析 (BIS Bulletin)
重大新聞
  Seeking Alpha  feed.xml + market_currents.xml (英文,附翻譯;RSS 的 category 帶股票代號 → 個股,否則總經政策)
  工商時報       rss_web/livenews/{ctee,stock,industry,finance,world,tech,policy}
  科技新報       https://technews.tw/feed/
  台股新聞: 標題提到資訊整合系統分類裡的公司 → 個股 (附相關股票、所屬主產業),否則 → 總經政策

既有檔案就是資料庫: 新的併入、依連結去重、保留 KEEP_DAYS 天。英文標題用 Google 翻譯公開端點,
翻好的存在檔案裡不重翻;翻譯失敗就只顯示英文 (下次再補)。

用法: python scripts/build_info_latest.py [--no-translate]
"""
from __future__ import annotations

import argparse
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "info" / "latest.json"
INDUSTRY = ROOT / "data" / "info" / "industry.json"
TPE = timezone(timedelta(hours=8))
KEEP_DAYS = 21
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"

WH_CAT = {"releases": "新聞稿", "articles": "新聞稿", "fact sheets": "重點說明", "briefings & statements": "聲明",
          "briefings and statements": "聲明", "remarks": "聲明"}
BIS_FEEDS = [("https://www.bis.org/doclist/all_pressrels.rss", "新聞稿"), ("https://www.bis.org/doclist/cbspeeches.rss", "央行演講"),
             ("https://www.bis.org/doclist/wppubls.rss", "研究"), ("https://www.bis.org/doclist/bis_fsi_publs.rss", "研究"),
             ("https://www.bis.org/doclist/reshub_papers.rss", "研究"), ("https://www.bis.org/doclist/bisbull.rss", "分析")]
CTEE = ["ctee", "stock", "industry", "finance", "world", "tech", "policy"]
# 兩個字、又常當一般用詞的公司名: 標題要同時出現代號才算提到這家
AMBIG = {"全新", "創意", "統一", "中華", "大同", "國際", "台灣", "聯合", "亞洲", "合一", "大成", "中央", "先進", "精英", "國產",
         "興業", "宏觀", "力行", "信義", "遠東", "上海", "東元", "大眾", "第一", "新產", "華新", "台新", "永豐", "正新", "建大",
         "日勝", "南亞", "台光", "光明", "美德", "天方", "世界", "長榮", "高鋒", "元大"}


def http(url: str, timeout: int = 30) -> str | None:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en,zh-TW;q=0.8"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read().decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001
        print(f"  ⚠️ {url}: {e}")
        return None


def clean(s: str) -> str:
    s = re.sub(r"<!\[CDATA\[(.*?)\]\]>", r"\1", s or "", flags=re.S)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s))).strip()


def parse_ts(s: str) -> int | None:
    s = (s or "").strip()
    if not s:
        return None
    try:
        return int(parsedate_to_datetime(s).timestamp())
    except Exception:  # noqa: BLE001
        pass
    try:
        d = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if d.tzinfo is None:
            d = d.replace(tzinfo=TPE)  # 工商時報的 pubDate 沒時區,是台灣時間
        return int(d.timestamp())
    except Exception:  # noqa: BLE001
        return None


def rss_items(xml: str) -> list[dict]:
    out = []
    for it in re.findall(r"<item[\s>](.*?)</item>", xml, re.S):
        g = lambda tag: (re.search(rf"<{tag}[^>]*>(.*?)</{tag}>", it, re.S) or [None, ""])[1]
        link = clean(g("link")) or (re.search(r'rdf:about="([^"]+)"', it) or [None, ""])[1]
        out.append({"title": clean(g("title")), "url": link.strip(), "ts": parse_ts(g("pubDate") or g("dc:date")),
                    "cats": [clean(c) for c in re.findall(r"<category[^>]*>(.*?)</category>", it, re.S)]})
    return [x for x in out if x["title"] and x["url"] and x["ts"]]


# ── 政策專區 ──────────────────────────────────────────────
def policy(known: dict) -> list[dict]:
    out, seen = [], set()
    # news/feed 只有最新 30 則 (約 3~4 天) → 另外抓分類 feed 補齊
    for feed in ("news", "releases", "fact-sheets", "briefings-statements", "articles"):
        x = http(f"https://www.whitehouse.gov/{feed}/feed/")
        for it in rss_items(x or ""):
            if it["url"] in seen:
                continue
            cats = [c.lower() for c in it["cats"]]
            cat = next((WH_CAT[c] for c in cats if c in WH_CAT), None) or {"releases": "新聞稿", "fact-sheets": "重點說明", "briefings-statements": "聲明", "articles": "新聞稿"}.get(feed)
            if not cat:  # Presidential Actions 等不收 (參考站也沒有)
                continue
            seen.add(it["url"])
            out.append({"src": "白宮", "cat": cat, "title": it["title"], "url": it["url"], "t": it["ts"]})
    # IEA 評論 (commentaries): 列表頁不列,從 sitemap 找近期更新的,再讀原文頁取標題與發布日 (讀過的不再讀)
    sm = http("https://www.iea.org/sitemap-other.xml", timeout=60) or ""
    lim = (datetime.now(TPE) - timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d")
    for loc, mod in re.findall(r"<loc>(https://www\.iea\.org/commentaries/[^<]+)</loc>.*?<lastmod>([^<]+)</lastmod>", sm, re.S):
        if mod[:10] < lim:
            continue
        if loc in known:
            out.append(known[loc])
            continue
        page = http(loc) or ""
        ttl = re.search(r'<meta property="og:title" content="([^"]+)"', page)
        dt = re.search(r"([0-9]{1,2} (?:January|February|March|April|May|June|July|August|September|October|November|December) 20[0-9]{2})", page)
        if ttl and dt:
            t = int(datetime.strptime(dt.group(1), "%d %B %Y").replace(hour=8, tzinfo=TPE).timestamp())
            out.append({"src": "IEA", "cat": "分析", "title": clean(ttl.group(1)).replace(" – Analysis - IEA", "").replace(" - IEA", ""), "url": loc, "t": t})
        time.sleep(0.3)
    # IEA: 列表頁 (無 RSS);只有日期 → 記成台灣時間當天 08:00
    def iea_date(s: str) -> int | None:
        try:
            return int(datetime.strptime(s.strip(), "%d %B %Y").replace(hour=8, tzinfo=TPE).timestamp())
        except ValueError:
            return None
    x = http("https://www.iea.org/news")
    for m in re.finditer(r'<a href="(/(?:news|commentaries)/[^"]+)" class="m-news-detailed-listing__link">.*?a-tag-small[^>]*>\s*([^<]+?)\s*<.*?__hover">(.*?)</span>.*?__date[^>]*>\s*([^<]+?)\s*<', x or "", re.S):
        t = iea_date(m.group(4))
        if t:
            out.append({"src": "IEA", "cat": "分析" if "comment" in m.group(2).lower() or m.group(1).startswith("/commentaries") else "新聞稿",
                        "title": clean(m.group(3)), "url": "https://www.iea.org" + m.group(1), "t": t})
    x = http("https://www.iea.org/reports")
    # 逐張卡片解析 (最前面的精選卡沒有標題欄,跨卡片比對會把網址/標題/日期配錯)
    for card in re.findall(r'<li class="m-card-listing-item[^"]*"[^>]*>(.*?)</li>', x or "", re.S):
        h, ttl, ty = re.search(r'href="(/reports/[^"]+)"', card), re.search(r'm-card__title">(.*?)</h', card, re.S), re.search(r'm-card__type">\s*(.*?)\s*</p>', card, re.S)
        t = iea_date(clean(ty.group(1)).split("—")[-1]) if ty else None
        if h and ttl and t:
            out.append({"src": "IEA", "cat": "分析", "title": clean(ttl.group(1)), "url": "https://www.iea.org" + h.group(1), "t": t})
    for url, cat in BIS_FEEDS:
        for it in rss_items(http(url) or ""):
            out.append({"src": "BIS", "cat": cat, "title": it["title"], "url": it["url"], "t": it["ts"]})
    return out


# ── 重大新聞 ──────────────────────────────────────────────
def news(match) -> list[dict]:
    out = []
    for url in ("https://seekingalpha.com/feed.xml", "https://seekingalpha.com/market_currents.xml"):
        for it in rss_items(http(url) or ""):
            tick = [c for c in it["cats"] if re.fullmatch(r"[A-Za-z][A-Za-z.]{0,5}", c)]
            fund = re.search(r"\b(ETF|Fund|Portfolio|Commentary|Distribution|Dividend)\b", it["title"], re.I)
            out.append({"src": "Seeking Alpha", "title": it["title"], "url": it["url"], "t": it["ts"], "codes": [],
                        "kind": "stock" if tick and not fund else "macro"})
    seen = set()
    for c in CTEE:
        for it in rss_items(http(f"https://www.ctee.com.tw/rss_web/livenews/{c}") or ""):
            if it["url"] in seen:
                continue
            seen.add(it["url"])
            codes = match(it["title"])
            out.append({"src": "工商時報", "title": it["title"], "url": it["url"], "t": it["ts"], "codes": codes, "kind": "stock" if codes else "macro"})
    for it in rss_items(http("https://technews.tw/feed/") or ""):
        codes = match(it["title"])
        out.append({"src": "科技新報", "title": it["title"], "url": it["url"], "t": it["ts"], "codes": codes, "kind": "stock" if codes else "macro"})
    return out


def stock_matcher():
    ind = json.loads(INDUSTRY.read_text(encoding="utf-8"))["stocks"]
    VAR = str.maketrans({"燿": "耀", "臺": "台", "峯": "峰", "裏": "裡", "綫": "線"})  # 新聞常用異體字 (名稱與標題都轉)
    names = {}
    for code, o in ind.items():
        n = re.sub(r"[-*＊].*$", "", o.get("n", "")).strip().translate(VAR)  # 「大拓-KY」→「大拓」
        if len(n) >= 2:
            names.setdefault(n, code)
    pat = re.compile("|".join(sorted(map(re.escape, names), key=len, reverse=True)))

    def match(title: str) -> list[str]:
        codes = []
        title = title.translate(VAR)
        for m in pat.finditer(title):
            n = m.group(0)
            code = names[n]
            if n in AMBIG and code not in title:
                continue
            if code not in codes:
                codes.append(code)
        for code in re.findall(r"(?<!\d)(\d{4})(?!\d)", title):  # 標題直接寫代號 (例「(2330)」)
            if code in ind and code not in codes and re.search(rf"[（(]\s*{code}", title):
                codes.append(code)
        return codes[:4]
    return match


def translate(text: str) -> str | None:
    """Google 翻譯公開端點;偶爾回 500 (太快) → 退後重試 3 次,還是失敗就留給下次"""
    q = urllib.parse.quote(text)
    for k in range(3):
        try:
            req = urllib.request.Request(f"https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-TW&dt=t&q={q}", headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=15) as r:
                x = r.read().decode("utf-8", "replace")
            return "".join(seg[0] for seg in json.loads(x)[0] if seg and seg[0]).strip() or None
        except Exception:  # noqa: BLE001
            time.sleep(1.5 * (k + 1))
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-translate", action="store_true")
    args = ap.parse_args()
    db = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    cut = int(time.time()) - KEEP_DAYS * 86400
    match = stock_matcher()
    res = {}
    known = {x["url"]: x for x in db.get("policy", [])}
    for key, got in (("policy", policy(known)), ("news", news(match))):
        old = {x["url"]: x for x in db.get(key, [])}
        for x in got:
            o = old.get(x["url"])
            if o and o.get("zh"):
                x["zh"] = o["zh"]
            if key == "news" and o and not x.get("codes"):
                x["codes"], x["kind"] = o.get("codes", []), o.get("kind", x["kind"])
            old[x["url"]] = {**(o or {}), **x}
        items, dup = [], set()
        for x in sorted((x for x in old.values() if x["t"] >= cut), key=lambda x: -x["t"]):
            k = (x["src"], re.sub(r"\s+", "", x["title"]))  # 工商時報同一則會出現在多個分類 feed (網址不同)
            if k not in dup:
                dup.add(k)
                items.append(x)
        if key == "news":  # 台股新聞每次都重新比對 (分類名單或比對規則更新後,舊新聞也跟著更新)
            for x in items:
                if x["src"] in ("工商時報", "科技新報"):
                    x["codes"] = match(x["title"])
                    x["kind"] = "stock" if x["codes"] else "macro"
        need = [x for x in items if not x.get("zh") and x["src"] in ("白宮", "IEA", "BIS", "Seeking Alpha")]
        if not args.no_translate:
            for k, x in enumerate(need):
                z = translate(x["title"])
                if z:
                    x["zh"] = z
                time.sleep(0.4)
        res[key] = items
        print(f"  {key}: {len(items)} 則 (本次抓到 {len(got)};翻譯 {sum(1 for x in need if x.get('zh'))}/{len(need)})")
    res["_meta"] = {"generatedAt": datetime.now(TPE).isoformat(timespec="seconds"), "keepDays": KEEP_DAYS,
                    "sources": {"policy": ["白宮", "IEA", "BIS"], "news": ["Seeking Alpha", "工商時報", "科技新報"]}}
    OUT.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✓ {OUT.relative_to(ROOT)}: 政策 {len(res['policy'])} 則、新聞 {len(res['news'])} 則")
    return 0


if __name__ == "__main__":
    sys.exit(main())
