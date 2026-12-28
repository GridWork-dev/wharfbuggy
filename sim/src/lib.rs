//! Shared, fixed-step RC dynamics. No clocks, input devices or renderer state.
mod outer;
mod pilot;
mod track;
mod wheel;

#[cfg(any(test, feature = "bench"))]
pub mod experiments;

use rapier3d::prelude::*;
use track::Surface;
use wasm_bindgen::prelude::*;
use wheel::Wheel;

const MASS: f32 = 0.120;
const G: f32 = 9.81;
const RADIUS: f32 = 0.014;
const DROOP: f32 = -0.013;
const HALF_BASE: f32 = 0.0525;
const HALF_TRACK: f32 = 0.035;
const LOCK: f32 = 32.0_f32.to_radians();
const HZ: u32 = 240;
const SPAWN: Vector = Vector::new(-0.31, 0.024, 0.51);
const MAIN_APPROACH: (f32, f32, f32) = (-0.31, 0.36, 1.96);
const SLIPWAY_APPROACH: (f32, f32, f32) = (-0.094, 0.315, 1.72);

#[derive(Copy, Clone)]
struct Config {
    scale: f32,
    time: f32,
    hz: u32,
    swept: bool,
    surface: Surface,
    spring: f32,
    ride: f32,
    damping: f32,
    compound: f32,
    reduction: f32,
    recycling: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            scale: 1.0,
            time: 1.0,
            hz: HZ,
            swept: true,
            surface: Surface::Stadium { harbor: true },
            spring: 98.1,
            ride: 0.0,
            damping: 1.72,
            compound: 1.0,
            reduction: 8.0,
            recycling: true,
        }
    }
}

impl Config {
    fn rest_y(self) -> f32 {
        RADIUS - DROOP + self.ride - (MASS * G / 4.0) / self.spring
    }
}

#[derive(Clone, Copy, Default)]
struct Input {
    throttle: f32,
    brake: f32,
    steer: f32,
}

impl Input {
    fn new(throttle: f32, brake: f32, steer: f32) -> Self {
        fn bounded(x: f32) -> f32 {
            if x.is_finite() {
                x.clamp(-1.0, 1.0)
            } else {
                0.0
            }
        }
        Self {
            throttle: bounded(throttle),
            brake: bounded(brake).max(0.0),
            steer: bounded(steer),
        }
    }
}

#[wasm_bindgen]
pub struct Drive {
    world: PhysicsWorld,
    handle: RigidBodyHandle,
    config: Config,
    wheels: [Wheel; 4],
    steering: f32,
    command: Input,
    tick: u64,
    touched: bool,
}

impl Default for Drive {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
impl Drive {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self::build(Config {
            time: 1.6,
            ..Config::default()
        })
    }

    /// A longer route with its own wheel support, sharing the complete vehicle model.
    pub fn explore() -> Self {
        Self::build(Config {
            time: 1.6,
            surface: Surface::Outer,
            ..Config::default()
        })
    }

    pub fn surface_height(x: f32, z: f32) -> f32 {
        outer::height(x, z)
    }

    pub fn surface_grip(x: f32, z: f32) -> f32 {
        outer::sample(Vector::new(x, 0., z), Vector::X, false).grip
    }

    pub fn benchmark() -> Self {
        Self::build(Config::default())
    }

    pub fn reset(&mut self) {
        *self = Self::build(self.config);
    }

    /// Set absolute garage settings, independent of previous calls. A larger
    /// reduction trades top speed for torque. Ride height is in millimetres.
    pub fn tune(&mut self, tires: f32, springs: f32, damping: f32, ride_mm: f32, gearing: f32) {
        fn multiplier(x: f32) -> f32 {
            if x.is_finite() {
                x.clamp(0.75, 1.25)
            } else {
                1.0
            }
        }
        let stock = Config::default();
        self.config.compound = multiplier(tires);
        self.config.spring = stock.spring * multiplier(springs);
        self.config.damping = stock.damping * multiplier(damping);
        self.config.ride = if ride_mm.is_finite() {
            ride_mm.clamp(-2.0, 2.0) * 0.001
        } else {
            0.0
        };
        self.config.reduction = stock.reduction * multiplier(gearing);
    }

