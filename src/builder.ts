import type { SyntaxNode } from "@lezer/common";
import type { Doc } from "./doc";
import {
	breakParent,
	concat,
	group,
	hardline,
	ifBreak,
	indent,
	join,
	line,
	lineSuffix,
	softline,
} from "./doc";

// ────────────────────────────────────────────
// Core
// ────────────────────────────────────────────

const HANDLERS = new Map<string, (node: SyntaxNode, source: string) => Doc>();
let _forceBreakStatement = false;

export function buildDoc(node: SyntaxNode, source: string): Doc {
	if (node.type.isError) {
		return source.slice(node.from, node.to);
	}
	const handler = HANDLERS.get(node.name);
	if (handler) return handler(node, source);
	return defaultHandler(node, source);
}

function register(name: string | string[], handler: (node: SyntaxNode, source: string) => Doc) {
	const names = Array.isArray(name) ? name : [name];
	for (const n of names) HANDLERS.set(n, handler);
}

// ────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────

function kids(node: SyntaxNode): SyntaxNode[] {
	const result: SyntaxNode[] = [];
	let child = node.firstChild;
	while (child) {
		result.push(child);
		child = child.nextSibling;
	}
	return result;
}

function txt(node: SyntaxNode, source: string): string {
	return source.slice(node.from, node.to);
}

function isUppercaseType(name: string): boolean {
	return name === "Keyword" || name === "Literal" || name === "None";
}

function formatLeaf(node: SyntaxNode, source: string): string {
	const t = txt(node, source);
	if (isUppercaseType(node.name)) return t.toUpperCase();
	if (node.name === "Operator") {
		return /^[a-zA-Z_\s]+$/.test(t) ? t.toUpperCase() : t;
	}
	return t;
}

function sourceHasBlankLine(source: string, from: number, to: number): boolean {
	return /\n[ \t]*\n/.test(source.slice(from, to));
}

function isClauseLike(name: string): boolean {
	return name.endsWith("Clause");
}

function isLineBreakingClause(name: string): boolean {
	switch (name) {
		case "WhereClause":
		case "GroupClause":
		case "OrderClause":
		case "LimitStartComboClause":
		case "FetchClause":
		case "SplitClause":
		case "TimeoutClause":
		case "ParallelClause":
		case "ExplainClause":
		case "ReturnClause":
		case "TempfilesClause":
		case "VersionClause":
		case "WithClause":
		case "InsertReturnClause":
			return true;
		default:
			return false;
	}
}

function isDataClause(name: string): boolean {
	switch (name) {
		case "ContentClause":
		case "SetClause":
		case "MergeClause":
		case "PatchClause":
		case "ReplaceClause":
		case "UnsetClause":
			return true;
		default:
			return false;
	}
}

function hasDescendant(node: SyntaxNode, typeName: string): boolean {
	let child = node.firstChild;
	while (child) {
		if (child.name === typeName) return true;
		if (hasDescendant(child, typeName)) return true;
		child = child.nextSibling;
	}
	return false;
}

function hasAndOrOp(node: SyntaxNode, source: string): boolean {
	let child = node.firstChild;
	while (child) {
		if (child.name === "Operator") {
			const t = txt(child, source).toUpperCase().trim();
			if (t === "AND" || t === "OR") return true;
		}
		if (hasAndOrOp(child, source)) return true;
		child = child.nextSibling;
	}
	return false;
}

function shouldStatementBreak(node: SyntaxNode, source: string): boolean {
	const fieldsNode = node.getChild("Fields");
	if (fieldsNode) {
		const items = [...fieldsNode.getChildren("Predicate"), ...fieldsNode.getChildren("Any")];
		if (items.length >= 3) return true;
	}
	if (hasDescendant(node, "SubQuery")) return true;
	if (hasDescendant(node, "Block")) return true;
	const whereClause = node.getChild("WhereClause");
	if (whereClause && hasAndOrOp(whereClause, source)) return true;
	return false;
}

function commaSepDocs(items: Doc[], trailing: boolean = false): Doc {
	if (items.length === 0) return "";
	const parts: Doc[] = [];
	for (let i = 0; i < items.length; i++) {
		parts.push(items[i]);
		if (i < items.length - 1) {
			parts.push(",");
			parts.push(line);
		} else if (trailing) {
			parts.push(ifBreak(",", ""));
		}
	}
	return concat(...parts);
}

// ────────────────────────────────────────────
// Default handler
// ────────────────────────────────────────────

function defaultHandler(node: SyntaxNode, source: string): Doc {
	const ch = kids(node);
	if (ch.length === 0) {
		return formatLeaf(node, source);
	}

	const parts: Doc[] = [];
	let pos = node.from;

	for (const child of ch) {
		if (child.from > pos) {
			const gap = source.slice(pos, child.from);
			const trimmed = gap.replace(/\s+/g, " ").trim();
			if (trimmed) {
				if (parts.length > 0 && !trimmed.startsWith(",")) parts.push(" ");
				parts.push(trimmed);
				if (!trimmed.endsWith(",") && !trimmed.endsWith("(")) {
					parts.push(" ");
				} else if (trimmed.endsWith(",")) {
					parts.push(" ");
				}
			} else if (parts.length > 0) {
				parts.push(" ");
			}
		}

		if (child.type.isSkipped) {
			parts.push(txt(child, source));
		} else {
			parts.push(buildDoc(child, source));
		}
		pos = child.to;
	}

	const trailing = source.slice(pos, node.to).trim();
	if (trailing) {
		parts.push(trailing);
	}

	return concat(...parts);
}

