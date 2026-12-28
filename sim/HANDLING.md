# Live handling

The goal is a readable jump with a compliant landing and immediate RC steering.
Keep the pilot's 100 open-loop approaches, duration, lane boundary, 21-float
pose and 240 Hz clock fixed so a change in grip or suspension has a measurable
cost. Count landings and whole-body lane retention separately. Replay the same
recorded throttle, brake and steering values with no controller in the loop.

## Results on the original stadium (Linux x86_64, 2026-12-27)

Measured on Linux `x86_64-unknown-linux-gnu` (2026-12-27, native release build, Rust 1.97.1, Rapier 0.36.1), where 13 setups settled on 1,300/1,300 launches and retained 1,291. The [pilot baseline](measurements/pilot.csv) is the frozen earlier baseline car measured with the same harness. The [live measurements](measurements/handling.csv) use the 1.6 clock and reproduce byte-for-byte from the current tree. All tests in this section precede the addition of harbor colliders.

| Fixed test | Pilot (frozen) | Live stock (2026-12-27) |
| --- | ---: | ---: |
| Settled within the original window | 100/100 | 100/100 |
| Settled with all corners in lane | 82/100 | 100/100 |
| Worst corner offset, 105 mm limit | 112.10 mm | 104.74 mm |
| Mean distance along −Z | 800.72 mm | 786.92 mm |
| Retained through exactly 800 mm | 83/100 | 96/100 |
| Mean continuous flight above 37 mm | 79.29 ms | 99.88 ms |
| Max landing compression from droop | 8.43 mm | 9.71 mm |
| Mean touchdown to continuous four-wheel support beyond −100 mm | 96.63 ms | 95.83 ms |
| Peak total load | 1.848 N | 1.409 N |
| Flat drop, max compression | 7.14 mm | 9.23 mm |
| Flat drop, COM overshoot after dip | 0.108 mm | 0.782 mm |
| Flat drop, settle after impact | 133.33 ms | 204.17 ms |
| Centre to full steering lock | 54.17 ms | 33.33 ms |
| Rightward heading change in 100 ms | 9.41° | 8.66° |

The servo reaches lock earlier. Chassis yaw after 100 ms is slightly smaller.
The two 15 g drive assemblies at the axles increase pitch and yaw inertia.
A nose-first landing gets firmer front damping, more rear travel and a
progressive rubber stop starting at 8 mm. The rear springs back visibly.
The stock drop takes about 71 ms longer to settle. Cornering loads the outer
pair up to 73.9% of the total, half-throttle loads the rear to 63.6% and
braking loads the front to 84.8%.

### Same controls at each end of the garage range

| Change alone | Reading at minimum | Reading at maximum |
| --- | ---: | ---: |
| Tires, braking distance | 248.52 mm | 176.13 mm |
| Springs, static COM height | 23.0 mm | 24.6 mm |
| Damping, drop overshoot | 1.784 mm | 0.257 mm |
| Ride, static COM height | 22.0 mm | 26.0 mm |
| Gearing, speed after 100 ms | 0.260 m/s | 0.337 m/s |
| Gearing, speed after 4.1 s | 2.753 m/s | 1.712 m/s |

Each single adjustment retained 96–100 runs. The mixed soft setup
`(0.75, 0.75, 0.75, −2, 0.75)` retained 96, the mixed firm setup
`(1.25, 1.25, 0.75, +2, 1.25)` retained 100. A shared motor uses mean
wheel speed, with bounded viscous torque transfer across the axles and
between front and rear. The Ackermann rack steers each front contact
individually. Tire forces share a load-sensitive friction circle, applied
at a contact patch that shifts across the tread as the axle tilts. The
only path that reads a steering target from the course is `autopilot()`.

## Integration

- `tune(tires: f32, springs: f32, damping: f32, ride_mm: f32, gearing: f32)`
  sets absolute live values without changing pose, speed or tick. Multipliers
  clamp to 0.75–1.25, ride to ±2 mm. Nonfinite fields use their stock value.
  Stock is `(1, 1, 1, 0, 1)`. Increasing gearing increases reduction from
  6:1 through 8:1 to 10:1. Positive ride extends the strut. Wheel travel in
  mm is `1000 * pose[7+i] + 13 + ride_mm`, capped at 12.
- `restart(x: f32, z: f32, yaw: f32)` places the stopped car at the given
  metres with zero elapsed time, level above the highest wheel support.
  Yaw is radians about +Y, positive toward −X from −Z. Nonfinite requests
  leave the car unchanged. `reset()` returns to the original start. Both
  retain tuning. The caller must pick a clear spot away from walls.
