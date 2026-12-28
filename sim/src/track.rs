//! Static wheel support in authored metres. The flat bridge only changes grip.
use super::{RADIUS, Vector};
use libm::{atan2f, cosf, sinf};
use rapier3d::prelude::{ColliderBuilder, PhysicsWorld};

const LIP: f32 = 0.044;
const TOE: f32 = 0.180;
const RISE: f32 = 0.032;
const DECK: [f32; 2] = [-0.182, -0.006];

pub(crate) const BEND: f32 = 0.31;
pub(crate) const END: f32 = 0.55;
pub(crate) const ROAD: f32 = 0.105;

pub(crate) fn offset(p: Vector) -> f32 {
    let dz = (p.z.abs() - END).max(0.0);
    (p.x * p.x + dz * dz).sqrt() - BEND
}

#[derive(Copy, Clone)]
pub(crate) enum Surface {
    Outer,
    Stadium {
        harbor: bool,
    },
    #[cfg(any(test, feature = "bench"))]
    Flat,
    #[cfg(any(test, feature = "bench"))]
    Step {
        height: f32,
        width: f32,
    },
}

#[derive(Copy, Clone)]
pub(crate) struct Support {
    /// Height of a wheel centre just tangent to the terrain.
    pub y: f32,
    pub normal: Vector,
    pub grip: f32,
}

impl Support {
    // Exact upper envelope of a circular tread over a straight segment in Z/Y.
    // Interior tangencies use the face normal. At an end the normal rotates
    // around the lip until it loses support. A vertical wall is never a spring.
    fn segment(&mut self, z: f32, radius: f32, a: f32, b: f32, height: f32, slope: f32) {
        if z < a - radius || z > b + radius {
            return;
        }
        let dz = radius * slope / (1.0 + slope * slope).sqrt();
        let hit = (z + dz).clamp(a, b);
        let rise = if radius == 0.0 {
            RADIUS
        } else {
            (radius * radius - (hit - z).powi(2)).max(0.0).sqrt()
        };
        let y = height + (hit - a) * slope + rise;
        if y > self.y && rise > RADIUS * 0.45 {
            self.y = y;
            self.normal = if radius == 0.0 {
                Vector::new(0.0, 1.0, -slope).normalize()
            } else {
                Vector::new(0.0, rise, z - hit).normalize()
            };
        }
    }
}

impl Surface {
    pub fn sample(self, centre: Vector, axle: Vector, swept: bool) -> Support {
        let radius = if swept { RADIUS } else { 0.0 };
        let mut patch = Support {
            y: RADIUS,
            normal: Vector::Y,
            grip: 1.18,
        };
        match self {
            Self::Outer => return super::outer::sample(centre, axle, swept),
            Self::Stadium { harbor } => {
                if offset(centre).abs() > ROAD
                    && !(harbor && (on_quay(centre) || on_extension(centre)))
                {
                    patch.grip = 0.46;
                } else if centre.x > 0.0
                    && (-0.36..=0.02).contains(&centre.z)
                    && !(harbor && on_extension(centre))
                {
                    patch.grip = 0.87;
                }
                // Centre and shoulders sample the full width at the ramp edge.
                let shoulder = if swept { 0.007 * axle } else { Vector::ZERO };
                if (centre.x + BEND).abs() <= 0.095 + shoulder.x.abs() {
                    for p in [centre, centre - shoulder, centre + shoulder] {
                        if (-0.405..=-0.215).contains(&p.x) {
                            patch.segment(p.z, radius, 0.06, 0.18, 0.026, -0.026 / 0.12);
                        }
                    }
                }
                if harbor
                    && (DECK[0] - shoulder.x.abs()..=DECK[1] + shoulder.x.abs()).contains(&centre.x)
                {
                    for p in [centre, centre - shoulder, centre + shoulder] {
                        if (DECK[0]..=DECK[1]).contains(&p.x) {
                            patch.segment(p.z, radius, LIP, TOE, RISE, -RISE / (TOE - LIP));
                        }
                    }
                }
                if (centre.x - BEND).abs() < ROAD && (0.17..0.33).contains(&centre.z) {
                    for z in [0.21, 0.25, 0.29] {
                        let slope = 0.002 / 0.015;
                        patch.segment(centre.z, radius, z - 0.015, z, 0.0, slope);
                        patch.segment(centre.z, radius, z, z + 0.015, 0.002, -slope);
                    }
                }
            }
            #[cfg(any(test, feature = "bench"))]
            Self::Flat => {}
            #[cfg(any(test, feature = "bench"))]
            Self::Step { height, width } => {
                patch.segment(centre.z, radius, -width, 0.0, height, 0.0);
            }
        }
        patch
    }
}