// ────────────────────────────────────────────
// Top-level: SurrealQL
// ────────────────────────────────────────────

register("SurrealQL", (node, source) => {
	const ch = kids(node);
	if (ch.length === 0) return "";
	if (ch.every((c) => c.type.isSkipped || c.type.isError)) {
		const nonEmpty = ch.filter((c) => txt(c, source).trim().length > 0);
		if (nonEmpty.length === 0) return "";
	}

	type Entry =
		| { kind: "stmt"; node: SyntaxNode; isBegin: boolean; isCommit: boolean }
		| { kind: "comment"; node: SyntaxNode };

	const entries: Entry[] = [];
	for (const child of ch) {
		if (child.type.isSkipped) {
			entries.push({ kind: "comment", node: child });
		} else {
			entries.push({
				kind: "stmt",
				node: child,
				isBegin: child.name === "BeginStatement",
				isCommit: child.name === "CommitStatement" || child.name === "CancelStatement",
			});
		}
	}

	let inTransaction = false;
	const parts: Doc[] = [];

	for (let i = 0; i < entries.length; i++) {
		const entry = entries[i];
		const hasBlank =
			i > 0 && sourceHasBlankLine(source, entries[i - 1].node.to, entry.node.from);

		if (entry.kind === "comment") {
			if (parts.length > 0) {
				parts.push(hardline);
				if (hasBlank) parts.push(hardline);
			}
			parts.push(txt(entry.node, source));
			continue;
		}

		if (entry.isBegin) {
			if (parts.length > 0) {
				parts.push(hardline);
				if (hasBlank) parts.push(hardline);
			}
			inTransaction = true;
			parts.push(buildDoc(entry.node, source));
			parts.push(";");
		} else if (entry.isCommit) {
			parts.push(hardline);
			parts.push(buildDoc(entry.node, source));
			parts.push(";");
			inTransaction = false;
		} else if (inTransaction) {
			parts.push(indent(concat(hardline, buildDoc(entry.node, source), ";")));
		} else {
			if (parts.length > 0) {
				parts.push(hardline);
				if (hasBlank) parts.push(hardline);
			}
			parts.push(buildDoc(entry.node, source));
			parts.push(";");
		}
	}

	if (parts.length > 0) parts.push(hardline);
	return concat(...parts);
});

// ────────────────────────────────────────────
// Fields
// ────────────────────────────────────────────

register("Fields", (node, source) => {
	const ch = kids(node);
	const valueKw = ch.find(
		(c) => c.name === "Keyword" && txt(c, source).toUpperCase() === "VALUE",
	);

	if (valueKw) {
		const predicates = node.getChildren("Predicate");
		if (predicates.length === 0) return "VALUE";
		return concat("VALUE ", buildDoc(predicates[0], source));
	}

	const items = ch.filter((c) => c.name === "Any" || c.name === "Predicate");
	if (items.length === 0) return defaultHandler(node, source);

	return commaSepDocs(items.map((i) => buildDoc(i, source)));
});

register("Predicate", (node, source) => {
	const ch = kids(node);
	if (ch.length === 1) return buildDoc(ch[0], source);
	const value = ch[0];
	const asKw = ch.find((c) => c.name === "Keyword" && txt(c, source).toUpperCase() === "AS");
	const alias = ch[ch.length - 1];
	if (asKw && alias !== asKw) {
		return concat(buildDoc(value, source), " AS ", buildDoc(alias, source));
	}
	return defaultHandler(node, source);
});

register("Any", () => "*");

// ────────────────────────────────────────────
// SELECT
// ────────────────────────────────────────────

