import { describe, expect, it } from "bun:test";
import { formatSurrealQL } from "../src/lib";

function fmt(input: string, options?: Parameters<typeof formatSurrealQL>[1]): string {
	return formatSurrealQL(input, options);
}

function expectFmt(
	input: string,
	expected: string,
	options?: Parameters<typeof formatSurrealQL>[1],
) {
	const result = fmt(input, options);
	const exp = expected.endsWith("\n") ? expected : `${expected}\n`;
	expect(result).toBe(exp);
}

function expectIdempotent(input: string) {
	const first = fmt(input);
	const second = fmt(first);
	expect(second).toBe(first);
}

// ─────────────────────────────────────────────
// §2 Line Wrapping Strategy
// ─────────────────────────────────────────────

describe("§2 Line Wrapping", () => {
	it("§2.1 single-line: short and simple", () => {
		expectFmt(
			"SELECT name, age FROM person WHERE age > 18;",
			"SELECT name, age FROM person WHERE age > 18;",
		);
	});

	it("§2.3 wrapped: multiple fields and conditions", () => {
		expectFmt(
			"SELECT name, age, email, address.city FROM person WHERE age > 18 AND email IS NOT NONE AND address.country = 'NL' ORDER BY name ASC LIMIT 50;",
			`SELECT
  name,
  age,
  email,
  address.city
FROM person
WHERE
  age > 18
  AND email IS NOT NONE
  AND address.country = 'NL'
ORDER BY name ASC
LIMIT 50;`,
		);
	});
});

// ─────────────────────────────────────────────
// §3 Indentation Model
// ─────────────────────────────────────────────

describe("§3 Indentation", () => {
	it("§3 subquery indentation", () => {
		expectFmt(
			"SELECT name, (SELECT VALUE count() FROM ->likes) AS like_count FROM person WHERE age > 18;",
			`SELECT
  name,
  (
    SELECT VALUE count()
    FROM ->likes
  ) AS like_count
FROM person
WHERE age > 18;`,
		);
	});
});

// ─────────────────────────────────────────────
// §4 Statement Formatting
// ─────────────────────────────────────────────

describe("§4.1 SELECT", () => {
	it("single-line SELECT *", () => {
		expectFmt("SELECT * FROM person;", "SELECT * FROM person;");
	});

	it("wrapped with aliases", () => {
		expectFmt(
			"SELECT name, math::mean(scores) AS avg_score, array::len(->knows->person) AS friend_count FROM person WHERE active = true GROUP BY name ORDER BY avg_score DESC LIMIT 10;",
			`SELECT
  name,
  math::mean(scores) AS avg_score,
  array::len(->knows->person) AS friend_count
FROM person
WHERE active = true
GROUP BY name
ORDER BY avg_score DESC
LIMIT 10;`,
		);
	});

	it("SELECT VALUE", () => {
		expectFmt(
			"SELECT VALUE name FROM person WHERE age > 21;",
			"SELECT VALUE name FROM person WHERE age > 21;",
		);
	});
});

describe("§4.2 CREATE", () => {
	it("single-line", () => {
		expectFmt(
			"CREATE person SET name = 'Alice', age = 30;",
			"CREATE person SET name = 'Alice', age = 30;",
		);
	});

	it("wrapped with CONTENT", () => {
		expectFmt(
			"CREATE person CONTENT { name: 'Alice', age: 30, address: { city: 'Amsterdam', country: 'NL' } } RETURN AFTER;",
			`CREATE person CONTENT {
  name: 'Alice',
  age: 30,
  address: {
    city: 'Amsterdam',
    country: 'NL',
  },
} RETURN AFTER;`,
		);
	});

	it("wrapped with SET", () => {
		expectFmt(
			"CREATE person SET name = 'Alice', age = 30, email = 'alice@example.com', active = true RETURN AFTER;",
			`CREATE person SET
  name = 'Alice',
  age = 30,
  email = 'alice@example.com',
  active = true
RETURN AFTER;`,
		);
	});
});

