import type { Doc } from "./doc";

const MODE_FLAT = 0;
const MODE_BREAK = 1;
type Mode = typeof MODE_FLAT | typeof MODE_BREAK;

interface PrintCommand {
	indent: number;
	mode: Mode;
	doc: Doc;
}

export interface PrintOptions {
	maxLineLength: number;
	indentStr: string;
}

export function printDoc(doc: Doc, options: PrintOptions): string {
	const { maxLineLength, indentStr } = options;
	const output: string[] = [];
	let position = 0;

	const lineSuffixes: PrintCommand[] = [];
	const stack: PrintCommand[] = [{ indent: 0, mode: MODE_BREAK, doc }];

	while (stack.length > 0) {
		const command = stack.pop();

		if (!command) break;

		const { indent: indentLevel, mode, doc: currentDoc } = command;

		if (typeof currentDoc === "string") {
			output.push(currentDoc);
			position += currentDoc.length;
			continue;
		}

		switch (currentDoc.type) {
			case "concat":
				for (let index = currentDoc.parts.length - 1; index >= 0; index--) {
					stack.push({ indent: indentLevel, mode, doc: currentDoc.parts[index] });
				}
				break;

			case "indent":
				stack.push({ indent: indentLevel + 1, mode, doc: currentDoc.contents });
				break;

			case "group": {
				const groupMode = currentDoc.shouldBreak
					? MODE_BREAK
					: mode === MODE_FLAT
						? MODE_FLAT
						: fits(currentDoc.contents, indentLevel, position, maxLineLength)
							? MODE_FLAT
							: MODE_BREAK;

				stack.push({ indent: indentLevel, mode: groupMode, doc: currentDoc.contents });
				break;
			}

			case "line":
				if (mode === MODE_FLAT) {
					output.push(" ");
					position += 1;
				} else {
					position = emitNewline(output, indentLevel, indentStr, lineSuffixes, stack);
				}
				break;

			case "softline":
				if (mode === MODE_BREAK) {
					position = emitNewline(output, indentLevel, indentStr, lineSuffixes, stack);
				}
				break;

			case "hardline":
				position = emitNewline(output, indentLevel, indentStr, lineSuffixes, stack);
				break;

			case "ifBreak":
				stack.push({
					indent: indentLevel,
					mode,
					doc: mode === MODE_BREAK ? currentDoc.breakContents : currentDoc.flatContents,
				});
				break;

			case "lineSuffix":
				lineSuffixes.push({ indent: indentLevel, mode, doc: currentDoc.contents });
				break;

			case "breakParent":
				break;
		}
	}

	flushLineSuffixesDirectly(lineSuffixes, output);

	return output.join("").replace(/[ \t]+\n/g, "\n");
}

/**
 * Emits a newline with indentation, flushing any pending line suffixes first.
 * Returns the new cursor position (indent width in characters).
 */
function emitNewline(
	output: string[],
	indentLevel: number,
	indentStr: string,
	lineSuffixes: PrintCommand[],
	stack: PrintCommand[],
): number {
	flushLineSuffixes(lineSuffixes, stack);
	output.push(`\n${indentStr.repeat(indentLevel)}`);

	return indentLevel * indentStr.length;
}

/** Moves pending line suffixes onto the print stack so they're emitted before the next newline. */
function flushLineSuffixes(suffixes: PrintCommand[], stack: PrintCommand[]): void {
	if (suffixes.length === 0) return;

	for (let index = suffixes.length - 1; index >= 0; index--) {
		stack.push(suffixes[index]);
	}

	suffixes.length = 0;
}

/** Flushes remaining line suffixes directly to output (used at end of document). */
function flushLineSuffixesDirectly(suffixes: PrintCommand[], output: string[]): void {
	for (const suffix of suffixes) {
		output.push(printDoc(suffix.doc, { maxLineLength: 999, indentStr: "" }));
	}

	suffixes.length = 0;
}

/**
 * Checks whether a Doc fits within the remaining line width when rendered in flat mode.
 * This is the core of the Wadler-Lindig algorithm's group-breaking decision:
 * it simulates flat-mode printing without producing output, returning false
 * as soon as the content would exceed the available width.
 */
function fits(doc: Doc, indent: number, currentPos: number, maxWidth: number): boolean {
	let remaining = maxWidth - currentPos;
	const stack: PrintCommand[] = [{ indent, mode: MODE_FLAT, doc }];

	while (stack.length > 0) {
		if (remaining < 0) return false;

		const command = stack.pop();

		if (!command) break;

		const { indent: indentLevel, mode, doc: currentDoc } = command;

		if (typeof currentDoc === "string") {
			remaining -= currentDoc.length;
			continue;
		}

		switch (currentDoc.type) {
			case "concat":
				for (let index = currentDoc.parts.length - 1; index >= 0; index--) {
					stack.push({ indent: indentLevel, mode, doc: currentDoc.parts[index] });
				}
				break;

			case "indent":
				stack.push({ indent: indentLevel + 1, mode, doc: currentDoc.contents });
				break;

			case "group":
				if (currentDoc.shouldBreak) return false;
				stack.push({ indent: indentLevel, mode, doc: currentDoc.contents });
				break;

			case "line":
				if (mode === MODE_FLAT) {
					remaining -= 1;
				} else {
					return true;
				}
				break;

			case "softline":
				if (mode === MODE_BREAK) {
					return true;
				}
				break;

			case "hardline":
				return false;

			case "ifBreak":
				stack.push({
					indent: indentLevel,
					mode,
					doc: mode === MODE_BREAK ? currentDoc.breakContents : currentDoc.flatContents,
				});
				break;

			case "lineSuffix":
				break;

			case "breakParent":
				return false;
		}
	}

	return remaining >= 0;
}