register(["SelectStatement", "LiveSelectStatement"], (node, source) => {
	const ch = kids(node);

	const fieldsNode = node.getChild("Fields");

	const selectKws: string[] = [];
	let fieldsDoc: Doc = "";
	let omitDoc: Doc = "";
	const fromParts: Doc[] = [];
	const clauseParts: Doc[] = [];
	let phase: "header" | "targets" | "clauses" = "header";

	const directFieldItems: SyntaxNode[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) {
			clauseParts.push(lineSuffix(concat("  ", txt(child, source))));
			continue;
		}

		const name = child.name;

		if (name === "Keyword") {
			const t = txt(child, source).toUpperCase();
			if (t === "SELECT" || t === "LIVE") {
				selectKws.push(t);
				continue;
			}
			if (t === "FROM") {
				phase = "targets";
				fromParts.push("FROM");
				continue;
			}
			if (t === "ONLY" && phase === "targets") {
				fromParts.push("ONLY");
				continue;
			}
		}

		if (name === "Fields") {
			fieldsDoc = buildDoc(child, source);
			continue;
		}

		if ((name === "Predicate" || name === "Any") && phase === "header") {
			directFieldItems.push(child);
			continue;
		}

		if (name === "OmitClause") {
			omitDoc = buildDoc(child, source);
			continue;
		}

		if (isClauseLike(name)) {
			phase = "clauses";
			clauseParts.push(buildDoc(child, source));
			continue;
		}

		if (phase === "targets") {
			fromParts.push(buildDoc(child, source));
			continue;
		}

		selectKws.push(buildDoc(child, source) as string);
	}

	if (directFieldItems.length > 0 && fieldsDoc === "") {
		const fieldDocs = directFieldItems.map((i) => buildDoc(i, source));
		fieldsDoc = commaSepDocs(fieldDocs);
	}

	const fieldItems = fieldsNode
		? [...fieldsNode.getChildren("Predicate"), ...fieldsNode.getChildren("Any")]
		: directFieldItems;

	const sb = shouldStatementBreak(node, source) || fieldItems.length >= 3 || _forceBreakStatement;
	const indentFields = sb && fieldItems.length > 1;

	const parts: Doc[] = [selectKws.join(" ")];

	if (fieldsDoc !== "") {
		if (indentFields) {
			parts.push(indent(concat(line, fieldsDoc)));
		} else {
			parts.push(" ");
			parts.push(fieldsDoc);
		}
	}

	if (omitDoc !== "") {
		parts.push(" ");
		parts.push(omitDoc);
	}

	if (fromParts.length > 0) {
		parts.push(line);
		parts.push(join(" ", fromParts));
	}

	for (const clause of clauseParts) {
		parts.push(line);
		parts.push(clause);
	}

	return group(concat(...parts), sb);
});

// ────────────────────────────────────────────
// DML statements: CREATE, UPDATE, DELETE, UPSERT
// ────────────────────────────────────────────

function formatDML(node: SyntaxNode, source: string): Doc {
	const ch = kids(node);
	const sb = shouldStatementBreak(node, source) || _forceBreakStatement;

	const headerParts: Doc[] = [];
	let dataDoc: Doc = "";
	const modClauses: Doc[] = [];
	let hasBlockData = false;

	for (const child of ch) {
		if (child.type.isSkipped) {
			modClauses.push(lineSuffix(concat("  ", txt(child, source))));
			continue;
		}

		const name = child.name;
		const doc = buildDoc(child, source);

		if (isDataClause(name)) {
			dataDoc = doc;
			hasBlockData =
				name === "ContentClause" ||
				name === "MergeClause" ||
				name === "PatchClause" ||
				name === "ReplaceClause";
		} else if (isLineBreakingClause(name)) {
			modClauses.push(doc);
		} else {
			headerParts.push(doc);
		}
	}

	const parts: Doc[] = [join(" ", headerParts)];

	if (dataDoc !== "") {
		parts.push(" ");
		parts.push(dataDoc);
	}

	for (const mod of modClauses) {
		if (hasBlockData) {
			parts.push(" ");
			hasBlockData = false;
		} else {
			parts.push(line);
		}
		parts.push(mod);
	}

	return group(concat(...parts), sb);
}

register(["CreateStatement", "UpdateStatement", "DeleteStatement", "UpsertStatement"], formatDML);

// ────────────────────────────────────────────
// RELATE
// ────────────────────────────────────────────

register("RelateStatement", (node, source) => {
	const ch = kids(node);
	const sb = shouldStatementBreak(node, source);

	const headerParts: Doc[] = [];
	let dataDoc: Doc = "";
	const modClauses: Doc[] = [];
	let hasBlockData = false;
	let prevWasArrow = false;

	for (const child of ch) {
		if (child.type.isSkipped) continue;

		const name = child.name;

		if (isDataClause(name)) {
			dataDoc = buildDoc(child, source);
			hasBlockData = name === "ContentClause";
		} else if (isLineBreakingClause(name)) {
			modClauses.push(buildDoc(child, source));
		} else if (name === "LookupRight" || name === "LookupLeft" || name === "LookupBoth") {
			headerParts.push(" -> ");
			prevWasArrow = true;
		} else {
			if (headerParts.length > 0 && !prevWasArrow) headerParts.push(" ");
			headerParts.push(buildDoc(child, source));
			prevWasArrow = false;
		}
	}

	const parts: Doc[] = [concat(...headerParts)];

	if (dataDoc !== "") {
		parts.push(" ");
		parts.push(dataDoc);
	}

	for (const mod of modClauses) {
		if (hasBlockData) {
			parts.push(" ");
			hasBlockData = false;
		} else {
			parts.push(line);
		}
		parts.push(mod);
	}

	return group(concat(...parts), sb);
});

// ────────────────────────────────────────────
// INSERT
// ────────────────────────────────────────────

register("InsertStatement", (node, source) => {
	const ch = kids(node);
	const headerParts: Doc[] = [];
	const modClauses: Doc[] = [];
	let dataDoc: Doc = "";

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		const name = child.name;
		const doc = buildDoc(child, source);

		if (name === "Object" || name === "BulkInsert" || name === "VariableName") {
			dataDoc = doc;
		} else if (isLineBreakingClause(name) || name === "InsertReturnClause") {
			const inner = kids(child);
			if (inner.length > 0) modClauses.push(doc);
		} else if (isClauseLike(name)) {
			modClauses.push(doc);
		} else {
			headerParts.push(doc);
		}
	}

	const parts: Doc[] = [join(" ", headerParts)];
	if (dataDoc !== "") {
		parts.push(" ");
		parts.push(dataDoc);
	}
	for (const mod of modClauses) {
		parts.push(line);
		parts.push(mod);
	}
	return group(concat(...parts));
});