describe("§4.3 UPDATE", () => {
	it("SET with WHERE and RETURN", () => {
		expectFmt(
			"UPDATE person:alice SET age = 31, email = 'alice@newdomain.com' WHERE active = true RETURN DIFF;",
			`UPDATE person:alice SET
  age = 31,
  email = 'alice@newdomain.com'
WHERE active = true
RETURN DIFF;`,
		);
	});

	it("MERGE with object", () => {
		expectFmt(
			"UPDATE person:alice MERGE { settings: { theme: 'dark', lang: 'en' } };",
			`UPDATE person:alice MERGE {
  settings: {
    theme: 'dark',
    lang: 'en',
  },
};`,
		);
	});
});

describe("§4.4 DELETE", () => {
	it("simple delete", () => {
		expectFmt("DELETE person WHERE active = false;", "DELETE person WHERE active = false;");
	});

	it("delete with RETURN (short stays inline)", () => {
		expectFmt(
			"DELETE person:temp_user RETURN BEFORE;",
			"DELETE person:temp_user RETURN BEFORE;",
		);
	});
});

describe("§4.5 RELATE", () => {
	it("single-line", () => {
		expectFmt(
			"RELATE person:alice -> knows -> person:bob;",
			"RELATE person:alice -> knows -> person:bob;",
		);
	});

	it("with CONTENT", () => {
		expectFmt(
			"RELATE person:alice -> knows -> person:bob CONTENT { since: d'2024-01-15', strength: 0.85 };",
			`RELATE person:alice -> knows -> person:bob CONTENT {
  since: d'2024-01-15',
  strength: 0.85,
};`,
		);
	});

	it("with SET and RETURN", () => {
		expectFmt(
			"RELATE person:alice -> likes -> post:123 SET created_at = time::now(), reaction = 'love' RETURN AFTER;",
			`RELATE person:alice -> likes -> post:123 SET
  created_at = time::now(),
  reaction = 'love'
RETURN AFTER;`,
		);
	});
});

describe("§4.6 INSERT", () => {
	it("bulk insert with array", () => {
		expectFmt(
			"INSERT INTO person [{ name: 'Alice', age: 30 }, { name: 'Bob', age: 25 }];",
			`INSERT INTO person [
  { name: 'Alice', age: 30 },
  { name: 'Bob', age: 25 },
];`,
		);
	});
});

describe("§4.7 UPSERT", () => {
	it("with SET and RETURN", () => {
		expectFmt(
			"UPSERT person:alice SET name = 'Alice', age = 31, updated_at = time::now() RETURN AFTER;",
			`UPSERT person:alice SET
  name = 'Alice',
  age = 31,
  updated_at = time::now()
RETURN AFTER;`,
		);
	});
});

// ─────────────────────────────────────────────
// §5 Schema & Definition Statements
// ─────────────────────────────────────────────

describe("§5.1 DEFINE TABLE", () => {
	it("with PERMISSIONS FOR clauses", () => {
		expectFmt(
			"DEFINE TABLE person SCHEMAFULL PERMISSIONS FOR select WHERE $auth.role = 'admin' FOR create, update WHERE $auth.id = id FOR delete NONE;",
			`DEFINE TABLE person SCHEMAFULL
  PERMISSIONS
    FOR select WHERE $auth.role = 'admin'
    FOR create, update WHERE $auth.id = id
    FOR delete NONE;`,
		);
	});
});

describe("§5.2 DEFINE FIELD", () => {
	it("with VALUE, ASSERT, and PERMISSIONS", () => {
		expectFmt(
			"DEFINE FIELD name ON TABLE person TYPE string VALUE string::trim($value) ASSERT string::len($value) > 0 PERMISSIONS FULL;",
			`DEFINE FIELD name ON TABLE person TYPE string
  VALUE string::trim($value)
  ASSERT string::len($value) > 0
  PERMISSIONS FULL;`,
		);
	});

	it("with ASSERT and DEFAULT", () => {
		expectFmt(
			"DEFINE FIELD email ON TABLE person TYPE string ASSERT string::is::email($value) DEFAULT NONE;",
			`DEFINE FIELD email ON TABLE person TYPE string
  ASSERT string::is::email($value)
  DEFAULT NONE;`,
		);
	});
});