// Widen only the physical landing and the merge. Keep the original on_quay
// corridor for paired scores so the extra safety margin cannot earn lane credit.
fn on_extension(p: Vector) -> bool {
    let right = if p.z < -0.350 {
        0.022 + (p.z + 0.350) * (0.209 / 0.160)
    } else {
        0.022 * ((0.095 - p.z) / 0.051).clamp(0., 1.)
    };
    (-0.510..0.095).contains(&p.z) && (-0.187..=right).contains(&p.x)
}

// Dry, sanded decking including the shoulders at both joins. Keep the truss
// and all other unpaved areas on their original compounds.
pub(super) fn on_quay(p: Vector) -> bool {
    let (x, z) = (p.x, p.z);
    if (0.350..=0.755).contains(&z) && x.abs() <= 0.205 && offset(p) <= 0.0 {
        return true;
    }
    if (-0.510..0.350).contains(&z) && (-0.205..=0.0).contains(&x) {
        return x <= (z + 0.350).min(0.0) * (0.187 / 0.160);
    }
    if (-0.575..-0.415).contains(&x) && z >= 0.020 {
        return z >= 0.020 + (-x - 0.433) * (0.230 / 0.142)
            && z <= 0.550 + (x + 0.575) * (0.2165 / 0.200);
    }
    false
}

