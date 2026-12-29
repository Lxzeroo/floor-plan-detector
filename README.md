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

**1920 archival drawing.** Auto scan marked five doors and two windows in Hector Guimard's ground-floor drawing. The three missed doors can be added during review. [Try the same plan](benchmarks/inputs/guimard-ground-floor.jpg).

![Guimard's ground-floor drawing with five door and two window suggestions awaiting review](demo/archival-review.png)

**1908 Radford catalog plan.** Auto scan found all four labeled doors in Design 5087, with no extra door suggestions. [Try the same plan](benchmarks/inputs/radford-47-plan.jpg).

![Radford Design 5087 with four door markers awaiting review](demo/catalog-door-review.png)

**Blocked-exit drill.** After the West exit is blocked, the route from the food hall switches to the East exit.

![Ground-floor mall map with the West exit blocked and the route to the East exit highlighted](demo/route-drill.png)

## Detection accuracy

Each suggestion is matched at most once to a manually labeled opening of the same type, within 1.5% of the image diagonal. F1 balances precision (the share of suggestions that match) and recall (the share of labeled openings found). The tables count only automatic suggestions before any corrections.

### Historical door detection update

The detector traces short diagonal door leaves from their jambs and uses repeated stair treads and typical opening widths to reject lookalikes. Radford Designs 9090-B and 5087 were used to develop the changes after they scored lowest for doors in the previous historical benchmark.

The new door-only benchmark uses six previously untested catalog plans from Radford and Stillwell and a densely annotated brick bungalow drawing from the March 1912 issue of American Carpenter and Builder. Door centers were labeled before running the new detector. See the [benchmark annotations and source plates](benchmarks/door-transfer-openings.json) and [construction drawing](https://www.usmodernist.org/AB/AB-1912-03.pdf#page=31).

| Development plan | Previous door F1 | Current door F1 | Matched | Extra | Missed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Radford 9090-B | 44.4% | **100.0%** | 9 | 0 | 0 |
| Radford 5087, first floor | 37.5% | **100.0%** | 4 | 0 | 0 |

| Fresh plans | Previous door F1 | Current door F1 | Matched | Extra | Missed | Precision | Recall |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Six catalog plans | 80.0% | **81.6%** | 51 | 13 | 10 | 79.7% | 83.6% |
| Dense construction drawing | 20.0% | **20.0%** | 4 | 17 | 15 | 19.1% | 21.1% |
| All seven plans | 66.3% | **66.7%** | 55 | 30 | 25 | 64.7% | 68.8% |

| Fresh plan | Previous door F1 | Current door F1 |
| --- | ---: | ---: |
| Radford 6001-B | 47.1% | 63.2% |
| Radford 6061-B | 86.7% | 85.7% |
| Radford 5049 | 85.7% | 100.0% |
| Radford 5123 | 70.6% | 93.3% |
| Stillwell W-811 | 81.2% | 61.5% |
| Stillwell W-842 | 96.0% | 96.0% |
| Brick bungalow, American Carpenter and Builder | 20.0% | 20.0% |

The catalog update removed seven extra suggestions and missed three more doors in total. Stillwell W-811 had the largest decline. The detector found four of 19 labeled doors in the dense drawing.

See the [two development scans](benchmarks/door-focus-results.json), [fresh test predictions](benchmarks/door-transfer-results.json), and [previous predictions](benchmarks/door-transfer-baseline.json) from [release `b9102f1`](https://github.com/Lxzeroo/floor-plan-detector/tree/b9102f102c94db8c25f5940795f7f70a05f7475e).

### Original development benchmark

The original benchmark contains a fictional digital mall plan and two published hand-drawn examples. Both sketches were used during development. **Digital baseline** uses the original model pipeline. **First Sketch Auto** uses the first release with sketch enhancement. **Multi-view Auto** adds orientation and resolution voting.

| Published sketches | Symbol | Matched | Extra | Missed | Precision | Recall | F1 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Digital baseline | Doors | 9 | 42 | 7 | 17.6% | 56.3% | 26.9% |
| First Sketch Auto | Doors | 8 | 3 | 8 | 72.7% | 50.0% | 59.3% |
| Multi-view Auto | Doors | 13 | 2 | 3 | 86.7% | 81.3% | **83.9%** |
| Digital baseline | Windows | 16 | 17 | 4 | 48.5% | 80.0% | 60.4% |
| First Sketch Auto | Windows | 15 | 7 | 5 | 68.2% | 75.0% | 71.4% |
| Multi-view Auto | Windows | 16 | 0 | 4 | 100.0% | 80.0% | **88.9%** |

Multi-view Auto found 2 of 2 doors and 2 of 2 windows on the grid-paper photo, with zero extras. On the historic bungalow drawing it found 11 of 14 doors and 14 of 18 windows, with two extra door suggestions. Both Digital and Auto found all 10 doors and 8 windows in the digital mall PNG, with zero extras.

Both archival updates reproduced the same Auto predictions on all three original examples.

See the [reference annotations](benchmarks/openings.json), [per-image predictions and scores](benchmarks/results.json), and [previous Auto results](https://github.com/Lxzeroo/floor-plan-detector/blob/a443ee7e7c43fb880405594c2d1f564f6effa994/benchmarks/results.json). The included sketch photo and its screenshot credit [hfrun / PixCAD](https://huggingface.co/datasets/hfrun/floorplan-sketch-to-dxf-samples) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The historic bungalow drawing is by Ernest Geldart and comes from [The Metropolitan Museum of Art](https://www.metmuseum.org/art/collection/search/363679), [CC0](https://commons.wikimedia.org/wiki/File:Bungalow_drawing_--_Floor_Plan_MET_DP804276.jpg). The benchmark copies were resized or re-encoded.

### Historical hand-drafted plans

The first archival update used dark wall segments, clear gaps, parallel window strokes, and angled door leaf marks as additional evidence for opening suggestions. Six catalog plans were cropped from the scanned 1908 Radford and 1913 Stillwell publications. Two plans were used to develop that release. The other four were manually labeled before evaluation and held out for that release. Radford 9090-B and 5087 later became development examples for the door update above. A continuous bank of glazing is one window unless a wall segment separates the units. The labels exclude open arches, cabinet fronts, and unreadable marks. This benchmark covers one cropped floor per image.

| Held-out plans | Symbol | Matched | Extra | Missed | Precision | Recall | F1 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous Auto | Doors | 23 | 23 | 9 | 50.0% | 71.9% | 59.0% |
| Current Auto | Doors | 26 | 18 | 6 | 59.1% | 81.3% | **68.4%** |
| Previous Auto | Windows | 55 | 11 | 0 | 83.3% | 100.0% | 90.9% |
| Current Auto | Windows | 52 | 7 | 3 | 88.1% | 94.5% | **91.2%** |

| Held-out plan | Door F1, previous | Door F1, current | Window F1, previous | Window F1, current |
| --- | ---: | ---: | ---: | ---: |
| Radford 9090-B | 44.4% | 44.4% | 100.0% | 100.0% |
| Radford 5087, first floor | 30.8% | 37.5% | 93.3% | 85.7% |
| Radford 7081-B | 85.7% | 94.1% | 88.9% | 92.3% |
| Stillwell W-615 | 66.7% | 88.0% | 86.4% | 90.0% |

Across the four held-out plans, windows cleared 90% F1 and doors stayed below 80% F1. Door scores ranged from 37.5% to 94.1% by plan. The window checks removed four extra suggestions and missed three previously detected windows.

On the two catalog development plans, door F1 went from 52.8% to 75.6% and window F1 went from 86.7% to 92.6%.

See the [catalog annotations and source plates](benchmarks/archival-catalog-openings.json), [current predictions](benchmarks/archival-catalog-results.json), and [previous predictions](benchmarks/archival-catalog-baseline.json) from [release `017a172`](https://github.com/Lxzeroo/floor-plan-detector/tree/017a172b29c6669a9abf6b3ae6a25b3b09b027a5).

#### Guimard's 1920 drawing

This heavily hatched drawing was used to develop the archival checks. The window result covers just two labeled windows.

| Auto release | Symbol | Matched | Extra | Missed | Precision | Recall | F1 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous | Doors | 3 | 5 | 5 | 37.5% | 37.5% | 37.5% |
| Current | Doors | 5 | 0 | 3 | 100.0% | 62.5% | **76.9%** |
| Previous | Windows | 1 | 12 | 1 | 7.7% | 50.0% | 13.3% |
| Current | Windows | 2 | 0 | 0 | 100.0% | 100.0% | **100.0%** |

See the [Guimard annotations](benchmarks/holdout-openings.json), [current predictions](benchmarks/holdout-results.json), and [public-domain drawing from the Cooper Hewitt, Smithsonian Design Museum](https://commons.wikimedia.org/wiki/File:Drawing,_Design_for_a_Mass-Operational_House_Designed_by_Hector_Guimard,_Cross_Section_and_Floor_Plan,_October_1920_(CH_18410963).jpg).

## How it works

- PDF.js rasterizes the selected PDF page. Pillow and Playwright are used only for development tests.
- FloorPlanNet Lite runs locally through ONNX Runtime Web. The app groups door and window pixels into editable suggestions, then removes overlapping detections across the full image and smaller crops.
- Sketch mode flattens uneven paper lighting and straightens modest camera rotation. It compares several orientations and two input resolutions, uses door-swing geometry to check detections, and combines the leaves of a double door into one opening. Suggestions are mapped back to the uploaded image. Sketch scans run more model passes than digital scans and can take longer on the CPU.
- On scanned paper, a second pass looks for openings between aligned wall segments and distinguishes parallel glazing strokes from empty doorway gaps. In heavily tinted drawings with noisy window predictions, it uses wider spans along the outer walls to constrain the review queue.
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
python tools/benchmark_openings.py --labels benchmarks/archival-catalog-openings.json --mode auto --output benchmarks/archival-catalog-results.json
python tools/benchmark_openings.py --labels benchmarks/door-transfer-openings.json --kind door --mode auto --output benchmarks/door-transfer-results.json
```

The build fetches pinned PDF.js, ONNX Runtime Web, and FloorPlanNet assets into `tools/.cache/` and writes `demo/evacuation-planner.html`. The generated app works offline. To use an installed Chrome executable for the tests, set `PLANNER_CHROME` to its path.

## Third-party components

- [FloorPlanNet Lite](https://github.com/thatguywhodoestecheverysatnight/FloorPlanNet) by the FloorPlanNet contributors.
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) by Microsoft and contributors.
- [PDF.js](https://github.com/mozilla/pdf.js) by Mozilla and contributors.

The bundled HTML includes the corresponding license and attribution notices.
