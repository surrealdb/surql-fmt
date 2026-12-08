import { describe, expect, it } from "bun:test";
import { type FormatOptions, FormatSyntaxError, format, formatRange } from "../src/lib";

function expectformat(input: string, options?: FormatOptions) {
	const result = format(input, options);
	expect(result).toMatchSnapshot();
}

function expectIdempotent(input: string) {
	const first = format(input);
	const second = format(first);
	expect(second).toBe(first);
}

// ─────────────────────────────────────────────
// §2 Line Wrapping Strategy
// ─────────────────────────────────────────────

describe("§2 Line Wrapping", () => {
	it("§2.1 single-line: short and simple", () => {
		expectformat("SELECT name, age FROM person WHERE age > 18;");
	});

	it("§2.3 wrapped: multiple fields and conditions", () => {
		expectformat(
			"SELECT name, age, email, address.city FROM person WHERE age > 18 AND email IS NOT NONE AND address.country = 'NL' ORDER BY name ASC LIMIT 50;",
		);
	});
});

// ─────────────────────────────────────────────
// §3 Indentation Model
// ─────────────────────────────────────────────

describe("§3 Indentation", () => {
	it("§3 subquery indentation", () => {
		expectformat(
			"SELECT name, (SELECT VALUE count() FROM ->likes) AS like_count FROM person WHERE age > 18;",
		);
	});
});

// ─────────────────────────────────────────────
// §4 Statement Formatting
// ─────────────────────────────────────────────

describe("§4.1 SELECT", () => {
	it("single-line SELECT *", () => {
		expectformat("SELECT * FROM person;");
	});

	it("wrapped with aliases", () => {
		expectformat(
			"SELECT name, math::mean(scores) AS avg_score, array::len(->knows->person) AS friend_count FROM person WHERE active = true GROUP BY name ORDER BY avg_score DESC LIMIT 10;",
		);
	});

	it("SELECT VALUE", () => {
		expectformat("SELECT VALUE name FROM person WHERE age > 21;");
	});

	it("Textual condition", () => {
		expectformat("SELECT * FROM person WHERE (name = 'Alice' AND age > 18) OR name = 'Bob';");
	});

	it("Operator condition", () => {
		expectformat("SELECT * FROM person WHERE (name = 'Alice' && age > 18) || name = 'Bob';");
	});
});

describe("§4.2 CREATE", () => {
	it("single-line", () => {
		expectformat("CREATE person SET name = 'Alice', age = 30;");
	});

	it("wrapped with CONTENT", () => {
		expectformat(
			"CREATE person CONTENT { name: 'Alice', age: 30, address: { city: 'Amsterdam', country: 'NL' } } RETURN AFTER;",
		);
	});

	it("wrapped with SET", () => {
		expectformat(
			"CREATE person SET name = 'Alice', age = 30, email = 'alice@example.com', active = true RETURN AFTER;",
		);
	});
});

describe("§4.3 UPDATE", () => {
	it("SET with WHERE and RETURN", () => {
		expectformat(
			"UPDATE person:alice SET age = 31, email = 'alice@newdomain.com' WHERE active = true RETURN DIFF;",
		);
	});

	it("MERGE with object", () => {
		expectformat("UPDATE person:alice MERGE { settings: { theme: 'dark', lang: 'en' } };");
	});
});

describe("§4.4 DELETE", () => {
	it("simple delete", () => {
		expectformat("DELETE person WHERE active = false;");
	});

	it("delete with RETURN (short stays inline)", () => {
		expectformat("DELETE person:temp_user RETURN BEFORE;");
	});
});

describe("§4.5 RELATE", () => {
	it("single-line", () => {
		expectformat("RELATE person:alice -> knows -> person:bob;");
	});

	it("with CONTENT", () => {
		expectformat(
			"RELATE person:alice -> knows -> person:bob CONTENT { since: d'2024-01-15', strength: 0.85 };",
		);
	});

	it("with SET and RETURN", () => {
		expectformat(
			"RELATE person:alice -> likes -> post:123 SET created_at = time::now(), reaction = 'love' RETURN AFTER;",
		);
	});
});

