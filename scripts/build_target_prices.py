"""掃 Drive「券商報告」每日資料夾的 PDF,抽出個股目標價 → data/target_prices.json。

給前端個股詳情「法人目標價」tab 用 (js/app.js renderTargetPanel)。

Drive 結構 (LINE Bot 批量上傳,非本 repo 管理):
  券商報告/ (DEFAULT_ROOT_FOLDER_ID)
    ├── 2026-12-03/  群益｜盤後日報｜20261203｜....pdf
    │                5274 信驊｜20261202｜群益.pdf          ← 個股報告 (主力來源)
    │                凱基早報｜20261202｜8996高力、1815富喬.pdf ← 晨訊內嵌個股報告 (檔名有股號才處理)
    └── ...

只處理「檔名含已知股號 (data/stock_names.json)」的 PDF;沒股號的盤勢/產業/總經報告直接略過。
抽取全靠規則 (目標價/TP/12個月目標價 錨點 + 投票),不用 LLM,所以 GHA 不用多設 secret。

增量:
  data/target_prices_seen.json  已處理過的 Drive file id (含抽不到目標價的),每日只跑新檔
  每日 (GHA) 只掃最近 --days 天的日期資料夾;--full 掃全部。

輸出 data/target_prices.json:
  {"updated": "2026-12-03 21:00",
   "stocks": {"5274": [{"b":"群益","d":"2026-12-02","tp":13760,"r":"Buy","px":11190,
                        "s":"展望未來...目標價 13,760 元。","id":"<drive file id>"}, ...]}}
  每檔依日期新→舊;只保留近 KEEP_DAYS 天。

env: GOOGLE_CREDENTIALS (service account,跟其他 Drive 腳本共用)

跑法:
  python scripts/build_target_prices.py               # 增量,近 7 天資料夾
  python scripts/build_target_prices.py --full        # 掃全部日期資料夾 (首次回補)
  python scripts/build_target_prices.py --test a.pdf  # 本機單檔測試抽取結果
"""

from __future__ import annotations

import argparse
import io
import json
import re
import sys
import time
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass

SCRIPTS_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPTS_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

try:
    from dotenv import load_dotenv
    load_dotenv(SCRIPTS_DIR / ".env", override=False)
except ImportError:
    pass

import pdfplumber  # noqa: E402

OUT_JSON = REPO_ROOT / "data" / "target_prices.json"
SEEN_JSON = REPO_ROOT / "data" / "target_prices_seen.json"
NAMES_JSON = REPO_ROOT / "data" / "stock_names.json"

DEFAULT_ROOT_FOLDER_ID = "1UY8w7gbjZGNwRL3ATDvVExU9dcIesI-F"
FOLDER_MIME = "application/vnd.google-apps.folder"
KEEP_DAYS = 730          # 輸出保留近兩年
SUMMARY_MAX = 160        # 摘要字數上限 (repo 公開,只留一句重點)
TPE = timezone(timedelta(hours=8))

# 券商名 (檔名比對用,長的先比);值 = 顯示名
BROKERS = [
    ("群益", "群益"), ("富邦", "富邦"), ("中信", "中信"), ("統一", "統一"), ("凱基", "凱基"),
    ("宏遠", "宏遠"), ("元大", "元大"), ("華南", "華南"), ("玉山", "玉山"), ("合庫", "合庫"),
    ("永豐", "永豐"), ("國票", "國票"), ("元富", "元富"), ("兆豐", "兆豐"), ("第一金", "第一金"),
    ("康和", "康和"), ("國泰", "國泰"), ("台新", "台新"), ("福邦", "福邦"), ("日盛", "日盛"),
    ("Daiwa", "Daiwa"), ("GS", "GS"), ("MS", "MS"), ("MQ", "MQ"), ("NMR", "Nomura"),
    ("BofA", "BofA"), ("GFHK", "GFHK"), ("_gs_", "GS"), ("_ms_", "MS"), ("_ml_", "BofA"),
]

