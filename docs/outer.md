# Breakwater Outer course

A second, much larger Breakwater course: a 22.71 m clockwise loop on a big sunlit
diorama table (8.9 m × 8.0 m) by the harbor. The short harbor remains selectable with the revised slipway landing.
All plan numbers are in **metres**.

## Files

- `art/outer-course.ts`: the plan, terrain height, grip, table edge and hazards, in metres.
- `art/outer.ts`: `outer(): Mesh[]` (static palette batches, 97,654 triangles in 41 batches including the club hall) and
  `line(): [number, number][]`, the closed racing line spaced 0.0499 m (455 points).
- `art/outer.test.ts`: checks the line, terrain continuity, hazard clearance, the triangle budget and finite values.
- `sim/src/outer.rs`: the Rust mirror: `START`, `install`, `sample`, `height`.

## Route (clockwise, infield on the right)

| # | Piece | Length | Surface (grip) |
|---|-------|--------|----------------|
| 0 | Start straight, spawn at (-3.44, 1.27), heading -Z, flat | 2.60 | asphalt 1.18 |
| 1 | Harbor sweeper, right R 1.0 | 1.57 | asphalt |
| 2 | Boardwalk | 1.00 | timber 1.02 |
| 3–4 | Gravel S, left then right, R 0.9 (50° each) | 1.57 | gravel 0.86 |
| 5 | Long-wave straight: two 1.0 m waves, 24 mm high | 2.40 | asphalt |
| 6 | Off-camber cobble washboard, right R 1.1: inside edge 30 mm high, 1.8 mm ripples every 80 mm | 1.73 | cobble 0.94 |
| 7 | Rise onto an 18 mm deck, a 40 mm roller (0.20 m up, 0.42 m smooth landing), deck back down | 3.40 | asphalt |
| 8–10 | Double apex: 45° R 0.8, a 0.9 m straight, 45° R 0.8 | 2.16 | asphalt |
| 11 | Short straight | 1.00 | asphalt |
| 12–13 | Chicane, right then left, R 0.85 (40° each) | 1.19 | asphalt |
| 14 | Lighthouse straight | 2.05 | asphalt |
| 15 | Slipway sweeper, right R 1.3, back onto the start straight | 2.04 | asphalt |

The road is 0.58 m wide, with painted curbs (red and ivory in corners) from 0.29 to 0.31 m.
Sand shoulders run to 0.43 m (grip 0.84). Beyond them is open turf (grip 0.66) all the way to the
table rail, at least 0.85 m from the centreline everywhere. The infield is open, so drivers can cut
the double apex, the chicane and the gravel S. The tightest radius is 0.80 m.

## Terrain contract

- `height(x, z)` is one continuous function of world X/Z. Every feature is ≥ 0, fades to exactly zero
  before its segment ends, and reaches zero 0.72 m from the centreline (smootherstep edges). So there
  are no steps, and the chassis never dips below the existing ground plane at y = 0.
- The shorter roller rise reaches a slope of about 0.31. Painted chevrons identify takeoff.
- `sample` returns the absolute wheel-centre height: `height + RADIUS` at the centre. With `swept` set,
  it takes the maximum of the tread circle over ±0.3, ±0.6 and ±0.85 R along the rolling direction and
  over the ±7 mm shoulders across it. The normal comes from a central difference (±4 mm), and grip comes
  from the nearest segment's surface.
- The shipping Wasm and TypeScript agree within 0.000001 m on 5,005 samples. Grip matches within 0.00001. Run `bun tools/outer-check.ts` after building the game. The same check drives 46 seconds of tour, tests manual steering, replays a recorded run, checks the in-page licences dialog, and verifies a mobile tour.

## Collision (`install`)

The raised wave, camber and roller use a shared Rapier triangle mesh 0.25 mm below the tire surface for chassis and roof impacts. Nineteen round cuboids approximate static scenery.

- six hull, wheelhouse and mast volumes on the two boats,
- four perimeter walls, 70 mm high, at x ∈ [-4.4, 4.5] and z ∈ [-4.0, 4.0];
- the four granite rims of the infield basin, 35 mm high;
- five landmarks: the net-loft workshop, the crane plinth, the crate stack, the skiff cradle, and the
  lighthouse outside the sea wall.

Every hazard footprint is more than 0.6 m from the centreline. Nothing stands over the road, so the
chase camera has a clear view. The tall pieces (the 0.5 m crane, with its jib over the infield basin,
and the 1.0 m lighthouse beyond the breakwater) stand at least 1 m from the road.

## Rendering notes

The road ribbon is sampled every 0.02 m, with 17 lateral bands out to ±0.70 m, at exactly `height`.
The turf grid uses 0.15 m cells and sits 3 mm lower, with the ripples left out, so the ribbon always
draws on top. The sea, the breakwater blocks and the table frame lie outside the walls. Shadows can use
`height` directly.
