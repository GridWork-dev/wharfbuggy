# Simulation and Scene Contract

This contract defines the shared inputs, procedural scene format, and pose layout between the Rust/Rapier simulation crate (`sim/`) and the Babylon.js browser client (`web/`). The Rust crate stays standalone with locked dependencies.

## Common coordinates and course

Right-handed physical meters. X right, Y up, local forward is -Z. Positive steer goes right (negative yaw about Y). Chassis origin is center of mass, resting Y = 0.024. Lights and art use sRGB base colors, roughness and metallic scalar. Width 0.086, length 0.165. Tire centers local X ±0.035, Z ±0.0525, unloaded local Y -0.013, loaded -0.010. Radius 0.014, width 0.016. Wheel order front left, front right, rear left, rear right. Axle along X. Positive spin parameter in radians for forward movement, rendered as negative X rotation. No hard-coded unit rescale in renderers.

Bench top center origin, flat y=0, x ±0.60 and z ±1.20. Stadium centerline along Z straight x=-0.31 from z=+0.55 toward -0.55, turn right on a semicircle around (0,-0.55) radius 0.31, return along x=+0.31 toward +0.55 and turn right around (0,+0.55). Road half-width 0.105. Spawn at (-0.31,0.024,+0.51), zero yaw. Off road is still solid but low grip. Shallow ramp covers x=[-0.405,-0.215], z from +0.18 down to +0.06 rising linearly from 0 to 0.026 m then dropping immediately to the flat landing. Use a swept contact or conservative sampling. A flat wooden red truss bridge on the right straight x=[0.205,0.415], z=[-0.36,+0.02]. Three low rounded ribs 0.002 m high across the right lane at z=0.21,0.25,0.29 with triangular profile half-length 0.015. Other terrain is decorative. The central island, harbor water and buildings keep clear of the road.

## Simulation boundary

Rust library at sim/Cargo.toml named wharfbuggy_sim, edition 2024, no dependency on a renderer. Expose public struct Drive with associated fn new() -> Self (T=1.6), fn benchmark() -> Self (T=1 for scripted comparisons), fn reset(&mut self), fn step(&mut self, throttle: f32, brake: f32, steer: f32), fn autopilot(&mut self) (advances one tick with a repeating closed-loop controller), fn pose(&self) -> Vec<f32>. step and autopilot each advance exactly 1/240 s. Signed throttle [-1,1], brake [0,1], steering [-1,1]. Provide these methods on wasm-bindgen class Drive with constructor new Drive() and static Drive.benchmark(), Wasm built from the same crate. No JS-native differences.

Pose layout as floats in order. [0..3] xyz, [3..7] quaternion xyzw, [7..11] four wheel local Y positions, [11..15] four spin angles, [15] front steering angle (positive right), [16] forward speed m/s, [17] total wheel load N, [18] max absolute tire slip, [19] count of wheels touching, [20] simulated seconds. Appended diagnostics allowed. The active cameras use world up and horizontal car forward normalized. Chase eye is chassis minus 0.36 × forward plus 0.17 Y. Aim at chassis plus 0.16 × forward plus 0.018 Y. Vertical FOV 50°, near 0.005, far 20. Inspection eye = chassis + (0.16,0.085,-0.19), aim at chassis. Fixed overview from (1.10,1.45,1.48) toward (0,0,0). No smoothing in matched captures.

The pose and the five-second telemetry exports use the driving clock. At T=1.6 a 240 Hz tick advances 1/384 s of reference motion. Multiply speed and angular velocity by T and load by T² to recover the reference values. The speed and load differ even with the same mass. The ¼ speed button slows playback independently.

The published JSON traces store one sample per tick in this order. Tick index, X, Z and center height in mm, signed speed in m/s, loaded wheel count, load in N, then FL, FR, RL, RR compression in mm. Values are rounded to three decimals. The exact comparison reads the full CSV before rounding.

## Visual data

A generated scene, assets/scene.json, is a JSON array of triangle meshes. Each item has exactly group (string), color (string #rrggbb), roughness (number), metallic (number), positions (flat number[] triples), normals (same), indices (number[], triangles CCW viewed externally). Static world group is world. Body group is body. Wheel groups fl fr rl rr have local origin at the wheel center. Spring groups sfl sfr srl srr have the same local origin as the wheel and extend upward, scale only Y by (0.013 - wheelLocalY) / 0.023, no spin or steer. Compose chassis pose with wheels at hardpoints then steer about Y and spin about X. Vertex coordinates are relative to the named parent. Author geometry with Bun strict TS, no runtime dependencies. Each scene module exports a synchronous function returning Mesh[] (world.ts exports world(), car.ts exports car()) and imports Mesh from ./types.

The light is a neutral sky fill and warm sunlight from (-0.6,1,0.45) with soft shadows. The renderer reads this mesh list directly, without glTF or another import step.