/// Fixed course pieces in the same millimetre plan as art/world*.ts. The
/// existing ground and stock takeoff are installed by Drive::build.
pub(crate) fn install(world: &mut PhysicsWorld, s: f32) {
    let mm = s / 1000.0;
    let wedge = DECK.map(|x| {
        [
            Vector::new(x, 0.0, TOE),
            Vector::new(x, 0.0, LIP),
            Vector::new(x, RISE, LIP),
        ]
        .map(|v| v * s)
    });
    world
        .colliders
        .insert(ColliderBuilder::convex_hull(wedge.as_flattened()).expect("net loft jump"));

    // The belly box is 9 mm narrower on each side than the actual tires.
    // Round off the joints and let glancing blows slide along the timber.
    let mut beam = |[x, z]: [f32; 2], [u, v]: [f32; 2], width: f32, low: f32, high: f32| {
        let (dx, dz) = (u - x, v - z);
        let len = (dx * dx + dz * dz).sqrt();
        let h = high - low;
        let r = 3.0;
        world.colliders.insert(
            ColliderBuilder::round_cuboid(
                (width / 2.0 - r) * mm,
                (h / 2.0 - r) * mm,
                (len / 2.0 - r) * mm,
                r * mm,
            )
            .translation(Vector::new(x + u, low + high, z + v) * (mm / 2.0))
            .rotation(Vector::Y * atan2f(dx, dz))
            .friction(0.16),
        );
    };
    // Do not bridge across the two mouths, the garage or the landing apron.
    for (x, from, to, height) in [
        (-425., -550., -270., 25.),
        (-425., -270., 20., 72.),
        (-195., -550., -510., 25.),
        (-195., -40., 350., 50.),
        (195., -550., -360., 25.),
        (195., -360., 20., 118.),
        (195., 20., 350., 25.),
        (425., -550., -360., 25.),
        (425., -360., 20., 118.),
        (425., 20., 550., 25.),
        (0., 95., 350., 72.),
        (22., -350., 44., 72.),
    ] {
        beam([x, from], [x, to], 24., -6., height);
    }
    beam([0., 95.], [22., 44.], 24., -6., 72.);
    for (a, b) in [
        ([-433., 20.], [-575., 250.]),
        ([-575., 250.], [-575., 550.]),
        ([-575., 550.], [-375., 766.5]),
        ([22., -350.], [-195., -510.]),
        ([0., 350.], [0., 424.]),
        ([0., 424.], [35., 497.]),
        ([35., 497.], [101., 523.]),
        ([101., 523.], [160., 496.]),
        ([160., 496.], [195., 424.]),
        ([195., 424.], [195., 350.]),
    ] {
        beam(a, b, 24., -6., 32.);
    }
    for end in [-1., 1.] {
        for r in [195., 425.] {
            if r < 300. && end > 0. {
                continue;
            }
            // Each chord spans two painted curb stones (under 1 mm sag).
            let point = |i: usize| {
                let t = i as f32 * std::f32::consts::PI / 24.;
                [end * r * cosf(t), end * (550. + r * sinf(t))]
            };
            let n = if end > 0. { 20 } else { 24 };
            for i in 0..n {
                beam(point(i), point(i + 1), 24., -6., 27.);
            }
        }
    }
    // Timber portal, its low tie beams and solid breakwater behind the rails.
    for x in [-189., 1.] {
        beam([x, 210.], [x, 344.], 28., -5., 115.);
    }
    beam([-94., 204.], [-94., 350.], 200., 102., 136.);
    // The shaded lamp, crate stack and fuel drums sit behind the toe boards.
    beam([-527., 318.], [-527., 360.], 46., 121., 151.);
    beam([28., 285.], [28., 311.], 26., -5., 38.);
    beam([54., 288.], [54., 308.], 21., -5., 17.);
    beam([26., 118.], [26., 142.], 24., -5., 19.);
    for x in [21., 43.] {
        beam([x, 173.], [x, 191.], 18., -5., 24.);
    }
    beam([96., 350.], [96., 477.], 142., -6., 43.);
    beam([-28., -620.], [-28., -464.], 205., -6., 90.);
    beam([-37., -537.], [-37., -453.], 80., 90., 320.);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Drive, HALF_BASE, LOCK};

    #[test]
    fn loft_ramp_catches_the_tread_and_retains_the_old_compounds() {
        let sample = |x, z, swept| {
            Surface::Stadium { harbor: true }.sample(Vector::new(x, 0., z), Vector::X, swept)
        };
        for x in [-0.129, -0.059] {
            let face = sample(x, 0.112, false);
            assert!((face.y - RADIUS - 0.016).abs() < 1e-6);
            assert!(face.normal.z > 0.22);
            assert_eq!(sample(x, LIP - 0.001, false).y, RADIUS);
            assert!(sample(x, LIP - 0.001, true).y > 0.045);
        }
        assert!(sample(-0.185, 0.112, true).y > 0.029);
        assert_eq!(sample(-0.185, 0.112, false).y, RADIUS);
        assert_eq!(sample(0.310, -0.1, true).grip, 0.87);
        assert_eq!(sample(0.008, -0.100, true).grip, 1.18);
        assert_eq!(sample(0.090, 0.0, true).grip, 0.46);
        assert_eq!(sample(-0.500, 0.4, true).grip, 1.18);
        assert_eq!(sample(-0.094, -0.1, true).grip, 1.18);
    }

    #[test]
    fn drive_the_shortcut_through_the_loft_and_back_onto_the_loop() {
        // Drive the benchmark to the bridge exit. Then steer with the same
        // rear-axle pursuit as the pilot, substituting the shorter line.
        for mut d in [Drive::new(), Drive::benchmark()] {
            assert!(d.world.colliders.len() > 3);
            for _ in 0..1200 {
                d.autopilot();
                let p = d.world.bodies[d.handle].translation();
                if p.x > 0.2 && p.z >= 0.0 {
                    break;
                }
            }

            let mut path = Vec::new();
            let mut push = |x, z| path.push(Vector::new(x, 0., z));
            for i in -10..=42 {
                push(0.310, i as f32 * 0.010);
            }
            for i in 0..=64 {
                let a = i as f32 * std::f32::consts::PI / 64.;
                push(0.108 + 0.202 * cosf(a), 0.425 + 0.202 * sinf(a));
            }
            for i in (-14..=42).rev() {
                push(-0.094, i as f32 * 0.010);
            }
            // Symmetric, tangent lane change on the landing apron.
            for i in 1..=44 {
                let f = i as f32 / 44.;
                push(
                    -0.094 - 0.216 * (0.5 - 0.5 * cosf(f * std::f32::consts::PI)),
                    -0.14 - 0.44 * f,
                );
            }
            for i in 59..=72 {
                push(-0.310, -0.010 * i as f32);
            }

            let mut idx = 0;
            let mut flight = 0;
            let mut peak = 0.0_f32;
            let mut error = 0.0_f32;
            let mut landed = false;
            for _ in 0..1200 {
                assert!(
                    !d.world
                        .narrow_phase
                        .contact_pairs()
                        .any(|pair| pair.has_any_active_contact()),
                    "chassis contact near station {idx} at {:?} {:?}",
                    d.pose(),
                    d.world
                        .narrow_phase
                        .contact_pairs()
                        .filter(|p| p.has_any_active_contact())
                        .map(|p| (p.collider1, p.collider2))
                        .collect::<Vec<_>>()
                );
                let car = &d.world.bodies[d.handle];
                let p = car.translation();
                let fwd = (*car.rotation() * Vector::NEG_Z).with_y(0.).normalize();
                let rear = p.with_y(0.) - fwd * HALF_BASE;
                while idx + 1 < path.len()
                    && rear.distance(path[idx + 1]) < rear.distance(path[idx])
                {
                    idx += 1;
                }
                error = error.max(rear.distance(path[idx]));
                if p.x < 0. && p.z < 0.2 {
                    peak = peak.max(p.y);
                    if p.y > 0.037 && d.wheels.iter().all(|w| w.load == 0.) {
                        flight += 1;
                    }
                    if p.z < -0.2 && d.wheels.iter().all(|w| w.load > 0.) {
                        landed = true;
                    }
                }
                if p.z < -0.5 {
                    break;
                }
                let aim = path[(idx + 12).min(path.len() - 1)] - rear;
                let steer = (4. * HALF_BASE * aim.dot(fwd.cross(Vector::Y)) / aim.length_squared())
                    .atan()
                    / LOCK;
                let speed = car.linvel().dot(fwd) * d.config.time;
                let target = if p.x < 0. && (-0.03..0.34).contains(&p.z) {
                    1.72
                } else {
                    0.98
                };
                let effort = (target - speed) * 3. + 0.065;
                d.step(effort.max(0.), -effort, steer);
            }
            let p = d.world.bodies[d.handle].translation();
            eprintln!(
                "T={} finish={p:?} error={error} peak={peak} flight ticks={flight}",
                d.config.time
            );
            assert!(
                p.z < -0.5 && (p.x + BEND).abs() < 0.045 && error < 0.040,
                "finish={p:?} station={idx} max error={error} peak={peak} flight={flight}"
            );
            assert!(
                peak > 0.053 && flight > 5 && landed,
                "peak={peak} flight={flight} landed={landed}"
            );
            // Stay in the loop through both hairpins and the original ramp.
            for _ in 0..(900. * d.config.time) as usize {
                d.autopilot();
                let pos = d.world.bodies[d.handle].translation();
                assert!(offset(pos).abs() < 0.05, "failed rejoin at {pos:?}");
            }
        }
    }
}
