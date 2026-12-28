import { SIM_CRATE } from "../brand";
import { wasmFingerprint } from "./digest";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";

async function run(command: string[]) {
	const job = Bun.spawn(command, {
		stdin: "ignore",
		stdout: "inherit",
		stderr: "inherit",
		env: {
			...process.env,
			// Keep local Cargo paths out of the browser artifact's panic strings.
			CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS: `--remap-path-prefix=${homedir()}=/build`,
		},
	});
	const code = await job.exited;
	if (code !== 0) throw new Error(`${command[0]} exited ${code}`);
}
await mkdir("dist", { recursive: true });
await run(["bun", "tools/scene.ts"]);
await run([
	"cargo",
	"build",
	"--manifest-path",
	"sim/Cargo.toml",
	"--lib",
	"--release",
	"--locked",
	"--target",
	"wasm32-unknown-unknown",
]);
await run([
	"wasm-bindgen",
	"--target",
	"web",
	"--out-dir",
	"dist",
	"--out-name",
	"drive",
	join(
		process.env.CARGO_TARGET_DIR ?? "sim/target",
		`wasm32-unknown-unknown/release/${SIM_CRATE}.wasm`,
	),
]);
await Bun.write("dist/wasm.sha256", await wasmFingerprint());
await run(["bun", "tools/pack.ts"]);
