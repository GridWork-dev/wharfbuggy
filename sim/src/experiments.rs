//! Offline calibration fixtures. Only built for tests and the bench example.
use super::*;
use std::{
    io::{self, Write},
    time::Instant,
};

fn flat() -> Config {
    Config {
        surface: Surface::Flat,
        ..Config::default()
    }
}

fn start(cfg: Config, p: Vector, yaw: f32, speed: f32, vertical: f32) -> Drive {
    let mut d = Drive::build(cfg);
    let car = &mut d.world.bodies[d.handle];
    let q = Rotation::from_rotation_y(yaw);
    car.set_translation(p * cfg.scale, true);
    car.set_rotation(q, true);
    car.set_linvel(
        (q * Vector::NEG_Z * speed + Vector::Y * vertical) * (cfg.scale / cfg.time),
        true,
    );
    for wheel in &mut d.wheels {
        wheel.rolling = speed;
    }
    d
}

fn position(d: &Drive) -> Vector {
    d.world.bodies[d.handle].translation() / d.config.scale
}

fn speed(d: &Drive) -> f32 {
    d.world.bodies[d.handle].linvel().length() * d.config.time / d.config.scale
}

// Equal-height, untorqued launch. A fully extended tire first touches at
// y = R - droop. Interpolate between the two COM poses straddling that root.
fn launch(cfg: Config) -> (f32, f32) {
    let angle = 20_f32.to_radians();
    let origin = Vector::Y * (RADIUS - DROOP);
    let mut d = start(cfg, origin, 0.0, 2.0 * angle.cos(), 2.0 * angle.sin());
    for tick in 0..cfg.hz * 2 {
        let before = position(&d);
        d.step(0.0, 0.0, 0.0);
        let after = position(&d);
        if after.y <= origin.y && before.y > origin.y {
            let t = (before.y - origin.y) / (before.y - after.y);
            return ((tick as f32 + t) / cfg.hz as f32, -before.lerp(after, t).z);
        }
        assert!(d.wheels.iter().all(|w| w.load == 0.0), "support in flight");
    }
    panic!("missed equal-height touchdown")
}

fn brake(cfg: Config, dx: f32, yaw: f32, v: f32) -> f32 {
    let initial = Vector::new(dx, cfg.rest_y(), 0.0);
    let mut d = start(cfg, initial, yaw, v, 0.0);
    let mut first = None;
    for _ in 0..cfg.hz * 2 {
        let before = position(&d);
        let previous = speed(&d);
        d.step(0.0, 1.0, 0.0);
        let next = speed(&d);
        if previous > 0.02 && next <= 0.02 && first.is_none() {
            let t = (previous - 0.02) / (previous - next);
            first = Some(before.lerp(position(&d), t).distance(initial));
        }
    }
    assert!(speed(&d) < 0.01, "brake never held");
    first.expect("did not stop")
}

// Phase the front axle over one tick. A single missed 0.6 mm strip matters
// even if a second axle later happens to see it.
fn seam(cfg: Config, height: f32, width: f32) -> (usize, f32) {
    let mut detections = 0;
    let mut max_load: f32 = 0.0;
    for phase in 0..10 {
        let z = HALF_BASE + (2.0 + phase as f32 * 0.1) * 2.0 / cfg.hz as f32 + 0.02;
        let mut d = start(
            Config {
                surface: Surface::Step { height, width },
                ..cfg
            },
            Vector::new(0.0, SPAWN.y, z),
            0.0,
            2.0,
            0.0,
        );
        let mut seen = false;
        for _ in 0..cfg.hz / 10 {
            d.step(0.0, 0.0, 0.0);
            seen |= d.wheels[0].load > 0.32;
            max_load = max_load.max(d.wheels[0].load);
            assert!(position(&d).is_finite() && position(&d).y > 0.009);
        }
        detections += usize::from(seen);
    }
    (detections, max_load)
}

