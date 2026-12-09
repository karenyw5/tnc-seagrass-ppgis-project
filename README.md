# Seagrass Mapping Survey

## What the app does

- Guides participants through the Field Survey Version 4 questionnaire: consent, seagrass familiarity, awareness and importance ratings for ten benefits, a benefits screener, sociodemographic information, ecosystem benefits, changes in seagrass areas, and feedback on the mapping tool. Questions are optional; some follow-ups depend on earlier answers.
- Lets participants tap hexagonal map cells to mark benefits. One cell can have multiple benefits. A separate map records places where seagrass is no longer observed. Both maps support undo, clear, and optional notes.
- Switches the interface between English and Bahasa Indonesia with the **EN / ID** button at the top right. The selected language is remembered on that installation; exported answer values remain in a consistent format.
- Saves answers and map edits automatically in the browser's IndexedDB. **Data & export** shows saved participants, export status, and whether the app is ready for offline use.
- Exports all participants as a JSON bundle, five CSV tables, and two GeoJSON layers. On devices with file sharing, the app offers the share sheet; otherwise it downloads one ZIP file.

Topographic and satellite map backgrounds require internet access. The survey and hexagonal grid can work offline after the app has been loaded and cached; choose **Offline plain background** when offline. The grid and photos bundled here are not verified local seagrass boundaries or Riau Islands reference photos—review and replace them before field deployment.

## Seagrass reference layer

Both survey maps show a switchable **Seagrass extent** layer over the Tanjung Pinang study area. It is clipped from the supplied national `Seagrass Extent/Seagrass_Extent.shp` file, using its `Padang lamun` polygons in Kepulauan Riau. The layer is a visual reference; participants still select the existing hexagonal cells, and the reference polygons are not included in response exports. It is cached for offline use. The source file's coverage and date should be checked with the data provider before using it as evidence of current local seagrass.

To rebuild `docs/data/seagrass_extent.geojson` after updating the source shapefile, install `pyshp`, `pyproj`, and `shapely`, then run `python tools/build_seagrass_layer.py` from the project root. Keep the source shapefile outside version control because it is large; the clipped web layer is the file served by the app.

## Survey grid size

The Tanjung Pinang map has 176 regular hexagons. Each has a 1 km apothem (center to edge), a side length of about 1.155 km, and an area of about 3.464 km². The cells follow the saved study footprint in `tools/tanjung_pinang_grid_footprint.geojson`; rebuild `docs/data/hexes.geojson` with `python tools/build_tanjung_pinang_grid.py` after installing `shapely` and `pyproj`.

Changing the grid gives the cells new IDs. Earlier map selections stay in the raw participant JSON export, but cannot be displayed or exported as current GeoJSON. Export existing field data before adopting a new grid.

## Install for field use
1. On each field device, open the published address while online. On iPhone or iPad, use Safari's **Share → Add to Home Screen**. On Android, use the browser's **Install app** or **Add to Home screen** option.
2. Always launch the installed Home Screen app for interviews. Answers entered in an ordinary browser tab can be stored separately from answers in the Home Screen app.
3. In **Data & export**, set a device name in the format `username-location` (for example, `maya-tanjungpinang`). The yellow reminder remains until a name is saved.
4. While still online, reopen the Home Screen app and check **Data & export** for **Ready for offline use ✓**. Test a survey and map with the device offline before collecting real responses. If it says the app is not ready, reconnect, open the app, reload, and check again.

Installing does not upload responses. Each device keeps its own data, so plan a separate export and transfer from every device.

## Run an interview and export data

1. Open the Home Screen app, choose **EN / ID** as needed, read the introduction, and tap **Begin survey**.
2. Move through the sections. In the benefits map, select a benefit and tap relevant cells; tap a cell again to remove that benefit. Use the second map to mark areas where seagrass has disappeared. Wait for **Saved on this device ✓** after edits. If the app reports **NOT SAVED**, stop and resolve the storage problem before continuing.
3. At the end, tap **Finish survey**. Before another interview, tap **Start a new participant** so responses do not mix.
4. Open **Data & export** and tap **Export all data**. Save or send the files to the research team's secure destination. Confirm that the transferred files arrived and can be opened. Export at the end of every field day; exporting does **not** delete responses from the device.

The JSON bundle includes the source participant records as well as export tables. The CSV files cover participant surveys, mapped hexes, benefit values, participant map notes, and lost-seagrass hexes. The GeoJSON files contain benefit and lost-seagrass map layers. Treat exports and field devices as sensitive research data, even though the survey does not ask for participant names. Do not commit responses or exports to this repository. Clearing browser/site data, removing the installed app, or losing a device may remove unexported answers.

