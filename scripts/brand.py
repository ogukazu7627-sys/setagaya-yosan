#!/usr/bin/env python3
"""サイトのアイコン類（favicon・ホーム画面のアイコン・OGP画像）を作る。

    python3 scripts/brand.py

絵はこのファイルの中の SVG / HTML（ロゴは site/index.html のがま口と同じ絵）と、
site/chara/ の案内役の絵で決めていて、Google Chrome（画面なしで動かす）で PNG に書き出す。
作るもの（すべて site/ の下）:

    favicon.svg / favicon.ico        ブラウザのタブ
    apple-touch-icon.png             iPhone の「ホーム画面に追加」（180×180、角は iOS が丸める）
    img/icons/icon-192.png, icon-512.png                    Android などのアイコン
    img/icons/icon-maskable-192.png, icon-maskable-512.png  丸や角丸に切り抜かれる場面用（絵を内がわに寄せてある）
    manifest.webmanifest             アプリとして追加するときの名前・色・アイコンの指定
    ogp.png                          SNS などにリンクを貼ったときの画像（1200×630）

index.html の <head> にある指定（<link rel="icon"> や og:image など）と組で使う。
作りは tools/keiyaku-setagaya/scripts/brand.py と同じ。
"""
import base64
import json
import struct
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
WORK = ROOT / ".build" / "brand"
BROWSERS = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
]
SITE_HOST = "yosan.civictech-setagaya.org"
NAME = "せたがや 予算・決算まる見え"
SHORT = "予算・決算まる見え"
DESC = "世田谷区の予算と決算を、事業1件ずつまでくらべられるようにした非公式の可視化サイトです。"
# 色は site/styles.css の明るい画面のものと同じ
PLANE, SURFACE, INK, ACCENT, SKY, TEXT2 = "#f4f0e6", "#fcfcfb", "#0b0b0b", "#ffd84a", "#cfeee6", "#52514e"


# しるし: がま口（ヘッダーのロゴと同じ絵を、小さくても見えるよう線を太くしたもの）。40×40 の枠に描く
def mark(sw: float = 3) -> str:
    return f"""
<path d="M6 17c0-3 3-5 6-5h16c3 0 6 2 6 5l-2 14c-.4 2.6-2.4 4-5 4H13c-2.6 0-4.6-1.4-5-4z" fill="{ACCENT}" stroke="{INK}" stroke-width="{sw}" stroke-linejoin="round"/>
<path d="M6 17h28" fill="none" stroke="{INK}" stroke-width="{sw}" stroke-linecap="round"/>
<circle cx="16" cy="9" r="3.2" fill="{SURFACE}" stroke="{INK}" stroke-width="{sw}"/>
<circle cx="24" cy="9" r="3.2" fill="{SURFACE}" stroke="{INK}" stroke-width="{sw}"/>
<circle cx="16" cy="24" r="1.8" fill="{INK}"/>
<circle cx="24" cy="24" r="1.8" fill="{INK}"/>
"""


def icon_svg(pad: float, rounded: bool) -> str:
    """空色の四角にしるしを置いたアイコン。pad はふちからの余白（0〜0.5）、rounded は角を丸めるか"""
    scale = 100 * (1 - 2 * pad) / 40
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%">'
            f'<rect width="100" height="100" rx="{22 if rounded else 0}" fill="{SKY}"/>'
            f'<g transform="translate({pad * 100:.3f} {pad * 100 + 1:.3f}) scale({scale:.5f})">{mark()}</g></svg>')


def ogp_html() -> str:
    chara = base64.b64encode((SITE / "chara" / "wave.webp").read_bytes()).decode()
    return f"""<!doctype html><html lang="ja"><meta charset="utf-8"><style>
* {{ margin: 0; box-sizing: border-box; }}
html, body {{ width: 1200px; height: 630px; overflow: hidden; }}
body {{ background: {SKY}; color: {INK}; font-family: "Hiragino Maru Gothic ProN", "Hiragino Sans", sans-serif; font-feature-settings: "palt"; position: relative; }}
.brand {{ position: absolute; left: 64px; top: 52px; display: flex; align-items: center; gap: 14px; font-size: 31px; font-weight: 700; letter-spacing: .04em; }}
.brand svg {{ width: 56px; height: 56px; }}
h1 {{ position: absolute; left: 64px; top: 140px; font-size: 72px; font-weight: 700; line-height: 1; letter-spacing: .03em; }}
h1 span {{ display: table; background: {SURFACE}; padding: .27em .4em .23em; margin-bottom: .2em; border-radius: 6px; white-space: nowrap; }}
h1 span.hl {{ background: {ACCENT}; }}
.sub {{ position: absolute; left: 64px; bottom: 50px; font-size: 28px; font-weight: 700; line-height: 1.5; }}
.sub small {{ display: block; font-size: 21px; font-weight: 400; color: {TEXT2}; font-family: "Hiragino Sans", sans-serif; }}
.chara {{ position: absolute; right: 70px; bottom: 0; height: 520px; }}
.bubble {{ position: absolute; right: 330px; top: 70px; background: {SURFACE}; border: 3px solid {INK}; border-radius: 22px; padding: 16px 22px; font-size: 27px; font-weight: 700; line-height: 1.35; }}
.bubble::after {{ content: ""; position: absolute; right: -16px; top: 46px; border: 13px solid transparent; border-left-color: {INK}; }}
</style>
<img class="chara" src="data:image/webp;base64,{chara}" alt="">
<p class="bubble">計画と結果、<br>いっしょに見よう</p>
<div class="brand"><svg viewBox="0 0 40 40">{mark(2.2)}</svg>{NAME}</div>
<h1><span>区のお金を、</span><span class="hl">計画と結果の</span><span>両方から。</span></h1>
<p class="sub">世田谷区の予算と決算を、事業1件ずつ。<small>非公式サイト｜{SITE_HOST}</small></p>
</html>"""


