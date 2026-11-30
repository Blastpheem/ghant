"""Draws the app icons (assets/ghant.ico, assets/icon-512.png) if they're missing.

Pure standard-library Python, so the repo holds no binary files.
The drawing matches web/icon.svg. Installers call this before making the shortcut.
"""
import struct
import zlib
from pathlib import Path

ASSETS = Path(__file__).resolve().parent.parent / "assets"

# Shapes in the SVG's 64x64 space, drawn back to front.
# Each shape is (test(x, y) -> bool, rgb).
def _rrect(x, y, w, h, r):
    def inside(px, py):
        if not (x <= px <= x + w and y <= py <= y + h):
            return False
        cx = min(max(px, x + r), x + w - r)
        cy = min(max(py, y + r), y + h - r)
        return (px - cx) ** 2 + (py - cy) ** 2 <= r * r
    return inside


def _diamond(cx, cy, hw, hh):
    return lambda px, py: abs(px - cx) / hw + abs(py - cy) / hh <= 1


def _hex(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


SHAPES = [
    (_rrect(0, 0, 64, 64, 14), _hex("#1f2a44")),
    (_rrect(10, 14, 26, 8, 3), _hex("#4f7cff")),
    (_rrect(22, 28, 30, 8, 3), _hex("#16a37f")),
    (_rrect(16, 42, 20, 8, 3), _hex("#e0a100")),
    (_diamond(47, 46, 5, 4), _hex("#d9485f")),
]


def render(size: int, ss: int = 2) -> bytes:
    """Return RGBA pixels for a size x size icon (ss x ss supersampling)."""
    out = bytearray()
    n = ss * ss
    scale = 64.0 / (size * ss)
    for py in range(size):
        for px in range(size):
            r = g = b = a = 0
            for sy in range(ss):
                y = (py * ss + sy + 0.5) * scale
                for sx in range(ss):
                    x = (px * ss + sx + 0.5) * scale
                    col = None
                    for test, rgb in SHAPES:
                        if test(x, y):
                            col = rgb
                    if col:
                        r += col[0]; g += col[1]; b += col[2]; a += 255
            if a:
                k = a // 255
                out += bytes((r // k, g // k, b // k, a // n))
            else:
                out += b"\0\0\0\0"
    return bytes(out)


def png(size: int) -> bytes:
    raw = render(size)
    rows = b"".join(b"\0" + raw[y * size * 4:(y + 1) * size * 4] for y in range(size))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows, 9))
            + chunk(b"IEND", b""))


def ico(sizes=(16, 24, 32, 48, 64, 128, 256)) -> bytes:
    images = [png(s) for s in sizes]
    head = struct.pack("<HHH", 0, 1, len(sizes))
    offset = 6 + 16 * len(sizes)
    entries = b""
    for s, data in zip(sizes, images):
        entries += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
    return head + entries + b"".join(images)


def ensure_icons() -> Path:
    ASSETS.mkdir(exist_ok=True)
    if not (ASSETS / "ghant.ico").exists():
        (ASSETS / "ghant.ico").write_bytes(ico())
    if not (ASSETS / "icon-512.png").exists():
        (ASSETS / "icon-512.png").write_bytes(png(512))
    return ASSETS


if __name__ == "__main__":
    print(ensure_icons())
