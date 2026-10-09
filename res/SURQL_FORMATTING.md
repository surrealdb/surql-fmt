# SurrealQL Formatting Specification

> A deterministic, idempotent formatting specification for SurrealQL, the query language of SurrealDB. Optimised for LLM code generation and automated formatting tools.

---

## 1. Core Principles

| Principle | Rule |
|---|---|
| Clause order | **Never reorder** — preserve the authored clause sequence exactly |
| Wrapping | Only wrap when line length exceeds threshold or structural complexity demands it |
| Indentation | 2 spaces per nesting level; never tabs |
| Keywords | Always UPPERCASE (`SELECT`, `FROM`, `WHERE`, `CREATE`, …) |
| Identifiers | lowercase or original casing; never transform user identifiers |
| Commas | Trailing style — comma **after** each item, followed by a single space when inline |
| Semicolons | Every top-level statement ends with `;` |
| Idempotency | Formatting the output a second time must produce byte-identical results |
| Whitespace | Collapse multiple consecutive blank lines into a single blank line; applies at top level and inside blocks |

---

## 2. Line Wrapping Strategy

### 2.1 When to Keep Single-Line

A statement stays on **one line** when ALL of the following are true:

- Total line length ≤ 80 characters (configurable; default 80)
- No subqueries or nested blocks
- No more than 2 fields/expressions in the field list
- No complex `WHERE` conditions (i.e. no `AND`/`OR` chains)

```surql
-- Single-line: short and simple
SELECT name, age FROM person WHERE age > 18;
```

### 2.2 When to Wrap

Wrap onto multiple lines when **any** of the following are true:

- Line length > 80 characters
- 3 or more fields/expressions in a clause
- Any subquery or nested block is present
- `WHERE` contains `AND` / `OR` chains
- Statement uses block syntax (`{ ... }`)

### 2.3 Wrapping Rules

When wrapping:

1. **Each major clause** starts on a new line at the current indentation level.
2. **Continuation items** within a clause indent one level deeper than the clause keyword.
3. **Commas** remain trailing on the item line.
4. **Operators** (`AND`, `OR`) start new lines at the same indentation as the first condition.

```surql
-- Wrapped: multiple fields and conditions
SELECT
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
LIMIT 50;
```

---

## 3. Indentation Model

Indentation uses **2 spaces** per level. The base level is 0.

| Context | Indent Level |
|---|---|
| Top-level statement keywords (`SELECT`, `CREATE`, …) | 0 |
| Wrapped field list items | +1 from keyword |
| Wrapped `WHERE` conditions | +1 from `WHERE` |
| Subquery (entire subquery body) | +1 from enclosing context |
| Block body (`{ ... }` content) | +1 from opening brace context |
| Nested object/array literals | +1 per nesting depth |
| `IF`/`ELSE` branches | +1 from `IF` |
| Transaction body (`BEGIN` … `COMMIT`) | +1 from `BEGIN` |

```surql
-- Indentation example with subquery
SELECT
  name,
  (
    SELECT VALUE count()
    FROM ->likes
  ) AS like_count
FROM person
WHERE age > 18;
```

---

## 4. Statement Formatting

### 4.1 SELECT

```
SELECT [VALUE] <fields> FROM <targets>
  [WHERE <condition>]
  [SPLIT <field>]
  [GROUP [BY] <fields>]
  [ORDER [BY] <orderings>]
  [LIMIT [BY] <number>]
  [START [AT] <number>]
  [FETCH <fields>]
  [TIMEOUT <duration>]
  [PARALLEL]
  [EXPLAIN [FULL]]
;
```

**Rules:**

- `SELECT` and `FROM` are always present.
- When single-line, all clauses stay on one line.
- When wrapped, each clause (`WHERE`, `ORDER BY`, `LIMIT`, etc.) starts a new line at base indent.
- Field list wraps with each field on its own line, indented +1.
- `GROUP BY` / `ORDER BY` field lists follow the same wrapping rules as `SELECT` fields.

```surql
-- Single-line
SELECT * FROM person;

-- Wrapped with aliases
SELECT
  name,
  math::mean(scores) AS avg_score,
  array::len(->knows->person) AS friend_count
FROM person
WHERE active = true
GROUP BY name
ORDER BY avg_score DESC
LIMIT 10;

-- SELECT VALUE (single expression)
SELECT VALUE name FROM person WHERE age > 21;
```

