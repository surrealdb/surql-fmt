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
// Utility functions
// ────────────────────────────────────────────

function getChildren(node: SyntaxNode): SyntaxNode[] {
	const result: SyntaxNode[] = [];
	let child = node.firstChild;

	while (child) {
		result.push(child);
		child = child.nextSibling;
	}

	return result;
}

/** Lezer error nodes also report isSkipped, so check isError to tell them apart from comments. */
function isComment(node: SyntaxNode): boolean {
	return node.type.isSkipped && !node.type.isError;
}

function nodeText(node: SyntaxNode, source: string): string {
	return source.slice(node.from, node.to);
}

function isUppercaseType(name: string): boolean {
	return name === "Keyword" || name === "Literal" || name === "None";
}

/**
 * Formats a leaf node (no children) with appropriate casing:
 * - Keywords, Literals, None → UPPERCASE
 * - Booleans → lowercase
 * - Word-based Operators (AND, OR, IS, etc.) → UPPERCASE; symbol operators preserved
 * - Everything else → preserved as-is
 */
function formatLeaf(node: SyntaxNode, source: string): string {
	const text = nodeText(node, source);

	if (isUppercaseType(node.name)) {
		return text.toUpperCase();
	}

	if (node.name === "Bool") {
		return text.toLowerCase();
	}

	if (node.name === "Operator") {
		return /^[a-zA-Z_\s]+$/.test(text) ? text.toUpperCase() : text;
	}

	return text;
}

function sourceHasBlankLine(source: string, from: number, to: number): boolean {
	return /\n[ \t]*\n/.test(source.slice(from, to));
}

function isLineComment(text: string): boolean {
	return text.startsWith("--") || text.startsWith("//") || text.startsWith("#");
}

function isOwnLineComment(source: string, from: number): boolean {
	let i = from - 1;
	while (i >= 0 && source[i] !== "\n") {
		if (source[i] !== " " && source[i] !== "\t") return false;
		i--;
	}
	return true;
}

function buildCommentDoc(child: SyntaxNode, source: string): { doc: Doc; forceBreak: boolean } {
	const text = nodeText(child, source);

	if (isLineComment(text)) {
		if (isOwnLineComment(source, child.from)) {
			return { doc: concat(text, breakParent), forceBreak: true };
		}
		return { doc: lineSuffix(concat("  ", text)), forceBreak: true };
	}

	return { doc: text, forceBreak: false };
}

function isClauseLike(name: string): boolean {
	return name.endsWith("Clause");
}

