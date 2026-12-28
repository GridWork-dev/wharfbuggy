# Driving and Tuning Guide

Wharfbuggy packs the browser client, procedural meshes, full third-party licence notices, and 240 Hz Rust/Rapier WebAssembly simulation into a single offline HTML file (`dist/wharfbuggy.html`). It loads with a strict Content Security Policy (`connect-src 'none'`, `worker-src 'none'`, `img-src data:`) and makes no network requests.

## Controls

Open `dist/wharfbuggy.html` in a WebGPU or WebGL 2 browser. The wide Outer Harbor circuit starts in manual mode. Press `W` or an arrow key to take over during any guided lap; press `P` to toggle the autopilot. The autopilot sends only throttle, brake and steering commands — manual mode has no route guidance.

| Action | Keyboard | Standard gamepad |
| --- | --- | --- |
| Throttle, reverse | W / S or Up / Down | Right / left trigger |
| Steer | A / D or Left / Right | Left stick |
| Brake | Space | Bottom face button |
| Full motor demand | Hold Shift with throttle | Analog trigger |
| Restart | R | Start |
| Rejoin nearby | F | On-screen Recover button |
| Tuning mat | G | Select |
| Chase, inspect, bench camera | C | Top face button |
| Sound, slow motion, data, hide HUD | M, Q, T, H | On-screen controls |

A held throttle key ramps from 25% to 71% over 290 ms; holding Shift requests full motor demand. Gamepad sticks and touch controls use a progressive steering curve and share the speed-sensitive travel limit with keyboard steering. A fresh steering tap starts at 18% travel and builds to full request over 210 ms, preserving authority across quick countersteer reversals. Press `F` to recover upright on the nearest flat point of the active loop.

On Outer Harbor, accelerate past the checkered line, turn right onto the boardwalk timber and countersteer through the gravel S-bend; yellow chevrons mark the elevated roller. On the Short loop, turn right at the lighthouse, cross the red truss bridge and look for the three yellow rumble ribs — turn early onto the wood to take the hidden net-loft shortcut through the boathouse.

## URL query options

Query parameters work directly on `file://` URLs:

| Query | Start |
| --- | --- |
| `?tour=outer` | Guided Outer Harbor lap |
| `?course=harbor` | Short loop with automatic driver |
| `?garage=1` | Open directly on the Tuning mat |
| `?tour=loft` | Guided Short loop taking the net-loft shortcut |
| `?backend=gl` | Force WebGL 2 |
| `?backend=gpu` | Require WebGPU |

## Tuning mat and A/B replay bench

Press `G` to park on the cutting mat, copy Setup A into Setup B, and adjust one slider at a time (tires, springs, damping, ride height, gearing). Both setups persist in `localStorage`. Changing spring rate or strut length shifts static sag; **Body off** hides the shell without changing mass, and **Drop test** releases the chassis from 55 mm above the mat at quarter speed.

- **Outer roller** launches at 1.52 m/s on the raised approach with 12% throttle (available on Outer Harbor).
- **Main check** and **Slipway check** run fixed-speed straight approaches on the short harbor course and flag solid contact, late settling, or low static clearance.
- **Ramp and brake** runs a standing start with fixed throttle and braking timing.
- **Rolling** starts level at 1.225 m/s driving speed, coasts across the jump, and brakes on the same tick.
- **Record run** records up to 30 seconds of your own inputs from rest (`G` finishes early) and replays the identical input tape on Setup A and Setup B. Press `Space` to pause replay, `1` and `2` to swap setups without moving the playhead, and `G` to return.

## Local verification scripts

After running `bun run build`, you can run the offline browser checks against `dist/wharfbuggy.html` (requires Chrome installed for `playwright-core`):

```sh
bun tools/sound-check.ts
bun tools/drive-check.ts gl
bun tools/drive-check.ts gpu
bun tools/outer-check.ts
bun run capture gpu smoke
```

Automated checks run in disposable headless browser profiles with muted audio and abort any outbound HTTP request.
