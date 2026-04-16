#!/usr/bin/env python3
"""Generate simple PNG icons for the Meet Controller extension."""
import struct, zlib, os, math

def make_png(size, draw_fn):
    """Build a PNG from a per-pixel draw function draw_fn(x, y) -> (r,g,b,a)."""

    def chunk(t, d):
        crc = zlib.crc32(t + d) & 0xFFFFFFFF
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', crc)

    sig  = b'\x89PNG\r\n\x1a\n'
    ihdr = chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))  # RGBA

    raw = b''
    for y in range(size):
        raw += b'\x00'  # filter: None
        for x in range(size):
            raw += bytes(draw_fn(x, y))

    idat = chunk(b'IDAT', zlib.compress(raw, 9))
    iend = chunk(b'IEND', b'')
    return sig + ihdr + idat + iend


def meet_icon(x, y, size):
    cx, cy = size / 2, size / 2
    r = size / 2 - 0.5

    dx, dy = x - cx, y - cy
    dist = math.sqrt(dx * dx + dy * dy)

    # Outside circle → transparent
    if dist > r:
        return (0, 0, 0, 0)

    # Anti-alias ring
    alpha = int(min(255, max(0, (r - dist) * 2.5)) * 255 / 255)

    # ── Background: Google Meet green ──
    bg = (26, 115, 232, alpha)   # #1a73e8

    # ── Draw mic shape ──
    mw  = max(2, size // 7)      # mic body width  (half)
    mh  = max(3, size * 2 // 5)  # mic body height
    mx  = cx - mw / 2
    my  = cy - mh / 2 - size * 0.08
    arc_y = my + mh              # where the arc starts
    arc_r = mw + size * 0.10     # arc radius
    stem_y0 = arc_y + arc_r * 0.5
    stem_y1 = arc_y + arc_r * 0.9
    base_y0 = stem_y1
    base_y1 = base_y0 + max(1, size // 14)

    mic_color = (255, 255, 255, alpha)

    # Mic body (rounded rect approximation)
    if mx <= x <= mx + mw and my <= y <= my + mh:
        return mic_color

    # Arc: lower semicircle
    ax, ay = cx - x, arc_y - y
    arc_dist = math.sqrt(ax * ax + ay * ay)
    if abs(arc_dist - arc_r) < max(1.0, size * 0.04) and y >= arc_y - 1:
        return mic_color

    # Stem (vertical line below arc)
    if abs(x - cx) <= max(0.7, size * 0.03) and stem_y0 <= y <= stem_y1:
        return mic_color

    # Base (horizontal line)
    if abs(x - cx) <= arc_r * 0.6 and base_y0 <= y <= base_y1:
        return mic_color

    return bg


os.makedirs('icons', exist_ok=True)
for sz in (16, 32, 48, 128):
    data = make_png(sz, lambda x, y, s=sz: meet_icon(x, y, s))
    path = f'icons/icon{sz}.png'
    with open(path, 'wb') as f:
        f.write(data)
    print(f'  ✓  {path}  ({len(data):,} bytes)')

print('Done.')
