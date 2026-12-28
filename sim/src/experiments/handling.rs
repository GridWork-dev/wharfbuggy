//! Repeatable headless handling measurements. No controller in these runs.
use super::*;

const MS: f32 = 1000.0 / HZ as f32;

#[derive(Default)]
pub(super) struct Approaches {
    pub landed: usize,
    pub clean: usize,
    pub peak: f32,
    pub at_distance: usize,
    sum_air_ticks: u32,
    sum_recovery_ticks: u32,
    max_corner: f32,
    max_compression: f32,
    distance: f32,
    misses: Vec<usize>,
}

fn corner(d: &Drive) -> f32 {
    let q = *d.world.bodies[d.handle].rotation();
    let mut worst = 0.0_f32;
    for x in [-0.043, 0.043] {
        for z in [-0.0825, 0.0825] {
            let p = position(d) + q * Vector::new(x, 0.0, z);
            worst = worst.max(track::offset(p).abs());
        }
    }
    worst
}

// Pilot fixture. Preserve even the fixed starting height and truncated tick
// count. For non-stock springs/ride the suspension settles on the approach.
pub(super) fn approaches(cfg: Config) -> Approaches {
    // Reproduce the pilot's open road. No new walls can change lane retention.
    let cfg = Config {
        surface: Surface::Stadium { harbor: false },
        ..cfg
    };
    let mut stats = Approaches::default();
    for i in 0..100 {
        let (dx, _, v) = offsets(i % 10);
        let yaw = [0.0_f32, -1.0, 1.0, -2.0, 2.0, -3.0, 3.0, -4.0, 4.0, 0.5][i / 10];
        let mut d = start(
            cfg,
            Vector::new(-0.31 + dx, SPAWN.y, 0.36),
            yaw.to_radians(),
            1.96 * v,
            0.0,
        );
        let mut airborne = 0;
        let mut longest = 0;
        let mut touch = None;
        let mut all_down = 0;
        let mut worst = 0.0_f32;
        let mut fixed = 0.0_f32;
        let mut previous_z = 0.36;
        let mut previous_corner = 0.0;
        // Also compare the same distance. Interpolate the boundary crossing
        // so later ticks on the faster car cannot inflate its worst error.
        let mut measure = |d: &Drive| {
            let z = position(d).z;
            let sample = corner(d);
            if previous_z > -0.44 {
                let t = if z <= -0.44 {
                    (previous_z + 0.44) / (previous_z - z)
                } else {
                    1.0
                };
                fixed = fixed.max(previous_corner + t * (sample - previous_corner));
            }
            previous_z = z;
            previous_corner = sample;
            sample
        };
        let ticks = (0.43 * cfg.hz as f32 * cfg.time) as u32;
        for tick in 0..ticks {
            d.step(0.09, 0.0, 0.0);
            let p = position(&d);
            let q = *d.world.bodies[d.handle].rotation();
            let load = d.wheels.iter().map(|w| w.load).sum::<f32>();
            stats.peak = stats.peak.max(load / cfg.time.powi(2));
            assert!(
                p.is_finite() && p.y > 0.012 && p.y < 0.08 && speed(&d) < 3.0,
                "ramp {i}: {p:?}"
            );
            assert!(
                (q * Vector::Y).y > 0.85 && load < 15.0,
                "ramp {i}: unstable landing"
            );
            worst = worst.max(measure(&d));
            if load == 0.0 && p.y > 0.037 {
                airborne += 1;
                longest = longest.max(airborne);
            } else {
                airborne = 0;
            }
            if longest >= 4 && load > 0.0 {
                touch.get_or_insert(tick);
                for w in d.wheels {
                    stats.max_compression = stats.max_compression.max(w.y - DROOP + cfg.ride);
                }
            }
            if longest >= 4 && p.z < -0.1 && d.wheels.iter().all(|w| w.load > 0.0) {
                all_down += 1;
            } else {
                all_down = 0;
            }
        }
        let settled = all_down >= 10 && position(&d).z < -0.25;
        stats.landed += usize::from(settled);
        stats.clean += usize::from(settled && worst <= track::ROAD);
        if worst > track::ROAD {
            stats.misses.push(i);
        }
        stats.max_corner = stats.max_corner.max(worst);
        stats.sum_air_ticks += longest;
        if let Some(tick) = touch {
            stats.sum_recovery_ticks += ticks - all_down - tick;
        }
        stats.distance += 0.36 - position(&d).z;
        for _ in 0..HZ {
            if position(&d).z <= -0.44 {
                break;
            }
            d.step(0.09, 0.0, 0.0);
            measure(&d);
        }
        assert!(position(&d).z <= -0.44);
        stats.at_distance += usize::from(settled && fixed <= track::ROAD);
    }
    stats
}