# 評等詞 (長的先比,避免「買進」吃掉「強力買進」)
RATINGS_ZH = ["持有-超越同業", "持有-落後同業", "持有-同業平均", "強力買進", "逢低買進", "增加持股",
              "中立偏多", "區間操作", "區間持有", "逢高賣出", "降低持股", "未評等", "買進", "中立",
              "持有", "減碼", "賣出", "觀望", "中性"]
RATINGS_EN = ["Trading Buy", "Strong Buy", "Outperform", "Overweight", "Underperform", "Underweight",
              "Equal-weight", "Neutral", "Buy", "Sell", "Hold"]
RATING_RE = re.compile(
    "(" + "|".join(map(re.escape, RATINGS_ZH)) + "|" +
    "|".join(r"\b" + re.escape(x) + r"\b" for x in RATINGS_EN) + ")")


def log(msg: str) -> None:
    print(msg, flush=True)


# ── 檔名解析 ────────────────────────────────────────────────────────────

_names: dict[str, str] | None = None


def stock_names() -> dict[str, str]:
    global _names
    if _names is None:
        _names = json.loads(NAMES_JSON.read_text(encoding="utf-8"))
    return _names


CODE_IN_NAME_RE = re.compile(r"(?<![\d.])(\d{4})(?:\s?TT|\.TW)?\s?(?=[一-鿿A-Za-z（(*])")


def parse_filename(name: str, day_folder: str) -> dict | None:
    """回 {broker, date 'YYYY-MM-DD', codes[]};不是個股相關就回 None。"""
    stem = re.sub(r"\.pdf$", "", name, flags=re.I)
    names = stock_names()
    codes = []
    for m in CODE_IN_NAME_RE.finditer(stem):
        c = m.group(1)
        if c in names and c not in codes:
            # 擋掉日期片段 (如 20261202 裡不會命中,因為前面 lookbehind 擋數字;這裡再擋「2026年」)
            if stem[m.end():m.end() + 1] in ("年", "Q", "H"):
                continue
            codes.append(c)
    if not codes:
        return None
    broker = None
    for key, disp in BROKERS:
        if key in stem:
            broker = disp
            break
    # 日期: 檔名 8 碼 → 6 碼 YYMMDD → 民國 7 碼 → 資料夾名
    date = None
    m = re.search(r"(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)", stem)
    if m:
        date = f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
    else:
        m = re.search(r"(?<!\d)(1[1-2]\d)(\d{2})(\d{2})(?!\d)", stem)       # 民國 1141002
        if m:
            date = f"{int(m.group(1)) + 1911}-{m.group(2)}-{m.group(3)}"
        else:
            m = re.search(r"(?<!\d)(2[4-9])(\d{2})(\d{2})(?!\d)", stem)    # 261103
            if m:
                date = f"20{m.group(1)}-{m.group(2)}-{m.group(3)}"
    if date:
        try:
            datetime.strptime(date, "%Y-%m-%d")
        except ValueError:
            date = None
    if not date and re.match(r"\d{4}-\d{2}-\d{2}$", day_folder):
        date = day_folder
    multi = len(codes) > 1 or bool(re.search(r"早報|晨訊|晨報|早會|晨會|產業|評析|週報|周報", stem))
    return {"broker": broker, "date": date, "codes": codes, "multi": multi}


# ── PDF 文字抽取 ─────────────────────────────────────────────────────────

_FORCE_COLLAPSE = False   # 中信字型固定把數字拆開,該券商一律合併 (extract_pdf 設定)


def _collapse_spaced_digits(t: str) -> str:
    """中信等券商字型會把數字拆成「1 5 3 .0」;中信一律合併,其他券商大量出現才合併,避免誤併表格欄位。"""
    if _FORCE_COLLAPSE or len(re.findall(r"\d [\d.,] [\d.,]", t)) >= 2:
        t = re.sub(r"(?<=[\d.,]) (?=[\d.,])", "", t)
    return t


