import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildReport } from '#insights/report';

const NOW = Date.parse('2026-12-28T00:00:00Z');
const DAY = 86_400_000;

const record = (repo, daysAgo, data) => ({
  biomeVersion: '2.6.11',
  candidates: [],
  configVersion: '2.6.11',
  createdAt: new Date(NOW - daysAgo * DAY).toISOString(),
  diagnostics: [],
  ref: 'refs/heads/main',
  overrides: [],
  pullRequest: null,
  repo,
  suppressions: [],
  ...data,
});
const hit = rule => ({ line: 1, path: 'a.ts', rule, severity: 'warning' });
const rowOf = (report, rule) =>
  report.split('\n').find(line => line.startsWith(`| ${rule} |`));

const fixture = () => {
  const cwd = mkdtempSync(join(tmpdir(), 'insights-'));
  const run = (command, ...args) =>
    spawnSync(command, args, {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_REF: 'refs/pull/7/merge',
        PATH: `${cwd}:${resolve('node_modules/.bin')}:${process.env.PATH}`,
      },
    });

  run('git', 'init', '-q');

  return {
    cwd,
    collect: () => {
      run('git', 'add', '.');

      return run('node', resolve('scripts/insights/collect.mjs'), 'out.json');
    },
    cleanup: () => rmSync(cwd, { recursive: true, force: true }),
  };
};

test('collect records diagnostics, suppressions, overrides and candidates', () => {
  const { cwd, collect, cleanup } = fixture();

  copyFileSync('plugins/no-self-assertion.grit', join(cwd, 'example.grit'));
  writeFileSync(
    join(cwd, 'biome.jsonc'),
    `{
      // "off" in a comment is not an override
      "plugins": ["./example.grit"],
      "$schema": "https://biomejs.dev/schemas/2.6.11/schema.json",
      "linter": { "rules": { "preset": "recommended", "style": { "noEnum": "off", }, } },
      "overrides": [{ "includes": ["*.test.ts"], "linter": { "rules": {
        "suspicious": { "noConsole": { "level": "warn", "options": {} } } } } }],
    }`,
  );
  writeFileSync(
    join(cwd, 'a.ts'),
    `/* biome-ignore-all lint/style/useConst lint/style/noVar: two: rules */
// biome-ignore lint/correctness/useExhaustiveDependencies(foo): on purpose
debugger;
export const key = process.env.KEY;
expect(key).toBe(key);
`,
  );
  const { stderr } = collect();

  expect(stderr).toBe('');

  const result = JSON.parse(readFileSync(join(cwd, 'out.json'), 'utf8'));

  cleanup();
  const { candidates } = result;
  const rules = candidates.map(({ rule }) => rule);

  expect(rules).not.toContain('correctness/noUndeclaredDependencies');
  expect(rules).not.toContain('style/useExplicitLengthCheck');
  expect(result).toEqual(
    expect.objectContaining({
      pullRequest: '7',
      configVersion: null,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({
          line: 3,
          path: 'a.ts',
          rule: 'suspicious/noDebugger',
        }),
        expect.objectContaining({ rule: 'plugin/no-self-assertion' }),
      ]),
      suppressions: [
        { line: 1, path: 'a.ts', reason: 'two: rules', rule: 'style/useConst' },
        { line: 1, path: 'a.ts', reason: 'two: rules', rule: 'style/noVar' },
        {
          line: 2,
          path: 'a.ts',
          reason: 'on purpose',
          rule: 'correctness/useExhaustiveDependencies',
        },
      ],
      overrides: [
        { level: 'off', rule: 'style/noEnum', scope: 'all files' },
        { level: 'warn', rule: 'suspicious/noConsole', scope: '*.test.ts' },
      ],
      candidates: expect.arrayContaining([
        { files: 1, hits: 1, rule: 'style/noProcessEnv' },
      ]),
    }),
  );
}, 30_000);