describe("§4.6 INSERT", () => {
	it("bulk insert with array", () => {
		expectformat("INSERT INTO person [{ name: 'Alice', age: 30 }, { name: 'Bob', age: 25 }];");
	});
});

describe("§4.7 UPSERT", () => {
	it("with SET and RETURN", () => {
		expectformat(
			"UPSERT person:alice SET name = 'Alice', age = 31, updated_at = time::now() RETURN AFTER;",
		);
	});
});

// ─────────────────────────────────────────────
// §5 Schema & Definition Statements
// ─────────────────────────────────────────────

describe("§5.1 DEFINE TABLE", () => {
	it("with PERMISSIONS FOR clauses", () => {
		expectformat(
			"DEFINE TABLE person SCHEMAFULL PERMISSIONS FOR select WHERE $auth.role = 'admin' FOR create, update WHERE $auth.id = id FOR delete NONE;",
		);
	});
});

describe("§5.2 DEFINE FIELD", () => {
	it("with VALUE, ASSERT, and PERMISSIONS", () => {
		expectformat(
			"DEFINE FIELD name ON TABLE person TYPE string VALUE string::trim($value) ASSERT string::len($value) > 0 PERMISSIONS FULL;",
		);
	});

	it("with ASSERT and DEFAULT", () => {
		expectformat(
			"DEFINE FIELD email ON TABLE person TYPE string ASSERT string::is::email($value) DEFAULT NONE;",
		);
	});
});

describe("§5.3 DEFINE INDEX", () => {
	it("simple UNIQUE index", () => {
		expectformat("DEFINE INDEX idx_person_email ON TABLE person FIELDS email UNIQUE;");
	});
});

describe("§5.6 DEFINE PARAM", () => {
	it("simple param", () => {
		expectformat("DEFINE PARAM $default_limit VALUE 50;");
	});
});

describe("§5.8 DEFINE USER", () => {
	it("simple user", () => {
		expectformat("DEFINE USER admin ON DATABASE PASSWORD 'secret' ROLES OWNER;");
	});
});

// ─────────────────────────────────────────────
// §6 Expressions & Literals
// ─────────────────────────────────────────────

describe("§6.1 Object Literals", () => {
	it("inline short object", () => {
		expectformat("RETURN { name: 'Alice', age: 30 };");
	});

	it("empty object", () => {
		expectformat("RETURN {};");
	});
});

describe("§6.2 Array Literals", () => {
	it("inline short array", () => {
		expectformat("RETURN [1, 2, 3];");
	});
});

describe("§6.3 Record IDs", () => {
	it("simple record ID", () => {
		expectformat("SELECT * FROM person:alice;");
	});

	it("no spaces around colon", () => {
		const result = format("SELECT * FROM person:alice;");
		expect(result).toContain("person:alice");
		expect(result).not.toContain("person : alice");
	});
});

describe("§6.5 Casting", () => {
	it("type cast", () => {
		expectformat("RETURN <int> $value;");
	});
});

// ─────────────────────────────────────────────
// §7 Operators & Conditions
// ─────────────────────────────────────────────

describe("§7.1 Binary Operators", () => {
	it("spaces around operators", () => {
		expectformat("SELECT * FROM person WHERE age>18;");
	});

	it("assignment operators", () => {
		expectformat("UPDATE person SET score+=10;");
	});
});

describe("§7.2 Boolean Chains", () => {
	it("AND forces wrapping", () => {
		expectformat("SELECT * FROM person WHERE active = true AND age > 18;");
	});
});

describe("§7.2 Boolean Chains outside WHERE", () => {
	it("a short chain in a field stays inline", () => {
		expect(format("SELECT *, a || b AS x, c FROM t;")).toBe(
			"SELECT\n  *,\n  a || b AS x,\n  c\nFROM t;\n",
		);
	});
});