fn stability(cfg: Config, seconds: u32) -> (f32, f32) {
    let mut d = Drive::build(cfg);
    let mut drift = 0.0_f32;
    let mut at_minute = 0.0;
    for i in 1..=seconds * cfg.hz {
        d.step(0.0, 0.0, 0.0);
        let delta = position(&d) - SPAWN;
        let horizontal = Vector::new(delta.x, 0.0, delta.z).length();
        drift = drift.max(horizontal);
        assert!(horizontal.is_finite() && delta.y.abs() < 0.0001);
        if i == 60 * cfg.hz {
            at_minute = drift;
        }
    }
    (at_minute, drift)
}

#[derive(Default, Debug)]
struct Laps {
    laps: usize,
    flights: usize,
    air_ticks: usize,
    centre: f32,
    corner: f32,
    peak_speed: f32,
    peak_load: f32,
    apex: f32,
}

fn laps(cfg: Config, seconds: u32) -> Laps {
    let mut d = Drive::build(cfg);
    let mut stats = Laps::default();
    let mut previous = SPAWN;
    let mut air = false;
    for _ in 0..cfg.hz * seconds {
        d.autopilot();
        let body = &d.world.bodies[d.handle];
        let p = position(&d);
        let q = *body.rotation();
        assert!(
            p.is_finite() && (q * Vector::Y).y > 0.85,
            "lost chassis at tick {}",
            d.tick
        );
        if p.z > 0.45 && p.x <= 0.0 && previous.x > 0.0 {
            stats.laps += 1;
        }
        previous = p;
        stats.centre = stats.centre.max(track::offset(p).abs());
        for x in [-0.043, 0.043] {
            for z in [-0.0825, 0.0825] {
                let corner = p + q * Vector::new(x, 0.0, z);
                stats.corner = stats.corner.max(track::offset(corner).abs());
            }
        }
        stats.peak_speed = stats.peak_speed.max(speed(&d) / cfg.time);
        stats.apex = stats.apex.max(p.y);
        let load = d.wheels.iter().map(|w| w.load).sum::<f32>();
        stats.peak_load = stats.peak_load.max(load / cfg.time.powi(2));
        if load == 0.0 {
            stats.flights += usize::from(!air);
            stats.air_ticks += 1;
        }
        air = load == 0.0;
    }
    stats
}

// Ten initial offsets paired across both sides of every tune comparison.
fn offsets(i: usize) -> (f32, f32, f32) {
    let x = |j| (j % 10) as f32 / 4.5 - 1.0;
    (
        x(i) * 0.002,
        x(3 * i) * 0.5_f32.to_radians(),
        1.0 + x(7 * i) * 0.01,
    )
}

mod handling;
mod harbor;

fn ramp_runs(cfg: Config) -> (usize, f32, usize) {
    let stats = handling::approaches(cfg);
    (stats.landed, stats.peak, stats.clean)
}

// One-axis-at-a-time changes. Positive differences are the expected effects.
fn tuning() -> [(f32, f32); 6] {
    let mut readings = [[0.0_f32; 10]; 6];
    for (i, (dx, yaw, v)) in (0..10).map(offsets).enumerate() {
        let drop = |cfg: Config| {
            let mut d = start(cfg, Vector::new(dx, 0.034, 0.0), yaw, 0.0, -0.1 * v);
            let mut rebound = 0.0_f32;
            let mut below = false;
            for _ in 0..HZ {
                d.step(0.0, 0.0, 0.0);
                let y = position(&d).y;
                below |= y < SPAWN.y;
                if below {
                    rebound = rebound.max(y - SPAWN.y);
                }
            }
            (position(&d).y, rebound)
        };
        let pull = |reduction| {
            let mut d = start(
                Config {
                    reduction,
                    ..flat()
                },
                Vector::new(dx, SPAWN.y, 0.0),
                yaw,
                0.2 * v,
                0.0,
            );
            for _ in 0..HZ / 10 {
                d.step(0.5, 0.0, 0.0);
            }
            let early = speed(&d);
            for _ in 0..4 * HZ {
                d.step(1.0, 0.0, 0.0);
            }
            (early, speed(&d))
        };
        let baseline = drop(flat());
        let tall = pull(6.0);
        let short = pull(10.0);
        readings[0][i] = 1000.0
            * (brake(
                Config {
                    compound: 0.8,
                    ..flat()
                },
                dx,
                yaw,
                2.0 * v,
            ) - brake(flat(), dx, yaw, 2.0 * v));
        readings[1][i] = 1000.0
            * (drop(Config {
                spring: 1.25 * flat().spring,
                ..flat()
            })
            .0 - baseline.0);
        readings[2][i] = 1000.0
            * (drop(Config {
                damping: 1.5,
                ..flat()
            })
            .1 - baseline.1);
        readings[3][i] = 1000.0
            * (drop(Config {
                ride: 0.002,
                ..flat()
            })
            .0 - baseline.0);
        readings[4][i] = short.0 - tall.0;
        readings[5][i] = tall.1 - short.1;
    }
    readings.map(|values| {
        let mean = values.iter().sum::<f32>() / 10.0;
        let sigma = (values.iter().map(|x| (x - mean).powi(2)).sum::<f32>() / 9.0).sqrt();
        (mean, sigma)
    })
}

