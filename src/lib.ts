import { parser } from "@surrealdb/lezer";
import { DocBuilder } from "./builder";
import { printDoc } from "./printer";

export interface FormatOptions {
	indent?: number;
	indentChar?: string;
	maxLineLength?: number;
}

/**
 * Thrown when the input contains syntax the parser does not understand.
 * Formatting such input could drop or reorder parts of it, so it is refused.
 */
export class FormatSyntaxError extends Error {
	constructor(readonly position: number) {
		super(`Unable to parse SurrealQL at position ${position}`);
		this.name = "FormatSyntaxError";
	}
}

function assertParsed(tree: ReturnType<typeof parser.parse>): void {
	let hasCode = false;

	for (let child = tree.topNode.firstChild; child; child = child.nextSibling) {
		if (!child.type.isSkipped && child.to > child.from) hasCode = true;
	}

	// Input of only whitespace, semicolons and comments has nothing to misplace.
	if (!hasCode) return;

	let position = -1;

	tree.iterate({
		enter(node) {
			if (position >= 0) return false;
			if (node.type.isError) position = node.from;
		},
	});

	if (position >= 0) throw new FormatSyntaxError(position);
}

/**
 * Format a SurrealQL query string.
 *
 * @throws {FormatSyntaxError} when the query contains a syntax error
 */
export function format(sql: string, options?: FormatOptions): string {
	const { indentStr, maxLineLength } = parseOptions(options);

	const tree = parser.parse(sql);
	const topNode = tree.topNode;

	assertParsed(tree);

	const builder = new DocBuilder();
	const doc = builder.build(topNode, sql);

	return printDoc(doc, { maxLineLength, indentStr });
}

/**
 * Format a range of a SurrealQL query string.
 *
 * Only top-level statements that overlap with
 * the range are formatted; the rest is preserved as-is.
 *
 * @throws {FormatSyntaxError} when the query contains a syntax error
 */
export function formatRange(
	sql: string,
	from: number,
	to: number,
	options?: FormatOptions,
): string {
	const { indentStr, maxLineLength } = parseOptions(options);

	const tree = parser.parse(sql);
	const topNode = tree.topNode;
	const parts: string[] = [];

	assertParsed(tree);

	let position = 0;
	let child = topNode.firstChild;

	while (child) {
		const stmtFrom = child.from;
		let stmtTo = child.to;

		const afterStmt = sql.slice(stmtTo, sql.length);
		const semiMatch = afterStmt.match(/^\s*;/);

		if (semiMatch) {
			stmtTo += semiMatch[0].length;
		}

		const overlaps = stmtFrom < to && stmtTo > from;

		if (overlaps && !child.type.isSkipped) {
			parts.push(sql.slice(position, stmtFrom));

			const builder = new DocBuilder();
			const doc = builder.build(child, sql);
			const formatted = printDoc(doc, { maxLineLength, indentStr }).replace(/\n$/, "");

			parts.push(formatted);
			parts.push(";");
			position = stmtTo;
		}

		child = child.nextSibling;
	}

	parts.push(sql.slice(position));

	return parts.join("");
}

function parseOptions(options?: FormatOptions): {
	indentSize: number;
	indentChar: string;
	maxLineLength: number;
	indentStr: string;
} {
	const indentSize = options?.indent ?? 2;
	const indentChar = options?.indentChar ?? " ";
	const maxLineLength = options?.maxLineLength ?? 80;
	const indentStr = indentChar.repeat(indentSize);

	return { indentSize, indentChar, maxLineLength, indentStr };
}
