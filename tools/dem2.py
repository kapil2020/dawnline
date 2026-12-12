"""Elevation from Copernicus GLO-90 GeoTIFF tiles (pixel-is-point, 3 arc seconds).
   Writes dem_src.npz (smoothed lon/lat grid for building the graph) and dem.wasm (the page's grid).
usage: python3 dem2.py out_dir tile.tif [tile.tif ...]
"""
import sys, json, gzip, struct
import numpy as np, tifffile
from scipy.ndimage import gaussian_filter, map_coordinates

W, S, E, N = 77.10, 12.45, 78.00, 13.55

def mosaic(paths):
    tiles = []
    for p in paths:
        with tifffile.TiffFile(p) as t:
            g = t.geotiff_metadata; tp = g['ModelTiepoint']; sc = g['ModelPixelScale']
            a = t.pages[0].asarray().astype(np.float32)
            tiles.append((tp[3], tp[4], sc[0], sc[1], a))
    step = tiles[0][2]
    west = min(t[0] for t in tiles); north = max(t[1] for t in tiles)
    east = max(t[0] + (t[4].shape[1] - 1) * t[2] for t in tiles); south = min(t[1] - (t[4].shape[0] - 1) * t[3] for t in tiles)
    Wd = int(round((east - west) / step)) + 1; H = int(round((north - south) / step)) + 1
    m = np.full((H, Wd), np.nan, np.float32)
    for x0, y0, sx, sy, a in tiles:
        c0 = int(round((x0 - west) / step)); r0 = int(round((north - y0) / step))
        m[r0:r0 + a.shape[0], c0:c0 + a.shape[1]] = a
    if np.isnan(m).any():
        # tiles leave a one-sample seam where their removed edge rows were: fill from neighbours
        from scipy.ndimage import distance_transform_edt
        idx = distance_transform_edt(np.isnan(m), return_distances=False, return_indices=True)
        m = m[tuple(idx)]
    return m, west, north, step

class Sampler:
    def __init__(self, npz):
        d = np.load(npz); self.g = d['g']; self.west = float(d['west']); self.north = float(d['north']); self.step = float(d['step'])
    def __call__(self, lon, lat):
        lon = np.asarray(lon, np.float64); lat = np.asarray(lat, np.float64); shp = np.broadcast(lon, lat).shape
        lon = np.atleast_1d(lon).ravel(); lat = np.atleast_1d(lat).ravel()
        return map_coordinates(self.g, [(self.north - lat) / self.step, (lon - self.west) / self.step], order=1, mode='nearest').reshape(shp)

def encode_grid(g, west, north, step):
    H, Wd = g.shape; g = g.astype(np.int32)
    p = np.zeros_like(g)
    p[0, 1:] = g[0, :-1]; p[1:, 0] = g[:-1, 0]
    p[1:, 1:] = g[1:, :-1] + g[:-1, 1:] - g[:-1, :-1]
    d = (g - p).ravel()
    zz = np.where(d >= 0, d * 2, -d * 2 - 1)
    assert zz.max() < 65536
    res = np.where(zz < 255, zz, 255).astype(np.uint8)
    esc = zz[zz >= 255].astype('<u2')
    hdr = json.dumps({'w': Wd, 'h': H, 'west': west, 'north': north, 'step': step}).encode()
    return gzip.compress(struct.pack('<I', len(hdr)) + hdr + res.tobytes() + esc.tobytes(), 9)

if __name__ == '__main__':
    out = sys.argv[1]
    m, west, north, step = mosaic(sys.argv[2:])
    print('mosaic', m.shape, 'west', west, 'north', north, 'step', step, 'range', float(m.min()), float(m.max()))
    np.savez(f'{out}/dem_src.npz', g=gaussian_filter(m, 0.8).astype(np.float32), west=west, north=north, step=step)
    # the page's grid: the riding box at the source's own spacing, lightly smoothed for hill shading
    c0 = int(round((W - west) / step)); c1 = min(m.shape[1] - 1, int(round((E - west) / step)))
    r0 = int(round((north - N) / step)); r1 = min(m.shape[0] - 1, int(round((north - S) / step)))
    g = np.round(gaussian_filter(m, 0.5)[r0:r1 + 1, c0:c1 + 1])
    data = encode_grid(g, west + c0 * step, north - r0 * step, step)
    open(f'{out}/dem.wasm', 'wb').write(data)
    print('page grid', g.shape, 'bytes', len(data))
