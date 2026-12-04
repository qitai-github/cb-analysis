"""產業族群 v2 分類資料: Google Sheet「CB對應個股產業分類」→ data/sector_v2/taxonomy.json (+ review.json、驗證報告)

來源分頁 (以欄名定位,缺欄即中止): 分類總表 / 產品關係 / 全量來源檢查 / 分類規則。
  --fetch  先用 Service Account (GOOGLE_CREDENTIALS, 唯讀 scope) 從 Sheet 重抓到 scripts/cache/sector_v2/ (原始私人資料不入庫)
  不加     直接用 cache 內的快照

歸屬判定 (見 docs/SECTOR_V2.md):
  產品族群 = 分類規則的「產品索引標籤」(206 個),父層 = 分類群 (31 類取其中產品類)。
  confirmed  = 申報文字規則命中 該標籤  AND  公司來源已複核的產品文字也命中同一標籤 (兩個獨立來源互相印證),且非集團/子公司層級
  reference  = 其餘 (僅申報文字規則、僅單一來源比對、第三方 (優分析)、官網索引摘要、集團/子公司層級)
  規則比對列本身不是確認; 無法對應標籤的公司產品文字保留在公司側 (review.json),不硬塞族群。
主產業 = 官方產業別 (標記 official_fallback,不代表最大營收業務)。
"""
import argparse
import json
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "scripts" / "cache" / "sector_v2"
OUT = ROOT / "data" / "sector_v2"
SID = "1JdhzgbEWFlJwYA_7WYxhQxYIV2gadvXfK4-zv0timvA"
# 分頁標題/日期集中在這裡
TABS = {"ct": "分類總表_20261005", "pr": "產品關係_20261005", "sc": "全量來源檢查_20261006", "rules": "分類規則_20261005"}
NEED = {
    "ct": ["代號", "名稱", "市場", "官方產業別", "建議細分類（非營收排名）", "公司來源複核角色", "證據層級", "複核範圍／狀態",
           "待查／判讀限制", "官方申報來源", "公司產品來源", "優分析來源", "來源查閱日", "業務更新日"],
    "pr": ["代號", "名稱", "分類群", "產品／角色", "證據層級", "對應原文／證據說明", "來源", "查閱日", "規則／整理方式"],
    "sc": ["代號", "產品複核狀態", "本輪官網檢查結果", "公司來源入口／複核頁面", "待處理原因／限制", "查閱日"],
    "rules": ["規則編號", "分類群", "產品索引標籤", "申報文字比對條件", "使用限制"],
}
SRC_FAMILIES = {"公司來源產品", "優分析補充產品", "公司官網索引摘要"}  # 這三個「分類群」是來源類別,不是產品族群
GROUP_RE = re.compile(r"（集團|\(集團|集團方案|集團層級")
SUB_RE = re.compile(r"子公司|旗下")
ROLE_KW = [("材料", r"材料|原料|樹脂|化學品|膠材|金屬粉"), ("設備", r"設備|機台|治具|儀器|機械|工具機|自動化"),
           ("通路／經銷", r"貿易|代理|經銷|通路|零售|批發|百貨"), ("設計", r"設計|IC設計|開發"),
           ("服務", r"服務|顧問|工程|施工|維護|租賃|運輸|物流"), ("製造", r"製造|生產|加工|代工|組裝|鑄造|製程|封裝|測試"),
           ("零組件", r"零組件|元件|模組|連接器")]


def _credentials():
    """GHA 走環境變數 GOOGLE_CREDENTIALS;本機沒設就讀 scripts/.env。"""
    raw = os.environ.get("GOOGLE_CREDENTIALS")
    if not raw:
        from dotenv import dotenv_values
        raw = dotenv_values(ROOT / "scripts" / ".env")["GOOGLE_CREDENTIALS"]
    return json.loads(raw)


def resolve_latest_tabs(titles):
    """每種分頁 (分類總表_YYYYMMDD 等) 改取 Sheet 內日期最新的那張;找不到該前綴就沿用 TABS 預設。"""
    for key, default in list(TABS.items()):
        prefix = default.rsplit("_", 1)[0] + "_"
        cands = [t for t in titles if t.startswith(prefix) and re.fullmatch(r"\d{8}", t[len(prefix):])]
        if cands:
            TABS[key] = max(cands, key=lambda t: t[len(prefix):])


