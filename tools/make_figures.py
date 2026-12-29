"""Draws the protocol figures of the article. Usage: python3 tools/make_figures.py  (needs rsvg-convert for the PNG copies)

All values are measured ones: a "Display raw" state recorded by Home Assistant, the first bus capture, and the volume test log.
The figures are 680 units wide so that their text stays readable in a narrow blog column.
"""
import pathlib
import subprocess

OUT = pathlib.Path(__file__).resolve().parent.parent / "images"
W = 680
BG, FG, DIM, LINE, AMBER = "#04090b", "#c9fbff", "#7aa5ad", "#1f4047", "#ffc857"
FONT = "DejaVu Sans Mono, Menlo, Consolas, monospace"

# One display state as the amplifier wrote it: "DOLBY D    CBL", volume 47.5, icons DIGITAL and Dolby.
CODES = bytes.fromhex("444f4c425920442020200043424c20200607")
GLYPHS = bytes.fromhex("000000000041ff41ff41ffe3c1c1ffffc1c1e3ff00081c080008040c080412160e100e2000002000")
ANODES = bytes([0] * 16 + [0x05, 0x08])


def text(x, y, s, size=13, fill=FG, anchor="start", weight="normal"):
    s = str(s).replace("&", "&amp;").replace("<", "&lt;")
    return f'<text x="{x:g}" y="{y:g}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" font-weight="{weight}">{s}</text>'


def rect(x, y, w, h, stroke=LINE, fill="none", rx=2, width=1.2):
    return f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="{width}"/>'


def line(x1, y1, x2, y2, stroke=DIM, width=1.2):
    return f'<path d="M{x1:g} {y1:g}L{x2:g} {y2:g}" stroke="{stroke}" stroke-width="{width}" fill="none"/>'


def save(name, height, body):
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {height}" font-family="{FONT}">'
        f'<rect width="{W}" height="{height}" rx="8" fill="{BG}"/>' + "".join(body) + "</svg>"
    )
    path = OUT / f"{name}.svg"
    path.write_text(svg)
    subprocess.run(["rsvg-convert", "-w", str(W * 2), str(path), "-o", str(OUT / f"{name}.png")], check=True)


def byte_box(x, y, value, w, command=False, lit=True, size=12):
    color = AMBER if command else (FG if lit else DIM)
    return rect(x, y, w - 3, 26, AMBER if command else LINE) + text(x + (w - 3) / 2, y + 13 + size * 0.36, f"{value:02X}", size, color, "middle", "bold" if command else "normal")


def bus_refresh():
    """One refresh. Medians of 565 refreshes in the first capture: the commands end 1.83, 2.70 and 3.56 ms after the first one."""
    o = []
    x0, scale, y = 40, 7.4, 62
    o.append(line(x0, y, x0 + 80 * scale, y, LINE, 2))
    for ms in range(0, 81, 10):
        o.append(line(x0 + ms * scale, y - 5, x0 + ms * scale, y + 5, DIM))
        o.append(text(x0 + ms * scale, y + 22, f"{ms} ms" if ms == 80 else ms, 12, DIM, "middle"))
    for start in (0, 40):
        o.append(rect(x0 + start * scale, y - 26, 3.56 * scale, 22, AMBER, AMBER, 1))
    o.append(text(x0 + 3.56 * scale + 10, y - 10, "4 commands in 3.6 ms", 13, AMBER))
    o.append(text(x0 + 30 * scale, y - 10, "idle", 13, DIM, "middle"))
    o.append(text(x0 + 43.56 * scale + 10, y - 10, "again, every 40 ms", 13, DIM))
    o.append(text(W - 40, 116, "done at", 12, DIM, "end"))
    rows = [("E4", "brightness", 2, "0"), ("40", "8 user glyphs", 41, "+1.83 ms"), ("20", "18 character codes", 19, "+2.70 ms"), ("60", "18 anode bytes", 19, "+3.56 ms")]
    for i, (command, role, size, done) in enumerate(rows):
        ry = 128 + i * 34
        o.append(rect(40, ry, 40, 26, AMBER))
        o.append(text(60, ry + 18, command, 14, AMBER, "middle", "bold"))
        o.append(rect(92, ry + 4, size * 5, 18, LINE, LINE, 2))
        o.append(text(92 + size * 5 + 12, ry + 18, f"{role}, {size} bytes", 13, FG))
        o.append(text(W - 40, ry + 18, done, 13, DIM, "end"))
    o.append(text(40, 288, "CS low for each command · clock idles high · LSB first", 13, DIM))
    o.append(text(40, 308, "328 bits in under 1.83 ms: a clock of at least 180 kHz", 13, DIM))
    save("bus-refresh", 328, o)