describe("§5.3 DEFINE INDEX", () => {
	it("simple UNIQUE index", () => {
		expectFmt(
			"DEFINE INDEX idx_person_email ON TABLE person FIELDS email UNIQUE;",
			"DEFINE INDEX idx_person_email ON TABLE person FIELDS email UNIQUE;",
		);
	});
});

describe("§5.6 DEFINE PARAM", () => {
	it("simple param", () => {
		expectFmt("DEFINE PARAM $default_limit VALUE 50;", "DEFINE PARAM $default_limit VALUE 50;");
	});
});

describe("§5.8 DEFINE USER", () => {
	it("simple user", () => {
		expectFmt(
			"DEFINE USER admin ON DATABASE PASSWORD 'secret' ROLES OWNER;",
			"DEFINE USER admin ON DATABASE PASSWORD 'secret' ROLES OWNER;",
		);
	});
});

// ─────────────────────────────────────────────
// §6 Expressions & Literals
// ─────────────────────────────────────────────

describe("§6.1 Object Literals", () => {
	it("inline short object", () => {
		expectFmt("RETURN { name: 'Alice', age: 30 };", "RETURN { name: 'Alice', age: 30 };");
	});

	it("empty object", () => {
		expectFmt("RETURN {};", "RETURN {};");
	});
});

describe("§6.2 Array Literals", () => {
	it("inline short array", () => {
		expectFmt("RETURN [1, 2, 3];", "RETURN [1, 2, 3];");
	});
});

describe("§6.3 Record IDs", () => {
	it("simple record ID", () => {
		expectFmt("SELECT * FROM person:alice;", "SELECT * FROM person:alice;");
	});

	it("no spaces around colon", () => {
		const result = fmt("SELECT * FROM person:alice;");
		expect(result).toContain("person:alice");
		expect(result).not.toContain("person : alice");
	});
});

describe("§6.5 Casting", () => {
	it("type cast", () => {
		expectFmt("RETURN <int> $value;", "RETURN <int> $value;");
	});
});

// ─────────────────────────────────────────────
// §7 Operators & Conditions
// ─────────────────────────────────────────────

describe("§7.1 Binary Operators", () => {
	it("spaces around operators", () => {
		expectFmt("SELECT * FROM person WHERE age>18;", "SELECT * FROM person WHERE age > 18;");
	});

	it("assignment operators", () => {
		expectFmt("UPDATE person SET score+=10;", "UPDATE person SET score += 10;");
	});
});

describe("§7.2 Boolean Chains", () => {
	it("AND forces wrapping", () => {
		expectFmt(
			"SELECT * FROM person WHERE active = true AND age > 18;",
			`SELECT *
FROM person
WHERE
  active = true
  AND age > 18;`,
		);
	});
});

describe("§7.4 IS / IS NOT", () => {
	it("IS NOT NONE", () => {
		const result = fmt("SELECT * FROM person WHERE email IS NOT NONE;");
		expect(result).toContain("IS NOT NONE");
	});
});

// ─────────────────────────────────────────────
// §8 Graph Traversals
// ─────────────────────────────────────────────

describe("§8.1 Graph Traversals", () => {
	it("outbound arrow - no spaces", () => {
		expectFmt(
			"SELECT ->knows->person FROM person:alice;",
			"SELECT ->knows->person FROM person:alice;",
		);
	});
});

// ─────────────────────────────────────────────
// §9 Subqueries
// ─────────────────────────────────────────────