def _page_columns(page) -> list[str]:
    """偵測頁面直向分欄 (左側欄/右正文),回各欄文字;偵測不到就回整頁。"""
    try:
        chars = [c for c in page.chars if c.get("text", "").strip()]
        if len(chars) < 80:
            return [page.extract_text() or ""]
        W = float(page.width)
        bins = [0] * 100
        for c in chars:
            a = int(max(0, min(99, c["x0"] / W * 100)))
            b = int(max(0, min(99, c["x1"] / W * 100)))
            for i in range(a, b + 1):
                bins[i] += 1
        # 找 15%~85% 之間密度最低且明顯低於平均的切點
        avg = sum(bins) / 100
        best = None
        for i in range(15, 86):
            if bins[i] <= avg * 0.08 and (best is None or bins[i] < bins[best]):
                best = i
        if best is None:
            return [page.extract_text() or ""]
        x = W * (best + 0.5) / 100
        left = page.crop((0, 0, x, page.height)).extract_text() or ""
        right = page.crop((x, 0, W, page.height)).extract_text() or ""
        return [left, right]
    except Exception:
        return [page.extract_text() or ""]


NUM = r"(?:NT\$|\$|＄|TWD)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)(?![0-9/.%])(?!\s*%)"
_TPW = r"目標價(?:格|位)?"
TP_PATTERNS = [
    # (regex, weight, group_index)  — 從 X 上修至 Y:取 Y
    # 「目標價從117元(3.0 x 26(F)PBR)上調至169元」「目標價⏎1,305 元調至779 元」(由/從可省、中間可夾括號)
    (re.compile(_TPW + r"[^\n0-9]{0,4}(?:由|從)?\s*(?:前次)?\s*" + NUM + r"\s*元?\s*(?:\([^)\n]{0,30}\))?[^\n0-9]{0,12}?(?:上修|下修|調升|調降|調整|上調|下調|提高|降低|調)\s*(?:至|為)\s*" + NUM), 3, 2),
    # 群益: 目標價 / 3 個月 X 元 / 12 個月 Y 元
    (re.compile(r"目標價\s*\n?\s*3\s*個月\s*[0-9,.]+\s*元\s*\n?\s*12\s*個月\s*" + NUM), 4, 1),
    # 敘述句: 目標價(維持|上修至|...) X 元
    (re.compile(_TPW + r"(?:維持|上修至|下修至|調升至|調降至|上調至|下調至|調整至|調整為|提高至|降低至|至|為|訂為|設為|設定為|維持在|可達)?\s*(?:NT\$|\$)?\s*" + NUM + r"\s*元"), 2, 1),
    (re.compile(r"(?:給予|設定|維持|調升|調降|上修|下修)目標價\s*" + NUM), 2, 1),
    # 表頭: 12個月目標價 (NT$) 1,900 / 目標價 (12 個月)：NT$21.0 / 目標價位 663元 / 目標價：7,950元
    (re.compile(r"(?:12\s*個月|6\s*個月|六個月)?" + _TPW + r"\s*(?:\(\s*12\s*個月\s*\)|\(NT\$\)|\(元\))?\s*[:：]?\s*" + NUM + r"(?:\s*元)?(?!\s*[0-9])"), 2, 1),
    # 永豐: 「收盤價 6個月目標價」下一行「NT$ 245.50 NT$ 274.00」
    (re.compile(r"收盤價\s+(?:6\s*個月)?目標價[^\n]*\n\s*NT\$\s*[0-9,.]+\s+NT\$\s*([0-9][0-9,]*(?:\.[0-9]+)?)"), 3, 1),
    # TP 230 / 12-month TP to NT$672 / TP raised to NT$6,000 / TP of TWD960
    (re.compile(r"\bTP\s*[:：]?\s*" + NUM), 2, 1),
    (re.compile(r"\bTP\b[^\n]{0,25}?(?:NT\$|TWD)\s*([0-9][0-9,]*(?:\.[0-9]+)?)"), 2, 1),
    (re.compile(r"[Pp]rice [Tt]arget\s*[:：]?\s*(?:\(\w+\))?\s*(?:NT\$|TWD)\s*([0-9][0-9,]*(?:\.[0-9]+)?)"), 3, 1),
    # 國票/兆豐: 「投資評等/目標價」下一行「買進 348」/「買進 $890」
    # 兆豐表頭中間多一行股名:「投資評等 目標價⏎國巨(2327)⏎買進 $779」
    (re.compile(r"投資評等\s*/?\s*目標價[^\n]*\n(?:[^\n]{0,20}\n)?\s*(?:" + "|".join(RATINGS_ZH) + r")\s*" + NUM), 3, 1),
]
# 表頭後面還接第二個數字 (如「目標價 195 220」前次/本次並列) 權重降低
MULTI_AFTER_RE = re.compile(r"^\s*(?:元)?\s+[0-9][0-9,.]*")
PREV_HINT_RE = re.compile(r"(前次|原先|原本|先前|前一次|舊|vs\.?|from)[^\n]{0,8}$")