def fetch_sheets():
    from google.oauth2 import service_account
    from googleapiclient.discovery import build
    cr = service_account.Credentials.from_service_account_info(_credentials(), scopes=["https://www.googleapis.com/auth/spreadsheets.readonly"])
    s = build("sheets", "v4", credentials=cr)
    meta = s.spreadsheets().get(spreadsheetId=SID, fields="sheets.properties.title").execute()
    resolve_latest_tabs([sh["properties"]["title"] for sh in meta["sheets"]])
    print("tabs", json.dumps(TABS, ensure_ascii=False))
    CACHE.mkdir(parents=True, exist_ok=True)
    for t in TABS.values():
        rows = s.spreadsheets().values().get(spreadsheetId=SID, range=f"'{t}'").execute()["values"]
        (CACHE / f"{t}.json").write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
        print("fetched", t, len(rows) - 1)


def load_tab(key):
    p = CACHE / f"{TABS[key]}.json"
    if not p.exists():
        sys.exit(f"缺快照 {p} (先 --fetch)")
    rows = json.loads(p.read_text(encoding="utf-8"))
    head = rows[0]
    miss = [c for c in NEED[key] if c not in head]
    if miss:
        sys.exit(f"[阻擋發布] 分頁 {TABS[key]} 缺欄: {miss}")
    return [dict(zip(head, r + [""] * (len(head) - len(r)))) for r in rows[1:]]


def role_of(*texts):
    t = " ".join(texts)
    return [name for name, kw in ROLE_KW if re.search(kw, t)] or ["未標示角色"]


def safe_url(u):
    u = (u or "").strip().split()[0] if (u or "").strip() else ""
    return u if re.match(r"^https?://", u, re.I) else None


