import pathlib

OUT = pathlib.Path(__file__).resolve().parent.parent / "public"
TEAL, TEAL_LIGHT = "#3c6e71", "#7fb3b5"
TEAL_ON_DARK, TEAL_LIGHT_ON_DARK = "#5fa3a6", "#a8d5d7"
INK, INK_ON_DARK = "#0f172a", "#e2e8f0"
LEAVES, MIDS = [11, 25, 39, 53], [18, 46]


def mark(lines: str, tile: str, newest: str) -> str:
    def rect(cx: float, cy: float, w: float, h: float, fill: str) -> str:
        return f'<rect x="{cx - w / 2}" y="{cy - h / 2}" width="{w}" height="{h}" rx="2.5" fill="{fill}"/>'

    def line(x1: float, y1: float, x2: float, y2: float) -> str:
        return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{lines}" stroke-width="3" stroke-linecap="round"/>'

    edges = [line(32, 14, MIDS[0], 32), line(32, 14, MIDS[1], 32)] + [line(MIDS[i // 2], 32, LEAVES[i], 50) for i in range(4)]
    nodes = [rect(32, 12, 14, 12, tile), rect(MIDS[0], 32, 12, 10, tile), rect(MIDS[1], 32, 12, 10, tile)]
    leaves = [rect(x, 52, 11, 11, tile if i < 3 else newest) for i, x in enumerate(LEAVES)]
    return "".join(edges + nodes + leaves)


def svg(body: str, extra: str = "") -> str:
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="tessellog">'
        f"<title>tessellog</title>{extra}{body}</svg>\n"
    )


OUT.joinpath("logo.svg").write_text(svg(mark(INK, TEAL, TEAL_LIGHT)))
OUT.joinpath("logo-dark.svg").write_text(svg(mark(INK_ON_DARK, TEAL_ON_DARK, TEAL_LIGHT_ON_DARK)))
adaptive = (
    "<style>line{stroke:%s}.t{fill:%s}.n{fill:%s}"
    "@media (prefers-color-scheme: dark){line{stroke:%s}.t{fill:%s}.n{fill:%s}}</style>"
    % (INK, TEAL, TEAL_LIGHT, INK_ON_DARK, TEAL_ON_DARK, TEAL_LIGHT_ON_DARK)
)
favicon = (
    mark(INK, TEAL, TEAL_LIGHT)
    .replace(f'stroke="{INK}" ', "")
    .replace(f'fill="{TEAL_LIGHT}"', 'class="n"')
    .replace(f'fill="{TEAL}"', 'class="t"')
)
OUT.joinpath("favicon.svg").write_text(svg(favicon, adaptive))