PX_RE = re.compile(r"(?:前日)?收盤價\s*(?:\((?:元|NT\$)\)|[A-Z][a-z]+\s+\d{1,2}\s*\(NT\$\)|\(\s*\d{4}/[\d/]+\s*\))?\s*[:：]?\s*(?:NT\$)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)(?![0-9/])(?!\s*個月)")


def _num(s: str) -> float | None:
    try:
        v = float(s.replace(",", ""))
        return v if v > 0 else None
    except ValueError:
        return None


def _tp_candidates(text: str, px: float | None):
    """回 [(pos, value, weight)]。"""
    out = []
    for rx, w, gi in TP_PATTERNS:
        for m in rx.finditer(text):
            v = _num(m.group(gi))
            if v is None:
                continue
            if PREV_HINT_RE.search(text[max(0, m.start() - 12):m.start()]):
                continue
            # 兆豐:「前次投資建議：2026.07.31：⏎「買進」，目標價: $685」— 前次在上一行
            pre = text[max(0, m.start() - 60):m.start()]
            if "前次投資建議" in pre and "」" in text[max(0, m.start() - 6):m.start()]:
                continue
            if re.search(r"美元|US\$|美金", text[m.start():m.end() + 4]):
                continue
            ww = w
            if MULTI_AFTER_RE.match(text[m.end():m.end() + 12]) and gi == 1 and w == 2 and "元" not in m.group(0):
                ww = 0.6
            if v < 1 or (1990 <= v <= 2035 and float(v).is_integer() and not (px and 0.2 < v / px < 6)):
                continue
            if px and not (0.2 < v / px < 6):
                continue
            out.append((m.start(), v, ww))
    return out


def find_target(text: str, px: float | None) -> float | None:
    """單股報告:各錨點投票,同值累加,最高票者勝 (平手取先出現)。"""
    votes: dict[float, float] = defaultdict(float)
    first: dict[float, int] = {}
    for pos, v, w in _tp_candidates(text, px):
        votes[v] += w
        first[v] = min(first.get(v, pos), pos)
    if not votes:
        return None
    return max(votes, key=lambda v: (votes[v], -first[v]))


def find_target_nearest(seg: str) -> float | None:
    """晨訊段落:取最靠近股名的那個目標價 (段落裡可能混到下一檔)。"""
    c = _tp_candidates(seg, None)
    return min(c)[1] if c else None


def find_rating(text: str) -> str | None:
    for m in RATING_RE.finditer(text):
        line_start = text.rfind("\n", 0, m.start()) + 1
        line = text[line_start:m.start() + 40]
        if "評等分級" in line or "評等定義" in line or "前次" in text[max(0, m.start() - 10):m.start()]:
            continue
        r = m.group(1)
        return {"Hold": "持有"}.get(r, r)
    return None


def find_close(text: str) -> float | None:
    for m in PX_RE.finditer(text):
        v = _num(m.group(1))
        if v and v >= 3 and not (1990 <= v <= 2035 and v.is_integer()):
            return v
    return None