describe("§7 Prefix ! operator", () => {
	it("keeps ! against its operand", () => {
		expect(format("SELECT !answer AS a FROM task;")).toBe("SELECT !answer AS a FROM task;\n");
	});

	it("negates a path", () => {
		expect(format("RETURN !$q.answer;")).toBe("RETURN !$q.answer;\n");
	});
});

describe("§7.4 IS / IS NOT", () => {
	it("IS NOT NONE", () => {
		const result = format("SELECT * FROM person WHERE email IS NOT NONE;");
		expect(result).toContain("IS NOT NONE");
	});
});

// ─────────────────────────────────────────────
// §8 Graph Traversals
// ─────────────────────────────────────────────

describe("§8.1 Graph Traversals", () => {
	it("outbound arrow - no spaces", () => {
		expectformat("SELECT ->knows->person FROM person:alice;");
	});
});

describe("surrealdb/studio#287", () => {
	const cases = [
		"SELECT ->? FROM person;",
		"SELECT <-? FROM person;",
		"SELECT <->? FROM person;",
		"SELECT ->?->? AS o, <-?<-? AS i FROM person;",
		"SELECT ->(?) FROM person;",
		"SELECT ->(? WHERE x) FROM person;",
		"SELECT * FROM t;",
	];

	for (const input of cases) {
		it(`keeps ${input}`, () => {
			expect(format(input)).toBe(`${input}\n`);
			expectIdempotent(input);
		});
	}
});

// ─────────────────────────────────────────────
// §9 Subqueries
// ─────────────────────────────────────────────

describe("§9 Subqueries", () => {
	it("subquery in field list", () => {
		expectformat(
			"SELECT name, (SELECT VALUE count() FROM ->likes) AS like_count, (SELECT name FROM ->knows->person LIMIT 5) AS top_friends FROM person WHERE age > 18;",
		);
	});
});

// ─────────────────────────────────────────────
// §10 Block Syntax & Control Flow
// ─────────────────────────────────────────────

describe("§10.1 Generic Blocks", () => {
	it("block with statements", () => {
		expectformat("{ LET $x = 10; LET $y = 20; RETURN $x + $y; };");
	});
});

describe("§10.2 IF / ELSE", () => {
	it("if / else if / else", () => {
		expectformat(
			"IF $auth.role = 'admin' { SELECT * FROM secret_data; } ELSE IF $auth.role = 'user' { SELECT public_fields FROM secret_data; } ELSE { THROW 'Unauthorized'; };",
		);
	});
});

describe("§10.3 IF Expressions (Inline)", () => {
	it("a short IF ... THEN ... END stays inline", () => {
		expect(format("SELECT IF a > 0 THEN 'x' ELSE 'y' END AS s FROM task;")).toBe(
			"SELECT IF a > 0 THEN 'x' ELSE 'y' END AS s FROM task;\n",
		);
	});

	it("a long IF ... THEN ... END puts each branch on its own line", () => {
		expect(
			format(
				"SELECT IF $some_long_condition_name > 100 THEN 'a fairly long string value' ELSE IF $other_condition THEN 'another long value' ELSE 'fallback' END AS label FROM t;",
			),
		).toBe(
			"SELECT IF $some_long_condition_name > 100\n  THEN 'a fairly long string value'\n  ELSE IF $other_condition THEN 'another long value'\n  ELSE 'fallback'\nEND AS label\nFROM t;\n",
		);
	});

	it("a line comment inside an IF expression stays where it was", () => {
		expectIdempotent("RETURN IF $a THEN 1 -- note\n ELSE 2 END;");
		expect(format("RETURN IF $a THEN 1 -- note\n ELSE 2 END;")).toBe(
			"RETURN IF $a\n  THEN 1  -- note\n  ELSE 2\nEND;\n",
		);
	});

	it("an IF block can be used as a field", () => {
		expect(format("SELECT IF a > 0 { 'x' } ELSE { 'y' } AS s FROM task;")).toBe(
			"SELECT IF a > 0 {\n  'x';\n} ELSE {\n  'y';\n} AS s\nFROM task;\n",
		);
	});
});

