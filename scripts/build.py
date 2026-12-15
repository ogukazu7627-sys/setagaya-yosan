#!/usr/bin/env python3
"""世田谷区の予算と決算（区の公式オープンデータ）から、サイト用の JSON を作る。

入力（data/raw、どれも区の公式ページから取得したもの）
  予算の見える化ボード
    ippansaisyutu.csv / ippansainyu.csv   当初予算。会計・款・項・目・事業ごと、2018〜2026年度（千円）
    saisyutu_seishitsu.csv / sainyu_zaigen.csv / *chuki*.csv   区の集計（百万円）
  決算見える化ボード
    kessan_ippankaikkeisaisyutu.csv   歳出決算。事業×節×細節ごとに、当初・補正・繰越・流用・予算現額・執行額・翌年度繰越・執行残額（円）、2018〜2025年度
    kessan_ippankaikeisainyuu.csv     歳入決算。細節ごとに、当初・補正・繰越・予算現額・調定額・収入済額・不納欠損額・収入未済額（円）
    kessan_kikin.csv                  基金残高（千円）
    kessan_saisyutuseisitu.csv / kessan_sainyuseisitu.csv   区の集計（千円）
  20XXjinko-zeniki.csv   人口（各年度のはじめ、4月1日）
入力（data/ref。scripts/import_ref.py で作る）  … 令和8年度の予算書に関するもの
入力（data/ref/seika.json。scripts/import_seika.py で作る）  … 「主要施策の成果」と施策評価（令和5〜7年度）
入力（data/ref/hosei_r8.json。scripts/import_hosei.py で作る）  … 令和8年度の補正予算（補正予算書の事項別明細書）

出力（site/data。金額はすべて「円」にそろえる）
  index.json    年度の一覧、会計ごとの合計、款・項・目と場面の推移、基金、区の集計
  y2023.json 〜 y2025.json   決算のある年度。事業ごとの「計画→実際」と節別の内訳、歳入の明細、施策ごとの成果指標と行動量
  y2026.json    進行中の年度。当初予算（事業・歳入）、区分変更のひもづけ、予算書のページ、年度の途中の補正予算（s・s2・hs）
  b2023.json 〜 b2025.json   決算のある年度の当初予算（「予算で見る」用）。y2026.json と同じ形

使い方  python3 scripts/build.py [--report]
"""
import argparse
import csv
import datetime
import io
import json
import re
import sys
import unicodedata
from collections import Counter, OrderedDict, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
REF = ROOT / "data" / "ref"
OUT = ROOT / "site" / "data"

FY = 2026                       # 進行中の年度（当初予算だけがある）
SETTLED = [2023, 2024, 2025]    # 決算を事業1件まで見せる年度（令和5〜7年度）
POP_MONTH = 4                   # 1人あたりの計算に使う人口の基準月（年度のはじめ）

# 区が公表している合計。ここと合わなければ止める
EXPECTED_BUDGET = {1: 431_353_010, 21: 84_206_905, 26: 29_414_796, 41: 76_058_953, 52: 0}   # 令和8年度当初（千円）
# 決算概要に書かれている一般会計の額（百万円）。年度: (歳入総額, 歳出総額, 予算現額, 不用額)
EXPECTED_SETTLEMENT = {
    2025: (426_283, 406_571, 438_402, 25_384),
    2024: (405_481, 389_000, 425_854, 29_177),
    2023: (391_894, 371_697, None, None),   # 令和6年度決算概要の「前年度比」から逆算
}
EXPECTED_FUND_2025 = 164_175   # 令和7年度末の基金残高（百万円）
# CSVにはなく、決算概要にだけ書かれている数字（円）。carryFund＝翌年度へ繰り越す財源、real＝実質収支、debt＝年度末の特別区債残高
OFFICIAL_RESULT = {
    2025: {"carryFund": 4_907_000_000, "real": 14_804_000_000, "debt": 34_641_000_000},
    2024: {"carryFund": 3_500_000_000, "real": 12_981_000_000, "debt": 41_832_000_000},
}

# くらしの場面（このサイト独自の分け方）。一般会計の「目」を上から順に当てはめ、最初に合ったものに入れる
#   (款, 項 or None, 目の集合 or None)
SCENES = [
    ("kosodate", "子育て・保育", [("民生費", "児童福祉費", None), ("衛生費", "公衆衛生費", {"母子保健費"})]),
    ("gakko", "学校・教育", [("教育費", "教育総務費", None), ("教育費", "小学校費", None), ("教育費", "中学校費", None),
                         ("教育費", "校外施設費", None), ("教育費", "幼稚園費", None), ("教育費", "学校給食管理費", None)]),
    ("fukushi", "福祉・くらしの支え", [("民生費", "社会福祉費", None), ("民生費", "生活保護費", None)]),
    ("kenko", "健康・医療", [("衛生費", None, None)]),
    ("gomi", "ごみ・環境", [("環境費", None, None)]),
    ("machi", "道路・公園・まちづくり", [("土木費", None, None)]),
    ("bunka", "文化・スポーツ・図書館", [("総務費", "区民費", {"健康村費", "文化・国際費", "文化施設費", "スポーツ振興費", "生涯現役推進費"}),
                                ("教育費", "社会教育費", None)]),
    ("chiiki", "地域・窓口・防災", [("総務費", "区民費", None), ("総務費", "戸籍住民基本台帳費", None)]),
    ("sangyo", "しごと・産業", [("産業経済費", None, None)]),
    ("yakusho", "区役所と議会の運営", [("議会費", None, None), ("総務費", None, None)]),
    ("shokuin", "職員の給与など", [("職員費", None, None)]),
    ("kashi", "借入の返済・積立・予備", [("公債費", None, None), ("諸支出金", None, None), ("予備費", None, None)]),
]


def num(s):
    s = (s or "").replace(",", "").strip()
    if not s:
        return 0
    return int(round(float(s)))


