// Records one CI run: what Biome reported, and where the code works around it.
// Run from the repo being checked: node collect.mjs <output.json>
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

// Off in the shared config, but maybe worth turning on. Report only, never fails CI.
const CANDIDATES = [
  'complexity/noImportantStyles',
  'correctness/noUndeclaredDependencies',
  'correctness/noUnresolvedImports',
  'correctness/useUniqueElementIds',
  'nursery/noDuplicateExports',
  'nursery/noTailwindLegacyImportant',
  'performance/noReExportAll',
  'style/noProcessEnv',
  'style/useConsistentCurlyBraces',
  'style/useExplicitLengthCheck',
  'suspicious/noUnnecessaryConditions',
];

const CONFIG_PACKAGE = 'node_modules/@nivalis/biome-config/package.json';
const NOT_RULES = new Set(['all', 'preset', 'recommended']);
const SUPPRESSION = /biome-ignore(?:-all|-start)?\s+([^:]+):(.*)/;
const COMMENT_END = /\s*(?:\*\/\}?|-->)\s*$/;
const SPACES = /\s+/;
const RULE_VALUE = /\(.*\)$/;
const PULL_REQUEST_REF = /^refs\/pull\/(\d+)\//;
// Strings are matched first, so a `//` or a comma inside one is kept.
const JSON_COMMENTS = /("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g;
const JSON_TRAILING_COMMAS = /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g;
const MAX_OUTPUT_BYTES = 268_435_456;

const run = (command, args) =>
  spawnSync(command, args, { encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES })
    .stdout ?? '';

const runBiome = (...args) =>
  run('biome', [...args, '--max-diagnostics=none', '--reporter=json', '.']);

const toRule = category => category.replace('lint/', '');

const readDiagnostics = output =>
  JSON.parse(output).diagnostics.map(
    ({ advices, category, location, severity }) => ({
      line: location?.start?.line ?? 0,
      path: location?.path ?? '',
      rule: toRule(category ?? 'unknown'),
      safeFix:
        advices?.some(({ text }) => text?.startsWith('Safe fix')) ?? false,
      severity,
    }),
  );

const findSuppressions = () =>
  run('git', ['grep', '-nIz', 'biome-ignore', '--', ':!*.md', ':!*.mdx'])
    .split('\n')
    .flatMap(match => {
      const [path, line, text = ''] = match.split('\0');
      const [, categories, reason] = SUPPRESSION.exec(text) ?? [];

      return (categories?.trim().split(SPACES) ?? []).map(category => ({
        line: Number(line),
        path,
        reason: reason.replace(COMMENT_END, '').trim(),
        rule: toRule(category.replace(RULE_VALUE, '')),
      }));
    });

const parseJsonc = text =>
  JSON.parse(
    text.replace(JSON_COMMENTS, '$1').replace(JSON_TRAILING_COMMAS, '$1'),
  );

const listRuleLevels = (linter, scope) =>
  Object.entries(linter?.rules ?? {}).flatMap(([group, rules]) =>
    Object.entries(typeof rules === 'object' ? rules : {})
      .filter(([name]) => !NOT_RULES.has(name))
      .map(([name, value]) => ({
        level: value.level ?? value,
        rule: `${group}/${name}`,
        scope,
      })),
  );

const findOverrides = () =>
  run('git', ['ls-files', '-z', '--', '*biome.json', '*biome.jsonc'])
    .split('\0')
    .filter(Boolean)
    .flatMap(path => {
      const config = parseJsonc(readFileSync(path, 'utf8'));

      return [
        ...listRuleLevels(config.linter, 'all files'),
        ...(config.overrides ?? []).flatMap(({ includes, linter }) =>
          listRuleLevels(linter, includes?.join(', ') ?? 'all files'),
        ),
      ];
    });

// One run per rule: a rule this Biome version doesn't know would fail all the others.
const tryCandidates = () =>
  CANDIDATES.flatMap(rule => {
    const output = runBiome('lint', `--only=${rule}`);

    if (!output.startsWith('{')) {
      return [];
    }

    const hits = readDiagnostics(output).filter(
      diagnostic => diagnostic.rule === rule,
    );

    return [
      {
        files: new Set(hits.map(({ path }) => path)).size,
        hits: hits.length,
        rule,
      },
    ];
  });

const { env } = process;
const record = {
  schemaVersion: 2,
  createdAt: new Date().toISOString(),
  repo: env.GITHUB_REPOSITORY,
  ref: env.GITHUB_REF,
  pullRequest: PULL_REQUEST_REF.exec(env.GITHUB_REF ?? '')?.[1] ?? null,
  sha: env.GITHUB_SHA,
  runId: env.GITHUB_RUN_ID,
  biomeVersion: run('biome', ['--version']).replace('Version:', '').trim(),
  configVersion: existsSync(CONFIG_PACKAGE)
    ? JSON.parse(readFileSync(CONFIG_PACKAGE, 'utf8')).version
    : null,
  diagnostics: readDiagnostics(runBiome('check')),
  suppressions: findSuppressions(),
  overrides: findOverrides(),
  candidates: tryCandidates(),
};

writeFileSync(process.argv[2], JSON.stringify(record));
