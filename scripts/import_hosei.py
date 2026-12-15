#!/usr/bin/env python3
"""区の補正予算書（PDF）から、令和8年度の補正予算を事業・歳入の明細ごとに data/ref/hosei_r8.json へ取り出す。

  tools/mirai-gikai-budget-data-input-profile/packages/budget-data/.venv/bin/python \
      tools/yosan-setagaya/scripts/import_hosei.py

pdfplumber が要るので、予算データ基盤の venv の python で動かす（import_seika.py と同じ）。
ここでは「取り出す」だけを行い、事業の行へのひもづけと検算は build.py が行う。

読むところ（補正予算書の後半「補正予算説明書」の、歳入歳出補正予算事項別明細書）
  見出しのページ  (款) の下に、款・項・目ごとの 補正前の額・補正額・計。字下げで款・項・目を見分ける
  説明のページ    説明欄。歳出は「大事業の補正」とその下の「事業（部署）」、歳入は「細節の補正（部署）」と充当事業
説明の金額を目の補正額に足し上げて、目 → 款 → 議案第1条の総額 の順に、1円（千円）単位で合うことを確かめる。
合わなければ止まる。区の文章（補正の理由など）は取り出さない。
"""
import json
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "hosei_r8"
OUT = ROOT / "data" / "ref" / "hosei_r8.json"
BASE = "https://www.city.setagaya.lg.jp"

# 補正の回ごとの議決日（区議会「定例会・臨時会の結果」の議決内容より。PDF には提出日しかない）
ROUNDS = [
    {"no": 1, "pdf": "r8nendo_1jihosei.pdf", "decided": "2026-06-19", "session": "令和8年第2回区議会定例会", "result": BASE + "/02030/34016.html"},
    {"no": 2, "pdf": "r8nendo_2jihosei.pdf", "decided": "2026-07-06", "session": "令和8年第2回区議会臨時会", "result": BASE + "/02030/34024.html"},
    {"no": 3, "pdf": "r8nendo_3jihosei.pdf", "decided": "2026-09-29", "session": "令和8年第3回区議会定例会", "result": BASE + "/02030/36459.html"},
    {"no": 4, "pdf": "r8nendo_4jihosei.pdf", "decided": "2026-12-04", "session": "令和8年第4回区議会定例会", "result": BASE + "/02030/37099.html"},
]
SRC = {
    "books": BASE + "/02022/33442.html",     # 令和8年度補正予算（補正予算書）
    "summary": BASE + "/02022/33443.html",   # 令和8年度補正予算概要
    "asOf": "2026-12-04",                    # 区のページの最終更新日
}
ACCOUNTS = {"一般会計": 1, "国民健康保険事業会計": 21, "後期高齢者医療会計": 26, "介護保険事業会計": 41}

sp = lambda s: (s or "").replace(" ", "").replace("　", "")      # 名前はPDFの字のまま（空白だけ除く）
nk = lambda s: unicodedata.normalize("NFKC", sp(s))               # 見分けるときは字形をそろえる（全角かっこも半角になる）


def amount(s):
    """「△ 1,029,000」「1,015,176」を千円の整数に。数でなければ None"""
    t = nk(s)
    m = re.fullmatch(r"(△)?([\d,]+)", t)
    if not m:
        return None
    v = int(m.group(2).replace(",", ""))
    return -v if m.group(1) else v


def lines_of(page, x_min=0, x_max=9999):
    """ページの語を、行（上からの位置）ごとにまとめる。[(top, [(x0, text), ...]), ...]"""
    rows = defaultdict(list)
    for w in page.extract_words():
        if x_min <= w["x0"] < x_max:
            rows[round(w["top"] / 3)].append((w["x0"], w["text"]))
    return [(k * 3, sorted(v)) for k, v in sorted(rows.items())]


def split_amount(tokens, x_from):
    """行の右側（x_from より右）にある金額を取り出す。△ が別の語になっていることがある"""
    tail = [t for x, t in tokens if x >= x_from]
    if not tail:
        return tokens, None
    v = amount("".join(tail))
    if v is None:
        return tokens, None
    return [(x, t) for x, t in tokens if x < x_from], v