def _flat(t: str) -> str:
    """欄內文字斷行接回:中文之間的換行直接接,其他換行變空白。"""
    t = re.sub(r"(?<=[一-鿿，、（）「」：；])\n(?=\S)", "", t)
    t = re.sub(r"\n(?=[一-鿿，。、；：）」])", "", t)
    t = re.sub(r"[ \t]*\n[ \t]*", " ", t)
    return re.sub(r"\s{2,}", " ", t).strip()


SUM_KEY_RE = re.compile(r"目標價")
SUM_ADV_RE = re.compile(r"建議|評等|給予|維持|調升|調降|上修|下修|看好|Buy|買進|持股")


# 側欄/表格殘渣:「外資持股率 (%) 10.50」「融資餘額(張) 32,523」「市值 (百萬台幣) 6,730」等
_LABEL_VAL = r"[一-鿿A-Za-z/&]{1,12}\s*(?:\((?:%|NT\$[^)]*|US\$[^)]*|張|元|x|倍|百萬[^)]*|億[^)]*|十億[^)]*)\)|比率|比例|持股率|持股比)\s*[-−]?[\d.,/~]+(?:\s*[-−]?[\d.,/~]+)*"
JUNK_RES = [
    re.compile(_LABEL_VAL),
    re.compile(r"報告日期\s*評等\s*目標價"),
    re.compile(r"【前次投資建議】[^【➢]*?[\d,.]+"),
    re.compile(r"【大盤指數/股價】\s*[\d.,]+\s*/\s*[\d.,]+"),
    re.compile(r"前次評等日期\s*[:：]?\s*[\d/]+"),
    re.compile(r"大盤指數\s*[\d.,]+(?:\s+[\d.,]+)?"),
    re.compile(r"個股與大盤走勢|股價表現\s*&\s*PE/PB|股價相對大盤走勢|近期報告日期、評等及前日股價|公司基本資[訊料]|交易資[訊料]|焦點內容|重點摘要"),
    re.compile(r"(?:外資|投信|董監|自營商)持股(?:比率|比例|率|比)?\s*(?:\(%\))?\s*[\d.]+"),
    re.compile(r"52\s*週[高低]價\s*[\d.,]+"),
    re.compile(r"\b\d{1,2}/\d{1,2}/20\d{2}\s+(?:Buy|Trading Buy|買進|中立)\s+[\d.,]+"),
    re.compile(r"[\w.]+@[\w.]+\.(?:com|tw)(?:\.tw)?"),
    re.compile(r"研\s*究\s*員\s*[:：][^\s]{2,12}(?:\([^)]*\))?"),
]


# 只扣分不刪除:頁首/報告抬頭、雙欄交錯亂碼 (「(2025/0隱9/2含4漲)」)、PDF 私用區符號
HEADER_RE = re.compile(r"個股報告|公司研究報告|研\s*究\s*報\s*告|報告日期|Fubon Research|公司速報|投\s*資\s*速\s*報|"
                       r"個股聚焦|產業類別|前日收盤價|收盤價|潛在漲幅|台灣股市|\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日")
GARBLE_RE = re.compile(r"[一-鿿][\d/]{1,2}[一-鿿][\d/]|[-]|(?:[一-鿿] ){4,}")


def _junk_score(s: str) -> int:
    n = sum(len(rx.findall(s)) for rx in JUNK_RES)
    n += 2 * len(HEADER_RE.findall(s)) + 3 * len(GARBLE_RE.findall(s))
    n += len(re.findall(r"(?:\s[0-9.,%()\-]+){3,}", s))       # 連續數字欄位
    n += len(re.findall(r"[一-鿿][0-9][0-9.,]{3,}[一-鿿]", s)) // 2
    return n


def clean_summary(s: str | None) -> str | None:
    """拿掉側欄殘渣、收尾截斷。對舊資料重跑也安全 (idempotent)。"""
    if not s:
        return s
    s = s.rstrip("…")
    s = re.sub(r"[-]", " ", s)       # PDF 私用區符號
    for rx in JUNK_RES:
        s = rx.sub(" ", s)
    s = re.sub(r"\s{2,}", " ", s).strip()
    s = re.sub(r"^[^一-鿿A-Za-z(（「]+", "", s)       # 開頭殘留的數字/符號
    s = re.sub(r"^[，。、；：）」]+", "", s)
    if len(s) < 15:
        return None
    return s if len(s) <= SUMMARY_MAX else s[:SUMMARY_MAX - 1] + "…"