### 4.2 CREATE

```
CREATE <targets>
  [CONTENT <object> | SET <assignments>]
  [RETURN NONE | BEFORE | AFTER | DIFF | <fields>]
  [TIMEOUT <duration>]
  [PARALLEL]
;
```

**Rules:**

- `CONTENT` object follows standard object formatting (§6.1).
- `SET` assignments: one per line when wrapping, comma-separated.

```surql
-- Single-line
CREATE person SET name = 'Alice', age = 30;

-- Wrapped with CONTENT
CREATE person CONTENT {
  name: 'Alice',
  age: 30,
  address: {
    city: 'Amsterdam',
    country: 'NL',
  },
} RETURN AFTER;

-- Wrapped with SET
CREATE person SET
  name = 'Alice',
  age = 30,
  email = 'alice@example.com',
  active = true
RETURN AFTER;
```

### 4.3 UPDATE

```
UPDATE <targets>
  [CONTENT <object> | MERGE <object> | PATCH <array> | SET <assignments> | UNSET <fields>]
  [WHERE <condition>]
  [RETURN NONE | BEFORE | AFTER | DIFF | <fields>]
  [TIMEOUT <duration>]
  [PARALLEL]
;
```

```surql
UPDATE person:alice SET
  age = 31,
  email = 'alice@newdomain.com'
WHERE active = true
RETURN DIFF;

UPDATE person:alice MERGE {
  settings: {
    theme: 'dark',
    lang: 'en',
  },
};
```

### 4.4 DELETE

```
DELETE <targets>
  [WHERE <condition>]
  [RETURN BEFORE | <fields>]
  [TIMEOUT <duration>]
  [PARALLEL]
;
```

```surql
DELETE person WHERE active = false;

DELETE person:temp_user
RETURN BEFORE;
```

### 4.5 RELATE

```
RELATE <from> -> <table> -> <to>
  [CONTENT <object> | SET <assignments>]
  [RETURN NONE | BEFORE | AFTER | DIFF | <fields>]
  [TIMEOUT <duration>]
  [PARALLEL]
;
```

```surql
-- Single-line
RELATE person:alice -> knows -> person:bob;

-- With content
RELATE person:alice -> knows -> person:bob CONTENT {
  since: d'2024-01-15',
  strength: 0.85,
};

-- With SET
RELATE person:alice -> likes -> post:123 SET
  created_at = time::now(),
  reaction = 'love'
RETURN AFTER;
```

### 4.6 INSERT

```
INSERT [IGNORE] INTO <table>
  <values | objects>
  [ON DUPLICATE KEY UPDATE <assignments>]
;
```

```surql
INSERT INTO person [
  { name: 'Alice', age: 30 },
  { name: 'Bob', age: 25 },
];

INSERT INTO person { name: 'Charlie', age: 28 }
ON DUPLICATE KEY UPDATE
  age = $input.age;
```

### 4.7 UPSERT

```
UPSERT <targets>
  [CONTENT <object> | MERGE <object> | PATCH <array> | SET <assignments>]
  [WHERE <condition>]
  [RETURN NONE | BEFORE | AFTER | DIFF | <fields>]
  [TIMEOUT <duration>]
  [PARALLEL]
;
```

```surql
UPSERT person:alice SET
  name = 'Alice',
  age = 31,
  updated_at = time::now()
RETURN AFTER;
```

---

## 5. Schema & Definition Statements

### 5.1 DEFINE TABLE

```surql
DEFINE TABLE person SCHEMAFULL
  PERMISSIONS
    FOR select WHERE $auth.role = 'admin'
    FOR create, update WHERE $auth.id = id
    FOR delete NONE;

DEFINE TABLE post SCHEMALESS
  AS SELECT
    count() AS total,
    math::mean(rating) AS avg_rating
  FROM review
  GROUP BY product
  PERMISSIONS FULL;
```

**Rules:**

- `PERMISSIONS` starts a new line, indented +1.
- Each `FOR` clause starts a new line, indented +2 from `DEFINE`.
- Table-as-view: the inner `SELECT` indents +1 from `AS`.

