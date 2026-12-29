# Floor Plan Detector

A browser app that detects doors and windows in digital floor plans and photographed sketches, then turns reviewed annotations into an evacuation drill map. Plans are processed on your device. The downloadable app also works offline.

**[Open the live demo](https://lxzeroo.github.io/floor-plan-detector/)**

## Try the demo

1. Open the live demo in Chrome. For offline use, download [evacuation-planner.html](demo/evacuation-planner.html) using GitHub’s **Download raw file** button.
2. The built-in mall starts with a route to the West exit. Block it to reroute to the East exit. Block both to see the no-route state. Choose **Detect doors and windows** in **Review** to scan the built-in plan.
3. Choose **Upload plan** to scan your own image, the [sample mall blueprint](demo/sample-mall-blueprint.png), or the [grid-paper sketch photo](benchmarks/inputs/grid-paper-photo.jpg). The app accepts PDF, PNG, JPEG, and WebP. For a multipage PDF, choose one floor plan page. **Auto** selects a scan mode. Choose **Hand-drawn / photo** before uploading to use sketch enhancement explicitly.
4. Review the amber suggestions. You can move, reclassify, verify, or dismiss each one. Choose **Confirm as exit** for doors designated as exits on the plan. Use **Point** and **Connect** to trace walkable corridors, and **Start** to place the starting marker.
5. Use **Print map** to print the drill or save it as a PDF. **Save project** downloads an editable project file with the floor plan and annotations.

## Example outputs

**Uploaded grid-paper sketch.** The amber markers show the automatic suggestions before review. The updated scan found both doors and both windows, with zero extra suggestions.

![The uploaded grid-paper sketch with automatic door and window suggestions](demo/sketch-review.png)

**Blocked-exit drill.** After the West exit is blocked, the route from the food hall switches to the East exit.

![Ground-floor mall map with the West exit blocked and the route to the East exit highlighted](demo/route-drill.png)

## Detection accuracy

The development benchmark contains one fictional digital mall plan and two published hand-drawn examples. **Digital baseline** uses the original model pipeline. **Previous Auto** is the prior release, and **Updated Auto** uses the multi-view scan described below. Each suggestion is matched at most once to a manually labeled door or window of the same type, within 1.5% of the image diagonal. The two sketch examples were used during development, so these numbers describe the benchmark examples.

| Published sketches | Symbol | Matched | Extra | Missed | Precision | Recall | F1 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Digital baseline | Doors | 9 | 42 | 7 | 17.6% | 56.3% | 26.9% |
| Previous Auto | Doors | 8 | 3 | 8 | 72.7% | 50.0% | 59.3% |
| Updated Auto | Doors | 13 | 2 | 3 | 86.7% | 81.3% | **83.9%** |
| Digital baseline | Windows | 16 | 17 | 4 | 48.5% | 80.0% | 60.4% |
| Previous Auto | Windows | 15 | 7 | 5 | 68.2% | 75.0% | 71.4% |
| Updated Auto | Windows | 16 | 0 | 4 | 100.0% | 80.0% | **88.9%** |

Updated Auto found 2 of 2 doors and 2 of 2 windows on the grid-paper photo, with zero extras. On the historic bungalow drawing it found 11 of 14 doors and 14 of 18 windows, with two extra door suggestions. Both Digital and Auto found all 10 doors and 8 windows in the digital mall PNG, with zero extras.

See the [reference annotations](benchmarks/openings.json), [per-image predictions and scores](benchmarks/results.json), and [previous Auto results](https://github.com/Lxzeroo/floor-plan-detector/blob/a443ee7e7c43fb880405594c2d1f564f6effa994/benchmarks/results.json). The included sketch photo and its screenshot credit [hfrun / PixCAD](https://huggingface.co/datasets/hfrun/floorplan-sketch-to-dxf-samples) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The historic bungalow drawing is by Ernest Geldart and comes from [The Metropolitan Museum of Art](https://www.metmuseum.org/art/collection/search/363679), [CC0](https://commons.wikimedia.org/wiki/File:Bungalow_drawing_--_Floor_Plan_MET_DP804276.jpg). The benchmark copies were resized or re-encoded.

### Separate archival check

A crop of Hector Guimard's 1920 ground-floor drawing uses different symbols and heavy wall hatching. Updated Auto matched 3 of 8 labeled doors and 1 of 2 labeled windows. Door F1 rose from 22.2% to **37.5%**, and window F1 stayed at **13.3%**. The development scores above should be read as results on those two drawings. Reliability across unfamiliar drawing styles remains an open problem.

See the [archival annotations](benchmarks/holdout-openings.json) and [predictions](benchmarks/holdout-results.json). Drawing by Hector Guimard, Cooper Hewitt, Smithsonian Design Museum. [Public-domain source](https://commons.wikimedia.org/wiki/File:Drawing,_Design_for_a_Mass-Operational_House_Designed_by_Hector_Guimard,_Cross_Section_and_Floor_Plan,_October_1920_(CH_18410963).jpg)

## How it works

- PDF.js rasterizes the selected PDF page. Pillow and Playwright are used only for development tests.
- FloorPlanNet Lite runs locally through ONNX Runtime Web. The app groups door and window pixels into editable suggestions, then removes overlapping detections across the full image and smaller crops.
- Sketch mode flattens uneven paper lighting and straightens modest camera rotation. It compares several orientations and two input resolutions, uses door-swing geometry to check detections, and combines the leaves of a double door into one opening. Suggestions are mapped back to the uploaded image. Sketch scans run more model passes than digital scans and can take longer on the CPU.
- The route engine uses Dijkstra’s algorithm on manually drawn links. It considers verified doors and unblocked, verified exits. Windows are annotations. Only a reviewer can designate a door as an exit.
- The planner supports one floor at a time. Use **Scale** to calibrate a known distance for measurements in metres.

The model was trained on synthetic plans. Verify suggestions and add missed openings before routing. This is a drill-planning prototype. Real sites require professional review of the plan and site conditions.

## Build and test

```sh
python tools/build.py
python -m pip install playwright Pillow
python -m playwright install chromium
python tests/smoke_planner.py
python tests/smoke_planner_ml.py
python tests/smoke_planner_sketch.py
python tools/benchmark_openings.py
python tools/benchmark_openings.py --labels benchmarks/holdout-openings.json --mode auto --output benchmarks/holdout-results.json
```

The build fetches pinned PDF.js, ONNX Runtime Web, and FloorPlanNet assets into `tools/.cache/` and writes `demo/evacuation-planner.html`. The generated app works offline. To use an installed Chrome executable for the tests, set `PLANNER_CHROME` to its path.

## Third-party components

- [FloorPlanNet Lite](https://github.com/thatguywhodoestecheverysatnight/FloorPlanNet) by the FloorPlanNet contributors.
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) by Microsoft and contributors.
- [PDF.js](https://github.com/mozilla/pdf.js) by Mozilla and contributors.

The bundled HTML includes the corresponding license and attribution notices.
