# @nivalis/biome-config

Shared [Biome](https://biomejs.dev/) formatter, linter and assist configuration for Nivalis projects. The default configuration includes review guidance for agents and humans. All checks run through Biome.

## Installation

Use Biome 2.6.12 or a later 2.x release. The package includes its own plugins and Biome supplies the JavaScript runtime. If you use an older CLI, upgrade it with the config.

```sh
pnpm add -D @biomejs/biome@^2.6.12 @nivalis/biome-config
```

## Usage

All Nivalis defaults, including absolute imports and the bundled plugins, come from one entry in `biome.json` or `biome.jsonc`.

```json
{
  "extends": ["@nivalis/biome-config"]
}
```

Use your project’s existing alias (for example `@/lib/utils`) or a package import. Biome rejects `.`, `..`, `./` and `../` paths in `import`, `export … from` and `import()`. It does not check `require('./file')` or inline types such as `import('./types').User`, so use the alias there yourself where it resolves. It does not configure module resolution. Projects already extending `absolute-imports.json` can remove that extra entry after upgrading.

## Reviewing a change

Run `pnpm exec biome check --reporter=concise <files>` on the files you edited. Use `pnpm exec biome check --write <files>` for formatting and safe fixes, review the diff, then run the full check. Pass new files explicitly while working. Biome’s `--changed` option only covers committed changes.

Biome labels every bundled plugin finding `plugin`, so each message starts with its rule, such as `lint/plugin/noDoubleAssertion`. Copy that name into `biome-ignore` to silence one rule. A bare `lint/plugin` silences all of them on that line.

The bundled plugins emit warnings. `biome check --write` inserts blank lines around control flow, after a group of declarations and before `return`, `break` or `continue`. It works inside functions, blocks and `switch` cases, and at module scope in files that start with an `import` or `export`. Consecutive variable declarations stay together.

The fix requires a unique preceding statement, followed by the next statement on the same line or after a single line break. Plain `//` comments stay attached to the statement below them. Review gaps in other modules, after directives, around other comments, suppressions or repeated statements, and in bodies with 100 or more direct statements manually. The size limit bounds the work Biome does when searching for adjacent statements.

To keep one gap closed, put `// biome-ignore <rule>: <reason>` on the line above the reported one, with the rule named in the message. The rest of that file then gets warnings without automatic spacing, because Biome cannot skip a single spacing edit.

| When Biome flags                                    | What to do                                                                                                                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing blank line | Run `biome check --write` first. Keep consecutive declarations together. Separate setup, control flow and returns. Insert the break above any comment describing the following statement. |
| A package missing from the nearest `package.json` | Add it to that manifest, even if it resolves through the workspace root. If the name is a path alias or the file is a fixture, turn the rule off for that folder in `overrides`. |
| A double assertion through `unknown` or `any`       | Narrow or validate the input. For a test fixture, check the object against the existing response type with `satisfies`. `globalThis` and `window` are allowed, and so are stubs in tests: only plain data is checked there. |
| A short or generic `@ts-expect-error` explanation              | Fix the type or describe the specific expected error in at least ten characters. Generic reasons like `TypeScript error` and `intentional` also trigger the warning.                    |
| A test comparing a value with itself | Assert something the system under test actually produced. The check covers simple identifiers, booleans, null, unsigned decimal integers and simple quoted strings in tests. It covers `toBe`, `toEqual`, `toStrictEqual`, `expect(true).toBeTruthy()` and `expect(false).toBeFalsy()`. Calls and property reads may vary between evaluations and are skipped. |
| A function that only forwards its arguments | Call the target directly if the wrapper is internal. If callers depend on its name, keep it and declare its return type, which clears the warning. In JavaScript, use a JSDoc `@returns` or `@type` tag. The rule skips method calls, explicitly typed adapters and HTTP route handlers. Local callback uses, aliases, spread arguments and mismatched argument counts also prevent the warning. Check other files before changing an export. |
| Four directly nested calls | Name a useful intermediate value near its use. Preserve short-circuiting and evaluation order. The outer three calls must each be a simple function name with one argument. An enclosing `expect` does not count. |
| Three or more chained calls in a `for…of` source | Give the collection a name just before the loop. Keep lazy iterators lazy and preserve any `await`. |
| A trailing `if` guarding more than three statements in a loop | Consider an early `continue` if the inverted condition is easy to read. Keep short updates together. |
| An identity map or repeated spread field | Check whether a copy, getter or projection is necessary before simplifying. |
| An unexplained `catch { return; }` | Handle the expected failure and propagate others, or document why every failure is safe to ignore. |
| A placeholder like `throw new Error('Not implemented')` | Implement the behavior or describe the specific unsupported operation. |
| `Don't use console` (`noConsole`) | Biome's message does not list the exceptions: `console.warn`, `console.error` and `console.debug` are allowed. `scripts/`, `bin/` and tests allow every method. For another command-line folder, turn the rule off in `overrides`. |
| A lint group suppression or placeholder reason | Use the narrowest applicable rule and describe the actual constraint. A blanket `biome-ignore lint` can silence the plugin itself. |

Native rules also warn about unsafe member access and returns, duplicated branches, conflicting Tailwind utilities, missing iframe sandboxes and source files over 1,000 lines. Tests may use the console and return `any`. Explicit `any` and fixed Playwright waits get review warnings there. Skipped tests and imports of exports marked `@private` are errors.

[Are the findings right?](docs/rule-precision.md) explains why rules such as `noMagicNumbers`, `noAwaitInLoops` and `useReactCompiler` are off.

Review functions with more than 35 statements or more than three nested control-flow blocks. Prefer guard clauses or extract a coherent operation when it helps the reader. A warning alone is insufficient reason to split a function. Use explicit length and size comparisons.

### What needs manual review

`biome check --write` sorts imports and JSX attributes and converts type-only imports to `import type`. If evaluation order matters, [make it explicit](docs/autofix-safety.md#keeping-evaluation-order-explicit) with a side-effect import or local variables before the JSX.

Several rules still report findings while leaving the edit to you. Review [the runtime examples](docs/autofix-safety.md) before applying unsafe fixes. Check declaration merging before converting interfaces. Array syntax changes, brace insertion and Tailwind class reordering also require explicit review.

The [JavaScript plugin API](https://biomejs.dev/guides/plugins/) is in developer preview. Run the package tests when upgrading Biome. Use `pnpm exec biome inspect plugins --path=src/example.test.ts` to check plugin resolution and file matching.

## Overrides

For a project that needs relative imports, turn off the import restriction locally. The remaining defaults still apply.

```json
{
  "extends": ["@nivalis/biome-config"],
  "linter": {
    "rules": {
      "style": { "noRestrictedImports": "off" }
    }
  }
}
```

To restrict more imports with your own message, copy the relative import entry too. Your `noRestrictedImports` replaces the preset's.

```json
{
  "extends": ["@nivalis/biome-config"],
  "linter": {
    "rules": {
      "style": {
        "noRestrictedImports": {
          "level": "error",
          "options": {
            "paths": {
              "moment": "Use date-fns, which the rest of the project uses."
            },
            "patterns": [
              {
                "group": [".", "..", "./**", "../**"],
                "message": "Use the project alias (such as @/) or a package import instead of a relative path."
              },
              {
                "group": ["@/server/**"],
                "message": "Call the API client from the browser. Server modules can expose secrets."
              }
            ]
          }
        }
      }
    }
  }
}
```

Say what to use instead in each message: agents follow it. To limit a pattern to some files, put the rule in `overrides`.

In a monorepo, give nested configs `"extends": "//"` so they inherit the root config. A nested config that extends `@nivalis/biome-config` again resets the root’s overrides.

## Project scripts

Add a lint script that surfaces violations quickly:

```json
{
  "scripts": {
    "lint": "biome check",
    "lint:fix": "biome check --write"
  }
}
```

Running `pnpm lint` fails on errors.

## Repository Scripts

- `pnpm lint` – run Biome in check mode.
- `pnpm lint:fix` – run Biome with `--write` to apply safe fixes.
- `pnpm insights` – download the insights of every repo and write one report.
- `node scripts/benchmark.mjs <consumer> [files...]` – [measure the cost of the bundled plugins](docs/linter-benchmarks.md#bundled-plugin-cost) in a temporary worktree.
- `pnpm test` – pack the config once, run each [test suite](tests/) in an isolated consumer, then check Insights.

## CI and insights

`.github/workflows/biome-insights-artifact.yaml` is a reusable workflow. It fails on Biome errors and shows them on the PR lines:

```yaml
name: Biome CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  biome:
    uses: nivalis-studio/biome-config/.github/workflows/biome-insights-artifact.yaml@main
```

Each run also uploads a `biome-insights` artifact, used to decide which rules to change here. It holds the diagnostics, the `biome-ignore` comments, the rules the repo overrides, and how often a few disabled rules would have fired (`CANDIDATES` in `scripts/insights/collect.mjs`).

`pnpm insights` downloads the artifacts of every repo with your `gh` login and writes `.biome-insights/report.md`. GitHub deletes artifacts after 90 days, so run it at least that often: it keeps what it downloads. The report quotes private repos, so `.biome-insights` stays out of git.

## Publishing

This package is published to npm as `@nivalis/biome-config` with public access. To cut a new release:

1. Update the version in `package.json` following semver.
2. Run `pnpm install` and `pnpm lint` to ensure the config is valid.
3. Commit the changes and tag the release.
4. `pnpm publish --access public` (the registry is already configured via `publishConfig`).

## License

See the repository's license file for details (or add one if missing before publishing).
