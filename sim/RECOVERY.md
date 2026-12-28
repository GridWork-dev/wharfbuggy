# Wharfbuggy handling recovery (V3)

[Frozen V2 measurements](measurements/recovery-v2.csv) are historical pre-V3 Apple Silicon (`arm64`) release measurements. [V3 measurements](measurements/recovery-v3.csv) match the current tree byte-for-byte on Linux `x86_64-unknown-linux-gnu` (verified 2026-12-27) and Apple Silicon with Rust 1.97.1, Rapier 0.36.1, and the 240 Hz driving clock.

## Lateral recovery and spring-back

V3 lets each tire build tread shear over 1.5–7.5 mm of travel. High-speed scrub can reduce grip by up to 19%. Small-slip cornering stiffness changes from 14/10 front/rear to 17.5/14.3 times available grip. The lower initial spring slope near sag and less low-speed damping let the wheels and body respond to small disturbances. Opposing suspension loads damp roll. Rear compression damping and earlier bump stops when lowered protect landing clearance. The servo remains fast. These laws apply on both courses, including with a different setup.

The short slide is deliberate. At 50 ms more slip remains. The truck drifts 3.78 mm farther in half a second, with a smaller reverse flick and less peak yaw. Slide duration at the one-degree threshold stays the same. A heading error still leaves the truck facing off line. The driver has to correct it.

| Stock measurement | V2 | V3 |
| --- | ---: | ---: |
| Side kick, slip at 50 ms | 3.877° | 4.375° |
| Side kick, last sample at or above 1° slip | 75.00 ms | 75.00 ms |
| Side kick, slip overshoot | 0.553° | 0.252° |
| Side kick, peak yaw rate | 7.083°/s | 2.739°/s |
| Side kick, sideways displacement at 500 ms | 5.23 mm | 9.00 mm |
| Side kick, world sideways velocity at 500 ms | -0.0086 m/s | -0.0015 m/s |
| Heading error, last sample at or above 1° slip | 70.83 ms | 66.67 ms |
| Heading error, slip overshoot | 0.545° | 0.237° |
| Heading error, final heading (right positive) | -12.408° | -12.036° |
| Centre to full steering lock | 33.33 ms | 33.33 ms |
| Chassis yaw after 100 ms of full right | 8.921° | 8.659° |
| Flat drop rebound above equilibrium | 0.720 mm | 0.782 mm |
| Flat drop settle after touchdown | 229.17 ms | 204.17 ms |

## Matched tests on both landing widths

A cell lists **settled / solid contact / clean** out of 100. A clean run must settle, retain all four chassis corners in the original lane and touch no scenery throughout the run. A truck can touch something and still settle. Only the slipway geometry changes across the width comparison. The new right-hand timber and collider move 22 mm out at the landing and taper back into the merge. The added surface has deck grip. The scoring corridor stays fixed.

| Setup | Main V2 → V3 | Slipway original V2 → V3 | Slipway wider V2 → V3 | Open timed V2 → V3 | Open 800 mm V2 → V3 |
| --- | --- | --- | --- | ---: | ---: |
| Stock | 100/2/98 → 100/2/98 | 100/10/90 → 100/10/90 | 100/0/100 → 100/0/100 | 100 → 100 | 96 → 96 |
| Mixed soft | 100/100/0 → 100/7/91 | 100/100/0 → 100/10/90 | 100/100/0 → 100/0/100 | 89 → 96 | 82 → 94 |
| Mixed firm | 100/0/100 → 100/0/100 | 9/10/9 → 92/10/90 | 10/0/10 → 100/0/100 | 100 → 100 | 100 → 100 |
| Tires low | 100/2/98 → 100/2/98 | 100/10/90 → 100/10/90 | 100/0/100 → 100/0/100 | 100 → 100 | 97 → 96 |
| Springs low | 100/3/97 → 100/4/96 | 100/10/90 → 100/10/90 | 100/0/100 → 100/0/100 | 99 → 99 | 94 → 94 |
| Ride low | 100/4/96 → 100/6/94 | 100/10/90 → 100/10/90 | 100/0/100 → 100/0/100 | 100 → 100 | 97 → 95 |
| All high | 100/0/94 → 100/0/99 | 100/10/90 → 100/10/90 | 100/0/100 → 100/0/100 | 94 → 97 | 89 → 92 |
| GUI B | 100/5/93 → 100/3/97 | 100/10/90 → 100/10/90 | 100/0/100 → 100/0/100 | 96 → 98 | 92 → 94 |

