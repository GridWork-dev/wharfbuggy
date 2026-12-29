import { test, expect } from "bun:test";
import { digitalInput, shortcut, transmitter } from "./input";
test("torque is independent of steering, speed and route. Only brake input brakes.", () => {
	for (const v of [0, 1, 1.5, 2.12]) {
		const turn = digitalInput(v, 1, 1, 0, false);
		expect(turn[0]).toBe(digitalInput(0, 1, 0, 0, false)[0]);
		expect(turn[1]).toBe(0);
	}
	expect(digitalInput(1.5, 1, 0, 0, true)).toEqual([1, 0, 0]);
	expect(digitalInput(1.5, 1, 0, 1, true)).toEqual([0, 1, 0]);
	expect(digitalInput(-0.4, -1, 0, 0, false)[0]).toBeLessThan(0);
	expect(digitalInput(-1, 0, 0, 0, false)).toEqual([0, 0, 0]);
});
test("a tap steers immediately, a held key tightens the turn and countersteer carries steering authority", () => {
	const radio = transmitter();
	const tap = radio.read(1.3, 1, 1, 0, false, false);
	expect(tap[2]).toBeGreaterThan(0);
	expect(tap[2]).toBeLessThan(0.1);
	for (let i = 0; i < 80; i++) radio.read(1.3, 1, 1, 0, false, false);
	const held = radio.read(1.3, 1, 1, 0, false, false);
	expect(held[2]).toBeGreaterThan(4 * tap[2]);
	expect(held[0]).toBeGreaterThan(tap[0]);
	expect(radio.read(1.3, 0, -1, 0, false, false)[2]).toEqual(-held[2]);
	expect(radio.read(1.3, 0, 0, 0, false, false)).toEqual([0, 0, 0]);
	expect(radio.read(1.3, 0, -1, 0, false, true)[2]).toBe(-held[2]);
});

test("a brief neutral gap allows a countersteer while repeated taps stay small", () => {
	const radio = transmitter();
	const steer = (x: number) => radio.read(1.5, 0, x, 0, false, false)[2];
	const tap = steer(1);
	for (let i = 0; i < 65; i++) steer(1);
	const held = steer(1);
	for (let i = 0; i < 7; i++) expect(steer(0)).toBe(0);
	expect(steer(-1)).toBe(-held);
	steer(0);
	expect(steer(-1)).toBe(-tap);
	for (let i = 0; i < 65; i++) steer(-1);
	for (let i = 0; i < 14; i++) steer(0);
	expect(steer(1)).toBe(tap);
});

test("letter shortcuts follow Latin keyboard layouts and keep every layout shortcut reachable", () => {
	// French AZERTY: printed A sits on KeyQ (not a shortcut, so slow motion stays on KeyQ);
	// printed M sits on Semicolon; unshifted 1/2 are & and é.
	expect(shortcut("KeyQ", "a")).toBe("KeyQ");
	expect(shortcut("Semicolon", "m")).toBe("KeyM");
	expect(shortcut("Digit1", "&")).toBe("Digit1");
	expect(shortcut("Digit2", "é")).toBe("Digit2");
	// Dvorak: printed C, F, G, H, M, P, Q, R, T live on I, Y, U, J, M, R, X, O, K.
	expect(shortcut("KeyI", "c")).toBe("KeyC");
	expect(shortcut("KeyY", "f")).toBe("KeyF");
	expect(shortcut("KeyU", "g")).toBe("KeyG");
	expect(shortcut("KeyJ", "h")).toBe("KeyH");
	expect(shortcut("KeyM", "m")).toBe("KeyM");
	expect(shortcut("KeyR", "p")).toBe("KeyP");
	expect(shortcut("KeyX", "q")).toBe("KeyQ");
	expect(shortcut("KeyO", "r")).toBe("KeyR");
	expect(shortcut("KeyK", "t")).toBe("KeyT");
	expect(shortcut("KeyP", "l")).toBe("KeyP");
	// Uppercase (Shift held) normalizes cleanly.
	expect(shortcut("KeyU", "G")).toBe("KeyG");
	// Non-Latin layout (Cyrillic): falls back to physical code.
	expect(shortcut("KeyG", "п")).toBe("KeyG");
	expect(shortcut("KeyM", "ь")).toBe("KeyM");
	// Control keys stay unchanged.
	expect(shortcut("Escape", "Escape")).toBe("Escape");
	expect(shortcut("Space", " ")).toBe("Space");

	// Physical WASD always drives; verify every letter shortcut has a non-driving key per layout.
	const driving = new Set(["KeyW", "KeyA", "KeyS", "KeyD"]);
	const needed = [
		"KeyC",
		"KeyF",
		"KeyG",
		"KeyH",
		"KeyM",
		"KeyP",
		"KeyQ",
		"KeyR",
		"KeyT",
	];
	const codes = [
		"KeyQ",
		"KeyW",
		"KeyE",
		"KeyR",
		"KeyT",
		"KeyY",
		"KeyU",
		"KeyI",
		"KeyO",
		"KeyP",
		"KeyA",
		"KeyS",
		"KeyD",
		"KeyF",
		"KeyG",
		"KeyH",
		"KeyJ",
		"KeyK",
		"KeyL",
		"Semicolon",
		"KeyZ",
		"KeyX",
		"KeyC",
		"KeyV",
		"KeyB",
		"KeyN",
		"KeyM",
	];
	const layouts: Record<string, { keys: string; missing?: string[] }> = {
		us: { keys: "qwertyuiopasdfghjkl;zxcvbnm" },
		azerty: { keys: "azertyuiopqsdfghjklmwxcvbn," },
		qwertz: { keys: "qwertzuiopasdfghjkl;yxcvbnm" },
		dvorak: { keys: "',.pyfgcrlaoeuidhtns;qjkxbm" },
		// Colemak puts printed R on physical KeyS (reverse driving) and prints P on physical KeyR.
		colemak: { keys: "qwfpgjluy;arstdhneiozxcvbkm", missing: ["KeyR"] },
		cyrillic: { keys: "йцукенгшщзфывапролджячсмить" },
	};
	for (const { keys, missing = [] } of Object.values(layouts)) {
		const reachable = new Set<string>();
		for (let i = 0; i < codes.length; i++) {
			if (driving.has(codes[i])) continue;
			reachable.add(shortcut(codes[i], keys[i]));
		}
		for (const action of needed) {
			expect(reachable.has(action)).toBe(!missing.includes(action));
		}
	}
});
