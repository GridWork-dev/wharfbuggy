# Short loop: the net loft shortcut

Give the second lap a choice of jump and a quicker way past the last turn. Keep the familiar asphalt line, red bridge, ribs, lighthouse and original takeoff intact. The shortcut should reward slowing down enough to notice the planks and line up with the light through the shed. A flush cutting mat on the outside of the spawn straight gives the truck a home on the same bench.

## Driving line

Coordinates below are metres in the bench frame. Pairs give (x, z). The negative Z direction is straight ahead from spawn. Right steering is positive.

| Feature | Line and cues |
| --- | --- |
| Start and garage | Start at (−0.310, +0.510) facing −Z. The green cutting mat is left of the truck under the brass lamp. Park at (−0.504, +0.400), yaw zero, rest Y 0.024. The grid is 124 × 242 mm. Enter wide from the final bend, then ease right off the mat. |
| First lap | Keep the usual asphalt line. Original takeoff runs from Z +0.180 to +0.060, rising 26 mm. Turn right at the lighthouse and cross the red truss heading +Z. |
| Fork | Brake after the truss. Stay on the asphalt across the three yellow ribs, then turn **right early** at (+0.310, +0.425). Follow the broken enamel paint around the pines. Keep the usual wider arc for the stock lap. |
| Dock turn | Rear axle follows a 202 mm radius semicircle centred on (+0.108, +0.425), through (+0.108, +0.627) to (−0.094, +0.425). Nominal steering is 27.5° right for the 105 mm wheelbase. Unwind toward the life ring. |
| Net loft | Straight through at X −0.094, heading −Z. Walls run from Z +0.344 to +0.210. The jamb colliders leave X −0.175 to −0.013 open. Lowest crossbeam is 102 mm above the deck. Lamp fittings outside the lane drop to 81 mm. |
| Jump | Accelerate at the entrance. Keep straight across the green-edged slipway, X −0.182 to −0.006. The rise is linear from zero at Z +0.180 to 32 mm at +0.044. The lip has a vertical back. Land on the flush planks. |
| Merge | Start left near (−0.094, −0.140), pass through (−0.202, −0.360), then unwind right toward (−0.310, −0.580). Resume the stock pilot by Z −0.500. The lighthouse is on the inside of the next bend. |

The dry dock, mat and road use grip 1.18. The red bridge retains 0.87 between Z −0.360 and +0.020. Unpaved runoff retains 0.46. Wheel support stays analytical. Install the solid wedge, boundaries and scenery once with `track::install(&mut world, s)` inside the Stadium branch of `Drive::build`, alongside the stock wedge. Flat calibration fixtures stay independent.

## Camera and checks

The ordinary chase eye can see the roof instead of the truck. In the shortcut corridor, blend to a close, low chase ahead of the portal. Try eye Y 0.082, trailing 0.14 m on the centreline, aiming 0.095 m ahead at Y 0.034. Constrain the eye inside X [−0.160, −0.028] when crossing the roof footprint at Z [0.200, 0.355]. Keep it low until the **eye** clears the far eave, then restore normal chase. The mat lamp shade starts at Y 0.121 over (−0.527, +0.339). Frame the garage from the infield side. These are camera suggestions for visual testing.

The Rust shortcut test starts with the stock pilot, takes over near the bridge exit and uses only throttle, brake and steering. It pursues a point about 120 mm ahead of the rear axle, targets 0.98 m/s reference speed for the turn and 1.72 m/s from the portal through Z −0.030. Divide by 1.6 for the driving clock. With both clocks it checks chassis clearance, flight, four-wheel landing, rejoin and another stock lap. The mesh test checks the 165 × 86 mm body along the route, 95 mm overhead clearance, both tire lines and the garage pose. Run `bun test art/world.test.ts` and `cargo test --manifest-path sim/Cargo.toml --locked --release track::tests` from the project root.
