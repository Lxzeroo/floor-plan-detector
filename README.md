# Floor Plan Detector

An offline browser app that detects doors and windows in a floor plan and lets you turn a reviewed plan into a drill map. It runs a segmentation model locally and finds routes along walkable connections you draw.

**[Open the live demo](https://lxzeroo.github.io/floor-plan-detector/)**

![Door and window suggestions on the fictional mall floor](demo/review-screenshot.png)

## Try the demo

1. Open the live demo in Chrome. For offline use, download [evacuation-planner.html](demo/evacuation-planner.html) using GitHub’s **Download raw file** button.
2. The built-in mall starts with a route to the West exit. Block it to reroute to the East exit. Block both to see the no-route state. Choose **Detect doors and windows** in **Review** to scan the built-in plan.
3. To try detection from scratch, download the [sample mall blueprint](demo/sample-mall-blueprint.png) and select **Upload plan**. The app accepts PDF, PNG, JPEG, and WebP. For a multipage PDF, choose one floor plan page.
4. Review the amber suggestions. You can move, reclassify, verify, or dismiss each one. Choose **Confirm as exit** for doors designated as exits on the plan. Use **Point** and **Connect** to trace walkable corridors, and **Start** to place the starting marker.
5. Use **Print map** to print the drill or save it as a PDF. **Save project** downloads an editable project file with the floor plan and annotations.

## How it works

- PDF.js rasterizes the selected PDF page. Pillow and Playwright are used only for development tests.
- FloorPlanNet Lite runs locally through ONNX Runtime Web. The app groups door and window pixels into editable suggestions, then removes overlapping detections across the full image and smaller crops.
- The route engine uses Dijkstra’s algorithm on manually drawn links. It considers verified doors and unblocked, verified exits. Windows are annotations. Only a reviewer can designate a door as an exit.
- The planner supports one floor at a time. Use **Scale** to calibrate a known distance for measurements in metres.

The model was trained on synthetic plans. In the included mall demo it found all 10 doors and 8 windows in the PNG, and it suggested one extra window when tested on a PDF made from that image. Treat detections as suggestions. This is a drill-planning prototype. Real sites require professional review of the plan and site conditions.

## Build and test

```sh
python tools/build.py
python -m pip install playwright Pillow
python -m playwright install chromium
python tests/smoke_planner.py
python tests/smoke_planner_ml.py
```

The build fetches pinned PDF.js, ONNX Runtime Web, and FloorPlanNet assets into `tools/.cache/` and writes `demo/evacuation-planner.html`. The generated app works offline. To use an installed Chrome executable for the tests, set `PLANNER_CHROME` to its path.

## Third-party components

- [FloorPlanNet Lite](https://github.com/thatguywhodoestecheverysatnight/FloorPlanNet) by the FloorPlanNet contributors.
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) by Microsoft and contributors.
- [PDF.js](https://github.com/mozilla/pdf.js) by Mozilla and contributors.

The bundled HTML includes the corresponding license and attribution notices.
