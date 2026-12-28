use super::{Config, DROOP, G, HALF_BASE, HALF_TRACK, Input, MASS, RADIUS};
use libm::{atan2f, cosf, sinf};
use rapier3d::prelude::{RigidBody, Vector};

// Inertia of a wheel plus reflected motor inertia, expressed as I / R².
const ROTATING_MASS: f32 = 0.004;
const CORNER: f32 = MASS / 4.0;

#[derive(Clone, Copy)]
pub(super) struct Wheel {
    pub y: f32,
    pub spin: f32,
    pub rolling: f32,
    pub load: f32,
    pub slip: f32,
    pub(super) carcass: f32,
    pub saturation: f32,
}

impl Default for Wheel {
    fn default() -> Self {
        Self {
            y: -0.010,
            spin: 0.0,
            rolling: 0.0,
            load: CORNER * G,
            slip: 0.0,
            carcass: 0.0,
            saturation: 0.0,
        }
    }
}

pub(super) fn hardpoint(index: usize, ride: f32) -> Vector {
    Vector::new(
        if index.is_multiple_of(2) {
            -HALF_TRACK
        } else {
            HALF_TRACK
        },
        DROOP - ride,
        if index < 2 { -HALF_BASE } else { HALF_BASE },
    )
}

/// Ackermann steering about the rear axle. The public angle is the
/// equivalent angle at the centre of the front rack.
pub(super) fn steer_angle(index: usize, angle: f32) -> f32 {
    if index >= 2 {
        return 0.0;
    }
    let x = if index == 0 { -HALF_TRACK } else { HALF_TRACK };
    atan2f(
        sinf(angle),
        cosf(angle) - x * sinf(angle) / (2.0 * HALF_BASE),
    )
}

pub(super) struct Torque {
    drive: f32,
    brake: f32,
}

/// Single motor (3 mN·m stall, 2000 rad/s no-load, 84% transmission
/// efficiency) and AWD centre differential. Opposite viscous reactions
/// at each pair of outputs transfer torque away from a spinning wheel.
/// Express all torques as force at the tread.
pub(super) fn drivetrain(
    wheels: &[Wheel; 4],
    cfg: Config,
    omega: f32,
    input: Input,
) -> [Torque; 4] {
    let taper = (1.0 - input.throttle.signum() * omega / 2000.0).clamp(0.0, 1.0);
    let motor = input.throttle * 0.003 * cfg.reduction * 0.84 * taper / (4.0 * RADIUS);
    let couple = |delta: f32| (0.014 * delta).clamp(-0.075, 0.075);
    let [fl, fr, rl, rr] = wheels.map(|w| w.rolling);
    let centre = couple((rl + rr - fl - fr) * 0.5);
    std::array::from_fn(|i| Torque {
        drive: motor
            + if i < 2 { centre } else { -centre }
            + couple(wheels[i ^ 1].rolling - wheels[i].rolling),
        brake: input.brake * if i < 2 { 0.52 } else { 0.38 },
    })
}