def find_summary(cols: list[str]) -> str | None:
    """在各欄(及整頁)找「含目標價+建議/評等」的句子,選殘渣最少的 (不足 60 字補前一句)。"""
    best = None
    for col in cols:
        flat = _flat(col)
        sents = [s.strip() for s in re.split(r"(?<=[。！])|(?=[➢⚫●◆▼])", flat) if s and s.strip()]
        for i, s in enumerate(sents):
            if not (SUM_KEY_RE.search(s) and SUM_ADV_RE.search(s)) or len(s) < 20:
                continue
            if re.search(r"評等分級|預期未來六個月股價|潛在上漲空間計算而得", s):
                continue
            s2 = re.sub(r"^[^一-鿿]*", "", s)
            if len(s2) < 60 and i > 0:
                prev = re.sub(r"^[^一-鿿➢⚫●◆▼]*", "", sents[i - 1]).lstrip("➢⚫●◆▼ ")
                if 10 <= len(prev) <= 120 and _junk_score(prev) == 0:
                    s2 = prev + s2
            s2 = s2.lstrip("➢⚫●◆▼ ")
            score = (_junk_score(s2), abs(min(len(s2), 200) - 110))
            if best is None or score < best[0]:
                best = (score, s2)
    if not best:
        return None
    return clean_summary(best[1])


OTHER_HDR_RE = re.compile(r"(?<!\d)(\d{4})(?:\s*TT\b|\.TW\b|\s*[)）])")


def _segments(text: str, code: str, name: str | None, maxlen: int = 1500) -> list[str]:
    """多股晨訊:以股號/股名為起點,切到下一檔股票表頭 (另一個「(1234)」「1234 TT」) 為止。"""
    alts = [rf"(?<!\d){code}(?!\d)"]
    if name and len(name) >= 2:
        alts.append(re.escape(name))
    hdr = re.compile("|".join(alts))
    segs = []
    for m in hdr.finditer(text):
        end = min(len(text), m.start() + maxlen)
        for o in OTHER_HDR_RE.finditer(text, m.end() + 20, end):
            if o.group(1) != code:
                end = o.start()
                break
        segs.append(text[m.start():end])
    return segs


def extract_pdf(data: bytes, codes: list[str], multi: bool | None = None,
                broker: str | None = None) -> dict[str, dict]:
    """回 {code: {tp, r, px, s}}。

    單股報告 (檔名一檔且頁數少):前兩頁全文投票取目標價;抽不到目標價但有評等也回 (tp=None)。
    多股晨訊:逐檔切段落取最近的目標價;同一份文件多檔抽到同一個目標價 = 段落切錯,全丟。
    """
    global _FORCE_COLLAPSE
    _FORCE_COLLAPSE = broker == "中信"
    out: dict[str, dict] = {}
    names = stock_names()
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        n = len(pdf.pages)
        if multi is None:
            multi = len(codes) > 1 or n > 15
        if not multi:
            pages = pdf.pages[:2]
            raw = [_collapse_spaced_digits(p.extract_text() or "") for p in pages]
            text = "\n".join(raw)
            px = find_close(raw[0]) if raw else None
            tp = find_target(text, px)
            rating = find_rating(raw[0]) if raw else None
            if tp is None and rating is None:
                return out
            cols = [_collapse_spaced_digits(c) for c in _page_columns(pages[0])] if pages else []
            out[codes[0]] = {
                "tp": None if tp is None else (int(tp) if float(tp).is_integer() else round(tp, 2)),
                "r": rating, "px": px,
                "s": find_summary(cols + raw),
            }
            return out
        raw = [_collapse_spaced_digits(p.extract_text() or "") for p in pdf.pages[:60]]
    text = "\n".join(raw)
    for code in codes:
        for seg in _segments(text, code, names.get(code)):
            tp = find_target_nearest(seg)
            if tp is None or tp < 5:
                continue
            out[code] = {
                "tp": int(tp) if float(tp).is_integer() else round(tp, 2),
                "r": find_rating(seg[:500]),
                "px": find_close(seg),
                "s": find_summary([seg]),
            }
            break
    cnt = defaultdict(int)
    for r in out.values():
        cnt[r["tp"]] += 1
    return {c: r for c, r in out.items() if cnt[r["tp"]] == 1}