describe("§10.4 FOR Loops", () => {
	it("for loop with body", () => {
		expectformat(
			"FOR $item IN $items { CREATE item SET name = $item.name, value = $item.value; };",
		);
	});
});

describe("§10.5 THROW", () => {
	it("throw string", () => {
		expectformat("THROW 'Something went wrong';");
	});
});

// ─────────────────────────────────────────────
// §11 Transactions
// ─────────────────────────────────────────────

describe("§11 Transactions", () => {
	it("basic transaction", () => {
		expectformat(
			"BEGIN TRANSACTION; CREATE person:alice SET name = 'Alice'; CREATE person:bob SET name = 'Bob'; RELATE person:alice -> knows -> person:bob; COMMIT TRANSACTION;",
		);
	});
});

// ─────────────────────────────────────────────
// §12 LET Bindings
// ─────────────────────────────────────────────

describe("§12 LET Bindings", () => {
	it("simple LET", () => {
		expectformat("LET $name = 'Alice';");
	});

	it("LET with subquery", () => {
		expectformat("LET $results = (SELECT * FROM person WHERE age > 18);");
	});

	it("LET with object", () => {
		expectformat("LET $config = { max_retries: 3, timeout: 30s };");
	});
});

// ─────────────────────────────────────────────
// §13 Functions
// ─────────────────────────────────────────────

describe("§13 Functions", () => {
	it("built-in function calls", () => {
		const result = format("RETURN string::trim($value);");
		expect(result).toContain("string::trim($value)");
	});

	it("no space between function name and parens", () => {
		const result = format("RETURN time::now();");
		expect(result).toContain("time::now()");
		expect(result).not.toContain("time::now ()");
	});

	it("DEFINE FUNCTION", () => {
		expectformat(
			"DEFINE FUNCTION fn::greet($name: string) { RETURN 'Hello, ' + $name + '!'; };",
		);
	});
});

describe("§13.3 Anonymous Functions (Closures)", () => {
	it("a closure with an expression body stays inline", () => {
		expect(format("RETURN [1, 2].map(|$x| $x + 1);")).toBe("RETURN [1, 2].map(|$x| $x + 1);\n");
	});

	it("separates closure parameters with commas", () => {
		expect(format("RETURN |$a, $b| { $a + $b };")).toBe("RETURN |$a, $b| {\n  $a + $b;\n};\n");
	});

	it("keeps a closure's return type", () => {
		expect(format("RETURN |$a: number| -> number { $a + 1 };")).toBe(
			"RETURN |$a: number| -> number {\n  $a + 1;\n};\n",
		);
	});
});

describe("Input the parser does not understand", () => {
	it("is refused rather than formatted", () => {
		expect(() => format("SELECT FROM WHERE;")).toThrow(FormatSyntaxError);
	});

	it("is refused by formatRange too", () => {
		expect(() => formatRange("SELECT * FROM a;\nSELECT FROM WHERE;", 0, 5)).toThrow(
			FormatSyntaxError,
		);
	});

	it("reports where the parser first failed", () => {
		expect(() => format("SELECT * FROM person WHERE (;")).toThrow(
			"Unable to parse SurrealQL at position 28",
		);
	});
});

describe("surrealdb/surrealist#1348", () => {
	it("formats an IF expression with a closure and the ! operator", () => {
		const query = `LET $tasks =
    SELECT
        *,
        IF (questions ?? []).filter(|$q| !$q.answer).len() > 0
            THEN state || 'questions'
            ELSE state
        END as state
    FROM
        task
;`;

		expect(format(query)).toBe(
			"LET $tasks = SELECT\n  *,\n  IF (questions ?? []).filter(|$q| !$q.answer).len() > 0\n    THEN state || 'questions'\n    ELSE state\n  END AS state\nFROM task;\n",
		);
		expectIdempotent(query);
	});
});

// ─────────────────────────────────────────────
// §14 RETURN Statement
// ─────────────────────────────────────────────

describe("§14 RETURN", () => {
	it("return simple value", () => {
		expectformat("RETURN 42;");
	});
});

// ─────────────────────────────────────────────
// §15 INFO & REMOVE
// ─────────────────────────────────────────────

