# Wallpaper AR 2.2.1

Mobile browser tape measure with one centre reticle and one tap per point. Tape mode uses two points. Wall mode uses four manually selected corners. The static app runs the self-hosted 8th Wall engine in absolute-scale mode and stores history on the device.

## Depth and map continuity

In 2.2.1 a landmark directly under the reticle can supply its measured 3D position when two nearby, non-collinear observations agree on depth. The export records this as `WORLD_POINT`. If the inner region contains too few occupied cells, the plane fit can also use surrounding landmarks within a bounded outer region. All support comes from the current frame.

The application unprojects the reticle with the current SDK projection and camera pose. It projects metric landmarks into a small neighbourhood around that ray, bins them spatially and fits inverse optical depth. The fit needs support around the reticle. This allows interpolation over a blank patch surrounded by visible details. A narrow strip, a measured depth discontinuity or a lack of support can leave the reticle unavailable. A detected SDK triangle must agree with the local evidence. A textureless foreground object with no observed landmarks can still occlude the fitted surface.

The first tap captures a fixed reference map. Subsequent taps and rendering require overlapping, spatially distributed IDs. Translation and yaw corrections need two consistent registrations on distinct camera frames. On return to the starting view, original landmarks have priority over landmarks added later. A single rigid transform moves the display group and maps new placements into reference coordinates. Stored geometry stays fixed. Tracking loss hides the overlay geometry, repeated video frames cannot refresh a tap, and an SDK reinitialization or reversed video clock invalidates the active coordinate frame.

Camera-only drift, tilt, local deformation and coherent ID reuse can escape these checks. The public SDK exposes neither physical ground truth nor a documented persistent map ID in the pipeline result. Thresholds in the code are rejection criteria. Physical accuracy, residual drift and phone frame rate require device validation.

## Verification

Use Node 20 or later. Run `npm ci --ignore-scripts`, `npm test`, `npm run benchmark` and `npm run build`. Serve `dist/` over HTTPS. Pull requests run tests and build. The main branch deploys to GitHub Pages.

The benchmark times the application code with deterministic geometry. It excludes SLAM, video capture and rendering. Saved measurements now include per-tap evidence in the existing JSON export: depth source, local occupied cells, camera pose, frame age and recent camera-frame intervals. The first-hit delay starts with the first update of the measurement. Fit residuals compare SDK landmarks in metres and cannot quantify physical error. Camera intervals measure arrivals of fresh tracked video frames. Existing history uses the same storage key.

For device validation, compare a taped reference length at 1, 2 and 3 m against repeated measurements. Use textured and plain walls, include foreground objects, vary lighting, then turn 90° and 180° and return. Record attempted and successful taps including unavailable cases, device/browser, distance error and displacement of the first point against a physical reference. Report the median and 95th percentile separately by device and condition.

The XR Engine is distributed unmodified. This product includes the XR Engine software developed by Niantic Spatial, Inc. Copyright © 2026 Niantic Spatial, Inc. All rights reserved. Its terms include a disclaimer of warranties. [XR Engine License Agreement](https://github.com/8thwall/engine/blob/main/LICENSE)
