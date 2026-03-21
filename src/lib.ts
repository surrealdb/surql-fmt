import type { SyntaxNode } from "@lezer/common";
import { parser } from "@surrealdb/lezer";
import { DocBuilder } from "./builder";
import { printDoc } from "./printer";

export interface FormatOptions {
	indent?: number;
	indentChar?: string;
	maxLineLength?: number;
	range?: {
		from: number;
		to: number;
	};
}

/**
 * Format a SurrealQL query string.
 *
 * When `options.range` is provided, only top-level statements that
 * overlap with the range are formatted; the rest is preserved as-is.
 */
export function formatSurrealQL(sql: string, options?: FormatOptions): string {
	const indentSize = options?.indent ?? 2;
	const indentChar = options?.indentChar ?? " ";
	const maxLineLength = options?.maxLineLength ?? 80;
	const indentStr = indentChar.repeat(indentSize);

	const tree = parser.parse(sql);
	const topNode = tree.topNode;

	if (options?.range) {
		return formatRange(sql, topNode, options.range, indentStr, maxLineLength);
	}

	const builder = new DocBuilder();
	const doc = builder.build(topNode, sql);

	return printDoc(doc, { maxLineLength, indentStr });
}

function formatRange(
	sql: string,
	topNode: SyntaxNode,
	range: { from: number; to: number },
	indentStr: string,
	maxLineLength: number,
): string {
	const { from, to } = range;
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
