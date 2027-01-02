# Linter benchmarks for Nivalis

[Preset decisions and research index](agentic-biome.md) · 30 December 2026

**30 December 2026 · Keep Biome as the shared check.** Consider Oxlint if a consumer can demonstrate a recurring missed diagnostic or a material CI bottleneck. Use ESLint as a reference for rule behavior only. None of the vendor timings below measures our full workflow.

Our [lint script](../package.json) runs [`biome check`](https://biomejs.dev/reference/cli/#biome-check), which combines linting, formatting and assists. Our [configuration](../biome.json) enables React, Next.js and project rules and treats [floating promises](https://biomejs.dev/linter/rules/no-floating-promises/) and [misused promises](https://biomejs.dev/linter/rules/no-misused-promises/) as errors. Both promise rules activate Biome's project scanner and type inference. A single-file syntax benchmark misses that cost.

## Oxlint with the old Nivalis plugins

**30 December 2026 · Keep Biome as the default.** The four JavaScript plugins worked on targeted examples. They added about 834 ms over the typed Oxlint baseline on this small template and one real JSDoc finding was intermittent. The strongest reason to trial Oxlint separately is its native type-aware checks for unsafe calls, returns and unbound methods.

### Measurements

I timed the same 21 TS, TSX and MJS files from [nextjs-template 36d36ea](https://github.com/nivalis-studio/nextjs-template/tree/36d36ea7f29f7b9aac01539cb18a5dfbb683ab42) with dependencies and project config present. This run preserved the original suppression and applied the consumer's shared Biome config. It measures the practical cost of different rule sets. See the [matched three-rule run](#local-check-on-the-nivalis-template) for a narrower comparison.

| Command or addition to typed Oxlint | Reported rules | Median ms | Range ms |
| --- | ---: | ---: | ---: |
| Biome lint | — | 52.5 | 46–76 |
| Biome check including formatting and assists | — | 54 | 47–92 |
| Biome check with linting disabled | — | 51 | 44–68 |
| Typed Oxlint, native rules | 209 | 139 | 117–260 |
| + JSDoc 62.9.0 | 243 | 280.5 | 236–654 |
| + Regexp 3.1.0 | 270 | 297 | 260–474 |
| + Better Tailwind CSS 4.5.0 | 216 | 405.5 | 341–720 |
| + SonarJS 4.0.3 | 406 | 499 | 415–811 |
| + all four JavaScript plugins | 508 | 973 | 805–1,561 |

Each single-plugin row starts from the same native baseline. Counts come from Oxlint's JSON reporter and include file-specific rules. Each median pools two batches of nine fresh CLI processes per configuration after one warmup per batch. I rotated the command order, captured JSON and verified all 21 files per run. Machine and runtime were Apple M4 Pro, macOS arm64, Node 26.15.0, Biome 2.6.11, Oxlint 1.100.0 and oxlint-tsgolint 7.1.2000 with `--type-aware`. Oxlint reported 14 threads. Installation and ESLint config extraction were outside the timed runs. Startup matters on a project this small. Avoid extrapolating these ratios to monorepos or editors.

### Did the plugins actually work?

I ran a separate TSX probe through [the old factory](https://github.com/nivalis-studio/eslint-config/blob/69e6253e0bbc23bbc7e174928364a492007e58b1/src/factory.ts) and Oxlint. Among just these four plugin families, Oxlint reproduced **12 of 14 distinct ESLint rule IDs** on this probe after normalizing the JSDoc alias. This sample does not estimate overall compatibility.

| Plugin | Matching distinct IDs | Observed behavior |
| --- | ---: | --- |
| JSDoc | 4/4 | Wrong parameter name and missing documentation |
| Regexp | 3/3 | Nested quantifier and repeated character class entries |
| Better Tailwind CSS | 2/2 | Conflicting and duplicate classes |
| SonarJS | 3/5 | Matched slow regex, duplicate branches and repeated class entries. Missed `no-alphabetical-sort` and `no-misleading-array-reverse` on `items.sort()`. Native Oxlint and Biome both flagged the missing comparator. |

I repeated the probe alongside the template five times per thread setting. All ten runs reproduced the same 21 probe diagnostics, including 14 from the four JS plugins. Several rules reported the same line. Native Oxlint alone caught render impurity, unsafe return, call and member access, a floating promise, an unbound method and the missing comparator.

**JSDoc reliability issue.** On the original 21 files the four-plugin configuration reported `reject-any-type` on [the existing rest parameter comment](https://github.com/nivalis-studio/nextjs-template/blob/36d36ea7f29f7b9aac01539cb18a5dfbb683ab42/src/lib/classnames.ts#L7) in only 2 of 18 timed runs. A separate nine-run trial reported it 9/9 with one thread and 1/9 with 14 threads. Median times were 804 and 918 ms respectively. The cause remains unconfirmed.

**Biome alternative.** In that follow-up, Biome lint took 51 ms median with the consumer config and 54 ms with five additional warnings. The trial caught unsafe member access, conflicting utilities, render impurity and the unsandboxed iframe. The fifth rule, `noUnsafeReturn`, missed the chained return in this sample. The trial also missed the JSDoc and regex issues. Treat this as a candidate configuration for review.

### How to reproduce the comparison

Use the native config below with `oxlint --type-aware -f json`. For [JavaScript plugins](https://oxc.rs/docs/guide/usage/linter/js-plugins), extract enabled rules and options for TSX, TS and MJS via ESLint's `calculateConfigForFile` with React and Next enabled and editor mode off. Retain the old file scopes for the tested extensions. Register `eslint-plugin-sonarjs`, `eslint-plugin-regexp`, `eslint-plugin-better-tailwindcss` and `{"name":"legacy-doc","specifier":"eslint-plugin-jsdoc"}` in `jsPlugins`. Oxlint rejected the reserved name `jsdoc`, so rename the rule prefix too. Put the [Tailwind settings](https://github.com/nivalis-studio/eslint-config/blob/69e6253e0bbc23bbc7e174928364a492007e58b1/src/configs/tailwindcss.ts) at the root because this CLI rejected settings inside overrides.

<details>
<summary>Native config, Biome trial, probe and raw times</summary>

Oxlint baseline

~~~json
{
  "plugins": [
    "typescript",
    "react",
    "nextjs",
    "unicorn",
    "oxc",
    "jsx-a11y",
    "import",
    "promise"
  ],
  "categories": {
    "correctness": "error"
  },
  "rules": {
    "typescript/no-floating-promises": "error",
    "typescript/no-misused-promises": "error",
    "typescript/no-unsafe-assignment": "warn",
    "typescript/no-unsafe-member-access": "warn",
    "typescript/no-unsafe-call": "warn",
    "typescript/no-unsafe-argument": "error",
    "typescript/no-unsafe-return": "warn",
    "typescript/unbound-method": "error"
  }
}
~~~

Biome consumer trial

~~~json
{
  "$schema": "https://biomejs.dev/schemas/2.6.11/schema.json",
  "extends": [
    "@nivalis/biome-config"
  ],
  "linter": {
    "rules": {
      "style": {
        "noRestrictedImports": {
          "level": "error",
          "options": {
            "patterns": [
              {
                "group": [
                  "./**",
                  "../**"
                ],
                "message": "Import with the @/ alias instead of a relative path."
              }
            ]
          }
        }
      },
      "nursery": {
        "noUnsafeMemberAccess": "warn",
        "noUnsafeReturn": "warn",
        "useReactCompiler": "warn",
        "noTailwindConflictingClasses": "warn"
      },
      "security": {
        "useIframeSandbox": "warn"
      }
    }
  }
}
~~~

Probe

~~~tsx
/** @param wrong - The input. */
export function read(input: string): string {
  const data = JSON.parse(input);
  return data.name.trim();
}
export const matcher = /^(a+)+$/;
export const Widget = () => <div className='p-2 p-4 p-4' />;
export const pick = (x: boolean) => x ? 'same' : 'same';
export const delay = () => {
  Promise.resolve('lost');
};
export const unsafe = (raw: string) => read(JSON.parse(raw));
export const unbound = new Map().get;
export const Alert = () => <iframe title='Example' src='/embed' />;
export const Clock = () => <div>{Date.now()}</div>;
export const other = (items: number[]) => items.sort();
export const odd = /[aab]/;
~~~

Per-command wall times in milliseconds. Each line is a separate batch.

~~~text
check [82, 92, 57, 55, 51, 55, 53, 50, 48]
formatAssist [64, 60, 68, 68, 51, 50, 50, 51, 46]
native [260, 176, 260, 223, 141, 126, 137, 136, 157]
regexp [474, 352, 430, 336, 324, 279, 280, 280, 270]
jsdoc [654, 446, 370, 332, 341, 253, 268, 259, 272]
sonarjs [796, 647, 811, 492, 565, 585, 526, 424, 444]
better-tailwindcss [720, 460, 689, 403, 503, 590, 354, 353, 393]
all [1208, 1561, 1210, 1053, 1007, 1188, 809, 971, 848]
biome [58, 76, 58, 61, 51, 58, 50, 54, 46]

check [77, 61, 50, 65, 60, 47, 48, 48, 48]
formatAssist [65, 51, 47, 65, 58, 48, 45, 44, 45]
native [153, 137, 196, 168, 134, 126, 121, 117, 127]
regexp [366, 339, 382, 298, 296, 265, 260, 274, 292]
jsdoc [328, 278, 332, 283, 442, 236, 268, 242, 258]
sonarjs [462, 477, 528, 506, 592, 457, 423, 447, 415]
better-tailwindcss [382, 408, 472, 418, 422, 393, 341, 349, 352]
all [975, 1034, 935, 1166, 891, 827, 825, 805, 830]
biome [50, 65, 49, 62, 62, 47, 47, 46, 49]

trial [49, 54, 67, 52, 60, 54, 52, 55, 59]
single [725, 776, 869, 804, 791, 776, 811, 813, 837]
parallel [840, 871, 933, 854, 871, 965, 918, 924, 925]
current [48, 50, 72, 85, 54, 50, 56, 51, 51]

~~~

</details>

## What each tool would cover

| Tool | Relevance to this configuration |
| --- | --- |
| Biome | The [benchmark workspace](https://github.com/nivalis-studio/biome-config/blob/75556571b4c62499a5a3b5592f0cfa0e8b113173/pnpm-workspace.yaml) pinned 2.6.11. The [current preset](../package.json) requires at least 2.6.12. The [npm registry](https://registry.npmjs.org/@biomejs%2fbiome/2.6.12) also lists 2.6.12. Include [callers on 2.4.10](../AGENTS.md) when validating shared changes. |
| [Oxlint 1.100.0](https://registry.npmjs.org/oxlint/1.100.0) | Enable the [React and Next.js plugins](https://oxc.rs/docs/guide/usage/linter/plugins.html) explicitly. Record the [typed backend](https://oxc.rs/docs/guide/usage/linter/type-aware.html) because installing `tsrs` selects it over `tsgolint`. Type-error reporting is a separate option scoped to linted files. Budget separately for formatting with Biome or [Oxfmt](https://oxc.rs/docs/guide/usage/formatter.html) and verify assist output. |
| [ESLint 10.17.0](https://registry.npmjs.org/eslint/10.17.0) and [typescript-eslint 8.79.0](https://registry.npmjs.org/typescript-eslint/8.79.0) | Compare framework diagnostics against [Next.js Core Web Vitals](https://nextjs.org/docs/app/api-reference/config/eslint) and typed diagnostics against [typescript-eslint with project service](https://typescript-eslint.io/getting-started/typed-linting/). Record [worker settings](https://eslint.org/docs/latest/use/command-line-interface#--concurrency) since multithreading defaults to off. |
| Other options | [Deno lint](https://docs.deno.com/runtime/reference/cli/lint/) accepts TSX and offers recommended and Fresh rule sets. Prioritize a Next.js-specific comparison here. For unused files, exports or dependencies, evaluate [Knip](https://knip.dev/overview/getting-started) separately. |

## What Oxc measured

These are vendor results. Each row compares only the listed pair. The two VS Code runs even give different Oxlint baselines because the [script changes rules between runs](https://github.com/oxc-project/bench-linter/blob/069f74ea4169d445c81b875e3947b3bc4c041854/bench-vscode/bench.sh).

| Workload | Reported mean wall time | Interpretation |
| --- | --- | --- |
| [VS Code, M2 Max, one rule](https://github.com/oxc-project/bench-linter/blob/069f74ea4169d445c81b875e3947b3bc4c041854/README.md#L23-L44) | Oxlint 138.6 ms vs Biome 377.2 ms | Only `no-debugger`. The 2.72× ratio covers neither formatting nor promise handling. |
| [VS Code, M2 Max, multiple rules](https://github.com/oxc-project/bench-linter/blob/069f74ea4169d445c81b875e3947b3bc4c041854/README.md#L87-L114) | Oxlint 499.6 ms vs ESLint v9 31.025 s | Single-threaded Oxlint took 1.824 s. The 62.10× result uses the parallel Oxlint run. Dividing by 2.72 would give an invalid Biome estimate. |
| [Sentry, M2 Max, typed rules](https://github.com/oxc-project/bench-linter/blob/069f74ea4169d445c81b875e3947b3bc4c041854/README.md#L195-L230) | Oxlint 4.448 s vs ESLint with typescript-eslint 55.070 s | The [Oxlint](https://github.com/oxc-project/bench-linter/blob/069f74ea4169d445c81b875e3947b3bc4c041854/bench-sentry/.oxlintrc.json) and [ESLint](https://github.com/oxc-project/bench-linter/blob/069f74ea4169d445c81b875e3947b3bc4c041854/bench-sentry/eslint.config.mjs) configurations list eight typed rules. Both omit the two promise checks above. |

The [December 2025 lockfile](https://github.com/oxc-project/bench-linter/blob/069f74ea4169d445c81b875e3947b3bc4c041854/pnpm-lock.yaml#L9-L31) resolves Biome 2.3.8, Oxlint 1.31.0, ESLint 9.39.1, typescript-eslint 8.48.0 and oxlint-tsgolint 0.8.3. The logs do not establish the binary versions for every historical run. The [VS Code](https://github.com/oxc-project/bench-linter/blob/069f74ea4169d445c81b875e3947b3bc4c041854/bench-vscode/bench.sh) and [Sentry](https://github.com/oxc-project/bench-linter/blob/069f74ea4169d445c81b875e3947b3bc4c041854/bench-sentry/bench.sh) scripts warm up once and ignore nonzero exits. Verify processed files and diagnostics before inferring equivalent work.

Two later Oxc studies change the comparison again.

- [July 2026](https://oxc.rs/blog/2026-07-22-type-aware-linting-stable) reports 12–18× for `tsgolint` versus ESLint with typescript-eslint across four repositories on a 12-core M4 Pro. The [suite](https://github.com/oxc-project/tsgolint/tree/main/benchmarks) restricts ESLint to rules implemented in `tsgolint` and adjusts TypeORM and Vue project settings for both tools.
- [November 2026](https://oxc.rs/blog/2026-11-17-faster-type-aware-linting-with-tsrs#performance) reports **up to** 5× for `tsrs` versus `tsgolint` 7.0.2007 for typed linting. Its 7× maximum includes type checking. Neither study times Biome.

For a migration decision, use the same consumer commit, file list, CPU allocation and TypeScript projects. Compare findings on known React, Next.js and promise mistakes first. Then measure repeated cold and warm runs, peak memory and the complete CI command sequence including formatting, assists and project type checking. Keep the results separate from a matched subset of lint rules.

## Local check on the Nivalis template

**First-party measurements, 30 December 2026.** On this Mac (Apple M4 Pro, macOS arm64, Node 26.15.0) the median difference between Biome and Oxlint was 3 ms on the 21-file template. Both completed well ahead of ESLint in this narrow test. The larger run had enough variation that I would avoid ranking the two faster tools by these medians.

| CLI | 21 files, median [min–max] | 2,100 files, median [min–max] |
| --- | ---: | ---: |
| Biome 2.6.11 | 39 [36–46] ms | 140 [83–242] ms |
| Oxlint 1.100.0 | 36 [34–37] ms | 129 [76–204] ms |
| ESLint 10.17.0 | 217 [207–235] ms | 1,077 [1,002–1,141] ms |

I used the 21 tracked TS, TSX and MJS files from [nextjs-template at 36d36ea](https://github.com/nivalis-studio/nextjs-template/tree/36d36ea7f29f7b9aac01539cb18a5dfbb683ab42), removing the one unused Biome suppression in src/lib/json-ld.tsx to keep output clean. The larger corpus repeats the same directory 100 times. I verified file counts and checked that all three CLIs caught all three seeded violations in a separate probe. These numbers include process startup with warm filesystem caches, default concurrency and no explicit lint cache. They exclude formatting, project type checking and the shared presets. Repetition is a throughput test with little syntax diversity.

<details>
<summary>Reproduction and raw timings in milliseconds</summary>

In a temporary directory, export the files into seed/ with their original paths. Install the CLI versions above plus @typescript-eslint/parser 8.59.3 and TypeScript 5.9.3 as local npm dependencies. Save the three configs and run `node run.mjs`. Each command ran once to warm up, then nine times in rotating order. The harness stops on a nonzero exit. The probe was `function check(){debugger;return {x:1,x:2};throw 1;}`.

`biome.json`

~~~json
{
	"linter": {
		"rules": {
			"preset": "none",
			"suspicious": { "noDebugger": "error", "noDuplicateObjectKeys": "error" },
			"correctness": { "noUnreachable": "error" }
		}
	}
}
~~~

`.oxlintrc.json`

~~~json
{
	"plugins": [],
	"categories": { "correctness": "off" },
	"rules": {
		"no-debugger": "error",
		"no-dupe-keys": "error",
		"no-unreachable": "error"
	}
}
~~~

`eslint.config.mjs`

~~~js
import parser from "@typescript-eslint/parser";
export default [
	{
		files: ["**/*.{tsx,ts,mjs}"],
		languageOptions: { parser },
		rules: {
			"no-debugger": "error",
			"no-dupe-keys": "error",
			"no-unreachable": "error",
		},
	},
];
~~~

`run.mjs`

~~~js
import { cpSync } from "node:fs";
import { execFileSync } from "node:child_process";
for (let i = 0; i < 100; i++) cpSync("seed", "bulk/" + i, { recursive: true });
for (const dir of ["seed", "bulk"]) {
	const commands = [["biome", "lint"], ["oxlint"], ["eslint"]];
	const times = { biome: [], oxlint: [], eslint: [] };
	for (let i = 0; i < 10; i++) {
		for (const [name, ...args] of commands) {
			const t = performance.now();
			execFileSync("./node_modules/.bin/" + name, [...args, dir], {
				stdio: "pipe",
			});
			if (i) times[name].push(Math.round(performance.now() - t));
		}
		commands.push(commands.shift());
	}
	console.log(dir, times);
}
~~~

Recorded times

~~~text
seed {
  biome: [
    36, 41, 39, 40, 37,
    38, 38, 43, 46
  ],
  oxlint: [
    37, 35, 34, 37, 36,
    36, 36, 36, 35
  ],
  eslint: [
    207, 235, 217,
    213, 217, 213,
    208, 232, 224
  ]
}
bulk {
  biome: [
    242, 197, 174, 140,
    143,  87,  83,  86,
     87
  ],
  oxlint: [
    176, 136, 189, 204,
     79,  80, 129,  83,
     76
  ],
  eslint: [
    1120, 1141, 1134,
    1087, 1061, 1077,
    1014, 1002, 1002
  ]
}
~~~

</details>

## Bundled plugin cost

Run from the preset checkout against a trusted Git repository whose root configuration extends `@nivalis/biome-config`. Use paths relative to that repository for a smaller check.

```sh
node scripts/benchmark.mjs ../nextjs-template
ROUNDS=21 ISOLATE=1 node scripts/benchmark.mjs ../nextjs-template src/lib/json-ld.tsx
```

The script uses the consumer's committed HEAD in a temporary worktree and copies the current preset from disk. It preserves nested Biome configurations and does not install application dependencies. This is a timing comparison. Missing dependencies can affect type inference and the number of findings. Confirm that the consumer actually loads the preset before interpreting a zero difference.

One warm-up runs the full preset. Each measured round rotates the starting configuration. All four variants keep native rules enabled. They load no bundled plugins, JavaScript only, all plugins, or GritQL only. `ISOLATE=1` adds a run for each plugin file on its own. Some files export several rules. Timing a plugin alone does not measure the cost of each of its rules. In particular, the spacing plugins share responsibility for reporting gaps, so an isolated run can miss some findings.

The JSON output includes individual samples, wall time including startup and scanning, and the lint time reported by Biome. Use the same CLI and file set for both sides of a comparison. The default seven rounds are useful for a median. With fewer than 20 samples the nearest-rank p95 is the slowest run. Neither metric measures editor latency.

### January 2027 measurements

Before the GritQL change below, we measured two consumer snapshots with Biome 2.6.12 over five rotating rounds on full repositories. The figures below are median milliseconds from Biome's lint timer. The wall time columns include the scanner and process startup using the native binary directly. The reusable script launches the local Biome shim, so expect a small additional startup cost.

| Files | Native | With JS | With GritQL | With both | Native wall | Full wall |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2,373 | 401 | 477 | 524 | 635 | 656 | 927 |
| 7,462 | 2,406 | 2,860 | 3,446 | 4,016 | 3,231 | 4,865 |

For each project, seven alternating runs on one TypeScript test file and ten adjacent TypeScript files gave the following medians. These are CLI lint timings in milliseconds.

| Project size | One file native | One file full | Ten files native | Ten files full |
| ---: | ---: | ---: | ---: | ---: |
| 2,373 | 28 | 30 | 33 | 35 |
| 7,462 | 58 | 63 | 119 | 131 |

The larger repository had 855 fixable spacing diagnostics and no self-assertion findings. A lack of findings does not imply a free check. Machine load varied during the runs. Use these numbers to prioritize investigations and repeat the comparison before attributing a small change to a particular edit.

### Spacing experiment

On the larger snapshot, three additional rounds of isolated plugin runs put the median lint time at 2,064 ms for native rules alone, 2,899 ms with statement spacing, 2,304 ms with readability, 2,256 ms with type safety and 2,162 ms with self-assertions. These short runs varied considerably. They pointed to the spacing rule as the first place to investigate.

The GritQL rule now uses `before` to find the next sibling directly. Previously, for each statement, it searched the entire list by matching text. The existing uniqueness check still protects the edit itself.

For a more focused comparison we disabled the shared native rules and overrides, leaving only the spacing plugin plus consumer-specific settings. This changes which files are checked, so compare only within a row. Five alternating runs gave these median lint times.

| Files | Text search | Direct sibling | Difference |
| ---: | ---: | ---: | ---: |
| 2,582 | 202 ms | 183 ms | −19 ms |
| 8,191 | 1,270 ms | 1,154 ms | −116 ms |

We also compared full diagnostic records against the pre-optimization branch on all 9,835 files. There were no differences. With only the spacing plugin enabled, both versions produced byte-identical edits on copies of all 251 files with spacing fixes, and a second write changed no files.

### Final full-preset check

With direct sibling matching in place, five alternating rounds gave these medians. Wall time exceeded the working targets of 100 ms and 200 ms of overhead. The comparison includes all bundled plugins. It cannot attribute the difference to any single rule.

| Files | Native lint | Full lint | Native wall | Full wall | Extra wall time |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2,373 | 402 ms | 611 ms | 666 ms | 912 ms | 246 ms |
| 7,462 | 2,235 ms | 3,665 ms | 3,114 ms | 4,626 ms | 1,512 ms |

### Can JavaScript handle spacing alone?

Keep the GritQL rewrite on Biome 2.6.12. We tested a JavaScript-only spacing prototype outside the package. The public [runtime types](https://unpkg.com/@biomejs/runtime@2.6.12/plugin.d.ts) expose leading and trailing trivia for reading. Token and node replacements preserve that trivia. There is no operation to insert a newline into it. In CLI probes, the factory rejected both a newline token and a semicolon token with an extra newline in its spelling.

For timing only, a prototype replaced the preceding statement's final token with an identifier containing that token's text and a line break. The resulting source can parse, but a semicolon or closing brace is not an identifier. This relies on the runtime accepting a token of the wrong kind. It is unsuitable for a safe fix.

A single JavaScript rule also broke existing suppressions. The name printed in a diagnostic does not determine the rule that Biome suppresses. A second version used two JavaScript rule exports in the same file, preserving both `statement-spacing` and `paddingBetweenStatements` and the existing file-wide behavior for suppressed gaps. The two exports visit statement lists separately.

With the second version, the 46 packed preset tests passed. Categories, messages, severities and locations matched on 9,835 files. For write checks we copied the 251 files with spacing fixes into isolated folders, retained file extensions and used the shared preset without consumer overrides. Both implementations produced byte-identical output after two passes of `biome check --write`. The second pass changed zero files in both variants. Other lint errors remained in those isolated copies.

Revisit this if Biome exposes a supported whitespace or text-range edit. Verify existing suppressions, CRLF, inline and leading comments, directives, compact code, multiple edits per file and convergence before changing the default.

Median wall times for the compatible prototype, in milliseconds. Full lint used five rotating rounds and the same consumer snapshots as above. Write timings covered only the files with spacing fixes, restoring original input each time. We discarded a warm-up and timed three alternating rounds. Compare variants within each row because machine load varied.

| Operation | Files | Native rules only | Current preset | JS spacing prototype |
| --- | ---: | ---: | ---: | ---: |
| Full lint | 2,373 | 742 | 1,008 | 898 |
| Full lint | 7,462 | 3,577 | 5,514 | 4,400 |
| Check and write | 15 | — | 69 | 100 |
| Check and write | 236 | — | 919 | 1,023 |

The prototype reduced full lint time but remained above both overhead targets. Writing fixes was slower on both subsets. The prototype was discarded.

### Second GritQL pass on Biome 2.6.12

This comparison starts from the direct sibling implementation above. The new pattern checks the next node only when needed and tests the prefix of the gap with `includes` instead of matching the entire remaining text. At module scope it checks `after [...]` before loading the module items. The first import or export follows a directive list, even when that list is empty. This relies on Biome's [previous-node traversal](https://github.com/biomejs/biome/blob/691c06857888c5107cf320e5441cf38f5b6ec0dc/crates/biome_grit_patterns/src/grit_target_node.rs#L393-L400). Recheck the module-start fixtures when upgrading Biome.

| Files | Previous wall median | New wall median | Median paired change |
| ---: | ---: | ---: | ---: |
| 2,582 | 218 ms | 211 ms | −7 ms |
| 8,191 | 1,167 ms | 1,077 ms | −60 ms |

The focused setup used seven alternating pairs on each snapshot with only the spacing plugin, keeping the consumer configuration. The new pattern was faster in all 14 pairs. The median of differences compares runs within each pair and can differ from subtracting two medians.

With the full preset over five pairs the median paired change was +56 ms on 2,373 files and −63 ms on 7,462 files. Both projects had runs in either direction. The focused result did not translate into a consistent full-preset speedup.

Two substantial costs remain. Biome [allocates a string for each fragment of a split](https://github.com/biomejs/biome/blob/691c06857888c5107cf320e5441cf38f5b6ec0dc/crates/biome_grit_patterns/src/grit_built_in_functions.rs#L515-L522) and [rebuilds rewritten source](https://github.com/biomejs/biome/blob/691c06857888c5107cf320e5441cf38f5b6ec0dc/crates/biome_grit_patterns/src/grit_query.rs#L313-L339). Removing the uniqueness check would change how repeated statements are handled. We kept that guard and the 99-statement limit.

In a separate five-pair focused run, aggregate user and system CPU time fell in all ten pairs. Median CPU time went from 2,144 to 2,058 ms on the smaller snapshot and from 12,796 to 12,014 ms on the larger one. CPU time sums work across threads.

Full diagnostic records matched on all 9,835 files. On copies of the 251 affected files, both spacing-only `lint --write` and full-preset `check --write` gave byte-identical results between versions, with zero files changed on the second pass. Other lint errors remained in the isolated full-preset fixtures.

## Native statement spacing experiment

The local `research/statement-spacing` branch is based on [Biome 2.6.12](https://github.com/biomejs/biome/tree/691c06857888c5107cf320e5441cf38f5b6ec0dc). It adds an opt-in JavaScript and TypeScript rule, `lint/nursery/useBlankLineBetweenStatements`. The published CLI does not have this rule. Keep the existing plugins enabled for consumers of the published package.

The native check walks statement lists and module item lists directly. It can edit repeated statements and lists of more than 99 items. Each edit belongs to one diagnostic, so suppressing one gap leaves other edits available. The diagnostic names the boundary, for example a group of variable declarations or a return statement. When splitting a line could change the scope of a directive, the rule reports the gap and withholds the fix. For compact statements it looks up to 128 tokens in each direction for line boundaries. A file with a counted coverage directive receives no automatic spacing edits.

### Comparison

Build the prototype with `cargo rustc --release --locked -p biome_cli --bin biome -- -C lto=thin`. Use the same binary for all three variants of the shared preset on detached consumer worktrees. Retain the consumer overrides and all unrelated plugins.

- **Baseline** removes `statement-spacing.grit` and the spacing rule and helpers in `readability.js`.
- **Native** adds the Rust rule at warning level to the baseline, using the same file patterns as the GritQL plugin.
- **Plugins** uses the full shared preset with its original spacing checks.

For timings, run `biome lint --reporter=json --max-diagnostics=0 .`, discard one warm-up per variant and rotate the starting variant over six rounds. CPU time sums user and system time across threads. Wall time includes process startup and contention from other work on the machine.

| Files | Baseline CPU | Native CPU | Plugin CPU | Median paired wall change vs baseline | Median paired wall change vs plugins |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2,373 | 6,603 ms | 6,689 ms | 8,133 ms | +138 ms | −54 ms |
| 7,462 | 35,357 ms | 35,745 ms | 44,966 ms | +560 ms | −1,219 ms |

The CPU columns are medians. Wall changes use the median of the six within-round differences. Negative values favor the native rule. The native version consumed less CPU than the plugins in all twelve pairs. It finished sooner in four of six rounds on each project. Wall time varied substantially, including a 6.6 s outlier in the smaller project's paired differences. These measurements do not establish a 200 ms wall-time budget on the larger project.

For correctness, collect all diagnostics in separate runs. Across 9,835 files the two implementations identified the same 1,438 gaps. To compare locations, match the end of the previous statement or the start of its attached comment to the next statement, allowing only comments and whitespace between anchors. The smaller project had 170 gaps across 68 files. The larger one had 1,268 across 403 files.

With only the native rule enabled on copies of the 471 affected files, `lint --write` changed all 471 and a second pass changed none. Removing whitespace from the before and after text yielded identical strings. This check alone cannot establish semantic equivalence. The isolated experiment also reported 715 unused suppressions because the unrelated rules were disabled.

### Full preset with automatic fixes

Run `biome check --write` twice on the affected files with each preset, restoring the original files between variants. Keep import organization, JSX attribute sorting and type import fixes enabled. Count only spacing diagnostics in the results below.

| Files | Initial gaps | Remaining with plugins | Remaining with native rule | Files changed on second native pass |
| ---: | ---: | ---: | ---: | ---: |
| 68 | 170 | 103 | 0 | 0 |
| 403 | 1,268 | 413 | 0 | 0 |

All 516 remaining plugin diagnostics came from `paddingBetweenStatements`. The two variants produced different output in 233 files. Removing blank lines made the outputs byte-for-byte identical. Other lint diagnostics remained in both variants.