def parse_book(rd, problems):
    pdf = pdfplumber.open(RAW / rd["pdf"])
    acct, side = None, None
    in_detail = False                      # 補正予算説明書（事項別明細書）に入ったか
    gian = {}                              # 会計 → 議案番号・提出日・総額
    heads = defaultdict(list)              # (会計, 歳入/歳出) → 目の並び
    kan_lines = defaultdict(list)          # (会計, 歳入/歳出) → 款の行
    items = defaultdict(list)              # (会計, 歳入/歳出) → 説明の行（並び順）
    cur = None
    for pi, page in enumerate(pdf.pages, 1):
        text = page.extract_text() or ""
        flat = re.sub(r"\s", "", nk(text))
        if not flat:
            continue
        # 議案のページ: 会計・議案番号・提出日・総額
        m = re.search(r"議案第(\d+)号令和8年度世田谷区(\S+?会計)補正予算\(第(\d)次\)", flat)
        if m:
            a = ACCOUNTS[m.group(2)]
            t = re.search(r"歳入歳出それぞれ(△?[\d,]+)千円を追加", flat)
            d = re.search(r"令和8年(\d+)月(\d+)日提出", flat)
            gian[a] = {"gian": f"議案第{m.group(1)}号", "round": int(m.group(3)), "total": amount(t.group(1)),
                       "submitted": f"2026-{int(d.group(1)):02d}-{int(d.group(2)):02d}"}
            continue
        if "補正予算説明書" in flat:
            in_detail = True
        # 会計の扉のページ（「国民健康保険事業会計」とページ番号だけ）
        m = re.fullmatch(r"(一般会計|国民健康保険事業会計|後期高齢者医療会計|介護保険事業会計)\d*", flat)
        if m:
            acct = ACCOUNTS[m.group(1)]
            continue
        if not in_detail or acct is None:
            continue
        if flat.startswith("2.歳入"):
            side = "rev"
        if flat.startswith("3.歳出"):
            side = "exp"
        key = (acct, side)
        if "(款)" in flat and "補正前の額" in flat:
            # 見出しのページ。字下げ: 款 x≈47、項 x≈59〜62、目 x≈71〜76
            for _top, toks in lines_of(page, 0, 400 if side == "exp" else 9999):   # 歳出は右の「財源内訳」（x≈410〜）を読まない
                if not toks or not re.match(r"\d{2}", toks[0][1]):
                    continue
                x0 = toks[0][0]
                s = " ".join(t for _x, t in toks)
                m = re.match(r"(\d{2})\s*(.+?)\s+(△?\s?[\d,]+)\s+(△?\s?[\d,]+)\s+(△?\s?[\d,]+)$", s)
                if not m:
                    continue
                code, name, v = int(m.group(1)), sp(m.group(2)), amount(m.group(4))
                level = "kan" if x0 < 54 else "kou" if x0 < 66 else "moku"
                if level == "kan":
                    kan_lines[key].append({"code": code, "name": name, "v": v})
                    cur = {"kan": [code, name]}
                elif level == "kou":
                    cur = {"kan": cur["kan"], "kou": [code, name]}
                else:
                    heads[key].append({**cur, "moku": [code, name], "v": v, "page": pi})
            continue
        if "説明" in flat and "区分" in flat and "金額" in flat:
            # 説明のページ。説明欄は x≈170 から右。番号の位置で、大事業（x<184）と事業（x≥184）を見分ける
            for _top, toks in lines_of(page, 168):
                if not toks or toks[0][1].startswith("（単位") or toks[0][1] in ("説明", "：", "千円）"):
                    continue
                if any(t.startswith("（単位") for _x, t in toks):
                    continue
                first = toks[0][1]
                body = "".join(t for _x, t in toks)
                if re.fullmatch(r"\d{1,3}", nk(body)) and toks[0][0] > 480:
                    continue                                  # ページ番号
                if first.startswith("特財") or first.startswith("充当事業"):
                    if items[key] and first.startswith("充当事業"):
                        tx = sp("".join(t for _x, t in toks))
                        m = re.match(r"充当事業：(.+?)[･・]P\d+$", tx)
                        items[key][-1].setdefault("to", []).append(m.group(1) if m else tx.replace("充当事業：", ""))
                    continue
                if re.match(r"[（(]\d+[)）]", nk(first)):
                    continue                                  # (1)財源更正 などの内訳
                rest, v = split_amount(toks, 430)
                if rest and re.fullmatch(r"\d{1,3}", rest[0][1]):
                    lv = 1 if rest[0][0] < 184 else 2
                    items[key].append({"lv": lv, "no": int(rest[0][1]), "text": sp("".join(t for _x, t in rest[1:])), "v": v, "page": pi})
                elif items[key]:
                    it = items[key][-1]
                    if rest and nk(rest[0][1]).startswith("財源更正"):
                        it["fs"] = True                       # お金の出どころだけを入れかえる（補正額は0円）
                    elif rest:
                        it["text"] += sp("".join(t for _x, t in rest))
                    if v is not None and it["v"] is None:
                        it["v"] = v
    pdf.close()

    # ---- 説明の行を目に割り当て、合計を確かめる ----
    out_exp, out_rev = [], []
    for (a, side), hs in heads.items():
        its = items[(a, side)]
        for i, it in enumerate(its):
            if it["v"] is None and it.get("fs"):
                it["v"] = 0
            # 下の事業がすべて財源更正だけの大事業は、補正額0円
            if it["v"] is None and it["lv"] == 1:
                subs = []
                for x in its[i + 1:]:
                    if x["lv"] == 1:
                        break
                    subs.append(x)
                if subs and all(x.get("fs") for x in subs):
                    it["v"] = 0
        for it in its:
            if it["v"] is None:
                problems.append(f"{rd['no']}次 会計{a} {side}: 金額の読めない行 p{it['page']} {it['text']}")
        top = [it for it in its if it["lv"] == 1]
        qi, acc, assigned = 0, 0, []
        for it in top:
            if qi >= len(hs):
                problems.append(f"{rd['no']}次 会計{a} {side}: 目より多い説明 p{it['page']} {it['text']}")
                break
            it["head"] = hs[qi]
            acc += it["v"] or 0
            if acc == hs[qi]["v"]:
                qi, acc = qi + 1, 0
        if qi != len(hs) or acc:
            problems.append(f"{rd['no']}次 会計{a} {side}: 説明の金額が目の補正額に合わない（目 {len(hs)} のうち {qi} まで合った）")
        kan_total = sum(k["v"] for k in kan_lines[(a, side)])
        if kan_total != sum(h["v"] for h in hs):
            problems.append(f"{rd['no']}次 会計{a} {side}: 款の合計 {kan_total:,} ≠ 目の合計")
        if gian.get(a) and kan_total != gian[a]["total"]:
            problems.append(f"{rd['no']}次 会計{a} {side}: 款の合計 {kan_total:,} ≠ 議案第1条の総額 {gian[a]['total']:,}")
        if side == "rev":
            for it in top:
                m = re.fullmatch(r"(.+?)の補正（(.+?)）", it["text"])
                h = it["head"]
                out_rev.append({"r": rd["no"], "a": a, "kan": h["kan"], "kou": h["kou"], "moku": h["moku"],
                                "n": m.group(1) if m else it["text"], "dp": m.group(2) if m else "", "v": it["v"],
                                "to": it.get("to", []), "page": it["page"]})
        else:
            parent = None
            subs = defaultdict(int)
            for it in its:
                if it["lv"] == 1:
                    parent = it
                    continue
                m = re.fullmatch(r"(.+)（([^（）]+)）", it["text"])
                h = parent["head"]
                subs[id(parent)] += it["v"] or 0
                out_exp.append({"r": rd["no"], "a": a, "kan": h["kan"], "kou": h["kou"], "moku": h["moku"],
                                "d": re.sub(r"の補正$", "", parent["text"]), "no": it["no"],
                                "n": m.group(1) if m else it["text"], "dp": m.group(2) if m else "", "v": it["v"], "page": it["page"],
                                **({"fs": 1} if it.get("fs") else {})})
            for it in top:
                if subs[id(it)] != it["v"]:
                    problems.append(f"{rd['no']}次 会計{a}: 大事業「{it['text']}」{it['v'] or 0:,} ≠ 事業の合計 {subs[id(it)]:,}（p{it['page']}）")
    return gian, out_exp, out_rev


