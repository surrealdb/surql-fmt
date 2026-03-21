import type { SyntaxNode } from "@lezer/common";
import { parser } from "@surrealdb/lezer";
import { buildDoc } from "./builder";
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

	const doc = buildDoc(topNode, sql);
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
	let pos = 0;

	let child = topNode.firstChild;
	while (child) {
		const stmtFrom = child.from;
		let stmtTo = child.to;

		// Include trailing semicolon and whitespace
		const afterStmt = sql.slice(stmtTo, sql.length);
		const semiMatch = afterStmt.match(/^\s*;/);
		if (semiMatch) {
			stmtTo += semiMatch[0].length;
		}

		const overlaps = stmtFrom < to && stmtTo > from;

		if (overlaps && !child.type.isSkipped) {
			parts.push(sql.slice(pos, stmtFrom));

			const doc = buildDoc(child, sql);
			let formatted = printDoc(doc, { maxLineLength, indentStr });
			formatted = formatted.replace(/\n$/, "");
			parts.push(formatted);
			parts.push(";");
			pos = stmtTo;
		}

		child = child.nextSibling;
	}

	parts.push(sql.slice(pos));
	return parts.join("");
}