// ────────────────────────────────────────────
// DEFINE
// ────────────────────────────────────────────

register("DefineStatement", (node, source) => {
	const ch = kids(node);

	const HEADER_CLAUSES = new Set([
		"OnTableClause",
		"OnRootNsDbClause",
		"TypeClause",
		"FieldsColumnsClause",
		"TableTypeClause",
		"IfNotExistsClause",
		"IfExistsClause",
		"OverwriteClause",
		"ConcurrentlyClause",
		"DeferClause",
		"EnforcedClause",
		"UniqueClause",
	]);

	const fnBlock = ch.find((c) => c.name === "Block");
	const fnParams = ch.filter((c) => c.name === "ParamDefinition");

	if (fnBlock && fnParams.length > 0) {
		return formatDefineFunction(ch, fnBlock, fnParams, source);
	}

	const headerParts: Doc[] = [];
	const subClauses: Doc[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		const name = child.name;
		const doc = buildDoc(child, source);

		if (HEADER_CLAUSES.has(name)) {
			headerParts.push(doc);
		} else if (
			isClauseLike(name) ||
			name === "TableViewClause" ||
			name === "AccessTypeClause" ||
			name === "Block"
		) {
			subClauses.push(doc);
		} else {
			headerParts.push(doc);
		}
	}

	if (subClauses.length === 0) {
		return join(" ", headerParts);
	}

	const parts: Doc[] = [join(" ", headerParts)];
	for (const sc of subClauses) {
		parts.push(indent(concat(line, sc)));
	}

	return group(concat(...parts));
});

function formatDefineFunction(
	ch: SyntaxNode[],
	fnBlock: SyntaxNode,
	fnParams: SyntaxNode[],
	source: string,
): Doc {
	const headerParts: Doc[] = [];
	let returnType: SyntaxNode | null = null;
	const lastParamEnd = fnParams[fnParams.length - 1].to;

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child === fnBlock) continue;
		if (fnParams.includes(child)) continue;
		if (child.name === "Type" && child.from > lastParamEnd) {
			returnType = child;
			continue;
		}
		headerParts.push(buildDoc(child, source));
	}

	const paramDocs = fnParams.map((p) => buildDoc(p, source));
	const paramsFormatted =
		paramDocs.length > 3
			? group(
					concat(
						"(",
						indent(concat(softline, commaSepDocs(paramDocs, true))),
						softline,
						")",
					),
					true,
				)
			: concat("(", join(", ", paramDocs), ")");

	const returnArrow = returnType ? concat(" -> ", buildDoc(returnType, source)) : "";

	return concat(
		join(" ", headerParts),
		paramsFormatted,
		returnArrow,
		" ",
		buildDoc(fnBlock, source),
	);
}

// ────────────────────────────────────────────
// REMOVE, ALTER, REBUILD, INFO FOR
// ────────────────────────────────────────────

register(
	[
		"RemoveStatement",
		"AlterStatement",
		"RebuildStatement",
		"InfoForStatement",
		"ShowStatement",
		"UseStatement",
		"OptionStatement",
		"KillStatement",
		"SleepStatement",
	],
	(node, source) => {
		return defaultHandler(node, source);
	},
);

// ────────────────────────────────────────────
// Control flow
// ────────────────────────────────────────────

register("IfElseStatement", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child.name === "Keyword") {
			parts.push(buildDoc(child, source));
			parts.push(" ");
		} else if (child.name === "Modern" || child.name === "Legacy") {
			parts.push(buildDoc(child, source));
		} else {
			parts.push(buildDoc(child, source));
		}
	}

	return concat(...parts);
});

register("Modern", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];
	let i = 0;

	while (i < ch.length) {
		const child = ch[i];
		if (child.type.isSkipped) {
			i++;
			continue;
		}

		if (child.name === "Block") {
			parts.push(buildDoc(child, source));
			if (
				i + 1 < ch.length &&
				ch[i + 1].name === "Keyword" &&
				txt(ch[i + 1], source).toUpperCase() === "ELSE"
			) {
				parts.push(" ");
			}
		} else if (child.name === "Keyword" && txt(child, source).toUpperCase() === "ELSE") {
			parts.push("ELSE ");
			if (
				i + 1 < ch.length &&
				ch[i + 1].name === "Keyword" &&
				txt(ch[i + 1], source).toUpperCase() === "IF"
			) {
				parts.push("IF ");
				i++;
			}
		} else {
			parts.push(buildDoc(child, source));
			if (i + 1 < ch.length && ch[i + 1].name === "Block") {
				parts.push(" ");
			}
		}
		i++;
	}

	return concat(...parts);
});

register("Legacy", (node, source) => {
	return defaultHandler(node, source);
});

register("ForStatement", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child.name === "Block") {
			parts.push(" ");
			parts.push(buildDoc(child, source));
		} else {
			if (parts.length > 0) parts.push(" ");
			parts.push(buildDoc(child, source));
		}
	}

	return concat(...parts);
});

