export type Doc =
	| string
	| Concat
	| Indent
	| Group
	| Line
	| Softline
	| Hardline
	| IfBreak
	| LineSuffix
	| BreakParent;

export interface Concat {
	type: "concat";
	parts: Doc[];
}

export interface Indent {
	type: "indent";
	contents: Doc;
}

export interface Group {
	type: "group";
	contents: Doc;
	shouldBreak?: boolean;
}

export interface Line {
	type: "line";
}

export interface Softline {
	type: "softline";
}

export interface Hardline {
	type: "hardline";
}

export interface IfBreak {
	type: "ifBreak";
	breakContents: Doc;
	flatContents: Doc;
}

export interface LineSuffix {
	type: "lineSuffix";
	contents: Doc;
}

export interface BreakParent {
	type: "breakParent";
}

export const line: Line = { type: "line" };
export const softline: Softline = { type: "softline" };
export const hardline: Hardline = { type: "hardline" };
export const breakParent: BreakParent = { type: "breakParent" };

/** Combines Doc parts into a single Concat node, flattening nested Concats. */
export function concat(...parts: Doc[]): Doc {
	const flat: Doc[] = [];

	for (const part of parts) {
		if (part === "") continue;

		if (typeof part === "object" && "type" in part && part.type === "concat") {
			flat.push(...part.parts);
		} else {
			flat.push(part);
		}
	}

	if (flat.length === 0) return "";
	if (flat.length === 1) return flat[0];

	return { type: "concat", parts: flat };
}

export function indent(contents: Doc): Indent {
	return { type: "indent", contents };
}

export function group(contents: Doc, shouldBreak?: boolean): Group {
	return { type: "group", contents, shouldBreak };
}

export function ifBreak(breakContents: Doc, flatContents: Doc): IfBreak {
	return { type: "ifBreak", breakContents, flatContents };
}

export function lineSuffix(contents: Doc): LineSuffix {
	return { type: "lineSuffix", contents };
}

export function join(separator: Doc, docs: Doc[]): Doc {
	const parts: Doc[] = [];

	for (let index = 0; index < docs.length; index++) {
		if (index > 0) parts.push(separator);
		parts.push(docs[index]);
	}

	return concat(...parts);
}