#[derive(Default)]
struct DropTest {
    rest_y: f32,
    compression: f32,
    bounce: f32,
    settle_ms: f32,
}

fn drop_test(cfg: Config) -> DropTest {
    let mut d = start(cfg, Vector::Y * 0.055, 0.0, 0.0, 0.0);
    let mut stats = DropTest::default();
    let mut touch = None;
    let mut below = false;
    for tick in 0..HZ {
        d.step(0.0, 0.0, 0.0);
        if d.wheels[0].load > 0.0 {
            touch.get_or_insert(tick);
        }
        if let Some(first) = touch {
            let delta = position(&d).y - cfg.rest_y();
            for wheel in d.wheels {
                stats.compression = stats.compression.max(wheel.y - DROOP + cfg.ride);
            }
            below |= delta < 0.0;
            if below {
                stats.bounce = stats.bounce.max(delta);
            }
            if delta.abs() > 0.00025 || d.world.bodies[d.handle].linvel().y.abs() > 0.01 {
                stats.settle_ms = (tick - first + 1) as f32 * MS;
            }
        }
    }
    stats.rest_y = position(&d).y;
    assert!(below && stats.settle_ms < 800.0);
    stats
}

#[derive(Default)]
struct Response {
    lock_ms: f32,
    yaw_deg: f32,
    outer: f32,
    rear: f32,
    front: f32,
    pull: f32,
    top: f32,
}

fn response(cfg: Config) -> Response {
    let spawn = |v| start(cfg, Vector::Y * cfg.rest_y(), 0.0, v, 0.0);
    let mut turn = spawn(1.2);
    let mut pull = spawn(0.2);
    let mut stop = spawn(2.0);
    let mut r = Response::default();
    let share = |d: &Drive, a: usize, b: usize| {
        (d.wheels[a].load + d.wheels[b].load) / d.wheels.iter().map(|w| w.load).sum::<f32>()
    };
    for tick in 1..=HZ / 10 {
        turn.step(0.0, 0.0, 1.0);
        pull.step(0.5, 0.0, 0.0);
        stop.step(0.0, 1.0, 0.0);
        if r.lock_ms == 0.0 && turn.steering == LOCK {
            r.lock_ms = tick as f32 * MS;
        }
        r.outer = r.outer.max(share(&turn, 0, 2));
        r.rear = r.rear.max(share(&pull, 2, 3));
        r.front = r.front.max(share(&stop, 0, 1));
    }
    let forward = *turn.world.bodies[turn.handle].rotation() * Vector::NEG_Z;
    r.yaw_deg = forward.x.atan2(-forward.z).to_degrees();
    r.pull = speed(&pull) / cfg.time;
    for _ in 0..4 * HZ {
        pull.step(1.0, 0.0, 0.0);
    }
    r.top = speed(&pull) / cfg.time;
    r
}

fn recorded_inputs() -> Vec<Input> {
    let samples: Vec<_> = include_str!("../../measurements/pilot-inputs.csv")
        .lines()
        .skip(1)
        .enumerate()
        .map(|(i, line)| {
            let mut fields = line.split(',');
            assert_eq!(fields.next().unwrap().parse::<usize>().unwrap(), i);
            let mut field = || fields.next().unwrap().parse::<f32>().unwrap();
            Input::new(field(), field(), field())
        })
        .collect();
    assert_eq!(samples.len(), 1200);
    samples
}

