"""Clip the supplied national seagrass polygons to the survey's map extent.

Requires pyshp, pyproj, and shapely. Run from the project root with:
    python tools/build_seagrass_layer.py
"""

import json
from pathlib import Path

import shapefile
from pyproj import CRS, Transformer
from shapely.geometry import box, mapping, shape
from shapely.ops import transform, unary_union
from shapely.validation import make_valid
from shapely import get_num_coordinates


ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "Seagrass Extent" / "Seagrass_Extent.shp"
DESTINATION = ROOT / "docs" / "data" / "seagrass_extent.geojson"
# Match the Leaflet map's permitted bounds in docs/js/map.js.
WEST, SOUTH, EAST, NORTH = 104.17, 0.70, 104.72, 1.16
SIMPLIFY_METERS = 15


def round_coordinates(value):
    if isinstance(value, (list, tuple)):
        return [round_coordinates(item) for item in value]
    return round(value, 6)


def main():
    source_crs = CRS.from_wkt(SOURCE.with_suffix(".prj").read_text())
    to_source = Transformer.from_crs("EPSG:4326", source_crs, always_xy=True)
    to_wgs84 = Transformer.from_crs(source_crs, "EPSG:4326", always_xy=True)
    minx, miny = to_source.transform(WEST, SOUTH)
    maxx, maxy = to_source.transform(EAST, NORTH)
    clip = box(minx, miny, maxx, maxy)

    reader = shapefile.Reader(str(SOURCE))
    pieces = []
    source_features = 0
    for index, record in enumerate(reader.iterRecords()):
        if record["Feature"] != "Padang lamun":
            continue
        if record["PROVINSI"] != "Kep. Riau":
            continue
        polygon = reader.shape(index)
        x0, y0, x1, y1 = polygon.bbox
        if x1 < minx or x0 > maxx or y1 < miny or y0 > maxy:
            continue
        geom = shape(polygon.__geo_interface__)
        if not geom.is_valid:
            geom = make_valid(geom)
        clipped = geom.intersection(clip)
        if clipped.is_empty:
            continue
        source_features += 1
        pieces.append(clipped)

    if not pieces:
        raise RuntimeError("No seagrass polygons intersect the survey map")
    merged = unary_union(pieces).simplify(SIMPLIFY_METERS, preserve_topology=True)
    # Drop elevation values from the source PolygonZ geometry.
    converted = transform(lambda x, y, z=None: to_wgs84.transform(x, y), merged)
    geometry = mapping(converted)
    geometry["coordinates"] = round_coordinates(geometry["coordinates"])
    rounded = shape(geometry)
    if not rounded.is_valid:
        # The source contains touching rings; repair intersections after rounding.
        rounded = rounded.buffer(0)
    if not rounded.is_valid:
        raise RuntimeError("The clipped seagrass layer is not a valid polygon")
    if abs(rounded.area - converted.area) / converted.area > 0.001:
        raise RuntimeError("Topology repair changed more than 0.1% of the seagrass area")
    geometry = mapping(rounded)
    result = {
        "type": "FeatureCollection",
        "features": [{
            "type": "Feature",
            "properties": {"name": "Seagrass extent", "source": "Seagrass Extent/Seagrass_Extent.shp"},
            "geometry": geometry,
        }],
    }
    DESTINATION.write_text(json.dumps(result, separators=(",", ":")) + "\n")
    print(f"Source features: {source_features}")
    print(f"Clipped area: {merged.area / 1_000_000:.3f} km²")
    print(f"Coordinates: {get_num_coordinates(rounded):,}")
    print(f"Output: {DESTINATION} ({DESTINATION.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
