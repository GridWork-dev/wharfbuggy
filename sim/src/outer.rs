//! Breakwater Outer: the 22.7 m clockwise loop in METRES. Mirrors
//! art/outer-course.ts number for number (plan, terrain, grip and hazards).
//! Heading 0 drives toward -Z; positive curvature turns right, so the infield
//! is on the right (r > 0) everywhere.
use super::track::Support;
use super::{RADIUS, Vector};
use core::f32::consts::PI;
use libm::{atan2f, cosf, roundf, sinf};
use rapier3d::prelude::{ColliderBuilder, PhysicsWorld, SharedShape};

const HALF: f32 = 0.29;
const SHOULDER: f32 = 0.43;
const SHOULDER_GRIP: f32 = 0.84;
const TURF_GRIP: f32 = 0.66;
const D: f32 = PI / 180.0;

/// Spawn, the first point of art/outer.ts line(). Heading -Z, flat for 2.6 m.
pub(crate) const START: [f32; 2] = [-3.44, 1.27];

// [length m, curvature 1/m, grip]. Lengths 7 and 14 close the loop.
const PLAN: [(f32, f32, f32); 16] = [
    (2.6, 0.0, 1.18),                     //  0 start straight
    (1.0 * 90.0 * D, 1.0, 1.18),          //  1 harbor sweeper R1.0
    (1.0, 0.0, 1.02),                     //  2 timber boardwalk
    (0.9 * 50.0 * D, -1.0 / 0.9, 0.86),   //  3 gravel S
    (0.9 * 50.0 * D, 1.0 / 0.9, 0.86),    //  4 gravel S
    (2.4, 0.0, 1.18),                     //  5 long wave
    (1.1 * 90.0 * D, 1.0 / 1.1, 0.94),    //  6 off-camber cobble washboard
    (3.40429, 0.0, 1.18),                 //  7 rise and roller jump
    (0.8 * 45.0 * D, 1.0 / 0.8, 1.18),    //  8 double apex
    (0.9, 0.0, 1.18),                     //  9
    (0.8 * 45.0 * D, 1.0 / 0.8, 1.18),    // 10
    (1.0, 0.0, 1.18),                     // 11
    (0.85 * 40.0 * D, 1.0 / 0.85, 1.18),  // 12 chicane
    (0.85 * 40.0 * D, -1.0 / 0.85, 1.18), // 13
    (2.04975, 0.0, 1.18),                 // 14 lighthouse straight
    (1.3 * 90.0 * D, 1.0 / 1.3, 1.18),    // 15 slipway sweeper
];
const WAVE: usize = 5;
const CAMBER: usize = 6;
const JUMP: usize = 7;
const RIPPLE: f32 = 0.08;

#[derive(Copy, Clone)]
struct Seg {
    x: f32,
    z: f32,
    t: f32,
    len: f32,
    k: f32,
    grip: f32,
    cx: f32,
    cz: f32,
}

impl Seg {
    fn point(&self, d: f32) -> [f32; 3] {
        if self.k == 0.0 {
            return [self.x + sinf(self.t) * d, self.z - cosf(self.t) * d, self.t];
        }
        let t = self.t + self.k * d;
        [self.cx - cosf(t) / self.k, self.cz - sinf(t) / self.k, t]
    }

    /// Station along and offset to the right of the centreline.
    fn project(&self, x: f32, z: f32) -> (f32, f32) {
        if self.k == 0.0 {
            let (dx, dz) = (x - self.x, z - self.z);
            let (s, c) = (sinf(self.t), cosf(self.t));
            return (dx * s - dz * c, dx * c + dz * s);
        }
        let sg = self.k.signum();
        let (vx, vz) = (x - self.cx, z - self.cz);
        let t = atan2f(-sg * vz, -sg * vx);
        let mut d = t - self.t - self.k * self.len / 2.0;
        d -= 2.0 * PI * roundf(d / (2.0 * PI));
        (
            self.len / 2.0 + d / self.k,
            1.0 / self.k - sg * (vx * vx + vz * vz).sqrt(),
        )
    }
}

fn segs() -> [Seg; 16] {
    let (mut x, mut z, mut t) = (START[0], START[1], 0.0_f32);
    let mut out = [Seg {
        x,
        z,
        t,
        len: 0.0,
        k: 0.0,
        grip: 0.0,
        cx: 0.0,
        cz: 0.0,
    }; 16];
    for (i, &(len, k, grip)) in PLAN.iter().enumerate() {
        let (cx, cz) = if k != 0.0 {
            (x + cosf(t) / k, z + sinf(t) / k)
        } else {
            (0.0, 0.0)
        };
        out[i] = Seg {
            x,
            z,
            t,
            len,
            k,
            grip,
            cx,
            cz,
        };
        [x, z, t] = out[i].point(len);
    }
    out
}

fn table() -> &'static [Seg; 16] {
    static SEGS: std::sync::OnceLock<[Seg; 16]> = std::sync::OnceLock::new();
    SEGS.get_or_init(segs)
}

