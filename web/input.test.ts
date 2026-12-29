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

test("letter shortcuts follow Latin keyboard layouts and fall back to physical codes on non-Latin layouts", () => {
	// French AZERTY: printed A is physical KeyQ; printed M is physical Semicolon; unshifted 1/2 are & and é.
	expect(shortcut("KeyQ", "a")).toBe("KeyA");
	expect(shortcut("Semicolon", "m")).toBe("KeyM");
	expect(shortcut("Digit1", "&")).toBe("Digit1");
	expect(shortcut("Digit2", "é")).toBe("Digit2");
	// Dvorak: printed G, C, R, P, F, Q, T, H live on different physical keys.
	expect(shortcut("KeyU", "g")).toBe("KeyG");
	expect(shortcut("KeyI", "c")).toBe("KeyC");
	expect(shortcut("KeyP", "r")).toBe("KeyR");
	expect(shortcut("KeyR", "p")).toBe("KeyP");
	expect(shortcut("KeyY", "f")).toBe("KeyF");
	expect(shortcut("KeyX", "q")).toBe("KeyQ");
	expect(shortcut("KeyK", "t")).toBe("KeyT");
	expect(shortcut("KeyJ", "h")).toBe("KeyH");
	// Uppercase (Shift held) normalizes cleanly.
	expect(shortcut("KeyU", "G")).toBe("KeyG");
	// Non-Latin layout (Cyrillic): falls back to physical code.
	expect(shortcut("KeyG", "п")).toBe("KeyG");
	expect(shortcut("KeyM", "ь")).toBe("KeyM");
	// Control keys stay unchanged.
	expect(shortcut("Escape", "Escape")).toBe("Escape");
	expect(shortcut("Space", " ")).toBe("Space");
});