### 5.2 DEFINE FIELD

```surql
DEFINE FIELD name ON TABLE person TYPE string
  VALUE string::trim($value)
  ASSERT string::len($value) > 0
  PERMISSIONS FULL;

DEFINE FIELD email ON TABLE person TYPE string
  ASSERT string::is::email($value)
  DEFAULT NONE;

DEFINE FIELD tags ON TABLE post TYPE option<array<string>>
  DEFAULT [];
```

**Rules:**

- Single-line when short enough.
- When wrapping, each sub-clause (`TYPE`, `VALUE`, `ASSERT`, `DEFAULT`, `PERMISSIONS`) starts a new line, indented +1.

### 5.3 DEFINE INDEX

```surql
DEFINE INDEX idx_person_email ON TABLE person FIELDS email UNIQUE;

DEFINE INDEX idx_person_name ON TABLE person
  FIELDS name
  SEARCH ANALYZER my_analyzer BM25(1.2, 0.75);

DEFINE INDEX idx_person_location ON TABLE person
  FIELDS location
  MTREE DIMENSION 3 DIST EUCLIDEAN;
```

### 5.4 DEFINE EVENT

```surql
DEFINE EVENT log_create ON TABLE person
  WHEN $event = 'CREATE'
  THEN {
    CREATE log SET
      table = 'person',
      action = $event,
      record = $after.id,
      time = time::now();
  };
```

### 5.5 DEFINE ANALYZER

```surql
DEFINE ANALYZER my_analyzer
  TOKENIZERS blank, class
  FILTERS lowercase, snowball(english);
```

### 5.6 DEFINE PARAM

```surql
DEFINE PARAM $default_limit VALUE 50;
```

### 5.7 DEFINE ACCESS (Authentication)

```surql
DEFINE ACCESS account ON DATABASE
  TYPE RECORD
  SIGNUP (
    CREATE user SET
      name = $name,
      email = $email,
      password = crypto::argon2::generate($password)
  )
  SIGNIN (
    SELECT * FROM user
    WHERE email = $email
      AND crypto::argon2::compare(password, $password)
  )
  DURATION FOR TOKEN 15m, FOR SESSION 12h;
```

**Rules:**

- `SIGNUP` and `SIGNIN` bodies are parenthesised subqueries; indent +1 inside parens.
- `DURATION` stays on one line when possible.

### 5.8 DEFINE USER

```surql
DEFINE USER admin ON DATABASE PASSWORD 'secret' ROLES OWNER;
```

---

## 6. Expressions & Literals

### 6.1 Object Literals

```surql
-- Inline (short)
{ name: 'Alice', age: 30 }

-- Wrapped (complex or many fields)
{
  name: 'Alice',
  age: 30,
  address: {
    street: '123 Main St',
    city: 'Amsterdam',
    country: 'NL',
  },
  tags: ['admin', 'active'],
}
```

**Rules:**

- Use trailing commas on all items in wrapped form (including last item).
- No trailing comma in inline form.
- Object keys are unquoted when valid identifiers; otherwise use quotes or backticks.
- Opening `{` stays on the same line as the preceding context.
- Closing `}` aligns with the line that opened the block.

### 6.2 Array Literals

```surql
-- Inline
[1, 2, 3]

-- Wrapped
[
  'first-long-value',
  'second-long-value',
  'third-long-value',
]
```

**Rules:**

- Same wrapping and trailing-comma rules as objects.

### 6.3 Record IDs

```surql
person:alice
person:⟨complex-id⟩
person:{ name: 'Alice', org: 'Acme' }
```

- No spaces around `:`.
- Compound record IDs use object literal formatting.

### 6.4 Datetime & Duration Literals

```surql
d'2024-01-15T10:30:00Z'
3h30m
1w2d
```

- Datetime strings use `d'...'` with ISO 8601.
- Durations are unquoted, no spaces between components.

### 6.5 Casting

```surql
<int> $value
<float> "3.14"
<datetime> "2024-01-15"
```

- No space between the cast and the expression.

### 6.6 String Literals

- Single quotes preferred: `'hello'`
- Double quotes allowed: `"hello"`
- Be consistent within a project.
- Multi-line strings or strings containing the chosen quote character may use the other.