register("Block", (node, source) => {
	const ch = kids(node);
	const stmtNodes = ch.filter(
		(c) => c.name !== "BraceOpen" && c.name !== "BraceClose" && !c.type.isSkipped,
	);
	const commentNodes = ch.filter((c) => c.type.isSkipped);
	const entries = [...stmtNodes, ...commentNodes].sort((a, b) => a.from - b.from);

	if (entries.length === 0) {
		return "{}";
	}

	const bodyParts: Doc[] = [];
	for (let i = 0; i < entries.length; i++) {
		if (i > 0) {
			const hasBlank = sourceHasBlankLine(source, entries[i - 1].to, entries[i].from);
			bodyParts.push(hardline);
			if (hasBlank) bodyParts.push(hardline);
		}
		const child = entries[i];
		if (child.type.isSkipped) {
			bodyParts.push(txt(child, source));
		} else {
			bodyParts.push(buildDoc(child, source));
			bodyParts.push(";");
		}
	}

	return concat("{", indent(concat(hardline, ...bodyParts)), hardline, "}");
});

register(["BeginStatement", "CommitStatement", "CancelStatement"], (node, source) => {
	const ch = kids(node);
	return join(
		" ",
		ch.filter((c) => !c.type.isSkipped).map((c) => buildDoc(c, source)),
	);
});

register("LetStatement", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (parts.length > 0) parts.push(" ");
		if (child.name === "Keyword") {
			parts.push(txt(child, source).toUpperCase());
		} else if (child.name === "ParamDefinition") {
			parts.push(buildDoc(child, source));
			parts.push(" =");
		} else {
			parts.push(buildDoc(child, source));
		}
	}

	return group(concat(...parts));
});

register("ReturnStatement", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];
	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (parts.length > 0) parts.push(" ");
		parts.push(buildDoc(child, source));
	}
	return concat(...parts);
});

register("ThrowStatement", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];
	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (parts.length > 0) parts.push(" ");
		parts.push(buildDoc(child, source));
	}
	return concat(...parts);
});

register(["BreakStatement", "ContinueStatement"], (node, source) => {
	return txt(node, source).toUpperCase();
});

// ────────────────────────────────────────────
// Clauses
// ────────────────────────────────────────────

register("WhereClause", (node, source) => {
	const ch = kids(node);
	const valueNode = ch.find((c) => c.name !== "Keyword" && !c.type.isSkipped);
	if (!valueNode) return "WHERE";

	const hasAndOr = hasAndOrOp(valueNode, source);

	if (hasAndOr) {
		const condDoc = buildDoc(valueNode, source);
		return group(concat("WHERE", indent(concat(line, condDoc))), true);
	}

	return group(concat("WHERE ", buildDoc(valueNode, source)));
});

register("SetClause", (node, source) => {
	const assignments = node.getChildren("FieldAssignment");
	if (assignments.length === 0) return defaultHandler(node, source);

	const docs = assignments.map((a) => buildDoc(a, source));
	const result = concat("SET", indent(concat(line, commaSepDocs(docs))));

	if (assignments.length >= 3) {
		return concat(result, breakParent);
	}
	return result;
});

register(["ContentClause", "MergeClause", "PatchClause", "ReplaceClause"], (node, source) => {
	const ch = kids(node);
	const kw = ch.find((c) => c.name === "Keyword");
	const value = ch.find((c) => c.name !== "Keyword" && !c.type.isSkipped);
	if (!kw || !value) return defaultHandler(node, source);
	return concat(txt(kw, source).toUpperCase(), " ", buildDoc(value, source));
});

register("UnsetClause", (node, source) => {
	const ch = kids(node);
	const assignments = ch.filter((c) => c.name === "FieldAssignment" || c.name === "Ident");
	const docs = assignments.map((a) => buildDoc(a, source));
	return concat("UNSET ", join(", ", docs));
});

register("ReturnClause", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = ["RETURN"];
	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child.name === "Keyword" && txt(child, source).toUpperCase() === "RETURN") continue;
		parts.push(" ");
		parts.push(buildDoc(child, source));
	}
	return concat(...parts);
});

register("GroupClause", (node, source) => {
	const ch = kids(node);
	const items: Doc[] = [];
	const kwParts: string[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child.name === "Keyword") {
			kwParts.push(txt(child, source).toUpperCase());
		} else if (child.name === "Idiom") {
			items.push(buildDoc(child, source));
		}
	}

	const prefix = kwParts.join(" ");
	if (items.length === 0) return prefix;
	return concat(prefix, " ", join(", ", items));
});

register("OrderClause", (node, source) => {
	const ch = kids(node);
	const orders: Doc[] = [];
	const kwParts: string[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child.name === "Keyword") {
			kwParts.push(txt(child, source).toUpperCase());
		} else if (child.name === "Order" || child.name === "FunctionCall") {
			orders.push(buildDoc(child, source));
		}
	}

	const prefix = kwParts.join(" ");
	if (orders.length === 0) return prefix;
	return concat(prefix, " ", join(", ", orders));
});

register("Order", (node, source) => {
	const ch = kids(node);
	return join(
		" ",
		ch.filter((c) => !c.type.isSkipped).map((c) => buildDoc(c, source)),
	);
});

register("FetchClause", (node, source) => {
	const ch = kids(node);
	const items: Doc[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child.name === "Keyword") continue;
		items.push(buildDoc(child, source));
	}

	return concat("FETCH ", join(", ", items));
});

