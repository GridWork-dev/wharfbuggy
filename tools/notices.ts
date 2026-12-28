// Generate full verbatim third-party licence and notice texts from installed
// JS dependencies (package.json / node_modules), the linked Rust 1.97.1 runtime
// (standard library + compiler_builtins + dlmalloc), and compiled-in wasm32
// Cargo registry crates (sim/Cargo.toml / sim/Cargo.lock / Cargo cache +
// pinned upstream files in third_party/licenses/). No synthetic or borrowed text.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { APP_NAME, BUNDLE_HTML, SIM_CRATE } from "../brand";

export interface NoticeFile {
	filename: string;
	text: string;
	source?: string;
}

export interface DependencyNotice {
	ecosystem: "javascript" | "rust-runtime" | "rust-wasm";
	name: string;
	version: string;
	spdx: string;
	repository: string;
	note?: string;
	files: NoticeFile[];
}

export interface NoticeBundle {
	appName: string;
	projectLicense: string;
	dependencies: DependencyNotice[];
}

const LICENSE_FILE_RE =
	/(?:^|[-_.])(licen[cs]e|copying|notice|unlicense)(?:$|[-_.])/i;

export const PINNED_UPSTREAM_CRATE_LICENSES: Record<
	string,
	{ filename: string; repoFile: string; upstreamUrl: string }[]
> = {
	"parry3d@0.31.1": [
		{
			filename: "LICENSE",
			repoFile: "third_party/licenses/parry3d-0.31.1-LICENSE",
			upstreamUrl:
				"https://github.com/dimforge/parry/blob/3383f51cbbe9af70565427e7a66c605e1557c1fc/LICENSE",
		},
	],
	"rapier3d@0.36.1": [
		{
			filename: "LICENSE",
			repoFile: "third_party/licenses/rapier3d-0.36.1-LICENSE",
			upstreamUrl:
				"https://github.com/dimforge/rapier/blob/475caa3ff4646fd9a796b67d14116256f4962bc7/LICENSE",
		},
	],
	"profiling@1.0.18": [
		{
			filename: "LICENSE-APACHE",
			repoFile: "third_party/licenses/profiling-1.0.18-LICENSE-APACHE",
			upstreamUrl:
				"https://github.com/aclysma/profiling/blob/8271551172eb6fa4cba47369aedd93790c623df9/LICENSE-APACHE",
		},
		{
			filename: "LICENSE-MIT",
			repoFile: "third_party/licenses/profiling-1.0.18-LICENSE-MIT",
			upstreamUrl:
				"https://github.com/aclysma/profiling/blob/8271551172eb6fa4cba47369aedd93790c623df9/LICENSE-MIT",
		},
	],
	"rstar@0.13.1": [
		{
			filename: "LICENSE-APACHE",
			repoFile: "third_party/licenses/rstar-0.13.1-LICENSE-APACHE",
			upstreamUrl:
				"https://github.com/georust/rstar/blob/72ca121d1c0f835e1a3bb975d45fd1b115da1b95/LICENSE-APACHE",
		},
		{
			filename: "LICENSE-MIT",
			repoFile: "third_party/licenses/rstar-0.13.1-LICENSE-MIT",
			upstreamUrl:
				"https://github.com/georust/rstar/blob/72ca121d1c0f835e1a3bb975d45fd1b115da1b95/LICENSE-MIT",
		},
	],
};

/** Code in web/ that follows somebody else's source closely enough to carry its notice. */
export const ADAPTED_SOURCES = [
	{
		name: "noise.js",
		version: "9de8f01",
		spdx: "MIT",
		repository: "https://github.com/zacharydenton/noise.js",
		note: "The pink and brown noise formulas in web/sound-voices.ts match this source.",
		files: [
			{
				filename: "LICENSE",
				repoFile: "third_party/licenses/noise.js-9de8f01-LICENSE",
			},
		],
	},
] as const;