describe("§9 Subqueries", () => {
	it("subquery in field list", () => {
		expectFmt(
			"SELECT name, (SELECT VALUE count() FROM ->likes) AS like_count, (SELECT name FROM ->knows->person LIMIT 5) AS top_friends FROM person WHERE age > 18;",
			`SELECT
  name,
  (
    SELECT VALUE count()
    FROM ->likes
  ) AS like_count,
  (
    SELECT name
    FROM ->knows->person
    LIMIT 5
  ) AS top_friends
FROM person
WHERE age > 18;`,
		);
	});
});

// ─────────────────────────────────────────────
// §10 Block Syntax & Control Flow
// ─────────────────────────────────────────────

describe("§10.1 Generic Blocks", () => {
	it("block with statements", () => {
		expectFmt(
			"{ LET $x = 10; LET $y = 20; RETURN $x + $y; };",
			`{
  LET $x = 10;
  LET $y = 20;
  RETURN $x + $y;
};`,
		);
	});
});

describe("§10.2 IF / ELSE", () => {
	it("if / else if / else", () => {
		expectFmt(
			"IF $auth.role = 'admin' { SELECT * FROM secret_data; } ELSE IF $auth.role = 'user' { SELECT public_fields FROM secret_data; } ELSE { THROW 'Unauthorized'; };",
			`IF $auth.role = 'admin' {
  SELECT * FROM secret_data;
} ELSE IF $auth.role = 'user' {
  SELECT public_fields FROM secret_data;
} ELSE {
  THROW 'Unauthorized';
};`,
		);
	});
});

describe("§10.4 FOR Loops", () => {
	it("for loop with body", () => {
		expectFmt(
			"FOR $item IN $items { CREATE item SET name = $item.name, value = $item.value; };",
			`FOR $item IN $items {
  CREATE item SET name = $item.name, value = $item.value;
};`,
		);
	});
});

describe("§10.5 THROW", () => {
	it("throw string", () => {
		expectFmt("THROW 'Something went wrong';", "THROW 'Something went wrong';");
	});
});

// ─────────────────────────────────────────────
// §11 Transactions
// ─────────────────────────────────────────────

describe("§11 Transactions", () => {
	it("basic transaction", () => {
		expectFmt(
			"BEGIN TRANSACTION; CREATE person:alice SET name = 'Alice'; CREATE person:bob SET name = 'Bob'; RELATE person:alice -> knows -> person:bob; COMMIT TRANSACTION;",
			`BEGIN TRANSACTION;
  CREATE person:alice SET name = 'Alice';
  CREATE person:bob SET name = 'Bob';
  RELATE person:alice -> knows -> person:bob;
COMMIT TRANSACTION;`,
		);
	});
});

// ─────────────────────────────────────────────
// §12 LET Bindings
// ─────────────────────────────────────────────

describe("§12 LET Bindings", () => {
	it("simple LET", () => {
		expectFmt("LET $name = 'Alice';", "LET $name = 'Alice';");
	});

	it("LET with subquery", () => {
		expectFmt(
			"LET $results = (SELECT * FROM person WHERE age > 18);",
			`LET $results = (
  SELECT *
  FROM person
  WHERE age > 18
);`,
		);
	});

	it("LET with object", () => {
		expectFmt(
			"LET $config = { max_retries: 3, timeout: 30s };",
			"LET $config = { max_retries: 3, timeout: 30s };",
		);
	});
});

// ─────────────────────────────────────────────
// §13 Functions
// ─────────────────────────────────────────────

describe("§13 Functions", () => {
	it("built-in function calls", () => {
		const result = fmt("RETURN string::trim($value);");
		expect(result).toContain("string::trim($value)");
	});

	it("no space between function name and parens", () => {
		const result = fmt("RETURN time::now();");
		expect(result).toContain("time::now()");
		expect(result).not.toContain("time::now ()");
	});

	it("DEFINE FUNCTION", () => {
		expectFmt(
			"DEFINE FUNCTION fn::greet($name: string) { RETURN 'Hello, ' + $name + '!'; };",
			`DEFINE FUNCTION fn::greet($name: string) {
  RETURN 'Hello, ' + $name + '!';
};`,
		);
	});
});

