"""Test için küçük, yapay bir HDRI üretir: mavi gök, kahve zemin, belirli bir yerde güneş.
python3 test/make_hdr.py test/fixtures/deneme.hdr
"""
import math, sys
W, H = 256, 128
SUN_U, SUN_V = 0.30, 0.25  # v: üstten (satır/yükseklik); 0.25 = 45° yükseklik

def rgbe(r, g, b):
    m = max(r, g, b)
    if m < 1e-32:
        return bytes([0, 0, 0, 0])
    e = math.frexp(m)[1]
    sc = 256.0 / (2 ** e)
    return bytes([int(r * sc), int(g * sc), int(b * sc), e + 128])

rows = []
for y in range(H):
    row = bytearray()
    for x in range(W):
        if y < H // 2:
            t = y / (H / 2)
            col = (0.25 + 0.5 * t, 0.45 + 0.4 * t, 0.9)
        else:
            col = (0.18, 0.13, 0.08)
        du = (x + 0.5) / W - SUN_U
        dv = (y + 0.5) / H - SUN_V
        if du * du + dv * dv < (1.5 / W) ** 2 * 4:
            col = (800.0, 760.0, 700.0)
        row += rgbe(*col)
    rows.append(bytes(row))
with open(sys.argv[1], 'wb') as f:
    f.write(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n')
    f.write(f'-Y {H} +X {W}\n'.encode())
    for r in rows:
        f.write(r)
