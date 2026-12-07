"""Convert a design-canvas board (.dc.html) into a static React component, keeping the design
exact: inline styles become style objects, large illustrations become files under public/art,
and small icons stay inline as static markup. Data is wired in by hand afterwards.

Usage: python scripts/board-to-tsx.py <board.dc.html> <ComponentName> <out.tsx> <art-dir> <art-url-prefix> [--icons-only]

With --icons-only the file holds only the board's icons: for a screen built by hand from the board,
so no unused static copy of the board (with its placeholder links) is left in the app.
"""
import html
import os
import re
import sys
from html.parser import HTMLParser

BIG_SVG = 2000  # characters: larger SVGs are illustrations, written to their own file

ATTR_MAP = {"class": "className", "for": "htmlFor", "tabindex": "tabIndex", "readonly": "readOnly",
            "maxlength": "maxLength", "autocomplete": "autoComplete", "spellcheck": "spellCheck",
            "colspan": "colSpan", "rowspan": "rowSpan", "srcset": "srcSet", "crossorigin": "crossOrigin",
            "inputmode": "inputMode", "enterkeyhint": "enterKeyHint", "autocapitalize": "autoCapitalize"}
# A static board has no handlers, so form values become uncontrolled defaults.
UNCONTROLLED = {"value": "defaultValue", "checked": "defaultChecked", "selected": "defaultSelected"}
VOID = {"img", "input", "br", "hr", "meta", "link", "source", "area", "col", "wbr"}
NUMERIC = {"rows", "cols", "tabIndex", "maxLength", "colSpan", "rowSpan", "size"}


def camel(prop: str) -> str:
    if prop.startswith("--"):
        return repr(prop)
    parts = prop.strip().split("-")
    if parts[0] == "":
        parts = parts[1:]
        parts[0] = parts[0].capitalize()
    return parts[0] + "".join(p.capitalize() for p in parts[1:])


def style_obj(css: str) -> str:
    props: dict[str, str] = {}
    for decl in css.split(";"):
        if ":" not in decl:
            continue
        k, v = decl.split(":", 1)
        k, v = k.strip(), v.strip()
        if not k:
            continue
        props[camel(k)] = repr(v)  # a repeated property keeps its last value, as in CSS
    return "{{ " + ", ".join(f"{k}: {v}" for k, v in props.items()) + " }}"


