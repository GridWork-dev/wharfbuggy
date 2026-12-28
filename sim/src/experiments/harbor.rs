// Repeat the offset and yaw grid against real harbor solids with each tune settled.
// The fixed pilot fixture stays separate so a wall can never count as better handling.
use super::*;
#[derive(Default)]
pub(super) struct Run {
    pub(super) jumped: usize,
    pub(super) settled: usize,
    pub(super) strikes: usize,
    pub(super) air: u32,
    pub(super) held: usize,
}

pub(super) fn launch_set(cfg: Config, loft: bool) -> Run {
    let mut result = Run::default();
    for i in 0..100 {
        let (dx, _, v) = offsets(i % 10);
        let yaw = [0.0_f32, -1., 1., -2., 2., -3., 3., -4., 4., 0.5][i / 10];
        let ((x, z, velocity), seconds) = if loft {
            (SLIPWAY_APPROACH, 0.36)
        } else {
            (MAIN_APPROACH, 0.43)
        };
        let mut d = start(
            cfg,
            Vector::new(x + dx, cfg.rest_y(), z),
            yaw.to_radians(),
            velocity * v,
            0.,
        );
        let mut hit = false;
        let (mut air, mut longest, mut down) = (0u32, 0u32, 0u32);
        let mut inside = true;
        for _ in 0..(seconds * cfg.hz as f32 * cfg.time) as u32 {
            d.step(0.09, 0., 0.);
            hit |= d.contacted();
            let p = position(&d);
            assert!(p.is_finite());
            if p.y > 0.037 && d.wheels.iter().all(|w| w.load == 0.) {
                air += 1
            } else {
                air = 0
            }
            longest = longest.max(air);
            if longest >= 4 && p.z < -0.1 && d.wheels.iter().all(|w| w.load > 0.) {
                down += 1
            } else {
                down = 0
            }
            let q = *d.world.bodies[d.handle].rotation();
            for side in [-0.043, 0.043] {
                for end in [-0.0825, 0.0825] {
                    let c = p + q * Vector::new(side, 0., end);
                    inside &= if loft {
                        track::on_quay(c)
                    } else {
                        track::offset(c).abs() <= track::ROAD
                    };
                }
            }
        }
        result.air += longest;
        result.jumped += usize::from(longest >= 4);
        let landed = down >= 10 && position(&d).z < if loft { -0.15 } else { -0.25 };
        result.settled += usize::from(landed);
        result.held += usize::from(inside && landed && !hit);
        result.strikes += usize::from(hit);
    }
    result
}

pub(super) fn report() -> io::Result<()> {
    let mut csv = io::BufWriter::new(io::stdout().lock());
    writeln!(
        csv,
        "setup,route,jumped,settled,solid_contact,settled_inside_no_contact,mean_air_ms"
    )?;
    for (name, cfg) in handling::variants() {
        for loft in [false, true] {
            let r = launch_set(cfg, loft);
            writeln!(
                csv,
                "{name},{},{},{},{},{},{:.2}",
                if loft { "loft" } else { "main" },
                r.jumped,
                r.settled,
                r.strikes,
                r.held,
                10. * r.air as f32 / HZ as f32
            )?;
        }
    }
    csv.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mixed_tunes_land_on_both_routes_with_collisions_enabled() {
        let variants = handling::variants();
        let config = |name| variants.iter().find(|v| v.0 == name).unwrap().1;
        for loft in [false, true] {
            let soft = launch_set(config("soft"), loft);
            assert_eq!(soft.jumped, 100, "loft={loft}");
            assert!(
                if loft {
                    (soft.settled, soft.held, soft.strikes) == (100, 100, 0)
                } else {
                    soft.settled >= 95 && soft.held >= 90 && (1..=15).contains(&soft.strikes)
                },
                "loft={loft}, clean {}, settled {}, strikes {}",
                soft.held,
                soft.settled,
                soft.strikes,
            );
        }
        let stock = launch_set(config("stock"), true);
        assert_eq!((stock.held, stock.strikes), (100, 0));
        let firm = launch_set(config("firm"), true);
        assert!(firm.settled >= 85, "mixed firm settled {}", firm.settled);
    }

    #[test]
    fn slipway_start_matches_the_centred_rolling_fixture() {
        let mut drive = Drive::new();
        drive.tune(1.15, 1.2, 1.2, -1., 1.15);
        drive.step(1., 0., 1.);
        drive.slipway_start();
        let cfg = drive.config;
        let mut fixture = start(cfg, Vector::new(-0.094, cfg.rest_y(), 0.315), 0., 1.72, 0.);
        assert_eq!(drive.pose(), fixture.pose());
        assert_eq!(drive.details(), fixture.details());
        for _ in 0..138 {
            drive.step(0.09, 0., 0.);
            fixture.step(0.09, 0., 0.);
            assert_eq!(drive.pose(), fixture.pose());
            assert_eq!(drive.contacted(), fixture.contacted());
        }
        assert!(position(&drive).z < -0.15);
    }

    #[test]
    fn harbor_grid_uses_both_jumps_and_records_solid_contacts() {
        for loft in [false, true] {
            let r = launch_set(Drive::new().config, loft);
            assert_eq!(r.jumped, 100);
            assert!(
                r.held > 60,
                "loft={loft}, inside {}, settled {}, strikes {}",
                r.held,
                r.settled,
                r.strikes
            );
        }
    }
    #[test]
    fn low_rail_strikes_stop_the_car_at_all_ride_heights() {
        for ride in [-0.002, 0., 0.002] {
            let cfg = Config {
                ride,
                ..Drive::new().config
            };
            for angle in [10.0f32, 30., 60.] {
                for velocity in [1.2, 2.1] {
                    // Outer rail from z=0.02 to 0.55, approach right on the exit straight.
                    let mut d = start(
                        cfg,
                        Vector::new(0.343, cfg.rest_y(), 0.430),
                        -angle.to_radians(),
                        velocity * cfg.time,
                        0.,
                    );
                    let mut hit = false;
                    for _ in 0..60 {
                        d.step(0., 0., 0.);
                        hit |= d.contacted();
                        assert!(
                            position(&d).x < 0.413,
                            "escaped {angle} at {velocity}, ride {ride}"
                        );
                    }
                    assert!(hit, "missed {angle} at {velocity}, ride {ride}");
                }
            }
        }
    }
}
