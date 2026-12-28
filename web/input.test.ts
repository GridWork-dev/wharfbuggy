import { test, expect } from "bun:test";
import { digitalInput, transmitter } from "./input";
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