test('collect distinguishes unmeasured candidates from zero hits', () => {
  const { cwd, collect, cleanup } = fixture();
  const output = join(cwd, 'out.json');
  const empty =
    '{"diagnostics":[],"summary":{"errors":0,"warnings":0,"infos":0,"diagnosticsNotPrinted":0}}';

  writeFileSync(
    join(cwd, 'biome'),
    `#!/bin/sh
case "$1" in
  --version) echo 'Version: 2.4.10'; exit 0 ;;
  check) echo '${empty}'; exit 0 ;;
esac
case "$2" in
  --only=nursery/noDuplicateExports) echo 'unknown rule' >&2; exit 1 ;;
  --only=style/noProcessEnv) echo '${empty}'; exit 2 ;;
  --only=style/useConsistentCurlyBraces) echo '{"diagnostics":[]}' ;;
  *) echo '${empty}' ;;
esac
`,
    { mode: 0o755 },
  );
  const { status, stderr } = collect();

  expect(status).toBe(0);
  expect(stderr).toContain('unknown rule');
  expect(stderr).toContain('Skipping style/noProcessEnv');
  expect(stderr).toContain('Skipping style/useConsistentCurlyBraces');
  const { candidates, diagnostics } = JSON.parse(readFileSync(output, 'utf8'));

  expect(diagnostics).toEqual([]);
  expect(candidates).toContainEqual({
    rule: 'complexity/noImportantStyles',
    files: 0,
    hits: 0,
  });

  for (const rule of [
    'nursery/noDuplicateExports',
    'style/noProcessEnv',
    'style/useConsistentCurlyBraces',
  ]) {
    expect(candidates).not.toContainEqual(expect.objectContaining({ rule }));
  }

  cleanup();
});

test('collect writes no artifact for a truncated check', () => {
  const { cwd, collect, cleanup } = fixture();

  writeFileSync(
    join(cwd, 'biome'),
    `#!/bin/sh
echo '{"diagnostics":[],"summary":{"errors":1,"warnings":0,"infos":0,"diagnosticsNotPrinted":1}}'
exit 0
`,
    { mode: 0o755 },
  );

  expect(collect().status).not.toBe(0);
  expect(existsSync(join(cwd, 'out.json'))).toBe(false);
  cleanup();
});

test('report hides candidates enabled since an older run', () => {
  const candidates = ['g/enabled', 'g/off', 'g/unknown'].map(rule => ({
    rule,
    hits: 0,
    files: 0,
  }));
  const report = buildReport(
    [record('o/a', 1, { candidates })],
    { g: { enabled: { level: 'warn' }, off: 'off' } },
    NOW,
  );

  expect(rowOf(report, 'g/enabled')).toBeUndefined();
  expect(rowOf(report, 'g/off')).toContain('| 0 | 0 | 1 |');
  expect(rowOf(report, 'g/unknown')).toContain('| 0 | 0 | 1 |');
});

test('report suggests what to do with each rule', () => {
  const ignored = { line: 1, path: 'a.ts', reason: '.', rule: 'g/ignored' };
  const off = { level: 'off', rule: 'g/overridden', scope: 'all files' };
  const done = { ...off, rule: 'g/shared' };
  const report = buildReport(
    [
      record('o/a', 40, { diagnostics: [hit('g/old'), hit('g/gone')] }),
      record('o/a', 1, {
        diagnostics: [hit('g/old'), hit('g/new')],
        overrides: [off, done],
        suppressions: [ignored, ignored],
      }),
      record('o/b', 1, { overrides: [off, done], suppressions: [ignored] }),
      record('o/a', 2, {
        diagnostics: [hit('g/caught'), hit('g/unfixed')],
        ref: 'refs/pull/7/merge',
        pullRequest: '7',
      }),
      record('o/a', 1, {
        diagnostics: [hit('g/unfixed')],
        ref: 'refs/pull/7/merge',
        pullRequest: '7',
      }),
    ],
    { g: { shared: { level: 'off' } } },
    NOW,
  );

  expect(rowOf(report, 'g/overridden')).toContain('2 repos override it');
  expect(rowOf(report, 'g/shared')).toBeUndefined();
  expect(rowOf(report, 'g/ignored')).toContain('often ignored');
  expect(rowOf(report, 'g/old')).toContain('open for 4+ weeks');
  expect(rowOf(report, 'g/caught')).toContain('Keep it');
  expect(rowOf(report, 'g/unfixed')).toContain('| g/unfixed |  | 0 |');
  expect(rowOf(report, 'g/new')).toContain('| g/new |  | 1 |');
  expect(rowOf(report, 'g/gone')).toBeUndefined();
});

test('trend counts the last run of each week, not every run', () => {
  const report = buildReport(
    [
      record('o/a', 9, { diagnostics: [hit('g/x'), hit('g/x')] }),
      record('o/a', 8, { diagnostics: [hit('g/x')] }),
      record('o/a', 0, {}),
    ],
    { g: { shared: { level: 'off' } } },
    NOW,
  );

  expect(rowOf(report, 'o/a')).toBe(
    '| o/a | 2.6.11 | 2.6.11 |  |  |  |  | 1 | 0 |',
  );
});
