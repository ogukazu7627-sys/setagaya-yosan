#!/usr/bin/env python3
"""区の「主要施策の成果」と施策評価のExcelから、事業にひもづける材料を data/ref/seika.json に取り出す。

  tools/mirai-gikai-budget-data-input-profile/packages/budget-data/.venv/bin/python \
      tools/yosan-setagaya/scripts/import_seika.py

pdfplumber が要るので、予算データ基盤の venv の python で動かす（import_ref.py と同じ）。
ここでは「取り出す」だけを行い、決算データとの突き合わせと検算は build.py が行う。

取り出すもの（年度ごと）
  programs  「3.予算の執行実績」の歳出。事業名・予算現額・執行額と、★印（「主要事業の説明」で述べた事業）
  table     「2.主要事業の説明」の実施計画事業執行実績。施策ごとの予算現額・決算額・繰越額・不用額
  policies  施策。番号・名前・所管部・PDFのページ・施策に連なる事業の名前・成果指標・行動量
            令和5年度だけ、PDFに「施策を構成する予算事業」（事業番号つき）があるので listed に入れる

文章（目的と内容、総括、今後の進め方）は取り出さない。サイトでは該当ページへのリンクで案内する。
"""
import difflib
import json
import re
import sys
import unicodedata
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "seika"
OUT = ROOT / "data" / "ref" / "seika.json"

BASE = "https://www.city.setagaya.lg.jp"
YEARS = {
    2023: {
        "era": "令和5年度", "pdf2": "r5_2.pdf", "pdf3": "r5_3.pdf", "xl": "hyoka_r5_", "col": "令和5年度",
        "page": BASE + "/02022/18562.html",
        "url2": BASE + "/documents/18562/2.pdf", "url3": BASE + "/documents/18562/3.pdf",
        "xlpage": BASE + "/02005/6127.html",
    },
    2024: {
        "era": "令和6年度", "pdf2": "r6_2.pdf", "pdf3": "r6_3.pdf", "xl": "hyoka_", "col": "令和6年度",
        "page": BASE + "/02022/27803.html",
        "url2": BASE + "/documents/27803/2.pdf", "url3": BASE + "/documents/27803/3.pdf",
        "xlpage": BASE + "/02005/27783.html",
    },
    2025: {
        "era": "令和7年度", "pdf2": "r7_2.pdf", "pdf3": "r7_3.pdf", "xl": "hyoka_", "col": "令和7年度",
        "page": BASE + "/02022/35693.html",
        "url2": BASE + "/documents/35693/2shyojigyonosetsumei.pdf",
        "url3": BASE + "/documents/35693/3yosannosikkojisseki.pdf",
        "xlpage": BASE + "/02005/27783.html",
        "note": "この資料の内容は、区議会の認定前であることをご留意ください（区のページの注記）",
    },
}

# ---------------------------------------------------------------- 小道具


def nfkc(s):
    return unicodedata.normalize("NFKC", s or "")


def flat(s):
    """セルの中の改行と空白を取る（表の中の折り返しを1行に戻す）。"""
    return re.sub(r"\s+", "", s or "")


def key(s):
    """くらべるための形。全角半角・空白・記号のゆれを消す。"""
    return re.sub(r"[\s　・･、,，()（）「」]", "", nfkc(s)).replace("％", "%").lower()


def iv(s):
    return None if s in ("-", "", None) else int(s.replace(",", ""))


# ---------------------------------------------------------------- Excel（標準ライブラリだけで読む）

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}


def read_xlsx(path):
    z = zipfile.ZipFile(path)
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", NS):
            for ph in si.findall("m:rPh", NS):  # ふりがなは捨てる
                si.remove(ph)
            shared.append("".join(t.text or "" for t in si.iter("{%s}t" % NS["m"])))
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    sheet = wb.find("m:sheets", NS)[0]
    target = rels[sheet.get("{%s}id" % NS["r"])].lstrip("/")
    target = target if target.startswith("xl/") else "xl/" + target
    rows = []
    for row in ET.fromstring(z.read(target)).iter("{%s}row" % NS["m"]):
        cells = []
        for c in row.findall("m:c", NS):
            n = 0
            for ch in re.match(r"[A-Z]+", c.get("r")).group(0):
                n = n * 26 + ord(ch) - 64
            v, t = c.find("m:v", NS), c.get("t")
            if t == "s" and v is not None:
                val = shared[int(v.text)]
            elif t == "inlineStr":
                val = "".join(x.text or "" for x in c.iter("{%s}t" % NS["m"]))
            else:
                val = v.text if v is not None else None
            while len(cells) < n:
                cells.append(None)
            cells[n - 1] = val
        rows.append(cells)
    return rows