fn hash(bytes: impl IntoIterator<Item = u8>) -> u64 {
    bytes.into_iter().fold(0xcbf29ce484222325, |h, b| {
        (h ^ u64::from(b)).wrapping_mul(0x100000001b3)
    })
}

fn telemetry(d: &Drive) -> Vec<f32> {
    let mut state = d.pose();
    let car = &d.world.bodies[d.handle];
    state.extend((car.linvel() / d.config.scale).to_array());
    state.extend(car.angvel().to_array());
    for w in d.wheels {
        state.extend([
            w.load / d.config.time.powi(2),
            w.slip,
            w.rolling / (RADIUS * d.config.time),
            w.saturation,
        ]);
    }
    state
}

// Record the driver once. Replays call the manual path with the same inputs.
// Digest all published and tire/velocity fields every simulated second.
fn replay(cfg: Config, mut trace: impl Write) -> io::Result<Vec<u64>> {
    let mut source = Drive::build(cfg);
    let mut history = Vec::new();
    let mut hashes = Vec::new();
    write!(
        trace,
        "tick,throttle,brake,steer,x,y,z,qx,qy,qz,qw,yfl,yfr,yrl,yrr,spinfl,spinfr,spinrl,spinrr,angle,speed,load,slip,contacts,seconds,vx,vy,vz,wx,wy,wz"
    )?;
    for wheel in ["fl", "fr", "rl", "rr"] {
        write!(
            trace,
            ",load_{wheel},slip_{wheel},omega_{wheel},usage_{wheel}"
        )?;
    }
    writeln!(trace, ",event")?;
    let mut air = false;
    for tick in 1..=cfg.hz * 5 {
        let input = source.driver();
        history.push(input);
        source.advance(input);
        let state = telemetry(&source);
        if tick % cfg.hz == 0 {
            hashes.push(hash(state.iter().flat_map(|x| x.to_le_bytes())));
        }
        write!(
            trace,
            "{tick},{},{},{}",
            input.throttle, input.brake, input.steer
        )?;
        for &value in &state {
            write!(trace, ",{value}")?;
        }
        let next = state[19] == 0.0;
        let event = match (air, next) {
            (false, true) => "lift",
            (true, false) => "touch",
            _ => "",
        };
        writeln!(trace, ",{event}")?;
        air = next;
    }
    trace.flush()?;
    for run in 1..=10 {
        let mut d = Drive::build(cfg);
        for &input in &history {
            d.advance(input);
            if d.tick.is_multiple_of(cfg.hz as u64) {
                let index = (d.tick / u64::from(cfg.hz)) as usize - 1;
                let state = telemetry(&d);
                assert_eq!(
                    hash(state.iter().flat_map(|x| x.to_le_bytes())),
                    hashes[index],
                    "replay {run} diverged at tick {}",
                    d.tick
                );
            }
        }
    }
    Ok(hashes)
}