export const RUST_RUNTIME_ENTRIES = [
	{
		name: "rust-std",
		version: "1.97.1",
		spdx: "(Apache-2.0 OR MIT) AND Unicode-3.0",
		repository: "https://github.com/rust-lang/rust/tree/1.97.1",
		note: "Linked Rust 1.97.1 standard library runtime (std, core, alloc, panic_abort) from toolchain COPYRIGHT-library.html and licenses/.",
		files: [
			{
				filename: "COPYRIGHT-library (in-tree)",
				repoFile: "third_party/licenses/rust-1.97.1-std-COPYRIGHT.txt",
			},
			{
				filename: "Apache-2.0.txt",
				repoFile: "third_party/licenses/rust-1.97.1-Apache-2.0.txt",
			},
			{
				filename: "MIT.txt",
				repoFile: "third_party/licenses/rust-1.97.1-MIT.txt",
			},
			{
				filename: "Unicode-3.0.txt",
				repoFile: "third_party/licenses/rust-1.97.1-Unicode-3.0.txt",
			},
		],
	},
	{
		name: "compiler_builtins",
		version: "1.97.1",
		spdx: "MIT AND (Apache-2.0 WITH LLVM-exception)",
		repository:
			"https://github.com/rust-lang/rust/tree/1.97.1/library/compiler-builtins",
		note: "Linked with the Rust 1.97.1 runtime. Its maths functions (libm) come from musl and FreeBSD and carry their own notices, which also cover the libm 0.2.16 crate.",
		files: [
			{
				filename: "LICENSE.txt",
				repoFile: "third_party/licenses/rust-1.97.1-compiler-builtins-LICENSE.txt",
			},
			{
				filename: "libm/LICENSE.txt",
				repoFile:
					"third_party/licenses/rust-1.97.1-compiler-builtins-libm-LICENSE.txt",
			},
			{
				filename: "notices in single files",
				repoFile: "third_party/licenses/libm-file-notices.txt",
			},
		],
	},
	{
		name: "dlmalloc",
		version: "0.2.13",
		spdx: "MIT OR Apache-2.0",
		repository: "https://crates.io/crates/dlmalloc/0.2.13",
		note: "Linked wasm32-unknown-unknown allocator from the Rust 1.97.1 toolchain COPYRIGHT-library.html.",
		files: [
			{
				filename: "LICENSE-APACHE",
				repoFile: "third_party/licenses/rust-1.97.1-dlmalloc-0.2.13-LICENSE-APACHE.txt",
			},
			{
				filename: "LICENSE-MIT",
				repoFile: "third_party/licenses/rust-1.97.1-dlmalloc-0.2.13-LICENSE-MIT.txt",
			},
		],
	},
] as const;

function readText(filePath: string): string {
	return readFileSync(filePath, "utf8").replace(/\r\n/g, "\n").trim();
}

function readNoticeFiles(dir: string): NoticeFile[] {
	const entries = readdirSync(dir)
		.filter((name) => {
			if (!LICENSE_FILE_RE.test(name)) return false;
			return statSync(join(dir, name)).isFile();
		})
		.sort();
	return entries.map((filename) => ({
		filename,
		text: readText(join(dir, filename)),
	}));
}

function runSync(command: string[]): string {
	const res = Bun.spawnSync(command, {
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
	});
	if (res.exitCode !== 0) {
		throw new Error(
			`${command.join(" ")} exited ${res.exitCode}: ${res.stderr.toString()}`,
		);
	}
	return res.stdout.toString();
}

function verifyToolchainCopyright(rootDir: string): void {
	const res = Bun.spawnSync(["rustc", "--print", "sysroot"], {
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
	});
	if (res.exitCode !== 0) return;
	const sysroot = res.stdout.toString().trim();
	const libHtml = join(sysroot, "share/doc/rust/COPYRIGHT-library.html");
	if (!existsSync(libHtml)) return;
	const htmlText = readFileSync(libHtml, "utf8");
	if (!htmlText.includes("dlmalloc-0.2.13")) {
		throw new Error(
			"Installed Rust toolchain COPYRIGHT-library.html does not match pinned dlmalloc-0.2.13; refresh third_party/licenses/rust-*.",
		);
	}
	for (const name of ["Apache-2.0.txt", "MIT.txt", "Unicode-3.0.txt"]) {
		const sysFile = join(sysroot, "share/doc/rust/licenses", name);
		const repoFile = join(rootDir, "third_party/licenses", `rust-1.97.1-${name}`);
		if (existsSync(sysFile) && readText(sysFile) !== readText(repoFile)) {
			throw new Error(`Pinned ${repoFile} differs from installed ${sysFile}`);
		}
	}
}