def policy_no(name):
    """Excelの施策名「1-1_…」「01_…」から、PDFと同じ番号と名前を取り出す。"""
    m = re.match(r"\s*(\d+)(?:-(\d+))?_(.+)", nfkc(name))
    if not m:
        raise SystemExit(f"施策名の形が想定外: {name!r}")
    no = f"{int(m.group(1))}-{int(m.group(2))}" if m.group(2) else str(int(m.group(1)))
    return no, name.split("_", 1)[1].strip()


def read_excel(fy, cfg, report):
    y = str(fy)
    pol = {}

    def get(no, name=None):
        p = pol.setdefault(no, {"no": no, "ind": [], "act": []})
        if name:
            p["name"] = name
        return p

    for r in read_xlsx(RAW / (cfg["xl"] + "01_seikashihyou.xlsx"))[1:]:
        if not r or r[0] != y:
            continue
        r = r + [None] * 12
        no, name = policy_no(r[5])
        p = get(no, name)
        p["field"], p["group"] = (r[2] or "").strip(), (r[3] or "").strip()
        rate = float(r[10]) if r[10] not in (None, "") and re.match(r"^-?[\d.]+$", r[10]) else None
        grade = (r[11] or "").strip()
        if grade not in ("A", "B", "C", "D", "―"):
            # 区のExcelに数式のかけらが残っている行。率から区の基準で区分を決め直す
            fixed = "―" if rate is None else "A" if rate >= 1 else "B" if rate >= 0.8 else "D" if rate == 0 else "C"
            report.append(f"{fy} 施策{no} {r[7]}: 区分「{grade}」は誤記とみて、率 {rate} から「{fixed}」に直した")
            grade = fixed
        p["ind"].append({"no": nfkc(r[7] or "").replace("指標", "").strip(), "name": (r[8] or "").strip(),
                         "actual": (r[9] or "").strip(), "rate": rate, "grade": grade})
    for r in read_xlsx(RAW / (cfg["xl"] + "05_koudouryou.xlsx"))[1:]:
        if not r or r[0] != y:
            continue
        r = r + [None] * 10
        no, name = policy_no(r[3])
        if (r[4] or "").strip() == "その他" or (r[5] or "").strip() in ("―", ""):
            continue
        a = {"no": nfkc(r[4] or "").strip(), "name": (r[5] or "").strip(), "actual": (r[6] or "").strip()}
        if r[9] not in (None, ""):
            a["unit"] = round(float(r[9]) * 1000)  # 単位あたりコスト（千円）→円
        get(no, name)["act"].append(a)
    for r in read_xlsx(RAW / (cfg["xl"] + "04_zinninfullcost.xlsx"))[1:]:
        if not r or r[0] != y:
            continue
        r = r + [None] * 6
        no, name = policy_no(r[3])
        p = get(no, name)
        m = re.match(r"[\d.]+", nfkc(r[4] or ""))
        if m:
            p["staff"] = float(m.group(0))
        if r[5] not in (None, ""):
            p["full"] = round(float(r[5]) * 1000)  # フルコスト（千円）→円
    return pol


# ---------------------------------------------------------------- PDF


def halves(pdf):
    """A3見開きのページを、左右のページに分けて返す。"""
    out = []
    for i, p in enumerate(pdf.pages):
        w, h = p.width, p.height
        boxes = [(0, 0, w / 2, h), (w / 2, 0, w, h)] if w > h else [(0, 0, w, h)]
        for b in boxes:
            c = p.crop(b)
            out.append({"pdf": i + 1, "crop": c, "text": c.extract_text() or ""})
    return out