    /// Explicit standing start. Yaw is a right-handed rotation about +Y.
    pub fn restart(&mut self, x: f32, z: f32, yaw: f32) {
        if ![x, z, yaw].iter().all(|v| v.is_finite()) {
            return;
        }
        self.reset();
        let cfg = self.config;
        let q = Rotation::from_rotation_y(yaw);
        let mut position = Vector::new(x, cfg.rest_y(), z);
        // Start level without embedding a tire in a raised feature. A wheel
        // hanging over an edge remains unloaded until the suspension settles.
        let ground: [f32; 4] = std::array::from_fn(|i| {
            let hub = position + q * wheel::hardpoint(i, cfg.ride);
            cfg.surface.sample(hub, q * Vector::X, cfg.swept).y - RADIUS
        });
        let rise = ground.into_iter().fold(0.0, f32::max);
        position.y += rise;
        for (wheel, height) in self.wheels.iter_mut().zip(ground) {
            let gap = rise - height;
            wheel.y = (wheel.y - gap).max(DROOP - cfg.ride);
            wheel.load = (wheel.load - gap * cfg.spring).max(0.0);
        }
        let car = &mut self.world.bodies[self.handle];
        car.set_translation(position * cfg.scale, true);
        car.set_rotation(q, true);
    }

    /// Contact with solid scenery, distinct from the four tire patches.
    pub fn contacted(&self) -> bool {
        self.touched
    }

    /// Match the stock approach fixture on a level section of the harbor.
    pub fn rolling_start(&mut self) {
        self.start_rolling(MAIN_APPROACH);
    }

    /// Start the shorter slipway approach under the net loft.
    pub fn slipway_start(&mut self) {
        self.start_rolling(SLIPWAY_APPROACH);
    }

    /// Rolling start on the flat, raised approach to the Outer Harbor roller.
    pub fn roller_start(&mut self) {
        assert!(matches!(self.config.surface, Surface::Outer));
        let [x, z, heading] = outer::roller_approach();
        self.restart(x, z, -heading);
        let speed = 1.52;
        let direction = Rotation::from_rotation_y(-heading) * Vector::NEG_Z;
        self.world.bodies[self.handle].set_linvel(direction * (speed * self.config.scale), true);
        for wheel in &mut self.wheels {
            wheel.rolling = speed * self.config.time;
        }
    }

    fn start_rolling(&mut self, (x, z, reference_speed): (f32, f32, f32)) {
        self.restart(x, z, 0.);
        let velocity = reference_speed / self.config.time;
        self.world.bodies[self.handle]
            .set_linvel(Vector::NEG_Z * (velocity * self.config.scale), true);
        for wheel in &mut self.wheels {
            wheel.rolling = reference_speed;
        }
    }

    /// On the tuning mat release the centre of mass from a height of 55 mm.
    /// The chassis is released with the tires at full droop and no applied force.
    pub fn drop_on_mat(&mut self) {
        self.restart(-0.504, 0.400, 0.);
        let car = &mut self.world.bodies[self.handle];
        let position = car.translation().with_y(0.055 * self.config.scale);
        car.set_translation(position, true);
        for w in &mut self.wheels {
            w.load = 0.;
            w.y = DROOP - self.config.ride;
        }
    }

    /// FL, FR, RL, RR normal forces (N), signed slip ratios and absolute
    /// motor speed (rpm). Forces and rpm use the driving clock, like pose().
    pub fn details(&self) -> Vec<f32> {
        let mut out = Vec::with_capacity(9);
        out.extend(
            self.wheels
                .iter()
                .map(|w| w.load / self.config.time.powi(2)),
        );
        out.extend(self.wheels.iter().map(|w| w.slip));
        out.push(self.motor_speed().abs() * (60.0 / std::f32::consts::TAU) / self.config.time);
        out
    }