register("LimitStartComboClause", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (parts.length > 0) parts.push(line);
		parts.push(buildDoc(child, source));
	}

	return concat(...parts);
});

register(["LimitClause", "StartClause"], (node, source) => {
	const ch = kids(node);
	return join(
		" ",
		ch.filter((c) => !c.type.isSkipped).map((c) => buildDoc(c, source)),
	);
});

register("SplitClause", (node, source) => defaultHandler(node, source));

register(
	[
		"TimeoutClause",
		"ParallelClause",
		"ExplainClause",
		"TempfilesClause",
		"VersionClause",
		"WithClause",
	],
	(node, source) => defaultHandler(node, source),
);

register("OmitClause", (node, source) => defaultHandler(node, source));

// ────────────────────────────────────────────
// Schema sub-clauses
// ────────────────────────────────────────────

register("PermissionsForClause", (node, source) => {
	const ch = kids(node);

	const hasFor = ch.some((c) => c.name === "Keyword" && txt(c, source).toUpperCase() === "FOR");

	if (!hasFor) {
		const fullOrNone = ch.find(
			(c) =>
				(c.name === "Literal" && txt(c, source).toUpperCase() === "FULL") ||
				(c.name === "None" && txt(c, source).toUpperCase() === "NONE"),
		);
		if (fullOrNone) {
			return concat("PERMISSIONS ", txt(fullOrNone, source).toUpperCase());
		}
	}

	const forGroups: Doc[] = [];
	let currentFor: Doc[] = [];
	let actions: string[] = [];
	let collectingActions = false;

	function flushActions() {
		if (actions.length > 0) {
			currentFor.push(actions.join(", "));
			actions = [];
		}
		collectingActions = false;
	}

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child.name === "Keyword" && txt(child, source).toUpperCase() === "PERMISSIONS")
			continue;

		if (child.name === "Keyword" && txt(child, source).toUpperCase() === "FOR") {
			flushActions();
			if (currentFor.length > 0) forGroups.push(join(" ", currentFor));
			currentFor = ["FOR"];
			collectingActions = true;
		} else if (child.name === "Keyword" && collectingActions) {
			actions.push(txt(child, source).toLowerCase());
		} else if (child.name === "WhereClause") {
			flushActions();
			currentFor.push(buildDoc(child, source));
		} else if (child.name === "None") {
			flushActions();
			currentFor.push("NONE");
		} else if (child.name === "Literal") {
			flushActions();
			currentFor.push(txt(child, source).toUpperCase());
		} else {
			flushActions();
			currentFor.push(buildDoc(child, source));
		}
	}
	flushActions();
	if (currentFor.length > 0) forGroups.push(join(" ", currentFor));

	if (forGroups.length === 0) return "PERMISSIONS";

	return concat("PERMISSIONS", indent(concat(...forGroups.map((fg) => concat(hardline, fg)))));
});

register("PermissionsBasicClause", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = ["PERMISSIONS"];
	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child.name === "Keyword" && txt(child, source).toUpperCase() === "PERMISSIONS")
			continue;
		parts.push(" ");
		parts.push(buildDoc(child, source));
	}
	return concat(...parts);
});

register("TableViewClause", (node, source) => {
	const ch = kids(node);
	const innerParts: Doc[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child.name === "Keyword") {
			const t = txt(child, source).toUpperCase();
			if (t === "AS") continue;
			innerParts.push(t);
		} else if (isClauseLike(child.name)) {
			innerParts.push(buildDoc(child, source));
		} else {
			innerParts.push(buildDoc(child, source));
		}
	}

	return concat("AS ", join(" ", innerParts));
});

register("TableTypeClause", (node, source) => defaultHandler(node, source));

register(["OnTableClause", "OnRootNsDbClause"], (node, source) => defaultHandler(node, source));

register(
	[
		"TypeClause",
		"AssertClause",
		"DefaultClause",
		"ValueClause",
		"ReadonlyClause",
		"CommentClause",
		"ChangefeedClause",
		"SessionClause",
		"ComputedClause",
		"ReferenceClause",
		"FieldsColumnsClause",
		"IndexClause",
		"UniqueClause",
		"BackendClause",
		"EnforcedClause",
		"ConcurrentlyClause",
		"DeferClause",
	],
	(node, source) => defaultHandler(node, source),
);

register(["SignupClause", "SigninClause", "AuthenticateClause"], (node, source) => {
	const ch = kids(node);
	const kw = ch.find((c) => c.name === "Keyword");
	const body = ch.find((c) => c.name === "SubQuery" || c.name === "Block");
	if (!kw || !body) return defaultHandler(node, source);
	return concat(txt(kw, source).toUpperCase(), " ", buildDoc(body, source));
});

register("DurationClause", (node, source) => defaultHandler(node, source));

register("DurationValue", (node, source) => defaultHandler(node, source));

register("AccessTypeClause", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];
	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child.name === "SignupClause" || child.name === "SigninClause") {
			parts.push(indent(concat(line, buildDoc(child, source))));
		} else {
			if (parts.length > 0) parts.push(" ");
			parts.push(buildDoc(child, source));
		}
	}
	return group(concat(...parts));
});