NUM = r"-?[\d,]+"
PROG = re.compile(r"^(?P<star>★)? ?(?P<name>.+?) (?P<g>" + NUM + r") (?P<x>" + NUM + r") (?P<r>[\d.]+|-)"
                  r"(?: (?P<sp>" + NUM + r"))? ?(?P<dp>[^\d\s,][^\s]*)?$")


def read_programs(hs):
    """「予算の執行実績」の歳出から、事業の行を取り出す。款・項・目の行は捨てる。"""
    out = []
    for h in hs:
        ls = h["text"].split("\n")
        if not ls or not re.match(r"款 項 目 事業", ls[0]):
            continue
        has_sp = "特定財源" in ls[0]
        pend = ""
        for l in ls[1:]:
            m = PROG.match(l)
            if not m:
                pend = "" if re.fullmatch(r"\d+", l) else l
                continue
            d = m.groupdict()
            name = d["name"].strip()
            if name == "総計" or (re.match(r"^\d+\D", name) and not d["dp"] and not d["star"]):
                pend = ""
                continue
            star = bool(d["star"]) or pend.startswith("★")
            if pend:  # 事業名が2行に折り返されている
                name = pend.lstrip("★ ").strip() + name
            out.append({"name": name, "g": iv(d["g"]), "x": iv(d["x"]),
                        "sp": iv(d["sp"]) if has_sp and d["sp"] else None,
                        "dp": d["dp"] or "", "star": star, "pdf": h["pdf"]})
            pend = ""
    return out


N = r"(?:-?[\d,]+|-)"
TROW = re.compile(r"^(?P<name>.*?) ?(?P<g>" + N + ") (?P<x>" + N + ") (?P<w>" + N + ") (?P<u>" + N +
                  r") (?P<r>[\d.]+|-) (?P<f1>" + N + ") (?P<f2>" + N + ") (?P<f3>" + N + ") (?P<f4>" + N +
                  ") (?P<f5>" + N + ")$")


def read_table(pdf):
    """実施計画事業執行実績（施策ごとの予算現額・決算額・繰越額・不用額）。ページ全幅の表。"""
    rows = []
    for i, p in enumerate(pdf.pages):
        t = p.extract_text() or ""
        if "決算額の財源内訳" not in t.replace(" ", "")[:60]:
            continue
        prev = ""
        for l in t.split("\n"):
            m = TROW.match(l)
            if not m:
                prev = l
                continue
            d = m.groupdict()
            name = d["name"].strip()
            lead = prev if re.match(r"分野：|政策の柱|政策[０-９\d]", prev) else (name or prev)
            kind = "pol"
            if re.match(r"分野：|政策の柱", lead):
                kind = "area"
            elif re.match(r"政策[０-９\d]", lead):
                kind = "mid"
            elif re.match(r"合\s*計", lead):
                kind = "total"
            rows.append({"kind": kind, "name": lead, "g": iv(d["g"]), "x": iv(d["x"]), "w": iv(d["w"]),
                         "u": iv(d["u"]), "sp": sum(iv(d[k]) or 0 for k in ("f1", "f2", "f3", "f4")),
                         "pdf": i + 1})
            prev = ""
    return rows


GRADES = ("A", "B", "C", "D", "―", "－", "-")


def groups_new(tb, col_name, old_layout):
    """令和6・7年度の表から、成果指標と行動量を1つずつ取り出す。

    令和7年度版は「当初目標／修正目標／実績」の3行、令和6年度版は令和6年度の列に「目標／実績／達成状況」が縦に並ぶ。
    """
    out = []
    head = tb[0]
    if "成果指標" not in [flat(c) for c in head if c]:
        return out
    try:
        col = [flat(c) for c in head].index(col_name)
    except ValueError:
        return out
    mode, cur, no = "ind", None, ""
    for r in tb[1:]:
        r = list(r) + [None] * 12
        c0, c1, c3 = flat(r[0]), flat(r[1]), flat(r[3])
        if c0 == "行動量" and c3 == "区分":
            mode, cur = "act", None
            continue
        if c0.startswith("行動量及び"):
            break
        v = flat(r[col])
        if mode == "ind":
            if c3 in ("当初目標", "目標"):
                no = nfkc(c0) or no
                cur = {"kind": "ind", "no": no, "name": c1, "base": flat(r[2]), "plan": v}
                out.append(cur)
            elif cur and c3 == "修正目標" and not old_layout:
                cur["rev"] = v
            elif cur and c3 == "実績":
                cur["actual"] = v
                if not old_layout:
                    cur["rate"], cur["grade"] = flat(r[9]), flat(r[10])
            elif cur and c3.startswith("達成状況") and old_layout:
                cur["rate"], cur["grade"] = v, flat(r[col + 1])
        else:
            if c3 == "当初計画":
                cur = {"kind": "act", "name": c0, "base": flat(r[2]), "plan": v}
                out.append(cur)
            elif cur and c3 == "修正計画":
                cur["rev"] = v
            elif cur and c3 == "実績":
                cur["actual"] = v
    return out


