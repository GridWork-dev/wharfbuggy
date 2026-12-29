import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { BUNDLE_HTML, SIM_CRATE } from "../brand";
import {
	collectNotices,
	formatNoticesText,
	validateBundle,
	type NoticeBundle,
} from "./notices";

interface ExpectedEntry {
	id: string;
	display: string;
	requiredTexts: string[];
}

const LICENSE_FILE_RE =
	/(?:^|[-_.])(licen[cs]e|copying|notice|unlicense)(?:$|[-_.])/i;

const EXPECTED_RUNTIME_FILES: {
	name: string;
	version: string;
	files: string[];
}[] = [
	{
		name: "rust-std",
		version: "1.97.1",
		files: [
			"third_party/licenses/rust-1.97.1-std-COPYRIGHT.txt",
			"third_party/licenses/rust-1.97.1-Apache-2.0.txt",
			"third_party/licenses/rust-1.97.1-MIT.txt",
			"third_party/licenses/rust-1.97.1-Unicode-3.0.txt",
		],
	},
	{
		name: "compiler_builtins",
		version: "1.97.1",
		files: [
			"third_party/licenses/rust-1.97.1-compiler-builtins-LICENSE.txt",
			"third_party/licenses/rust-1.97.1-compiler-builtins-libm-LICENSE.txt",
			"third_party/licenses/libm-file-notices.txt",
		],
	},
	{
		name: "noise.js",
		version: "9de8f01",
		files: ["third_party/licenses/noise.js-9de8f01-LICENSE"],
	},
	{
		name: "dlmalloc",
		version: "0.2.13",
		files: [
			"third_party/licenses/rust-1.97.1-dlmalloc-0.2.13-LICENSE-APACHE.txt",
			"third_party/licenses/rust-1.97.1-dlmalloc-0.2.13-LICENSE-MIT.txt",
		],
	},
];

const EXPECTED_PINNED_CRATES: Record<string, string[]> = {
	"parry3d@0.31.1": ["third_party/licenses/parry3d-0.31.1-LICENSE"],
	"rapier3d@0.36.1": ["third_party/licenses/rapier3d-0.36.1-LICENSE"],
	"profiling@1.0.18": [
		"third_party/licenses/profiling-1.0.18-LICENSE-APACHE",
		"third_party/licenses/profiling-1.0.18-LICENSE-MIT",
	],
	"rstar@0.13.1": [
		"third_party/licenses/rstar-0.13.1-LICENSE-APACHE",
		"third_party/licenses/rstar-0.13.1-LICENSE-MIT",
	],
};

function readTrimmed(path: string): string {
	return readFileSync(path, "utf8").replace(/\r\n/g, "\n").trim();
}

function runSync(command: string[]): string {
	const res = Bun.spawnSync(command, {
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
	});
	if (res.exitCode !== 0) {
		throw new Error(`${command.join(" ")} failed: ${res.stderr.toString()}`);
	}
	return res.stdout.toString();
}

