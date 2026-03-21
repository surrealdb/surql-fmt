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
	let pos = 0;

	const lineSuffixes: PrintCommand[] = [];
	const stack: PrintCommand[] = [{ indent: 0, mode: MODE_BREAK, doc }];

	while (stack.length > 0) {
		const cmd = stack.pop();
		if (!cmd) break;
		const { indent: ind, mode, doc: d } = cmd;

		if (typeof d === "string") {
			output.push(d);
			pos += d.length;
			continue;
		}

		switch (d.type) {
			case "concat":
				for (let i = d.parts.length - 1; i >= 0; i--) {
					stack.push({ indent: ind, mode, doc: d.parts[i] });
				}
				break;

			case "indent":
				stack.push({ indent: ind + 1, mode, doc: d.contents });
				break;

			case "group": {
				const groupMode = d.shouldBreak
					? MODE_BREAK
					: mode === MODE_FLAT
						? MODE_FLAT
						: fits(d.contents, ind, pos, maxLineLength)
							? MODE_FLAT
							: MODE_BREAK;
				stack.push({ indent: ind, mode: groupMode, doc: d.contents });
				break;
			}

			case "line":
				if (mode === MODE_FLAT) {
					output.push(" ");
					pos += 1;
				} else {
					flushLineSuffixes(lineSuffixes, stack);
					output.push(`\n${indentStr.repeat(ind)}`);
					pos = ind * indentStr.length;
				}
				break;

			case "softline":
				if (mode === MODE_FLAT) {
					// nothing
				} else {
					flushLineSuffixes(lineSuffixes, stack);
					output.push(`\n${indentStr.repeat(ind)}`);
					pos = ind * indentStr.length;
				}
				break;

			case "hardline":
				flushLineSuffixes(lineSuffixes, stack);
				output.push(`\n${indentStr.repeat(ind)}`);
				pos = ind * indentStr.length;
				break;

			case "ifBreak":
				stack.push({
					indent: ind,
					mode,
					doc: mode === MODE_BREAK ? d.breakContents : d.flatContents,
				});
				break;

			case "lineSuffix":
				lineSuffixes.push({ indent: ind, mode, doc: d.contents });
				break;

			case "breakParent":
				// breakParent only has meaning inside group resolution during fits(),
				// handled there. At print time it is a no-op.
				break;
		}
	}

	flushLineSuffixesDirectly(lineSuffixes, output);
	return output.join("").replace(/[ \t]+\n/g, "\n");
}

function flushLineSuffixes(
	suffixes: PrintCommand[],
	stack: PrintCommand[],
): void {
	if (suffixes.length === 0) return;
	for (let i = suffixes.length - 1; i >= 0; i--) {
		stack.push(suffixes[i]);
	}
	suffixes.length = 0;
}

function flushLineSuffixesDirectly(
	suffixes: PrintCommand[],
	output: string[],
): void {
	for (const s of suffixes) {
		output.push(printDoc(s.doc, { maxLineLength: 999, indentStr: "" }));
	}
	suffixes.length = 0;
}

function fits(
	doc: Doc,
	indent: number,
	currentPos: number,
	maxWidth: number,
): boolean {
	let remaining = maxWidth - currentPos;
	const stack: PrintCommand[] = [{ indent, mode: MODE_FLAT, doc }];

	while (stack.length > 0) {
		if (remaining < 0) return false;

		const cmd = stack.pop();
		if (!cmd) break;
		const { indent: ind, mode, doc: d } = cmd;

		if (typeof d === "string") {
			remaining -= d.length;
			continue;
		}

		switch (d.type) {
			case "concat":
				for (let i = d.parts.length - 1; i >= 0; i--) {
					stack.push({ indent: ind, mode, doc: d.parts[i] });
				}
				break;

			case "indent":
				stack.push({ indent: ind + 1, mode, doc: d.contents });
				break;

			case "group":
				if (d.shouldBreak) return false;
				stack.push({ indent: ind, mode, doc: d.contents });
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
					indent: ind,
					mode,
					doc: mode === MODE_BREAK ? d.breakContents : d.flatContents,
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
