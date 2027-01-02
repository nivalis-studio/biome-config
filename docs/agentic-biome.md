# Designing the Nivalis Biome preset for coding agents

30 December 2026

Use one opinionated preset. An agent should be able to run the project's normal check, apply mechanical edits and see what still needs engineering judgment. A reviewer should be able to tell why the remaining code is there.

The [agent trials](agent-trials.md) show how sessions respond to the messages.

## Research and decisions

| Question | Evidence | Decision |
| --- | --- | --- |
| Should we replace Biome? | [Linter benchmarks and Oxlint plugin compatibility](linter-benchmarks.md) | Keep Biome for lint, formatting and assists. The three-rule template benchmark was close. Loading four ESLint plugins through Oxlint added about 834 ms over the typed baseline on that template. |
| How should consumers install it? | [Public configurations](public-biome-configs.md), [packed consumer tests](../tests/config.test.ts) | A single `extends` entry loads all defaults. A consumer can override an individual native rule. |
| Can we reuse published plugins? | [Public plugin review and compatibility probes](public-biome-plugins.md) | Use native rules first. Bundle small local plugins for the gaps. A team-wide cast ban would also reject intentional code. |
| Which extra native rules earn a place? | Trials on installed consumers, [scored findings](rule-precision.md) | Warn about undeclared dependencies. Leave unresolved imports to TypeScript and single casts to review. |
| What does it cost to adopt? | Trial in four installed projects | Release it, upgrade project by project, and turn off the relative import rule where there is no alias yet. |
| Can we restore statement spacing? | [Regression tests](../tests/config.test.ts) | Apply verified blank-line edits with Biome. Leave ambiguous gaps as warnings. |

The [installation guide](../README.md#installation) and [package manifest](../package.json) require Biome 2.6.12 or a later 2.x release. The [shared Insights workflow](../AGENTS.md) has a separate compatibility requirement for callers still on 2.4.10. Installing the new preset requires upgrading older CLIs. No second linter, agent skill or separately installed plugin is part of the design.

## What carried over from ESLint

This is a targeted comparison with [Nivalis ESLint at 69e6253](https://github.com/nivalis-studio/eslint-config/tree/69e6253e0bbc23bbc7e174928364a492007e58b1). Rule names and thresholds alone do not establish equivalent behavior.

| Earlier intent | Current behavior |
| --- | --- |
| [Separate logical steps](https://github.com/nivalis-studio/eslint-config/blob/69e6253e0bbc23bbc7e174928364a492007e58b1/src/constants.ts#L36-L115) with [padding-line-between-statements](https://github.com/nivalis-studio/eslint-config/blob/69e6253e0bbc23bbc7e174928364a492007e58b1/src/configs/stylistic.ts#L75) | [Readability checks](../plugins/readability.js) keep declarations together and identify gaps around blocks, after directives and before exits. [GritQL](../plugins/statement-spacing.grit) fixes a tested subset. |
| [Limit functions to 35 statements](https://github.com/nivalis-studio/eslint-config/blob/69e6253e0bbc23bbc7e174928364a492007e58b1/src/configs/javascript.ts#L111) | [Biome](../biome.json) warns above 35 statements or three levels of control-flow nesting. Review the function before extracting helpers. |
| [Restrict module imports](https://github.com/nivalis-studio/eslint-config/blob/69e6253e0bbc23bbc7e174928364a492007e58b1/src/configs/javascript.ts#L506) | The [Nivalis import policy](../absolute-imports.json) now rejects relative paths by default. Projects must supply their own working aliases. This is a deliberate migration cost. |

## Which review tasks belong in the preset?

Use diagnostics for observable patterns. Give the agent a specific next action and keep decisions about intent with the reviewer.

| Review goal | What the check can establish | What still needs evidence |
| --- | --- | --- |
| Simplify code and remove redundant layers | [Readability](../plugins/readability.js) flags direct forwarding, identity maps, redundant spread fields, placeholder throws and unexplained catch returns. | Check public exports, framework entry points, callbacks, object identity and callers before deleting code. The first trial on a large project flagged 70 wrappers, including 66 HTTP handlers. The revised check skips those route exports. |
| Make tests meaningful | [Test overrides](../biome.json) reject skipped tests and warn about fixed Playwright waits. Rules for missing or conditional assertions were [wrong too often](rule-precision.md). [GritQL](../plugins/no-self-assertion.grit) catches simple self-comparisons. | Prove the assertion fails for the wrong behavior. Identical call expressions can produce different values. |
| Type API mocks and reuse types | [Type safety](../plugins/type-safety.js) warns on double assertions through `any` or `unknown`, in tests only on plain data. [The preset](../biome.json) warns about explicit `any` in tests and unsafe access and returns. | Locate the endpoint's response type, check the fixture against it and run typecheck and tests. Report missing contracts. Similar record shapes alone do not establish shared ownership. |
| Explain exceptions | [Comment checks](../plugins/type-safety.js) detect placeholder reasons, broad suppressions and short `@ts-expect-error` descriptions. | Check whether the reason is valid. A blanket `biome-ignore lint` can silence the plugin itself. |
| Untangle dependencies or find performance wins | The [complexity warnings](../biome.json) identify places to inspect. | Trace dependencies and measure representative workloads. No lint result proves a speedup, dead code or an appropriate abstraction boundary. |

## Release considerations

- Use [packed consumer tests](../tests/config.test.ts) to check plugin resolution, negative examples and repeated writes after Biome upgrades. The [JavaScript plugin API](https://biomejs.dev/guides/plugins/) is in developer preview.
- Preserve Biome's fix classifications for interface conversion, array syntax, braces and Tailwind ordering. The [declaration-merging test](../tests/config.test.ts) exercises a case where an automatic conversion could change the program.
- Review relative imports and existing errors before adoption.
- Keep the remaining work focused on large-repository runtime and comment attachment. A project-wide audit, a mock migration and performance experiments require their own evidence and remain outside the preset.