impl Wheel {
    pub fn apply(
        &mut self,
        body: &mut RigidBody,
        cfg: Config,
        index: usize,
        steer: f32,
        torque: Torque,
        h: f32,
    ) {
        // Compute tire dynamics in reference seconds/metres. The solver runs
        // in real seconds, so every patch force is multiplied by S / T².
        let dt = h / cfg.time;
        let q = *body.rotation();
        let up = q * Vector::Y;
        let axle = q * Vector::new(cosf(steer), 0.0, sinf(steer));
        let hardpoint = hardpoint(index, cfg.ride);
        let centre = body.translation() / cfg.scale + q * hardpoint;
        let support = cfg.surface.sample(centre, axle, cfg.swept);
        let normal = support.normal;
        let projection = up.dot(normal);
        let travel = (support.y - centre.y) * normal.y / projection.max(0.45);
        self.y = DROOP - cfg.ride;
        self.load = 0.0;
        self.slip = 0.0;
        self.saturation = 0.0;

        let Torque { drive, brake } = torque;
        let mut thrust = 0.0;
        // Viscous bearing/motor drag, including during wheel lift.
        let mut resistance = brake + 0.001 * self.rolling.abs();
        if travel >= 0.0 && projection > 0.45 && up.y > 0.45 {
            self.y += travel.min(0.012);
            // Across the 14 mm tread a shallow crown moves the centre of
            // pressure toward the downhill shoulder as the axle tilts.
            let offset = (-0.025 * axle.dot(normal)).clamp(-0.007, 0.007);
            let point = (centre + up * travel - normal * RADIUS + axle * offset) * cfg.scale;
            let velocity = body.velocity_at_point(point) * (cfg.time / cfg.scale);
            let rate = -velocity.dot(normal) / projection;
            // The knuckle moves along the strut. On a slope that motion
            // contributes to the velocity tangent to the road.
            let velocity = velocity + up * rate;
            // The front still controls the first impact. More rear compression
            // damping keeps the second impact from kicking the rear wheels up.
            let (bump_rate, rebound_rate) = if index < 2 {
                (0.95, 1.50)
            } else {
                (0.81, 0.90)
            };
            let damping = cfg.damping * if rate > 0.0 { bump_rate } else { rebound_rate };
            // A lowered body reaches its jounce bumper earlier. The stock
            // 8 mm engagement also caps the gap when the body is raised.
            let bump = (travel - cfg.ride.min(0.0) - 0.008).max(0.0);
            let stop = 80_000.0 * bump.powi(2) + 1200.0 * bump * rate.max(0.0);
            // Cross-link damping opposes roll through unequal left/right
            // normal loads. The contribution vanishes for heave and pitch.
            let roll_rate = body.angvel().dot(q * Vector::NEG_Z) * cfg.time;
            let roll_damping = (1.75 + 0.55 * (roll_rate.abs() * 0.35).min(1.0))
                * cfg.damping
                * roll_rate
                * hardpoint.x;
            // Supple response around settled sag, firm at the compression stop.
            // Ease the damper on small disturbances without taking away landing control.
            let sag = CORNER * G / cfg.spring;
            let delta = travel - sag;
            let flex = (1.0 - (delta / sag).powi(2)).max(0.0);
            let spring = cfg.spring * (travel - 0.22 * delta * flex * flex);
            let damping = damping * (1.0 - 0.14 * (1.0 - (rate.abs() / 0.24).min(1.0)));
            self.load =
                ((spring + damping * rate + stop + roll_damping) / projection).clamp(0.0, 6.0);
            let forward = normal.cross(axle).normalize_or_zero();
            let right = forward.cross(normal);
            let longitudinal = velocity.dot(forward);
            let lateral = velocity.dot(right);
            // Decreasing friction coefficient under load prevents a landing
            // impulse producing proportional lateral grip on a single tire.
            let sensitivity = (1.0 + 0.09 * (self.load / (CORNER * G) - 1.0)).sqrt();
            let scrub = ((self.carcass.abs() - 0.065) * 10.0).clamp(0.0, 1.0);
            let grip = cfg.compound
                * support.grip
                * self.load
                * (1.0 - 0.19 * scrub * ((longitudinal.abs() - 1.2) / 0.55).clamp(0., 1.))
                / sensitivity;
            resistance += 0.024 * self.load;
            let free = slow(
                self.rolling + drive * dt / ROTATING_MASS,
                resistance * dt / ROTATING_MASS,
            );
            let reference = longitudinal.abs().max(0.24);
            // Include the wheel's reaction and the supported mass in the
            // compliance to bound the impulse as rolling speed approaches 0.
            let stiffness = 12.0 * grip / reference;
            let locked = brake > 0.0 && free == 0.0;
            let inverse_mass = 1.0 / CORNER + if locked { 0.0 } else { 1.0 / ROTATING_MASS };
            let demand = stiffness * (free - longitudinal) / (1.0 + stiffness * dt * inverse_mass);
            let angle = atan2f(lateral, reference);
            // More side force per degree of slip, biased toward the rear
            // increase so lateral disturbances create less chassis yaw.
            // Tread shear develops over a travelled length. Bleed it away
            // promptly when stopped so a held vehicle cannot store sideways force.
            let memory = (0.0015 + scrub * 0.006) / reference.max(0.9);
            self.carcass += (angle - self.carcass) * dt / (memory + dt);
            let cornering = if index < 2 { 17.5 } else { 14.3 } * grip;
            let side = -cornering * self.carcass / (1.0 + cornering * dt / (reference * CORNER));
            // A shared friction circle with a rounded knee and slight falloff.
            let usage = (demand * demand + side * side).sqrt() / grip.max(1e-7);
            let factor =
                (1.0 - 0.06 * (usage - 1.0).clamp(0.0, 1.0)) / (1.0 + usage.powi(4)).sqrt().sqrt();
            thrust = demand * factor;
            self.saturation = usage * factor;
            let force = normal * self.load + forward * thrust + right * (side * factor);
            body.add_force_at_point(force * (cfg.scale / cfg.time.powi(2)), point, false);
            self.slip = (self.rolling - longitudinal) / reference;
        } else {
            self.carcass = 0.0;
        }
        self.rolling = slow(
            self.rolling + (drive - thrust) * dt / ROTATING_MASS,
            resistance * dt / ROTATING_MASS,
        );
        self.spin += self.rolling * dt / RADIUS;
    }
}

fn slow(speed: f32, change: f32) -> f32 {
    speed - speed.clamp(-change, change)
}