describe("§15 INFO & REMOVE", () => {
	it("INFO FOR DB", () => {
		expectformat("INFO FOR DB;");
	});

	it("INFO FOR TABLE", () => {
		expectformat("INFO FOR TABLE person;");
	});

	it("REMOVE TABLE", () => {
		expectformat("REMOVE TABLE person;");
	});

	it("REMOVE FIELD", () => {
		expectformat("REMOVE FIELD email ON TABLE person;");
	});
});

// ─────────────────────────────────────────────
// §16 LIVE SELECT
// ─────────────────────────────────────────────

describe("§16 LIVE SELECT", () => {
	it("simple LIVE SELECT", () => {
		expectformat("LIVE SELECT * FROM person;");
	});

	it("wrapped LIVE SELECT", () => {
		expectformat("LIVE SELECT name, age, email FROM person WHERE active = true;");
	});
});

// ─────────────────────────────────────────────
// §17 Comments
// ─────────────────────────────────────────────

describe("§17 Comments", () => {
	it("single-line comment preserved", () => {
		expectformat("-- Single-line comment\nSELECT * FROM person;");
	});

	it("inline comment after field preserved", () => {
		expectformat("SELECT\n  a,\n  b, -- foo\n  c\nFROM d;");
	});

	it("block comment between FROM and WHERE preserved inline", () => {
		expectformat("select * from table /* foo */ where true;");
	});

	it("standalone line comment between clauses preserved", () => {
		expectformat("select * from test\n// where true\nlimit 1;");
	});

	it("comment in DML statement preserved", () => {
		expectformat("create person -- make a person\nset name = 'Alice';");
	});

	it("comment inside LET statement preserved", () => {
		expectformat("let $x /* val */ = 42;");
	});

	it("hash comment between clauses preserved", () => {
		expectformat("select * from test\n# filter\nwhere true;");
	});

	it("block comment inside block preserved", () => {
		expectformat("{ /* hello */ RETURN true; };");
	});

	it("inline comment after last field preserved", () => {
		expectformat("SELECT a, b -- note\nFROM t;");
	});

	it("multiple inline comments in fields preserved", () => {
		expectformat("SELECT\n  a, -- first\n  b, -- second\n  c -- third\nFROM t;");
	});
});

// ─────────────────────────────────────────────
// §18 Spacing & Whitespace
// ─────────────────────────────────────────────

describe("§18 Spacing", () => {
	it("no forced blank line between adjacent statements", () => {
		expectformat("SELECT * FROM a; SELECT * FROM b;");
	});

	it("preserves single blank line between statements", () => {
		expectformat("SELECT * FROM a;\n\nSELECT * FROM b;");
	});

	it("collapses multiple blank lines into one", () => {
		expectformat("SELECT * FROM a;\n\n\n\nSELECT * FROM b;");
	});

	it("collapses blank lines around comments", () => {
		expectformat("SELECT * FROM a;\n\n\n// comment\n\n\nSELECT * FROM b;");
	});

	it("adjacent comments stay adjacent", () => {
		expectformat("// hello\n// world\nSELECT * FROM a;");
	});

	it("collapses blank lines inside blocks", () => {
		expectformat("{ LET $x = 1;\n\n\n\nRETURN $x; };");
	});

	it("removes leading blank lines in blocks", () => {
		expectformat("{\n\n\n  RETURN true; };");
	});

	it("preserves blank lines between block comments", () => {
		expectformat("{\n  // comment 1\n\n  // comment 2\n  RETURN true; };");
	});

	it("full example: blank line collapsing with comments and blocks", () => {
		expectformat(
			`select * from test;\n\n\n// hello\n// world\n\n\n// foo bar\n\n\n"string";\n\nreturn {\n  \n  // comment 1\n\n\n  // comment 2\n  return true;\n}`,
		);
	});

	it("space after comma inline", () => {
		const result = format("SELECT a, b FROM t;");
		expect(result).toContain("a, b");
	});

	it("spaces around binary operators", () => {
		const result = format("SELECT * FROM t WHERE a=1;");
		expect(result).toContain("a = 1");
	});

	it("no spaces around arrows", () => {
		const result = format("SELECT ->knows->person FROM person:alice;");
		expect(result).toContain("->knows->person");
	});

	it("no spaces around ::", () => {
		const result = format("RETURN string::trim($val);");
		expect(result).toContain("string::trim");
	});

	it("record ID colon has no spaces", () => {
		const result = format("SELECT * FROM person:alice;");
		expect(result).toContain("person:alice");
	});

	it("no space between function name and parens", () => {
		const result = format("RETURN count();");
		expect(result).toContain("count()");
	});

	it("trailing newline at end of file", () => {
		const result = format("SELECT * FROM person;");
		expect(result.endsWith("\n")).toBe(true);
	});

	it("no trailing whitespace on lines", () => {
		const result = format("SELECT name, age, email FROM person WHERE age > 18;");
		for (const line of result.split("\n")) {
			if (line.length > 0) {
				expect(line).toBe(line.trimEnd());
			}
		}
	});
});

