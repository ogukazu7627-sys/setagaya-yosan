#!/usr/bin/env python3
"""参照データ（data/ref）を、みらい議会の予算データ基盤と予算書PDFから作り直す。

  部署名の対応表 / 目ごとの節別内訳 / 歳入と歳出事業の関係 … 予算データ基盤（検証済み）からコピー・抜粋
  事業ごとの予算書PDFページ … 予算書PDFの文字を読み、目のページ範囲のなかで事業名をさがす

build.py は data/ref だけを読むので、ふだんはこのスクリプトを動かす必要はない（年度を進めるときに使う）。
PDFを読むには pdfplumber が要る。予算データ基盤の仮想環境で動かす:

  ../mirai-gikai-budget-data-input-profile/packages/budget-data/.venv/bin/python scripts/import_ref.py
"""
import csv
import io
import json
import shutil
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = ROOT.parent / "mirai-gikai-budget-data-input-profile"
REF = ROOT / "data" / "ref"
FY = 2026
ACC = {"general": 1, "national_health_insurance": 21, "latter_stage_elderly_healthcare": 26,
       "long_term_care_insurance": 41, "school_lunch_fee": 52}
ACC_CODE = {v: k for k, v in ACC.items()}


def norm(s):
    return "".join(unicodedata.normalize("NFKC", s or "").split())


def main():
    REF.mkdir(parents=True, exist_ok=True)
    shutil.copy(BASE / "config" / "department_name_map.csv", REF / "department_name_map.csv")

    # ---- 目ごとの節別内訳（節名・金額・PDFページ） ----
    items = json.loads((BASE / "processed/public/public_budget_items.json").read_text(encoding="utf-8"))
    sections, first_page = {}, {}
    for it in items:
        key = "-".join(str(x) for x in [ACC[it["accountCode"]], int(it["kan"]["code"]), int(it["kou"]["code"]), int(it["moku"]["code"])])
        secs = [[s["setsuCode"], s["setsuName"], s["amountThousandYen"], s["sourceReference"].get("pdfPage"), s["sourceReference"].get("budgetBookPage")] for s in it["sections"]]
        sections[key] = {"amount": it["amountThousandYen"], "status": it["validationStatus"], "sections": secs}
        pages = [s[3] for s in secs if s[3]]
        if pages:
            first_page[key] = min(pages)
    (REF / "sections_r8.json").write_text(json.dumps({
        "note": "令和8年度当初予算の「目」ごとの節別内訳。予算データ基盤の public_budget_items.json（公式PDFから抽出・検証済み）から、節・金額・PDFページだけを抜き出したもの。",
        "items": sections}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # ---- 歳入細節と歳出予算事業の関係（金額は持たない） ----
    links = defaultdict(list)
    for a in json.loads((BASE / "processed/public/public_budget_revenue_allocations.json").read_text(encoding="utf-8")):
        # rd_2026_general_revenue_14_02_07_05_01_3855100000 → 1-14-2-7-5-1-3855100000
        acc, rest = a["revenueDetailId"].removeprefix(f"rd_{FY}_").split("_revenue_")
        codes = rest.split("_")
        rkey = "-".join([str(ACC[acc])] + [str(int(c)) for c in codes[:5]] + [codes[5]])
        gid = a["targetBudgetProgramGroupId"]
        gkey = None
        if gid:  # 2026_general_expenditure_03_01_02_01_01 → 1-3-1-2-1-1（会計-款-項-目-大事業-予算事業）
            acc2, rest2 = gid.removeprefix(f"{FY}_").split("_expenditure_")
            gkey = "-".join([str(ACC[acc2])] + [str(int(c)) for c in rest2.split("_")])
        links[rkey].append({"name": a["targetProgramName"], "g": gkey, "page": a["sourceReference"].get("pdfPage")})
    (REF / "revenue_links_r8.json").write_text(json.dumps({
        "note": "歳入の細節と、それをあてる歳出の予算事業の関係（予算書PDFの歳入明細の説明欄から。予算データ基盤の public_budget_revenue_allocations.json より）。関係があることだけを示し、金額の配分は持たない。",
        "links": links}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # ---- 事業ごとの予算書PDFページ ----
    try:
        import pdfplumber
    except ImportError:
        print("pdfplumber がないので、PDFページの取り込みは飛ばします", file=sys.stderr)
        return
    text = (ROOT / "data/raw/ippansaisyutu.csv").read_bytes().decode("cp932")
    rows = [r for r in csv.DictReader(io.StringIO(text)) if int(r["年度"]) == FY]
    order = sorted(first_page.items(), key=lambda kv: kv[1])
    span = {}  # 目 → (最初のページ, 次の目の最初のページ)
    for i, (key, p) in enumerate(order):
        nxt = order[i + 1][1] if i + 1 < len(order) else p
        span[key] = (p, max(p, min(nxt, p + 6)))
    pdf = pdfplumber.open(BASE / "raw" / "r8tousyoyosanallpage.pdf")
    cache = {}

    def page_text(n):
        if n not in cache:
            cache[n] = norm(pdf.pages[n - 1].extract_text() or "")
        return cache[n]

    pages, found, missed = {}, 0, []
    for r in rows:
        key = f"{int(r['会計'])}-{int(r['款'])}-{int(r['項'])}-{int(r['目'])}"
        if key not in span:
            continue
        lo, hi = span[key]
        hit = None
        for name in (r["予算事業名称"], r["大事業名称"]):
            n = norm(name)
            hit = next((p for p in range(lo, hi + 1) if n and n in page_text(p)), None)
            if hit:
                break
        pid = f"{int(r['会計'])}-{r['事業番号']}"
        if hit:
            pages[pid] = hit
            found += 1
        else:
            pages[pid] = lo
            if num(r["予算見積額"]):
                missed.append(f"{key} {r['予算事業名称']}")
    (REF / "program_pages_r8.json").write_text(json.dumps({
        "note": "事業ごとの、予算書PDF（r8tousyoyosanallpage.pdf）での掲載ページ。目のページ範囲のなかで予算事業名（なければ大事業名）をさがした結果。見つからないものは目の最初のページ。",
        "pages": pages, "moku": {k: list(v) for k, v in span.items()}}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"節別内訳 {len(sections)}目 / 歳入と事業の関係 {sum(len(v) for v in links.values())}件 / PDFページ: 事業名で特定 {found}件、目の先頭ページで代用 {len(rows) - found}件")
    for m in missed[:12]:
        print("  事業名が見つからなかった（予算あり）:", m)


def num(s):
    s = (s or "").replace(",", "").strip()
    return int(round(float(s))) if s else 0


if __name__ == "__main__":
    main()