# ── Drive ───────────────────────────────────────────────────────────────

def _download(file_id: str) -> bytes:
    from lib import drive
    from googleapiclient.http import MediaIoBaseDownload
    svc = drive._get_service()
    req = svc.files().get_media(fileId=file_id, supportsAllDrives=True)
    buf = io.BytesIO()
    dl = MediaIoBaseDownload(buf, req, chunksize=8 * 1024 * 1024)
    done = False
    while not done:
        _s, done = dl.next_chunk()
    return buf.getvalue()


def _work(job):
    """子程序:下載+抽取 (每個程序各自建 Drive client;httplib2 不能跨執行緒共用)。"""
    fid, codes, multi, broker = job
    try:
        data = _download(fid)
        return fid, extract_pdf(data, codes, True if multi else None, broker), None
    except Exception as e:
        return fid, {}, f"{type(e).__name__} {str(e)[:120]}"


def list_day_folders(root: str, days: int | None) -> list[dict]:
    from lib import drive
    subs = drive.list_children(root, mime_filter=FOLDER_MIME)
    if days is None:
        return subs
    cutoff = (datetime.now(TPE) - timedelta(days=days)).strftime("%Y-%m-%d")
    # 資料夾名多為 YYYY-MM-DD;非日期名 (Temp 等) 一律掃 (檔案少)
    return [s for s in subs if not re.match(r"\d{4}-\d{2}-\d{2}$", s["name"]) or s["name"] >= cutoff]


# ── main ────────────────────────────────────────────────────────────────

def load_json(p: Path, default):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def run(args) -> int:
    from lib import drive
    out = load_json(OUT_JSON, {"stocks": {}})
    stocks: dict[str, list] = out.get("stocks", {})
    seen: set[str] = set(load_json(SEEN_JSON, []))
    seen0 = len(seen)

    folders = list_day_folders(args.root, None if args.full else args.days)
    log(f"掃 {len(folders)} 個日期資料夾 ({'全部' if args.full else f'近 {args.days} 天'})")
    todo = []
    for f in folders:
        for x in drive.list_children(f["id"]):
            if not x["name"].lower().endswith(".pdf"):
                continue
            if x["id"] in seen and not (args.redo_broker and args.redo_broker in x["name"]):
                continue
            meta = parse_filename(x["name"], f["name"])
            if not meta:
                seen.add(x["id"])          # 非個股報告,記下來以後不再判斷
                continue
            todo.append((x, meta))
    if args.limit:
        todo = todo[:args.limit]
    log(f"待處理個股 PDF: {len(todo)}")

    added = 0
    t0 = time.time()
    jobs = [(x["id"], meta["codes"], meta["multi"], meta["broker"]) for x, meta in todo]
    with ProcessPoolExecutor(max_workers=args.workers) as ex:
        for i, ((x, meta), (fid, res, err)) in enumerate(zip(todo, ex.map(_work, jobs, chunksize=4)), 1):
            if err:
                # 下載失敗不記 seen (下次重試);PDF 本身壞掉才記,免得每天重抓
                log(f"  ! {x['name']}: {err}")
                if "PDFSyntaxError" in err or "PdfminerException" in err or "PSEOF" in err:
                    seen.add(fid)
                continue
            seen.add(fid)
            for code, r in res.items():
                rec = {"b": meta["broker"] or "其他", "d": meta["date"], "tp": r["tp"], "r": r["r"],
                       "px": r["px"], "s": r["s"], "id": fid}
                lst = stocks.setdefault(code, [])
                lst[:] = [e for e in lst if e.get("id") != fid]
                lst.append(rec)
                added += 1
            if args.verbose or i % 100 == 0:
                log(f"  [{i}/{len(todo)}] {time.time() - t0:.0f}s {x['name'][:60]} → "
                    + ", ".join(f"{c}:{r['tp']}" for c, r in res.items()))
            if i % 500 == 0 and not args.dry_run:      # 長時間回補途中存檔,斷掉可續跑
                _save(stocks, seen)

    log(f"新增 {added} 筆目標價")
    if len(seen) == seen0:
        log("沒有新檔,不寫檔")
    elif not args.dry_run:
        _save(stocks, seen)
    return 0


