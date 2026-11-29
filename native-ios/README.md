# Native iPhone / iPad scanner — source prototype

The PWA remains at https://denisshvornev.github.io/wallpaper-ar/. This optional iOS/iPadOS target avoids browser visual-inertial odometry. It selects Apple's RoomPlan when a LiDAR scanner is supported, otherwise ARKit world tracking with horizontal and vertical plane detection. No manual corner picking. The ARKit path reuses the repository's tested boundary/target mathematics through JavaScriptCore; camera poses and surface geometry come from Apple's native session. Measurements and exports stay local.

## Build and install

On a Mac with Xcode supporting iOS 16 or newer:

```sh
brew install xcodegen
cd native-ios
xcodegen generate
open WallpaperAR.xcodeproj
```

Select your signing team and a unique bundle identifier, connect an iPhone/iPad and run. RoomPlan is LiDAR-only. The ARKit fallback needs a compatible device with world tracking. The simulator cannot validate real tracking. No IPA, signing, TestFlight, App Clip or App Store deployment is included.

## Acceptance checks

- Scan a measured rectangular wall with reference tape measurements and record error.
- Turn to adjacent surfaces and verify selected wall identity and the final world overlay.
- Repeat on LiDAR and non-LiDAR devices.
- Verify room results and JSON export, furniture rejection, tracking interruptions, and recovery.
- RoomPlan reports surface bounding dimensions; the displayed gross rectangular area is width times height, not net wallpaper area after doors/windows or an exact area of irregular walls.

This is uncompiled source in the current environment, not a released native application. The ARKit overlay uses a session-world SceneKit node; persistence between sessions is not implemented. Accuracy and performance require device validation.