// ─────────────────────────────────────────────
// Keyword casing
// ─────────────────────────────────────────────

describe("Keyword casing", () => {
	it("lowercased keywords become UPPERCASE", () => {
		expectformat("select * from person where age > 18;");
	});

	it("mixed case keywords normalised", () => {
		expectformat("Select Name From Person;");
	});

	it("preserves identifier casing", () => {
		const result = format("SELECT myField FROM MyTable;");
		expect(result).toContain("myField");
		expect(result).toContain("MyTable");
	});
});

// ─────────────────────────────────────────────
// Idempotency
// ─────────────────────────────────────────────

describe("Idempotency", () => {
	const cases = [
		"SELECT * FROM person;",
		"SELECT name, age FROM person WHERE age > 18;",
		"SELECT name, age, email, address FROM person WHERE age > 18 AND email IS NOT NONE ORDER BY name ASC LIMIT 50;",
		"CREATE person SET name = 'Alice', age = 30;",
		"CREATE person SET name = 'Alice', age = 30, email = 'a@b.com', active = true RETURN AFTER;",
		"UPDATE person:alice SET age = 31, email = 'a@b.com' WHERE active = true RETURN DIFF;",
		"DELETE person WHERE active = false;",
		"RELATE person:alice -> knows -> person:bob;",
		"DEFINE TABLE person SCHEMAFULL PERMISSIONS FOR select WHERE $auth.role = 'admin' FOR create, update WHERE $auth.id = id FOR delete NONE;",
		"DEFINE FIELD name ON TABLE person TYPE string VALUE string::trim($value) ASSERT string::len($value) > 0 PERMISSIONS FULL;",
		"IF $auth.role = 'admin' { SELECT * FROM secret_data; } ELSE IF $auth.role = 'user' { SELECT public_fields FROM secret_data; } ELSE { THROW 'Unauthorized'; };",
		"FOR $item IN $items { CREATE item SET name = $item.name, value = $item.value; };",
		"BEGIN TRANSACTION; CREATE person:alice SET name = 'Alice'; CREATE person:bob SET name = 'Bob'; COMMIT TRANSACTION;",
		"LET $name = 'Alice';",
		"LET $results = (SELECT * FROM person WHERE age > 18);",
		"DEFINE FUNCTION fn::greet($name: string) { RETURN 'Hello, ' + $name + '!'; };",
		"SELECT * FROM a;\n\nSELECT * FROM b;",
		"// comment\nSELECT * FROM a;\n\n// another\n\nSELECT * FROM b;",
		"RETURN {\n  // comment 1\n\n  // comment 2\n  RETURN true;\n};",
		"SELECT\n  a,\n  b,  -- foo\n  c\nFROM d;",
		"SELECT * FROM table /* foo */ WHERE true;",
		"SELECT *\nFROM test\n// where true\nLIMIT 1;",
		"CREATE person  -- make a person\nSET\n  name = 'Alice';",
		"LET $x = /* val */ 42;",
	];

	for (const input of cases) {
		it(`idempotent: ${input.slice(0, 50)}...`, () => {
			expectIdempotent(input);
		});
	}
});

