# Wallpaper AR — Codex handoff / рабочий контекст

## Product and user intent
Build a genuinely useful mobile browser AR tape measure for wallpaper measurements. Public site: https://denisshvornev.github.io/wallpaper-ar/ . Repository: DenisShvornev/wallpaper-ar, main. The user tests on a real iPhone and wants an equally simple experience on compatible iOS Safari and Android Chrome. Russian UI. The latest user request overrides the original automatic-wall-detection specification.

Non-negotiable UX:
- Aim the central reticle and press + once per point, like Apple Measure. Two-point distance and four manually selected wall corners, live length, width/height/area, undo, reset, history, JSON export.
- No printed markers, manual calibration, two-view confirmation workflow, automatic wall identification, automatic corner discovery, or recurring user-facing checking cycles. Keep camera view unobstructed. A local surface model for ray depth is acceptable; it must not select walls or corners.
- Do not invent depth or claim that a physically unverified measurement is accurate. An unobtrusive unavailable state when depth/pose is genuinely unavailable is preferable to a fake measurement. Do not trade safety/correctness for apparent responsiveness.
- Preserve existing localStorage history. Keep deployable as a static HTTPS site via GitHub Pages; no camera upload or backend without explicit user approval.

## 2.2 implementation status

The 2.2 branch implements landmark-supported reticle depth in src/local-depth.js and camera-frame continuity in src/tracking.js. README.md describes the current placement rules and JSON evidence. src/drift-anchor.js prefers the fixed first-tap landmark set when revisiting the original view. Run npm ci --ignore-scripts, npm test, npm run benchmark and npm run build. The tests and benchmark use synthetic geometry. Desktop Chrome loaded the packaged SDK and SLAM chunk. Camera-driven accuracy, completeness on blank walls, device FPS and physical drift still need measured device trials. No monocular AI model has been benchmarked or shipped. The historical baseline and acceptance criteria below record the reasons for these changes.

## Historical 2.1 baseline
Before this documentation commit, main was 65aa5545d7c203136dd053a547fb40c90f6a8e9d (v2.1).
- src/main.js: 8th Wall camera pipeline, Three.js rendering, absolute scale, center hit-test, manually placed points, live preview, storage and UI.
- src/measure-math.js: 3D lengths, polygon area, hit selection.
- src/drift-anchor.js: robust gravity-aligned yaw/translation registration of worldPoints matched by ID. One common rigid transform preserves existing lengths. Correction ~3 Hz, requires two consistent estimates, holds last transform without matches; reference captured at first point. Does not fix local deformation, scale/tilt drift, camera-only pose errors or total map loss. API IDs have no verified lifetime guarantee across resets. The user reports substantial residual drift in v2.1.
- src/storage.js: localStorage, session-local geometry.
- package.json: Node >=20, @8thwall/engine-binary 1.0.0, @8thwall/xrextras 1.0.0, three 0.132.2. scripts/build.mjs copies assets into dist. GitHub Actions .github/workflows/pages.yml tests, builds and deploys. Check actual run/deployment rather than assuming success.
- Prior synthetic math checks succeeded, but no real-device accuracy or FPS validation has been completed by the assistant. The user has tested and reported failures. The previous assistant did not implement the proposed hybrid depth solution yet. Do not claim it exists.

## History and lessons
- Original ZIP: static PWA with WebXR immersive-ar, plane detection, automatic wall measurement. iOS Safari did not support required immersive-ar.
- v0.2–0.4: tinyvio/Viro fallback, quality and metric-scale gates, SDK update 1.3 to 1.4. User recordings showed working camera/IMU, intermittent metric scale, low tracking quality, few or no accepted vertical surfaces. Repeated recovery messages prevented scanning.
- v0.5–0.6: RANSAC and plane memory, worker, map continuity and target selection. User reported jumping walls, lost tracking when turning toward corners. Native prototype was not compiled and was subsequently removed. Do not reintroduce automatic wall scanning.
- v1.0.1: manual four-corner mode with tinyvio/WebXR and two-view triangulation; still too much waiting/checking. User rejected it.
- v2.0: switched to shared 8th Wall absolute-scale browser engine, direct one-tap hit test, two modes and smaller UI. User reported that points drift strongly after leaving camera view.
- v2.1: landmark-based rigid correction (commits bc7425023a0bfc0faebe23f018e0d9afdb69b67e and 65aa5545d7c203136dd053a547fb40c90f6a8e9d). User reports drift remains significant and featureless/solid-color wallpaper cannot be targeted reliably. No physical marker allowed.