---

## 7. Operators & Conditions

### 7.1 Binary Operators

Single space on both sides of all binary operators:

```surql
age > 18
name = 'Alice'
score += 10
value != NONE
```

### 7.2 Boolean Chains (AND / OR)

When inline (short conditions):

```surql
WHERE active = true AND age > 18
```

When wrapped (complex conditions):

```surql
WHERE
  active = true
  AND age > 18
  AND (
    role = 'admin'
    OR role = 'moderator'
  )
```

**Rules:**

- `AND` / `OR` start the new line, indented at the same level as the first condition.
- Parenthesised sub-groups indent +1 from the opening paren context.
- Opening `(` stays on the preceding line or starts a new line at the current level.
- Closing `)` aligns with the line containing the opening `(`.

### 7.3 Containment & Pattern Operators

```surql
WHERE tags CONTAINS 'admin'
WHERE tags CONTAINSALL ['admin', 'active']
WHERE name ~ 'ali'           -- fuzzy match
WHERE email ∈ $allowed_list  -- alternative: IN
WHERE tags CONTAINSANY ['a', 'b']
WHERE name MATCHES 'search query'
```

### 7.4 IS / IS NOT

```surql
WHERE email IS NOT NONE
WHERE deleted_at IS NONE
```

---

## 8. Graph Traversals

### 8.1 Basic Arrows

```surql
-- Outbound
person:alice->knows->person

-- Inbound
person:bob<-knows<-person

-- Bidirectional
person:alice<->knows<->person
```

- No spaces around arrows (`->`, `<-`, `<->`).

### 8.2 Chained Traversals

```surql
-- Single-line when short
SELECT ->knows->person->lives_in->city FROM person:alice;

-- Wrapped when long or with conditions
SELECT
  ->knows
    ->person[WHERE active = true]
    ->lives_in
    ->city.name
FROM person:alice;
```

**Rules:**

- No spaces around `->` or `<-`.
- When wrapping a traversal chain, each arrow segment starts on a new line, indented +1.
- Filters on traversal (`[WHERE ...]`) stay on the same line as their segment.

---

## 9. Subqueries

### 9.1 Parenthesised Subqueries

```surql
SELECT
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
WHERE age > 18;
```

**Rules:**

- Opening `(` stays on the line that introduces the subquery (field list, `WHERE`, etc.).
- Subquery body indents +1 from the opening `(`.
- Closing `)` on its own line, aligned with the opening `(` context.
- Alias (`AS ...`) follows the closing `)` on the same line.

### 9.2 Subqueries in Conditions

```surql
WHERE id IN (
  SELECT VALUE id
  FROM person
  WHERE active = true
)
```

---

## 10. Block Syntax & Control Flow

### 10.1 Generic Blocks

```surql
{
  LET $x = 10;
  LET $y = 20;
  RETURN $x + $y;
};
```

- Opening `{` at the end of the introducing line.
- Body indented +1.
- Closing `}` on its own line at the original level.
- If the block is a top-level statement, `;` follows the closing `}`.
- Comments inside blocks are preserved in their original position.
- Blank line collapsing applies inside blocks: 2+ consecutive blank lines collapse to 1.

### 10.2 IF / ELSE

```surql
IF $auth.role = 'admin' {
  SELECT * FROM secret_data;
} ELSE IF $auth.role = 'user' {
  SELECT public_fields FROM secret_data;
} ELSE {
  THROW 'Unauthorized';
};
```

**Rules:**

- `IF` condition followed by `{` on the same line.
- `} ELSE IF` and `} ELSE {` on the same line — no dangling braces.
- Body indented +1.

### 10.3 IF Expressions (Inline)

```surql
SELECT
  name,
  IF age >= 18 THEN 'adult' ELSE 'minor' END AS category
FROM person;
```

- Short `IF ... THEN ... ELSE ... END` expressions stay inline when they fit.
- Use `THEN` and `END` keywords (expression form), not braces.
- When it does not fit, `IF <condition>` stays on the first line, each `THEN`, `ELSE IF ... THEN` and `ELSE` branch starts a line indented +1, and `END` closes at the original level:

```surql
SELECT
  IF (questions ?? []).filter(|$q| !$q.answer).len() > 0
    THEN state || 'questions'
    ELSE state
  END AS state
FROM task;
```

### 10.4 FOR Loops

```surql
FOR $item IN $items {
  CREATE item SET
    name = $item.name,
    value = $item.value;
};
```

### 10.5 THROW

```surql
THROW 'Something went wrong';
THROW { code: 400, message: 'Invalid input' };
```

---

## 11. Transactions

```surql
BEGIN TRANSACTION;
  CREATE person:alice SET name = 'Alice';
  CREATE person:bob SET name = 'Bob';
  RELATE person:alice -> knows -> person:bob;
COMMIT TRANSACTION;

-- Or with cancellation
BEGIN TRANSACTION;
  UPDATE account:alice SET balance -= 100;
  UPDATE account:bob SET balance += 100;
  IF $error {
    CANCEL TRANSACTION;
  };
COMMIT TRANSACTION;
```

**Rules:**

- `BEGIN TRANSACTION;` and `COMMIT TRANSACTION;` at base indent.
- All statements inside the transaction indent +1.
- `TRANSACTION` keyword is optional but preferred for clarity.

---

## 12. LET Bindings & Parameters

```surql
LET $name = 'Alice';
LET $results = (SELECT * FROM person WHERE age > 18);

LET $config = {
  max_retries: 3,
  timeout: 30s,
};
```

- `LET` at current indent level.
- Complex right-hand side (objects, subqueries) follows standard wrapping rules.
- System parameters: `$auth`, `$session`, `$before`, `$after`, `$event`, `$input`, `$this`, `$parent`, `$value`.

---

## 13. Functions

### 13.1 Built-in Function Calls

```surql
string::trim($value)
math::mean(scores)
array::len($arr)
time::now()
crypto::argon2::generate($password)
type::is::string($val)
```

- No space between function name and `(`.
- Arguments separated by `, `.
- Namespaced with `::` (no spaces around `::`).

### 13.2 Custom Function Definitions

```surql
DEFINE FUNCTION fn::greet($name: string) {
  RETURN 'Hello, ' + $name + '!';
};

DEFINE FUNCTION fn::calculate_score(
  $base: float,
  $multiplier: float,
  $bonus: int,
) {
  LET $result = ($base * $multiplier) + <float> $bonus;
  RETURN math::round($result, 2);
};
```

**Rules:**

- Short parameter lists stay inline.
- Long parameter lists wrap with one parameter per line, trailing commas, indented +1.
- Function body indented +1 inside `{ }`.

### 13.3 Anonymous Functions (Closures)

```surql
array::map($items, |$item| {
  RETURN $item.name;
});

array::filter($items, |$item| $item.active = true);
```

- Short closures stay inline: `|$param| <expr>`
- Multi-line closures use block syntax with standard indentation.

---

## 14. RETURN Statement

```surql
RETURN 42;

RETURN {
  status: 'ok',
  data: $results,
};

RETURN SELECT * FROM person WHERE age > 18;
```

---

## 15. INFO & REMOVE Statements

```surql
INFO FOR DB;
INFO FOR TABLE person;
INFO FOR NS;

REMOVE TABLE person;
REMOVE FIELD email ON TABLE person;
REMOVE INDEX idx_person_email ON TABLE person;
REMOVE EVENT log_create ON TABLE person;
```

---

## 16. LIVE SELECT

```surql
LIVE SELECT * FROM person;

LIVE SELECT
  name,
  age,
  email
FROM person
WHERE active = true;
```

- Same formatting rules as regular `SELECT`.

---

## 17. Comments

```surql
-- Single-line comment

/*
  Multi-line comment
  spanning several lines
*/

SELECT
  name,   -- inline comment
  age
FROM person;
```

- `--` for single-line comments; one space after `--`.
- `/* */` for multi-line; content indented +1 from the opening `/*`.
- Inline comments: at least 2 spaces before `--`.
- Preserve comments in their original position relative to code.

---

## 18. Spacing & Whitespace Summary