    /// Advance a single 1/240 second tick. Positive steering turns right.
    pub fn step(&mut self, throttle: f32, brake: f32, steer: f32) {
        self.advance(Input::new(throttle, brake, steer));
    }

    /// Run the same actuators as step(), with a closed-loop driver.
    pub fn autopilot(&mut self) {
        self.advance(self.driver());
    }

    /// Actual actuator demand, including the demonstration driver's braking.
    pub fn command(&self) -> Vec<f32> {
        vec![
            self.command.throttle,
            self.command.brake,
            self.command.steer,
        ]
    }

    /// xyz, xyzw, local wheel heights, spin radians, steer, forward speed,
    /// normal load, peak absolute slip ratio, loaded wheels and elapsed seconds.
    pub fn pose(&self) -> Vec<f32> {
        let body = &self.world.bodies[self.handle];
        let rotation = *body.rotation();
        let mut out = Vec::with_capacity(21);
        out.extend((body.translation() / self.config.scale).to_array());
        out.extend(rotation.to_array());
        out.extend(self.wheels.iter().map(|w| w.y));
        out.extend(self.wheels.iter().map(|w| w.spin));
        out.extend([
            self.steering,
            body.linvel().dot(rotation * Vector::NEG_Z) / self.config.scale,
            self.wheels.iter().map(|w| w.load).sum::<f32>() / self.config.time.powi(2),
            self.wheels.iter().map(|w| w.slip.abs()).fold(0.0, f32::max),
            self.wheels.iter().filter(|w| w.load > 0.0).count() as f32,
            self.tick as f32 / self.config.hz as f32,
        ]);
        out
    }
}

impl Drive {
    fn build(config: Config) -> Self {
        let s = config.scale;
        let dt = 1.0 / config.hz as f32;
        let mut world = PhysicsWorld {
            gravity: Vector::NEG_Y * (G * s / config.time.powi(2)),
            integration_parameters: IntegrationParameters {
                dt,
                min_ccd_dt: dt / 100.0,
                length_unit: s,
                normalized_allowed_linear_error: 0.0001,
                normalized_prediction_distance: 0.0004,
                normalized_contact_recycle_distance: 0.001,
                contact_recycling: config.recycling,
                max_ccd_substeps: 2,
                ..Default::default()
            },
            ..Default::default()
        };
        // 90 g shell and two 15 g drivetrain modules centred at the front
        // and rear axles. Use the parallel axis theorem for pitch/yaw.
        let inertia = |mass: f32, size: Vector| {
            let sq = size * size;
            mass / 12.0 * (Vector::splat(sq.element_sum()) - sq)
        };
        let moment = inertia(0.09, Vector::new(0.086, 0.045, 0.165))
            + inertia(0.03, Vector::new(0.055, 0.022, 0.024))
            + Vector::new(1.0, 1.0, 0.0) * (0.03 * HALF_BASE.powi(2));
        let wide = matches!(config.surface, Surface::Outer);
        let [x, z] = if wide {
            outer::START
        } else {
            [SPAWN.x, SPAWN.z]
        };
        let (handle, _) = world.insert(
            RigidBodyBuilder::dynamic()
                .translation(Vector::new(x, config.rest_y(), z) * s)
                .additional_mass_properties(MassProperties::new(Vector::ZERO, MASS, moment * s * s))
                .ccd_enabled(true)
                .can_sleep(false),
            ColliderBuilder::cuboid(0.034 * s, 0.010 * s, 0.069 * s).density(0.0),
        );
        // Only the belly/roof collides with the solver's floor. Normal tire
        // support is always calculated once, at the four analytical patches.
        world.colliders.insert(
            ColliderBuilder::cuboid(20.0 * s, 0.02 * s, 20.0 * s)
                .translation(Vector::NEG_Y * (0.02 * s)),
        );
        if wide || matches!(config.surface, Surface::Stadium { harbor: true }) {
            // Bumper envelope and cab protect the actual silhouette on
            // side impacts and rollovers. Tire travel remains independent.
            for (x, y, z, cy, cz) in [
                (0.038, 0.004, 0.0775, 0.006, 0.0),
                (0.026, 0.009, 0.024, 0.020, -0.013),
            ] {
                world.colliders.insert_with_parent(
                    ColliderBuilder::round_cuboid(x * s, y * s, z * s, 0.005 * s)
                        .translation(Vector::new(0., cy, cz) * s)
                        .density(0.)
                        .friction(0.26)
                        .restitution(0.12),
                    handle,
                    &mut world.bodies,
                );
            }
            if wide {
                outer::install(&mut world, s);
            } else {
                track::install(&mut world, s);
            }
        }
        if matches!(config.surface, Surface::Stadium { .. }) {
            // A solid wedge catches the underside and the vertical back face
            // when approaching the lip in reverse.
            let wedge = [-0.405, -0.215].map(|x| {
                [
                    Vector::new(x, 0.0, 0.18),
                    Vector::new(x, 0.0, 0.06),
                    Vector::new(x, 0.026, 0.06),
                ]
                .map(|v| v * s)
            });
            world.colliders.insert(
                ColliderBuilder::convex_hull(wedge.as_flattened()).expect("non-degenerate ramp"),
            );
        }
        Self {
            world,
            handle,
            config,
            wheels: [Wheel {
                y: RADIUS - config.rest_y(),
                ..Wheel::default()
            }; 4],
            steering: 0.0,
            command: Input::default(),
            tick: 0,
            touched: false,
        }
    }