## Next engineering task
Audit before rewriting. Read source, run npm install, npm test and npm run build. Reproduce in browser harness if possible; inspect real SDK data contracts and source. Build a minimal benchmark before making changes.
1. Investigate hit-test depth. Upstream source https://github.com/8thwall/8thwall/blob/main/reality/engine/hittest/hit-test-performer.cc shows FEATURE_POINT depth is a weighted estimate from projected landmarks, not necessarily a real point on the desired surface; current selectHit comment says prefer surfaces but code sorts only by distance. Verify exact shipped binary behavior and coordinate/projection conventions. Implement robust local surface/ray intersection around reticle using metric landmarks, reject unsupported extrapolation, mixed-depth foreground/background and degeneracy. No automatic wall detector or visible scanning UI. Use lightweight asynchronous/bounded computation if necessary.
2. Investigate drift: instrument actual camera pose and landmark correspondence lifetime, frame freshness, reprojection, correction residuals and map changes. Test whether SDK provides reliable anchors or loop closure. A global rigid correction cannot fix all drift, and no new custom filter can guarantee absolute pose when the scene has no observable features. Do not simply lower confidence thresholds, repeatedly reinitialize, or apply arbitrary offsets. Preserve existing point geometry, avoid jumps and stale cross-map observations.
3. Evaluate AI depth (e.g. Depth Anything, Depth Pro, Metric3D, UniDepth) in a separate benchmark before adding any model dependency. Monocular prediction is not ground truth or a guaranteed metric sensor. If useful, align scale/offset to reliable metric observations, reject occlusions/discontinuities, use local plane support and uncertainty. Budget mobile CPU/GPU/memory, model size and startup; use workers/off-main-thread where possible, no server upload. Do not ship a heavy model merely to claim AI support. Verify model license and browser runtime support. Hardware depth and native anchors may improve supported Android devices but ordinary iOS Safari lacks equivalent access to native ARKit/LiDAR; do not imply that it has it.
4. Keep a single simple user workflow, remove unused code/dependencies introduced by new work, retain versioned cache handling, and maintain compatible static deploy. Avoid unrelated rewrites. Prefer a feature branch/PR and regression tests before merging; check main has not changed. Preserve vendor license/attribution, inspect 8th Wall engine binary license and dependency versions.

## Acceptance targets, NOT verified guarantees
User agreed to pursue the following targets: absolute error 1–2 cm at 1–3 m; point drift <=2 cm after turning away and returning; ability to place points on smooth monochrome walls; at least 30 FPS during measurement; no extra user steps.
Test physically known wall/line distances with multiple repetitions, textured and textureless walls, foreground objects, 90/180 degree turns and return, different lighting, multiple iOS and Android devices. Log median and worst/95th percentile error and drift, FPS/frame-time, time to usable hit and percentage of successful taps. Separate synthetic geometry tests, browser integration, CI/deploy, and physical-device measurements. Never label targets met without real evidence. If constraints make them unachievable in browser-only mode, report measured results and specific blockers, not fabricated figures. Keep the existing working behavior available until a replacement is validated.

## Delivery
Report changed files, actual test/build results, limitations, commit/PR, CI run status, and verify deployed page version at https://denisshvornev.github.io/wallpaper-ar/ . The user wants actionable code, not another speculative architecture-only response. Begin by auditing and reproducing, then implement the strongest justified improvements.
