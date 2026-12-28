# Wharfbuggy sound

Procedural RC audio for the browser build. The [interface contract](interface.md) and the 240 Hz pose drive it. It uses no recordings, remote assets, paid services, AudioWorklet or GPU work.

## What and why

The car is 165 mm long, has 4WD and an 8:1 drivetrain, and its motor runs free at 2,000 rad/s. It should sound like that object on a workshop bench by a harbor: a shrill can motor and gear whine, small rubber tires, hollow deck boards and plastic clacks. A big car's engine scaled down would sound wrong. Every voice follows a quantity from the simulation, so the sound responds to what the car actually does. The page CSP (`script-src 'unsafe-inline'`) blocks worklet modules, so the graph uses native nodes only: oscillators with `PeriodicWave` harmonic recipes, biquads, noise loops and one-shot buffers. Code synthesizes every buffer at startup.

| Voice | Driven by | Character |
| --- | --- | --- |
| Motor shaft tone | Motor rad/s (spin-derived or `details[8]`), effort | Mellow harmonics at light load crossfade to the loaded wave. That wave has the commutation ripple every 6th harmonic (3 slots, 2 brushes). Its pitch wobbles slightly at 6.7 Hz. |
| Brushes | Effort × current (high at low speed) | Band noise amplitude-modulated at 6 × shaft Hz |
| Gear mesh | 12 × shaft Hz (12T pinion on a 48T spur) and 2.25 × shaft (9:18 bevel diff) | Near-sinusoidal whine with wheel-eccentricity sidebands. An overrun flank tone at 2 × mesh sounds while coasting and braking. |
| ESC PWM | Partial throttle, drag brake | A faint fixed 1.65 kHz whine that only plays when you pass throttle. |
| Rolling | Per-wheel surface and load, speed | Road hiss, a thin carcass thump, gravel grains whose density rises with speed off the road, and three deck resonances on wood |
| Squeal / scrub | Per-wheel slip × load, plus lateral demand against grip (road 1.18, bridge 0.87, off 0.46) | Narrow resonances on noise with natural warble, panned left and right. Off the road you hear grit spray instead. |
| Bridge boards | Each wheel's contact crossing a 19 mm seam (`z = -0.36 + 0.019 i`) | A modal knock (free-beam overtones 1 : 2.76 : 5.40 : 8.93). The species follows the art's oak, maple, oak, cherry board order. |
| Rumble ribs | Wheel crossing z = 0.21, 0.25, 0.29 in the right lane | A short low thunk |
| Servo | Steering angle rate | A geared buzz while the angle moves, and a tick at the 32° end stop |
| Suspension | Wheel travel velocity | Low thump and small-parts rattle. A landing gives one whole-car thud plus four wheel taps, scaled by air time and compression rate. The bump stop above 8.2 mm clacks. Top-out makes a tiny tick. |
| Impact | `details[9]` wall force, or a deceleration no brake explains | Shell modes and a thump |
| Ambience | Its own clock | Workshop room tone, a 120/180 Hz mains hum, harbor wash on two slow swells and an occasional water lap, around -40 dBFS RMS. |

The mechanical voices share one shell filter with peaks at 860, 1,930 and 3,400 Hz plus an 85 Hz high-pass, so they sound like one plastic tub. A gentle compressor guards the master.

Slow motion is physical: at ¼ speed every car pitch and impulse plays at ¼ rate, like a slowed recording, while the ambience stays at normal speed. Seam knocks follow the simulation clock with one smoothed frame of delay, so they stay periodic despite frame jitter.

## API

```ts
import { makeSound, type SoundMechanics } from "./sound";

makeSound(): Sound<AudioContext>                      // unchanged call
makeSound<C extends BaseAudioContext>(options: {
  context?: C; destination?: AudioNode;
  timeScale?: number;   // driving clock T: 1.6 for new Drive(), 1 for Drive.benchmark()
  volume?: number;      // 0..1, default 0.8
  ambience?: number;    // 0..1, default 1
  seed?: number;
}): Sound<C>

interface Sound<C> {
  readonly ac: C;
  update(pose: ArrayLike<number>, mechanics?: SoundMechanics): void;
  start(): Promise<void>;          // resume and unlock inside a user gesture
  reset(): void;                   // forget history, duck 90 ms
  pause(paused: boolean): void;    // garage: car fades, ambience dips
  setRate(rate: number | undefined): void;  // sticky playback rate; undefined infers it
  setVolume(volume: number): void;
  setAmbience(level: number): void;
  readonly frame: Readonly<SoundFrame>;     // latest analysis, for telemetry and tests
  dispose(): Promise<void>;
}

interface SoundMechanics {          // every field optional
  details?: ArrayLike<number>;      // [0..4] wheel load N, [4..8] slip ratio, [8] motor RPM, optional [9] wall N
  throttle?: number;                // [-1, 1]
  brake?: number;                   // [0, 1]
  steer?: number;                   // [-1, 1], used only if the pose lacks [15]
  dt?: number;                      // wall seconds since the previous update
  rate?: number;                    // 0.25 for the quarter-speed button
  paused?: boolean;
}
```

