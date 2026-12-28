# Simulation dynamics proof

> Historical pilot. See [live handling](HANDLING.md) for the revised car,
> garage API, recorded controls and measured comparisons. The commands below
> run the current source. The original measurements remain here for reference.

One 120 g chassis and four independently loaded tires drive both renderers.
The test asks whether a small SI car can clear the ramp, brake, steer and
repeat the same route at a fixed tick. Hold inputs and geometry fixed when
changing probe shape, timestep, solver scale, time stretch or a mechanical
setting. Keep the controller out of the calibration fixtures.

## Run from this directory

Use Rust 1.97.1 with the wasm32-unknown-unknown target, wasm-bindgen CLI
0.2.130 and Bun. The bench feature is only for the offline example.

```sh
cargo test --release --locked -- --test-threads=1
cargo run --release --locked --features bench --example bench
cargo build --release --locked --lib --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir target/web target/wasm32-unknown-unknown/release/wharfbuggy_sim.wasm
bun parity.ts
```

The example writes `target/run-1.csv` and `target/run-1.6.csv`. Each contains
1,200 ticks of inputs, the 21 pose floats in [interface order](../docs/interface.md),
linear and angular velocity, four sets of normal load (N), slip ratio,
wheel speed (rad/s), friction utilization and lift/touch markers. Ticks include
the steering servo and the applied loads from the last integration sample.
No random seed is required. The CLI prints hashes of the source and the
telemetry at one-second checkpoints. Parity runs the generated web module
locally, first with the driver, then ten times with the recorded inputs.

## What moves the car

Rapier integrates translation, rotation, gravity and CCD contacts against
the ground and solid ramp. A box and central battery approximate inertia.
The suspension is massless. Each strut projects velocity onto the support
normal and has separate compression/rebound damping and a progressive stop.
Each wheel integrates motor, brake, rolling drag and tire reaction torque.
Longitudinal slip and lateral angle share a rounded friction limit. The road,
bridge and runoff use grip coefficients 1.18, 0.87 and 0.46 respectively.

The default probe takes the envelope of a 14 mm radius circle over each
piecewise-linear profile, with shoulder probes at the ramp edges. It splits
fast ticks to limit travel between samples. The comparison ray uses only
the center height. Both apply forces at the patch. The solver slop,
prediction and recycling distances are 0.10, 0.40 and 1.00 mm physically.
The controller targets a point ahead of the rear axle and plans braking
from distance to the next bend. It scales effort with loaded tire count.
It cannot move the body directly or alter tire grip.

The shared core evaluates forces in SI at reference time, then maps force
by S/T² and each lever arm by S. Wheel integration advances by dt/T.
Steering slew remains in wall seconds. The public API always uses S=1.
All reported durations, velocities and loads use the driving clock. At T=1.6,
each 1/240 s tick covers 1/384 s of reference motion. Multiply measured velocity
by 1.6 and load by 2.56 to recover reference values. Static load reads about
0.460 N in the playful tune and 1.177 N in the benchmark. Both use 120 g.
`Drive::benchmark()` runs at T=1 and `Drive::new()` at T=1.6.

## Historical benchmark measurements (Apple arm64)

The figures below are historical observations from an earlier release build on Apple Silicon (`arm64`, Rust 1.97.1, Rapier 0.36.1). Timings depend on CPU and load (for example, a Linux x86_64 run on this snapshot confirmed bit-exact native-vs-Wasm replay while measuring ~59–60 µs p99 per tick). Both time settings used the same inputs for the solver-scale comparison. The reference launch starts level with fully extended wheels and 2 m/s at 20° in reference time. Range uses the interpolated descending crossing of 27 mm COM height. Braking starts rolling at 2 m/s and uses the interpolated crossing of 0.02 m/s in reference time.

