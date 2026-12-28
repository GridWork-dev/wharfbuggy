// Poses for the existing suspension material batches, relative to the hub.
// Only the helix and exposed piston rod change length. The cap stays bolted to
// the body, the barrel and knuckle travel with the wheel.
import { MATS } from "./car-palette";

export function linkage(color: string, side: number, wheelY: number) {
	const travel = wheelY + 0.01;
	let y = 0,
		scaleX = 1,
		scaleY = 1,
		roll = 0;
	if (color === MATS.chassis.color) {
		// The CV shaft slides through its spline as the upright moves vertically.
		// Its pivots are 14 mm and 35 mm inboard of the hub.
		const slope = travel / 0.021;
		roll = Math.atan(side * slope);
		scaleX = Math.hypot(1, slope);
		y = 0.014 * slope;
	} else if (color === MATS.satin.color) {
		y = -travel;
	} else if (color === MATS.coil.color || color === MATS.chrome.color) {
		const base = color === MATS.coil.color ? 0.003 : 0.006;
		scaleY = 1 - travel / (0.021 - base);
		y = base * (1 - scaleY);
	}
	return { y, scaleX, scaleY, roll };
}