fn recorded(cfg: Config, yaw: f32, inputs: &[Input]) -> (f32, f32, f32) {
    // Reproduce the pilot's open road. No new walls can change lane retention.
    let cfg = Config {
        surface: Surface::Stadium { harbor: false },
        ..cfg
    };
    let mut d = start(cfg, SPAWN, yaw.to_radians(), 0.0, 0.0);
    let mut worst = 0.0_f32;
    let mut air = 0;
    for input in inputs {
        d.step(input.throttle, input.brake, input.steer);
        worst = worst.max(corner(&d));
        air += usize::from(d.wheels.iter().all(|w| w.load == 0.0));
    }
    (worst * 1000.0, air as f32 * MS, position(&d).z * 1000.0)
}

pub(super) fn variants() -> Vec<(&'static str, Config)> {
    let mut configs = vec![("stock", Drive::new().config)];
    for (name, [tires, springs, damping, ride, gearing]) in [
        ("firm", [1.25, 1.25, 0.75, 2.0, 1.25]),
        ("soft", [0.75, 0.75, 0.75, -2.0, 0.75]),
        ("tires_low", [0.75, 1.0, 1.0, 0.0, 1.0]),
        ("tires_high", [1.25, 1.0, 1.0, 0.0, 1.0]),
        ("springs_low", [1.0, 0.75, 1.0, 0.0, 1.0]),
        ("springs_high", [1.0, 1.25, 1.0, 0.0, 1.0]),
        ("damping_low", [1.0, 1.0, 0.75, 0.0, 1.0]),
        ("damping_high", [1.0, 1.0, 1.25, 0.0, 1.0]),
        ("ride_low", [1.0, 1.0, 1.0, -2.0, 1.0]),
        ("ride_high", [1.0, 1.0, 1.0, 2.0, 1.0]),
        ("gearing_low", [1.0, 1.0, 1.0, 0.0, 0.75]),
        ("gearing_high", [1.0, 1.0, 1.0, 0.0, 1.25]),
    ] {
        let mut d = Drive::new();
        d.tune(tires, springs, damping, ride, gearing);
        configs.push((name, d.config));
    }
    configs
}

pub(super) fn report() -> io::Result<()> {
    let inputs = recorded_inputs();
    let mut csv = io::BufWriter::new(io::stdout().lock());
    writeln!(
        csv,
        concat!(
            "setup,landed_100,retained_100,worst_corner_mm,mean_z_travel_mm,mean_air_ms,",
            "mean_recovery_ms,peak_load_n,max_landing_travel_mm,rest_y_mm,drop_travel_mm,",
            "drop_overshoot_mm,drop_settle_ms,lock_ms,yaw_right_100ms_deg,outer_share,",
            "rear_pull_share,front_brake_share,brake_mm,pull_100ms_mps,top_4100ms_mps,",
            "recorded_left_corner_mm,recorded_right_corner_mm,recorded_air_ms,recorded_z_mm,",
            "recorded_5s_corner_mm,retained_at_800mm,miss_indices"
        )
    )?;
    for (name, cfg) in variants() {
        let a = approaches(cfg);
        let flat = Config {
            surface: Surface::Flat,
            ..cfg
        };
        let d = drop_test(flat);
        let r = response(flat);
        let stop = brake(flat, 0.0, 0.0, 2.0);
        let first = &inputs[..HZ as usize];
        let (_, air, z) = recorded(cfg, 0.0, first);
        let left = recorded(cfg, 4.0, first).0;
        let right = recorded(cfg, -4.0, first).0;
        let full = recorded(cfg, 0.0, &inputs).0;
        let misses = a
            .misses
            .iter()
            .map(usize::to_string)
            .collect::<Vec<_>>()
            .join("|");
        write!(csv, "{name},{},{}", a.landed, a.clean)?;
        for v in [
            a.max_corner * 1000.0,
            a.distance * 10.0,
            a.sum_air_ticks as f32 * MS / 100.0,
            a.sum_recovery_ticks as f32 * MS / 100.0,
            a.peak,
            a.max_compression * 1000.0,
            d.rest_y * 1000.0,
            d.compression * 1000.0,
            d.bounce * 1000.0,
            d.settle_ms,
            r.lock_ms,
            r.yaw_deg,
            r.outer,
            r.rear,
            r.front,
            stop * 1000.0,
            r.pull,
            r.top,
            left,
            right,
            air,
            z,
            full,
        ] {
            write!(csv, ",{v:.4}")?;
        }
        writeln!(csv, ",{},{misses}", a.at_distance)?;
    }
    csv.flush()
}

