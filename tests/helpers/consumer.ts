import { afterAll, beforeAll, expect } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const invalidFixture = /^(?:parse|configuration|internal)(?:\/|$)/;
const biome = resolve('node_modules/.bin/biome');

export type Diagnostic = {
  category: string;
  location: { start: { line: number } };
  message: string;
  severity: string;
};

export const pluginRules = [
  'complexLoopSource',
  'explainSuppressions',
  'nestedTransformations',
  'no-self-assertion',
  'noDoubleAssertion',
  'noPlaceholderImplementation',
  'noSilentCatch',
  'paddingBetweenStatements',
  'redundantForwarding',
  'statement-spacing',
].map(name => `lint/plugin/${name}`);

export const ruleOf = ({ message }: Diagnostic) => message.split(': ')[0];

export const pluginLines = (diagnostics: Array<Diagnostic>) =>
  diagnostics
    .filter(d => d.category === 'plugin')
    .map(d => d.location.start.line)
    .sort((a, b) => a - b);

// Share the immutable package bytes, never a consumer's writable files.
let archive: Buffer | undefined;

const pack = (cwd: string) => {
  const filename = execFileSync(
    'npm',
    ['pack', '--silent', '--ignore-scripts', '--pack-destination', cwd],
    { encoding: 'utf8' },
  ).trim();

  const path = join(cwd, filename);
  const bytes = readFileSync(path);

  rmSync(path);

  return bytes;
};

export const createConsumer = () => {
  const cwd = mkdtempSync(join(tmpdir(), 'nivalis-consumer-'));

  beforeAll(() => {
    // Test the npm file list and package-relative plugin resolution together.
    archive ??= pack(cwd);
    const destination = join(cwd, 'node_modules/@nivalis/biome-config');

    mkdirSync(destination, { recursive: true });
    execFileSync(
      'tar',
      ['-xzf', '-', '--strip-components=1', '-C', destination],
      { input: archive },
    );
    execFileSync('git', ['init', '-q'], { cwd });
    writeFileSync(
      join(cwd, 'biome.json'),
      JSON.stringify({
        extends: ['@nivalis/biome-config'],
      }),
    );
  }, 30_000);

  afterAll(() => rmSync(cwd, { force: true, recursive: true }));

  const run = (file: string, ...args: Array<string>) => {
    const result = spawnSync(
      biome,
      [...args, '--reporter=json', '--max-diagnostics=none', file],
      { cwd, encoding: 'utf8', timeout: 5000 },
    );

    if (result.error) {
      throw result.error;
    }

    if (!result.stdout) {
      throw new Error(result.stderr);
    }

    const report: {
      diagnostics: Array<Diagnostic>;
      summary: { errors: number; diagnosticsNotPrinted: number };
    } = JSON.parse(result.stdout);

    // Lint errors are expected in fixtures. Failed invocations and skipped
    // diagnostics must never turn a negative test green.
    expect(result.status, result.stderr).toBe(report.summary.errors ? 1 : 0);
    expect(report.summary.diagnosticsNotPrinted).toBe(0);
    expect(
      report.diagnostics.filter(d => invalidFixture.test(d.category)),
    ).toEqual([]);

    const plugins = report.diagnostics.filter(d => d.category === 'plugin');

    expect(plugins.filter(d => d.severity !== 'warning')).toEqual([]);
    expect(pluginRules).toEqual(expect.arrayContaining(plugins.map(ruleOf)));

    return report.diagnostics;
  };

  const lint = (file: string, source: string) => {
    writeFileSync(join(cwd, file), source);

    return run(file, 'lint');
  };

  return { cwd, lint, run };
};
