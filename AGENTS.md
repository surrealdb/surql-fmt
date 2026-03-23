# SurrealQL Formatter AGENTS.md

## Tech stack

- **Framework**: Bun with Typescript
- **Grammar**: SurrealQL Lezer Grammar
- **Linting**: Biome

## References

- [SurrealQL Lezer](https://github.com/surrealdb/lezer-surrealql): Grammar
- [Specification](res/SURQL_FORMATTING.md): Formatting Specification

## Source files

- [src/doc.ts](src/doc.ts): Wadler-Lindig Document IR
- [src/builder.ts](src/builder.ts): Convert lezer syntax tree to Doc IR
- [src/printer.ts](src/printer.ts): Print Doc IR to string
- [src/lib.ts](src/lib.ts): Public library functions
- [src/cli.ts](src/cli.ts): CLI entry point

## Specification

The specification is a markdown file that describes the formatting rules for SurrealQL.
It is used to generate the formatter code, validate the formatter code, and generate tests.

Some changes may require updates to the specification. Always confirm these changes before making them.
The formatter should always stay in sync with the specification.

## Tips

- Use `bun run qa` to run the linter and formatter without making changes.
- Use `bun run qau` to run the linter and formatter and make changes.

## Summary

### Do's

- Treat the specification as the source of truth
- Keep the specification in sync with new changes if needed
- Write tests for all possible formatting scenarios

### Don'ts

- Modify the specification without confirming
- Deviate the formatter from the specification without updating the specification
- Cause the formatter to drop and omit parts of the input text
