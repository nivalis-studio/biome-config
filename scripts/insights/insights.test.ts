import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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

test('collect records diagnostics, suppressions, overrides and candidates', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'insights-'));
  const run = (command, ...args) =>
    spawnSync(command, args, {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_REF: 'refs/pull/7/merge',
        PATH: `${resolve('node_modules/.bin')}:${process.env.PATH}`,
      },
    });

  writeFileSync(
    join(cwd, 'biome.jsonc'),
    `{
      // "off" in a comment is not an override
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
`,
  );
  run('git', 'init', '-q');
  run('git', 'add', '.');
  const { stderr } = run(
    'node',
    resolve('scripts/insights/collect.mjs'),
    'out.json',
  );

  expect(stderr).toBe('');

  const result = JSON.parse(readFileSync(join(cwd, 'out.json'), 'utf8'));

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