def read_csv(name):
    raw = (RAW / name).read_bytes()
    for enc in ("utf-8-sig", "cp932"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    return list(csv.DictReader(io.StringIO(text.replace("\r\n", "\n").replace("\r", "\n"))))


def scene_of(kan, kou, moku):
    for sid, _label, rules in SCENES:
        for rk, ro, rm in rules:
            if rk == kan and (ro is None or ro == kou) and (rm is None or moku in rm):
                return sid
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--report", action="store_true", help="検算の結果を表示する")
    args = ap.parse_args()
    problems, notes = [], []

    dept = {r["department_name_raw"]: r["department_display_name"]
            for r in csv.DictReader((REF / "department_name_map.csv").open(encoding="utf-8"))}
    sections = json.loads((REF / "sections_r8.json").read_text(encoding="utf-8"))["items"]
    links = json.loads((REF / "revenue_links_r8.json").read_text(encoding="utf-8"))["links"]
    pages = json.loads((REF / "program_pages_r8.json").read_text(encoding="utf-8"))["pages"]
    seika = json.loads((REF / "seika.json").read_text(encoding="utf-8"))
    # 区の資料を読んで、このサイトが自分の言葉で短くまとめたもの（何をするか・届かなかった理由）。手で書いたファイル
    seika_notes = json.loads((REF / "seika_notes.json").read_text(encoding="utf-8"))
    # 進行中の年度の補正予算（議決されたもの）。区の補正予算書から import_hosei.py が取り出したもの
    hosei = json.loads((REF / "hosei_r8.json").read_text(encoding="utf-8"))
    # 過去の年度は、対応表にない部署名がある。略称の「＊」を空白にして出す
    dname = lambda raw: dept.get(raw) or (raw or "").replace("＊", " ")

    bexp = read_csv("ippansaisyutu.csv")
    brev = read_csv("ippansainyu.csv")
    kexp = read_csv("kessan_ippankaikkeisaisyutu.csv")
    krev = read_csv("kessan_ippankaikeisainyuu.csv")
    years = sorted({int(r["年度"]) for r in bexp})           # 2018〜2026
    yi = {y: i for i, y in enumerate(years)}
    NY = len(years)
    kyears = sorted({int(r["年度"]) for r in kexp})            # 2018〜2025
    blank = lambda: [None] * NY

    # ================= 会計ごとの合計と検算 =================
    accounts = OrderedDict()
    def acc(a, name):
        return accounts.setdefault(a, {"id": a, "name": name, "eb": [0] * NY, "eg": blank(), "ex": blank(), "ew": blank(), "eu": blank(),
                                       "rb": [0] * NY, "rg": blank(), "rx": blank()})
    for r in bexp:
        acc(int(r["会計"]), r["会計名称"])["eb"][yi[int(r["年度"])]] += num(r["予算見積額"]) * 1000
    for r in brev:
        acc(int(r["会計"]), r["会計名称"])["rb"][yi[int(r["年度"])]] += num(r["予算見積額"]) * 1000
    ksum = defaultdict(lambda: defaultdict(int))   # (年度, 会計) → 項目 → 円
    for r in kexp:
        a, y = int(r["会計"]), int(r["年度"])
        A, i = acc(a, r["会計名称"]), yi[y]
        # 使わなかった額（不用額）は、区の決算概要と同じく「予算現額 − 執行額 − 翌年度繰越額」とする（CSVの「執行残額」＋「未配当」）
        for key, v in (("eg", num(r["予算現額"])), ("ex", num(r["執行額"])), ("ew", num(r["翌年度繰越額"])),
                       ("eu", num(r["予算現額"]) - num(r["執行額"]) - num(r["翌年度繰越額"]))):
            A[key][i] = (A[key][i] or 0) + v
        for col in ("当初予算額", "補正予算額", "繰越予算額", "流用増減", "予算現額", "未配当", "執行額", "翌年度繰越額", "執行残額"):
            ksum[(y, a)][col] += num(r[col])
    for r in krev:
        a, y = int(r["会計"]), int(r["年度"])
        A, i = acc(a, r["会計名称"]), yi[y]
        A["rg"][i] = (A["rg"][i] or 0) + num(r["予算現額"])
        A["rx"][i] = (A["rx"][i] or 0) + num(r["収入済額"])
        ksum[(y, a)]["歳入当初"] += num(r["当初予算額"])

    for a, A in accounts.items():
        for i, y in enumerate(years):
            if A["eb"][i] != A["rb"][i]:
                problems.append(f"{y} {A['name']}: 当初予算の歳出 {A['eb'][i]:,} ≠ 歳入 {A['rb'][i]:,}")
            if y in kyears:
                s = ksum[(y, a)]
                if s["当初予算額"] != A["eb"][i]:
                    problems.append(f"{y} {A['name']}: 決算CSVの当初予算 {s['当初予算額']:,} ≠ 予算CSV {A['eb'][i]:,}")
                if s["歳入当初"] != A["rb"][i]:
                    problems.append(f"{y} {A['name']}: 歳入決算CSVの当初予算 {s['歳入当初']:,} ≠ 予算CSV {A['rb'][i]:,}")
                if s["当初予算額"] + s["補正予算額"] + s["繰越予算額"] + s["流用増減"] != s["予算現額"]:
                    problems.append(f"{y} {A['name']}: 当初＋補正＋繰越＋流用 ≠ 予算現額")
                gap = s["予算現額"] - s["執行額"] - s["翌年度繰越額"] - s["執行残額"]
                if gap != s["未配当"]:
                    problems.append(f"{y} {A['name']}: 予算現額 − 執行 − 繰越 − 残額 = {gap:,} 円が、未配当 {s['未配当']:,} 円と合わない")
        if A["eb"][yi[FY]] != EXPECTED_BUDGET.get(a, 0) * 1000:
            problems.append(f"{FY} {A['name']}: 当初予算の合計が予算書と合わない")
    G = accounts[1]
    for y, (rin, out, cur, unused) in EXPECTED_SETTLEMENT.items():
        i = yi[y]
        for label, got, want in (("歳入総額", G["rx"][i], rin), ("歳出総額", G["ex"][i], out), ("予算現額", G["eg"][i], cur), ("不用額", G["eu"][i], unused)):
            if want is not None and round(got / 1e6) != want:
                problems.append(f"{y} 一般会計の{label} {got / 1e6:,.0f} 百万円が、決算概要の {want:,} 百万円と合わない")

    for y, r in OFFICIAL_RESULT.items():
        diff = G["rx"][yi[y]] - G["ex"][yi[y]]
        if abs(diff - r["carryFund"] - r["real"]) > 2_000_000:
            problems.append(f"{y}: 歳入−歳出 {diff:,} から繰越財源を引いた額が、決算概要の実質収支と合わない")

    # ================= 推移（款・項・目。番号は年度で変わることがあるので名前でそろえる） =================
    def hist_node():
        return {"b": [0] * NY, "x": blank()}
    def add(node, key, i, v):
        node[key][i] = (node[key][i] or 0) + v
    def history(brows, krows, xcol):
        out = {}
        def nodes(r):
            a = str(int(r["会計"]))
            kan = out.setdefault(a, OrderedDict()).setdefault(r["款名称"], {**hist_node(), "kou": OrderedDict()})
            kou = kan["kou"].setdefault(r["項名称"], {**hist_node(), "moku": OrderedDict()})
            moku = kou["moku"].setdefault(r["目名称"], hist_node())
            return kan, kou, moku
        for r in brows:
            i, v = yi[int(r["年度"])], num(r["予算見積額"]) * 1000
            for n in nodes(r):
                n["b"][i] += v
        for r in krows:
            i, v = yi[int(r["年度"])], num(r[xcol])
            ns = nodes(r)
            for n in ns:
                add(n, "x", i, v)
            ns[0].setdefault("g", blank())
            add(ns[0], "g", i, num(r["予算現額"]))
        return out
    hist_exp = history(bexp, kexp, "執行額")
    hist_rev = history(brev, krev, "収入済額")

    scene_hist = {s: hist_node() for s, _l, _r in SCENES}
    for r in bexp:
        if int(r["会計"]) == 1:
            sc = scene_of(r["款名称"], r["項名称"], r["目名称"])
            if sc is None:
                problems.append(f"場面が決まらない（予算 {r['年度']}）: {r['款名称']}/{r['項名称']}/{r['目名称']}")
            else:
                scene_hist[sc]["b"][yi[int(r["年度"])]] += num(r["予算見積額"]) * 1000
    for r in kexp:
        if int(r["会計"]) == 1:
            sc = scene_of(r["款名称"], r["項名称"], r["目名称"])
            if sc is None:
                problems.append(f"場面が決まらない（決算 {r['年度']}）: {r['款名称']}/{r['項名称']}/{r['目名称']}")
            else:
                add(scene_hist[sc], "x", yi[int(r["年度"])], num(r["執行額"]))

    # ================= 事業ごとの推移（事業番号でたどる） =================
    #   当初予算は、2018〜2025年度は決算CSV、2026年度は予算CSVから。使った額は決算CSVから
    prog_hist = defaultdict(lambda: {"b": blank(), "x": blank()})
    for r in kexp:
        h, i = prog_hist[(int(r["会計"]), r["事業番号"])], yi[int(r["年度"])]
        add(h, "b", i, num(r["当初予算額"]))
        add(h, "x", i, num(r["執行額"]))
    for r in bexp:
        if int(r["年度"]) == FY:
            add(prog_hist[(int(r["会計"]), r["事業番号"])], "b", yi[FY], num(r["予算見積額"]) * 1000)

    # ================= 決算のある年度: 事業ごとの「計画→実際」 =================
    def settled_year(y):
        progs = OrderedDict()
        for r in kexp:
            if int(r["年度"]) != y:
                continue
            a = int(r["会計"])
            key = (a, int(r["款"]), int(r["項"]), int(r["目"]), r["事業番号"])
            p = progs.get(key)
            if p is None:
                p = progs[key] = {
                    "a": a, "k": int(r["款"]), "kn": r["款名称"], "o": int(r["項"]), "on": r["項名称"], "m": int(r["目"]), "mn": r["目名称"],
                    "d": r["大事業名称"], "n": r["事業番号名称"], "dp": dname(r["所属名称"]), "id": r["事業番号"], "t": r["性質区分（名称）"],
                    "b": 0, "s": 0, "c": 0, "f": 0, "g": 0, "x": 0, "w": 0, "u": 0, "_sec": OrderedDict(),
                }
                if a == 1:
                    p["sc"] = scene_of(r["款名称"], r["項名称"], r["目名称"])
            for k, col in (("b", "当初予算額"), ("s", "補正予算額"), ("c", "繰越予算額"), ("f", "流用増減"), ("g", "予算現額"), ("x", "執行額"), ("w", "翌年度繰越額")):
                p[k] += num(r[col])
            p["u"] = p["g"] - p["x"] - p["w"]
            sk = (r["節名称"], r["細節名称"])
            s = p["_sec"].setdefault(sk, [0, 0])
            s[0] += num(r["予算現額"])
            s[1] += num(r["執行額"])
        rows = []
        for p in progs.values():
            p["sec"] = sorted(([n, (d if d != n else ""), g, x] for (n, d), (g, x) in p.pop("_sec").items() if g or x), key=lambda t: -t[3])
            p["h"] = prog_hist[(p["a"], p["id"])]
            rows.append(p)
        rows.sort(key=lambda p: (p["a"], p["k"], p["o"], p["m"], -p["x"]))

        # 歳入のCSVは、同じ収入（歳入番号）が、予算の行と実績の行、担当の部署ごとの行に分かれている。
        # そのまま並べると「予算だけあって収入0円」と「予算になかった収入」に見えてしまうので、歳入番号で1件にまとめる
        merged, where = OrderedDict(), {(p["a"], p["id"]): p for p in rows}
        for r in krev:
            if int(r["年度"]) != y:
                continue
            a = int(r["会計"])
            m = merged.get((a, r["歳入番号"]))
            if m is None:
                m = merged[(a, r["歳入番号"])] = {
                    "a": a, "k": int(r["款"]), "kn": r["款名称"], "o": int(r["項"]), "on": r["項名称"], "m": int(r["目"]), "mn": r["目名称"],
                    "s": r["節名称"], "n": r["細節名称"], "z": r["財源区分名称"], "id": r["歳入番号"], "no": r["歳入番号"],
                    "b": 0, "s2": 0, "c": 0, "g": 0, "t": 0, "x": 0, "l": 0, "w": 0, "_dp": OrderedDict(), "_n": 0,
                }
            elif (m["k"], m["o"], m["m"], m["s"], m["n"]) != (int(r["款"]), int(r["項"]), int(r["目"]), r["節名称"], r["細節名称"]):
                problems.append(f"{y} 歳入番号 {r['歳入番号']}: 同じ番号で、区分や名前のちがう行がある")
            m["_n"] += 1
            for k2, col in (("b", "当初予算額"), ("s2", "補正予算額"), ("c", "繰越予算額"), ("g", "予算現額"),
                            ("t", "調定額"), ("x", "収入済額"), ("l", "不納欠損額"), ("w", "収入未済額")):
                m[k2] += num(r[col])
            d = dname(r["所属名称"])
            m["_dp"][d] = m["_dp"].get(d, 0) + abs(num(r["収入済額"])) + abs(num(r["予算現額"]))
            if r.get("事業番号名称") not in (None, "", "0") and "pn" not in m:
                m["pn"] = r["事業番号名称"]
                e = where.get((a, r.get("事業番号", "")))
                if e:   # 関係する事業へ進めるように、歳出の側の場所を持たせる
                    m["pe"] = [e["a"], e["k"], e["o"], e["m"], e["id"]]
        rev, n_merged = [], 0
        for m in merged.values():
            dps = sorted(m.pop("_dp").items(), key=lambda t: -t[1])
            m["dp"] = dps[0][0] if len(dps) == 1 else f"{dps[0][0]} ほか{len(dps) - 1}部署"
            if len(dps) > 1:
                m["dps"] = [d for d, _ in dps]
            if m.pop("_n") > 1:
                n_merged += 1
            rev.append(m)
        if sum(m["x"] for m in rev) != sum(num(r["収入済額"]) for r in krev if int(r["年度"]) == y):
            problems.append(f"{y}: 歳入番号でまとめたあとの収入済額の合計が、CSVと合わない")
        notes.append(f"{y}年度 歳入: CSV {sum(1 for r in krev if int(r['年度']) == y)}行を、歳入番号で {len(rev)}件にまとめた（複数の行をまとめたもの {n_merged}件）")
        rev.sort(key=lambda p: (p["a"], p["k"], p["o"], p["m"], -p["x"]))
        return {"fy": y, "settled": True, "exp": rows, "rev": rev, "seika": link_seika(y, rows)}

    # ================= 「主要施策の成果」を事業にひもづける =================
    #   区は、実施計画の施策ごとに成果指標と行動量を報告している（主要施策の成果「2.主要事業の説明」）。
    #   ・令和5年度: PDFに「施策を構成する予算事業」が事業番号つきで載っている → そのまま使う
    #   ・令和6・7年度: 対応表は載っていない。かわりに
    #       (1)「3.予算の執行実績」で★が付いた事業（＝「主要事業の説明」で述べた事業）と
    #       (2) 施策ごとの予算現額・決算額・翌年度繰越額（実施計画事業執行実績）
    #     が公表されているので、★の事業のうち合計が3つとも1円単位で合う組み合わせを探す。
    #     1通りに決まったものだけを採用する。同じ方法を令和5年度に当てて、公式の対応表と比べて確かめる
    seika_prev, seika_names, seika_index = {}, {}, {}

    def lead_num(t):
        m = re.match(r"^[^\d\-]{0,3}(-?[\d,]+(?:\.\d+)?)", unicodedata.normalize("NFKC", t or ""))
        return float(m.group(1).replace(",", "")) if m else None

    def subset_sums(items):
        sums = {(0, 0): [0]}
        for i, it in enumerate(items):
            add_ = {}
            for (g, x), masks in sums.items():
                add_.setdefault((g + it["g"], x + it["x"]), []).extend(m | (1 << i) for m in masks)
            for k2, v in add_.items():
                sums.setdefault(k2, []).extend(v)
        return sums

    def find_sets(pool, G, X, W):
        """pool の中から、予算現額・決算額・翌年度繰越額の合計がぴったり合う組み合わせをすべて返す。"""
        pool = [p for p in pool if p["g"] or p["x"]]
        if len(pool) > 40:
            return None
        h = len(pool) // 2
        A, B = pool[:h], pool[h:]
        sa, sb = subset_sums(A), subset_sums(B)
        out = []
        for (g, x), ma in sa.items():
            for mb in sb.get((G - g, X - x), []):
                for m in ma:
                    S = [A[i] for i in range(len(A)) if m >> i & 1] + [B[i] for i in range(len(B)) if mb >> i & 1]
                    if sum(p["w"] for p in S) == W:
                        out.append(S)
        return out

    def link_seika(y, rows):
        Y = seika[str(y)]
        nk = lambda t: re.sub(r"[\s　・･、,，()（）「」]", "", unicodedata.normalize("NFKC", t or "")).lower()
        pno = lambda no: tuple(int(v) for v in no.split("-"))
        # --- PDFの事業の行を、決算データの事業に対応させる（予算現額と執行額が同じ行）
        by = defaultdict(list)
        for r in rows:
            by[(r["g"], r["x"])].append(r)
        stars, lost = [], 0
        for p in Y["programs"]:
            c = by.get((p["g"], p["x"]), [])
            if len(c) > 1:
                c = [r for r in c if nk(r["n"]) == nk(p["name"])] or c
            if len(c) != 1:
                lost += 1
                if p["star"]:
                    problems.append(f"{y} 主要施策の成果: ★の事業「{p['name']}」が決算データの1件に決まらない")
                continue
            if p["star"]:
                c[0]["st"] = 1
                tag = re.search(r"[（(]施策([０-９\d]+)[）)]", p["name"])
                stars.append({"row": c[0], "id": c[0]["id"], "g": c[0]["g"], "x": c[0]["x"], "w": c[0]["w"], "sp": p["sp"],
                              "dp": unicodedata.normalize("NFKC", p["dp"]),
                              "tag": str(int(unicodedata.normalize("NFKC", tag.group(1)))) if tag else None})
        # --- 施策ごとの執行実績の表。政策の合計＝施策の合計、を確かめる
        table = [r for r in Y["table"] if r["kind"] == "pol"]
        pols = sorted(Y["policies"], key=lambda p: pno(p["no"]))
        if len(table) != len(pols):
            problems.append(f"{y} 主要施策の成果: 執行実績の表が {len(table)} 行で、施策 {len(pols)} 本と合わない")
            return None
        group, acc_ = None, 0
        for r in Y["table"] + [{"kind": "total"}]:
            if r["kind"] == "pol":
                acc_ += r["g"] or 0
            elif r["kind"] in ("mid", "total") or (r["kind"] == "area" and y == 2023):
                if group is not None and group["kind"] != "total" and acc_ != group["g"]:
                    problems.append(f"{y} 主要施策の成果: 「{group['name']}」の予算現額が、施策の合計と合わない")
                group, acc_ = r, 0
        # --- ひもづけ
        def in_dept(s, depts):
            ds = [unicodedata.normalize("NFKC", d) for dd in depts for d in dd.split()]
            return any(d == s["dp"] or (d == "総合支所" and s["dp"].endswith("総合支所")) for d in ds)
        solved, open_ = {}, []
        for p, t in zip(pols, table):
            if nk(t["name"])[:6] not in nk(p["name"]):
                problems.append(f"{y} 主要施策の成果: 表の「{t['name']}」と施策{p['no']}「{p['name']}」の並びが合わない")
            if t["g"] is None:
                solved[p["no"]] = ([], "none")
                continue
            sols = find_sets([s for s in stars if in_dept(s, p["dept"])], t["g"], t["x"], t["w"] or 0)
            if sols and len(sols) == 1:
                solved[p["no"]] = (sols[0], "sum")
            else:
                open_.append((p, t))
        # 所管部の中で見つからない施策は、まだどの施策にも入っていない★の事業を候補に足して探す
        used = {s["id"] for S, _ in solved.values() for s in S}
        for p, t in open_:
            pool = [s for s in stars if in_dept(s, p["dept"]) or s["id"] not in used]
            sols = find_sets(pool, t["g"], t["x"], t["w"] or 0)
            if sols and len(sols) == 1:
                solved[p["no"]] = (sols[0], "sum")
            elif y != 2023:   # 令和5年度は公式の対応表を使うので、ここで決まらなくてもよい
                n = "候補が多すぎる" if sols is None else f"{len(sols)}通り"
                problems.append(f"{y} 主要施策の成果: 施策{p['no']}「{p['name']}」の事業の組み合わせが1通りに決まらない（{n}）")
        if y == 2023:
            # 公式の対応表（＋事業名に「（施策N）」と書かれた人件費）を正とし、合計で確かめる。合計からの特定とも比べる
            same = 0
            for p, t in zip(pols, table):
                ids = {l["id"] for l in p["listed"]}
                S = [s for s in stars if s["id"] in ids or s["tag"] == p["no"]]
                if len({s["id"] for s in S}) != len(ids | {s["id"] for s in stars if s["tag"] == p["no"]}):
                    problems.append(f"{y} 主要施策の成果: 施策{p['no']}の対応表にある事業が、★の事業の中に見つからない")
                if (sum(s["g"] for s in S), sum(s["x"] for s in S), sum(s["w"] for s in S)) != (t["g"], t["x"], t["w"] or 0):
                    problems.append(f"{y} 主要施策の成果: 施策{p['no']}の対応表の合計が、執行実績の表と合わない")
                got = solved.get(p["no"])
                if got and {s["id"] for s in got[0]} == {s["id"] for s in S}:
                    same += 1
                solved[p["no"]] = (S, "listed")
            notes.append(f"{y}年度 主要施策の成果: 公式の対応表 {len(pols)}施策。合計額から特定する方法を当てると {same}施策で同じ組み合わせになった")
        # --- 特定財源でもう1つ確かめる（特別会計の事業は特定財源の列がないので、そろっている施策だけ）
        sp_ok = sp_all = 0
        for p, t in zip(pols, table):
            S = solved.get(p["no"], ([], ""))[0]
            if S and all(s["sp"] is not None for s in S):
                sp_all += 1
                if sum(s["sp"] for s in S) == t["sp"]:
                    sp_ok += 1
                else:
                    problems.append(f"{y} 主要施策の成果: 施策{p['no']}の特定財源の合計が、執行実績の表と合わない")
        used = {s["id"] for S, _ in solved.values() for s in S}
        loose = [s for s in stars if s["id"] not in used]
        for s in loose:
            if s["g"] or s["x"]:
                problems.append(f"{y} 主要施策の成果: ★の事業「{s['row']['n']}」がどの施策にも入らない")
        # --- 書き出す形にする
        out = []
        for p, t in zip(pols, table):
            S, how = solved.get(p["no"], ([], "none"))
            for s in S:
                s["row"].setdefault("sk", []).append(p["no"])
            clean = lambda d, keys: {k2: d[k2] for k2 in keys if d.get(k2) not in (None, "")}
            out.append({
                "no": p["no"], "name": p["name"], "field": p["field"], "group": p["group"], "dept": p["dept"],
                "pdf": p["pdf"], "page": p["page"], "items": [i["name"] for i in p["items"]],
                "ind": [clean(i, ("no", "name", "base", "plan", "rev", "actual", "rate", "grade")) for i in p["ind"]],
                "act": [clean(a, ("no", "name", "base", "plan", "rev", "actual", "unit")) for a in p["act"]],
                **clean(p, ("staff", "full")),
                **({"g": t["g"], "x": t["x"], "w": t["w"] or 0, "u": t["u"] or 0} if t["g"] is not None else {}),
                "ids": [s["id"] for s in sorted(S, key=lambda s: -s["x"])], "how": how,
            })
        # --- このサイトがまとめた短い説明を付ける。数が合わないときは、ずれたまま出さないよう止める
        what = seika_notes["what"]["R5" if y == 2023 else "R6"]
        why = seika_notes["why"].get(str(y), {})
        n_why = 0
        for p in out:
            w = what.get(p["no"])
            if w is None or len(w) != len(p["items"]):
                problems.append(f"{y} 主要施策の成果: 施策{p['no']}の「何をするか」の要約が、連なる事業の数と合わない")
            else:
                p["what"] = w
            for ino, text in why.get(p["no"], {}).items():
                hit = [i for i in p["ind"] if i["no"] == ino and i["grade"] in ("C", "D")]
                if not hit:
                    problems.append(f"{y} 主要施策の成果: 施策{p['no']} 指標{ino} の理由の要約が、目標に届かなかった指標に対応しない")
                for i in hit:
                    i["why"] = text
                    n_why += 1
        for no in why:
            if no not in {p["no"] for p in out}:
                problems.append(f"{y} 主要施策の成果: 理由の要約にある施策{no}が、データにない")
        inds = [i for p in out for i in p["ind"]]
        notes.append(f"{y}年度 主要施策の成果: 目標に届かなかった指標（C・D）{sum(1 for i in inds if i['grade'] in ('C', 'D'))}個のうち、区が理由を書いているもの {n_why}個に要約を付けた")
        # 取り出した目標と実績から「実績÷目標」を計算しなおし、区の率と合うかを見る。
        # 合わないものは、減らすことを目指す指標など、区が別の式で率を出しているもの。印（calc）を付けて画面で断る
        simple = other = 0
        for i in inds:
            t, a = lead_num(i.get("rev") or i.get("plan")), lead_num(i.get("actual"))
            if t and a is not None and i.get("rate") is not None:
                if abs(a / t - i["rate"]) < 0.0061:
                    simple += 1
                else:
                    other += 1
                    i["calc"] = "other"
        notes.append(f"{y}年度 主要施策の成果: ★の事業 {len(stars)}件（PDFの行のうち、決算データの1件に決まらない行 {lost}。同額の予備費）/ 施策 {len(out)}本のうち事業が決まった {sum(1 for p in out if p['ids'])}本"
                     f" / 特定財源でも一致 {sp_ok}/{sp_all} / 成果指標 {len(inds)}（目標つき {sum(1 for i in inds if 'plan' in i or 'rev' in i)}）"
                     f" / 「実績÷目標」が区の率と合う {simple}・別の式 {other}"
                     f" / 金額0で施策を決められない★ {len(loose)}件")
        seika_prev[y] = {s["id"]: s["row"].get("sk", []) for s in stars}
        seika_names[y] = {p["no"]: p["name"] for p in out}
        seika_index[y] = [[p["no"], p["name"], p["ids"]] for p in out]
        return {"era": Y["era"], "src": Y["src"], "note": Y["note"], "pol": out}

    # ================= 当初予算（予算で見る） =================
    #   進行中の年度（FY）だけでなく、決算のある年度も、予算そのものを見られるようにする。
    #   予算CSVは 2018〜FY 年度まで同じ形なので、どの年度も同じ作り方ができる。
    #   予算書PDFから取ったもの（節別内訳・歳入と事業の関係・掲載ページ）は FY だけにある。
    #   過去の年度の節別は、決算CSVに入っている「当初予算額」を節ごとに足したもので代える。
    # ================= 進行中の年度: 年度の途中の補正予算 =================
    #   金額は円。歳出は s（補正の合計）、歳入は s2（決算の年度と同じ名前）。hs は [第何次, 円] の並び
    nkey = lambda t: unicodedata.normalize("NFKC", t or "").replace(" ", "").replace("　", "")
    HOSEI_GROUP = "年度の途中の補正予算で加わった明細"
    def apply_hosei(exp, rev):
        stat = Counter()
        def where(rows, it):
            return [r for r in rows if r["a"] == it["a"] and nkey(r["kn"]) == nkey(it["kan"][1])
                    and nkey(r["on"]) == nkey(it["kou"][1]) and nkey(r["mn"]) == nkey(it["moku"][1])]
        def place(rows, it):
            """新しい行の款・項・目。同じ名前の区分があればその番号と名前、なければ補正予算書の番号と名前"""
            mine = [r for r in rows if r["a"] == it["a"]]
            kan = next((r for r in mine if nkey(r["kn"]) == nkey(it["kan"][1])), None)
            k, kn = (kan["k"], kan["kn"]) if kan else (it["kan"][0], it["kan"][1])
            kou = next((r for r in mine if r["k"] == k and nkey(r["on"]) == nkey(it["kou"][1])), None)
            o, on = (kou["o"], kou["on"]) if kou else (it["kou"][0], it["kou"][1])
            moku = next((r for r in mine if r["k"] == k and r["o"] == o and nkey(r["mn"]) == nkey(it["moku"][1])), None)
            if moku:
                return k, kn, o, on, moku["m"], moku["mn"]
            used, m = {r["m"] for r in mine if r["k"] == k and r["o"] == o}, it["moku"][0]
            while m in used:      # 補正で新しくできた目の番号が、ほかの目とぶつかるときはずらす
                m += 100
            return k, kn, o, on, m, it["moku"][1]
        def add(row, it, key):
            row[key] = row.get(key, 0) + it["v"] * 1000
            hs = row.setdefault("hs", [])
            if hs and hs[-1][0] == it["r"]:
                hs[-1][1] += it["v"] * 1000
            else:
                hs.append([it["r"], it["v"] * 1000])
            if it.get("fs"):
                row["hf"] = 1     # お金の出どころだけを入れかえた回がある（補正額0円）
        new_exp, new_rev = {}, {}
        for it in hosei["exp"]:
            hit = [r for r in where(exp, it) if nkey(it["n"]) in (nkey(r["n"]), nkey(r["y"]))]
            if len(hit) > 1:
                hit = [r for r in hit if r["b"]] or hit
            if len(hit) > 1:
                problems.append(f"補正予算 {it['r']}次: 事業「{it['n']}」に当たる行が {len(hit)} 件ある")
                continue
            if hit:
                row = hit[0]
                stat["歳出 事業へ"] += 1
            else:
                k, kn, o, on, m, mn = place(exp, it)
                key = (it["a"], k, o, m, nkey(it["n"]))
                row = new_exp.get(key)
                if not row:
                    row = new_exp[key] = {"a": it["a"], "k": k, "kn": kn, "o": o, "on": on, "m": m, "mn": mn, "d": it["d"], "y": it["n"], "n": it["n"],
                                          "dp": it["dp"], "b": 0, "p": 0, "t": "", "id": f"H{it['r']}-{len(new_exp)}",
                                          "h": {"b": blank(), "x": blank()}, "hn": it["r"]}
                    if it["a"] == 1:
                        row["sc"] = scene_of(kn, on, mn)
                    exp.append(row)
                stat["歳出 補正でできた事業"] += 1
            add(row, it, "s")
        z_of = defaultdict(Counter)       # 新しい歳入の行の財源区分は、同じ款のほかの行でいちばん多いもの
        for r in rev:
            z_of[(r["a"], r["k"])][r["z"]] += 1
        exp_by = defaultdict(list)
        for r in exp:
            exp_by[(r["a"], nkey(r["n"]))].append(r)
        for it in hosei["rev"]:
            hit = [r for r in where(rev, it) if nkey(r["n"]) == nkey(it["n"])]
            if len(hit) > 1:
                hit = [r for r in hit if r["b"]] if sum(1 for r in hit if r["b"]) == 1 else hit
            if len(hit) == 1:
                row = hit[0]
                stat["歳入 明細へ"] += 1
            else:
                k, kn, o, on, m, mn = place(rev, it)
                key = (it["a"], k, o, m, nkey(it["n"]))
                row = new_rev.get(key)
                if not row:
                    zc = z_of.get((it["a"], k))
                    row = new_rev[key] = {"a": it["a"], "k": k, "kn": kn, "o": o, "on": on, "m": m, "mn": mn, "s": HOSEI_GROUP, "n": it["n"],
                                          "dp": it["dp"], "z": zc.most_common(1)[0][0] if zc else "", "b": 0, "p": 0,
                                          "id": f"H{it['r']}-{len(new_rev)}", "no": "", "hn": it["r"]}
                    rev.append(row)
                stat["歳入 補正の明細として足す" + ("（同じ名前が複数）" if hit else "")] += 1
            add(row, it, "s2")
            # 補正予算書の「充当事業」（この収入をあてる事業）。同じ会計の同じ名前の事業へつなぐ
            for name in it.get("to", []):
                ts = exp_by.get((it["a"], nkey(name)), [])
                t = max(ts, key=lambda x: x["b"] + x.get("s", 0)) if ts else None
                link = [name, t["a"], t["k"], t["o"], t["m"], t["id"]] if t else [name]
                if link not in row.setdefault("hto", []):
                    row["hto"].append(link)
                if t and row["id"] not in t.setdefault("hfr", []):
                    t["hfr"].append(row["id"])
        # 検算: 会計ごと・回ごとに、行に足した補正額が議案第1条の総額と合うか
        for rd in hosei["rounds"]:
            for a, g in rd["accounts"].items():
                a, want = int(a), g["total"] * 1000
                got_e = sum(v for x in exp if x["a"] == a for r_, v in x.get("hs", []) if r_ == rd["no"])
                got_r = sum(v for x in rev if x["a"] == a for r_, v in x.get("hs", []) if r_ == rd["no"])
                if got_e != want or got_r != want:
                    problems.append(f"補正予算 {rd['no']}次 会計{a}: 歳出 {got_e:,}・歳入 {got_r:,} が、議案第1条の {want:,} と合わない")
        notes.append(f"{FY}年度の補正予算（{len(hosei['rounds'])}回・議案 {sum(len(rd['accounts']) for rd in hosei['rounds'])}本）: "
                     + "、".join(f"{k} {v}行" for k, v in stat.items()))

    def budget_year(y):
        live = y == FY
        prev_x = {}   # 前年度に使った額（事業番号ごと）
        for r in kexp:
            if int(r["年度"]) == y - 1:
                k = (int(r["会計"]), r["事業番号"])
                prev_x[k] = prev_x.get(k, 0) + num(r["執行額"])
        exp = []
        for r in bexp:
            if int(r["年度"]) != y:
                continue
            a = int(r["会計"])
            row = {
                "a": a, "k": int(r["款"]), "kn": r["款名称"], "o": int(r["項"]), "on": r["項名称"],
                "m": int(r["目"]), "mn": r["目名称"], "d": r["大事業名称"], "y": r["予算事業名称"], "n": r["内訳事業名称"],
                "dp": dept.get(r["所属名称"], ""), "b": num(r["予算見積額"]) * 1000, "p": num(r["予算前額"]) * 1000,
                "t": r["事業別性質別区分名称"], "id": r["事業番号"], "h": prog_hist[(a, r["事業番号"])],
                "_g": f"{a}-{int(r['款'])}-{int(r['項'])}-{int(r['目'])}-{int(r['大事業'])}-{int(r['予算事業'])}",
            }
            if (a, r["事業番号"]) in prev_x:
                row["px"] = prev_x[(a, r["事業番号"])]
            if seika_prev.get(y - 1, {}).get(r["事業番号"]):
                row["pk"] = seika_prev[y - 1][r["事業番号"]]   # 前の年度に入っていた施策
            if seika_prev.get(y, {}).get(r["事業番号"]):
                row["sk"] = seika_prev[y][r["事業番号"]]       # この年度に入っている施策（決算のある年度）
            if live and pages.get(f"{a}-{r['事業番号']}"):
                row["pg"] = pages[f"{a}-{r['事業番号']}"]
            if r["重点事業区分名称"] and r["重点事業区分名称"] != "欠番":
                row["j"] = r["重点事業区分名称"]
            if a == 1:
                row["sc"] = scene_of(r["款名称"], r["項名称"], r["目名称"])
            exp.append(row)
        exp.sort(key=lambda x: (x["a"], x["k"], x["o"], x["m"], -x["b"]))

        # 目の合計と、節別内訳の合計が合うか
        moku_sum = defaultdict(int)
        for x in exp:
            moku_sum[f"{x['a']}-{x['k']}-{x['o']}-{x['m']}"] += x["b"]
        sec_out = {}
        if live:   # 予算書PDF由来
            for key, total in moku_sum.items():
                s = sections.get(key)
                if not s:
                    if total:
                        problems.append(f"節別内訳がない目: {key}")
                    continue
                if s["amount"] * 1000 != total:
                    problems.append(f"目 {key}: 事業の合計 ≠ 節別内訳の合計")
                sec_out[key] = [[n, v * 1000, page] for _c, n, v, page, _b in s["sections"] if v]
        else:      # 決算CSVの「当初予算額」を、目と節ごとに足す
            by_sec = defaultdict(lambda: defaultdict(int))
            for r in kexp:
                if int(r["年度"]) == y:
                    by_sec[f"{int(r['会計'])}-{int(r['款'])}-{int(r['項'])}-{int(r['目'])}"][r["節名称"]] += num(r["当初予算額"])
            bad = 0
            for key, total in moku_sum.items():
                secs = by_sec.get(key, {})
                if sum(secs.values()) != total:
                    bad += 1
                    continue          # 予算CSVと決算CSVで目の区切りがちがうところは、節別を出さない
                sec_out[key] = [[n, v, None] for n, v in sorted(secs.items(), key=lambda t: -t[1]) if v]
            notes.append(f"{y}年度の予算: 節別（決算CSVの当初予算額）が目の合計と合う {len(sec_out)}目、合わないので出さない {bad}目")

        rev, seen_no = [], defaultdict(int)
        by_group = defaultdict(list)
        for x in exp:
            by_group[x["_g"]].append(x)
        link_hit = 0
        for r in brev:
            if int(r["年度"]) != y:
                continue
            a = int(r["会計"])
            seen_no[(a, r["歳入番号"])] += 1
            n_dup = seen_no[(a, r["歳入番号"])]
            row = {
                "a": a, "k": int(r["款"]), "kn": r["款名称"], "o": int(r["項"]), "on": r["項名称"],
                "m": int(r["目"]), "mn": r["目名称"], "s": r["節名称"], "n": r["細節名称"],
                "dp": dept.get(r["所属名称"], ""), "z": r["財源区分名称"],
                "b": num(r["予算見積額"]) * 1000, "p": num(r["予算前額"]) * 1000,
                "id": r["歳入番号"] + (f"-{n_dup}" if n_dup > 1 else ""), "no": r["歳入番号"],
            }
            # この収入をあてる歳出の事業（予算書の歳入明細の説明欄より。金額の配分は分からない）
            lk = live and links.get(f"{a}-{int(r['款'])}-{int(r['項'])}-{int(r['目'])}-{int(r['節'])}-{int(r['細節'])}-{r['所属']}")
            if lk:
                row["pg"] = lk[0]["page"]
                row["to"] = []
                for t in lk:
                    targets = by_group.get(t["g"] or "", [])
                    if targets:
                        link_hit += 1
                        first = max(targets, key=lambda x: x["b"])
                        row["to"].append([t["name"], first["a"], first["k"], first["o"], first["m"], first["id"]])
                        for x in targets:
                            x.setdefault("fr", []).append(row["id"])
                    else:
                        row["to"].append([t["name"]])
            rev.append(row)
        rev.sort(key=lambda x: (x["a"], x["k"], x["o"], x["m"], -x["b"]))
        for x in exp:
            del x["_g"]
        if live:
            apply_hosei(exp, rev)
            exp.sort(key=lambda x: (x["a"], x["k"], x["o"], x["m"], -x["b"]))
            rev.sort(key=lambda x: (x["a"], x["k"], x["o"], x["m"], -x["b"]))

        # ---- 区分・会計・番号が変わっただけの行をつなぐ ----
        #   歳出: 同じ事業名で「前年度あり→今年度0円」と「前年度0円→今年度あり」が対になっているもの
        moves = []
        new_by, zero_by = defaultdict(list), defaultdict(list)
        for x in exp:
            if x["b"] and not x["p"]:
                new_by[x["n"]].append(x)
            if x["p"] and not x["b"]:
                zero_by[x["n"]].append(x)
        ref = lambda x: [x["a"], x["k"], x["o"], x["m"], x["id"]]
        for name, news in new_by.items():
            olds = zero_by.get(name)
            if not olds:
                continue
            for x in news:
                x["mv"] = {"from": [ref(o) + [o["kn"], o["on"], o["mn"], o["p"]] for o in olds]}
                if len(news) == 1:
                    x["mv"]["p"] = sum(o["p"] for o in olds)
                    x["px"] = sum(o.get("px", 0) for o in olds)
                    # 推移は、前の区分の行の額でさかのぼる
                    merged = {"b": list(x["h"]["b"]), "x": list(x["h"]["x"])}
                    for key in ("b", "x"):
                        for i in range(NY):
                            if merged[key][i] is None and not (key == "b" and i == yi[y]):
                                vals = [o["h"][key][i] for o in olds if o["h"][key][i] is not None]
                                if vals:
                                    merged[key][i] = sum(vals)
                    x["h"] = merged
            for o in olds:
                o["mt"] = [ref(x) + [x["kn"], x["on"], x["mn"], x["b"]] for x in news]
            moves.append(f"{name}: " + " / ".join(f"{o['kn']}›{o['mn']}" for o in olds) + " → " + " / ".join(f"{x['kn']}›{x['mn']}" for x in news))
        #   歳入: 同じ目・節・細節の名前で、番号だけが変わっているもの（1対1にできないので、まとめて印を付ける）
        grp = defaultdict(list)
        for x in rev:
            grp[(x["a"], x["k"], x["o"], x["m"], x["s"], x["n"])].append(x)
        for rows in grp.values():
            if any(x["b"] and not x["p"] for x in rows) and any(x["p"] and not x["b"] for x in rows):
                for x in rows:
                    if bool(x["b"]) != bool(x["p"]):
                        x["mv"] = 1
        # ---- 会計の廃止にともなう組み替え（説明文は site/words.js の REORG に置く） ----
        changed = lambda x: bool(x["b"]) != bool(x["p"])
        if y == 2026:   # 学校給食費会計の廃止（令和7年度末）
            for x in exp:
                if changed(x) and ("学校給食" in x["mn"] or x["kn"] == "学校給食費" or "学校給食" in x["n"]):
                    x["g"] = "kyushoku"
            for x in rev:
                if changed(x) and (x["a"] == 52 or "学校給食" in x["s"] or "学校給食" in x["n"]):
                    x["g"] = "kyushoku"
        notes.append(f"{y}年度の予算: 事業の行 {len(exp)}件・歳入 {len(rev)}件、区分が変わっただけの事業 {len(moves)}組"
                     + (f"、歳入と事業の関係 {link_hit}件、PDFページのある事業 {sum(1 for x in exp if 'pg' in x)}件" if live else ""))
        return {"fy": y, "settled": False, "exp": exp, "rev": rev, "sections": sec_out,
                "seikaPrev": seika_names.get(y - 1, {}), "seikaNow": seika_names.get(y, {})}, moves

    # ================= 区が集計した数字 =================
    def small(name, keys, scale=1):
        out = []
        for r in read_csv(name):
            if not (r.get("年度") or "").strip():
                continue
            out.append([int(r["年度"])] + [" ".join((r[k] or "").split()) for k in keys[:-1]] + [num(r[keys[-1]]) * scale])
        return out
    nature_b = small("saisyutu_seishitsu.csv", ["区分", "節等", "予算額"], 1_000_000)
    funding_b = small("sainyu_zaigen.csv", ["区分", "款", "予算額"], 1_000_000)
    nature_x = small("kessan_saisyutuseisitu.csv", ["区分", "区分詳細", "金額（千円）"], 1000)
    funding_x = small("kessan_sainyuseisitu.csv", ["区分", "款", "決算額(千円)"], 1000)
    outlook = {"rev": small("sainyur8-r12chukir8nen1gatsu.csv", ["区分", "予算額"], 1_000_000),
               "exp": small("saisyutur8-r12chukir8nen1gatsu.csv", ["区分", "予算額"], 1_000_000)}
    funds = [r for r in small("kessan_kikin.csv", ["大項目名称", "小項目名称", "基金残高"], 1000) if r[0] in kyears]
    f25 = sum(r[-1] for r in funds if r[0] == 2025)
    if round(f25 / 1e6) != EXPECTED_FUND_2025:
        problems.append(f"2025年度末の基金残高 {f25 / 1e6:,.0f} 百万円が、決算概要の {EXPECTED_FUND_2025:,} 百万円と合わない")
    for label, rows, y, total in (("性質別（予算）", nature_b, FY, G["eb"][yi[FY]]), ("財源別（予算）", funding_b, FY, G["rb"][yi[FY]]),
                                  ("性質別（決算）", nature_x, 2025, G["ex"][yi[2025]]), ("財源別（決算）", funding_x, 2025, G["rx"][yi[2025]])):
        s = sum(r[-1] for r in rows if r[0] == y)
        if abs(s - total) > 6_000_000:
            problems.append(f"{label}の合計 {s:,} が一般会計 {total:,} と合わない")

    population = {}
    for y in SETTLED + [FY]:
        p = next(r for r in read_csv(f"{y}jinko-zeniki.csv") if int(r["月"]) == POP_MONTH)
        population[y] = {"total": int(p["総人口"]), "asOf": "-".join(f"{int(x):02d}" for x in p["基準日"].split("/"))}

    # ================= 書き出し =================
    OUT.mkdir(parents=True, exist_ok=True)
    dump = lambda name, data: (OUT / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    sizes = {}
    for y in SETTLED:
        data = settled_year(y)
        for p in data["exp"]:
            if p["a"] == 1 and p.get("sc") is None:
                problems.append(f"{y}: 場面が決まらない事業 {p['kn']}/{p['on']}/{p['mn']}")
        dump(f"y{y}.json", data)
        sizes[y] = (len(data["exp"]), len(data["rev"]))
    cur, moves = budget_year(FY)
    dump(f"y{FY}.json", cur)
    sizes[FY] = (len(cur["exp"]), len(cur["rev"]))
    # 決算のある年度の「予算で見る」用（b2023.json 〜）
    bsizes = {}
    for y in SETTLED:
        bud, _ = budget_year(y)
        i = yi[y]
        for a, A in accounts.items():
            got = sum(x["b"] for x in bud["exp"] if x["a"] == a)
            if got != A["eb"][i]:
                problems.append(f"{y}年度の予算: {A['name']}の事業の合計 {got:,} が、当初予算の合計 {A['eb'][i]:,} と合わない")
        dump(f"b{y}.json", bud)
        bsizes[y] = (len(bud["exp"]), len(bud["rev"]))
    dump("index.json", {
        "meta": {"built": datetime.date.today().isoformat(), "fy": FY, "years": SETTLED + [FY], "settled": SETTLED,
                 "histYears": years, "actualYears": kyears, "population": population, "result": OFFICIAL_RESULT,
                 "hosei": {"fy": FY, "src": hosei["src"],
                           "rounds": [{**{k: v for k, v in rd.items() if k != "accounts"},
                                       "accounts": {a: {**g, "total": g["total"] * 1000} for a, g in rd["accounts"].items()}} for rd in hosei["rounds"]]}},
        "accounts": list(accounts.values()),
        "scenes": [{"id": s, "label": l} for s, l, _ in SCENES],
        "hist": {"exp": hist_exp, "rev": hist_rev},
        "sceneHist": scene_hist,
        "funds": funds,
        "nature": {"b": nature_b, "x": nature_x},
        "funding": {"b": funding_b, "x": funding_x},
        "outlook": outlook,
        "seika": seika_index,
    })
    old = OUT / "yosan.json"
    if old.exists():
        old.unlink()

    if args.report or problems:
        print(f"予算 {years[0]}〜{years[-1]}年度 / 決算 {kyears[0]}〜{kyears[-1]}年度 / 事業1件まで見せる年度 {SETTLED} ＋ 進行中 {FY}")
        print("一般会計（億円）: 年度  当初予算 → 予算現額 → 使った額 / 翌年度へ / 使わなかった額   ｜ 歳入の見込み → 収入済")
        for y in kyears:
            i = yi[y]
            print(f"  {y}  {G['eb'][i] / 1e8:8,.1f} → {G['eg'][i] / 1e8:8,.1f} → {G['ex'][i] / 1e8:8,.1f} / {G['ew'][i] / 1e8:6,.1f} / {G['eu'][i] / 1e8:6,.1f}  ｜ {G['rb'][i] / 1e8:8,.1f} → {G['rx'][i] / 1e8:8,.1f}")
        print(f"  {FY}  {G['eb'][yi[FY]] / 1e8:8,.1f}（当初予算のみ）")
        for y, (ne, nr) in sizes.items():
            f = OUT / f"y{y}.json"
            print(f"  y{y}.json  事業 {ne}件 / 歳入 {nr}件  {f.stat().st_size / 1024:,.0f} KB")
        for y, (ne, nr) in bsizes.items():
            f = OUT / f"b{y}.json"
            print(f"  b{y}.json  予算の行 {ne}件 / 歳入 {nr}件  {f.stat().st_size / 1024:,.0f} KB")
        print(f"  index.json  {(OUT / 'index.json').stat().st_size / 1024:,.0f} KB")
        for n in notes:
            print("  ・", n)
        for m in moves:
            print("     ", m)
    if problems:
        print("\n!! 検算で合わないところがあります")
        for p in problems[:40]:
            print("  -", p)
        sys.exit(1)
    if args.report:
        print("検算: すべて一致")


if __name__ == "__main__":
    main()
