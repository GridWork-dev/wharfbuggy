import { axis, HZ } from "./timing";
import type { Sample } from "./setup";

// Map letter shortcuts to the printed key on Latin layouts (AZERTY, QWERTZ,
// Dvorak) only when the printed key is a shortcut; otherwise fall back to
// physical ev.code (keeping AZERTY's slow-motion key and non-Latin layouts).
export function shortcut(code: string, key: string): string {
	if (code === "Escape" || code === "Space") return code;
	if (key === "1" || code === "Digit1") return "Digit1";
	if (key === "2" || code === "Digit2") return "Digit2";
	if (/^[cfghmpqrt]$/i.test(key)) return `Key${key.toUpperCase()}`;
	return code;
}

// Digital controls request torque and servo travel. Neither knows the path.
// A tap engages on the first tick. A sustained press asks for a tighter turn.
export function digitalInput(
	speed: number,
	throttle: number,
	turn: number,
	brake: number,
	full: boolean,
	analogSteer = false,
	steerSeconds = 0,
	motorSeconds = 0,
): Sample {
	const v = Math.abs(speed);
	const rack = 0.19 + 0.81 / (1 + (v / 0.86) ** 2);
	const press = Math.min(1, steerSeconds / 0.21);
	const stick = turn * (0.64 + 0.36 * turn * turn);
	const steer = analogSteer
		? stick * rack
		: turn * rack * (0.18 + 0.82 * press);
	const motor = throttle < 0 ? 0.42 : 0.71;
	const demand = full
		? 1
		: 0.25 + (motor - 0.25) * Math.min(1, motorSeconds / 0.29);
	return [brake ? 0 : throttle * demand, brake, steer];
}

// Run at the fixed simulation rate so changing the display rate cannot change
// how much lock each key requests. Releasing the key lets the rack self-return.
export function transmitter() {
	let lastTurn = 0,
		lastMotor = 0,
		neutralTicks = 0,
		steerTicks = 0,
		motorTicks = 0;
	return {
		reset() {
			neutralTicks = lastTurn = lastMotor = steerTicks = motorTicks = 0;
		},
		read(
			speed: number,
			throttle: number,
			turn: number,
			brake: number,
			full: boolean,
			analog: boolean,
		): Sample {
			// Keep the authority earned by a held key across a direction change,
			// including a brief key-up gap. Neutral always requests zero lock.
			if (analog) {
				steerTicks = neutralTicks = lastTurn = 0;
			} else if (!turn) {
				if (++neutralTicks > 10) lastTurn = steerTicks = 0;
			} else {
				if (!lastTurn || (neutralTicks && turn === lastTurn)) steerTicks = 0;
				else steerTicks = Math.min(steerTicks + 1, HZ);
				neutralTicks = 0;
				lastTurn = turn;
			}
			motorTicks =
				throttle && !brake && throttle === lastMotor
					? Math.min(motorTicks + 1, HZ)
					: 0;
			lastMotor = brake ? 0 : throttle;
			return digitalInput(
				speed,
				throttle,
				turn,
				brake,
				full,
				analog,
				steerTicks / HZ,
				motorTicks / HZ,
			);
		},
	};
}
export function inputs() {
	const keys = new Set<string>();
	const radio = transmitter();
	const pressed = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
	let steering = 0;
	const stick = document.getElementById("stick") as HTMLElement;
	const thumb = stick.querySelector("b") as HTMLElement;
	const clear = () => {
		keys.clear();
		radio.reset();
		steering = 0;
		thumb.style.transform = "";
	};
	function move(ev: PointerEvent) {
		if (!stick.hasPointerCapture(ev.pointerId)) return;
		const w = stick.getBoundingClientRect();
		const radius = Math.max(1, w.width / 2 - 22);
		steering = Math.max(
			-1,
			Math.min(1, (ev.clientX - w.left - w.width / 2) / radius),
		);
		thumb.style.transform = `translateX(${steering * radius}px)`;
	}
	stick.onpointerdown = (e) => {
		stick.setPointerCapture(e.pointerId);
		move(e);
	};
	stick.onpointermove = move;
	stick.onlostpointercapture = () => {
		steering = 0;
		thumb.style.transform = "";
	};
	for (const id of ["gas", "brake", "reverse"]) {
		const node = document.getElementById(id) as HTMLButtonElement;
		node.onpointerdown = (e) => {
			node.setPointerCapture(e.pointerId);
			keys.add(id);
		};
		node.onlostpointercapture = () => keys.delete(id);
	}
	return {
		clear,
		keys,
		read(pad: Gamepad | null | undefined, speed: number): Sample {
			const x = axis(pad?.axes[0] ?? 0),
				throttle =
					axis(pad?.buttons[7]?.value ?? 0) - axis(pad?.buttons[6]?.value ?? 0);
			const digital =
				pressed("ArrowRight", "KeyD") - pressed("ArrowLeft", "KeyA");
			const brake = Math.max(
				pressed("brake", "Space"),
				pad?.buttons[0]?.value ?? 0,
			);
			const signal = radio.read(
				speed,
				(pressed("ArrowUp", "KeyW") || pressed("gas", "gas")) -
					(pressed("ArrowDown", "KeyS") || pressed("reverse", "reverse")),
				x || steering || digital,
				brake,
				!!pressed("ShiftLeft", "ShiftRight"),
				!!(x || steering),
			);
			if (throttle) signal[0] = brake ? 0 : throttle;
			return signal;
		},
	};
}
