# Dawnline: Bengaluru ride planner

A cycling route planner for Bengaluru and the hills around it, from Nandi Hills in the north to Kanakapura Road in the south. Everything runs in the browser: the road network, map, elevation and route finding ship with the site, so there is no server and no API key.

- **Loops, out-and-backs and A-to-B rides** to a distance or a time, with quieter roads, an avoid-national-highways option and heavier weighting of main roads in weekday rush hours.
- **Beat-the-heat planner:** pick the ride day and roll-out time. It shows sunrise, the temperature through the ride, when you'll be back, the latest start that keeps you under your heat limit, and the water you'll need. Temperatures are 1991–2020 averages; you can enter the day's forecast instead.
- **Refill stops:** tea stalls, bakeries, darshinis, petrol pumps, shops, drinking water and toilets along the route, with refills planned for the bottles you carry and a breakfast stop on longer rides.
- **Ten Bengaluru classics**, climbs, turn-by-turn cues, a 3D flyover, GPX/TCX export for Garmin, Wahoo and Strava, and saved rides (kept in your browser).

## Hosting on GitHub Pages

1. Create a new **public** repository on GitHub (for example `dawnline`).
2. Upload everything in this folder to it, keeping the `d` folder as it is.
3. In the repository, open **Settings → Pages**. Under "Build and deployment", choose **Deploy from a branch**, branch **main**, folder **/ (root)**, and save.
4. After a minute or two the site is live at `https://<your-username>.github.io/dawnline/`.

The site is about 15 MB. The first visit downloads it, and browsers cache it after that.

## Data and credits

- **Map, roads and stops:** © OpenStreetMap contributors, available under the Open Database License (https://www.openstreetmap.org/copyright). The files in `d/` (road network, map tiles, stops and search data) are derived from OpenStreetMap data of 12 December 2026, extracted with BBBike, and are made available under the same licence.
- **Elevation:** Copernicus DEM GLO-90. © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.
- **Temperatures:** climate normals for Bengaluru City, 1991–2020, India Meteorological Department.
- **Map drawing:** MapLibre GL JS, loaded from cdnjs.
- **Typeface:** Anek Latin by Ek Type, SIL Open Font License 1.1 (the page loads it from Google Fonts; the map labels in `d/g_*.wasm` are made from it).

Ride times, temperatures and stops are estimates. Check the forecast and road conditions before a long ride.

## Refreshing the map data

The `tools` folder rebuilds `d/` from a newer OpenStreetMap extract. You need Python 3 and Node.js.

```sh
pip install osmium shapely numpy scipy mapbox-vector-tile tifffile imagecodecs
mkdir -p work data

# 1. OpenStreetMap: a .osm.pbf for the box 77.10,12.45 to 78.00,13.55 (for example from extract.bbbike.org)
python3 tools/extract.py work/osm.pkl bengaluru.osm.pbf

# 2. Elevation: Copernicus GLO-90 tiles N12 E077 and N13 E077
python3 tools/dem2.py work Copernicus_DSM_COG_30_N12_00_E077_00_DEM.tif Copernicus_DSM_COG_30_N13_00_E077_00_DEM.tif

# 3. Road network, stops and search, map tiles, classic rides
python3 tools/build_graph.py work/osm.pkl work/dem_src.npz data
python3 tools/build_pois.py work/osm.pkl data/roads.json data
python3 tools/build_tiles.py work/osm.pkl data
node tools/classics.js data

# 4. Put the page back together
cp work/dem.wasm data/ && cp d/g_*.wasm data/
echo '{"built": "OpenStreetMap data of <date>", "junctions": "<count>"}' > data/meta.json
python3 tools/assemble.py data . --standalone
```

`assemble.py` writes `index.html` and refreshes `d/`. Commit both, and GitHub Pages updates the site.
