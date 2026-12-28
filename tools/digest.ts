// Explicit build inputs only. Machine-local configuration never enters a hash.
import { BUNDLE_HTML } from "../brand";
declare const Bun: {
	file(path: string): { bytes(): Promise<Uint8Array>; text(): Promise<string> };
	Glob: new (pattern: string) => { scanSync(): Iterable<string> };
};
function files(pattern: string) {
	return Array.from(new Bun.Glob(pattern).scanSync()).sort();
}
const physics = [
	...files("sim/src/**/*.rs"),
	"sim/Cargo.lock",
	"sim/Cargo.toml",
	"dist/drive.js",
	"dist/drive_bg.wasm",
];
const inputs = [
	"brand.ts",
	"LICENSE",
	...files("third_party/licenses/*"),
	...files("art/**/*.ts"),
	...files("web/**/*.ts"),
	...physics,
	"web/index.html",
	"web/drive.css",
	"bun.lock",
	"tools/pack.ts",
	"tools/build.ts",
	"tools/scene.ts",
	"tools/digest.ts",
	"tools/notices.ts",
	"assets/scene.json",
];
async function hex(bytes: Uint8Array) {
	const data = Uint8Array.from(bytes);
	const digest = await crypto.subtle.digest("SHA-256", data);
	return Array.from(new Uint8Array(digest), (b) =>
		b.toString(16).padStart(2, "0"),
	).join("");
}
export async function checksum(path: string) {
	return hex(await Bun.file(path).bytes());
}
async function fingerprint(inputs: string[]) {
	const out: string[] = [];
	for (const path of inputs) out.push(`${path} ${await checksum(path)}`);
	return hex(new TextEncoder().encode(out.join("\n")));
}
export const wasmFingerprint = () => fingerprint(physics);
export async function sources() {
	if ((await Bun.file("dist/wasm.sha256").text()) !== (await wasmFingerprint()))
		throw new Error("Stale Wasm. Run a full web build.");
	return fingerprint(inputs);
}
export async function validateBuild() {
	const bytes = await Bun.file(BUNDLE_HTML).bytes();
	const head = new TextDecoder().decode(bytes.subarray(0, 1024));
	const built = head.match(/name="build" content="([a-f0-9]{64})"/)?.[1];
	if (!built || built !== (await sources()))
		throw new Error("Offline drive is stale. Rebuild it before publishing.");
	return built;
}