def groups_r5(tb):
    """令和5年度の表（列が細かく割れている）から、成果指標と行動量を取り出す。"""
    out, mode, cur = [], None, None
    for r in tb:
        cells = [flat(c) for c in r if c not in (None, "")]
        cells = [c for c in cells if c]
        if not cells:
            continue
        if "成果指標" in cells and "策定時" in cells:
            mode, cur = "ind", None
            continue
        if cells[0] == "行動量" and "区分" in cells:
            mode, cur = "act", None
            continue
        if mode == "ind":
            if len(cells) == 8 and cells[7] in GRADES:
                out.append({"kind": "ind", "no": nfkc(cells[0]), "name": cells[1], "base": cells[2],
                            "plan": cells[3], "actual": cells[5], "rate": cells[6], "grade": cells[7]})
        elif mode == "act":
            lab = [i for i, c in enumerate(cells) if c in ("当初計画", "修正計画", "実績")]
            if not lab or len(cells) < lab[0] + 3:
                continue
            i = lab[0]
            v = cells[i + 2]
            if cells[i] == "当初計画":
                cur = {"kind": "act", "name": "".join(cells[:i]), "plan": v}
                out.append(cur)
            elif cur and cells[i] == "修正計画":
                cur["rev"] = v
            elif cur and cells[i] == "実績":
                cur["actual"] = v
    return out


def read_policies(fy, hs):
    """施策のはじまりのページ・所管部・連なる事業・表の中の目標や計画を取り出す。"""
    new = fy != 2023
    head = re.compile(r"^施策\s?(\d+-\d+)\s?(.+)$") if new else re.compile(r"^施策\s?(\d+)\s(.+)$")
    pol = {}
    for h in hs:
        ls = h["text"].split("\n")
        m = head.match(nfkc(ls[0])) if ls else None
        if not m or "見方" in ls[0]:
            continue
        no = m.group(1)
        p = pol.setdefault(no, {"no": no, "items": [], "groups": [], "listed": []})
        start = ("関連政策等" in h["text"]) if new else ("（1）施策概要" in h["text"])
        if start and "pdf" not in p:
            p["pdf"] = h["pdf"]
            if re.fullmatch(r"\d+", ls[-1].strip()):
                p["page"] = int(ls[-1])
            for i, l in enumerate(ls):
                mm = re.match(r"^所管部[ ：:]\s*(.+)$", l)
                if mm:
                    dept = mm.group(1)
                    if dept.endswith("、") and i + 1 < len(ls):
                        dept += ls[i + 1]
                    p["dept"] = [d.strip() for d in dept.split("、") if d.strip()]
        # 令和5年度: 施策を構成する予算事業（事業番号つき）
        if not new and "予算事業名 所管課名" in h["text"]:
            on = False
            for l in ls:
                if l.startswith("予算事業名 所管課名"):
                    on = True
                    continue
                if on:
                    mm = re.match(r"^(\d{4,5}) (.+?) (\S+)$", l)
                    if mm:
                        p["listed"].append({"id": mm.group(1), "name": re.sub(r"\s?※\d+$", "", mm.group(2)),
                                            "dept": mm.group(3)})
                    elif not l.startswith("※"):
                        on = False
        for tb in h["crop"].extract_tables():
            if not tb or not tb[0]:
                continue
            first = [flat(c) for c in tb[0] if c]
            # 施策に連なる事業（名前だけ。目的と内容の文章は取らない）
            if "番号" in first and "事業" in first and "成果指標" not in first:
                for r in tb[1:]:
                    cells = [flat(c) for c in r if c not in (None, "")]
                    if len(cells) >= 2 and re.fullmatch(r"\d+(-\d+)?", nfkc(cells[0])):
                        p["items"].append({"no": nfkc(cells[0]), "name": cells[1]})
                continue
            if new:
                p["groups"] += groups_new(tb, YEARS[fy]["col"], fy == 2024)
            else:
                p["groups"] += groups_r5(tb)
    return pol