fn smoother(a: f32, b: f32, v: f32) -> f32 {
    let u = ((v - a) / (b - a)).clamp(0.0, 1.0);
    u * u * u * (u * (u * 6.0 - 15.0) + 10.0)
}
fn lat(r: f32) -> f32 {
    1.0 - smoother(0.36, 0.72, r.abs())
}
fn bump(u: f32) -> f32 {
    (1.0 - cosf(PI * u.clamp(0.0, 1.0))) / 2.0
}

fn terrain(x: f32, z: f32, ripple: bool) -> f32 {
    let s = table();
    let mut h = 0.0;
    let (st, r) = s[WAVE].project(x, z);
    if st > 0.2 && st < 2.2 && r.abs() < 0.72 {
        h += 0.024 * (1.0 - cosf(2.0 * PI * (st - 0.2))) / 2.0 * lat(r);
    }
    let g = &s[CAMBER];
    let (st, r) = g.project(x, z);
    if st > 0.0 && st < g.len && r.abs() < 0.72 {
        let w = smoother(0.0, 0.3, st) * (1.0 - smoother(g.len - 0.3, g.len, st));
        h += w * 0.03 * smoother(-0.36, 0.36, r) * (1.0 - smoother(0.4, 0.7, r));
        if ripple {
            h += w * 0.0018 * (1.0 - cosf(2.0 * PI * st / RIPPLE)) / 2.0
                * (1.0 - smoother(0.27, 0.4, r.abs()));
        }
    }
    let (st, r) = s[JUMP].project(x, z);
    if st > 0.2 && st < 3.2 && r.abs() < 0.72 {
        let deck = 0.018 * (smoother(0.2, 1.0, st) - smoother(2.8, 3.2, st));
        let roller = if st < 1.65 {
            0.04 * bump((st - 1.45) / 0.2)
        } else {
            0.04 * (1.0 - bump((st - 1.65) / 0.42))
        };
        h += (deck + roller) * lat(r);
    }
    h
}

pub(crate) fn roller_approach() -> [f32; 3] {
    table()[JUMP].point(1.06)
}

/// Terrain surface height in metres (no tire radius). Continuous, >= 0.
pub(crate) fn height(x: f32, z: f32) -> f32 {
    terrain(x, z, true)
}

fn grip(x: f32, z: f32) -> f32 {
    let (mut best, mut grip) = (f32::INFINITY, TURF_GRIP);
    for g in table() {
        let (s, r) = g.project(x, z);
        let d = if (0.0..=g.len).contains(&s) {
            r.abs()
        } else {
            let [px, pz, _] = g.point(if s < 0.0 { 0.0 } else { g.len });
            ((x - px).powi(2) + (z - pz).powi(2)).sqrt()
        };
        if d < best {
            best = d;
            grip = g.grip;
        }
    }
    if best <= HALF {
        grip
    } else if best <= SHOULDER {
        SHOULDER_GRIP
    } else {
        TURF_GRIP
    }
}

fn normal(x: f32, z: f32) -> Vector {
    let e = 0.004;
    let gx = (height(x + e, z) - height(x - e, z)) / (2.0 * e);
    let gz = (height(x, z + e) - height(x, z - e)) / (2.0 * e);
    Vector::new(-gx, 1.0, -gz).normalize()
}

/// Wheel support: absolute wheel-centre height (terrain + RADIUS), normal and
/// grip. Swept samples the tread circle along the rolling direction and both
/// shoulders across it, so crests and ripples lift the wheel before its centre.
pub(crate) fn sample(centre: Vector, axle: Vector, swept: bool) -> Support {
    let (x, z) = (centre.x, centre.z);
    let mut y = height(x, z) + RADIUS;
    if swept {
        let across = Vector::new(axle.x, 0.0, axle.z).normalize_or_zero();
        let along = Vector::new(-across.z, 0.0, across.x);
        for f in [0.3_f32, 0.6, 0.85] {
            let d = f * RADIUS;
            let rise = (RADIUS * RADIUS - d * d).sqrt();
            for sgn in [-1.0, 1.0] {
                let p = centre + along * (sgn * d);
                y = y.max(height(p.x, p.z) + rise);
            }
        }
        for sgn in [-1.0, 1.0] {
            let p = centre + across * (sgn * 0.007);
            y = y.max(height(p.x, p.z) + RADIUS);
        }
    }
    Support {
        y,
        normal: normal(x, z),
        grip: grip(x, z),
    }
}

// Table edge walls and solid hazards, axis-aligned, metres. Same as TS.
const X0: f32 = -4.4;
const X1: f32 = 4.5;
const Z0: f32 = -4.0;
const Z1: f32 = 4.0;
const WALL: f32 = 0.06;
const HIGH: f32 = 0.07;
const BASIN: [f32; 6] = [-0.4, -0.15, 1.6, 1.0, 0.05, 0.035];
const HAZARDS: [[f32; 5]; 5] = [
    [1.0, -1.55, 0.6, 0.42, 0.26],
    [2.45, -1.0, 0.3, 0.3, 0.5],
    [2.0, 1.55, 0.36, 0.28, 0.12],
    [-1.84, -3.3, 0.5, 0.2, 0.09],
    [-4.75, -3.3, 0.3, 0.3, 1.0],
];

