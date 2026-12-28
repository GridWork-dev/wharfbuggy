//! Pure pursuit measured at the rear axle. The only outputs are driver inputs.
use super::{
    Drive, HALF_BASE, Input, LOCK, Vector,
    track::{BEND, END},
};
use libm::{atan2f, atanf, cosf, sinf};
use std::f32::consts::PI;

const STRAIGHT: f32 = 2.0 * END;
const HALF_LAP: f32 = STRAIGHT + PI * BEND;

// Exploit half-turn symmetry. Zero is the start of the left straight.
fn station(p: Vector) -> f32 {
    if p.z < -END {
        STRAIGHT + BEND * atan2f(-END - p.z, -p.x)
    } else if p.z > END {
        HALF_LAP + STRAIGHT + BEND * atan2f(p.z - END, p.x)
    } else if p.x < 0.0 {
        END - p.z
    } else {
        HALF_LAP + END + p.z
    }
}

fn target(s: f32) -> Vector {
    let s = s.rem_euclid(2.0 * HALF_LAP);
    let u = s % HALF_LAP;
    let sign = if s < HALF_LAP { 1.0 } else { -1.0 };
    sign * if u < STRAIGHT {
        Vector::new(-BEND, 0.0, END - u)
    } else {
        let angle = (u - STRAIGHT) / BEND;
        Vector::new(-BEND * cosf(angle), 0.0, -END - BEND * sinf(angle))
    }
}

impl Drive {
    pub(super) fn driver(&self) -> Input {
        let car = &self.world.bodies[self.handle];
        let mut forward = *car.rotation() * Vector::NEG_Z;
        forward.y = 0.0;
        forward = forward.normalize_or_zero();
        let rear = car.translation() / self.config.scale - HALF_BASE * forward;
        let s = station(rear);
        let speed = car.linvel().dot(forward) * self.config.time / self.config.scale;
        let look = 0.095 + 0.060 * speed.max(0.0);
        let mut delta = target(s + look) - rear;
        delta.y = 0.0;
        let right = forward.cross(Vector::Y);
        let curvature = 2.0 * delta.dot(right) / delta.length_squared().max(0.001);
        let steer = atanf(2.0 * HALF_BASE * curvature) / LOCK;

        // Reserve room for servo lag and load transfer before each bend.
        let remaining = (STRAIGHT - s % HALF_LAP - 0.14).max(0.0);
        let desired = (1.22_f32.powi(2) + 2.0 * 5.0 * remaining).sqrt().min(2.18);
        let effort = (desired - speed) * 2.8 + 0.08;
        let contact = self.wheels.iter().filter(|w| w.load > 0.0).count() as f32 * 0.25;
        Input::new(effort * contact, -effort * contact, steer)
    }
}