register(
	[
		"TokenizersClause",
		"FiltersClause",
		"SearchAnalyzerClause",
		"MtreeClause",
		"HnswClause",
		"Bm25Clause",
	],
	(node, source) => defaultHandler(node, source),
);

register("IfNotExistsClause", () => "IF NOT EXISTS");
register("IfExistsClause", () => "IF EXISTS");
register("OverwriteClause", () => "OVERWRITE");

// ────────────────────────────────────────────
// Expressions
// ────────────────────────────────────────────

register("BinaryExpression", (node, source) => {
	const ch = kids(node);
	if (ch.length !== 3) return defaultHandler(node, source);

	const [left, op, right] = ch;
	const opText = txt(op, source);
	const opUpper = /^[a-zA-Z_\s]+$/.test(opText) ? opText.toUpperCase() : opText;

	const isAndOr = opUpper === "AND" || opUpper === "OR";

	const leftDoc = buildDoc(left, source);
	const rightDoc = buildDoc(right, source);

	if (isAndOr) {
		return concat(leftDoc, line, opUpper, " ", rightDoc);
	}

	return concat(leftDoc, " ", opUpper, " ", rightDoc);
});

register("SubQuery", (node, source) => {
	const ch = kids(node);
	const bodyNodes = ch.filter(
		(c) => !c.type.isSkipped && !c.type.isAnonymous && c.name !== "(" && c.name !== ")",
	);

	if (bodyNodes.length === 0) return "()";

	const prevForce = _forceBreakStatement;
	_forceBreakStatement = true;
	const innerDoc = buildDoc(bodyNodes[0], source);
	_forceBreakStatement = prevForce;

	return group(concat("(", indent(concat(hardline, innerDoc)), hardline, ")"));
});

register("FunctionCall", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		parts.push(buildDoc(child, source));
	}

	return concat(...parts);
});

register("ArgumentList", (node, source) => {
	const ch = kids(node);
	const args = ch.filter(
		(c) => !c.type.isSkipped && c.name !== "(" && c.name !== ")" && !c.type.isAnonymous,
	);

	if (args.length === 0) return "()";

	if (args.length === 1 && args[0].name.endsWith("Statement")) {
		return group(
			concat("(", indent(concat(softline, buildDoc(args[0], source))), softline, ")"),
		);
	}

	const argDocs = args.map((a) => buildDoc(a, source));
	return group(concat("(", indent(concat(softline, commaSepDocs(argDocs))), softline, ")"));
});

register("TypeCast", (node, source) => {
	const ch = kids(node);
	const typeNode = ch.find((c) => c.name === "TypeName" || c.name === "Type");
	const value = ch.find(
		(c) =>
			c.name !== "TypeName" &&
			c.name !== "Type" &&
			c.name !== "<" &&
			c.name !== ">" &&
			!c.type.isAnonymous &&
			!c.type.isSkipped,
	);

	if (!typeNode || !value) return defaultHandler(node, source);
	return concat("<", buildDoc(typeNode, source), "> ", buildDoc(value, source));
});

register("Path", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		parts.push(buildDoc(child, source));
	}

	return concat(...parts);
});

register("Subscript", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = ["."];
	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child.name === "Optional") {
			parts.unshift("?");
			continue;
		}
		parts.push(buildDoc(child, source));
	}
	return concat(...parts);
});

register("Lookup", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (
			child.name === "LookupRight" ||
			child.name === "LookupLeft" ||
			child.name === "LookupBoth"
		) {
			parts.push(txt(child, source));
		} else {
			parts.push(buildDoc(child, source));
		}
	}

	return concat(...parts);
});

register(["LookupRight", "LookupLeft", "LookupBoth"], (node, source) => txt(node, source));

register("Closure", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child.name === "Pipe") {
			parts.push("|");
		} else if (child.name === "Block") {
			parts.push(" ");
			parts.push(buildDoc(child, source));
		} else if (child.name === "ParamDefinition") {
			parts.push(buildDoc(child, source));
		} else {
			if (parts.length > 0) parts.push(" ");
			parts.push(buildDoc(child, source));
		}
	}

	return concat(...parts);
});

register("Range", (node, source) => defaultHandler(node, source));

register("Idiom", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];
	for (const child of ch) {
		if (child.type.isSkipped) continue;
		parts.push(buildDoc(child, source));
	}
	return concat(...parts);
});

// ────────────────────────────────────────────
// Literals
// ────────────────────────────────────────────

register("Object", (node, source) => {
	const content = node.getChild("ObjectContent");
	if (!content) return "{}";

	const props = content.getChildren("ObjectProperty");
	if (props.length === 0) return "{}";

	const propDocs = props.map((p) => buildDoc(p, source));

	const hasComplexValue = props.some((p) => {
		let c = p.firstChild;
		while (c) {
			if (
				c.name === "Object" ||
				c.name === "Array" ||
				c.name === "SubQuery" ||
				c.name === "Block"
			) {
				return true;
			}
			c = c.nextSibling;
		}
		return false;
	});

	const isNestedValue =
		node.parent?.name === "ObjectProperty" ||
		node.parent?.name === "ContentClause" ||
		node.parent?.name === "MergeClause";
	const shouldBreak =
		props.length >= 3 || hasComplexValue || (isNestedValue && props.length >= 2);

	return group(
		concat("{", indent(concat(line, commaSepDocs(propDocs, true))), line, "}"),
		shouldBreak,
	);
});

