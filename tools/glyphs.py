"""SDF glyph PBFs for MapLibre (24px, 3px buffer, radius 8, cutoff .25)."""
import sys, gzip, os, numpy as np, freetype
from scipy.ndimage import distance_transform_edt as edt

def pb_varint(n):
    out = bytearray()
    while True:
        b = n & 127; n >>= 7
        if n: out.append(b | 128)
        else: out.append(b); return bytes(out)
def pb_key(f, t): return pb_varint((f << 3) | t)
def pb_bytes(f, b): return pb_key(f, 2) + pb_varint(len(b)) + b
def pb_uint(f, v): return pb_key(f, 0) + pb_varint(v)
def pb_sint(f, v): return pb_key(f, 0) + pb_varint((v << 1) ^ (v >> 63))

SIZE, BUF, RAD, CUT, SS = 24, 3, 8, 0.25, 8   # supersample for accurate distances

def sdf_for(face, cp, top_off):
    gi = face.get_char_index(cp)
    if not gi and cp != 32: return None
    face.set_char_size(SIZE * SS * 64)
    face.load_glyph(gi, freetype.FT_LOAD_RENDER | freetype.FT_LOAD_NO_HINTING)
    g = face.glyph; bm = g.bitmap
    adv = int(round(g.advance.x / 64 / SS))
    if bm.width == 0 or bm.rows == 0:
        return dict(id=cp, w=0, h=0, left=0, top=-top_off, adv=adv, bmp=b'')
    a = np.array(bm.buffer, dtype=np.uint8).reshape(bm.rows, bm.pitch)[:, :bm.width] / 255.0
    left_hi, top_hi = g.bitmap_left, g.bitmap_top
    # low-res box
    left = int(np.floor(left_hi / SS)); top = int(np.ceil(top_hi / SS))
    right = int(np.ceil((left_hi + bm.width) / SS)); bottom = int(np.floor((top_hi - bm.rows) / SS))
    w, h = right - left, top - bottom
    W, H = (w + 2 * BUF) * SS, (h + 2 * BUF) * SS
    canvas = np.zeros((H, W))
    ox = (left_hi - (left - BUF) * SS); oy = ((top + BUF) * SS - top_hi)
    canvas[oy:oy + bm.rows, ox:ox + bm.width] = a
    inside = canvas >= 0.5
    d_out = edt(~inside); d_in = edt(inside)
    d = (d_out - d_in) / SS                       # px at 24px, + outside
    # sample at low-res pixel centres
    ys = (np.arange(h + 2 * BUF) * SS + SS // 2); xs = (np.arange(w + 2 * BUF) * SS + SS // 2)
    ds = d[np.ix_(ys, xs)]
    v = np.clip(np.round(255 - 255 * (ds / RAD + CUT)), 0, 255).astype(np.uint8)
    return dict(id=cp, w=w, h=h, left=left, top=top - top_off, adv=adv, bmp=v.tobytes())

def build(ttf, name, outdir, ranges, top_off=27):
    face = freetype.Face(ttf)
    os.makedirs(outdir, exist_ok=True)
    for start in ranges:
        glyphs = b''
        for cp in range(start, start + 256):
            if cp != 32 and not face.get_char_index(cp): continue
            r = sdf_for(face, cp, top_off)
            if r is None: continue
            gb = pb_uint(1, r['id']) + (pb_bytes(2, r['bmp']) if r['bmp'] else b'') + pb_uint(3, r['w']) + pb_uint(4, r['h']) + pb_sint(5, r['left']) + pb_sint(6, r['top']) + pb_uint(7, r['adv'])
            glyphs += pb_bytes(3, gb)
        stack = pb_bytes(1, name.encode()) + pb_bytes(2, f'{start}-{start + 255}'.encode()) + glyphs
        data = pb_bytes(1, stack)
        key = name.replace(' ', '') + '-' + str(start)
        open(os.path.join(outdir, 'g_' + key + '.wasm'), 'wb').write(gzip.compress(data, 9))
        print(key, len(data))

if __name__ == '__main__':
    build(sys.argv[1], sys.argv[2], sys.argv[3], [int(x) for x in sys.argv[4].split(',')])
