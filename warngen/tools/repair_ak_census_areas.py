#!/usr/bin/env python3
"""
Replace the retired Valdez-Cordova Census Area (02261) in warngen/data/us_counties.geojson with
the two census areas that succeeded it in 2019, Chugach (02063) and Copper River (02066), which
NWS Anchorage (AFC) warns for. us_counties.geojson keeps Alaska in the old map inset, so the
split is done there: the old outline is kept vertex for vertex, so its borders with the
neighbouring counties still match, and only the new border between the two areas comes from
the NWS county shapefile (https://www.weather.gov/gis/Counties, c_<ddmmmyy>.zip).

    python3 warngen/tools/repair_ak_census_areas.py /path/to/c_16ap26

Needs shapely and pyshp (Debian: python3-shapely python3-pyshp). Afterwards rebuild the
office lists (build_cwa_county_index.mjs) and the cities (build_cities.mjs).
"""

import json
import os
import sys

import shapefile
from shapely import set_precision
from shapely.geometry import MultiPolygon, Polygon, mapping, shape
from shapely.ops import transform

HERE = os.path.dirname(os.path.abspath(__file__))
COUNTIES = os.path.join(HERE, "..", "data", "us_counties.geojson")
OLD_FIPS = "02261"
NEW_AREAS = [("02063", "Chugach"), ("02066", "Copper River")]
CWA = "AFC"
GRID = 0.0001
SIMPLIFY = 0.002
# How far past Chugach's own outline its share of the old shape may reach, so slivers where the
# two sources' coastlines disagree stay with Chugach instead of falling to Copper River.
REACH = 0.02

# The AK entry of DATA_INSETS in warngen/src/geo/insets.js.
SRC = (-152.0, 63.0)
DST = (-117.0, 21.0)
SCALE = (0.35, 0.75)


def to_inset(x, y, z=None):
    lon = x - 360.0 if x > 0 else x
    return ((lon - SRC[0]) * SCALE[0] + DST[0], (y - SRC[1]) * SCALE[1] + DST[1])


def polygons(geom):
    if isinstance(geom, Polygon):
        return [geom]
    if isinstance(geom, MultiPolygon):
        return list(geom.geoms)
    return [g for part in getattr(geom, "geoms", []) for g in polygons(part)]


def rounded(geom):
    multi = MultiPolygon([p for p in polygons(set_precision(geom, GRID)) if not p.is_empty])
    coords = mapping(multi)["coordinates"]
    return {
        "type": "MultiPolygon",
        "coordinates": [[[[round(x, 4), round(y, 4)] for x, y in ring] for ring in poly] for poly in coords],
    }


def nws_shapes(base):
    reader = shapefile.Reader(base)
    fields = [f[0] for f in reader.fields[1:]]
    found = {}
    for sr in reader.iterShapeRecords():
        row = dict(zip(fields, sr.record))
        fips = str(row["FIPS"]).zfill(5)
        if fips in dict(NEW_AREAS):
            if row["CWA"].strip() != CWA:
                sys.exit(f"{fips} is assigned to {row['CWA']} in {base}, expected {CWA}")
            geom = transform(to_inset, shape(sr.shape.__geo_interface__)).buffer(0)
            found[fips] = geom.simplify(SIMPLIFY, preserve_topology=True)
    missing = [f for f, _ in NEW_AREAS if f not in found]
    if missing:
        sys.exit(f"{base} has no shape for {missing}")
    return found


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    with open(COUNTIES, encoding="utf-8") as f:
        text = f.read()
    data = json.loads(text)
    if json.dumps(data, separators=(",", ":"), ensure_ascii=False) != text.rstrip("\n"):
        sys.exit("us_counties.geojson does not round-trip through json; refusing to rewrite it")

    features = data["features"]
    at = next((i for i, f in enumerate(features) if f["properties"]["fips"] == OLD_FIPS), None)
    if at is None:
        sys.exit(f"{OLD_FIPS} is not in us_counties.geojson; nothing to repair")
    old = features[at]
    old_geom = shape(old["geometry"]).buffer(0)

    nws = nws_shapes(sys.argv[1])
    chugach_reach = nws["02063"].buffer(REACH).difference(nws["02066"])
    first = old_geom.intersection(chugach_reach)
    # Small islands the NWS file simplified away still sit in the old outline; each separate
    # piece goes to whichever area it is closest to (Copper River has no coast).
    pieces = {"02063": [], "02066": []}
    for part in polygons(first) + polygons(old_geom.difference(first)):
        point = part.representative_point()
        nearest = min(pieces, key=lambda fips: nws[fips].distance(point))
        pieces[nearest].append(part)
    chugach = MultiPolygon(pieces["02063"])
    copper = MultiPolygon(pieces["02066"])

    replaced = []
    for (fips, name), geom in zip(NEW_AREAS, (chugach, copper)):
        share = geom.area / old_geom.area
        nws_share = nws[fips].area / (nws["02063"].area + nws["02066"].area)
        print(f"  {fips} {name}: {share:.3f} of the old area (NWS {nws_share:.3f}), {len(polygons(geom))} parts")
        if abs(share - nws_share) > 0.02:
            sys.exit(f"{name} came out at {share:.3f} of the old area against {nws_share:.3f} in the NWS file")
        props = dict(old["properties"])
        props.update({"fips": fips, "name": name, "cwa": CWA, "partOfParentRegion": []})
        replaced.append({"type": "Feature", "properties": props, "geometry": rounded(geom)})

    features[at:at + 1] = replaced
    with open(COUNTIES, "w", encoding="utf-8") as f:
        f.write(json.dumps(data, separators=(",", ":"), ensure_ascii=False))
        if text.endswith("\n"):
            f.write("\n")
    print(f"replaced {OLD_FIPS} Valdez-Cordova with {', '.join(n for _, n in NEW_AREAS)}")


if __name__ == "__main__":
    main()