register("ObjectContent", (node, source) => {
	const props = node.getChildren("ObjectProperty");
	return commaSepDocs(
		props.map((p) => buildDoc(p, source)),
		true,
	);
});

register("ObjectProperty", (node, source) => {
	const ch = kids(node);
	const key = ch.find((c) => c.name === "ObjectKey");
	const value = ch.find((c) => c.name !== "ObjectKey" && c.name !== "Colon" && !c.type.isSkipped);
	if (!key || !value) return defaultHandler(node, source);
	return concat(buildDoc(key, source), ": ", buildDoc(value, source));
});

register("ObjectKey", (node, source) => {
	const ch = kids(node);
	if (ch.length === 1) return buildDoc(ch[0], source);
	return defaultHandler(node, source);
});

register("KeyName", (node, source) => txt(node, source));

register("Array", (node, source) => {
	const ch = kids(node);
	const items = ch.filter(
		(c) => !c.type.isSkipped && c.name !== "[" && c.name !== "]" && !c.type.isAnonymous,
	);

	if (items.length === 0) return "[]";

	const itemDocs = items.map((i) => buildDoc(i, source));

	return group(
		concat("[", indent(concat(softline, commaSepDocs(itemDocs, true))), softline, "]"),
	);
});

register("BulkInsert", (node, source) => {
	const ch = kids(node);
	const items = ch.filter(
		(c) =>
			!c.type.isSkipped &&
			c.name !== "[" &&
			c.name !== "]" &&
			!c.type.isAnonymous &&
			!c.type.isError,
	);

	const itemDocs = items.map((i) => buildDoc(i, source));

	return group(concat("[", indent(concat(line, commaSepDocs(itemDocs, true))), line, "]"), true);
});

register("RecordId", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (child.name === "Colon") {
			parts.push(":");
		} else {
			parts.push(buildDoc(child, source));
		}
	}

	return concat(...parts);
});

register(["RecordTbIdent", "RecordIdIdent", "RecordIdString"], (node, source) => txt(node, source));

register("FieldAssignment", (node, source) => {
	const ch = kids(node);
	const parts: Doc[] = [];

	for (const child of ch) {
		if (child.type.isSkipped) continue;
		if (parts.length > 0) parts.push(" ");
		parts.push(buildDoc(child, source));
	}

	return concat(...parts);
});

register("ParamDefinition", (node, source) => {
	const ch = kids(node);
	const varName = ch.find((c) => c.name === "VariableName");
	const colon = ch.find((c) => c.name === "Colon");
	const typeNode = ch.find((c) => c.name === "Type");

	if (!varName) return defaultHandler(node, source);

	if (typeNode && colon) {
		return concat(txt(varName, source), ": ", buildDoc(typeNode, source));
	}

	return txt(varName, source);
});

// ────────────────────────────────────────────
// Leaf types
// ────────────────────────────────────────────

register("Keyword", (node, source) => txt(node, source).toUpperCase());
register("Operator", (node, source) => {
	const t = txt(node, source);
	return /^[a-zA-Z_\s]+$/.test(t) ? t.toUpperCase() : t;
});
register("Literal", (node, source) => txt(node, source).toUpperCase());
register("None", (node, source) => txt(node, source).toUpperCase());
register("Bool", (node, source) => txt(node, source).toLowerCase());

register(
	[
		"Ident",
		"VariableName",
		"FunctionName",
		"TypeName",
		"String",
		"Int",
		"Float",
		"Decimal",
		"Duration",
		"DurationPart",
		"Regex",
		"Point",
		"FormatString",
		"Interpolation",
		"JavaScriptBlock",
		"JavaScriptContent",
		"VersionNumber",
		"Colon",
		"Pipe",
		"BraceOpen",
		"BraceClose",
		"RangeOp",
		"Distance",
		"Filter",
		"AnalyzerTokenizer",
		"TokenType",
		"IndexTypeClause",
		"HttpMethod",
	],
	(node, source) => txt(node, source),
);

register("Type", (node, source) => defaultHandler(node, source));
register("UnionType", (node, source) => defaultHandler(node, source));
register("ParameterizedType", (node, source) => defaultHandler(node, source));
register("LiteralType", (node, source) => defaultHandler(node, source));
register("ArrayType", (node, source) => defaultHandler(node, source));
register("ObjectType", (node, source) => defaultHandler(node, source));

// ────────────────────────────────────────────
// Comments
// ────────────────────────────────────────────

register("Comment", (node, source) => txt(node, source));
register("BlockComment", (node, source) => txt(node, source));

// ────────────────────────────────────────────
// Graph-related (Destructure, Recurse, etc.)
// ────────────────────────────────────────────

register(
	[
		"Destructure",
		"Recurse",
		"RecurseRange",
		"RecurseOptions",
		"GraphPredicate",
		"LookupSelection",
		"GraphFieldSelection",
		"GraphSplitClause",
		"GraphGroupClause",
		"GraphOrderClause",
		"GraphLimitStartComboClause",
		"IdiomFunction",
		"Set",
		"AccessDefinition",
		"ScopeDefinition",
		"MiddlewareClause",
	],
	(node, source) => defaultHandler(node, source),
);