def browser() -> str:
    for b in BROWSERS:
        if Path(b).exists():
            return b
    sys.exit("Google Chrome が見つかりません（PNG の書き出しに使います）")


def shot(src: Path, out: Path, w: int, h: int, transparent: bool = False) -> None:
    """ページを w×h の PNG に書き出す"""
    out.parent.mkdir(parents=True, exist_ok=True)
    cmd = [browser(), "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
           f"--window-size={w},{h}", f"--screenshot={out}", f"--user-data-dir={WORK / 'profile'}"]
    if transparent:
        cmd.append("--default-background-color=00000000")
    out.unlink(missing_ok=True)
    # Chrome は画像を書いたあとも終わらないことがあるので、画像ができたのを見て止める
    proc = subprocess.Popen(cmd + [src.as_uri()], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        last, end = -1, time.time() + 90
        while time.time() < end and proc.poll() is None:
            size = out.stat().st_size if out.exists() else -1
            if size > 0 and size == last:
                break
            last = size
            time.sleep(0.5)
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
    if not out.exists():
        sys.exit(f"{out.name}: 書き出せませんでした")
    if png_size(out) != (w, h):
        sys.exit(f"{out.name}: 大きさが {png_size(out)} になりました（{w}×{h} のはず）")


def png_size(p: Path) -> tuple[int, int]:
    b = p.read_bytes()
    return struct.unpack(">II", b[16:24])


def write_ico(out: Path, pngs: list[Path]) -> None:
    """PNG をそのまま入れた .ico を作る（16・32・48）"""
    blobs = [p.read_bytes() for p in pngs]
    head = struct.pack("<HHH", 0, 1, len(blobs))
    offset = 6 + 16 * len(blobs)
    entries = b""
    for p, blob in zip(pngs, blobs):
        w, h = png_size(p)
        entries += struct.pack("<BBBBHHII", w % 256, h % 256, 0, 0, 1, 32, len(blob), offset)
        offset += len(blob)
    out.write_bytes(head + entries + b"".join(blobs))


def main() -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    for old in WORK.glob("icon-*.png"):
        old.unlink()
    icons = SITE / "img" / "icons"

    def render_icon(out: Path, size: int, pad: float, rounded: bool) -> None:
        # Chrome の窓は幅500pxより小さくできず、小さい大きさをじかに書き出すと絵がずれる。512×512 で書き出してから縮める
        big = WORK / f"icon-{pad}-{int(rounded)}.png"
        if not big.exists():
            src = big.with_suffix(".html")
            src.write_text(f'<!doctype html><meta charset="utf-8"><style>html,body{{margin:0;background:transparent;overflow:hidden}}svg{{display:block;width:512px;height:512px}}</style>{icon_svg(pad, rounded)}', encoding="utf-8")
            shot(src, big, 512, 512, transparent=rounded)
        out.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["sips", "-z", str(size), str(size), str(big), "--out", str(out)], check=True, capture_output=True)
        if png_size(out) != (size, size):
            sys.exit(f"{out.name}: 大きさが {png_size(out)} になりました（{size}×{size} のはず）")

    # タブのアイコン（角丸・まわりは透明）
    (SITE / "favicon.svg").write_text(icon_svg(0.13, True).replace(' width="100%" height="100%"', "") + "\n", encoding="utf-8")
    small = []
    for s in (16, 32, 48):
        render_icon(WORK / f"fav-{s}.png", s, 0.13, True)
        small.append(WORK / f"fav-{s}.png")
    write_ico(SITE / "favicon.ico", small)
    # ホーム画面のアイコン
    render_icon(SITE / "apple-touch-icon.png", 180, 0.15, False)
    for s in (192, 512):
        render_icon(icons / f"icon-{s}.png", s, 0.13, True)
        render_icon(icons / f"icon-maskable-{s}.png", s, 0.22, False)
    (SITE / "manifest.webmanifest").write_text(json.dumps({
        "name": NAME, "short_name": SHORT, "description": DESC, "lang": "ja",
        "start_url": "./", "scope": "./", "display": "standalone",
        "background_color": PLANE, "theme_color": SKY,
        "icons": [
            {"src": "img/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
            {"src": "img/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
            {"src": "img/icons/icon-maskable-192.png", "sizes": "192x192", "type": "image/png", "purpose": "maskable"},
            {"src": "img/icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
        ],
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    # リンクを貼ったときの画像
    (WORK / "ogp.html").write_text(ogp_html(), encoding="utf-8")
    shot(WORK / "ogp.html", SITE / "ogp.png", 1200, 630)

    for p in [SITE / "favicon.svg", SITE / "favicon.ico", SITE / "apple-touch-icon.png", *sorted(icons.glob("*.png")), SITE / "manifest.webmanifest", SITE / "ogp.png"]:
        print(f"{p.relative_to(SITE)}  {p.stat().st_size:,} bytes" + (f"  {png_size(p)[0]}×{png_size(p)[1]}" if p.suffix == ".png" else ""))


if __name__ == "__main__":
    main()
