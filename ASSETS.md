# Assets, Media, and Provenance

Every image, video, sound, font, and 3D model shipped or referenced in this repository is listed below with its origin and licence. All visual assets are either procedurally generated in code or captured directly from this repository's browser build. Zero third-party or AI-generated art files are committed.

## 3D Models and World Geometry

| Path | Type | Origin | Licence |
| --- | --- | --- | --- |
| `art/car*.ts` | 3D vehicle meshes (body, chassis, suspension, wheels) | Procedurally generated in TypeScript in this repository | MIT |
| `art/world*.ts` | 3D Short Harbor workbench course and workshop diorama (procedural wood finish) | Procedurally generated in TypeScript in this repository | MIT |
| `art/outer*.ts` | 3D Outer Harbor 22.71 m course and workshop hall | Procedurally generated in TypeScript in this repository | MIT |

## Screenshots

| Path | Type | Origin | Licence |
| --- | --- | --- | --- |
| `media/outer-harbor.jpg` | Gameplay screenshot (1440×900 JPEG, no EXIF, standard sRGB colour profile) | Captured from this repository's offline browser build (`dist/wharfbuggy.html`) | MIT |
| `media/bench-overview.jpg` | Overview screenshot (1440×900 JPEG, no EXIF, standard sRGB colour profile) | Captured from this repository's offline browser build (`dist/wharfbuggy.html`) | MIT |
| `media/tuning-mat.jpg` | Tuning mat screenshot (1440×880 JPEG, no EXIF, standard sRGB colour profile) | Captured from this repository's offline browser build (`dist/wharfbuggy.html`) | MIT |
| `media/chassis-off.jpg` | Body-off chassis screenshot (1440×880 JPEG, no EXIF, standard sRGB colour profile) | Captured from this repository's offline browser build (`dist/wharfbuggy.html`) | MIT |

## Video

| Path | Type | Origin | Licence |
| --- | --- | --- | --- |
| `media/short-loop.webm` | Silent 5.9 s gameplay clip (1440×880 VP8 WebM, metadata stripped) | Metadata-stripped remux of the earlier gameplay canvas stream captured from this project's browser build running the guided Short Harbor + net-loft route (procedural wood finish; no audio track or HUD) | MIT |

## Audio

| Path | Type | Origin | Licence |
| --- | --- | --- | --- |
| `web/sound.ts`, `web/sound-model.ts`, `web/sound-voices.ts` | Runtime RC motor, gear whine, tire, bridge, suspension, and harbor ambience | 100% procedural Web Audio synthesis (oscillators, `PeriodicWave`, biquads, synthesized noise/impulse buffers). Zero audio recordings committed or fetched. The pink and brown noise formulas match `noise.js` by Zach Denton. | MIT, with the `noise.js` notice (MIT) in `THIRD_PARTY_NOTICES.md` |

## Fonts

No font files are committed or loaded over the network. The browser interface (`web/drive.css`) uses the operating system's built-in UI and monospace font stacks only.