// ─────────────────────────────────────────────
// §14 RETURN Statement
// ─────────────────────────────────────────────

describe("§14 RETURN", () => {
	it("return simple value", () => {
		expectFmt("RETURN 42;", "RETURN 42;");
	});
});

// ─────────────────────────────────────────────
// §15 INFO & REMOVE
// ─────────────────────────────────────────────

describe("§15 INFO & REMOVE", () => {
	it("INFO FOR DB", () => {
		expectFmt("INFO FOR DB;", "INFO FOR DB;");
	});

	it("INFO FOR TABLE", () => {
		expectFmt("INFO FOR TABLE person;", "INFO FOR TABLE person;");
	});

	it("REMOVE TABLE", () => {
		expectFmt("REMOVE TABLE person;", "REMOVE TABLE person;");
	});

	it("REMOVE FIELD", () => {
		expectFmt("REMOVE FIELD email ON TABLE person;", "REMOVE FIELD email ON TABLE person;");
	});
});

// ─────────────────────────────────────────────
// §16 LIVE SELECT
// ─────────────────────────────────────────────

describe("§16 LIVE SELECT", () => {
	it("simple LIVE SELECT", () => {
		expectFmt("LIVE SELECT * FROM person;", "LIVE SELECT * FROM person;");
	});

	it("wrapped LIVE SELECT", () => {
		expectFmt(
			"LIVE SELECT name, age, email FROM person WHERE active = true;",
			`LIVE SELECT
  name,
  age,
  email
FROM person
WHERE active = true;`,
		);
	});
});

// ─────────────────────────────────────────────
// §17 Comments
// ─────────────────────────────────────────────

describe("§17 Comments", () => {
	it("single-line comment preserved", () => {
		expectFmt(
			"-- Single-line comment\nSELECT * FROM person;",
			"-- Single-line comment\nSELECT * FROM person;",
		);
	});
});

// ─────────────────────────────────────────────
// §18 Spacing & Whitespace
// ─────────────────────────────────────────────

