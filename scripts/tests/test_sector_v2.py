"""產業族群 v2 資料不變量 (對 data/sector_v2/*.json)。python -m pytest scripts/tests/test_sector_v2.py"""
import json
import re
from collections import Counter
from pathlib import Path

D = Path(__file__).resolve().parents[2] / "data" / "sector_v2"
T = json.loads((D / "taxonomy.json").read_text(encoding="utf-8"))
M = json.loads((D / "market.json").read_text(encoding="utf-8"))


def test_company_codes_unique_strings():
    codes = [c["code"] for c in T["companies"]]
    assert len(codes) == len(set(codes)) == T["manifest"]["companyCount"]
    assert all(isinstance(c, str) for c in codes)


def test_membership_unique_and_no_orphans():
    ids = {n["id"] for n in T["nodes"]}
    codes = {c["code"] for c in T["companies"]}
    keys = Counter((m["companyCode"], m["groupId"]) for m in T["memberships"])
    assert max(keys.values()) == 1                      # 同公司同族群只有一筆 (多角色合併在 roles)
    assert all(m["groupId"] in ids and m["companyCode"] in codes for m in T["memberships"])
    assert all(n["parentId"] is None or n["parentId"] in ids for n in T["nodes"])


def test_status_not_inferred_from_source_alone():
    # 集團/子公司層級不得升格為 confirmed;confirmed 必須同時有申報規則與公司來源
    for m in T["memberships"]:
        if m["entityScope"] != "listed_company":
            assert m["assignmentStatus"] != "confirmed"
        if m["assignmentStatus"] == "confirmed":
            assert "rule_hint" in m["evidenceTypes"] and "company_page" in m["evidenceTypes"]


def test_sources_http_only_and_indexes_valid():
    assert all(re.match(r"^https?://", u) for u in T["sources"])
    n = len(T["sources"])
    assert all(0 <= i < n for m in T["memberships"] for i in m["sourceIds"])


def test_market_alignment_and_missing_is_null():
    n = len(M["dates"])
    assert all(len(v[0]) == len(v[1]) == len(v[2]) == n for v in M["stk"].values())
    assert any(x is None for v in M["stk"].values() for x in v[0])   # 缺值保留 null
    assert any(x == 0 for v in M["stk"].values() for x in v[0])      # 零成交與缺成交可區分
