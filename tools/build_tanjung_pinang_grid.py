"""Build the Tanjung Pinang survey grid with a 1 km hexagon apothem.

The footprint was saved from the former 92-cell grid so a change in cell size
does not also change the study area. Requires shapely and pyproj.
"""

import json
import math
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import Polygon, mapping, shape
from shapely.ops import transform


ROOT = Path(__file__).resolve().parent.parent
FOOTPRINT = ROOT / "tools" / "tanjung_pinang_grid_footprint.geojson"
DESTINATION = ROOT / "docs" / "data" / "hexes.geojson"
APOTHEM_METERS = 1000
# Include edge cells with substantial overlap so the former coastal grid is covered.
MIN_FOOTPRINT_FRACTION = 0.2
SIDE_METERS = 2 * APOTHEM_METERS / math.sqrt(3)
COLUMN_SPACING = 1.5 * SIDE_METERS
ROW_SPACING = 2 * APOTHEM_METERS


def main():
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32648", always_xy=True).transform
    to_wgs84 = Transformer.from_crs("EPSG:32648", "EPSG:4326", always_xy=True).transform
    footprint = transform(to_utm, shape(json.loads(FOOTPRINT.read_text())))
    minx, miny, maxx, maxy = footprint.bounds
    features = []

    for column in range(math.floor(minx / COLUMN_SPACING) - 1,
                        math.ceil(maxx / COLUMN_SPACING) + 2):
        x = column * COLUMN_SPACING
        offset = APOTHEM_METERS if column % 2 else 0
        for row in range(math.floor((miny - offset) / ROW_SPACING) - 1,
                         math.ceil((maxy - offset) / ROW_SPACING) + 2):
            y = row * ROW_SPACING + offset
            cell = Polygon([
                (x + SIDE_METERS * math.cos(math.radians(60 * i)),
                 y + SIDE_METERS * math.sin(math.radians(60 * i)))
                for i in range(6)
            ])
            if cell.intersection(footprint).area / cell.area < MIN_FOOTPRINT_FRACTION:
                continue
            geometry = mapping(transform(to_wgs84, cell))
            geometry["coordinates"] = [[
                [round(x, 6), round(y, 6)] for x, y in geometry["coordinates"][0]
            ]]
            features.append({
                "type": "Feature",
                "properties": {
                    "hex_id": f"TPI_A1000_c{column:04d}_r{row:04d}",
                    "focus_area": "Tanjung Pinang",
                },
                "geometry": geometry,
            })

    if not features:
        raise RuntimeError("No hexagon centers fall within the study footprint")
    DESTINATION.write_text(json.dumps({"type": "FeatureCollection", "features": features},
                                      separators=(",", ":")) + "\n")
    print(f"Wrote {len(features)} hexagons with a {APOTHEM_METERS:,} m apothem to {DESTINATION}")


if __name__ == "__main__":
    main()