Stock gains all ten clean slipway landings from the wider rail. Mixed soft improves even with the old rail. Ride height alone at −2 mm regresses by two main runs. All main and open-lane fields reproduce across landing widths at each version.

Garage order is tires, springs, damping, ride in mm, gearing. Mixed soft is (0.75, 0.75, 0.75, −2, 0.75), mixed firm is (1.25, 1.25, 0.75, 2, 1.25), all high is (1.25, 1.25, 1.25, 2, 1.25), and factory B is (1.15, 1.2, 1.2, −1, 1.15). All 15 setups and the flight counts are in the CSVs.

Both open-lane scores retain the historical fixed 24 mm start and require a settled end to the original 165 ticks. Timed retention uses the lane over those ticks, with stock travelling 786.73 → 786.92 mm on average. Equal-distance retention interpolates the last corner sample at 800 mm and extends shorter runs until they reach the marker. Harbor tests instead start at the static height of each setup. In the separate historical ray-only diagnostic, one of the 100 T=1.6 cases now leaves the lane. The shipping swept-contact diagnostic still holds 100. The 6 N per-wheel load cap remains a limit on peak impact interpretation.

## Inputs and garage probes

The flat probes start at rolling equilibrium with forward velocity along −Z of 1.8 m/s in reference time. The kick adds +X velocity of 0.42 m/s. The heading probe rotates the chassis +12° about +Y with the velocity still along −Z. Both coast for 120 ticks. The slip angle is the signed horizontal velocity angle relative to the chassis heading. Settle is the time of the last sample with at least 1° absolute slip. Overshoot measures the largest excursion across zero. Full-steering response starts at 1.2 m/s in reference time. The drop starts at 55 mm above the flat plane from rest. Reported times and velocities use the driving clock.

The harbor grid pairs ten deterministic ±2 mm lateral offsets and ±1% speed changes with each yaw in `[0, -1, 1, -2, 2, -3, 3, -4, 4, 0.5]` degrees. Call `step(0.09, 0, 0)` each tick. The centered public entry points use the same nominal velocity and position and retain the selected setup.

| Probe | Start X, Z | Reference speed | HUD speed | Horizon |
| --- | --- | ---: | ---: | ---: |
| `rolling_start()` | −310, 360 mm | 1.96 m/s | 1.225 m/s | 165 ticks, 687.50 ms |
| `slipway_start()` | −94, 315 mm | 1.72 m/s | 1.075 m/s | 138 ticks, 575.00 ms |

Each route requires at least four consecutive unloaded ticks above 37 mm and at least ten consecutive fully loaded ticks at the end past Z = −100 mm. The finish must pass Z = −250 mm on the main or −150 mm on the slipway. Chassis contacts count at any physics substep, with the same colliders and ramp geometry within each paired row.


The Outer roller uses its own elevated straight start at 1.52 m/s driving speed, 12% motor request and 240 ticks. The A/B display reports unloaded time and peak compression. Its status checks the final ten loaded ticks and any solid contact. A mat check is a single straight approach. It cannot predict all the angled landings in the native fixtures.

## Reproduce from `sim/`

Run the release recovery bench against the current tree:

```sh
cargo run --release --locked --features bench --example bench -- recovery > target/recovery.csv
cmp measurements/recovery-v3.csv target/recovery.csv
```