// ─────────────────────────────────────────────
// Partial Formatting (range)
// ─────────────────────────────────────────────

describe("Partial Formatting", () => {
	it("formats only the selected statement", () => {
		const input = "select * from a;\nselect * from b;";
		const result = formatRange(input, 0, 16);
		expect(result).toContain("SELECT * FROM a;");
		expect(result).toContain("select * from b;");
	});

	it("formats overlapping statements", () => {
		const input = "select * from a; select * from b;";
		const result = formatRange(input, 0, 32);
		expect(result).toContain("SELECT * FROM a");
		expect(result).toContain("SELECT * FROM b");
	});
});

// ─────────────────────────────────────────────
// Configuration
// ─────────────────────────────────────────────

describe("Configuration", () => {
	it("custom indent size", () => {
		const result = format(
			"SELECT name, age, email FROM person WHERE age > 18 AND active = true;",
			{ indent: 4 },
		);
		expect(result).toContain("    name,");
	});

	it("tab indentation", () => {
		const result = format(
			"SELECT name, age, email FROM person WHERE age > 18 AND active = true;",
			{ indent: 1, indentChar: "\t" },
		);
		expect(result).toContain("\tname,");
	});

	it("custom max line length", () => {
		const result40 = format("SELECT name, age FROM person WHERE age > 18;", {
			maxLineLength: 40,
		});
		expect(result40).toContain("\n");

		const result120 = format("SELECT name, age FROM person WHERE age > 18;", {
			maxLineLength: 120,
		});
		expect(result120).not.toContain("\n  ");
	});
});

// ─────────────────────────────────────────────
// Edge Cases
// ─────────────────────────────────────────────

describe("Edge cases", () => {
	it("empty input", () => {
		expect(format("")).toBe("");
	});

	it("whitespace only", () => {
		expect(format("   ")).toBe("");
	});

	it("single semicolon", () => {
		expect(format(";")).toBe("");
	});

	it("comments only", () => {
		expect(format("-- a\n-- b")).toBe("-- a\n-- b\n");
	});

	it("preserves string content", () => {
		const result = format("CREATE person SET name = 'Hello World';");
		expect(result).toContain("'Hello World'");
	});

	it("preserves variable names", () => {
		const result = format("LET $myVar = 42;");
		expect(result).toContain("$myVar");
	});

	it("multiple consecutive semicolons", () => {
		expect(format(";;;")).toBe("");
	});

	it("negative integer", () => {
		expect(format("-1")).toBe("-1;\n");
	});

	it("negative float", () => {
		expect(format("-3.14")).toBe("-3.14;\n");
	});

	it("negative number in RETURN", () => {
		expect(format("RETURN -1")).toBe("RETURN -1;\n");
	});

	it("negative number in LET", () => {
		expect(format("LET $x = -10")).toBe("LET $x = -10;\n");
	});

	it("negative number in WHERE", () => {
		const result = format("SELECT * FROM x WHERE y = -1");
		expect(result).toContain("y = -1");
	});

	it("negative number in SET", () => {
		const result = format("UPDATE x SET age = -5");
		expect(result).toContain("age = -5");
	});

	it("negative numbers in array", () => {
		expect(format("[-1, -2, -3]")).toBe("[-1, -2, -3];\n");
	});

	it("negative number in object", () => {
		const result = format("{ age: -5 }");
		expect(result).toContain("age: -5");
	});

	it("subtraction is not confused with negative sign", () => {
		const result = format("5 - 1");
		expect(result).toBe("5 - 1;\n");
	});

	it("subtraction of negative number", () => {
		const result = format("5 - -1");
		expect(result).toBe("5 - -1;\n");
	});

	it("negative number is idempotent", () => {
		expectIdempotent("-1;");
		expectIdempotent("RETURN -3.14;");
		expectIdempotent("LET $x = -10;");
		expectIdempotent("[-1, -2, -3];");
	});
});