export function validateBundle(bundle: NoticeBundle): void {
	if (!bundle.projectLicense.trim()) {
		throw new Error("Missing project LICENSE text");
	}
	if (bundle.dependencies.length === 0) {
		throw new Error("No shipped dependencies found");
	}
	for (const dep of bundle.dependencies) {
		const validFiles = dep.files.filter((f) => f.text.trim().length > 0);
		if (validFiles.length === 0) {
			throw new Error(
				`Shipped dependency ${dep.ecosystem}:${dep.name}@${dep.version} has no licence text`,
			);
		}
		if (validFiles.length !== dep.files.length) {
			throw new Error(
				`Shipped dependency ${dep.ecosystem}:${dep.name}@${dep.version} has an empty licence file`,
			);
		}
	}
}

interface CargoPackage {
	name: string;
	version: string;
	license: string | null;
	repository: string | null;
	manifest_path: string;
}

export function collectNotices(rootDir = process.cwd()): NoticeBundle {
	const projectLicense = readText(join(rootDir, "LICENSE"));

	const pkgJson = JSON.parse(
		readFileSync(join(rootDir, "package.json"), "utf8"),
	) as { dependencies?: Record<string, string> };

	const dependencies: DependencyNotice[] = [];

	// 1. Shipped JavaScript runtime dependencies from package.json
	for (const depName of Object.keys(pkgJson.dependencies ?? {}).sort()) {
		const depDir = join(rootDir, "node_modules", depName);
		const meta = JSON.parse(
			readFileSync(join(depDir, "package.json"), "utf8"),
		) as {
			name: string;
			version: string;
			license?: string;
			repository?: string | { url?: string };
		};
		const repo =
			typeof meta.repository === "string"
				? meta.repository
				: (meta.repository?.url ?? "");
		dependencies.push({
			ecosystem: "javascript",
			name: meta.name,
			version: meta.version,
			spdx: meta.license ?? "",
			repository: repo.replace(/^git\+/, "").replace(/\.git$/, ""),
			files: readNoticeFiles(depDir),
		});
	}

	for (const source of ADAPTED_SOURCES) {
		dependencies.push({
			ecosystem: "javascript",
			name: source.name,
			version: source.version,
			spdx: source.spdx,
			repository: source.repository,
			note: source.note,
			files: source.files.map((f) => ({
				filename: f.filename,
				text: readText(join(rootDir, f.repoFile)),
				source: f.repoFile,
			})),
		});
	}

	// 2. Linked Rust 1.97.1 standard-library runtime (std, core, alloc, panic_abort, compiler_builtins, dlmalloc)
	verifyToolchainCopyright(rootDir);
	for (const rt of RUST_RUNTIME_ENTRIES) {
		dependencies.push({
			ecosystem: "rust-runtime",
			name: rt.name,
			version: rt.version,
			spdx: rt.spdx,
			repository: rt.repository,
			note: rt.note,
			files: rt.files.map((f) => ({
				filename: f.filename,
				text: readText(join(rootDir, f.repoFile)),
				source: f.repoFile,
			})),
		});
	}

	// 3. Cargo registry crates compiled into wasm32-unknown-unknown (normal runtime edges only)
	const treeOut = runSync([
		"cargo",
		"tree",
		"--manifest-path",
		join(rootDir, "sim/Cargo.toml"),
		"--locked",
		"--target",
		"wasm32-unknown-unknown",
		"--edges",
		"normal,no-proc-macro",
		"--prefix",
		"none",
		"--format",
		"{p}",
	]);
	const wanted = new Set<string>();
	for (const rawLine of treeOut.split("\n")) {
		const line = rawLine.replace(/\s*\(\*\)\s*$/, "").trim();
		const match = /^([A-Za-z0-9_-]+)\s+v([^\s]+)/.exec(line);
		if (!match) continue;
		const [, name, version] = match;
		if (name === SIM_CRATE) continue;
		wanted.add(`${name}@${version}`);
	}

	const metadata = JSON.parse(
		runSync([
			"cargo",
			"metadata",
			"--manifest-path",
			join(rootDir, "sim/Cargo.toml"),
			"--locked",
			"--filter-platform",
			"wasm32-unknown-unknown",
			"--format-version",
			"1",
		]),
	) as { packages: CargoPackage[] };

	const rustPackages = metadata.packages
		.filter((p) => wanted.has(`${p.name}@${p.version}`))
		.sort((a, b) =>
			a.name === b.name
				? a.version.localeCompare(b.version)
				: a.name.localeCompare(b.name),
		);

	if (rustPackages.length !== wanted.size) {
		throw new Error(
			`Resolved ${rustPackages.length} of ${wanted.size} wasm32 crates from cargo metadata`,
		);
	}

	for (const pkg of rustPackages) {
		const id = `${pkg.name}@${pkg.version}`;
		const crateDir = dirname(pkg.manifest_path);
		let files = readNoticeFiles(crateDir);
		if (files.length === 0) {
			const pinned = PINNED_UPSTREAM_CRATE_LICENSES[id];
			if (pinned) {
				files = pinned.map((entry) => ({
					filename: entry.filename,
					text: readText(join(rootDir, entry.repoFile)),
					source: entry.upstreamUrl,
				}));
			}
		}
		dependencies.push({
			ecosystem: "rust-wasm",
			name: pkg.name,
			version: pkg.version,
			spdx: pkg.license ?? "",
			repository: pkg.repository ?? "",
			note:
				pkg.name === "wasm-bindgen"
					? "Covers both the Rust crate and the wasm-bindgen-generated JS glue bundled in the HTML."
					: undefined,
			files,
		});
	}

	const bundle: NoticeBundle = {
		appName: APP_NAME,
		projectLicense,
		dependencies,
	};
	validateBundle(bundle);
	return bundle;
}