    fn motor_speed(&self) -> f32 {
        self.wheels.iter().map(|w| w.rolling).sum::<f32>() * 0.25 * self.config.reduction / RADIUS
    }

    fn advance(&mut self, input: Input) {
        self.command = input;
        self.touched = false;
        let dt = 1.0 / self.config.hz as f32;
        // Servo slew in wall seconds. No feedback from speed, yaw or track.
        self.steering += (input.steer * LOCK - self.steering).clamp(-19.0 * dt, 19.0 * dt);

        // Target 1 mm tread travel across features. One public tick always
        // consumes dt, even when a fast wheel requires smaller support samples.
        let body = &self.world.bodies[self.handle];
        let speed = body.linvel().length() / self.config.scale + 0.065 * body.angvel().length();
        let parts = if self.config.swept {
            (speed * dt / 0.001).ceil().clamp(1.0, 8.0) as u32
        } else {
            1
        };
        let angles = [0, 1, 2, 3].map(|i| wheel::steer_angle(i, self.steering));
        let h = dt / parts as f32;
        self.world.integration_parameters.dt = h;
        self.world.integration_parameters.min_ccd_dt = h * 0.01;
        // Publish impulse / tick duration. Sampling only the final substep
        // can hide an entire seam strike from telemetry and sound.
        let mut loads = [0.0; 4];
        for _ in 0..parts {
            let drive = wheel::drivetrain(&self.wheels, self.config, self.motor_speed(), input);
            let car = &mut self.world.bodies[self.handle];
            car.reset_forces(false);
            car.reset_torques(false);
            for (i, (wheel, torque)) in self.wheels.iter_mut().zip(drive).enumerate() {
                wheel.apply(car, self.config, i, angles[i], torque, h);
                loads[i] += wheel.load;
            }
            self.world.step();
            self.touched |= self
                .world
                .narrow_phase
                .contact_pairs()
                .any(|pair| pair.has_any_active_contact());
        }
        for (wheel, load) in self.wheels.iter_mut().zip(loads) {
            wheel.load = load / parts as f32;
        }
        self.tick += 1;
    }
}
