import { APP_NAME, BUNDLE_HTML } from "../brand";
import { checksum, sources } from "./digest";
import { collectNotices, formatNoticesText } from "./notices";

// Repack after art or browser changes using the current Wasm bindings.
const build = await Bun.build({
	entrypoints: ["web/main.ts"],
	target: "browser",
	format: "iife",
	minify: true,
	throw: true,
});
if (build.outputs.length !== 1)
	throw new Error("Expected a single browser bundle");
async function pack(file: string) {
	return Buffer.from(
		Bun.gzipSync(new Uint8Array(await Bun.file(file).arrayBuffer()), {
			level: 9,
		}),
	).toString("base64");
}
const bundle = (await build.outputs[0].text()).replaceAll(
	/<\/script/gi,
	"<\\/script",
);
const notices = formatNoticesText(collectNotices()).replaceAll(
	/<\/script/gi,
	"<\\/script",
);
await Bun.write("dist/notices.txt", notices);
const style = await Bun.file("web/drive.css").text();
const html = (await Bun.file("web/index.html").text())
	.replaceAll("__APP_NAME__", APP_NAME)
	.replace(
		"<head>",
		`<head><meta name="build" content="${await sources()}"><meta name="scene" content="${await checksum("assets/scene.json")}">`,
	)
	.replace("/*__STYLE__*/", () => style)
	.replace("__NOTICES__", () => notices)
	.replace("__WASM__", await pack("dist/drive_bg.wasm"))
	.replace("__SCENE__", await pack("assets/scene.json"))
	.replace("__BUNDLE__", () => bundle);
async function write(page: string) {
	const bytes = await Bun.write(BUNDLE_HTML, page);
	process.stdout.write(
		`${JSON.stringify({
			file: BUNDLE_HTML,
			bytes,
			gzipBytes: Bun.gzipSync(Buffer.from(page)).byteLength,
		})}\n`,
	);
}
await write(html);