#[derive(Default)]
struct Recovery {
    settle_ms: f32,
    slip_50_deg: f32,
    overshoot_deg: f32,
    peak_yaw_deg_per_s: f32,
    final_yaw_deg: f32,
    drift_mm: f32,
    final_side_mps: f32,
}

fn recover(cfg: Config, heading_deg: f32, lateral: f32) -> Recovery {
    let mut d = start(
        cfg,
        Vector::Y * cfg.rest_y(),
        heading_deg.to_radians(),
        1.8,
        0.,
    );
    d.world.bodies[d.handle].set_linvel(
        Vector::new(lateral, 0., -1.8) * (cfg.scale / cfg.time),
        true,
    );
    let mut result = Recovery::default();
    // Initial lateral slip is positive in both cases. Report the largest
    // excursion past zero and require the final samples to stay below 1°.
    for tick in 1..=HZ / 2 {
        d.step(0., 0., 0.);
        let body = &d.world.bodies[d.handle];
        let forward = (*body.rotation() * Vector::NEG_Z).with_y(0.).normalize();
        let velocity = body.linvel().with_y(0.);
        let slip = velocity
            .dot(forward.cross(Vector::Y))
            .atan2(velocity.dot(forward))
            .to_degrees();
        if slip.abs() >= 1. {
            result.settle_ms = tick as f32 * MS;
        }
        if tick == HZ / 20 {
            result.slip_50_deg = slip;
        }
        result.overshoot_deg = result.overshoot_deg.max(-slip);
        result.peak_yaw_deg_per_s = result
            .peak_yaw_deg_per_s
            .max(body.angvel().y.to_degrees().abs());
        result.final_yaw_deg = forward.x.atan2(-forward.z).to_degrees();
        result.final_side_mps = velocity.x / cfg.scale;
    }
    result.drift_mm = position(&d).x * 1000.;
    result
}