describe("§18 Spacing", () => {
	it("no forced blank line between adjacent statements", () => {
		expectFmt(
			"SELECT * FROM a; SELECT * FROM b;",
			"SELECT * FROM a;\nSELECT * FROM b;",
		);
	});

	it("preserves single blank line between statements", () => {
		expectFmt(
			"SELECT * FROM a;\n\nSELECT * FROM b;",
			"SELECT * FROM a;\n\nSELECT * FROM b;",
		);
	});

	it("collapses multiple blank lines into one", () => {
		expectFmt(
			"SELECT * FROM a;\n\n\n\nSELECT * FROM b;",
			"SELECT * FROM a;\n\nSELECT * FROM b;",
		);
	});

	it("collapses blank lines around comments", () => {
		expectFmt(
			"SELECT * FROM a;\n\n\n// comment\n\n\nSELECT * FROM b;",
			"SELECT * FROM a;\n\n// comment\n\nSELECT * FROM b;",
		);
	});

	it("adjacent comments stay adjacent", () => {
		expectFmt(
			"// hello\n// world\nSELECT * FROM a;",
			"// hello\n// world\nSELECT * FROM a;",
		);
	});

	it("collapses blank lines inside blocks", () => {
		expectFmt(
			"{ LET $x = 1;\n\n\n\nRETURN $x; };",
			"{\n  LET $x = 1;\n\n  RETURN $x;\n};",
		);
	});

	it("removes leading blank lines in blocks", () => {
		expectFmt(
			"{\n\n\n  RETURN true; };",
			"{\n  RETURN true;\n};",
		);
	});

	it("preserves blank lines between block comments", () => {
		expectFmt(
			"{\n  // comment 1\n\n  // comment 2\n  RETURN true; };",
			"{\n  // comment 1\n\n  // comment 2\n  RETURN true;\n};",
		);
	});

	it("full example: blank line collapsing with comments and blocks", () => {
		expectFmt(
			`select * from test;\n\n\n// hello\n// world\n\n\n// foo bar\n\n\n"string";\n\nreturn {\n  \n  // comment 1\n\n\n  // comment 2\n  return true;\n}`,
			`SELECT * FROM test;\n\n// hello\n// world\n\n// foo bar\n\n"string";\n\nRETURN {\n  // comment 1\n\n  // comment 2\n  RETURN true;\n};`,
		);
	});

	it("space after comma inline", () => {
		const result = fmt("SELECT a, b FROM t;");
		expect(result).toContain("a, b");
	});

	it("spaces around binary operators", () => {
		const result = fmt("SELECT * FROM t WHERE a=1;");
		expect(result).toContain("a = 1");
	});

	it("no spaces around arrows", () => {
		const result = fmt("SELECT ->knows->person FROM person:alice;");
		expect(result).toContain("->knows->person");
	});

	it("no spaces around ::", () => {
		const result = fmt("RETURN string::trim($val);");
		expect(result).toContain("string::trim");
	});

	it("record ID colon has no spaces", () => {
		const result = fmt("SELECT * FROM person:alice;");
		expect(result).toContain("person:alice");
	});

	it("no space between function name and parens", () => {
		const result = fmt("RETURN count();");
		expect(result).toContain("count()");
	});

	it("trailing newline at end of file", () => {
		const result = fmt("SELECT * FROM person;");
		expect(result.endsWith("\n")).toBe(true);
	});

	it("no trailing whitespace on lines", () => {
		const result = fmt("SELECT name, age, email FROM person WHERE age > 18;");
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
		expectFmt("select * from person where age > 18;", "SELECT * FROM person WHERE age > 18;");
	});

	it("mixed case keywords normalised", () => {
		expectFmt("Select Name From Person;", "SELECT Name FROM Person;");
	});

	it("preserves identifier casing", () => {
		const result = fmt("SELECT myField FROM MyTable;");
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
		const result = fmt(input, { range: { from: 0, to: 16 } });
		expect(result).toContain("SELECT * FROM a;");
		expect(result).toContain("select * from b;");
	});

	it("formats overlapping statements", () => {
		const input = "select * from a; select * from b;";
		const result = fmt(input, { range: { from: 0, to: 32 } });
		expect(result).toContain("SELECT * FROM a");
		expect(result).toContain("SELECT * FROM b");
	});
});

// ─────────────────────────────────────────────
// Configuration
// ─────────────────────────────────────────────

describe("Configuration", () => {
	it("custom indent size", () => {
		const result = fmt(
			"SELECT name, age, email FROM person WHERE age > 18 AND active = true;",
			{ indent: 4 },
		);
		expect(result).toContain("    name,");
	});

	it("tab indentation", () => {
		const result = fmt(
			"SELECT name, age, email FROM person WHERE age > 18 AND active = true;",
			{ indent: 1, indentChar: "\t" },
		);
		expect(result).toContain("\tname,");
	});

	it("custom max line length", () => {
		const result40 = fmt("SELECT name, age FROM person WHERE age > 18;", {
			maxLineLength: 40,
		});
		expect(result40).toContain("\n");

		const result120 = fmt("SELECT name, age FROM person WHERE age > 18;", {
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
		expect(fmt("")).toBe("");
	});

	it("whitespace only", () => {
		expect(fmt("   ")).toBe("");
	});

	it("single semicolon", () => {
		expect(fmt(";")).toBeDefined();
	});

	it("handles syntax errors gracefully", () => {
		expect(() => fmt("SELECT FROM WHERE;")).not.toThrow();
	});

	it("preserves string content", () => {
		const result = fmt("CREATE person SET name = 'Hello World';");
		expect(result).toContain("'Hello World'");
	});

	it("preserves variable names", () => {
		const result = fmt("LET $myVar = 42;");
		expect(result).toContain("$myVar");
	});

	it("multiple consecutive semicolons", () => {
		expect(() => fmt(";;;")).not.toThrow();
	});
});