- `details() -> Vec<f32>` returns nine values, a Float32Array in Wasm.
  Indices 0–3 are loads in N and 4–7 are signed longitudinal slips, both
  FL, FR, RL, RR. Index 8 is absolute motor rpm in driving time. The
  21-float pose still reports the centre steering angle at 15. Loads now
  average over the tick so substep impacts remain audible. Slip and travel
  use the final sample. A tick targets 1 mm tread travel per sample with
  up to eight samples. A fully airborne tick has zero tire forces.

## Measurement protocol

The first 165 ticks use the original ten yaw values (0, −1, +1, −2, +2,
−3, +3, −4, +4, +0.5 degrees) × ten paired offsets up to ±2 mm and ±1%
speed. Start at X −310 mm plus offset, Y 24 mm, Z 360 mm and 1.96 m/s
reference speed before the offset. Hold 0.09 throttle and zero steering
and brake. Require four consecutive unloaded ticks above 37 mm, the last
ten ticks loaded on all wheels beyond Z −100 mm, and finish past −250 mm.
Every 86 × 165 mm body corner must stay within 105 mm at every tick.
Miss indices use zero-based yaw group × 10 plus offset index. The separate
800 mm comparison interpolates corner offset at Z −440 mm, continuing
with identical controls where necessary. It keeps the original settle test.

The flat drop starts at 55 mm with no velocity. Settle counts from first
load until height stays within 0.25 mm of equilibrium and vertical speed
within 0.01 m/s for the rest of the second. Full right coasts from 1.2 m/s,
full braking starts at 2 m/s and half throttle from 0.2 m/s, all initial
speeds in reference time. Load shares peak within 100 ms. The pull continues
four more seconds at full power. Output speeds, loads and times use wall units.

[Recorded inputs](measurements/pilot-inputs.csv) are the 1,200 original
1.6-clock driver commands, indexed from zero. These were captured from the
pilot CSV before the changes. Manual playback from spawn stayed in lane
for five seconds on both stock cars (73.68 mm worst before, 94.55 mm now).
Some other setups ran wide with those inputs. The first second alone gave
95.83 → 112.50 ms unloaded. With deliberate ±4° heading errors the same
one-second controls still ran wide on both sides, from about 115.05 to
111.16 mm. This is a separate, longer drive from rest. No yaw or lane
correction, auto-reset or airborne grip is used.

## Reproduce from this directory

Run the release bench with the bench feature and the single argument
`handling` to regenerate the live rows. The ordinary bench still emits
fresh native traces for parity. Keep the pilot files unchanged.

```sh
mkdir -p target
cargo run --release --locked --features bench --example bench -- handling > target/check.csv
cmp measurements/handling.csv target/check.csv
cargo run --release --locked --features bench --example bench -- harbor > target/harbor.csv
cmp measurements/harbor.csv target/harbor.csv
```

The ordinary bench on this build completed 26 laps in 120 s at T=1.6,
detected 30/30 thin seams with no flat-control hits, and held zero
horizontal drift through 600 s. (Tick timing depends on host CPU and load:
historical Apple `arm64` measured 13.458 µs p99 per tick; Linux `x86_64` on
2026-12-27 measured 40.065 µs p99 per tick.) The two 1,200-tick native and
Wasm traces matched exactly for pose, load and slip on the live pilot
and ten manual replays each. No renderer or GPU timing is included.

## Complete harbor fixture

The open fixture above deliberately keeps the fixed 24 mm release height. In the additional `harbor` bench, the vehicle starts at each tune's equilibrium height with rolling wheels, bumper and cab colliders, two wedges and the full harbor. The main launch repeats the old offset, heading, speed and tick grid. The loft grid starts under the shed at (−94, 315) mm with the same offsets and headings, at 1.72 m/s reference speed. It runs for 0.36 reference seconds. A solid contact is any active chassis collision in any substep. The tire loads use the independent patch model. The settled count requires four unloaded ticks above 37 mm, ten consecutive loaded ticks at the end beyond −100 mm, and a finish past −250 mm on the main straight or −150 mm on the shorter slipway. The clean count further requires every corner to stay on the route and no contact with solids. Reproduce with the release bench argument `harbor` and compare the output to `measurements/harbor.csv`.

All reported ms, N, rpm and m/s columns use the driving clock. Divide a reference approach speed by 1.6 for its HUD reading. The row named firm combines firm springs, high grip, short gearing and extra height with **low** damping. Only single-knob rows isolate an individual adjustment. The ±4° tape experiment, the rolling grid, the garage ramp from rest and an actual manual lap have different launch conditions.