| Context | Rule |
|---|---|
| Between top-level statements | Preserve original blank lines; collapse 2+ consecutive blank lines into 1 |
| After `,` (inline) | Exactly 1 space |
| Around binary operators (`=`, `>`, `+`, etc.) | Exactly 1 space each side |
| Around `->`, `<-`, `<->` | No spaces |
| Around `::` (namespacing) | No spaces |
| After `(` / before `)` | No spaces |
| After `[` / before `]` | No spaces |
| After keywords before expressions | Exactly 1 space |
| Record ID `:` | No spaces (`table:id`) |
| Between function name and `(` | No spaces |
| Trailing whitespace | Never |
| End of file | Single trailing newline |

---

## 19. Full Composite Example

```surql
-- Define schema
DEFINE TABLE user SCHEMAFULL
  PERMISSIONS
    FOR select, create FULL
    FOR update WHERE $auth.id = id
    FOR delete WHERE $auth.role = 'admin';

DEFINE FIELD name ON TABLE user TYPE string
  ASSERT string::len($value) >= 2;

DEFINE FIELD email ON TABLE user TYPE string
  ASSERT string::is::email($value);

DEFINE FIELD created_at ON TABLE user TYPE datetime
  VALUE time::now()
  DEFAULT time::now();

DEFINE INDEX idx_user_email ON TABLE user FIELDS email UNIQUE;

DEFINE EVENT user_created ON TABLE user
  WHEN $event = 'CREATE'
  THEN {
    CREATE notification SET
      type = 'welcome',
      target = $after.id,
      message = 'Welcome, ' + $after.name + '!',
      created_at = time::now();
  };

-- Define access
DEFINE ACCESS user_access ON DATABASE
  TYPE RECORD
  SIGNUP (
    CREATE user SET
      name = $name,
      email = $email,
      password = crypto::argon2::generate($password)
  )
  SIGNIN (
    SELECT * FROM user
    WHERE email = $email
      AND crypto::argon2::compare(password, $password)
  )
  DURATION FOR TOKEN 1h, FOR SESSION 24h;

-- Custom function
DEFINE FUNCTION fn::user::get_feed($user_id: record<user>, $limit: int) {
  LET $following = (
    SELECT VALUE ->follows->user
    FROM $user_id
  );

  RETURN SELECT
    *,
    (
      SELECT VALUE count()
      FROM ->likes
    ) AS like_count,
    IF $user_id IN ->likes<-user THEN true ELSE false END AS liked
  FROM post
  WHERE author IN $following
    AND deleted_at IS NONE
  ORDER BY created_at DESC
  LIMIT $limit;
};

-- Transaction example
BEGIN TRANSACTION;
  LET $sender = UPDATE account:alice SET balance -= 100
    WHERE balance >= 100
    RETURN AFTER;

  IF array::len($sender) = 0 {
    THROW { code: 400, message: 'Insufficient funds' };
  };

  UPDATE account:bob SET balance += 100;

  RELATE account:alice -> transfer -> account:bob SET
    amount = 100,
    currency = 'EUR',
    timestamp = time::now();
COMMIT TRANSACTION;
```

---

## 20. Quick Reference: Clause Order by Statement

### SELECT
`SELECT` → `VALUE` → fields → `FROM` → `WHERE` → `SPLIT` → `GROUP BY` → `ORDER BY` → `LIMIT` → `START` → `FETCH` → `TIMEOUT` → `PARALLEL` → `EXPLAIN`

### CREATE
`CREATE` → target → `CONTENT`/`SET` → `RETURN` → `TIMEOUT` → `PARALLEL`

### UPDATE
`UPDATE` → target → `CONTENT`/`MERGE`/`PATCH`/`SET`/`UNSET` → `WHERE` → `RETURN` → `TIMEOUT` → `PARALLEL`

### DELETE
`DELETE` → target → `WHERE` → `RETURN` → `TIMEOUT` → `PARALLEL`

### RELATE
`RELATE` → from → `->` table `->` → to → `CONTENT`/`SET` → `WHERE` → `RETURN` → `TIMEOUT` → `PARALLEL`

### INSERT
`INSERT` → `IGNORE` → `INTO` → table → values → `ON DUPLICATE KEY UPDATE`

### UPSERT
`UPSERT` → target → `CONTENT`/`MERGE`/`PATCH`/`SET` → `WHERE` → `RETURN` → `TIMEOUT` → `PARALLEL`