function groupNoticeTexts(deps: DependencyNotice[]) {
	const grouped = new Map<string, string[]>();
	for (const dep of deps) {
		for (const file of dep.files) {
			const src = file.source ? ` — ${file.source}` : "";
			const label = `${dep.name} ${dep.version} (${file.filename}${src})`;
			const list = grouped.get(file.text);
			if (list) list.push(label);
			else grouped.set(file.text, [label]);
		}
	}
	return grouped;
}

export function formatNoticesText(bundle: NoticeBundle): string {
	validateBundle(bundle);
	const lines: string[] = [];
	lines.push(`${bundle.appName} — Licences & Third-Party Notices`);
	lines.push("=".repeat(60));
	lines.push("");
	lines.push(`1. ${bundle.appName} (Project Licence)`);
	lines.push("-".repeat(40));
	lines.push(bundle.projectLicense);
	lines.push("");

	const jsDeps = bundle.dependencies.filter(
		(d) => d.ecosystem === "javascript",
	);
	const rtDeps = bundle.dependencies.filter(
		(d) => d.ecosystem === "rust-runtime",
	);
	const rustDeps = bundle.dependencies.filter(
		(d) => d.ecosystem === "rust-wasm",
	);

	lines.push(
		`2. Shipped JavaScript Dependencies and Adapted Code (${jsDeps.length})`,
	);
	lines.push("-".repeat(40));
	for (const dep of jsDeps) {
		lines.push(`${dep.name} ${dep.version} (${dep.spdx})`);
		if (dep.repository) lines.push(`Source: ${dep.repository}`);
		if (dep.note) lines.push(`Note: ${dep.note}`);
		for (const file of dep.files) {
			lines.push("");
			lines.push(`--- ${dep.name} ${dep.version} :: ${file.filename} ---`);
			lines.push(file.text);
		}
		lines.push("");
	}

	lines.push(
		`3. Linked Rust 1.97.1 Runtime (${rtDeps.length} entries: standard library, compiler_builtins, dlmalloc)`,
	);
	lines.push("-".repeat(40));
	for (const dep of rtDeps) {
		lines.push(`- ${dep.name} ${dep.version} — ${dep.spdx} | ${dep.repository}`);
		if (dep.note) lines.push(`  Note: ${dep.note}`);
	}
	lines.push("");

	lines.push(
		`4. Cargo Registry Crates Resolved for wasm32-unknown-unknown & wasm-bindgen Glue (${rustDeps.length})`,
	);
	lines.push("-".repeat(40));
	lines.push(
		"Normal runtime dependencies resolved from sim/Cargo.toml + sim/Cargo.lock for target wasm32-unknown-unknown.",
	);
	lines.push("");
	for (const dep of rustDeps) {
		const meta = [dep.spdx, dep.repository].filter(Boolean).join(" | ");
		lines.push(`- ${dep.name} ${dep.version} — ${meta}`);
		if (dep.note) lines.push(`  Note: ${dep.note}`);
	}
	lines.push("");

	const grouped = groupNoticeTexts([...rtDeps, ...rustDeps]);
	lines.push("Verbatim Rust Runtime & Crate Licence Texts");
	lines.push("-".repeat(40));
	let section = 0;
	for (const [text, labels] of grouped) {
		section++;
		lines.push("");
		lines.push(`[Rust Notice ${section}] Applies to:`);
		for (const label of labels) lines.push(`  * ${label}`);
		lines.push("");
		lines.push(text);
	}
	lines.push("");
	return lines.join("\n");
}