`update(pose)` alone remains fully supported, and web/main.ts compiles unchanged. Without `details`, the model infers wheel loads from suspension compression and slip from pose `[18]`. It infers motor speed from unwrapped wheel spin (its unwrap stays correct past π rad per frame) and effort from motor acceleration. Without `rate`, it infers playback rate from simulated seconds per wall second and snaps to 1 or ¼. A reset is detected when simulated time runs backwards or the car jumps more than 12 cm. If updates stop for 0.3 s, the car fades out instead of holding its last tone.

Fuller integration in web/main.ts:

```ts
el("sound").onclick = async () => {
  if (!sound) { sound = makeSound(); await sound.start(); }
  else if (sound.ac.state === "running") await sound.ac.suspend();
  else await sound.start();
  sync();
};
// reset(): add sound?.reset();
// garage or menu: sound?.pause(true) / sound?.pause(false)
// in frame():
if (sound?.ac.state === "running")
  sound.update(current, {
    details: drive.details?.(),          // when the sim exposes it
    throttle: auto ? undefined : throttle,
    brake: auto ? undefined : brakeValue,
    dt: dt / 1000,
    rate: slow ? 0.25 : 1,
  });
```

## Evidence

`bun test web/sound.test.ts` runs 22 tests, all passing. They cover track mapping, motor pitch at 4 rad per frame, the `details[8]` override, one knock per seam per wheel, ribs, landing scale, rate inference, reset detection, squeal versus scrub, the servo end stop, wall and crash impacts, gear lash, pause and hostile input. The full graph runs against a recording mock context that throws on any non-finite automation value.

`bun tools/sound-check.ts` renders 16 scenarios through an `OfflineAudioContext` in headless Chrome launched with `--disable-gpu`, and analyses them in Bun. The scenarios include the recorded benchmark lap from `sim/measurements/trace-1.6.json` through the pose-only path. Paired renders isolate one cause each. All 31 checks pass, and rendering takes about 3 s. It writes WAVs and `summary.json` to `captures/sound/`, which git ignores.

| Check | Result |
| --- | --- |
| Gear mesh follows RPM through a 0 → 3.2 m/s launch | Within 1% at 0.6, 1.2, 2.0 and 2.8 s, at 21–31 dB above the band median. The expected value is taken 55 ms earlier to allow for pose age, motor inertia and the glide. |
| Quarter speed | Mesh 2,183 → 545 Hz (ratio 0.250). The full-speed mesh band falls 24.9 dB. |
| Full throttle against light throttle at equal speed | Centroid 1,337 → 1,496 Hz; 2.5–7 kHz +5.9 dB |
| Lifting off at speed | Brush band -9 dB, level -3.7 dB |
| Slip 0 → 0.8 | 1.8–6 kHz +18.6 dB, below 400 Hz unchanged |
| Bridge at 0.95 m/s | 76 knocks; envelope autocorrelation 0.34 at the 20.0 ms seam period, against -0.13 off-period |
| Landing | Peak -3.1 dBFS over rolling RMS -17.0 dBFS |
| Pause, stopped updates, still car | -180, -91 and -180 dBFS |
| Ambience | -39.6 dBFS RMS, peak -25.2 dBFS |
| Every render | Finite. Peak at most -2.8 dBFS. |

A mutation pass broke each guard in turn: spin unwrap, seam emission, sim-clock event timing, the dead-man fade, slow-motion pitch, pause muting and squeal level. At least one test or check failed every time. The first pass of the quarter-speed check missed its mutation because motor harmonic 3 coincides with mesh/4. It now also requires the full-speed mesh band to empty.

## Caveats

- No human listening pass yet. The checks measure behavior, not taste. Audition captures/sound/lap-ambience.wav, sweep.wav, bridge.wav and slip.wav, then tune the gains in `update()` in web/sound.ts.
- `details` uses `[9]` as an optional wall contact force (N) and `[8]` as motor RPM on the driving clock.
- Lateral squeal compares v × yaw rate × T² with g. If `timeScale` is wrong, cornering squeal starts at the wrong speed.
- The measurements above come from Chrome's offline renderer only. In Chrome, Firefox and WebKit the page also starts with sound switched on, without errors, but nobody has measured playback, CPU cost or delay there.