/** Independently derive every expected JS, Rust-runtime, and wasm32-crate entry. */
function deriveExpectedEntries(): ExpectedEntry[] {
	const expected: ExpectedEntry[] = [];

	// 1. JS runtime dependencies from package.json + node_modules
	const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
		dependencies?: Record<string, string>;
	};
	for (const depName of Object.keys(pkg.dependencies ?? {}).sort()) {
		const dir = join("node_modules", depName);
		const meta = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
			name: string;
			version: string;
		};
		const files = readdirSync(dir)
			.filter((f) => LICENSE_FILE_RE.test(f) && statSync(join(dir, f)).isFile())
			.sort();
		if (files.length === 0) throw new Error(`No licence files in ${dir}`);
		expected.push({
			id: `${meta.name}@${meta.version}`,
			display: `${meta.name} ${meta.version}`,
			requiredTexts: files.map((f) => readTrimmed(join(dir, f))),
		});
	}

	// 2. Linked Rust 1.97.1 runtime entries (std/core/alloc/panic_abort/compiler_builtins + dlmalloc)
	for (const rt of EXPECTED_RUNTIME_FILES) {
		expected.push({
			id: `${rt.name}@${rt.version}`,
			display: `${rt.name} ${rt.version}`,
			requiredTexts: rt.files.map((f) => readTrimmed(f)),
		});
	}

	// 3. Independent wasm32-unknown-unknown Cargo graph (normal runtime crates only)
	const tree = runSync([
		"cargo",
		"tree",
		"--manifest-path",
		"sim/Cargo.toml",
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
	for (const raw of tree.split("\n")) {
		const m = /^([A-Za-z0-9_-]+)\s+v([^\s]+)/.exec(
			raw.replace(/\s*\(\*\)\s*$/, "").trim(),
		);
		if (m && m[1] !== SIM_CRATE) wanted.add(`${m[1]}@${m[2]}`);
	}

	const meta = JSON.parse(
		runSync([
			"cargo",
			"metadata",
			"--manifest-path",
			"sim/Cargo.toml",
			"--locked",
			"--filter-platform",
			"wasm32-unknown-unknown",
			"--format-version",
			"1",
		]),
	) as {
		packages: { name: string; version: string; manifest_path: string }[];
	};

	const pkgs = meta.packages.filter((p) => wanted.has(`${p.name}@${p.version}`));
	if (pkgs.length !== wanted.size) {
		throw new Error(`Expected ${wanted.size} wasm32 crates, found ${pkgs.length}`);
	}

	for (const p of pkgs) {
		const id = `${p.name}@${p.version}`;
		const dir = dirname(p.manifest_path);
		const diskFiles = readdirSync(dir)
			.filter((f) => LICENSE_FILE_RE.test(f) && statSync(join(dir, f)).isFile())
			.sort();
		const texts =
			diskFiles.length > 0
				? diskFiles.map((f) => readTrimmed(join(dir, f)))
				: (EXPECTED_PINNED_CRATES[id] ?? []).map((f) => readTrimmed(f));
		if (texts.length === 0) {
			throw new Error(`No independent licence source for ${id}`);
		}
		expected.push({
			id,
			display: `${p.name} ${p.version}`,
			requiredTexts: texts,
		});
	}

	return expected;
}

/** Verify a rendered notices text covers every independently expected entry and its own licence text. */
function assertRenderedCompleteness(
	rendered: string,
	expected: ExpectedEntry[],
): void {
	const projectLicense = readTrimmed("LICENSE");
	expect(rendered).toContain(projectLicense);

	for (const entry of expected) {
		// Entry must appear in its summary/header AND in a notice body block
		expect(rendered).toContain(entry.display);
		const hasNoticeAttachment =
			rendered.includes(`--- ${entry.display} ::`) ||
			rendered.includes(`* ${entry.display} (`);
		expect(hasNoticeAttachment).toBe(true);

		// Every required verbatim licence/notice text for this entry must be present,
		// and at least one file must carry full licence/notice prose (> 100 chars).
		expect(
			entry.requiredTexts.some((t) => t.length > 100),
		).toBe(true);
		for (const text of entry.requiredTexts) {
			expect(text.length).toBeGreaterThan(0);
			expect(rendered).toContain(text);
		}
	}
}

describe("third-party licence notices", () => {
	test("fails when any shipped dependency has no licence text", () => {
		const missing: NoticeBundle = {
			appName: "TestApp",
			projectLicense: "MIT License",
			dependencies: [
				{
					ecosystem: "rust-wasm",
					name: "missing-license-crate",
					version: "0.1.0",
					spdx: "Apache-2.0",
					repository: "",
					files: [],
				},
			],
		};
		expect(() => validateBundle(missing)).toThrow(/no licence text/i);

		const emptyFile: NoticeBundle = {
			...missing,
			dependencies: [
				{
					ecosystem: "javascript",
					name: "empty-license-pkg",
					version: "1.0.0",
					spdx: "MIT",
					repository: "",
					files: [{ filename: "LICENSE", text: "   \n  " }],
				},
			],
		};
		expect(() => validateBundle(emptyFile)).toThrow(/no licence text/i);
	});

	test("generated notices and standalone HTML cover independent wasm32 graph, Rust 1.97.1 runtime, and each entry's own verbatim text", () => {
		const expected = deriveExpectedEntries();
		expect(expected.length).toBeGreaterThanOrEqual(48);

		const rendered = formatNoticesText(collectNotices());
		assertRenderedCompleteness(rendered, expected);

		// Verify real upstream copyright lines (never borrowed or author-email fallbacks)
		expect(rendered).toContain(
			"Copyright (c) 2020 Philip Degarmo and other contributors",
		);
		expect(rendered).toContain(
			"Copyright (c) 2018 The rstar project developers",
		);
		expect(rendered).toContain("Copyright (c) 2014 Alex Crichton");
		expect(rendered).toContain("The Rust Project Developers");
		expect(rendered).toContain("1991-2024 Unicode, Inc");
		expect(rendered).toContain("compiler_builtins");
		expect(rendered).toContain("LLVM Exceptions to the Apache 2.0 License");
		for (const file of ["sinf", "cosf", "powf", "expf"])
			expect(rendered).toContain(`libm/src/math/${file}.rs`);
		expect(rendered).toContain("Developed at SunPro, a Sun Microsystems, Inc. business.");
		expect(rendered).toContain("Copyright (c) 2013 Zach Denton");
		// A notice that asks for its disclaimer must bring the disclaimer along.
		const collected = readTrimmed("third_party/licenses/libm-file-notices.txt");
		const withConditions = collected
			.split("\n".concat("=".repeat(72), "\n"))
			.filter((notice) => notice.includes("the following disclaimer"));
		expect(withConditions.length).toBeGreaterThan(0);
		for (const notice of withConditions)
			expect(notice).toContain("SUCH DAMAGE.");
		expect(rendered).toContain("wasm-bindgen-generated JS glue");

		if (existsSync(BUNDLE_HTML)) {
			const html = readFileSync(BUNDLE_HTML, "utf8");
			expect(html).toContain('id="licences-link"');
			const match =
				/<script type="text\/plain" id="notices">([\s\S]*?)<\/script>/.exec(
					html,
				);
			expect(match).not.toBeNull();
			const embedded = (match?.[1] ?? "").replaceAll("<\\/script", "</script");
			assertRenderedCompleteness(embedded, expected);
		}
	});

	test("storage notice keeps the tuning-mat Licences link outside its text node", () => {
		const html = readFileSync("web/index.html", "utf8");
		expect(html).toMatch(
			/<p id="save"><span id="save-text">[^<]+<\/span>\s*<a href="#licences" id="licences-mat-link">Licences<\/a><\/p>/,
		);
		const pitSource = readFileSync("web/pit.ts", "utf8");
		expect(pitSource).toContain('el("save-text").textContent');
		expect(pitSource).not.toContain('el("save").textContent');
	});
});
