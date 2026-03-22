import { parser } from "@surrealdb/lezer";
import { DocBuilder } from "./builder";
import { printDoc } from "./printer";

export interface FormatOptions {
	indent?: number;
	indentChar?: string;
	maxLineLength?: number;
}

/**
 * Format a SurrealQL query string.
 */
export function format(sql: string, options?: FormatOptions): string {
	const { indentStr, maxLineLength } = parseOptions(options);

	const tree = parser.parse(sql);
	const topNode = tree.topNode;

	const builder = new DocBuilder();
	const doc = builder.build(topNode, sql);

	console.log(JSON.stringify(doc, null, 2));

	return printDoc(doc, { maxLineLength, indentStr });
}

/**
 * Format a range of a SurrealQL query string.
 *
 * Only top-level statements that overlap with
 * the range are formatted; the rest is preserved as-is.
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