pub(super) fn recovery_report() -> io::Result<()> {
    let mut setups = variants();
    for (name, [tires, springs, damping, ride, gearing]) in [
        ("all_high", [1.25, 1.25, 1.25, 2., 1.25]),
        ("gui_b", [1.15, 1.2, 1.2, -1., 1.15]),
    ] {
        let mut drive = Drive::new();
        drive.tune(tires, springs, damping, ride, gearing);
        setups.push((name, drive.config));
    }
    let mut csv = io::BufWriter::new(io::stdout().lock());
    write!(csv, "setup")?;
    for case in ["kick", "heading"] {
        for metric in [
            "settle_ms",
            "slip_50ms_deg",
            "overshoot_deg",
            "peak_yaw_deg_per_s",
            "final_yaw_deg",
            "drift_mm",
            "final_world_side_mps",
        ] {
            write!(csv, ",{case}_{metric}")?;
        }
    }
    write!(
        csv,
        ",lock_ms,yaw_right_100ms_deg,drop_overshoot_mm,drop_settle_ms,drop_travel_mm,open_settled,open_timed_retained,open_800mm_retained,open_mean_timed_distance_mm",
    )?;
    for route in ["main", "slipway"] {
        for metric in ["jumped", "settled", "solid_contact", "clean", "mean_air_ms"] {
            write!(csv, ",{route}_{metric}")?;
        }
    }
    writeln!(csv)?;
    for (name, cfg) in setups {
        let flat = Config {
            surface: Surface::Flat,
            ..cfg
        };
        write!(csv, "{name}")?;
        for r in [recover(flat, 0., 0.42), recover(flat, 12., 0.)] {
            write!(
                csv,
                ",{:.4},{:.4},{:.4},{:.4},{:.4},{:.4},{:.4}",
                r.settle_ms,
                r.slip_50_deg,
                r.overshoot_deg,
                r.peak_yaw_deg_per_s,
                r.final_yaw_deg,
                r.drift_mm,
                r.final_side_mps,
            )?;
        }
        let steering = response(flat);
        let drop = drop_test(flat);
        let open = approaches(cfg);
        write!(
            csv,
            ",{:.4},{:.4},{:.4},{:.4},{:.4},{},{},{},{:.4}",
            steering.lock_ms,
            steering.yaw_deg,
            drop.bounce * 1000.,
            drop.settle_ms,
            drop.compression * 1000.,
            open.landed,
            open.clean,
            open.at_distance,
            open.distance * 10.,
        )?;
        for slipway in [false, true] {
            let r = super::harbor::launch_set(cfg, slipway);
            write!(
                csv,
                ",{},{},{},{},{:.4}",
                r.jumped,
                r.settled,
                r.strikes,
                r.held,
                r.air as f32 * MS / 100.,
            )?;
        }
        writeln!(csv)?;
    }
    csv.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lateral_disturbances_settle_without_cancelling_the_drivers_heading() {
        let cfg = Config {
            surface: Surface::Flat,
            ..Drive::new().config
        };
        let kick = recover(cfg, 0., 0.42);
        let heading = recover(cfg, 12., 0.);
        // Keep a catchable slide at 50 ms. Bound overshoot and angular kick
        // separately so snapping straight early cannot count as improvement.
        assert!(kick.slip_50_deg > 4.0);
        for r in [&kick, &heading] {
            assert!(
                (55.0..95.0).contains(&r.settle_ms)
                    && (2.0..5.5).contains(&r.slip_50_deg)
                    && r.overshoot_deg < 0.35
                    && r.peak_yaw_deg_per_s < 4.,
                "settle={} ms, 50 ms slip={}°, overshoot={}°, peak yaw={}°/s",
                r.settle_ms,
                r.slip_50_deg,
                r.overshoot_deg,
                r.peak_yaw_deg_per_s,
            );
        }
        assert!((-13. ..-11.).contains(&heading.final_yaw_deg));
        assert!(heading.drift_mm < -90. && heading.final_side_mps < -0.20);
    }

    #[test]
    fn every_garage_endpoint_lands_and_keeps_more_runs_than_the_pilot() {
        for (name, cfg) in variants() {
            let a = approaches(cfg);
            assert_eq!(a.landed, 100, "{name}");
            assert!(a.clean > 82, "{name} retained {}", a.clean);
            if name == "stock" {
                assert!(a.at_distance >= 95 && a.distance > 78.0);
                assert!(a.sum_air_ticks as f32 * MS / 100.0 > 95.0);
                // The V3 rear damper reduces peak compression from 10.28 to
                // 9.70 mm. Keep a travel floor as well as the recovery limit.
                assert!(
                    a.max_compression > 0.0095 && a.sum_recovery_ticks as f32 * MS / 100.0 < 110.0,
                    "travel={} m, mean recovery={} ms",
                    a.max_compression,
                    a.sum_recovery_ticks as f32 * MS / 100.0,
                );
            }
        }
    }

    #[test]
    fn drop_bounces_then_settles_and_steering_loads_the_outer_tires() {
        let cfg = Config {
            surface: Surface::Flat,
            ..Drive::new().config
        };
        let drop = drop_test(cfg);
        assert!(drop.compression > 0.009 && (0.0005..0.001).contains(&drop.bounce));
        assert!(drop.settle_ms < 250.0);
        let r = response(cfg);
        assert!(r.lock_ms > 0.0 && r.lock_ms <= 35.0 && r.yaw_deg > 8.5);
        assert!(r.outer > 0.70 && r.rear > 0.60 && r.front > 0.78);
        assert!(wheel::steer_angle(1, LOCK) > LOCK && wheel::steer_angle(0, LOCK) < LOCK);
        assert_eq!(wheel::steer_angle(0, -LOCK), -wheel::steer_angle(1, LOCK));
    }

    #[test]
    fn old_controls_replay_without_course_feedback() {
        let cfg = Drive::new().config;
        let inputs = recorded_inputs();
        let (worst, air, z) = recorded(cfg, 0.0, &inputs);
        assert!(
            worst < 105.0 && air > 100.0 && z < 400.0,
            "{worst} {air} {z}"
        );
        // A deliberate 4 degree error must still run wide in either direction.
        for yaw in [-4.0, 4.0] {
            let (corner, air, z) = recorded(cfg, yaw, &inputs[..HZ as usize]);
            assert!((105.0..114.0).contains(&corner) && air > 100.0 && z < -380.0);
        }
    }

    #[test]
    fn live_settings_are_absolute_bounded_and_survive_both_restarts() {
        let mut d = Drive::new();
        d.step(1.0, 0.0, 0.4);
        let moving = d.pose();
        for _ in 0..2 {
            d.tune(2.0, 0.1, 0.8, -4.0, 1.2);
        }
        assert_eq!(d.pose(), moving);
        d.reset();
        let stock = Config::default();
        assert_eq!(d.config.compound, 1.25);
        assert_eq!(d.config.spring, 0.75 * stock.spring);
        assert_eq!(d.config.damping, 0.8 * stock.damping);
        assert_eq!(d.config.reduction, 1.2 * stock.reduction);
        assert_eq!(d.config.ride, -0.002);
        assert!((d.pose()[1] - 0.021).abs() < 1e-6);
        d.step(1.0, 0.0, 0.5);
        d.restart(0.31, -0.45, std::f32::consts::FRAC_PI_2);
        let p = d.pose();
        assert_eq!((p[0], p[2]), (0.31, -0.45));
        assert!(
            (p[1] - 0.021).abs() < 1e-6 && (p[4] - std::f32::consts::FRAC_1_SQRT_2).abs() < 1e-6
        );
        assert_eq!(&p[11..17], &[0.0; 6]);
        assert_eq!((p[20], d.details()[8]), (0.0, 0.0));
        d.restart(f32::NAN, 0.0, 0.0);
        assert_eq!(d.pose(), p);
        d.restart(-0.31, 0.12, 0.0);
        assert!(d.pose()[1] > 0.040);
        for setting in [1.0, f32::NAN, f32::INFINITY] {
            d.tune(setting, setting, setting, setting - 1.0, setting);
            d.reset();
            let mut baseline = Drive::new();
            for _ in 0..120 {
                d.step(1.0, 0.0, 0.4);
                baseline.step(1.0, 0.0, 0.4);
                assert_eq!(d.pose(), baseline.pose());
            }
        }
    }

    #[test]
    fn telemetry_uses_pose_clock_and_combined_grip_is_bounded() {
        for mut d in [Drive::benchmark(), Drive::new()] {
            let mut peak = 0.0_f32;
            for i in 0..120 {
                d.step(1.0, if i >= 70 { 0.9 } else { 0.0 }, -0.8);
                let p = d.pose();
                let data = d.details();
                assert_eq!((p.len(), data.len()), (21, 9));
                assert!((data[..4].iter().sum::<f32>() - p[17]).abs() < 1e-6);
                assert!(data[8] > 0.0 || i >= 70);
                let omega = d.wheels.iter().map(|w| w.rolling).sum::<f32>()
                    / (4.0 * RADIUS * d.config.time);
                assert!(
                    (data[8] - omega.abs() * d.config.reduction * 60.0 / std::f32::consts::TAU)
                        .abs()
                        < 0.005
                );
                for (index, w) in d.wheels.iter().enumerate() {
                    assert_eq!(data[index], w.load / d.config.time.powi(2));
                    assert_eq!(data[index + 4], w.slip);
                    assert!((0.0..=1.0).contains(&w.saturation));
                    peak = peak.max(w.saturation);
                }
            }
            assert!(peak > 0.9);
        }
    }
}
