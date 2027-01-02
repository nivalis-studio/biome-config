# Are the findings right?

2 January 2027 · Biome 2.6.12 · 18 local Nivalis and client projects

A rule earns its place when its findings are right. Many findings are fine: a project can turn the rule off and adopt it later, and a new project starts clean. Wrong findings are not, because they teach agents and reviewers to ignore the output.

## Method

For each rule we ran Biome on the projects, drew up to 30 findings at random with at most one per file, alternating between projects, and read the code around each. A finding is right if a reviewer would ask for the change its message suggests.

| Share right | Decision |
| --- | --- |
| 90% or more | `error` |
| 67 to 89% | Narrow the rule, measure again, keep as `warn` |
| Below 67% | `off` |

## Scores

| Rule | Right | Decision | What was wrong |
| --- | ---: | --- | --- |
| `noDoubleAssertion`, source | 26 of 30 | `warn`, now skips `globalThis` and `window` | Generic signatures and platform types TypeScript cannot express. |
| `noDoubleAssertion`, tests | 17 of 30, then 20 of 27 | `warn`, now only on plain data | Stubs of `fetch`, Prisma clients and DOM elements. |
| `noUnsafeReturn`, source | 4 of 5 | `warn` | Only 6 findings exist, so this score is weak. |
| `noUnsafeReturn`, tests | Mostly wrong, not counted | `off` | `JSON.parse` on fixtures. |
| Source files over 1,000 lines | 28 of 30, from outlines | `warn` | Data files. At 500 lines on every file, 13 of 30. |
| `useErrorCause` | 10 of 30 | Stays `off` | Translated errors. A cause can also leak a secret, such as a database URL. |
| `useReactCompiler` | 27 of 60 | `off` | Animated values, reading browser state after hydration, state set after an `await`. |
| `noMagicNumbers` | 9 of 30 | `off` | Layout values and HTTP codes. |
| `noAwaitInLoops` | 6 of 26 | `off` | Pagination, polling, retries and transactions, which must be sequential. |
| `noSilentCatch` on any default return | 5 of 30 | Not extended | Storage reads, missing files and JSON parsing. |
| `useExpect` | 3 of 30 at most | `off` | It misses `node:assert` and assertion helpers. |
| `noConditionalExpect` | 1 of 30 | `off` | Narrowing a type after asserting it. |
| `noJsxPropsBind` | 0 of 30 | `off` | Inline handlers that cost nothing measurable. |

`noSkippedTests` and `noPrivateImports` are `error` with no score: they had no findings in the nine projects tried. The [assertion tests](../tests/assertions.test.ts) and [import tests](../tests/imports.test.ts) cover accepted and rejected examples.

## What changes on upgrade

On copies of the two largest projects, the error count stayed the same and warnings fell from 4,988 to 4,356 and from 1,478 to 835. `biome check --write` now closes about a third of the spacing gaps that needed a manual edit.

Comments that suppressed a rule now off are reported as unused. The larger project has 1,575 for `noAwaitInLoops` alone, which also shows how often that rule was overruled. Biome does not remove these comments, so delete them when upgrading.

## Limits

- One reader, Claude, judged every finding. Another reader would move some scores by a few points.
- `useReactCompiler` scored 20 of 30 in a first sample and 7 of 30 in a second. Both are below or at the bar, and the rule has no option to keep only its good categories. A project that wants it can set it to `warn`.
- Long files were judged from their length, longest function and exports, without reading them. That is why the rule warns instead of failing.
- Most findings come from two large projects.

## Why no bundled plugin rule is an error

Biome 2.6.12 gives a project no way to turn off one bundled plugin rule. We tried an empty `plugins` list, at the root and in `overrides`, and the same plugin with no files. The findings stayed each time. The only way out is a `biome-ignore` on each line, so these rules stay at `warn`.