fn timing() -> (f64, f64) {
    let mut d = Drive::benchmark();
    for _ in 0..HZ * 3 {
        d.autopilot();
    }
    let mut ticks = Vec::with_capacity(24000);
    let mut frames = Vec::with_capacity(6000);
    for _ in 0..6000 {
        let frame = Instant::now();
        for _ in 0..4 {
            let start = Instant::now();
            d.autopilot();
            ticks.push(start.elapsed().as_secs_f64() * 1e6);
        }
        frames.push(frame.elapsed().as_secs_f64() * 1e6);
    }
    ticks.sort_by(f64::total_cmp);
    frames.sort_by(f64::total_cmp);
    (
        ticks[ticks.len() * 99 / 100 - 1],
        frames[frames.len() * 95 / 100 - 1],
    )
}

pub fn run() -> io::Result<()> {
    if std::env::args().nth(1).as_deref() == Some("harbor") {
        return harbor::report();
    }
    if std::env::args().nth(1).as_deref() == Some("handling") {
        return handling::report();
    }
    if std::env::args().nth(1).as_deref() == Some("recovery") {
        return handling::recovery_report();
    }
    let params = Drive::benchmark().world.integration_parameters;
    println!(
        "{} {} track {:016x} core {:016x} fixed offsets, no RNG",
        env!("CARGO_PKG_NAME"),
        env!("CARGO_PKG_VERSION"),
        hash(include_bytes!("track.rs").iter().copied()),
        hash(
            concat!(
                include_str!("lib.rs"),
                include_str!("wheel.rs"),
                include_str!("pilot.rs"),
                include_str!("experiments.rs"),
                include_str!("experiments/handling.rs"),
                include_str!("../Cargo.lock")
            )
            .bytes()
        )
    );
    println!(
        "physical error/prediction/recycle mm = {:.3}/{:.3}/{:.3}",
        params.allowed_linear_error() * 1000.0,
        params.prediction_distance() * 1000.0,
        params.contact_recycle_distance() * 1000.0
    );
    std::fs::create_dir_all("target")?;
    for time in [1.0, 1.6] {
        for scale in [1.0, 24.0] {
            for hz in [120, 240, 480] {
                let cfg = Config {
                    time,
                    scale,
                    hz,
                    ..flat()
                };
                let (flight, range) = launch(cfg);
                let distance = brake(cfg, 0.0, 0.0, 2.0);
                println!(
                    "T={time} S={scale} {hz} Hz flight {:.3} ms range {:.3} mm brake {:.3} mm",
                    flight * 1000.0,
                    range * 1000.0,
                    distance * 1000.0
                );
            }
        }
        let cfg = Config {
            time,
            ..Config::default()
        };
        println!("T={time} 120s {:?}", laps(cfg, 120));
        let name = format!("target/run-{time}.csv");
        let trace = io::BufWriter::new(std::fs::File::create(&name)?);
        println!("10 replays {name} 1s hashes {:x?}", replay(cfg, trace)?);
        for swept in [false, true] {
            println!(
                "swept={swept} ramp (settled/100, peak N, all corners in lane/100) {:?}",
                ramp_runs(Config { swept, ..cfg })
            );
        }
        println!(
            "recycling off ramp {:?}",
            ramp_runs(Config {
                recycling: false,
                ..cfg
            })
        );
        println!("idle 60/600s max m {:?}", stability(cfg, 600));
    }
    for swept in [false, true] {
        let control = seam(Config { swept, ..flat() }, 0.0, 0.0006);
        assert_eq!(control.0, 0, "false contact on flat ground");
        println!("swept={swept} flat control (seen/10, peak N) {control:?}");
        for height in [0.001, 0.003, 0.005] {
            let cfg = Config { swept, ..flat() };
            println!(
                "swept={swept} height={height} (seen/10, peak N) seam {:?} step {:?}",
                seam(cfg, height, 0.0006),
                seam(cfg, height, 0.2)
            );
        }
    }
    for (name, (mean, sigma)) in [
        "compound brake mm",
        "spring lift mm",
        "rebound reduction mm",
        "ride lift mm",
        "short pull m/s",
        "tall top m/s",
    ]
    .into_iter()
    .zip(tuning())
    {
        println!("{name}: mean {mean:.5} sigma {sigma:.5}");
    }
    println!("native us (p99 tick, p95 four ticks) {:?}", timing());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mat_drop_compresses_and_settles_without_bottoming_the_chassis() {
        let mut car = Drive::new();
        car.drop_on_mat();
        assert_eq!(car.pose()[19], 0.);
        assert!((car.pose()[1] - 0.055).abs() < 1e-5);
        let mut max_stroke = 0.0f32;
        for _ in 0..240 {
            car.step(0., 0., 0.);
            max_stroke = max_stroke.max(car.pose()[7] + 0.013);
            assert!(
                !car.world
                    .narrow_phase
                    .contact_pairs()
                    .any(|pair| pair.has_any_active_contact())
            );
        }
        assert!(max_stroke > 0.008);
        assert_eq!(car.pose()[19], 4.);
        assert!((car.pose()[1] - car.config.rest_y()).abs() < 0.0001);
    }

    #[test]
    fn pose_reset_and_manual_controls() {
        for mut d in [Drive::benchmark(), Drive::new()] {
            let rest = d.pose();
            assert_eq!(rest.len(), 21);
            assert_eq!(&rest[..7], &[-0.31, 0.024, 0.51, 0.0, 0.0, 0.0, 1.0]);
            assert_eq!(&rest[7..11], &[-0.010; 4]);
            assert_eq!(rest[19], 4.0);
            d.step(f32::NAN, f32::INFINITY, f32::NEG_INFINITY);
            assert!(d.pose().iter().all(|x| x.is_finite()));
            // Check actuator response before the new inner wall can stop the truck.
            for _ in 0..40 {
                d.step(1.0, 0.0, 1.0);
            }
            let p = d.pose();
            assert!(p[0] > SPAWN.x + 0.01 && p[4] < 0.0 && p[16] > 0.4, "{p:?}");
            assert!((p[15] - LOCK).abs() < 1e-5 && p[11] > 0.0 && p[20] == 41.0 / 240.0);
            d.reset();
            assert_eq!(d.pose(), rest);
            for _ in 0..40 {
                d.step(-1.0, 0.0, 0.0);
            }
            assert!(d.pose()[16] < -0.35 && d.pose()[11] < 0.0);
        }
    }

    #[test]
    fn full_lock_hits_the_quay_and_reset_recovers() {
        let mut d = Drive::benchmark();
        let mut hit = false;
        for _ in 0..120 {
            d.step(1., 0., 1.);
            hit |= d
                .world
                .narrow_phase
                .contact_pairs()
                .any(|pair| pair.has_any_active_contact());
            assert!(position(&d).is_finite());
        }
        assert!(hit);
        d.reset();
        assert_eq!(d.pose(), Drive::benchmark().pose());
    }

    #[test]
    fn laps_keep_all_four_corners_inside_the_road() {
        for time in [1.0, 1.6] {
            let stats = laps(
                Config {
                    time,
                    ..Config::default()
                },
                60,
            );
            assert!(
                stats.laps >= (18.0 / time) as usize && stats.flights >= stats.laps,
                "{stats:?}"
            );
            assert!(
                stats.air_ticks >= 6 * stats.laps && stats.apex > 0.050,
                "{stats:?}"
            );
            assert!(
                stats.corner < track::ROAD && stats.centre < 0.030,
                "{stats:?}"
            );
            assert!(stats.peak_speed * time > 2.0 && stats.peak_load * time.powi(2) > 2.0);
        }
    }

    #[test]
    fn rest_and_drop_settle_on_four_springs() {
        assert!(stability(Config::default(), 60).0 < 0.001);
        let mut d = start(flat(), Vector::Y * 0.055, 0.0, 0.0, 0.0);
        let mut compressed = false;
        for _ in 0..HZ {
            d.step(0.0, 0.0, 0.0);
            let p = d.pose();
            compressed |= p[7] > -0.006 && p[17] > 2.0;
            assert!(
                d.wheels
                    .iter()
                    .all(|w| w.load >= 0.0 && w.saturation <= 1.0)
            );
        }
        assert!(compressed);
        assert!((position(&d).y - SPAWN.y).abs() < 0.00005);
        assert!((d.pose()[17] - MASS * G).abs() < 0.001);
    }

    #[test]
    fn airborne_drive_does_not_move_chassis() {
        let mut coast = start(flat(), Vector::Y * 0.4, 0.0, 0.4, 0.0);
        let mut powered = start(flat(), Vector::Y * 0.4, 0.0, 0.4, 0.0);
        for _ in 0..48 {
            coast.step(0.0, 0.0, 0.0);
            powered.step(1.0, 0.0, 1.0);
            let p = powered.pose();
            assert_eq!(&coast.pose()[..11], &p[..11]);
            assert_eq!((p[17], p[19]), (0.0, 0.0));
            assert!(p[11] > coast.pose()[11]);
            let pilot = powered.driver();
            assert_eq!((pilot.throttle, pilot.brake), (0.0, 0.0));
        }
    }

    #[test]
    fn support_covers_tread_and_thin_steps() {
        for swept in [false, true] {
            assert_eq!(seam(Config { swept, ..flat() }, 0.0, 0.0006).0, 0);
        }
        let edge = Vector::new(-0.212, 0.0, 0.1);
        assert!(
            Surface::Stadium { harbor: false }
                .sample(edge, Vector::X, true)
                .y
                > 0.025
        );
        assert_eq!(
            Surface::Stadium { harbor: false }
                .sample(edge, Vector::X, false)
                .y,
            RADIUS
        );
        for height in [0.001, 0.003, 0.005] {
            assert_eq!(seam(flat(), height, 0.0006).0, 10);
            assert!(
                seam(
                    Config {
                        swept: false,
                        ..flat()
                    },
                    height,
                    0.0006
                )
                .0 < 5
            );
            assert_eq!(seam(flat(), height, 0.20).0, 10);
        }
    }

    #[test]
    fn matched_range_and_braking_converge() {
        let exact = 4.0 * 40_f32.to_radians().sin() / G;
        for time in [1.0, 1.6] {
            let mut base = None;
            for scale in [1.0, 24.0] {
                let cfg = Config {
                    time,
                    scale,
                    ..flat()
                };
                let fine = Config { hz: 480, ..cfg };
                let range = launch(cfg).1;
                let stop = brake(cfg, 0.0, 0.0, 2.0);
                assert!((range / exact - 1.0).abs() < 0.02);
                assert!((range / launch(fine).1 - 1.0).abs() < 0.02);
                assert!((0.15..0.25).contains(&stop));
                assert!((stop / brake(fine, 0.0, 0.0, 2.0) - 1.0).abs() < 0.02);
                let (r, b) = *base.get_or_insert((range, stop));
                assert!((range - r).abs() < 0.0001 && (stop - b).abs() < 0.0001);
            }
        }
    }

    #[test]
    fn oblique_ramp_landings() {
        for time in [1.0, 1.6] {
            for swept in [true, false] {
                let (settled, _, within) = ramp_runs(Config {
                    time,
                    swept,
                    ..Config::default()
                });
                assert_eq!(settled, 100);
                // Golden counts for the fixed control sequence. A change needs a fresh trace.
                let expected = match (swept, time == 1.0) {
                    (true, _) => 100,
                    (false, true) => 98,
                    // Non-shipping single-point rays lose one offset with delayed
                    // tread shear. Swept contact still has to hold all 100.
                    (false, false) => 99,
                };
                assert_eq!(within, expected, "swept={swept}, time={time}");
            }
        }
    }

    #[test]
    fn mechanical_changes_above_scatter() {
        for (mean, sigma) in tuning() {
            assert!(
                mean > (3.0 * sigma).max(0.001),
                "effect {mean} sigma {sigma}"
            );
        }
    }

    #[test]
    fn replay_checkpoints_match() {
        for time in [1.0, 1.6] {
            let hashes = replay(
                Config {
                    time,
                    ..Config::default()
                },
                io::sink(),
            )
            .unwrap();
            assert_eq!(hashes.len(), 5);
            assert!(hashes.windows(2).all(|p| p[0] != p[1]));
        }
    }
}