| Time stretch | Public tick Hz | Flight ms | Range mm | Stop mm |
| --- | ---: | ---: | ---: | ---: |
| 1 | 120 | 138.295 | 259.910 | 188.241 |
| 1 | 240 | 138.395 | 260.098 | 188.767 |
| 1 | 480 | 138.930 | 261.103 | 188.401 |
| 1.6 | 120 | 221.386 | 260.044 | 188.830 |
| 1.6 | 240 | 222.075 | 260.853 | 188.522 |
| 1.6 | 480 | 222.609 | 261.481 | 188.198 |

Changing S from 1 to 24 moved these distances by less than 0.002 mm.
At T=1, 240 vs 480 Hz shifted range by 0.39% and stopping by 0.19%.
At T=1.6 the shifts were 0.24% and 0.17%. The 120 Hz runs may subdivide
for fast tread travel, so the table compares public tick rates. At 2 m/s the
120 Hz run may perform two internal steps per tick. The percentage shifts
measure sensitivity to tick rate. The ideal 20° launch at T=1 takes 139.46 ms
and travels 262.09 mm. The 240 Hz result is 0.76% short on range.

On the stadium over 120 s, the driver crossed the return bend 41 times
at T=1 and 26 at T=1.6. Peak speeds were 2.171 and 1.356 m/s respectively.
The worst chassis-center error was 14.94 mm, and the worst outer corner
was 74.30 mm from center on a 105 mm half-road. Both reached 54 mm
COM height over the ramp. Neither drifted horizontally over 600 s at rest.

At 2 m/s with ten starting phases and 1, 3 and 5 mm heights, both probes
registered all 30 broad step entries. On a 0.6 mm strip, the ray produced
a front-left load above 0.32 N in 1/30 crossings. The swept tread produced
30/30. Peak swept loads were 2.18, 4.57 and 6.00 N. The tallest edge hit
the per-wheel safety clamp, so this does not establish an accurate impact
force at 5 mm.

Each probe settled on 100/100 distinct scripted runs per tune across 0° to ±4°
approaches and paired lateral/speed offsets. This required four consecutive
unloaded ticks above 37 mm, the final ten ticks fully loaded past Z = −100 mm,
and a finish beyond −250 mm. Lane retention was a separate, stricter test.
Across the whole run, all four body corners stayed on the road in 83 and 82
swept runs at T=1 and T=1.6, respectively. The ray retained 94 and 85.
These open-loop launches had no steering correction. Flat control runs
produced zero false strip detections in ten phases per probe (0.2975 N peak). At T=1 peak total loads were 5.09 N for the ray and 4.61 N swept.
Turning Rapier contact recycling off left the swept result unchanged.

Ten paired changes at 240 Hz with up to ±2 mm, ±0.5° and ±1% starting
offsets gave the following mean differences and sample standard deviations.
The driver was disabled. Reported zeros are rounded.

| Change | Effect | Mean | SD |
| --- | --- | ---: | ---: |
| Grip multiplier 0.8 → 1 | Shorter stop, mm | 41.701 | 0.567 |
| Spring 98.1 → 125 N/m | Higher settled COM, mm | 0.646 | 0.000 |
| Rebound 1.5 → 2.55 N·s/m | Less overshoot after drop, mm | 0.321 | 0.003 |
| Strut extension +2 mm | Higher settled COM, mm | 2.000 | 0.000 |
| Reduction 6 → 10 | More speed after 100 ms at half throttle, m/s | 0.1805 | 0.0002 |
| Reduction 10 → 6 | More speed after another 4 s at full throttle, m/s | 1.7892 | 0.0000 |

Native and Wasm under Bun 1.3.14 matched all 21 pose floats on every tick
of both five-second traces, including ten replays per tune. Native hashes
also matched at every one-second checkpoint. A single native headless
timing pass after three seconds of warmup measured 3.04 µs p99 per tick
and 10.13 µs p95 per four-tick group over 24,000 ticks. This covers only
the car and static course. The second pass measured 3.875 µs p99 and 11.25 µs p95 respectively. Both exclude frame submission and rendering.

This proof treats runoff as continuous flat ground. It omits bench-edge
falls, articulated sidewalls, dynamic planks and differential variants.
The measurements do not establish handling preference or browser cadence.