def frames():
    """The four commands of one refresh, byte by byte."""
    o = []
    y = 30
    o.append(text(28, y, "0xE4  brightness", 13, DIM))
    o.append(byte_box(28, y + 10, 0xE4, 33, command=True) + byte_box(64, y + 10, 0xFF, 31))

    y = 100
    o.append(text(28, y, "0x40  user glyphs: 8 × 5 bytes, one byte per column of dots", 13, DIM))
    o.append(byte_box(28, y + 10, 0x40, 33, command=True))
    names = ["glyph 0", "1", "2", "3", "4", "5", "6: volume", "7: icons"]
    for g in range(8):
        gx = 72 + (g % 4) * 142
        gy = y + 10 + (g // 4) * 62
        for k in range(5):
            value = GLYPHS[5 * g + k]
            o.append(byte_box(gx + k * 26, gy, value, 26, lit=value != 0, size=11))
        o.append(text(gx + 64, gy + 44, names[g], 12, FG if g >= 6 else DIM, "middle"))

    y = 252
    o.append(text(28, y, "0x20  character codes: 16 positions, then grids 17G and 18G", 13, DIM))
    o.append(byte_box(28, y + 10, 0x20, 33, command=True))
    for i, value in enumerate(CODES):
        x = 64 + i * 31 + (8 if i >= 16 else 0)
        o.append(byte_box(x, y + 10, value, 31, lit=value != 0x20))
        if i >= 16:
            o.append(text(x + 14, y + 54, f"g{value}", 12, FG, "middle"))
        elif value > 0x20:
            o.append(text(x + 14, y + 55, chr(value), 14, FG, "middle", "bold"))
        elif value < 8:
            o.append(text(x + 14, y + 54, f"g{value}", 11, DIM, "middle"))

    y = 338
    o.append(text(28, y, "0x60  extra anodes: one byte per grid", 13, DIM))
    o.append(byte_box(28, y + 10, 0x60, 33, command=True))
    for i, value in enumerate(ANODES):
        x = 64 + i * 31 + (8 if i >= 16 else 0)
        o.append(byte_box(x, y + 10, value, 31, lit=value != 0))
    o.append(text(64 + 17 * 31 + 3, y + 54, "04 | DIG.", 12, FG, "end"))
    o.append(text(64 + 17 * 31 + 22, y + 54, "08", 12, DIM, "middle"))
    save("frames", 410, o)


GRID17 = ["−", "3d", "2d", "3e", "2e", "3c", "2c", "3g", "2g", "3f", "2f", "3b", "2b", "3a", "2a", "dp", "dB", "1d", "1e", "1c", "1g", "1f", "1b", "1a",
          "S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "MUTE", "PCM", "Z2"]
GRID18 = [""] * 23 + ["AUTO", "HDMI", "DIGITAL", "ANALOG", "S.BACK", "Dolby", "dts", "AUDYSSEY", "TUNED", "STEREO", "RDS", "SLEEP"]


def glyph_matrix(o, x0, y0, glyph, labels, cell_w, title):
    cell_h = 30
    o.append(text(x0, y0 - 40, title, 13, DIM))
    for k in range(5):
        o.append(text(x0 + k * cell_w + cell_w / 2, y0 - 12, f"{glyph[k]:02X}", 14, AMBER, "middle", "bold"))
    for j in range(7):
        o.append(text(x0 - 10, y0 + j * cell_h + 19, f"bit {j}", 11, DIM, "end"))
        for k in range(5):
            lit = (glyph[k] >> j) & 1
            x, y = x0 + k * cell_w, y0 + j * cell_h
            o.append(rect(x, y, cell_w - 3, cell_h - 3, FG if lit else LINE, FG if lit else "none"))
            o.append(text(x + (cell_w - 3) / 2, y + 18, labels[5 * j + k], 11, BG if lit else DIM, "middle", "bold" if lit else "normal"))


def seven_segments(o, x, y, w, h, lit):
    t = max(5, w * 0.16)
    shapes = {
        "a": (x + t, y, w - 2 * t, t), "g": (x + t, y + h / 2 - t / 2, w - 2 * t, t), "d": (x + t, y + h - t, w - 2 * t, t),
        "f": (x, y + t, t, h / 2 - 1.5 * t), "b": (x + w - t, y + t, t, h / 2 - 1.5 * t),
        "e": (x, y + h / 2 + t / 2, t, h / 2 - 1.5 * t), "c": (x + w - t, y + h / 2 + t / 2, t, h / 2 - 1.5 * t),
    }
    for name, (sx, sy, sw, sh) in shapes.items():
        on = name in lit
        o.append(rect(sx, sy, sw, sh, FG if on else LINE, FG if on else LINE, 2, 0))


def glyph():
    """Glyphs 6 and 7 of the same state: volume 47.5, DIGITAL and Dolby."""
    o = []
    g6, g7 = GLYPHS[30:35], GLYPHS[35:40]
    glyph_matrix(o, 76, 66, g6, GRID17, 56, "glyph 6, shown on grid 17G")
    anodes = {5 * j + k for k in range(5) for j in range(7) if (g6[k] >> j) & 1}
    segments = {digit: {GRID17[a][1] for a in anodes if GRID17[a][0] == digit and len(GRID17[a]) == 2} for digit in "321"}
    o.append(text(410, 26, "what the glass shows", 13, DIM))
    seven_segments(o, 414, 70, 50, 100, segments["3"])
    seven_segments(o, 478, 70, 50, 100, segments["2"])
    seven_segments(o, 542, 62, 28, 54, segments["1"])
    o.append(text(439, 192, "digit 3", 11, DIM, "middle") + text(503, 192, "2", 11, DIM, "middle") + text(556, 134, "1", 11, DIM, "middle"))
    o.append(text(410, 232, "volume 47.5", 14, FG))
    o.append(text(410, 256, "3c = digit 3, segment c", 12, DIM))

    glyph_matrix(o, 76, 362, g7, GRID18, 84, "glyph 7, shown on grid 18G")
    o.append(text(516, 520, "DIGITAL", 14, FG))
    o.append(text(516, 542, "Dolby", 14, FG))
    o.append(text(76, 604, "Byte k is a column, bit j a row: it drives anode D(5j + k).", 13, DIM))
    save("glyphs", 626, o)


def kaseikyo():
    """Volume up: 2A4C 0280E86A. Timings are the ones ESPHome sends, which the amplifier accepts."""
    o = []
    bits = f"{0x2A4C:016b}{0x0280E86A:032b}"
    hexes = ["2A", "4C", "02", "80", "E8", "6A"]
    rows = [[(16, "Denon code", DIM), (4, "parity", DIM), (4, "genre 1", FG)],
            [(4, "genre 2", FG), (10, "key number, LSB first", AMBER), (2, "ID", FG), (8, "XOR of bytes 3 to 5", FG)]]
    w, i = 24, 0
    centers = []
    for r, fields in enumerate(rows):
        x, y = 40, 52 + r * 92
        for count, name, color in fields:
            o.append(line(x + 1, y - 10, x + count * w - 4, y - 10, color))
            o.append(text(x + (count * w - 3) / 2, y - 17, name, 12, color, "middle"))
            for _ in range(count):
                o.append(rect(x, y, w - 3, 26, AMBER if color == AMBER else LINE))
                o.append(text(x + (w - 3) / 2, y + 18, bits[i], 13, color, "middle"))
                centers.append((x + (w - 3) / 2, y))
                x += w
                i += 1
            x += 8
    for b, value in enumerate(hexes):
        cx = (centers[8 * b][0] + centers[8 * b + 7][0]) / 2
        o.append(text(cx, centers[8 * b][1] + 46, value, 14, FG, "middle", "bold"))
    # Waveform of the header and the first byte, as seen on REMOTE_IN (active low).
    px, high, low, start = 0.036, 262, 298, 76
    x = start
    o.append(text(28, high + 4, "3.3 V", 11, DIM) + text(28, low + 4, "0 V", 11, DIM))
    path = [f"M{x:g} {high}", f"H{x + 20:g}"]
    x += 20
    for mark, space, label in [(3502, 1750, "header")] + [(502, 1244 if b == "1" else 400, b) for b in bits[:8]]:
        path += [f"V{low}", f"H{x + mark * px:g}", f"V{high}", f"H{x + (mark + space) * px:g}"]
        o.append(text(x + (mark + space) * px / 2, low + 20, label, 12, DIM if label == "header" else AMBER, "middle"))
        x += (mark + space) * px
    o.append(f'<path d="{" ".join(path)}" stroke="{FG}" stroke-width="2" fill="none"/>')
    o.append(text(x + 6, high + 4, "…", 14, DIM))
    o.append(text(start + 20, high - 14, "3.5 ms low, 1.75 ms high", 11.5, DIM))
    o.append(text(start + 20 + 5252 * px, high - 14, "0.5 ms low, then 0.4 ms (0) or 1.24 ms (1)", 11.5, DIM))
    o.append(text(28, 348, "No carrier: each mark pulls the line low. 48 bits, 62.6 ms.", 13, DIM))
    save("kaseikyo", 368, o)


def volume_ramp():
    """Two bursts of "volume up" from captures/2026-12-23-volume-tests.log, timestamps as logged over Wi-Fi."""
    single = ([0.0, 0.22, 0.41, 0.64, 0.82, 1.02], [(0.0, 4.0), (0.1, 4.5), (0.3, 5.0), (0.5, 5.5), (0.7, 6.0), (0.9, 6.5), (1.07, 7.0)])
    held = ([0.0, 0.21, 0.3, 0.41, 0.58, 0.68, 0.83, 1.1, 1.21, 1.3, 1.38, 1.6],
            [(0.0, 4.0), (0.08, 4.5), (0.88, 9.0), (1.1, 13.0), (1.14, 17.0), (1.21, 21.0), (1.34, 25.0), (1.38, 29.0), (1.6, 33.0), (1.62, 37.0), (1.69, 41.0)])
    o = []
    x0, y0, sx, sy = 50, 236, 250, 4.6
    X, Y = (lambda t: x0 + t * sx), (lambda v: y0 - v * sy)
    for v in range(0, 45, 10):
        o.append(line(x0, Y(v), X(1.9), Y(v), LINE, 1))
        o.append(text(x0 - 10, Y(v) + 4, v, 12, DIM, "end"))
    for t in (0, 0.5, 1.0, 1.5):
        o.append(text(X(t), y0 + 56, f"{t:g} s", 12, DIM, "middle"))
    o.append(text(14, 26, "volume", 12, DIM))
    for (sent, volumes), color, y_ticks, label in ((single, FG, y0 + 12, "sent every 200 ms"), (held, AMBER, y0 + 27, "sent every 110 ms")):
        points = []
        last = volumes[0][1]
        for t, v in volumes:
            points += [f"{X(t):g},{Y(last):g}", f"{X(t):g},{Y(v):g}"]
            last = v
        points.append(f"{X(1.9):g},{Y(last):g}")
        o.append(f'<polyline points="{" ".join(points)}" fill="none" stroke="{color}" stroke-width="2.2"/>')
        for t in sent:
            o.append(line(X(t), y_ticks, X(t), y_ticks + 9, color, 2.2))
        o.append(text(X(1.9) + 10, y_ticks + 9, label, 12, color))
    o.append(text(X(1.9) + 10, Y(7) + 4, "7.0  single steps", 12, FG))
    o.append(text(X(1.9) + 10, Y(41) + 4, "41.0  held key", 12, AMBER))
    o.append(text(X(0.1), Y(4.5) - 12, "+0.5, then nothing", 12, AMBER))
    o.append(text(X(0.95), Y(24), "then 4 per frame", 12, AMBER, "end"))
    save("volume-ramp", 312, o)


if __name__ == "__main__":
    bus_refresh()
    frames()
    glyph()
    kaseikyo()
    volume_ramp()