class Converter(HTMLParser):
    def __init__(self, art_dir: str, art_url: str, name: str):
        super().__init__(convert_charrefs=False)
        self.out: list[str] = []
        self.depth = 0
        self.art_dir, self.art_url, self.name = art_dir, art_url, name
        self.svg_depth = 0
        self.svg_buf: list[str] = []
        self.icons: list[str] = []
        self.art_count = 0

    def attrs_jsx(self, tag: str, attrs) -> str:
        parts = []
        for k, v in attrs:
            if k.startswith("on"):
                continue  # board navigation handlers are not carried over
            if v and "{{" in v:
                continue  # template bindings belong to the board's own script, not to us
            key = ATTR_MAP.get(k, k)
            if tag in ("input", "select", "option") and k in UNCONTROLLED:
                key = UNCONTROLLED[k]
            if k == "style":
                parts.append(f"style={style_obj(v or '')}")
            elif k == "href" and v and v.endswith(".dc.html"):
                parts.append('href="#"')
            elif v is None:
                parts.append(key)
            elif key in NUMERIC and v.strip().lstrip("-").isdigit():
                parts.append(f"{key}={{{int(v)}}}")
            else:
                parts.append(f"{key}={{{repr(html.unescape(v))}}}")
        return (" " + " ".join(parts)) if parts else ""

    def handle_starttag(self, tag, attrs):
        if tag == "svg" or self.svg_depth:
            self.svg_depth += 1
            self.svg_buf.append(self.get_starttag_text())
            return
        if tag == "textarea":
            self.textarea = []
            self.textarea_attrs = self.attrs_jsx(tag, attrs)
            return
        self.out.append(f"<{tag}{self.attrs_jsx(tag, attrs)}{' /' if tag in VOID else ''}>")

    def handle_startendtag(self, tag, attrs):
        if self.svg_depth:
            self.svg_buf.append(self.get_starttag_text())
            return
        self.out.append(f"<{tag}{self.attrs_jsx(tag, attrs)} />")

    def handle_endtag(self, tag):
        if self.svg_depth:
            self.svg_buf.append(f"</{tag}>")
            self.svg_depth -= 1
            if self.svg_depth == 0:
                self.flush_svg()
            return
        if tag == "textarea":
            text = html.unescape("".join(self.textarea)).strip()
            self.out.append(f"<textarea{self.textarea_attrs} defaultValue={{{repr(text)}}} />")
            self.textarea = None
            return
        if tag not in VOID:
            self.out.append(f"</{tag}>")

    def flush_svg(self):
        # The boards were drawn in pesos; Tsunagu shows CKB, so coins carry a C.
        svg = "".join(self.svg_buf).replace(">₱</text>", ">C</text>")
        self.svg_buf = []
        if len(svg) > BIG_SVG:
            self.art_count += 1
            fname = f"{self.name.lower()}-{self.art_count}.svg"
            body = svg if "xmlns=" in svg[:300] else svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"', 1)
            target = os.path.join(self.art_dir, fname)
            # A file optimized by hand after generation (for example a wave background redrawn from one
            # <pattern> tile so it paints fast, d2d02d4) carries this marker and is never overwritten.
            if os.path.exists(target) and "data-tsunagu-optimized" in open(target, encoding="utf-8").read(400):
                print(f"kept {fname}: optimized by hand (data-tsunagu-optimized); regenerate it on purpose by deleting it first")
            else:
                open(target, "w", encoding="utf-8").write(body)
            pos = re.search(r'style="([^"]*)"', svg[:400])
            style = style_obj(pos.group(1)) if pos else "{{}}"
            w = re.search(r'width="([\d.]+)"', svg[:400])
            h = re.search(r'height="([\d.]+)"', svg[:400])
            size = (f" width={{{w.group(1)}}}" if w else "") + (f" height={{{h.group(1)}}}" if h else "")
            self.out.append(f'<img src="{self.art_url}/{fname}" alt=""{size} style={style} />')
        else:
            self.icons.append(re.sub(r"\s+", " ", svg))
            self.out.append(f"<Icon svg={{ICONS[{len(self.icons) - 1}]}} />")

    def handle_data(self, data):
        if getattr(self, "textarea", None) is not None:
            self.textarea.append(data)
            return
        if self.svg_depth:
            self.svg_buf.append(data)
            return
        if data.strip():
            text = data.replace("{", "&#123;").replace("}", "&#125;")
            self.out.append(text)
        elif "\n" in data:
            self.out.append("\n")

    def handle_entityref(self, name):
        (self.svg_buf if self.svg_depth else self.out).append(f"&{name};")

    def handle_charref(self, name):
        (self.svg_buf if self.svg_depth else self.out).append(f"&#{name};")


def main():
    icons_only = "--icons-only" in sys.argv[1:]
    src, name, out_path, art_dir, art_url = [a for a in sys.argv[1:] if a != "--icons-only"][:5]
    s = open(src, encoding="utf-8").read()
    body = s[s.index("</helmet>") + len("</helmet>"): s.rindex("</x-dc>")]
    body = re.sub(r"<script.*?</script>", "", body, flags=re.S)
    body = re.sub(r"class Component extends DCLogic.*", "", body, flags=re.S)
    os.makedirs(art_dir, exist_ok=True)
    c = Converter(art_dir, art_url, name)
    c.feed(body)
    jsx = "".join(c.out)
    icons = ",\n  ".join(repr(i) for i in c.icons)
    if icons_only:
        tsx = f'''/* Icons from design/screens/{os.path.basename(src)}, by scripts/board-to-tsx.py --icons-only. The screen is built by hand from the board. */
export const ICONS = [
  {icons}
] as const;
'''
        open(out_path, "w", encoding="utf-8", newline="\n").write(tsx)
        print(f"{name}: {len(c.icons)} icons inline (icons only), {c.art_count} illustrations -> {art_dir}")
        return
    tsx = f'''/* Generated from design/screens/{os.path.basename(src)} by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  {icons}
] as const;

function Icon({{ svg }}: {{ svg: string }}) {{
  return <span style={{{{ display: "inline-flex", lineHeight: 0 }}}} dangerouslySetInnerHTML={{{{ __html: svg }}}} />;
}}

export function {name}() {{
  return (
    <>
{jsx}
    </>
  );
}}
'''
    open(out_path, "w", encoding="utf-8", newline="\n").write(tsx)
    print(f"{name}: {len(c.icons)} icons inline, {c.art_count} illustrations -> {art_dir}")


if __name__ == "__main__":
    main()