def _drop_tp_outliers(lst: list) -> None:
    """沒股價可比的,跟同檔前後 90 天其他券商目標價中位數比,差 3 倍以上視為抽錯。"""
    def day(e):
        try:
            return datetime.strptime(e.get("d") or "", "%Y-%m-%d")
        except ValueError:
            return None
    for e in lst:
        if not e.get("tp") or e.get("px") or not day(e):
            continue
        peers = sorted(o["tp"] for o in lst if o is not e and o.get("tp") and o["b"] != e["b"]
                       and day(o) and abs((day(o) - day(e)).days) <= 90)
        if len(peers) >= 2:
            med = peers[len(peers) // 2]
            if not (0.3 < e["tp"] / med < 3.3):
                e["tp"] = None


def _save(stocks: dict, seen: set) -> None:
    cutoff = (datetime.now(TPE) - timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d")
    clean = {}
    for code, lst in stocks.items():
        lst = [e for e in lst if (e.get("d") or "9999") >= cutoff]
        # 同券商同日同目標價 (晨訊重複轉載同一份) 只留一筆
        uniq = {}
        for e in lst:
            if e.get("px") and e.get("tp"):
                r = e["tp"] / e["px"]
                if not (0.2 < r < 5):       # 差 5 倍以上 = 目標價抽錯 (抓到頁碼/評等序號/別檔數字)
                    e["tp"] = None
                elif not (1 / 3 < r < 3):   # 3~5 倍 = 股價抽錯的機率較高,只藏股價
                    e["px"] = None
        _drop_tp_outliers(lst)
        for e in sorted(lst, key=lambda e: (e.get("d") or ""), reverse=True):
            uniq.setdefault((e["b"], e.get("d"), e["tp"]), e)
        if uniq:
            clean[code] = list(uniq.values())
    OUT_JSON.write_text(json.dumps(
        {"updated": datetime.now(TPE).strftime("%Y-%m-%d %H:%M"), "stocks": dict(sorted(clean.items()))},
        ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    SEEN_JSON.write_text(json.dumps(sorted(seen), separators=(",", ":")), encoding="utf-8")
    log(f"寫入 {OUT_JSON.name}: {len(clean)} 檔 / {sum(len(v) for v in clean.values())} 筆")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=DEFAULT_ROOT_FOLDER_ID)
    ap.add_argument("--days", type=int, default=7, help="增量模式掃近幾天的日期資料夾")
    ap.add_argument("--full", action="store_true", help="掃全部日期資料夾")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--redo-broker", help="已處理過的檔,檔名含此券商名的也重抽 (修規則後用,搭配 --full)")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--verbose", action="store_true")
    ap.add_argument("--test", nargs="+", help="本機 PDF 測試 (檔名需符合 Drive 命名)")
    args = ap.parse_args()
    if args.test:
        for p in args.test:
            name = Path(p).name
            meta = parse_filename(name, "")
            print(f"== {name}\n   meta={meta}")
            if meta:
                for c, r in extract_pdf(Path(p).read_bytes(), meta["codes"], True if meta["multi"] else None, meta["broker"]).items():
                    print(f"   {c}: {r}")
        return 0
    return run(args)


if __name__ == "__main__":
    raise SystemExit(main())
