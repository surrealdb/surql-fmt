import { rolldown } from "rolldown";

// Library
const library = await rolldown({
	input: "./src/lib.ts",
});

await library.write({ format: "esm", file: "./dist/surql-fmt.mjs" });
await library.write({ format: "cjs", file: "./dist/surql-fmt.cjs" });

// CLI
const cli = await rolldown({
	input: "./src/cli.ts",
	external: [/^node:/],
	platform: "node",
});

await cli.write({ format: "esm", file: "./dist/surql-fmt-cli.js" });

// Library declarations
const task = Bun.spawn(
	[
		"bunx",
		"dts-bundle-generator",
		"-o",
		"./dist/surql-fmt.d.ts",
		"./src/lib.ts",
		"--no-check",
		"--export-referenced-types",
		"false",
	],
	{
		stdout: "inherit",
		stderr: "inherit",
		async onExit(_, exitCode) {
			if (exitCode !== 0) process.exit(exitCode);
		},
	},
);

await task.exited;
