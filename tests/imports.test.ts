import { expect, test } from 'bun:test';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createConsumer, pluginLines } from '#tests/consumer';

const { cwd, lint, run } = createConsumer();
const importTemplate = /(?<=```json\n)[^`]*"moment"[^`]*(?=```)/;

test('the default preset rejects relative imports and allows project aliases and packages', () => {
  const findings = lint(
    'imports.ts',
    `import './sibling';
import '../parent';
import '../../shared/module';
import '@/lib/utils';
import '#insights/report';
import 'node:fs';
import 'some-package';
import '.';
import '..';
export * from '..';
import '.hidden';
`,
  );
  const restricted = findings.filter(
    d => d.category === 'lint/style/noRestrictedImports',
  );

  expect(
    restricted.map(d => d.location.start.line).sort((a, b) => a - b),
  ).toEqual([1, 2, 3, 8, 9, 10]);
  expect(new Set(restricted.map(d => d.severity))).toEqual(new Set(['error']));
});

test('warn about packages missing from the nearest manifest, allowing workspace packages, aliases and built-ins', () => {
  const app = join(cwd, 'packages/app');

  mkdirSync(join(app, 'src'), { recursive: true });
  writeFileSync(
    join(cwd, 'package.json'),
    JSON.stringify({ devDependencies: { 'root-only': '1.0.0' } }),
  );
  writeFileSync(
    join(app, 'package.json'),
    JSON.stringify({
      dependencies: { '@acme/ui': 'workspace:*', declared: '1.0.0' },
      devDependencies: { '@types/typed': '1.0.0', 'test-tool': '1.0.0' },
    }),
  );

  const findings = lint(
    'packages/app/src/index.ts',
    `import 'declared';
import 'declared/sub';
import '@acme/ui';
import type { Typed } from 'typed';
import 'test-tool';
import '@/lib/utils';
import '#insights/report';
import 'node:fs';
import 'bun:test';
import 'root-only';
import 'missing';

export type Item = Typed;
`,
  ).filter(d => d.category === 'lint/correctness/noUndeclaredDependencies');

  rmSync(join(cwd, 'package.json'));

  expect(findings.map(d => [d.location.start.line, d.severity])).toEqual([
    [10, 'warning'],
    [11, 'warning'],
  ]);
});

test('consumers can disable the import rule while keeping the other defaults', () => {
  writeFileSync(
    join(cwd, 'relative.json'),
    JSON.stringify({
      extends: ['@nivalis/biome-config'],
      linter: { rules: { style: { noRestrictedImports: 'off' } } },
    }),
  );
  writeFileSync(
    join(cwd, 'relative.ts'),
    "import './sibling';\nexport const data = 1 as unknown as string;\n",
  );

  const findings = run('relative.ts', 'lint', '--config-path=relative.json');

  expect(findings.map(d => d.category)).not.toContain(
    'lint/style/noRestrictedImports',
  );
  expect(pluginLines(findings)).toEqual([2]);
});

test('the README import template adds messages and keeps the relative import rule', () => {
  const [template] =
    readFileSync('README.md', 'utf8').match(importTemplate) ?? [];

  if (!template) {
    throw new Error('README.md has no import template');
  }

  writeFileSync(join(cwd, 'template.json'), template);
  writeFileSync(
    join(cwd, 'template.ts'),
    `import 'moment';
import '@/server/db';
import './sibling';
import '@/lib/utils';
`,
  );

  const findings = run(
    'template.ts',
    'lint',
    '--config-path=template.json',
  ).filter(d => d.category === 'lint/style/noRestrictedImports');

  expect(
    findings.map(d => d.location.start.line).sort((a, b) => a - b),
  ).toEqual([1, 2, 3]);
});

test('reject imports of exports marked private, allowing unmarked ones', () => {
  mkdirSync(join(cwd, 'private/inner'), { recursive: true });
  writeFileSync(
    join(cwd, 'private/inner/store.ts'),
    `/** @private */
export const secret = 'a';
export const open = 'b';
`,
  );

  const findings = lint(
    'private/reader.ts',
    `import { secret } from './inner/store';
import { open } from './inner/store';

export const all = [secret, open];
`,
  ).filter(d => d.category === 'lint/correctness/noPrivateImports');

  expect(findings.map(d => [d.location.start.line, d.severity])).toEqual([
    [1, 'error'],
  ]);
});
