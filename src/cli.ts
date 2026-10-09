#!/usr/bin/env node

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Command, InvalidArgumentError } from "commander";
import { version } from "../package.json";
import { type FormatOptions, FormatSyntaxError, format } from "./lib";

function parsePositiveInt(value: string): number {
	const n = Number.parseInt(value, 10);
	if (Number.isNaN(n) || n < 1) throw new InvalidArgumentError("must be a positive integer");
	return n;
}

function parseNonNegativeInt(value: string): number {
	const n = Number.parseInt(value, 10);
	if (Number.isNaN(n) || n < 0) throw new InvalidArgumentError("must be a non-negative integer");
	return n;
}

function parseIndentChar(value: string): string {
	if (value === "space") return " ";
	if (value === "tab") return "\t";
	throw new InvalidArgumentError("must be 'space' or 'tab'");
}

const program = new Command();

program
	.name("surqlfmt")
	.version(version, "-v, --version")
	.description("A SurrealQL Formatter")
	.argument("[files...]", "one or more .surql files to format (reads stdin when omitted)")
	.option("-s, --stdin", "read from stdin")
	.option("-o, --output <file>", "write output to a file instead of stdout")
	.option("-w, --write", "format files in-place (overwrite the input files)")
	.option("-c, --check", "check if files are already formatted, exit 1 if not")
	.option("-q, --quiet", "don't print anything to stdout")
	.option("--indent <n>", "indentation width", parseNonNegativeInt)
	.option("--indent-char <char>", "indentation character: 'space' or 'tab'", parseIndentChar)
	.option("--max-line-length <n>", "preferred maximum line length", parsePositiveInt)
	.addHelpText(
		"after",
		"\nExamples:\n  surqlfmt query.surql\n  surqlfmt --check src/**/*.surql\n  cat query.surql | surqlfmt --stdin\n  surqlfmt --write --indent 4 --indent-char tab *.surql",
	)
	.action(run);

program.parse();

interface CliOptions {
	stdin?: boolean;
	output?: string;
	write?: boolean;
	check?: boolean;
	indent?: number;
	indentChar?: string;
	maxLineLength?: number;
	quiet?: boolean;
}

function run(files: string[], opts: CliOptions): void {
	if (!opts.stdin && files.length === 0) {
		program.help();
	}
	if (opts.stdin && files.length > 0) {
		program.error("--stdin cannot be used with input files");
	}
	if (opts.write && opts.output) {
		program.error("--write and --output cannot be used together");
	}
	if (opts.write && opts.check) {
		program.error("--write and --check cannot be used together");
	}
	if (opts.write && files.length === 0) {
		program.error("--write requires at least one input file");
	}
	if (opts.output && files.length > 1) {
		program.error("--output cannot be used with multiple input files");
	}

	function stdout(str: string): void {
		if (!opts.quiet) {
			process.stdout.write(str);
		}
	}

	function stderr(str: string): void {
		if (!opts.quiet) {
			process.stderr.write(str);
		}
	}

	function tryFormat(source: string, options: FormatOptions, label: string): string | null {
		try {
			return format(source, options);
		} catch (error) {
			if (!(error instanceof FormatSyntaxError)) throw error;
			stderr(`error: ${label}: ${error.message}\n`);
			return null;
		}
	}

	const fmtOptions: FormatOptions = {};

	if (opts.indent !== undefined) fmtOptions.indent = opts.indent;
	if (opts.indentChar !== undefined) fmtOptions.indentChar = opts.indentChar;
	if (opts.maxLineLength !== undefined) fmtOptions.maxLineLength = opts.maxLineLength;

	let exitCode = 0;

	if (opts.stdin) {
		let source: string;

		try {
			source = readFileSync(0, "utf8");
		} catch {
			program.error("failed to read from stdin");
			return;
		}

		const formatted = tryFormat(source, fmtOptions, "stdin");

		if (formatted === null) {
			exitCode = 1;
		} else if (opts.check) {
			if (formatted !== source) {
				stderr("stdin: not formatted\n");
				exitCode = 1;
			}
		} else if (opts.output) {
			writeFileSync(opts.output, formatted, "utf8");
		} else {
			stdout(formatted);
		}
	} else {
		for (const filePath of files) {
			if (!existsSync(filePath)) {
				stderr(`error: file not found: ${filePath}\n`);
				exitCode = 1;
				continue;
			}

			const source = readFileSync(filePath, "utf8");
			const formatted = tryFormat(source, fmtOptions, filePath);

			if (formatted === null) {
				exitCode = 1;
			} else if (opts.check) {
				if (formatted !== source) {
					stderr(`${filePath}: not formatted\n`);
					exitCode = 1;
				}
			} else if (opts.write) {
				if (formatted !== source) {
					writeFileSync(filePath, formatted, "utf8");
					stderr(`${filePath}: formatted\n`);
				}
			} else if (opts.output) {
				writeFileSync(opts.output, formatted, "utf8");
			} else {
				stdout(formatted);
			}
		}
	}

	process.exit(exitCode);
}