export function formatNoticesMarkdown(bundle: NoticeBundle): string {
	validateBundle(bundle);
	const jsDeps = bundle.dependencies.filter(
		(d) => d.ecosystem === "javascript",
	);
	const rtDeps = bundle.dependencies.filter(
		(d) => d.ecosystem === "rust-runtime",
	);
	const rustDeps = bundle.dependencies.filter(
		(d) => d.ecosystem === "rust-wasm",
	);
	const lines: string[] = [];
	lines.push("# Third-Party Notices");
	lines.push("");
	lines.push(
		`Generated from \`package.json\`, \`bun.lock\`, \`sim/Cargo.toml\`, \`sim/Cargo.lock\`, the Rust 1.97.1 toolchain copyright notices, and pinned upstream licence files in \`third_party/licenses/\` for \`${BUNDLE_HTML}\` (${jsDeps.length - ADAPTED_SOURCES.length} JavaScript runtime package, ${ADAPTED_SOURCES.length} source that code in \`web/\` follows, ${rtDeps.length} linked Rust 1.97.1 runtime entries, and ${rustDeps.length} Cargo registry crates resolved for \`wasm32-unknown-unknown\`, including \`wasm-bindgen\` JS glue). The same verbatim texts are embedded inside \`${BUNDLE_HTML}\` behind the in-page **Licences** link.`,
	);
	lines.push("");
	lines.push("## 1. Shipped JavaScript Dependencies and Adapted Code");
	lines.push("");
	for (const dep of jsDeps) {
		lines.push(`### \`${dep.name}\` (${dep.version})`);
		lines.push("");
		lines.push(`- **Licence:** \`${dep.spdx}\``);
		if (dep.repository) lines.push(`- **Source:** ${dep.repository}`);
		if (dep.note) lines.push(`- **Note:** ${dep.note}`);
		for (const file of dep.files) {
			lines.push("");
			lines.push(`#### Verbatim \`${file.filename}\``);
			lines.push("");
			lines.push("```text");
			lines.push(file.text);
			lines.push("```");
		}
		lines.push("");
	}

	lines.push("## 2. Linked Rust 1.97.1 Runtime");
	lines.push("");
	lines.push("| Component | Version | Licence | Source |");
	lines.push("| --- | --- | --- | --- |");
	for (const dep of rtDeps) {
		const note = dep.note ? ` *(${dep.note})*` : "";
		lines.push(
			`| \`${dep.name}\` | ${dep.version} | ${dep.spdx}${note} | ${dep.repository} |`,
		);
	}
	lines.push("");

	lines.push(
		"## 3. Cargo Registry Crates Resolved for `wasm32-unknown-unknown` & `wasm-bindgen` Glue",
	);
	lines.push("");
	lines.push(
		"Normal runtime crates resolved for `wasm32-unknown-unknown` (host-only build scripts, dev-dependencies, and proc-macros are excluded):",
	);
	lines.push("");
	lines.push("| Crate | Version | Licence | Repository |");
	lines.push("| --- | --- | --- | --- |");
	for (const dep of rustDeps) {
		const note = dep.note ? ` *(${dep.note})*` : "";
		lines.push(
			`| \`${dep.name}\` | ${dep.version} | ${dep.spdx}${note} | ${dep.repository} |`,
		);
	}
	lines.push("");

	const grouped = groupNoticeTexts([...rtDeps, ...rustDeps]);
	lines.push("### Verbatim Rust Runtime & Crate Licence Texts");
	lines.push("");
	let section = 0;
	for (const [text, labels] of grouped) {
		section++;
		lines.push(`#### Notice ${section}`);
		lines.push("");
		lines.push(`Applies to: ${labels.map((l) => `\`${l}\``).join("; ")}`);
		lines.push("");
		lines.push("```text");
		lines.push(text);
		lines.push("```");
		lines.push("");
	}
	return lines.join("\n");
}

if (import.meta.main) {
	const bundle = collectNotices();
	const writeRepoFile = Bun.argv.includes("--write-md");
	const txt = formatNoticesText(bundle);
	await Bun.write("dist/notices.txt", txt);
	if (writeRepoFile) {
		await Bun.write("THIRD_PARTY_NOTICES.md", formatNoticesMarkdown(bundle));
	}
	process.stdout.write(
		`${JSON.stringify({
			dependencies: bundle.dependencies.length,
			bytes: txt.length,
			wroteMarkdown: writeRepoFile,
		})}\n`,
	);
}