def urls_in(s):
    return [m for m in re.findall(r"https?://[^\s；;，,、]+", s or "")]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fetch", action="store_true")
    args = ap.parse_args()
    if args.fetch:
        fetch_sheets()
    ct, pr, sc, rules = (load_tab(k) for k in ("ct", "pr", "sc", "rules"))
    issues = []  # 驗證報告用

    # ── 公司 ────────────────────────────────────────────────
    comp, seen = {}, set()
    for r in ct:
        code = str(r["代號"]).strip()
        if not re.fullmatch(r"\d{4,6}[A-Z]?", code):
            issues.append(f"無效代號: {code!r}")
            continue
        if code in seen:
            issues.append(f"重複代號: {code}")
            continue
        seen.add(code)
        comp[code] = r
    scmap = {str(r["代號"]).strip(): r for r in sc}
    for c in comp:
        if c not in scmap:
            issues.append(f"全量來源檢查缺: {c}")

    # ── 主產業節點 (官方產業別) ──────────────────────────────
    sectors = sorted({r["官方產業別"].strip() for r in comp.values() if r["官方產業別"].strip()})
    nodes = [{"id": f"s:{i:02d}", "parentId": None, "kind": "main_sector", "label": n,
              "definition": "官方產業別映射 (交易所分類,不代表公司最大營收業務)"} for i, n in enumerate(sectors, 1)]
    sec_id = {n: f"s:{i:02d}" for i, n in enumerate(sectors, 1)}

    # ── 產品族群節點: 分類群(父) → 產品索引標籤(子) ────────────
    fam_of, rx = {}, {}
    for r in rules:
        tag = r["產品索引標籤"].strip()
        if tag in fam_of and fam_of[tag] != r["分類群"]:
            issues.append(f"標籤跨分類群: {tag}")
        fam_of[tag] = r["分類群"]
        try:
            rx.setdefault(tag, []).append(re.compile(r["申報文字比對條件"]))
        except re.error as e:
            issues.append(f"規則 {r['規則編號']} 正規式無效: {e}")
    fams = sorted(set(fam_of.values()))
    fam_id = {f: f"f:{i:02d}" for i, f in enumerate(fams, 1)}
    tag_id = {t: f"g:{i:03d}" for i, t in enumerate(sorted(fam_of), 1)}
    for f in fams:
        nodes.append({"id": fam_id[f], "parentId": None, "kind": "product_family", "label": f,
                      "definition": "分類群 (父層,公司集合 = 子族群聯集)"})
    for t, f in sorted(fam_of.items()):
        nodes.append({"id": tag_id[t], "parentId": fam_id[f], "kind": "product_group", "label": t,
                      "definition": "產品索引標籤;申報文字規則只作候選,非營收排名"})
    tag_of = lambda s: [t for t, ps in rx.items() if any(p.search(s) for p in ps)]

    # ── 來源表 ──────────────────────────────────────────────
    sources, src_idx = [], {}

    def sid_of(url):
        url = safe_url(url)
        if not url:
            return None
        if url not in src_idx:
            src_idx[url] = len(sources)
            sources.append(url)
        return src_idx[url]

    # ── membership 彙整: (code, tag) → dict ─────────────────
    mem = {}

    def add(code, tag, status, etype, scope, role_txt, basis, src, date, lim=None):
        k = (code, tag)
        m = mem.setdefault(k, {"companyCode": code, "groupId": tag_id[tag], "roles": set(), "assignmentStatus": "reference",
                               "evidenceTypes": set(), "entityScope": "listed_company", "basis": [], "sourceIds": [],
                               "reviewedAt": "", "limitations": set(), "labels": [], "_filing": False, "_corro": False, "_strong": False})
        m["roles"].update(r for r in role_of(tag, role_txt) if r != "未標示角色")
        m["evidenceTypes"].add(etype)
        if role_txt and role_txt not in m["labels"] and len(m["labels"]) < 3:
            m["labels"].append(role_txt[:40])
        if basis and basis not in m["basis"] and len(m["basis"]) < 3:
            m["basis"].append(basis[:140])
        s = sid_of(src)
        if s is not None and s not in m["sourceIds"]:
            m["sourceIds"].append(s)
        if date and date > m["reviewedAt"]:
            m["reviewedAt"] = date
        if lim:
            m["limitations"].add(lim)
        if scope != "listed_company":
            m["entityScope"] = scope
        return m

    unmapped = defaultdict(list)  # code → [(label, status, etype, scope)]
    prod_list = defaultdict(list)  # code → 公司列示產品 (側欄顯示)
    n_rule = n_src = n_src_hit = 0
    for r in pr:
        code = str(r["代號"]).strip()
        if code not in comp:
            issues.append(f"產品關係孤立代號: {code}")
            continue
        fam, label, ev = r["分類群"], r["產品／角色"].strip(), r["證據層級"]
        rule_row = str(r["規則／整理方式"]).startswith("R")
        if fam not in SRC_FAMILIES:
            tag = label
            if tag not in tag_id:
                issues.append(f"規則列標籤不在分類規則: {label} ({code})")
                continue
            n_rule += 1
            m = add(code, tag, "reference", "rule_hint", "listed_company", "", "", r["來源"], r["查閱日"])
            m["_filing"] = True
            continue
        # 公司側產品文字
        n_src += 1
        scope = "group" if GROUP_RE.search(label) else "subsidiary" if SUB_RE.search(label) else "listed_company"
        if ev.startswith("公司產品來源已複核"):
            etype, strong = "company_page", True
        elif ev.startswith("官網索引"):
            etype, strong = "company_index_summary", False
        else:
            etype, strong = "uanalyze", False
        pl = {"label": label[:60], "evidenceType": etype, "entityScope": scope}
        prod_list[code].append(pl)
        hits = tag_of(label)
        if not hits:
            unmapped[code].append(label)
            continue
        n_src_hit += 1
        basis = "公司來源列示「%s」" % label[:50] if etype != "uanalyze" else "第三方補充產品「%s」(待公司確認)" % label[:40]
        lim = "集團層級,非本公司製造能力確認" if scope == "group" else "子公司業務,非上市公司本身確認" if scope == "subsidiary" else None
        for tag in hits:
            m = add(code, tag, "reference", etype, scope, label, basis, r["來源"] if etype != "uanalyze" else "", r["查閱日"], lim)
            if strong and scope == "listed_company":
                m["_corro"] = True

    # 狀態: 申報規則 + 公司來源互證 → confirmed
    for m in mem.values():
        if m["_filing"] and m["_corro"] and m["entityScope"] == "listed_company":
            m["assignmentStatus"] = "confirmed"
        if m["entityScope"] != "listed_company":
            m["assignmentStatus"] = "reference"
    # 公司來源單獨命中 (無申報互證) 也只算 reference

    memberships = []
    for m in mem.values():
        m["roles"] = m["roles"] or {"未標示角色"}
        et = sorted(m["evidenceTypes"], key=lambda x: ["company_page", "official_filing", "company_index_summary", "uanalyze", "rule_hint"].index(x) if x in ["company_page", "official_filing", "company_index_summary", "uanalyze", "rule_hint"] else 9)
        lim = sorted(m["limitations"])
        if m["assignmentStatus"] == "reference" and not lim:
            lim = ["尚未取得公司來源與申報文字互相印證"]
        memberships.append({"companyCode": m["companyCode"], "groupId": m["groupId"], "roles": sorted(m["roles"]), "labels": m["labels"],
                            "assignmentStatus": m["assignmentStatus"], "evidenceTypes": et, "entityScope": m["entityScope"],
                            "basis": m["basis"], "sourceIds": m["sourceIds"], "reviewedAt": m["reviewedAt"], "limitations": lim})
    memberships.sort(key=lambda x: (x["companyCode"], x["groupId"]))

    # ── 公司輸出 ────────────────────────────────────────────
    companies = []
    for code, r in comp.items():
        s = scmap.get(code, {})
        off = r["官方產業別"].strip()
        srcs = [sid_of(u) for u in (urls_in(r["公司產品來源"])[:3] + urls_in(r["官方申報來源"])[:1])]
        companies.append({
            "code": code, "name": r["名稱"].strip(), "market": r["市場"].strip(), "officialIndustry": off,
            "primarySectorId": sec_id.get(off), "primaryAssignmentStatus": "official_fallback" if off else "pending",
            "reviewStatus": (s.get("產品複核狀態") or r["複核範圍／狀態"]).strip(),
            "siteCheck": s.get("本輪官網檢查結果", "").strip(),
            "limit": (s.get("待處理原因／限制") or r["待查／判讀限制"]).strip()[:240],
            "evidenceLevel": r["證據層級"].strip(), "reviewedAt": (s.get("查閱日") or r["來源查閱日"]).strip(),
            "sourceIds": [x for x in srcs if x is not None],
            "products": prod_list.get(code, [])[:10], "productCount": len(prod_list.get(code, [])),
        })
    comp_with = {m["companyCode"] for m in memberships}
    comp_conf = {m["companyCode"] for m in memberships if m["assignmentStatus"] == "confirmed"}
    for m in memberships:
        for s in m["sourceIds"]:
            assert 0 <= s < len(sources)
    nid = {n["id"] for n in nodes}
    for m in memberships:
        if m["groupId"] not in nid:
            issues.append(f"孤立分類 ID: {m['groupId']}")

    tz = timezone(timedelta(hours=8))
    manifest = {"schemaVersion": "1", "classificationVersion": re.search(r"(\d{8})", TABS["ct"]).group(1),
                "sourceTabs": TABS, "generatedAt": datetime.now(tz).isoformat(timespec="seconds"),
                "companyCount": len(companies), "membershipCount": len(memberships), "nodeCount": len(nodes),
                "sourceSpreadsheetId": SID, "companiesWithMembership": len(comp_with), "companiesWithConfirmed": len(comp_conf)}
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "taxonomy.json").write_text(json.dumps({"manifest": manifest, "nodes": nodes, "companies": companies,
                                                   "memberships": memberships, "sources": sources}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # ── taxonomy-review 與驗證報告 ───────────────────────────
    um = Counter(l for v in unmapped.values() for l in v)
    review = {"unmappedProducts": [{"label": l, "companies": n} for l, n in um.most_common(300)],
              "unmappedCompanyCount": len(unmapped), "unmappedProductCount": sum(um.values()),
              "referenceOnlyTop": Counter(m["groupId"] for m in memberships if m["assignmentStatus"] == "reference").most_common(20)}
    (OUT / "review.json").write_text(json.dumps(review, ensure_ascii=False, indent=1), encoding="utf-8")
    st = Counter(m["assignmentStatus"] for m in memberships)
    sc_ = Counter(m["entityScope"] for m in memberships)
    print(json.dumps(manifest, ensure_ascii=False))
    print("memberships", dict(st), "scope", dict(sc_))
    print(f"規則列 {n_rule}; 公司側產品 {n_src} (可映射標籤 {n_src_hit}, 未映射 {n_src - n_src_hit}); 無任何歸屬公司 {len(comp) - len(comp_with)}")
    print("issues:", len(issues)); [print(" ", i) for i in issues[:20]]
    (OUT / "validation.json").write_text(json.dumps({"manifest": manifest, "issues": issues, "membershipStatus": st,
                                                     "entityScope": sc_, "ruleRows": n_rule, "sourceProductRows": n_src,
                                                     "sourceProductsMapped": n_src_hit, "noMembershipCompanies": len(comp) - len(comp_with),
                                                     "mainSectorCount": len(sectors)}, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
