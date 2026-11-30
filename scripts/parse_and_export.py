"""Step 3 主編排:
  1. 從 Drive 下載 8 個 CSV (假設 fetch_stocks.py 剛跑完)
  2. 跑 5 個 parser → db_rows + daily_values
  3. Upsert 到 Supabase (5 張表)
  4. 讀既有 data/all-data.json,合併 5 個 timeseries key (今日 column)
  5. 從 Google Sheet 讀 5 個非-CSV key 覆蓋
  6. 寫回 data/all-data.json
  7. 寫 fetch_runs 監控紀錄

跑法 (從 scripts/ 目錄):
  python parse_and_export.py                   # 抓今天 (台北)
  python parse_and_export.py 20260424          # 補抓特定日期
  python parse_and_export.py --dry-run         # 不寫 DB / 不寫 JSON
  python parse_and_export.py --skip-db         # 不寫 Supabase
  python parse_and_export.py --skip-sheet      # 跳過 5 個 Sheet (debug)
  python parse_and_export.py --skip-json       # 不寫 data/all-data.json

Dev mode (本機沒 Drive 憑證時):
  $env:DRIVE_FROM_FIXTURES = "1"
  python parse_and_export.py 20260424 --skip-db --skip-sheet
  → CSV 改從 scripts/tests/fixtures/ 讀,只寫本地 JSON
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import traceback
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

# Windows console UTF-8
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass

# 讓 `python parse_and_export.py` 在 scripts/ 跑得起來
SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

# 自動載入 scripts/.env (本機開發用; GitHub Actions 已注入 secrets 不會被覆蓋)
try:
    from dotenv import load_dotenv
    load_dotenv(SCRIPTS_DIR / ".env", override=False)
except ImportError:
    pass  # 沒裝 python-dotenv 也能跑,前提是 env 已外部設好

from lib import cbas_calendar, drive, sheets, status_sheets, supabase_client, telegram, timeseries_merge, yuanta_issuance, yuanta_report  # noqa: E402
from parsers import cb_inst, cb_price, margin_trading, stock_inst, stock_price  # noqa: E402

# 直接爬網頁的 fallback (當 Drive 沒檔時用,例如當日 TWSE T86 16:00 才公布,
# GAS HealthCheck 隔天 09:30 才抓)。fetch_stocks.py 有完整的 anti-bot 邏輯
# (referer 暖身/cookie/重試),這裡 import 來重用。
import fetch_stocks  # noqa: E402

REPO_ROOT = SCRIPTS_DIR.parent
DATA_JSON = REPO_ROOT / "data" / "all-data.json"
TAIPEI = timezone(timedelta(hours=8))

# ── 6 CSV 來源 ────────────────────────────────────────────────────────
SOURCES = [
    {
        "folder_key": "STOCK_INST_TWSE",
        "filename": "TWSE_T86_{date}.csv",
        "parser": stock_inst,
        "kwargs": {"market": "TWSE"},
        "label": "個股法人(上市)",
    },
    {
        "folder_key": "STOCK_INST_TPEX",
        "filename": "TPEx_T86_{date}.csv",
        "parser": stock_inst,
        "kwargs": {"market": "TPEX"},
        "label": "個股法人(上櫃)",
    },
    {
        "folder_key": "STOCK_PRICE_TWSE",
        "filename": "TWSE-Daily-{date}.csv",
        "parser": stock_price,
        "kwargs": {"market": "TWSE"},
        "label": "個股交易(上市)",
    },
    {
        "folder_key": "STOCK_PRICE_TPEX",
        "filename": "TPEx-EW-{date}.csv",
        "parser": stock_price,
        "kwargs": {"market": "TPEX"},
        "label": "個股交易(上櫃)",
    },
    {
        "folder_key": "CB_PRICE",
        "filename": "RSta0113.{date}-C.csv",
        "parser": cb_price,
        "kwargs": {},
        "label": "CB 每日交易",
    },
    {
        "folder_key": "CB_INST",
        "filename": "ThreePrimaryCB_{date}.csv",
        "parser": cb_inst,
        "kwargs": {},
        "label": "CB 每日法人",
    },
    {
        "folder_key": "MARGIN_TWSE",
        "filename": "MI_MARGN_STOCK_{date}.csv",
        "parser": margin_trading,
        "kwargs": {"market": "TWSE"},
        "label": "融資融券(上市)",
    },
    {
        "folder_key": "MARGIN_TPEX",
        "filename": "RSTA3106_{date}.csv",
        "parser": margin_trading,
        "kwargs": {"market": "TPEX"},
        "label": "融資融券(上櫃)",
    },
]

# ── 5 個 Sheet 來源 (對齊 js/config.js DATA_SOURCES) ──────────────────
SHEET_SOURCES = [
    {"key": "cbDailyReport",
     "sheet_id": "1kAExOpabAvR2gsbTyNoM_oGWSZXHkiFm_60FH_6DTbw",
     "gid": "803170134", "name": "CB交易日報"},
    {"key": "fubonPrimary",
     "sheet_id": "1kAExOpabAvR2gsbTyNoM_oGWSZXHkiFm_60FH_6DTbw",
     "gid": "953953291", "name": "富邦CB初級"},
    {"key": "yuantaPrimary",
     "sheet_id": "1kAExOpabAvR2gsbTyNoM_oGWSZXHkiFm_60FH_6DTbw",
     "gid": "1557790812", "name": "元大CB初級"},
    {"key": "stockIndustry",
     "sheet_id": "1JdhzgbEWFlJwYA_7WYxhQxYIV2gadvXfK4-zv0timvA",
     "gid": "699020116", "name": "公司主檔"},
    {"key": "stockNews",
     "sheet_id": "1kAExOpabAvR2gsbTyNoM_oGWSZXHkiFm_60FH_6DTbw",
     "gid": "1094399736", "name": "新聞資訊"},
]

CONFLICT_KEY = {
    "stock_quotes": "trade_date,market,stock_id",
    "stock_inst":   "trade_date,market,stock_id",
    "stock_margin": "trade_date,market,stock_id",
    "cb_quotes":    "trade_date,cb_id",
    "cb_inst":      "trade_date,cb_id",
}

# 個股 timeseries 必須過濾,否則 T86 / 融資融券把全部權證都塞進來會把 JSON 暴衝。
# CB 來源量小,不過濾。
FILTERED_TIMESERIES_KEYS = {"stockTrading", "cbInstitutional", "marginTrading"}


# ── 共用工具 ──────────────────────────────────────────────────────────
def log(msg: str) -> None:
    ts = datetime.now(TAIPEI).strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)


def parse_date_arg(arg: Optional[str]) -> str:
    if arg:
        s = arg.replace("-", "")
        if len(s) != 8 or not s.isdigit():
            raise SystemExit(f"日期格式錯誤: {arg!r}; 預期 YYYYMMDD")
        return s
    now = datetime.now(TAIPEI)
    # GHA cron 偶爾延遲跨午夜,00:00-05:59 TPE 視為前一日
    if now.hour < 6:
        now = now - timedelta(days=1)
    return now.strftime("%Y%m%d")


def _to_iso(yyyymmdd: str) -> str:
    return f"{yyyymmdd[:4]}-{yyyymmdd[4:6]}-{yyyymmdd[6:8]}"


def _record(trade_date: str, source: str, phase: str, status: str,
            *, count: Optional[int] = None, error: Optional[str] = None,
            enabled: bool = True) -> None:
    """寫 fetch_runs;不影響主流程。enabled=False 時 silent skip。"""
    if not enabled:
        return
    if not os.environ.get("SUPABASE_URL"):
        return
    try:
        supabase_client.record_run(
            trade_date=_to_iso(trade_date),
            source=source, phase=phase, status=status,
            row_count=count, error_msg=error,
        )
    except Exception:
        pass


# ── Phase 1: Drive 下載 + 解析 ────────────────────────────────────────
def fetch_and_parse(trade_date: str, *, record_db: bool):
    """回傳 (parsed_results, source_states)。

    parsed_results: dict[timeseries_key, ParsedSource] — 同 ts_key 已合併
    source_states:  list of {folder_key, label, fetch, parse, rows} — 給 TG 摘要用
    """
    folder_map = drive.folder_map()
    parsed: dict[str, Any] = {}
    states: list[dict[str, Any]] = []

    for spec in SOURCES:
        fk = spec["folder_key"]
        st: dict[str, Any] = {
            "folder_key": fk, "label": spec["label"],
            "fetch": "skip", "parse": "skip", "rows": None,
        }
        states.append(st)

        filename = spec["filename"].format(date=trade_date)
        folder_id = folder_map.get(fk)
        if not folder_id:
            log(f"  ⚠️  {fk}: 缺 DRIVE_FOLDERS 對應,跳過")
            continue

        log(f"  ↓ {spec['label']}: {filename}")
        blob: bytes | None = None
        source_kind = "drive"  # 'drive' or 'scrape'
        try:
            blob = drive.download(folder_id, filename)
        except Exception as e:
            log(f"     ✗ Drive 下載失敗: {e}")

        # Drive 沒檔 → fallback 直接爬網頁 (用 fetch_stocks 既有的 anti-bot 邏輯)
        if blob is None:
            log(f"     ↳ Drive 沒檔,改直接爬網頁...")
            try:
                rule = fetch_stocks.SOURCE_RULES[fk]
                raw = fetch_stocks.fetch_source(rule, trade_date)
                if raw is None:
                    log(f"     ✗ 直接爬: 該日無資料 (假日 / 尚未公布)")
                    st["fetch"] = "fail"
                    _record(trade_date, fk, "fetch", "fail",
                            error="not in Drive and source returned no data",
                            enabled=record_db)
                    continue
                blob = fetch_stocks.prepare_upload_bytes(rule, raw)
                source_kind = "scrape"
                log(f"     ✓ 直接爬成功 ({len(blob):,} bytes)")
            except Exception as e:
                log(f"     ✗ 直接爬失敗: {e}")
                st["fetch"] = "fail"
                _record(trade_date, fk, "fetch", "fail",
                        error=f"drive miss + scrape fail: {e}",
                        enabled=record_db)
                continue
        else:
            log(f"     ↳ {len(blob):,} bytes (drive)")

        st["fetch"] = "ok" if source_kind == "drive" else "scrape"

        try:
            result = spec["parser"].parse(
                blob, trade_date=trade_date, **spec["kwargs"])
        except Exception as e:
            log(f"     ✗ 解析失敗: {e}")
            log(traceback.format_exc())
            st["parse"] = "fail"
            _record(trade_date, fk, "parse", "fail",
                    error=str(e), enabled=record_db)
            continue
        st["parse"] = "ok"
        st["rows"] = result.row_count
        log(f"     ✓ parsed {result.row_count:,} rows")
        _record(trade_date, fk, "parse", "ok",
                count=result.row_count, enabled=record_db)

        ts_key = result.timeseries_key
        if ts_key in parsed:
            existing = parsed[ts_key]
            existing.db_rows.extend(result.db_rows)
            existing.daily_values.update(result.daily_values)
            existing.stock_names.update(result.stock_names)
        else:
            parsed[ts_key] = result

    return parsed, states


# ── Phase 2: Supabase upsert ──────────────────────────────────────────
def upsert_all(trade_date: str, parsed: dict, *, record_db: bool) -> list[dict]:
    """回傳 db_states: list of {table, status, rows}。"""
    states: list[dict] = []
    for ts_key, result in parsed.items():
        n_rows = len(result.db_rows)
        if n_rows == 0:
            log(f"  ⚠️  {result.db_table}: 0 rows,跳過 upsert")
            states.append({"table": result.db_table, "status": "skip", "rows": 0})
            continue
        try:
            written = supabase_client.upsert_rows(
                table=result.db_table,
                rows=result.db_rows,
                on_conflict=CONFLICT_KEY[result.db_table],
            )
            log(f"  ✓ {result.db_table}: upserted {written:,} rows")
            _record(trade_date, result.db_table, "upsert", "ok",
                    count=written, enabled=record_db)
            states.append({"table": result.db_table, "status": "ok", "rows": written})
        except Exception as e:
            log(f"  ✗ {result.db_table} upsert 失敗: {e}")
            log(traceback.format_exc())
            _record(trade_date, result.db_table, "upsert", "fail",
                    error=str(e), enabled=record_db)
            states.append({"table": result.db_table, "status": "fail", "rows": None})
    return states


def _existing_stock_ids(existing: list, n_cats: int) -> set[str]:
    """從既有 timeseries 萃取 stock_id 集合,當作篩選白名單。"""
    if not existing or len(existing) < 2:
        return set()
    out: set[str] = set()
    i = 1
    while i < len(existing):
        sid = str(existing[i][0]).strip() if existing[i] else ""
        if sid:
            out.add(sid)
        i += n_cats
    return out


def _primary_market_stock_ids(all_data: dict) -> set[str]:
    """從初級市場 / 已發行 CB 資料抽出對應 stockCode (cbCode 前 4 碼)。

    來源:
      fubonPrimary (row[0] = cbCode)
      yuantaPrimary (row[2] = cbCode)
      cbasCalendar.events / issuedInfo
    """
    codes: set[str] = set()

    def add(cb: Any) -> None:
        s = str(cb or "").strip()
        if s.isdigit() and len(s) >= 4:
            codes.add(s[:4])

    for r in (all_data.get("fubonPrimary") or []):
        if r:
            add(r[0] if len(r) > 0 else "")
    for r in (all_data.get("yuantaPrimary") or []):
        if r:
            add(r[2] if len(r) > 2 else "")
    cal = all_data.get("cbasCalendar") or {}
    for ev in (cal.get("events") or []):
        add(ev.get("cbCode"))
    for cb in (cal.get("issuedInfo") or {}):
        add(cb)
    return codes


def filter_to_whitelist(parsed: dict, all_data: dict) -> set[str]:
    """對 stockTrading / cbInstitutional 做白名單篩選 (in-place)。
    回傳本次計算出的 whitelist (給 log_whitelist 用)。

    篩選來源:
      - 既有 all-data.json 兩個 key 內的 stock_id 集合
      - 初級市場 / 已發行 CB 對應的 stockCode (還沒上 CB 的也要追蹤)
    """
    whitelist: set[str] = set()
    for ts_key in FILTERED_TIMESERIES_KEYS:
        result = parsed.get(ts_key)
        existing = all_data.get(ts_key)
        n_cats = len(result.timeseries_categories) if result else 3
        whitelist |= _existing_stock_ids(existing or [], n_cats)

    # 初級市場 / CBAS 已發行對應股 (還沒進過 stockTrading 的也要追蹤)
    pm = _primary_market_stock_ids(all_data)
    added = pm - whitelist
    if added:
        log(f"  初級市場標的: +{len(added)} 檔合併進白名單")
    whitelist |= pm

    if not whitelist:
        log("  ⚠️  既有 all-data.json 無白名單 stock_id,跳過篩選 (首次跑)")
        return whitelist

    log(f"  白名單 (CB-linked + 初級市場): {len(whitelist):,} 檔")

    for ts_key in FILTERED_TIMESERIES_KEYS:
        result = parsed.get(ts_key)
        if not result:
            continue
        before_dv = len(result.daily_values)
        before_db = len(result.db_rows)
        result.daily_values = {
            sid: vals for sid, vals in result.daily_values.items()
            if sid in whitelist
        }
        result.db_rows = [r for r in result.db_rows if r["stock_id"] in whitelist]
        result.stock_names = {
            sid: name for sid, name in result.stock_names.items()
            if sid in whitelist
        }
        log(f"  ↳ {ts_key}: 個股 {before_dv:,} → {len(result.daily_values):,}, "
            f"DB rows {before_db:,} → {len(result.db_rows):,}")

    return whitelist


# ── Phase 3: 合併 4 個 timeseries 進 all-data.json ─────────────────────
def merge_into_alldata(all_data: dict, parsed: dict) -> None:
    for ts_key, result in parsed.items():
        existing = all_data.get(ts_key)
        merged = timeseries_merge.merge(existing, result)
        all_data[ts_key] = merged
        log(f"  ⊕ {ts_key}: {len(merged):,} 列 "
            f"(header + {len(result.daily_values):,} stocks "
            f"× {len(result.timeseries_categories)} categories)")


# ── Phase 4: 從 Sheet 讀 5 個非-CSV key ────────────────────────────────
def fetch_sheets(trade_date: str, all_data: dict, *,
                 record_db: bool) -> list[dict]:
    """回傳 sheet_states: list of {key, name, status, rows}。"""
    states: list[dict] = []
    for spec in SHEET_SOURCES:
        log(f"  ↓ Sheet {spec['name']} ({spec['key']})")
        try:
            arr = sheets.fetch(spec["sheet_id"], spec["gid"])
            all_data[spec["key"]] = arr
            log(f"     ✓ {len(arr):,} 列")
            _record(trade_date, spec["key"], "fetch", "ok",
                    count=len(arr), enabled=record_db)
            states.append({"key": spec["key"], "name": spec["name"],
                           "status": "ok", "rows": len(arr)})
        except Exception as e:
            log(f"     ✗ {e}")
            _record(trade_date, spec["key"], "fetch", "fail",
                    error=str(e), enabled=record_db)
            states.append({"key": spec["key"], "name": spec["name"],
                           "status": "fail", "rows": None})
    return states


# ── Phase 4.6: 元大證選擇權 xlsx → yuantaReport ──────────────────────
YUANTA_STALE_DAYS = 10   # 元大約每週一份,超過此天數視為異常


def fetch_yuanta_report(trade_date: str, all_data: dict, *,
                        record_db: bool) -> dict:
    """從 Drive 撈最新一份元大證選擇權 xlsx,解析後覆寫 all_data['yuantaReport']。

    每日跑時都要拉最新檔 (callDate / 轉換價調整等高警示資訊變化快)。
    失敗時不擋主流程,保留前次 yuantaReport (避免清空)。
    回傳 status dict {status, reportDate, basicCount, ...} 給 TG 摘要。
    """
    log("  ↓ 元大證選擇權 xlsx (yuantaReport)")
    try:
        folder_id = (os.environ.get("YUANTA_REPORT_FOLDER_ID")
                     or yuanta_report.DEFAULT_FOLDER_ID)
        date_str, blob = yuanta_report.fetch_latest_xlsx(folder_id)
        log(f"     ✓ Drive 取到 元大證選擇權{date_str}.xlsx ({len(blob):,} bytes)")
        result = yuanta_report.parse_xlsx(blob, report_date=date_str)
        bi = len(result.get("basicInfo") or {})
        cr = len(result.get("callRights") or [])
        cs = len(result.get("conversionStop") or [])
        log(f"     ✓ 解析: basicInfo={bi:,} callRights={cr} conversionStop={cs}")
        all_data["yuantaReport"] = result
        _record(trade_date, "yuantaReport", "fetch", "ok",
                count=bi, enabled=record_db)
        # 檔案日期落後太多 = 元大檔名/資料夾可能又變了 (曾因檔名改版悄悄用舊檔兩個多月)
        age = None
        try:
            age = (datetime.strptime(trade_date, "%Y%m%d")
                   - datetime.strptime(date_str, "%Y%m%d")).days
        except ValueError:
            pass
        stale = age is not None and age > YUANTA_STALE_DAYS
        if stale:
            log(f"     ⚠️  元大 xlsx 日期 {date_str} 落後 {age} 天 "
                f"(> {YUANTA_STALE_DAYS}),請檢查 Drive 檔名/資料夾")
        return {"status": "ok", "reportDate": date_str,
                "basicCount": bi, "callRights": cr, "conversionStop": cs,
                "ageDays": age, "stale": stale}
    except Exception as e:  # noqa: BLE001
        log(f"     ✗ {e}")
        _record(trade_date, "yuantaReport", "fetch", "fail",
                error=str(e), enabled=record_db)
        return {"status": "fail", "error": str(e)}


# ── Phase 4.7: 統一 CBAS 日曆 (已發行 + 預計發行 xlsx) ────────────────
def fetch_cbas_calendar(trade_date: str, all_data: dict, *,
                        record_db: bool) -> dict:
    """從 Drive 撈最新一對 CBAS xlsx,解析成 calendar events 寫入
    all_data['cbasCalendar']。失敗保留前次資料,不擋主流程。"""
    log("  ↓ 統一 CBAS 日曆 xlsx (已發行 + 預計發行)")
    try:
        folder_id = (os.environ.get("CBAS_CALENDAR_FOLDER_ID")
                     or cbas_calendar.DEFAULT_FOLDER_ID)
        result = cbas_calendar.fetch_and_parse(folder_id)
        n = len(result.get("events") or [])
        log(f"     ✓ reportDate={result.get('reportDate')}, events={n:,}")

        # 元大「發行案件」核對 + 補充 (統一為主,元大補缺漏並標記差異)。
        # 失敗不擋日曆主流程。
        cc: dict = {}
        try:
            yfolder = (os.environ.get("YUANTA_ISSUANCE_FOLDER_ID")
                       or yuanta_issuance.DEFAULT_FOLDER_ID)
            ydata = yuanta_issuance.fetch_and_parse(yfolder)
            cc = yuanta_issuance.crosscheck_and_merge(result, ydata)
            n = len(result.get("events") or [])  # 補充後重算
            log(f"     ✓ 元大核對 {cc.get('reportDate')}: 一致{cc['consistent']} "
                f"補充{cc['supplied']} 不符{len(cc['mismatches'])} "
                f"僅元大{len(cc['onlyYuanta'])} → events={n:,}")
        except Exception as e:  # noqa: BLE001
            log(f"     ⚠️  元大發行案件核對失敗 (不擋日曆): {e}")

        all_data["cbasCalendar"] = result
        _record(trade_date, "cbasCalendar", "fetch", "ok",
                count=n, enabled=record_db)
        return {"status": "ok", "reportDate": result.get("reportDate"),
                "events": n,
                "yuantaDate": cc.get("reportDate"),
                "yuantaSupplied": cc.get("supplied"),
                "yuantaMismatch": len(cc.get("mismatches") or []),
                "yuantaOnly": len(cc.get("onlyYuanta") or [])}
    except Exception as e:  # noqa: BLE001
        log(f"     ✗ {e}")
        _record(trade_date, "cbasCalendar", "fetch", "fail",
                error=str(e), enabled=record_db)
        return {"status": "fail", "error": str(e)}


# ── Phase 4.76: 缺漏的 CB 拆解日用上市櫃日推算 ─────────────────────────
def derive_missing_aso(all_data: dict) -> dict:
    """CBAS 的拆解日只出現在「預計發行 · 近期掛牌」那張表,案子一掛牌就從表上
    消失 → 掛牌一段時間的 CB 全都沒有 aso 事件(開標清單 55 檔裡 45 檔缺)。

    慣例是**上市櫃日當天算第 1 個交易日,第 6 個交易日拆解**(以 31494 正達四
    驗證:上市 2026/08/31 → 拆解 2026/09/07,中間 09/01~09/04 共 4 個交易日)。
    現有 4 組 issue+aso 都吻合這條規則。

    交易日以 stockTrading 的日期表頭為準(= 實際有成交的市場交易日)。推不到
    第 6 個交易日的(上市日太新、或早於交易日表起點)就不補,寧可留白。
    補出來的事件標 source="derived",前端顯示時會標「推估」。"""
    dates = sorted({str(d) for d in (all_data.get("stockTrading") or [[]])[0][3:]})
    if len(dates) < 6:
        log("  - 交易日表不足,跳過")
        return {"status": "skip"}
    iso = [f"{d[:4]}-{d[4:6]}-{d[6:]}" for d in dates]

    cal = all_data.setdefault("cbasCalendar", {})
    events = cal.setdefault("events", [])
    issue: dict[str, dict] = {}
    have_aso = set()
    for e in events:
        code = str(e.get("cbCode") or "")
        if not code:
            continue
        if e.get("type") == "aso":
            have_aso.add(code)
        elif e.get("type") == "issue" and code not in issue:
            issue[code] = e

    import bisect
    added = 0
    for code, ev in issue.items():
        if code in have_aso:
            continue
        d = str(ev.get("date") or "")
        if not d or d < iso[0]:
            continue                      # 交易日表涵蓋不到,推不了
        i = bisect.bisect_left(iso, d)     # 上市日當天;不是交易日就取之後第一天
        if i + 5 >= len(iso):
            continue                      # 第 6 個交易日還沒到
        events.append({"date": iso[i + 5], "type": "aso", "cbCode": code,
                       "cbName": ev.get("cbName") or "", "source": "derived"})
        added += 1
    log(f"  ✓ 缺拆解日 {len(issue) - len(have_aso & set(issue)):,} 檔 → 推算補上 {added:,} 筆")
    return {"status": "ok", "added": added}


# ── Phase 4.75: MOPS 重大訊息抽出的 CB 事件併入日曆 ────────────────────
def merge_mops_cb_events(all_data: dict) -> dict:
    """把 data/mops_news.json 的 cbEvents (代收價款公告 / 轉換價公告) 併進
    cbasCalendar.events。這兩段 CBAS / 元大 / 富邦三個來源都沒有欄位,只有
    公開資訊觀測站的重大訊息公告得到 → 走 mops_news.py 產生的檔案。

    同 (cbCode, type) 只留最早那筆 (公告日),重跑不會累積重複。"""
    src = Path(__file__).resolve().parent.parent / "data" / "mops_news.json"
    if not src.exists():
        log("  - 沒有 data/mops_news.json,跳過 (先跑 scripts/mops_news.py)")
        return {"status": "skip"}
    try:
        cb_events = json.loads(src.read_text(encoding="utf-8")).get("cbEvents") or []
    except Exception as e:  # noqa: BLE001
        log(f"  ⚠️  mops_news.json 讀取失敗 (不擋主流程): {e}")
        return {"status": "fail", "error": str(e)}

    cal = all_data.setdefault("cbasCalendar", {})
    events = cal.setdefault("events", [])
    have = {(str(e.get("cbCode")), e.get("type")) for e in events}
    added = 0
    for ev in sorted(cb_events, key=lambda e: e.get("date") or ""):
        key = (str(ev.get("cbCode")), ev.get("type"))
        if not key[0] or key in have:
            continue
        events.append({"date": ev["date"], "type": ev["type"],
                       "cbCode": ev["cbCode"], "cbName": ev.get("cbName") or "",
                       "source": "mops"})
        have.add(key)
        added += 1
    log(f"  ✓ MOPS CB 事件 {len(cb_events)} 筆 → 併入 {added} 筆 (events={len(events):,})")
    return {"status": "ok", "candidates": len(cb_events), "added": added}


# ── Phase 4.5: 個股狀態 (新高 / 強勢 / 三線開花) ───────────────────────
def fetch_status_sheets(trade_date: str, all_data: dict, *,
                        record_db: bool) -> list[dict]:
    """抓 新高 / 強勢 / 三線開花 (glacier),寫入 all_data['stockStatus']。

    回傳 list of {key, name, status, rows}。任一失敗不影響另一個,也不影響
    主 pipeline (呼叫端只把摘要送 TG)。
    """
    states: list[dict] = []
    bucket: dict[str, dict] = {}
    for key, spec in status_sheets.SOURCES.items():
        name = spec["name"]
        log(f"  ↓ 狀態 {name} ({key})")
        try:
            res = status_sheets.fetch_one(key)
            bucket[key] = res
            n = len(res.get("stocks") or {})
            log(f"     ✓ date={res['date']}, stocks={n:,}")
            _record(trade_date, f"status_{key}", "fetch", "ok",
                    count=n, enabled=record_db)
            states.append({"key": key, "name": name,
                           "status": "ok", "rows": n})
        except Exception as e:  # noqa: BLE001
            log(f"     ✗ {e}")
            _record(trade_date, f"status_{key}", "fetch", "fail",
                    error=str(e), enabled=record_db)
            states.append({"key": key, "name": name,
                           "status": "fail", "rows": None})

    # 部分成功時保留既有資料,只覆蓋成功抓到的 key;
    # 順手清掉已不在 SOURCES 的舊 key (如舊版的 'vcp')
    if bucket:
        existing = all_data.get("stockStatus") or {}
        if not isinstance(existing, dict):
            existing = {}
        existing = {k: v for k, v in existing.items()
                    if k in status_sheets.SOURCES}
        existing.update(bucket)
        all_data["stockStatus"] = existing
    return states


# ── 主入口 ────────────────────────────────────────────────────────────
def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("date", nargs="?", default=None,
                   help="YYYYMMDD,空白為今天 (Asia/Taipei)")
    p.add_argument("--dry-run", action="store_true",
                   help="= --skip-db --skip-json (仍會抓資料 + 解析)")
    p.add_argument("--skip-db", action="store_true",
                   help="不寫 Supabase (data + fetch_runs 全跳過)")
    p.add_argument("--skip-sheet", action="store_true",
                   help="跳過 5 個 Sheet 抓取 (debug)")
    p.add_argument("--skip-json", action="store_true",
                   help="不寫 data/all-data.json")
    p.add_argument("--out-json", default=None,
                   help="改寫到指定路徑 (測試用,不動 production data/all-data.json)")
    p.add_argument("--no-notify", action="store_true",
                   help="不送 Telegram 通知")
    p.add_argument("--only-sources", default=None,
                   help="只跑指定 folder_key (逗號分隔),用於分時段執行 "
                        "(例 MARGIN_TWSE,MARGIN_TPEX)。空白 = 跑全部 SOURCES")
    p.add_argument("--label", default=None,
                   help="TG 標題覆寫 (default '台股管線')")
    args = p.parse_args(argv)
    if args.dry_run:
        args.skip_db = True
        args.skip_json = True

    # 過濾 SOURCES (--only-sources 用)
    global SOURCES
    if args.only_sources:
        keep = {k.strip() for k in args.only_sources.split(",") if k.strip()}
        SOURCES = [s for s in SOURCES if s["folder_key"] in keep]
        if not SOURCES:
            log(f"❌ --only-sources {keep} 無對應 folder_key,abort")
            return 2

    trade_date = parse_date_arg(args.date)
    record_db = not args.skip_db
    out_json = Path(args.out_json) if args.out_json else DATA_JSON

    # 非交易日 (週末/國定假日) skip — 但若使用者明確指定 date 仍照跑
    if not args.date:
        try:
            from lib.calendar_tw import is_trading_day
            if not is_trading_day(trade_date):
                log(f"ℹ️ {trade_date} 非交易日 (週末/國定假日),跳過 (含 TG)")
                return 0
        except Exception as e:  # noqa: BLE001
            log(f"⚠️ 假日檢查失敗 (照跑): {e}")

    t0 = time.time()
    log(f"=== parse_and_export 開始 / 目標日期 {trade_date} ===")
    log(f"flags: skip_db={args.skip_db} skip_sheet={args.skip_sheet} "
        f"skip_json={args.skip_json}  drive_fixtures={os.environ.get('DRIVE_FROM_FIXTURES')!r}")

    # 收尾要用的狀態 (即使中途出錯,finally 也送 TG)
    summary: dict[str, Any] = {
        "trade_date": trade_date,
        "sources": [], "db": [], "sheets": [], "status_sheets": [],
        "yuanta_report": {"status": "skip"},
        "cbas_calendar": {"status": "skip"},
        "json": {"status": "skip"},
        "elapsed_s": 0.0,
        "dry_run": args.dry_run,
        "label": args.label,
    }

    try:
        # Phase 1: fetch + parse
        log("[Phase 1] 從 Drive 下載 8 個 CSV + 解析")
        parsed, summary["sources"] = fetch_and_parse(trade_date, record_db=record_db)
        if not parsed:
            log("❌ 沒有任何 source 解析成功;abort")
            return 2

        # Phase 1.5: 讀既有 JSON + 白名單
        log("[Phase 1.5] 讀既有 all-data.json + 篩選白名單")
        if DATA_JSON.exists():
            size_mb = DATA_JSON.stat().st_size / 1024 / 1024
            log(f"  讀 {DATA_JSON.relative_to(REPO_ROOT)} ({size_mb:.2f} MB)")
            with open(DATA_JSON, "r", encoding="utf-8") as fh:
                all_data: dict = json.load(fh)
        else:
            log(f"  ⚠️  {DATA_JSON} 不存在,從零建")
            all_data = {}
        whitelist = filter_to_whitelist(parsed, all_data)

        # Phase 2: DB upsert
        if args.skip_db:
            log("[Phase 2] --skip-db,Supabase upsert 跳過")
        else:
            log("[Phase 2] Supabase upsert")
            summary["db"] = upsert_all(trade_date, parsed, record_db=True)

        # Phase 3: 合併 timeseries
        log("[Phase 3] 合併 5 個 timeseries 進 all-data.json")
        merge_into_alldata(all_data, parsed)

        # Phase 4: Sheet
        if args.skip_sheet:
            log("[Phase 4] --skip-sheet,Sheet 抓取跳過")
        else:
            log("[Phase 4] 從 Sheet 讀 5 個非-CSV key")
            summary["sheets"] = fetch_sheets(trade_date, all_data, record_db=record_db)

        # Phase 4.5: 個股狀態 (新高 / 強勢 / 三線開花) — 失敗保留舊資料,不 abort
        if args.skip_sheet:
            log("[Phase 4.5] --skip-sheet,狀態抓取跳過")
        else:
            log("[Phase 4.5] 抓 新高 / 強勢 / 三線開花 狀態")
            summary["status_sheets"] = fetch_status_sheets(
                trade_date, all_data, record_db=record_db)

        # Phase 4.6: 元大證選擇權 xlsx → yuantaReport
        # (callDate / 轉換價調整等高警示資訊變化快,每日都要拉最新 xlsx)
        if args.skip_sheet:
            log("[Phase 4.6] --skip-sheet,yuantaReport 抓取跳過")
        else:
            log("[Phase 4.6] 抓 元大證選擇權 xlsx → yuantaReport")
            summary["yuanta_report"] = fetch_yuanta_report(
                trade_date, all_data, record_db=record_db)

        # Phase 4.7: 統一 CBAS 日曆 xlsx → cbasCalendar
        if args.skip_sheet:
            log("[Phase 4.7] --skip-sheet,CBAS 日曆抓取跳過")
        else:
            log("[Phase 4.7] 抓 統一 CBAS 日曆 xlsx → cbasCalendar")
            summary["cbas_calendar"] = fetch_cbas_calendar(
                trade_date, all_data, record_db=record_db)

        # Phase 4.75: MOPS 重大訊息的 CB 事件 (代收價款 / 轉換價公告) → 事件軸
        log("[Phase 4.75] 併入 MOPS CB 事件")
        summary["mops_cb_events"] = merge_mops_cb_events(all_data)

        # Phase 4.76: 沒有拆解日的 CB → 用上市櫃日推算 (第 6 個交易日)
        log("[Phase 4.76] 推算缺漏的 CB 拆解日")
        summary["derived_aso"] = derive_missing_aso(all_data)

        # Phase 4.8: 把當日白名單聯集寫到 Google Sheet (留歷史軌跡)
        if args.skip_sheet:
            log("[Phase 4.8] --skip-sheet,白名單寫 Sheet 跳過")
        else:
            log(f"[Phase 4.8] 白名單寫 Sheet ({len(whitelist):,} 檔)")
            try:
                from lib import whitelist_log
                res = whitelist_log.write_daily(trade_date, whitelist)
                log(f"  ✓ {res['mode']} → {res['row']} "
                    f"({res['count']:,} 檔)")
                summary["whitelist_log"] = {"status": "ok", **res}
            except Exception as e:  # noqa: BLE001
                log(f"  ⚠️  白名單寫 Sheet 失敗 (不擋主流程): {e}")
                summary["whitelist_log"] = {"status": "fail",
                                            "error": str(e)}

        # Phase 4.9: 重建企業報告 (Drive 簡易報告 PNG + 完整報告 PDF) 索引,
        #            並把 PNG/PDF 設成 anyone-with-link 可看 (網頁訪客不登入也能看)
        if args.skip_sheet:
            log("[Phase 4.9] --skip-sheet,企業報告索引跳過")
        else:
            log("[Phase 4.9] 重建 data/company_reports.json + 確保 Drive 檔公開")
            try:
                import build_company_reports_index as _bcri
                idx = _bcri.build_index(_bcri.DEFAULT_ROOT_FOLDER_ID)
                out_path = _bcri.OUT_JSON
                out_path.parent.mkdir(parents=True, exist_ok=True)
                with open(out_path, "w", encoding="utf-8") as fh:
                    json.dump(idx, fh, ensure_ascii=False,
                              separators=(",", ":"))
                log(f"  ✓ index: {idx['_meta']['ok']:,} / "
                    f"{idx['_meta']['total_subfolders']:,} 檔有報告")
                summary["company_reports"] = {"status": "ok",
                                              **idx["_meta"]}

                # 把 PNG/PDF 設成 anyone-with-link reader
                try:
                    import share_company_reports_public as _share
                    svc = drive._get_service()
                    cnt = {"ok": 0, "exists": 0, "fail": 0}
                    for code, info in idx["stocks"].items():
                        for kind in ("png_id", "pdf_id"):
                            fid = info.get(kind)
                            if not fid:
                                continue
                            r = _share.make_public(svc, fid)
                            if r == "ok":
                                cnt["ok"] += 1
                            elif r == "exists":
                                cnt["exists"] += 1
                            else:
                                cnt["fail"] += 1
                    log(f"  ✓ share: ok={cnt['ok']} exists={cnt['exists']} "
                        f"fail={cnt['fail']}")
                    summary["company_reports"]["share"] = cnt
                except Exception as e:  # noqa: BLE001
                    log(f"  ⚠️  share 失敗: {e}")
                    summary["company_reports"]["share_error"] = str(e)
            except Exception as e:  # noqa: BLE001
                log(f"  ⚠️  企業報告索引失敗 (不擋主流程): {e}")
                summary["company_reports"] = {"status": "fail",
                                              "error": str(e)}

        # Phase 4.95: 全上市櫃股本 (MOPS t187ap03 實收資本額) → data/stock_capital.json
        #             股本只有增減資才會動,但成本很低 (兩支 OpenAPI),每天跑一次即可。
        if args.skip_json:
            log("[Phase 4.95] --skip-json,股本抓取跳過")
            summary["stock_capital"] = {"status": "skip"}
        else:
            log("[Phase 4.95] 抓 全上市櫃股本 → data/stock_capital.json")
            try:
                import build_stock_capital as _bsc
                _bsc.main()
                summary["stock_capital"] = {"status": "ok"}
                _record(trade_date, "stock_capital", "export", "ok",
                        enabled=record_db)
            except Exception as e:  # noqa: BLE001
                log(f"  ⚠️  股本抓取失敗 (不擋主流程,沿用既有檔): {e}")
                summary["stock_capital"] = {"status": "fail", "error": str(e)}
                _record(trade_date, "stock_capital", "export", "fail",
                        error=str(e), enabled=record_db)

        # Phase 4.97: 可轉債指數 (簡易平均版) → data/cb_index.json 增量加一天
        #             只在本輪有跑 CB 日交易 (CB_PRICE) 時才做;失敗不擋主流程。
        if args.skip_json or not any(s["folder_key"] == "CB_PRICE" for s in SOURCES):
            log("[Phase 4.97] 跳過 可轉債指數 (skip-json 或本輪無 CB_PRICE)")
        else:
            log("[Phase 4.97] 可轉債指數 → data/cb_index.json")
            try:
                from lib import cb_index as _cbi
                blob = drive.download(drive.folder_map()["CB_PRICE"],
                                      f"RSta0113.{trade_date}-C.csv")
                if blob is None:
                    raise RuntimeError("Drive 沒有當日 RSta0113")
                idx_path = REPO_ROOT / "data" / "cb_index.json"
                idx = _cbi.load(idx_path)
                if idx["d"] and trade_date < idx["d"][-1]:
                    log(f"  ℹ️ {trade_date} 早於指數最後一天 {idx['d'][-1]},跳過 (補舊日請跑 build_cb_index.py)")
                elif _cbi.append_day(idx, trade_date, _cbi.parse_rsta(blob)):
                    _cbi.save(idx, idx_path, source="RSta0113 (TPEx 轉(交)換公司債日統計)")
                    log(f"  ✓ {trade_date} 指數 {idx['c'][-1]} / ≥150 {idx['p150'][-1]} 檔 / "
                        f"破100 {idx['b100'][-1]}/{idx['b100n'][-1]}")
                    summary["cb_index"] = {"status": "ok", "close": idx["c"][-1]}
                else:
                    log("  ℹ️ 當日檔無成交 (假日空殼),不寫入")
            except Exception as e:  # noqa: BLE001
                log(f"  ⚠️  可轉債指數更新失敗 (不擋主流程): {e}")
                summary["cb_index"] = {"status": "fail", "error": str(e)}

        # Phase 5: 寫回 JSON
        if args.skip_json:
            log("[Phase 5] --skip-json,JSON 寫回跳過")
            summary["json"] = {"status": "skip"}
        else:
            log(f"[Phase 5] 寫回 {out_json}")
            try:
                out_json.parent.mkdir(parents=True, exist_ok=True)
                # 一般新聞 (約 4.6MB) 只有詳情面板用,拆成獨立檔讓首頁不必載入。
                # 只在本輪有新聞資料時才覆寫,--only-sources 沒抓新聞時沿用既有檔。
                news_rows = all_data.get("stockNews")
                if isinstance(news_rows, list) and len(news_rows) > 1:
                    news_path = out_json.parent / "stock_news.json"
                    with open(news_path, "w", encoding="utf-8") as fh:
                        json.dump(news_rows, fh, ensure_ascii=False, separators=(",", ":"))
                    log(f"  ✓ 已寫 {news_path.name} ({news_path.stat().st_size / 1024 / 1024:.2f} MB)")
                dump_data = {k: v for k, v in all_data.items() if k != "stockNews"}
                with open(out_json, "w", encoding="utf-8") as fh:
                    json.dump(dump_data, fh, ensure_ascii=False, separators=(",", ":"))
                size_mb = out_json.stat().st_size / 1024 / 1024
                try:
                    shown = out_json.relative_to(REPO_ROOT)
                except ValueError:
                    shown = out_json
                log(f"  ✓ 已寫 {shown} ({size_mb:.2f} MB)")
                _record(trade_date, "all-data.json", "export", "ok",
                        count=len(all_data), enabled=record_db)
                summary["json"] = {"status": "ok", "size_mb": size_mb,
                                   "path": str(out_json)}
            except Exception as e:
                log(f"  ✗ JSON 寫入失敗: {e}")
                summary["json"] = {"status": "fail", "error": str(e)}

        # Phase 6: CB 快訊 (大量 / 價漲量增 / 法人單日大買) — 失敗不擋主流程
        # 只在這輪真的有重解 CB 日交易時才掃 (避免 margin-late 等 --only-sources
        # 跑法拿 repo 舊 all-data.json 的最後一欄重送)。
        if args.no_notify:
            log("[Phase 6] --no-notify,CB 快訊跳過")
            summary["cb_alerts"] = {"status": "skip"}
        elif "cbDailyTrading" not in parsed:
            log("[Phase 6] 本輪未解析 CB 日交易 (--only-sources),CB 快訊跳過")
            summary["cb_alerts"] = {"status": "skip"}
        else:
            log("[Phase 6] 掃 CB 快訊")
            try:
                from lib import cb_alerts
                res = cb_alerts.scan_and_notify(all_data, trade_date)
                summary["cb_alerts"] = res
                log(f"  ✓ CB 快訊: {res}")
            except Exception as e:  # noqa: BLE001
                log(f"  ⚠️  CB 快訊失敗 (不擋主流程): {e}")
                summary["cb_alerts"] = {"status": "fail", "error": str(e)}

        # 收尾
        dt = time.time() - t0
        summary["elapsed_s"] = dt

        # 判斷退出碼 (status_sheets / yuanta_report 失敗不算致命,只在 TG 顯示)
        any_fail = (
            any(s.get("fetch") == "fail" or s.get("parse") == "fail"
                for s in summary["sources"])
            or any(s.get("status") == "fail" for s in summary["db"])
            or any(s.get("status") == "fail" for s in summary["sheets"])
            or summary["json"].get("status") == "fail"
        )
        if any_fail:
            log(f"⚠️  完成但有失敗 (耗時 {dt:.1f}s)")
            return 3
        log(f"🏁 全部完成 (耗時 {dt:.1f}s)")
        return 0

    finally:
        # 通知 — 即使中途 raise 也送
        summary["elapsed_s"] = time.time() - t0
        if not args.no_notify:
            try:
                telegram.send_pipeline_summary(summary)
            except Exception as e:  # noqa: BLE001
                log(f"⚠️ TG 通知本身爆了: {e}")


if __name__ == "__main__":
    sys.exit(main())
