# Wharfbuggy

Drive a toy 4WD truck around a model harbor on a workbench. It runs in your browser, with nothing to install.

**Status:** `Experiment` — built over two days in December 2026 as a self-contained physics, rendering, and procedural-audio experiment rather than an ongoing game release. It is playable end-to-end and preserved as a working snapshot.

**[Play it in your browser](https://gridwork-dev.github.io/wharfbuggy/)** (best on a computer with a keyboard)

![Wharfbuggy on Outer Harbor](media/outer-harbor.jpg)

The physics is written in Rust with Rapier3D and runs 240 times a second as WebAssembly. Babylon.js draws the picture with WebGPU or WebGL 2. The 3D shapes and the sounds are made by code, with no recordings.

*Built in December 2026. This public repository starts from a clean snapshot.*

## Who it is for

Anyone who wants to drive a small physics-driven RC truck in the browser, inspect how a 240 Hz Rust/Rapier3D simulation pairs with Babylon.js over a narrow WebAssembly boundary, or experiment with procedural vehicle audio and A/B setup tuning.

## Run locally

Install these first:
- [Bun](https://bun.sh/) `1.3.14`
- [Node.js](https://nodejs.org/) (`22` or newer, needed by `tsc` and `biome` for `bun run check` and `bun run lint`; CI uses the `ubuntu-26.04` runner's preinstalled Node)
- [rustup](https://rustup.rs/), which installs Rust for the steps below
- A system C compiler/linker and libc headers for Rust host build scripts (on minimal Linux, install `build-essential` or `gcc` + `glibc` headers)

Then:

```sh
git clone https://github.com/GridWork-dev/wharfbuggy.git
cd wharfbuggy
rustup toolchain install 1.97.1 --profile minimal --target wasm32-unknown-unknown
rustup override set 1.97.1
cargo install --locked wasm-bindgen-cli --version 0.2.130
bun install --frozen-lockfile
bun run build
```

`rustup override` sets the Rust version for this folder only. `cargo install` compiles the tool, which can take a minute or more.

`bun run build` generates the procedural scene (`assets/scene.json`), compiles the Rust simulation (`sim/`) to WebAssembly, collects full third-party licence and notice texts from the lockfiles, and packs everything into one offline HTML file:

```
dist/wharfbuggy.html
```

Open `dist/wharfbuggy.html` directly in your browser (no dev server or internet connection required; the page enforces `connect-src 'none'`). Full licence and notice texts for the code, Babylon.js, and every compiled-in Rust crate are built into the HTML behind the **Licences** link.

To run the same checks as CI after building (types, lint, Bun tests, Rust tests):

```sh
bun run check
bun run lint
bun test
cargo test --manifest-path sim/Cargo.toml --release --locked -- --test-threads=1
```

## Gallery

- **Outer Harbor** (22.71 m loop): [`media/outer-harbor.jpg`](media/outer-harbor.jpg) · [`media/bench-overview.jpg`](media/bench-overview.jpg)
- **Tuning mat & removable shell**: [`media/tuning-mat.jpg`](media/tuning-mat.jpg) · [`media/chassis-off.jpg`](media/chassis-off.jpg)
- **Short Harbor loop & net-loft shortcut (5.9 s silent WebM)**: [`media/short-loop.webm`](media/short-loop.webm)

## Controls

Outer Harbor starts in manual mode. Press `W` or an arrow key at any time to take over from an automated tour.

| Action | Keyboard | Standard gamepad |
| --- | --- | --- |
| Throttle / reverse | `W` / `S` or `Up` / `Down` | Right / left trigger |
| Steer | `A` / `D` or `Left` / `Right` | Left stick |
| Brake | `Space` | Bottom face button |
| Full motor demand | Hold `Shift` with throttle | Analog trigger |
| Cycle camera (chase / inspect / bench) | `C` | Top face button |
| Tuning mat (Setup A/B, drop test, body off) | `G` (`Esc` to exit) | Select |
| Auto lap | `P` | — |
| Slow motion (¼ speed) / Sound / Telemetry / Hide HUD | `Q` / `M` / `T` / `H` | On-screen controls |
| Reset / Recover upright nearby | `R` / `F` | Start / Recover button |

Touch controls appear automatically on touch devices. URL query parameters also work on `file://` URLs: `?course=harbor` (short loop), `?tour=outer`, `?tour=loft` (boathouse shortcut), `?garage=1` (tuning mat), `?backend=gl`, or `?backend=gpu`.

See [`docs/first-drive.md`](docs/first-drive.md) for tuning mat details and A/B input recording.

## Browser support

- **Tested in this snapshot:** Linux headless Google Chrome (`159.x`) opening `dist/wharfbuggy.html` offline with zero network requests — default launch selects WebGL 2, and WebGPU works when launched with Linux Vulkan flags (`--enable-unsafe-webgpu --use-gl=angle --use-angle=vulkan --enable-features=Vulkan`).
- **Also tried on the play page build:** Chrome 159 on macOS, Firefox 162 on Linux, and WebKit 27.2 on macOS (the engine behind Safari). In each, the game starts, drives, and opens the tuning mat without errors or outside requests.
- **Untested:** the Safari app itself, Windows, phones, and tablets. Standard Web Audio synthesis is used without `AudioWorklet` so it stays compatible with the page's strict inline CSP.

## What works and what does not

**Works:**
- Two playable courses: **Outer Harbor** (22.71 m loop with boardwalk, gravel S, long-wave straight, off-camber cobbles, and an elevated roller) and **Short loop** (compact harbor bench with a red truss bridge and a hidden net-loft shortcut through the boathouse).
- **Tuning mat (`G`)**: adjust tires, springs, damping, ride height, and gearing across two saved setups (`A` and `B`), remove the body shell to inspect the four working coil springs, run a quarter-speed drop test, or record up to 30 seconds of driving and replay the exact same inputs on Setup A vs Setup B.
- **Procedural Web Audio (`M`)**: motor shaft harmonics, brush noise, gear mesh whine, tire rolling/squeal, bridge plank knocks, suspension thuds, and harbor ambience synthesized in real time from simulation state.

**Does not / known limits:**
- No lap timing, AI opponents, multiplayer, or progression — it is a driving and tuning sandbox.
- Physical gamepads, the Safari app itself, Windows, phones, and live speaker audio have not been tested.
- The suspension impact safety clamp caps per-wheel normal load at 6 N, so extreme sharp-step impacts are bounded rather than exact.
- Walls close in the Outer Harbor. The Short loop has only low rails: a fast truck can climb over them and drive on past the table (press `F` to come back). Steering linkages and props are rigid geometry.

## How the physics is built and checked

The vehicle simulation lives in a renderer-independent Rust crate ([`sim/`](sim/)) using `rapier3d` (`0.36.1`) with `enhanced-determinism` and fixed 1/240 s ticks. The truck is modelled in physical SI units (120 g chassis, 165 × 86 mm body, 14 mm tire radius, four independently loaded wheels, swept tread contact probes, load-sensitive friction circle, Ackermann steering, and a 1.6× driving clock stretch for playful feel alongside a 1.0× benchmark clock).

CI builds the game, checks types and lint, and runs these tests on every push to `main` and every pull request:
- **24 Rust tests** in `sim/` covering ramp clearance, 100-approach oblique landing grids, suspension settle, shortcuts, roof collisions, and tuning sensitivity ([`sim/README.md`](sim/README.md), [`sim/HANDLING.md`](sim/HANDLING.md), [`sim/RECOVERY.md`](sim/RECOVERY.md)).
- **55 Bun tests** across `art/`, `web/`, and `tools/` validating procedural mesh watertightness/clearance, input curves and keyboard shortcuts, setup replay divergence, Outer Harbor recovery, audio model logic, and third-party licence text coverage.

CI does not run these. They are scripts that you start by hand:
- **Native-crate vs WebAssembly parity** ([`sim/README.md`](sim/README.md), `sim/parity.ts`): the shell commands in `sim/README.md` compile `sim/` both natively and to `wasm32-unknown-unknown`, and `sim/parity.ts` compares their outputs to verify bit-exact matching across all 21 pose floats, wheel loads, and slip values over 1,200 ticks and 10 replays on both clocks. It covers the short loop, not Outer Harbor.
- **31 offline audio checks** (`bun tools/sound-check.ts`, after building, with Google Chrome installed) rendering 16 scenarios through headless Chrome's `OfflineAudioContext` and checking pitch tracking, quarter-speed scaling, slip squeal, and bridge plank cadence ([`docs/sound.md`](docs/sound.md)).

## How this was built

AI agents wrote most of the code, under my direction.

## Licence and attributions

- Code and original procedural art/documentation: **MIT License** — see [`LICENSE`](LICENSE).
- Shipped third-party JavaScript (`@babylonjs/core`), linked Rust 1.97.1 runtime (`std`/`core`/`alloc`/`panic_abort`/`compiler_builtins`, `dlmalloc 0.2.13`), and 43 Cargo registry crates resolved for `wasm32-unknown-unknown` (including `wasm-bindgen` glue): full verbatim texts in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md), pinned upstream sources in [`third_party/licenses/SOURCES.md`](third_party/licenses/SOURCES.md), and embedded inside `dist/wharfbuggy.html` under **Licences**.
- Every procedural 3D model, screenshot, video clip, sound voice, and font policy: see [`ASSETS.md`](ASSETS.md) and [`ASSETS.json`](ASSETS.json).