def main():
    problems = []
    rounds, exp, rev = [], [], []
    for rd in ROUNDS:
        gian, e, r = parse_book(rd, problems)
        if not gian:
            problems.append(f"{rd['no']}次: 議案のページが見つからない")
        rounds.append({"no": rd["no"], "decided": rd["decided"], "session": rd["session"], "result": rd["result"],
                       "pdf": SRC["books"], "accounts": {str(a): g for a, g in sorted(gian.items())}})
        exp += e
        rev += r
        for a, g in gian.items():
            se, sr = sum(x["v"] for x in e if x["a"] == a), sum(x["v"] for x in r if x["a"] == a)
            print(f"{rd['no']}次 {g['gian']} 会計{a}: 議案第1条 {g['total']:,}千円 / 歳出の事業の合計 {se:,} / 歳入の明細の合計 {sr:,}"
                  f"（提出 {g['submitted']}・議決 {rd['decided']}）")
            if se != g["total"] or sr != g["total"]:
                problems.append(f"{rd['no']}次 会計{a}: 事業・明細の合計が議案第1条の総額と合わない")
    if problems:
        print("\n".join("× " + p for p in problems))
        sys.exit(1)
    OUT.write_text(json.dumps({"src": SRC, "rounds": rounds, "exp": exp, "rev": rev}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"検算: すべて一致。歳出の事業 {len(exp)}行・歳入の明細 {len(rev)}行 → {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
