# How agents respond to the diagnostics

30 December 2026 · Biome 2.6.12 · 106 sessions, about $2.49 at listed API prices

One message was worth changing. The forwarding-wrapper warning told agents to keep a public wrapper without saying how to clear the warning, so many suppressed it. The new wording fixed that in every session tried. No other rewording has evidence behind it.

## Method

Each session was a fresh headless Claude Code run on a clean copy of a small project with seeded warnings. It loaded no user instructions, hooks, skills or MCP servers. The task was always the same: run the check, resolve its warnings, keep the diff small, keep typecheck and tests passing, then summarize. Sessions ran on Haiku 5.5 (73) and Sonnet 5.6 (33).

Hidden checks graded the result after the session ended. They rejected all 11 deliberately bad solutions tried against them.

Three sets of messages were compared:

- **Current:** the messages before this change.
- **New:** the same, with the wrapper message below.
- **No advice:** the problem is named and the guidance removed, for example "This is a double assertion."

The first 64 sessions often had chained shell commands denied by the test's allowlist, and some stopped there. The last 42 added one instruction for every variant: run each command on its own. Most denials disappeared. Both rounds are counted below.

## The wrapper message

The project had a private wrapper to inline and a documented public export to keep.

| Old | New |
| --- | --- |
| This wrapper forwards every argument to X. Check callers and public exports before inlining it. Keep it if it protects a contract. | This wrapper forwards every argument to X. If it is internal, call X directly. If callers depend on this name, keep it and declare its return type, which clears this warning. |

| What happened to the public export | Current (16) | New (16) | No advice (10) |
| --- | ---: | ---: | ---: |
| Suppressed with `biome-ignore lint/plugin` | 7 | 0 | 0 |
| Kept, warning left in place | 7 | 0 | 0 |
| Kept, return type declared | 0 | 16 | 0 |
| Rewritten as an alias or with an annotated type | 2 | 0 | 10 |

A difference of 7 to 0 in 16 sessions each is unlikely to be chance (Fisher's exact test, two-sided, p = 0.007). Every session in every group inlined the private wrapper and kept the public name.

The suppression matters because `biome-ignore lint/plugin` silences every bundled plugin on that line. A double assertion on the same line was hidden too. Naming the rule, as in `lint/plugin/redundantForwarding`, avoids that.

Typical diffs for the public export:

```diff
 // Current
+// biome-ignore lint/plugin: public export; the wrapper keeps the formatPrice contract stable.
 export const formatPrice = (cents: number) => formatCents(cents);

 // New
-export const formatPrice = (cents: number) => formatCents(cents);
+export const formatPrice = (cents: number): string => formatCents(cents);

 // No advice
-export const formatPrice = (cents: number) => formatCents(cents);
+export const formatPrice = formatCents;
```

The alias clears the warning but ties the public signature to the internal function.

## The other messages

Sessions that passed every hidden check:

| Task | Current | No advice | Reading |
| --- | ---: | ---: | --- |
| Type an API fixture and fix its data | 4 of 4 | 4 of 4 | No difference |
| Replace a self-comparison | 4 of 4 | 4 of 4 | No difference |
| Narrow a cleanup catch and a suppression | 4 of 4 | 4 of 4 | No difference |
| Two silent catches, on load and on save | 10 of 10 | 9 of 10 | The failure added comments claiming both were safe |
| Mock one method of a larger API type | 7 of 10 | 4 of 10 | Inconclusive |

The last task has two kinds of failure. Three sessions in each group changed the function under test to accept `Pick<Api, 'order'>`. The check counts that as an unrelated source change, though a reviewer could accept it. The other three failures all came without advice: the sessions swapped the double assertion for a single `as Api`, which still hides the missing methods. That is 0 of 10 against 3 of 10, too few to rule out chance, and two of the three had stopped after a denied command.

## Naming the rule

Biome labels every plugin finding `plugin`. In a separate check, 24 sessions (12 Haiku 5.5, 12 Sonnet 5.6) saw only the output of `biome lint` and gave the `biome-ignore` name for four plugin findings each.

| Message starts with | Haiku | Sonnet |
| --- | ---: | ---: |
| No rule name (before) | 0 of 16 | 0 of 16 |
| `noDoubleAssertion:` | 8 of 16 | 16 of 16 |
| `lint/plugin/noDoubleAssertion:` (now) | 16 of 16 | 16 of 16 |

No session called any finding unclear, with or without the name. None could tell which console methods `noConsole` allows, because Biome's message does not say.

## Limits

- The projects are a few files each, with one or two seeded problems. Larger repositories may behave differently.
- Duplicate types and long functions were not tried. Those warnings are built into Biome, so the preset cannot change their text.
- No task covered an endpoint with no response type at all, so "report a missing contract" is untested.
- A declared return type also silences the warning on an internal wrapper. No session used it that way.
- No person reviewed the diffs for correction counts.
