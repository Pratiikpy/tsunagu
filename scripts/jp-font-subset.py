"""Keep Tsunagu's fonts small: self-hosted subsets with Latin, currency signs and exactly the
Japanese characters the app shows.

Served from Google as hundreds of unicode slices, the three Japanese families made a cold load of the
landing page 5.3 MB in 266 requests and 23 s to paint on a mid-range phone. This script collects
every Japanese character in apps/web (app/, lib/), subsets each weight the app uses (SIL OFL), and
writes them to apps/web/app/fonts/, loaded with next/font/local.

Usage:
  python scripts/jp-font-subset.py --src DIR   # DIR holds the source .ttf files named below
  python scripts/jp-font-subset.py --check     # fails if any Japanese character is missing
Sources: github.com/google/fonts, ofl/mochiypopone, ofl/zenmarugothic, ofl/kleeone.
"""
import argparse, glob, io, os, re, subprocess, sys

ROOT = os.path.join(os.path.dirname(__file__), "..", "apps", "web")
FONTS = os.path.join(ROOT, "app", "fonts")
OUTPUTS = {
    "mochiy-400.woff2": "MochiyPopOne-Regular.ttf",
    "zen-500.woff2": "ZenMaruGothic-Medium.ttf",
    "zen-700.woff2": "ZenMaruGothic-Bold.ttf",
    "zen-900.woff2": "ZenMaruGothic-Black.ttf",
    "klee-600.woff2": "KleeOne-SemiBold.ttf",
}
# Latin and Latin-1, general punctuation, currency signs shown next to CKB (₱ ¥ ₩ ₫ ₹ ฿ € £ $),
# arrows, the minus and ≈ used in prices.
LATIN = "U+0020-007E,U+00A0-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,U+0E3F,U+2000-206F,U+20A9,U+20AB,U+20AC,U+20B1,U+20B9,U+2122,U+2190-2193,U+2212,U+2248,U+2260,U+2264-2265"
JP = re.compile(r"[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]")


def used_chars() -> str:
    chars = set()
    # packages/core holds words the app shows too (the supporter levels' Japanese tags).
    for pattern in ("app/**/*.tsx", "app/**/*.ts", "lib/**/*.ts", "../../packages/core/src/**/*.ts"):
        for f in glob.glob(os.path.join(ROOT, pattern), recursive=True):
            if os.sep + "_boards" + os.sep in f:
                continue  # generated design boards, not shown to users
            chars.update(JP.findall(io.open(f, encoding="utf-8").read()))
    return "".join(sorted(chars))


def font_chars(path: str) -> set:
    from fontTools.ttLib import TTFont
    return {chr(c) for c in TTFont(path).getBestCmap()}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src"); ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    chars = used_chars()
    if a.check:
        missing = {name: "".join(sorted(set(chars) - font_chars(os.path.join(FONTS, name)))) for name in OUTPUTS}
        missing = {k: v for k, v in missing.items() if v}
        if missing:
            print("Japanese characters missing from the subset fonts:", missing, "- rerun this script with the source fonts.")
            return 1
        print(f"ok: {len(chars)} Japanese characters, in all {len(OUTPUTS)} fonts")
        return 0
    if not a.src:
        ap.error("--src is required to rebuild")
    os.makedirs(FONTS, exist_ok=True)
    for out, src in OUTPUTS.items():
        subprocess.run(["pyftsubset", os.path.join(a.src, src), f"--text={chars}", f"--unicodes={LATIN}", "--flavor=woff2",
                        "--layout-features=*", f"--output-file={os.path.join(FONTS, out)}"], check=True)
    print(f"subset {len(OUTPUTS)} fonts with Latin and {len(chars)} Japanese characters")
    return 0


if __name__ == "__main__":
    sys.exit(main())