// Tires sample the continuous surface. Chassis and roof need a second,
// solid contact surface on the three raised sections, including run-off.
// One shared shape per process keeps resetting a drive or comparing two
// settings from rebuilding the triangle acceleration structure.
fn raised_deck(scale: f32) -> SharedShape {
    fn build(scale: f32) -> SharedShape {
        let mut points = Vec::new();
        let mut faces = Vec::new();
        let lateral = [
            -0.72, -0.647, -0.58, -0.53, -0.47, -0.43, -0.37, -0.31, -0.29, -0.2, -0.1, 0., 0.1,
            0.2, 0.29, 0.31, 0.37, 0.43, 0.47, 0.53, 0.58, 0.647, 0.72,
        ];
        let stride = lateral.len() as u32;
        for g in &table()[WAVE..=JUMP] {
            let rows = (g.len / 0.02).ceil() as u32;
            for i in 0..=rows {
                let [x, z, t] = g.point(g.len * i as f32 / rows as f32);
                for (j, offset) in lateral.iter().enumerate() {
                    let u = x + cosf(t) * offset;
                    let v = z + sinf(t) * offset;
                    let d = points.len() as u32;
                    points.push(Vector::new(u, height(u, v) - 0.00025, v) * scale);
                    if i > 0 && j > 0 {
                        let a = d - stride - 1;
                        faces.extend([[a, a + 1, d], [a, d, d - 1]]);
                    }
                }
            }
        }
        SharedShape::trimesh(points, faces).expect("fixed positive-area terrain triangles")
    }
    static DECK: std::sync::OnceLock<SharedShape> = std::sync::OnceLock::new();
    if scale == 1. {
        DECK.get_or_init(|| build(1.)).clone()
    } else {
        build(scale)
    }
}

/// Perimeter walls, basin rim and solid landmarks. `scale` is the world scale
/// applied to every metre, as in track::install.
pub(crate) fn install(world: &mut PhysicsWorld, scale: f32) {
    world
        .colliders
        .insert(ColliderBuilder::new(raised_deck(scale)).friction(0.32));
    let mut block = |x: f32, z: f32, w: f32, d: f32, h: f32| {
        let r = 0.003;
        world.colliders.insert(
            ColliderBuilder::round_cuboid(
                (w / 2.0 - r) * scale,
                ((h + 0.006) / 2.0 - r) * scale,
                (d / 2.0 - r) * scale,
                r * scale,
            )
            .translation(Vector::new(x, (h - 0.006) / 2.0, z) * scale)
            .friction(0.16),
        );
    };
    let (cx, cz, w, d) = ((X0 + X1) / 2.0, (Z0 + Z1) / 2.0, X1 - X0, Z1 - Z0);
    block(cx, Z0 - WALL / 2.0, w + 2.0 * WALL, WALL, HIGH);
    block(cx, Z1 + WALL / 2.0, w + 2.0 * WALL, WALL, HIGH);
    block(X0 - WALL / 2.0, cz, WALL, d, HIGH);
    block(X1 + WALL / 2.0, cz, WALL, d, HIGH);
    let [bx, bz, bw, bd, rim, rh] = BASIN;
    block(bx, bz - bd / 2.0, bw + rim, rim, rh);
    block(bx, bz + bd / 2.0, bw + rim, rim, rh);
    block(bx - bw / 2.0, bz, rim, bd - rim, rh);
    block(bx + bw / 2.0, bz, rim, bd - rim, rh);
    // Hull, wheelhouse and mast of each model boat inside the rim.
    for (x, z) in [(-0.25, -0.2), (0.2, 0.15)] {
        let (x, z) = (bx + x * bw, bz + z * bd);
        block(x, z, 0.220, 0.070, 0.016);
        block(x + 0.020, z, 0.070, 0.050, 0.029);
        block(x - 0.040, z, 0.008, 0.008, 0.150);
    }
    for [x, z, w, d, h] in HAZARDS {
        block(x, z, w, d, h);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Drive, Rotation};

    #[test]
    fn roof_cannot_fall_through_the_roller_and_rejoin_restores_support() {
        let [x, z, heading] = table()[JUMP].point(1.65);
        let mut drive = Drive::explore();
        let car = &mut drive.world.bodies[drive.handle];
        car.set_translation(Vector::new(x, 0.122, z), true);
        car.set_rotation(Rotation::from_rotation_x(PI), true);
        let mut hit = false;
        for _ in 0..50 {
            drive.step(0., 0., 0.);
            hit |= drive.contacted();
            let p = drive.pose();
            assert!(
                p[1] > height(p[0], p[2]) + 0.02,
                "roof below roller at {p:?}"
            );
        }
        assert!(hit);
        drive.restart(x, z, -heading);
        for _ in 0..45 {
            drive.step(0., 1., 0.);
        }
        assert!(drive.pose()[1] > 0.07);
        assert!(drive.pose()[19] >= 2.);
    }
}