BLANK = ("", "―", "－", "-", None)


def attach(fy, no, rows, groups, kind, report, stats):
    """Excelの指標・行動量に、PDFの表から目標や計画を付ける。実績が同じものだけを採用する（検算）。"""
    cands = [g for g in groups if g["kind"] == kind and g.get("actual") not in BLANK]
    used = set()
    for row in rows:
        stats[kind + "_all"] += 1
        best, score = None, 0.0
        for i, g in enumerate(cands):
            if i in used or key(g["actual"]) != key(row["actual"]):
                continue
            s = difflib.SequenceMatcher(None, key(g["name"]), key(row["name"])).ratio()
            if s > score:
                best, score = i, s
        if best is None or score < 0.5:
            continue
        g = cands[best]
        used.add(best)
        if kind == "ind" and g.get("grade") in GRADES and row["grade"] != "―" and nfkc(g["grade"]) != row["grade"]:
            report.append(f"{fy} 施策{no} 指標{row['no']}: PDFの区分 {g['grade']} とExcelの区分 {row['grade']} がちがう（目標は付けない）")
            continue
        for k in ("plan", "rev", "base"):   # 脚注の印（※6 など）は取る
            v = re.sub(r"※\d+", "", g.get(k) or "")
            if v not in BLANK:
                row[k] = v
        if "plan" in row or "rev" in row:
            stats[kind + "_plan"] += 1


def main():
    out, report = {}, []
    for fy, cfg in YEARS.items():
        pdf2 = pdfplumber.open(RAW / cfg["pdf2"])
        pdf3 = pdfplumber.open(RAW / cfg["pdf3"])
        programs = read_programs(halves(pdf3))
        table = read_table(pdf2)
        pdfpol = read_policies(fy, halves(pdf2))
        xl = read_excel(fy, cfg, report)
        stats = {"ind_all": 0, "ind_plan": 0, "act_all": 0, "act_plan": 0}
        policies = []
        for no, x in xl.items():
            pp = pdfpol.get(no)
            if not pp or "pdf" not in pp:
                raise SystemExit(f"{fy} 施策{no}: PDFに見つからない")
            attach(fy, no, x["ind"], pp["groups"], "ind", report, stats)
            attach(fy, no, x["act"], pp["groups"], "act", report, stats)
            policies.append({
                "no": no, "name": x["name"], "field": x.get("field", ""), "group": x.get("group", ""),
                "dept": pp.get("dept", []), "pdf": pp["pdf"], "page": pp.get("page"),
                "items": pp["items"], "ind": x["ind"], "act": x["act"],
                "staff": x.get("staff"), "full": x.get("full"), "listed": pp["listed"],
            })
        missing = sorted(set(pdfpol) - set(xl))
        if missing:
            report.append(f"{fy}: PDFにあってExcelにない施策 {missing}")
        out[str(fy)] = {
            "era": cfg["era"], "src": {k: cfg[k] for k in ("page", "url2", "url3", "xlpage")},
            "note": cfg.get("note", ""), "programs": programs, "table": table, "policies": policies,
        }
        stars = sum(p["star"] for p in programs)
        npol = sum(1 for r in table if r["kind"] == "pol")
        print(f"{fy}: 事業 {len(programs)}（★ {stars}） 施策 {len(policies)}（表 {npol} 行） "
              f"指標 {stats['ind_all']}（目標つき {stats['ind_plan']}） 行動量 {stats['act_all']}（計画つき {stats['act_plan']}） "
              f"連なる事業 {sum(len(p['items']) for p in policies)}")
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"→ {OUT.relative_to(ROOT)}（{OUT.stat().st_size // 1024}KB）")
    if report:
        print("\n".join(["メモ:"] + ["  " + r for r in report]))


if __name__ == "__main__":
    sys.exit(main())