function isLogicalOperator(text: string): boolean {
	return text === "AND" || text === "OR" || text === "&&" || text === "||";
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

function hasLogicalOperator(node: SyntaxNode, source: string): boolean {
	let child = node.firstChild;

	while (child) {
		if (child.name === "Operator") {
			const text = nodeText(child, source).toUpperCase().trim();

			if (isLogicalOperator(text)) return true;
		}

		if (hasLogicalOperator(child, source)) return true;
		child = child.nextSibling;
	}

	return false;
}

/**
 * Joins Doc items with commas and line breaks.
 * When `trailing` is true, a trailing comma is added in break mode
 * (for objects and arrays to produce cleaner diffs).
 */
function commaSepDocs(items: Doc[], trailing = false): Doc {
	if (items.length === 0) return "";

	const parts: Doc[] = [];

	for (let index = 0; index < items.length; index++) {
		parts.push(items[index]);

		if (index < items.length - 1) {
			parts.push(",");
			parts.push(line);
		} else if (trailing) {
			parts.push(ifBreak(",", ""));
		}
	}

	return concat(...parts);
}

// ────────────────────────────────────────────
// Constants
// ────────────────────────────────────────────

/**
 * Clauses in DEFINE statements that belong on the header line
 * (e.g. "DEFINE TABLE foo IF NOT EXISTS SCHEMAFULL ...")
 * rather than being indented as sub-clauses.
 *
 * Hardcoded because the formatting decision (header vs. sub-clause) depends
 * on the semantic role of each clause type within DEFINE statements.
 */
const DEFINE_HEADER_CLAUSES = new Set([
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

// ────────────────────────────────────────────
// DocBuilder
// ────────────────────────────────────────────

type NodeHandler = (node: SyntaxNode, source: string) => Doc;

/**
 * Converts a Lezer SurrealQL syntax tree into a Doc IR for the
 * Wadler-Lindig pretty-printing algorithm.
 *
 * Each instance encapsulates per-formatting state, avoiding global mutable variables.
 * Create a new instance for each formatting operation.
 */
export class DocBuilder {
	/**
	 * Set to true inside SubQuery formatting to force nested statements
	 * into multi-line layout regardless of line width.
	 */
	private forceBreakStatement = false;

	/**
	 * Registered handlers which map node names to their formatting functions.
	 */
	private readonly handlers: Map<string, NodeHandler>;

	constructor() {
		this.handlers = new Map();
		this.registerTopLevel();
		this.registerFields();
		this.registerStatements();
		this.registerControlFlow();
		this.registerClauses();
		this.registerSchemaClauses();
		this.registerExpressions();
		this.registerLiterals();
	}

	/**
	 * Builds a Doc IR from a Lezer SurrealQL syntax tree.
	 */
	build(node: SyntaxNode, source: string): Doc {
		if (node.type.isError) {
			return source.slice(node.from, node.to);
		}

		const handler = this.handlers.get(node.name);

		if (handler) {
			return handler(node, source);
		}

		return this.formatDefault(node, source);
	}

	private register(name: string | string[], handler: NodeHandler): void {
		const names = Array.isArray(name) ? name : [name];

		for (const nodeName of names) {
			this.handlers.set(nodeName, handler);
		}
	}

	// ─── Default formatting ────────────────

	/**
	 * Generic handler for nodes without specific formatting rules.
	 * Recursively formats children, collapsing source whitespace to single spaces.
	 */
	private formatDefault(node: SyntaxNode, source: string): Doc {
		const childNodes = getChildren(node);
		const parts: Doc[] = [];

		if (childNodes.length === 0) {
			return formatLeaf(node, source);
		}

		let position = node.from;

		for (const child of childNodes) {
			if (child.from > position) {
				const gap = source.slice(position, child.from);
				const trimmed = gap.replace(/\s+/g, " ").trim();

				if (trimmed) {
					if (parts.length > 0 && !trimmed.startsWith(",")) {
						parts.push(" ");
					}

					parts.push(trimmed);

					if (!trimmed.endsWith("(")) {
						parts.push(" ");
					}
				} else if (parts.length > 0) {
					parts.push(" ");
				}
			}

			if (isComment(child)) {
				parts.push(nodeText(child, source));
			} else {
				parts.push(this.build(child, source));
			}

			position = child.to;
		}

		const trailing = source.slice(position, node.to).trim();

		if (trailing) {
			parts.push(trailing);
		}

		return concat(...parts);
	}

	// ─── Shared handler patterns ───────────

	/**
	 * Determines whether a statement should use multi-line layout.
	 * Triggers on: forced break (SubQuery context), 3+ field items,
	 * nested SubQueries/Blocks, or compound WHERE conditions with AND/OR.
	 */
	private shouldStatementBreak(node: SyntaxNode, source: string): boolean {
		if (this.forceBreakStatement) return true;

		const fieldsNode = node.getChild("Fields");

		if (fieldsNode) {
			const items = [
				...fieldsNode.getChildren("Predicate"),
				...fieldsNode.getChildren("Any"),
			];

			if (items.length >= 3) return true;
		}

		if (hasDescendant(node, "SubQuery")) return true;
		if (hasDescendant(node, "Block")) return true;

		const whereClause = node.getChild("WhereClause");

		if (whereClause && hasLogicalOperator(whereClause, source)) return true;

		return false;
	}

	/** Joins all children with spaces, preserving comments via lineSuffix. */
	private spaceJoinedChildren(node: SyntaxNode, source: string): Doc {
		const childNodes = getChildren(node);
		const items: Doc[] = [];

		for (const child of childNodes) {
			if (isComment(child)) {
				if (items.length > 0) {
					items[items.length - 1] = concat(
						items[items.length - 1],
						lineSuffix(concat("  ", nodeText(child, source))),
					);
				}
				continue;
			}
			items.push(this.build(child, source));
		}

		return join(" ", items);
	}

	/** Concatenates all children without separator, preserving comments via lineSuffix. */
	private concatChildren(node: SyntaxNode, source: string): Doc {
		const childNodes = getChildren(node);
		const parts: Doc[] = [];

		for (const child of childNodes) {
			if (isComment(child)) {
				parts.push(lineSuffix(concat("  ", nodeText(child, source))));
				continue;
			}
			parts.push(this.build(child, source));
		}

		return concat(...parts);
	}

	// ─── DEFINE FUNCTION helper ────────────

	private formatDefineFunction(
		childNodes: SyntaxNode[],
		functionBlock: SyntaxNode,
		functionParams: SyntaxNode[],
		source: string,
	): Doc {
		const headerParts: Doc[] = [];
		const lastParamEnd = functionParams[functionParams.length - 1].to;
		let returnType: SyntaxNode | null = null;

		const trailingComments: Doc[] = [];

		for (const child of childNodes) {
			if (isComment(child)) {
				trailingComments.push(lineSuffix(concat("  ", nodeText(child, source))));
				continue;
			}
			if (child === functionBlock) continue;
			if (functionParams.includes(child)) continue;

			if (child.name === "Type" && child.from > lastParamEnd) {
				returnType = child;
				continue;
			}

			headerParts.push(this.build(child, source));
		}

		const paramDocs = functionParams.map((param) => this.build(param, source));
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

		const returnArrow = returnType ? concat(" -> ", this.build(returnType, source)) : "";

		return concat(
			join(" ", headerParts),
			paramsFormatted,
			returnArrow,
			" ",
			this.build(functionBlock, source),
			...trailingComments,
		);
	}

	// ─── Top level ─────────────────────────

	private registerTopLevel(): void {
		this.register("SurrealQL", (node, source) => {
			// Error recovery only reaches here for input without code: stray
			// semicolons and the empty statements the parser inserts around them.
			const childNodes = getChildren(node).filter(
				(child) => !child.type.isError && child.to > child.from,
			);

			if (childNodes.length === 0) return "";

			type Entry =
				| { kind: "stmt"; node: SyntaxNode; isBegin: boolean; isCommit: boolean }
				| { kind: "comment"; node: SyntaxNode };

			const entries: Entry[] = [];

			for (const child of childNodes) {
				if (isComment(child)) {
					entries.push({ kind: "comment", node: child });
				} else {
					entries.push({
						kind: "stmt",
						node: child,
						isBegin: child.name === "BeginStatement",
						isCommit:
							child.name === "CommitStatement" || child.name === "CancelStatement",
					});
				}
			}

			let inTransaction = false;
			const parts: Doc[] = [];

			for (let index = 0; index < entries.length; index++) {
				const entry = entries[index];

				const hasBlank =
					index > 0 &&
					sourceHasBlankLine(source, entries[index - 1].node.to, entry.node.from);

				if (entry.kind === "comment") {
					if (parts.length > 0) {
						parts.push(hardline);

						if (hasBlank) parts.push(hardline);
					}

					parts.push(nodeText(entry.node, source));
					continue;
				}

				if (entry.isBegin) {
					if (parts.length > 0) {
						parts.push(hardline);

						if (hasBlank) parts.push(hardline);
					}

					inTransaction = true;
					parts.push(this.build(entry.node, source));
					parts.push(";");
				} else if (entry.isCommit) {
					parts.push(hardline);
					parts.push(this.build(entry.node, source));
					parts.push(";");
					inTransaction = false;
				} else if (inTransaction) {
					parts.push(indent(concat(hardline, this.build(entry.node, source), ";")));
				} else {
					if (parts.length > 0) {
						parts.push(hardline);

						if (hasBlank) parts.push(hardline);
					}

					parts.push(this.build(entry.node, source));
					parts.push(";");
				}
			}

			if (parts.length > 0) parts.push(hardline);

			return concat(...parts);
		});
	}

	// ─── Fields ────────────────────────────

	private registerFields(): void {
		this.register("Fields", (node, source) => {
			const childNodes = getChildren(node);

			const valueKeyword = childNodes.find(
				(child) =>
					child.name === "Keyword" && nodeText(child, source).toUpperCase() === "VALUE",
			);

			if (valueKeyword) {
				const predicates = node.getChildren("Predicate");

				if (predicates.length === 0) return "VALUE";

				return concat("VALUE ", this.build(predicates[0], source));
			}

			const fieldItems: Doc[] = [];

			for (const child of childNodes) {
				if (child.name === "Any" || child.name === "Predicate") {
					fieldItems.push(this.build(child, source));
				} else if (isComment(child) && fieldItems.length > 0) {
					const text = nodeText(child, source);
					const suffix = isLineComment(text)
						? concat(lineSuffix(concat("  ", text)), breakParent)
						: lineSuffix(concat("  ", text));
					fieldItems[fieldItems.length - 1] = concat(
						fieldItems[fieldItems.length - 1],
						suffix,
					);
				}
			}

			if (fieldItems.length === 0) return this.formatDefault(node, source);

			return commaSepDocs(fieldItems);
		});

		this.register("Predicate", (node, source) => {
			const childNodes = getChildren(node);

			if (childNodes.length === 1) return this.build(childNodes[0], source);

			const value = childNodes[0];

			const asKeyword = childNodes.find(
				(child) =>
					child.name === "Keyword" && nodeText(child, source).toUpperCase() === "AS",
			);

			const alias = childNodes[childNodes.length - 1];

			if (asKeyword && alias !== asKeyword) {
				return concat(this.build(value, source), " AS ", this.build(alias, source));
			}

			return this.formatDefault(node, source);
		});

		this.register("Any", () => "*");
	}

	// ─── Statements ────────────────────────

	private registerStatements(): void {
		this.registerSelect();
		this.registerDML();
		this.registerRelate();
		this.registerInsert();
		this.registerDefine();
	}

	private registerSelect(): void {
		this.register(["SelectStatement", "LiveSelectStatement"], (node, source) => {
			const childNodes = getChildren(node);
			const fieldsNode = node.getChild("Fields");

			const selectKeywords: Doc[] = [];
			let fieldsDoc: Doc = "";
			let omitDoc: Doc = "";
			const fromParts: Doc[] = [];
			const clauseParts: Doc[] = [];
			const preFromComments: Doc[] = [];
			let phase: "header" | "targets" | "clauses" = "header";
			const directFieldItems: SyntaxNode[] = [];
			let forceBreakFromComment = false;

			for (const child of childNodes) {
				if (isComment(child)) {
					const { doc, forceBreak } = buildCommentDoc(child, source);
					if (forceBreak) forceBreakFromComment = true;
					if (phase === "header") {
						preFromComments.push(doc);
					} else if (phase === "targets") {
						if (forceBreak) {
							clauseParts.push(doc);
						} else {
							fromParts.push(doc);
						}
					} else {
						clauseParts.push(doc);
					}
					continue;
				}

				const name = child.name;

				if (name === "Keyword") {
					const text = nodeText(child, source).toUpperCase();

					if (text === "SELECT" || text === "LIVE") {
						selectKeywords.push(text);
						continue;
					}

					if (text === "FROM") {
						phase = "targets";
						fromParts.push("FROM");
						continue;
					}

					if (text === "ONLY" && phase === "targets") {
						fromParts.push("ONLY");
						continue;
					}
				}

				if (name === "Fields") {
					fieldsDoc = this.build(child, source);
					continue;
				}

				if ((name === "Predicate" || name === "Any") && phase === "header") {
					directFieldItems.push(child);
					continue;
				}

				if (name === "OmitClause") {
					omitDoc = this.build(child, source);
					continue;
				}

				if (child.type.is("ModifierClause")) {
					phase = "clauses";
					clauseParts.push(this.build(child, source));
					continue;
				}

				if (phase === "targets") {
					fromParts.push(this.build(child, source));
					continue;
				}

				selectKeywords.push(this.build(child, source));
			}

			if (directFieldItems.length > 0 && fieldsDoc === "") {
				fieldsDoc = commaSepDocs(directFieldItems.map((item) => this.build(item, source)));
			}

			const fieldItems = fieldsNode
				? [...fieldsNode.getChildren("Predicate"), ...fieldsNode.getChildren("Any")]
				: directFieldItems;

			const shouldBreak =
				this.shouldStatementBreak(node, source) ||
				fieldItems.length >= 3 ||
				forceBreakFromComment;

			const indentFields = shouldBreak && fieldItems.length > 1;
			const parts: Doc[] = [join(" ", selectKeywords)];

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

			for (const comment of preFromComments) {
				parts.push(comment);
			}

			if (fromParts.length > 0) {
				parts.push(line);
				parts.push(join(" ", fromParts));
			}

			for (const clause of clauseParts) {
				parts.push(line);
				parts.push(clause);
			}

			return group(concat(...parts), shouldBreak);
		});
	}

	private registerDML(): void {
		this.register(
			["CreateStatement", "UpdateStatement", "DeleteStatement", "UpsertStatement"],
			(node, source) => {
				const childNodes = getChildren(node);
				let shouldBreak = this.shouldStatementBreak(node, source);

				const headerParts: Doc[] = [];
				let dataDoc: Doc = "";
				const modifierClauses: Doc[] = [];
				let hasBlockData = false;

				let seenModifier = false;
				let headerHasLineComment = false;

				for (const child of childNodes) {
					if (isComment(child)) {
						const { doc, forceBreak } = buildCommentDoc(child, source);
						if (forceBreak) shouldBreak = true;
						if (seenModifier) {
							modifierClauses.push(doc);
						} else if (headerParts.length > 0) {
							headerParts[headerParts.length - 1] = concat(
								headerParts[headerParts.length - 1],
								doc,
							);
							if (forceBreak) headerHasLineComment = true;
						}
						continue;
					}

					const doc = this.build(child, source);

					if (child.type.is("DataClause")) {
						seenModifier = true;
						dataDoc = doc;
						hasBlockData =
							child.name === "ContentClause" ||
							child.name === "MergeClause" ||
							child.name === "PatchClause" ||
							child.name === "ReplaceClause";
					} else if (child.type.is("ModifierClause")) {
						seenModifier = true;
						modifierClauses.push(doc);
					} else {
						headerParts.push(doc);
					}
				}

				const parts: Doc[] = [join(" ", headerParts)];

				if (dataDoc !== "") {
					parts.push(headerHasLineComment ? line : " ");
					parts.push(dataDoc);
				}

				for (const clause of modifierClauses) {
					if (hasBlockData) {
						parts.push(" ");
						hasBlockData = false;
					} else {
						parts.push(line);
					}

					parts.push(clause);
				}

				return group(concat(...parts), shouldBreak);
			},
		);
	}

	private registerRelate(): void {
		this.register("RelateStatement", (node, source) => {
			const childNodes = getChildren(node);
			let shouldBreak = this.shouldStatementBreak(node, source);

			const headerParts: Doc[] = [];
			let dataDoc: Doc = "";
			const modifierClauses: Doc[] = [];
			let hasBlockData = false;
			let prevWasArrow = false;

			for (const child of childNodes) {
				if (isComment(child)) {
					const { doc, forceBreak } = buildCommentDoc(child, source);
					modifierClauses.push(doc);
					if (forceBreak) shouldBreak = true;
					continue;
				}

				if (child.type.is("DataClause")) {
					dataDoc = this.build(child, source);
					hasBlockData = child.name === "ContentClause";
				} else if (child.type.is("ModifierClause")) {
					modifierClauses.push(this.build(child, source));
				} else if (
					child.name === "LookupRight" ||
					child.name === "LookupLeft" ||
					child.name === "LookupBoth"
				) {
					headerParts.push(" -> ");
					prevWasArrow = true;
				} else {
					if (headerParts.length > 0 && !prevWasArrow) headerParts.push(" ");
					headerParts.push(this.build(child, source));
					prevWasArrow = false;
				}
			}

			const parts: Doc[] = [concat(...headerParts)];

			if (dataDoc !== "") {
				parts.push(" ");
				parts.push(dataDoc);
			}

			for (const clause of modifierClauses) {
				if (hasBlockData) {
					parts.push(" ");
					hasBlockData = false;
				} else {
					parts.push(line);
				}

				parts.push(clause);
			}

			return group(concat(...parts), shouldBreak);
		});
	}

	private registerInsert(): void {
		this.register("InsertStatement", (node, source) => {
			const childNodes = getChildren(node);
			const headerParts: Doc[] = [];
			const modifierClauses: Doc[] = [];
			let dataDoc: Doc = "";

			let shouldBreak = false;

			for (const child of childNodes) {
				if (isComment(child)) {
					const { doc, forceBreak } = buildCommentDoc(child, source);
					modifierClauses.push(doc);
					if (forceBreak) shouldBreak = true;
					continue;
				}

				const doc = this.build(child, source);

				if (
					child.name === "Object" ||
					child.name === "BulkInsert" ||
					child.name === "VariableName"
				) {
					dataDoc = doc;
				} else if (child.type.is("ModifierClause")) {
					modifierClauses.push(doc);
				} else {
					headerParts.push(doc);
				}
			}

			const parts: Doc[] = [join(" ", headerParts)];

			if (dataDoc !== "") {
				parts.push(" ");
				parts.push(dataDoc);
			}

			for (const clause of modifierClauses) {
				parts.push(line);
				parts.push(clause);
			}

			return group(concat(...parts), shouldBreak);
		});
	}

	private registerDefine(): void {
		this.register("DefineStatement", (node, source) => {
			const childNodes = getChildren(node);

			const functionBlock = childNodes.find((child) => child.name === "Block");
			const functionParams = childNodes.filter((child) => child.name === "ParamDefinition");

			if (functionBlock && functionParams.length > 0) {
				return this.formatDefineFunction(childNodes, functionBlock, functionParams, source);
			}

			const headerParts: Doc[] = [];
			const subClauses: Doc[] = [];

			for (const child of childNodes) {
				if (isComment(child)) {
					const { doc } = buildCommentDoc(child, source);
					subClauses.push(doc);
					continue;
				}

				const name = child.name;
				const doc = this.build(child, source);

				if (DEFINE_HEADER_CLAUSES.has(name)) {
					headerParts.push(doc);
				} else if (isClauseLike(name) || name === "Block") {
					subClauses.push(doc);
				} else {
					headerParts.push(doc);
				}
			}

			if (subClauses.length === 0) {
				return join(" ", headerParts);
			}

			const parts: Doc[] = [join(" ", headerParts)];

			for (const subClause of subClauses) {
				parts.push(indent(concat(line, subClause)));
			}

			return group(concat(...parts));
		});
	}

	// ─── Control flow ──────────────────────

	private registerControlFlow(): void {
		this.register("IfElseStatement", (node, source) => {
			const childNodes = getChildren(node);
			const parts: Doc[] = [];

			for (const child of childNodes) {
				if (isComment(child)) {
					parts.push(lineSuffix(concat("  ", nodeText(child, source))));
					continue;
				}

				if (child.name === "Keyword") {
					parts.push(this.build(child, source));
					parts.push(" ");
				} else {
					parts.push(this.build(child, source));
				}
			}

			return concat(...parts);
		});

		this.register("Modern", (node, source) => {
			const childNodes = getChildren(node);
			const parts: Doc[] = [];
			let index = 0;

			const nextNonSkipped = (from: number): SyntaxNode | undefined => {
				for (let i = from + 1; i < childNodes.length; i++) {
					if (!isComment(childNodes[i])) return childNodes[i];
				}
				return undefined;
			};

			while (index < childNodes.length) {
				const child = childNodes[index];

				if (isComment(child)) {
					parts.push(lineSuffix(concat("  ", nodeText(child, source))));
					index++;
					continue;
				}

				if (child.name === "Block") {
					parts.push(this.build(child, source));
					const next = nextNonSkipped(index);

					if (
						next &&
						next.name === "Keyword" &&
						nodeText(next, source).toUpperCase() === "ELSE"
					) {
						parts.push(" ");
					}
				} else if (
					child.name === "Keyword" &&
					nodeText(child, source).toUpperCase() === "ELSE"
				) {
					parts.push("ELSE ");
					const next = nextNonSkipped(index);

					if (
						next &&
						next.name === "Keyword" &&
						nodeText(next, source).toUpperCase() === "IF"
					) {
						parts.push("IF ");
						index = childNodes.indexOf(next);
					}
				} else {
					parts.push(this.build(child, source));
					const next = nextNonSkipped(index);

					if (next && next.name === "Block") {
						parts.push(" ");
					}
				}

				index++;
			}

			return concat(...parts);
		});

		this.register("Legacy", (node, source) => {
			const childNodes = getChildren(node);
			const condition: Doc[] = [];
			const branches: Doc[][] = [];

			for (const child of childNodes) {
				if (isComment(child)) {
					const { doc, forceBreak } = buildCommentDoc(child, source);
					const target = branches.length > 0 ? branches[branches.length - 1] : condition;
					target.push(doc);
					if (forceBreak) target.push(breakParent);
					continue;
				}

				const text = child.name === "Keyword" ? nodeText(child, source).toUpperCase() : "";
				const current = branches[branches.length - 1];

				if (text === "END") break;

				if (text === "ELSE" || (text === "THEN" && current?.[0] !== "ELSE IF")) {
					branches.push([text]);
				} else if (text === "IF" && current?.[0] === "ELSE") {
					current[0] = "ELSE IF";
				} else if (text === "THEN") {
					current.push(" THEN");
				} else if (current) {
					current.push(" ", this.build(child, source));
				} else {
					condition.push(this.build(child, source));
				}
			}

			return group(
				concat(
					...condition,
					indent(concat(...branches.map((branch) => concat(line, ...branch)))),
					line,
					"END",
				),
			);
		});

		this.register("Block", (node, source) => {
			const childNodes = getChildren(node);

			const stmtNodes = childNodes.filter(
				(child) =>
					child.name !== "BraceOpen" && child.name !== "BraceClose" && !isComment(child),
			);

			const commentNodes = childNodes.filter((child) => isComment(child));
			const entries = [...stmtNodes, ...commentNodes].sort((a, b) => a.from - b.from);

			if (entries.length === 0) {
				return "{}";
			}

			const bodyParts: Doc[] = [];

			for (let index = 0; index < entries.length; index++) {
				if (index > 0) {
					const hasBlank = sourceHasBlankLine(
						source,
						entries[index - 1].to,
						entries[index].from,
					);

					bodyParts.push(hardline);

					if (hasBlank) bodyParts.push(hardline);
				}

				const child = entries[index];

				if (isComment(child)) {
					bodyParts.push(nodeText(child, source));
				} else {
					bodyParts.push(this.build(child, source));
					bodyParts.push(";");
				}
			}

			return concat("{", indent(concat(hardline, ...bodyParts)), hardline, "}");
		});

		this.register("LetStatement", (node, source) => {
			const childNodes = getChildren(node);
			const parts: Doc[] = [];

			for (const child of childNodes) {
				if (isComment(child)) {
					const text = nodeText(child, source);
					if (isLineComment(text)) {
						parts.push(lineSuffix(concat("  ", text)));
					} else {
						if (parts.length > 0) parts.push(" ");
						parts.push(text);
					}
					continue;
				}

				if (parts.length > 0) parts.push(" ");

				if (child.name === "ParamDefinition") {
					parts.push(this.build(child, source));
					parts.push(" =");
				} else {
					parts.push(this.build(child, source));
				}
			}

			return group(concat(...parts));
		});

		this.register(["BreakStatement", "ContinueStatement"], (node, source) => {
			return nodeText(node, source).toUpperCase();
		});

		this.register(
			[
				"ForStatement",
				"BeginStatement",
				"CommitStatement",
				"CancelStatement",
				"ReturnStatement",
				"ThrowStatement",
			],
			(node, source) => this.spaceJoinedChildren(node, source),
		);
	}

	// ─── Clauses ───────────────────────────

	private registerClauses(): void {
		this.register("WhereClause", (node, source) => {
			const childNodes = getChildren(node);

			const valueNode = childNodes.find(
				(child) => child.name !== "Keyword" && !isComment(child),
			);

			if (!valueNode) return "WHERE";

			if (hasLogicalOperator(valueNode, source)) {
				const conditionDoc = this.build(valueNode, source);

				return group(concat("WHERE", indent(concat(line, conditionDoc))), true);
			}

			return group(concat("WHERE ", this.build(valueNode, source)));
		});

		this.register("SetClause", (node, source) => {
			const assignments = node.getChildren("FieldAssignment");

			if (assignments.length === 0) return this.formatDefault(node, source);

			const docs = assignments.map((assignment) => this.build(assignment, source));

			const result = concat("SET", indent(concat(line, commaSepDocs(docs))));

			if (assignments.length >= 3) {
				return concat(result, breakParent);
			}

			return result;
		});

		this.register(
			["ContentClause", "MergeClause", "PatchClause", "ReplaceClause"],
			(node, source) => {
				const childNodes = getChildren(node);
				const keyword = childNodes.find((child) => child.name === "Keyword");

				const value = childNodes.find(
					(child) => child.name !== "Keyword" && !isComment(child),
				);

				if (!keyword || !value) return this.formatDefault(node, source);

				return concat(
					nodeText(keyword, source).toUpperCase(),
					" ",
					this.build(value, source),
				);
			},
		);

		this.register("UnsetClause", (node, source) => {
			const childNodes = getChildren(node);

			const assignments = childNodes.filter(
				(child) => child.name === "FieldAssignment" || child.name === "Ident",
			);

			const docs = assignments.map((assignment) => this.build(assignment, source));

			return concat("UNSET ", join(", ", docs));
		});

		this.register("ReturnClause", (node, source) => {
			const childNodes = getChildren(node);
			const parts: Doc[] = ["RETURN"];

			for (const child of childNodes) {
				if (isComment(child)) {
					parts.push(lineSuffix(concat("  ", nodeText(child, source))));
					continue;
				}

				if (
					child.name === "Keyword" &&
					nodeText(child, source).toUpperCase() === "RETURN"
				) {
					continue;
				}

				parts.push(" ");
				parts.push(this.build(child, source));
			}

			return concat(...parts);
		});

		this.register("GroupClause", (node, source) => {
			const childNodes = getChildren(node);
			const items: Doc[] = [];
			const keywordParts: string[] = [];

			for (const child of childNodes) {
				if (isComment(child)) {
					items.push(lineSuffix(concat("  ", nodeText(child, source))));
					continue;
				}

				if (child.name === "Keyword") {
					keywordParts.push(nodeText(child, source).toUpperCase());
				} else if (child.name === "Idiom") {
					items.push(this.build(child, source));
				}
			}

			const prefix = keywordParts.join(" ");

			if (items.length === 0) return prefix;

			return concat(prefix, " ", join(", ", items));
		});

		this.register("OrderClause", (node, source) => {
			const childNodes = getChildren(node);
			const orders: Doc[] = [];
			const keywordParts: string[] = [];

			for (const child of childNodes) {
				if (isComment(child)) {
					orders.push(lineSuffix(concat("  ", nodeText(child, source))));
					continue;
				}

				if (child.name === "Keyword") {
					keywordParts.push(nodeText(child, source).toUpperCase());
				} else if (child.name === "Order" || child.name === "FunctionCall") {
					orders.push(this.build(child, source));
				}
			}

			const prefix = keywordParts.join(" ");

			if (orders.length === 0) return prefix;

			return concat(prefix, " ", join(", ", orders));
		});

		this.register("FetchClause", (node, source) => {
			const childNodes = getChildren(node);
			const items: Doc[] = [];

			for (const child of childNodes) {
				if (isComment(child)) {
					items.push(lineSuffix(concat("  ", nodeText(child, source))));
					continue;
				}
				if (child.name === "Keyword") continue;

				items.push(this.build(child, source));
			}

			return concat("FETCH ", join(", ", items));
		});

		this.register("LimitStartComboClause", (node, source) => {
			const childNodes = getChildren(node);
			const parts: Doc[] = [];

			for (const child of childNodes) {
				if (isComment(child)) {
					parts.push(lineSuffix(concat("  ", nodeText(child, source))));
					continue;
				}

				if (parts.length > 0) parts.push(line);

				parts.push(this.build(child, source));
			}

			return concat(...parts);
		});

		this.register(["Order", "LimitClause", "StartClause", "FieldAssignment"], (node, source) =>
			this.spaceJoinedChildren(node, source),
		);
	}

	// ─── Schema sub-clauses ────────────────

	private registerSchemaClauses(): void {
		this.register("PermissionsForClause", (node, source) => {
			const groups = node.getChildren("PermissionGroup");

			if (groups.length === 0) {
				const childNodes = getChildren(node);
				const fullOrNone = childNodes.find(
					(child) => child.name === "Literal" || child.name === "None",
				);

				if (fullOrNone) {
					return concat("PERMISSIONS ", nodeText(fullOrNone, source).toUpperCase());
				}

				return "PERMISSIONS";
			}

			const groupDocs = groups.map((g) => this.build(g, source));

			return concat(
				"PERMISSIONS",
				indent(concat(...groupDocs.map((doc) => concat(hardline, doc)))),
			);
		});

		this.register("PermissionGroup", (node, source) => {
			const childNodes = getChildren(node);
			const parts: Doc[] = ["FOR"];
			const actions: string[] = [];

			for (const child of childNodes) {
				if (isComment(child)) {
					if (actions.length > 0) {
						parts.push(actions.join(", "));
						actions.length = 0;
					}
					parts.push(lineSuffix(concat("  ", nodeText(child, source))));
					continue;
				}

				if (child.name === "Keyword") {
					const text = nodeText(child, source).toUpperCase();
					if (text !== "FOR") {
						actions.push(text.toLowerCase());
					}
				} else if (child.name === "None") {
					if (actions.length > 0) {
						parts.push(actions.join(", "));
						actions.length = 0;
					}
					parts.push("NONE");
				} else if (child.name === "Literal") {
					if (actions.length > 0) {
						parts.push(actions.join(", "));
						actions.length = 0;
					}
					parts.push(nodeText(child, source).toUpperCase());
				} else {
					if (actions.length > 0) {
						parts.push(actions.join(", "));
						actions.length = 0;
					}
					parts.push(this.build(child, source));
				}
			}

			if (actions.length > 0) {
				parts.push(actions.join(", "));
			}

			return join(" ", parts);
		});

		this.register("PermissionsBasicClause", (node, source) => {
			const childNodes = getChildren(node);
			const parts: Doc[] = ["PERMISSIONS"];

			for (const child of childNodes) {
				if (isComment(child)) {
					parts.push(lineSuffix(concat("  ", nodeText(child, source))));
					continue;
				}

				if (
					child.name === "Keyword" &&
					nodeText(child, source).toUpperCase() === "PERMISSIONS"
				) {
					continue;
				}

				parts.push(" ");
				parts.push(this.build(child, source));
			}

			return concat(...parts);
		});

		this.register("TableViewClause", (node, source) => {
			const childNodes = getChildren(node);
			const innerParts: Doc[] = [];

			for (const child of childNodes) {
				if (isComment(child)) {
					innerParts.push(lineSuffix(concat("  ", nodeText(child, source))));
					continue;
				}

				if (child.name === "Keyword") {
					const text = nodeText(child, source).toUpperCase();

					if (text === "AS") continue;

					innerParts.push(text);
				} else {
					innerParts.push(this.build(child, source));
				}
			}

			return concat("AS ", join(" ", innerParts));
		});

		this.register(["SignupClause", "SigninClause", "AuthenticateClause"], (node, source) => {
			const childNodes = getChildren(node);
			const keyword = childNodes.find((child) => child.name === "Keyword");

			const body = childNodes.find(
				(child) => child.name === "SubQuery" || child.name === "Block",
			);

			if (!keyword || !body) return this.formatDefault(node, source);

			return concat(nodeText(keyword, source).toUpperCase(), " ", this.build(body, source));
		});

		this.register("AccessTypeClause", (node, source) => {
			const childNodes = getChildren(node);
			const parts: Doc[] = [];

			for (const child of childNodes) {
				if (isComment(child)) {
					parts.push(lineSuffix(concat("  ", nodeText(child, source))));
					continue;
				}

				if (child.name === "SignupClause" || child.name === "SigninClause") {
					parts.push(indent(concat(line, this.build(child, source))));
				} else {
					if (parts.length > 0) parts.push(" ");
					parts.push(this.build(child, source));
				}
			}

			return group(concat(...parts));
		});

		this.register("IfNotExistsClause", () => "IF NOT EXISTS");
		this.register("IfExistsClause", () => "IF EXISTS");
		this.register("OverwriteClause", () => "OVERWRITE");
	}

	// ─── Expressions ───────────────────────

	private registerExpressions(): void {
		this.register("BinaryExpression", (node, source) => {
			const childNodes = getChildren(node);

			if (childNodes.length !== 3) return this.formatDefault(node, source);

			const [leftNode, operatorNode, rightNode] = childNodes;
			const operatorText = nodeText(operatorNode, source);

			const normalizedOperator = /^[a-zA-Z_\s]+$/.test(operatorText)
				? operatorText.toUpperCase()
				: operatorText;

			const isLogical = isLogicalOperator(normalizedOperator);
			const leftDoc = this.build(leftNode, source);
			const rightDoc = this.build(rightNode, source);

			if (isLogical) {
				const chain = concat(leftDoc, line, normalizedOperator, " ", rightDoc);
				const parent = node.parent;

				// A WHERE condition and the rest of its chain break with the clause.
				if (parent?.name === "WhereClause" || parent?.name === "BinaryExpression") {
					return chain;
				}

				return group(chain);
			}

			return concat(leftDoc, " ", normalizedOperator, " ", rightDoc);
		});

		this.register("UnaryExpression", (node, source) => this.concatChildren(node, source));

		this.register("SubQuery", (node, source) => {
			const childNodes = getChildren(node);

			const bodyNodes = childNodes.filter(
				(child) =>
					!isComment(child) &&
					!child.type.isAnonymous &&
					child.name !== "(" &&
					child.name !== ")",
			);

			const commentDocs: Doc[] = [];
			for (const child of childNodes) {
				if (isComment(child)) {
					commentDocs.push(lineSuffix(concat("  ", nodeText(child, source))));
				}
			}

			if (bodyNodes.length === 0) return "()";

			const body = bodyNodes[0];

			if (!body.type.is("Statement") && !hasLogicalOperator(body, source)) {
				return group(
					concat(
						"(",
						indent(concat(softline, this.build(body, source), ...commentDocs)),
						softline,
						")",
					),
				);
			}

			const previousForce = this.forceBreakStatement;
			this.forceBreakStatement = true;
			const innerDoc = this.build(body, source);
			this.forceBreakStatement = previousForce;

			return group(
				concat("(", indent(concat(hardline, innerDoc, ...commentDocs)), hardline, ")"),
			);
		});

		this.register("ArgumentList", (node, source) => {
			const childNodes = getChildren(node);

			const args = childNodes.filter(
				(child) =>
					!isComment(child) &&
					child.name !== "(" &&
					child.name !== ")" &&
					!child.type.isAnonymous,
			);

			const commentDocs: Doc[] = [];
			for (const child of childNodes) {
				if (isComment(child)) {
					commentDocs.push(lineSuffix(concat("  ", nodeText(child, source))));
				}
			}

			if (args.length === 0) return "()";

			if (args.length === 1 && args[0].name.endsWith("Statement")) {
				return group(
					concat(
						"(",
						indent(concat(softline, this.build(args[0], source), ...commentDocs)),
						softline,
						")",
					),
				);
			}

			const argDocs = args.map((arg) => this.build(arg, source));

			return group(
				concat(
					"(",
					indent(concat(softline, commaSepDocs(argDocs), ...commentDocs)),
					softline,
					")",
				),
			);
		});

		this.register("TypeCast", (node, source) => {
			const childNodes = getChildren(node);

			const typeNode = childNodes.find(
				(child) => child.name === "TypeName" || child.name === "Type",
			);

			const value = childNodes.find(
				(child) =>
					child.name !== "TypeName" &&
					child.name !== "Type" &&
					child.name !== "<" &&
					child.name !== ">" &&
					!child.type.isAnonymous &&
					!isComment(child),
			);

			if (!typeNode || !value) return this.formatDefault(node, source);

			return concat("<", this.build(typeNode, source), "> ", this.build(value, source));
		});

		this.register("Subscript", (node, source) => {
			const childNodes = getChildren(node);
			const parts: Doc[] = ["."];

			for (const child of childNodes) {
				if (isComment(child)) {
					parts.push(lineSuffix(concat("  ", nodeText(child, source))));
					continue;
				}

				if (child.name === "Optional") {
					parts.unshift("?");
					continue;
				}

				parts.push(this.build(child, source));
			}

			return concat(...parts);
		});

		this.register("Closure", (node, source) => {
			const childNodes = getChildren(node);
			const parts: Doc[] = [];

			for (const child of childNodes) {
				if (isComment(child)) {
					parts.push(lineSuffix(concat("  ", nodeText(child, source))));
					continue;
				}

				if (child.name === "Pipe") {
					parts.push("|");
				} else if (child.name === "Block") {
					parts.push(" ");
					parts.push(this.build(child, source));
				} else if (child.name === "ParamDefinition") {
					if (child.prevSibling?.name === "ParamDefinition") parts.push(", ");
					parts.push(this.build(child, source));
				} else {
					if (parts.length > 0) parts.push(" ");
					parts.push(this.build(child, source));
				}
			}

			return concat(...parts);
		});

		this.register(["FunctionCall", "Path", "Idiom", "Lookup", "RecordId"], (node, source) =>
			this.concatChildren(node, source),
		);
	}

	// ─── Literals ──────────────────────────

	private registerLiterals(): void {
		this.register("Number", (node, source) => nodeText(node, source));

		this.register("Object", (node, source) => {
			const content = node.getChild("ObjectContent");

			if (!content) return "{}";

			const props = content.getChildren("ObjectProperty");

			if (props.length === 0) return "{}";

			const propDocs = props.map((prop) => this.build(prop, source));

			const hasComplexValue = props.some((prop) => {
				let child = prop.firstChild;

				while (child) {
					if (
						child.name === "Object" ||
						child.name === "Array" ||
						child.name === "SubQuery" ||
						child.name === "Block"
					) {
						return true;
					}

					child = child.nextSibling;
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

		this.register("ObjectContent", (node, source) => {
			const props = node.getChildren("ObjectProperty");

			return commaSepDocs(
				props.map((prop) => this.build(prop, source)),
				true,
			);
		});

		this.register("ObjectProperty", (node, source) => {
			const childNodes = getChildren(node);
			const key = childNodes.find((child) => child.name === "ObjectKey");

			const value = childNodes.find(
				(child) =>
					child.name !== "ObjectKey" && child.name !== "Colon" && !isComment(child),
			);

			if (!key || !value) return this.formatDefault(node, source);

			const commentDocs: Doc[] = [];
			for (const child of childNodes) {
				if (isComment(child)) {
					commentDocs.push(lineSuffix(concat("  ", nodeText(child, source))));
				}
			}

			return concat(this.build(key, source), ": ", this.build(value, source), ...commentDocs);
		});

		this.register("ObjectKey", (node, source) => {
			const childNodes = getChildren(node);

			if (childNodes.length === 1) return this.build(childNodes[0], source);

			return this.formatDefault(node, source);
		});

		this.register("Array", (node, source) => {
			const childNodes = getChildren(node);

			const itemDocs: Doc[] = [];
			for (const child of childNodes) {
				if (isComment(child)) {
					if (itemDocs.length > 0) {
						itemDocs[itemDocs.length - 1] = concat(
							itemDocs[itemDocs.length - 1],
							lineSuffix(concat("  ", nodeText(child, source))),
						);
					}
					continue;
				}
				if (child.name === "[" || child.name === "]" || child.type.isAnonymous) continue;
				itemDocs.push(this.build(child, source));
			}

			if (itemDocs.length === 0) return "[]";

			return group(
				concat("[", indent(concat(softline, commaSepDocs(itemDocs, true))), softline, "]"),
			);
		});

		this.register("BulkInsert", (node, source) => {
			const childNodes = getChildren(node);

			const itemDocs: Doc[] = [];
			for (const child of childNodes) {
				if (isComment(child)) {
					if (itemDocs.length > 0) {
						itemDocs[itemDocs.length - 1] = concat(
							itemDocs[itemDocs.length - 1],
							lineSuffix(concat("  ", nodeText(child, source))),
						);
					}
					continue;
				}
				if (
					child.name === "[" ||
					child.name === "]" ||
					child.type.isAnonymous ||
					child.type.isError
				)
					continue;
				itemDocs.push(this.build(child, source));
			}

			return group(
				concat("[", indent(concat(line, commaSepDocs(itemDocs, true))), line, "]"),
				true,
			);
		});

		this.register("ParamDefinition", (node, source) => {
			const childNodes = getChildren(node);
			const varName = childNodes.find((child) => child.name === "VariableName");
			const colon = childNodes.find((child) => child.name === "Colon");
			const typeNode = childNodes.find((child) => child.name === "Type");

			if (!varName) return this.formatDefault(node, source);

			if (typeNode && colon) {
				return concat(nodeText(varName, source), ": ", this.build(typeNode, source));
			}

			return nodeText(varName, source);
		});
	}
}
