import { afterAll, beforeAll, expect, test } from 'bun:test';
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

const cwd = mkdtempSync(join(tmpdir(), 'nivalis-consumer-'));
const biome = resolve('node_modules/.bin/biome');
const importTemplate = /(?<=```json\n)[^`]*"moment"[^`]*(?=```)/;

beforeAll(() => {
  // Test the npm file list and package-relative plugin resolution together.
  const archive = execFileSync(
    'npm',
    ['pack', '--silent', '--ignore-scripts', '--pack-destination', cwd],
    { encoding: 'utf8' },
  ).trim();
  const destination = join(cwd, 'node_modules/@nivalis/biome-config');

  mkdirSync(destination, { recursive: true });
  execFileSync('tar', [
    '-xzf',
    join(cwd, archive),
    '--strip-components=1',
    '-C',
    destination,
  ]);
  execFileSync('git', ['init', '-q'], { cwd });
  writeFileSync(
    join(cwd, 'biome.json'),
    JSON.stringify({
      extends: ['@nivalis/biome-config'],
    }),
  );
}, 30_000);

afterAll(() => rmSync(cwd, { force: true, recursive: true }));

type Diagnostic = {
  category: string;
  location: { start: { line: number } };
  message: string;
  severity: string;
};

const pluginRules = [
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

const ruleOf = ({ message }: Diagnostic) => message.split(': ')[0];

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

  const report: { diagnostics: Array<Diagnostic> } = JSON.parse(result.stdout);

  const pluginErrors = report.diagnostics.filter(
    d => d.category === 'plugin' && d.severity !== 'warning',
  );

  expect(pluginErrors).toEqual([]);

  const named = report.diagnostics.filter(d => d.category === 'plugin');

  expect(pluginRules).toEqual(expect.arrayContaining(named.map(ruleOf)));

  return report.diagnostics;
};

const lint = (file: string, source: string) => {
  writeFileSync(join(cwd, file), source);

  return run(file, 'lint');
};

const pluginLines = (diagnostics: Array<Diagnostic>) =>
  diagnostics
    .filter(d => d.category === 'plugin')
    .map(d => d.location.start.line)
    .sort((a, b) => a - b);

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

// Biome 2.6.12 can apply this fix with stale types after another fix in the same file.
test('report a nullish fallback without letting --write change the operator', () => {
  const source = `declare const list: Array<string> | undefined;

export const items = list || [];
`;
  const isNullish = (d: Diagnostic) =>
    d.category === 'lint/nursery/useNullishCoalescing';

  expect(lint('nullish.ts', source).filter(isNullish)).toHaveLength(1);
  expect(run('nullish.ts', 'check', '--write').filter(isNullish)).toHaveLength(
    1,
  );
  expect(readFileSync(join(cwd, 'nullish.ts'), 'utf8')).toContain('list || []');
});

test('warn about empty object fallbacks in object spreads, allowing array fallbacks and real defaults', () => {
  const findings = lint(
    'spread-fallback.ts',
    `export const merge = (
  options?: { verbose?: boolean },
  items?: Array<number>,
) => ({
  nullish: { ...(options ?? {}) },
  falsy: { ...(options || {}) },
  plain: { ...options },
  defaults: { ...(options ?? { verbose: true }) },
  list: [...(items ?? [])],
});
`,
  ).filter(d => d.category === 'lint/nursery/noUselessFallbackInSpread');

  expect(findings.map(d => d.location.start.line)).toEqual([5, 6]);
  expect(new Set(findings.map(d => d.severity))).toEqual(new Set(['warning']));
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

test('keep declarations together and comments attached to the following statement', () => {
  const source = `'use client';
import { read } from 'store';

export function load() {
  const key = read();
  const value = read(key);
  if (!value) {
    return null;
  }
  read(value);
  // Preserve the original value.
  return value;
}
`;
  const findings = lint('dense.ts', source);

  expect(pluginLines(findings)).toEqual([2, 6, 7, 10]);

  const spaced = source
    .replace('import', '\nimport')
    .replace('  if', '\n  if')
    .replace('  read(value)', '\n  read(value)')
    .replace('  //', '\n  //');

  expect(pluginLines(lint('spaced.ts', spaced))).toEqual([]);
  run('spaced.ts', 'check', '--write');
  expect(pluginLines(run('spaced.ts', 'lint'))).toEqual([]);
});

test('separate blocks and declaration groups without changing operators', () => {
  const file = 'groups.ts';
  const expected = `export function visit(values: string[]) {
  let count = 0;
  const total = values.length;

  for (const value of values) {
    count += 1;

    if (value) {
      record(value);
    }

    count -= 1;
    update(count);
  }

  const result = total + count;
  const label = String(result);

  save(label);

  return result;
}
`;
  const source = expected.replaceAll('\n\n', '\n');

  expect(pluginLines(lint(file, source))).toHaveLength(6);
  run(file, 'lint', '--write');
  expect(readFileSync(join(cwd, file), 'utf8')).toBe(expected);
  run(file, 'lint', '--write');
  expect(readFileSync(join(cwd, file), 'utf8')).toBe(expected);
  expect(pluginLines(run(file, 'lint'))).toEqual([]);
});

test('a multiline declaration keeps template content and the following loop intact', () => {
  const file = 'template.ts';
  const source = `export function visit() {
  const message = \`first
if (ok) {
  return fake;
}
last\`;
  while (pending()) {
    send(message);
    break;
  }
}
`;
  const expected = source
    .replace('  while', '\n  while')
    .replace('    break', '\n    break');

  expect(pluginLines(lint(file, source))).toHaveLength(2);
  run(file, 'lint', '--write');
  expect(readFileSync(join(cwd, file), 'utf8')).toBe(expected);
});

test('space module statements and switch cases, keeping exported declarations together', () => {
  const file = 'module.ts';
  const expected = `import { read } from 'store';
const first = read(1);
export const second = read(2);

type Row = string;
send(first);

if (second) {
  send(second);
}

export function load(row: Row) {
  switch (row) {
    case 'a':
      send(row);

      break;
    default: {
      send(first, row);
    }
  }
}

send(load);
`;
  const source = expected.replaceAll('\n\n', '\n');

  expect(pluginLines(lint(file, source))).toHaveLength(5);
  run(file, 'lint', '--write');
  expect(readFileSync(join(cwd, file), 'utf8')).toBe(expected);
  expect(pluginLines(run(file, 'lint'))).toEqual([]);

  // Without a leading import or export, the gap is reported but not edited.
  const script = 'const first = read(1);\nsend(first);\n';

  expect(pluginLines(lint(file, script))).toEqual([2]);
  run(file, 'lint', '--write');
  expect(readFileSync(join(cwd, file), 'utf8')).toBe(script);
});

test('warn without rewriting repeated statements or trailing comments', () => {
  const file = 'ambiguous.ts';
  const source = `export function visit() {
  check();
  check();
  if (ready) {
    run();
  } // Keep the summary outside the condition.
  summarize();
}
`;

  expect(pluginLines(lint(file, source))).toEqual([4, 7]);
  run(file, 'lint', '--write');
  expect(readFileSync(join(cwd, file), 'utf8')).toBe(source);
});

test('bound sibling searches in large bodies and retain the warning', () => {
  const file = 'large.ts';
  const calls = Array.from(
    { length: 99 },
    (_, index) => `  processItem(${index});`,
  );
  const source = `export function visit() {
${calls.join('\n')}
  return result;
}
`;

  expect(pluginLines(lint(file, source))).toEqual([101]);
  run(file, 'lint', '--write');
  expect(readFileSync(join(cwd, file), 'utf8')).toBe(source);
});

test('write inserts one blank line before nested final returns and converges', () => {
  const file = 'nested.ts';
  const source = `export function make() {
  const key = read();
  return () => {
    const value = lookup(key);
    return {
      value,
    };
  };
}
`;
  const expected = source.replaceAll(/^( +)return/gm, '\n$1return');

  expect(pluginLines(lint(file, source))).toHaveLength(2);

  for (const command of ['check', 'lint']) {
    writeFileSync(join(cwd, file), source);
    run(file, command, '--write');
    expect(readFileSync(join(cwd, file), 'utf8')).toBe(expected);
    expect(pluginLines(run(file, 'lint'))).toEqual([]);
    run(file, command, '--write');
    expect(readFileSync(join(cwd, file), 'utf8')).toBe(expected);
  }
});

test('a suppressed gap stays as written and the other gaps in the file stay reported', () => {
  const statements = [
    '  const a = read(1);',
    '  if (a) {',
    '    read(a);',
    '  }',
    '  const b = read(2);',
    '  read(b);',
  ];
  const other = `
export function other() {
  const c = read(3);
  read(c);
}
`;

  // Biome attaches every GritQL edit in a file to its first diagnostic.
  for (const [name, index, open] of [
    ['lint/plugin', 0, [4, 7, 12]],
    ['lint/plugin', 4, [2, 12]],
    ['lint/plugin/statement-spacing', 0, [4, 7, 12]],
    // The comment makes this gap manual, so paddingBetweenStatements reports it.
    ['lint/plugin/statement-spacing', 4, [2, 6, 12]],
    ['lint', 0, [4, 7, 12]],
  ] as const) {
    const body = statements.toSpliced(
      index,
      0,
      `  // biome-ignore ${name}: This fixture keeps the gap closed.`,
    );
    const source = `export function load() {\n${body.join('\n')}\n}\n${other}`;

    expect(pluginLines(lint('suppressed.ts', source))).toEqual([...open]);
    run('suppressed.ts', 'lint', '--write');
    expect(readFileSync(join(cwd, 'suppressed.ts'), 'utf8')).toBe(source);
  }

  // Suppressing another rule leaves the fix available.
  const fixable = `// biome-ignore lint/plugin/redundantForwarding: This fixture keeps its name.
export const load = input => read(input);
${other}`;

  lint('unrelated.ts', fixable);
  run('unrelated.ts', 'lint', '--write');
  expect(readFileSync(join(cwd, 'unrelated.ts'), 'utf8')).toBe(
    fixable.replace('  read(c)', '\n  read(c)'),
  );
});

test('check --write spaces compact functions and trailing whitespace in one pass', () => {
  const file = join(cwd, 'compact.ts');

  lint(
    'compact.ts',
    `export function load() { const a = read(1); if (a) { read(a); } return a; }

export function trailing() {
  const a = read(2);\u0020\u0020
  return a;
}
`,
  );
  run('compact.ts', 'check', '--write');
  expect(readFileSync(file, 'utf8')).toBe(`export function load() {
  const a = read(1);

  if (a) {
    read(a);
  }

  return a;
}

export function trailing() {
  const a = read(2);

  return a;
}
`);
});

test('padding preserves CRLF and tabs when linting without formatting', () => {
  const file = 'tabs.ts';
  const source =
    'export function read() {\r\n\tload();\r\n\treturn data;\r\n}\r\n';

  expect(pluginLines(lint(file, source))).toHaveLength(1);
  run(file, 'lint', '--write');
  expect(readFileSync(join(cwd, file), 'utf8')).toBe(
    source.replace('\treturn', '\r\n\treturn'),
  );
});

test('insert above a line comment and never edit a return inside a template', () => {
  const file = 'comments.ts';
  const source = `export function read() {
  load();
  // Keep the original value;
  return data;
}

export function text() {
  load();

  return \`literal;
return fake;\`;
}
`;

  expect(pluginLines(lint(file, source))).toEqual([2]);
  run(file, 'lint', '--write');
  expect(readFileSync(join(cwd, file), 'utf8')).toBe(
    source.replace('  // Keep', '\n  // Keep'),
  );
});

test('insert above a comment group, preserving CRLF, tabs and later suppressions', () => {
  const file = 'comment-group.ts';
  const source = [
    'export function read() {',
    '\tconst key = load();',
    '\t// Ignore stale keys. See #12 and @/lib/cache.',
    '\t//',
    '\t// return early when nothing changed;',
    '\tif (key) {',
    '\t\tsave(key);',
    '\t}',
    '',
    '\t// biome-ignore lint/suspicious/noDebugger: This fixture checks its target.',
    '\tdebugger;',
    '}',
    '',
  ].join('\r\n');
  const expected = source.replace('\t// Ignore', '\r\n\t// Ignore');
  const before = lint(file, source);

  expect(pluginLines(before)).toEqual([2]);
  expect(before.map(d => d.category)).not.toContain(
    'lint/suspicious/noDebugger',
  );

  for (const _pass of [1, 2]) {
    run(file, 'lint', '--write');
    expect(readFileSync(join(cwd, file), 'utf8')).toBe(expected);
  }

  const after = run(file, 'lint');

  expect(pluginLines(after)).toEqual([]);
  expect(after.map(d => d.category)).not.toContain(
    'lint/suspicious/noDebugger',
  );
});

test.each([
  '// biome-ignore lint/suspicious/noDebugger: This fixture checks its target.',
  '// @ts-expect-error: the fixture passes an invalid key on purpose.',
  '// eslint-disable-next-line no-debugger',
  '// react-doctor-disable-next-line react-doctor/no-effect',
  '// Explain the stop.\n  // prettier-ignore',
  '/// <reference types="node" />',
  '/** Documents the next statement. */',
  '/* Explain the stop. */',
  '// Explain the stop.\n  /* Then more. */',
])('leave the gap above %j for manual review', comment => {
  const file = 'attached.ts';
  const source = `export function read() {
  const key = load();
  ${comment}
  debugger;
}
`;
  const findings = lint(file, source);

  expect(findings.map(d => d.message)).toContain(
    'lint/plugin/paddingBetweenStatements: Add a blank line after the declarations, above the comment.',
  );
  run(file, 'lint', '--write');
  expect(readFileSync(join(cwd, file), 'utf8')).toBe(source);
});

test('each message names the rule that biome-ignore needs to silence only that rule', () => {
  const double = '[1] as unknown as number';
  const fixtures = {
    'lint/plugin/complexLoopSource': `for (const x of read(${double}).map(f).sort()) { visit(x); }`,
    'lint/plugin/explainSuppressions': `// @ts-expect-error\nread(${double});`,
    'lint/plugin/nestedTransformations': `send(format(parse(read(${double}))));`,
    'lint/plugin/no-self-assertion': `expect(1).toBe(1), ${double};`,
    'lint/plugin/noDoubleAssertion': `expect(1).toBe(1), ${double};`,
    'lint/plugin/noPlaceholderImplementation': `throw new Error('TODO', ${double});`,
    'lint/plugin/noSilentCatch': `try { read(${double}); } catch { return; }`,
    'lint/plugin/paddingBetweenStatements': `const a = 1;\n// @ts-ignore\nread(${double});`,
    'lint/plugin/redundantForwarding': `const load = id => read(id), b = ${double};`,
    'lint/plugin/statement-spacing': `const a = ${double};\nread(a);`,
  };

  expect(Object.keys(fixtures)).toEqual(pluginRules);

  for (const [rule, code] of Object.entries(fixtures)) {
    const findings = (body: Array<string>) =>
      lint(
        'named.test.ts',
        ['export function example(input) {', ...body, '}', ''].join('\n'),
      ).filter(d => d.category === 'plugin');
    const lines = code.split('\n');
    const before = findings(lines);
    const reported = before.find(d => ruleOf(d) === rule);

    if (!reported) {
      throw new Error(`${rule} did not report its fixture`);
    }

    // Line 1 is the function header, so this inserts above the reported line.
    const suppressed = lines.toSpliced(
      reported.location.start.line - 2,
      0,
      `// biome-ignore ${rule}: This fixture silences one rule.`,
    );

    expect(findings(suppressed).map(ruleOf)).toEqual(
      before.map(ruleOf).filter(name => name !== rule),
    );
  }
});

test('flag double assertions and short directives without flagging strings, single assertions or documented negative tests', () => {
  const findings = lint(
    'casts.ts',
    `// @ts-expect-error
export const first = 0;
export const fake = '// @ts-expect-error';
export const one = first as unknown;
export const two = (first as unknown) as string;
export const three = <string><any>first;
/* @ts-expect-error: verifies rejected input */
export const four = 1;
`,
  );

  expect(pluginLines(findings)).toEqual([1, 5, 6]);
  expect(
    pluginLines(lint('first.ts', '// @ts-expect-error\nexport const x = 1;')),
  ).toEqual([1]);
});

test('allow double assertions on globals, and on stubs in tests', () => {
  const source = `export const flags = globalThis as unknown as Flags;
export const size = (window as unknown as Sized).size;
export const cart = { id: '1', lines: [] } as unknown as Cart;
export const list = [1] as unknown as Ids;
export const db = { find: () => null } as unknown as Db;
export const store = { find() { return null; } } as unknown as Db;
export const none = {} as unknown as Db;
export const api = client as unknown as Db;
`;

  expect(pluginLines(lint('stubs.ts', source))).toEqual([3, 4, 5, 6, 7, 8]);
  expect(pluginLines(lint('stubs.test.ts', source))).toEqual([3, 4]);
});

test('test checks stay scoped and distinguish constants from actual observations', () => {
  const source = `import { expect, test } from 'bun:test';

test('observations', () => {
  const value: any = Math.random();

  expect(true).toBe(true);
  expect(value).toBe(true);
  expect(false).toBe(false);
  expect(null).toBe(null);
  expect(1).toBe(1);
  expect('ok').toBe('ok');
  expect(1).toBe(2);
  expect(Math.random()).toBe(Math.random());
});
`;
  const findings = lint('sample.test.ts', source);

  expect(pluginLines(findings)).toEqual([6, 8, 9, 10, 11]);
  expect(findings.map(d => d.category)).toContain(
    'lint/suspicious/noExplicitAny',
  );
  expect(pluginLines(lint('sample.ts', source))).toEqual([]);
});

test('leave out the rules whose findings were mostly wrong', () => {
  const findings = lint(
    'noisy.test.tsx',
    `import assert from 'node:assert/strict';
import { expect, test } from 'bun:test';
import { useEffect, useState } from 'react';

export function Panel({ onPick, pages }) {
  const [year, setYear] = useState(0);

  useEffect(() => {
    setYear(new Date().getFullYear());
  }, []);

  return <Row onPick={() => onPick(pages)} year={year} />;
}

test('asserts without expect', async () => {
  for (const page of [12, 24]) {
    await visit(page);
  }

  assert.equal(JSON.parse('1'), 1);
});

test('narrows before expecting', () => {
  const result = run();

  if (result.ok) {
    expect(result.value).toBe(run());
  }
});
`,
  );
  const categories = findings.map(d => d.category);

  for (const rule of [
    'performance/noAwaitInLoops',
    'performance/noJsxPropsBind',
    'style/noMagicNumbers',
    'suspicious/noConditionalExpect',
    'suspicious/useExpect',
    'nursery/useReactCompiler',
  ]) {
    expect(categories).not.toContain(`lint/${rule}`);
  }
});

test('warn about returning any in source, allowing it in tests', () => {
  const source = `export const read = (text: string): { id: string } => {
  return JSON.parse(text);
};
`;
  const unsafe = (file: string) =>
    lint(file, source)
      .filter(d => d.category === 'lint/nursery/noUnsafeReturn')
      .map(d => d.severity);

  expect(unsafe('unsafe.ts')).toEqual(['warning']);
  expect(unsafe('unsafe.test.ts')).toEqual([]);
});

test('reject skipped tests', () => {
  const findings = lint(
    'skipped.test.ts',
    `import { test } from 'bun:test';

test.skip('later', () => check());
test('now', () => check());
`,
  ).filter(d => d.category === 'lint/suspicious/noSkippedTests');

  expect(findings.map(d => [d.location.start.line, d.severity])).toEqual([
    [3, 'error'],
  ]);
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

test('warn about source files over 1,000 lines, allowing tests and data', () => {
  const lines = (count: number) =>
    Array.from({ length: count }, (_, i) => `read(${i});`).join('\n');
  const isLong = (file: string, count: number) =>
    lint(file, `${lines(count)}\n`)
      .filter(d => d.category === 'lint/style/noExcessiveLinesPerFile')
      .map(d => d.severity);

  expect(isLong('long.ts', 1001)).toEqual(['warning']);
  expect(isLong('short.ts', 1000)).toEqual([]);
  expect(isLong('long.test.ts', 1001)).toEqual([]);
  expect(isLong('trips.mock.ts', 1001)).toEqual([]);
});

test('check --write preserves declaration merging even when style prefers type aliases', () => {
  const file = 'merged.ts';
  const content =
    'export interface Model { id: string; }\nexport interface Model { name: string; }\n';
  const path = join(cwd, file);

  writeFileSync(path, content);
  const findings = run(file, 'check', '--write');
  const fixed = readFileSync(path, 'utf8');

  expect(findings.map(d => d.category)).toContain(
    'lint/style/useConsistentTypeDefinitions',
  );
  expect(fixed.match(/interface Model/g)).toHaveLength(2);
  run(file, 'check', '--write');
  expect(readFileSync(path, 'utf8')).toBe(fixed);
});

test('flag direct forwarding while preserving callbacks, method binding and typed adapters', () => {
  const findings = lint(
    'forward.ts',
    `export const forward = input => read(input);
export const bound = input => store.read(input);
export const fallback = (input = 1) => read(input);
export const adapt: Reader = input => read(input);
export const transform = input => read(input.trim());
export const reorder = (a, b) => read(b, a);
export const asyncRead = async input => read(input);
export const callback = rows.map(row => read(row));
export const same = rows.map(row => row);
export const projection = rows.map(row => ({ id: row.id }));
export const copy = rows.map(row => ({ ...row }));
export const repeated = rows.map(row => ({ ...row, id: row.id }));
export const changed = rows.map(row => ({ ...row, id: row.other }));

export function fetchPair(a: string, b: string) {
  return readPair(a, b);
}

export const kept = (input: string): string => read(input);
`,
  );

  // The message tells agents that a declared return type clears the warning.
  expect(pluginLines(findings)).toEqual([1, 9, 12, 15]);
  expect(findings.map(d => d.message).join('\n')).toContain(
    'declare its return type, which clears this warning',
  );

  // JavaScript has no annotations, so its JSDoc declares the contract.
  const script = lint(
    'forward.js',
    `/** @returns {string} */
export function kept(key) {
  return read(key);
}

/** @type {(key: string) => string} */
export const typed = key => read(key);

/** Reads a key. */
export const bare = key => read(key);
`,
  );

  expect(pluginLines(script)).toEqual([10]);
  expect(script.map(d => d.message).join('\n')).toContain(
    'declare its return type with a JSDoc @returns tag, which clears this warning',
  );
  expect(
    pluginLines(
      lint(
        'jsdoc.ts',
        `/** @returns the value */
export const bare = (key: string) => read(key);
`,
      ),
    ),
  ).toEqual([2]);
  expect(
    pluginLines(
      lint(
        'route.ts',
        `export const GET = request => read(request);

export function POST(request: Request) {
  return create(request);
}
`,
      ),
    ),
  ).toEqual([]);
});

test('flag placeholder throws and silent returns while allowing documented fallback behavior', () => {
  const findings = lint(
    'failures.ts',
    `export function load() {
  try {
    read();
  } catch {
    return;
  }
}

export function cleanup() {
  try {
    release();
  } catch {
    // Cleanup is best effort during shutdown.
    return;
  }
}

export function create() {
  throw new Error('Not implemented');
}

export function edit() {
  throw new Error('Editing archived orders is unsupported');
}
`,
  );

  expect(pluginLines(findings)).toEqual([4, 19]);
});

test('flag group and placeholder suppressions, ignoring examples in strings', () => {
  const findings = lint(
    'reasons.js',
    `// biome-ignore lint/suspicious: all checks
debugger;
// biome-ignore lint/suspicious/noDebugger: TODO
debugger;
/* biome-ignore lint/suspicious/noDebugger: . */
debugger;
// biome-ignore lint/suspicious/noDebugger: This fixture exercises a breakpoint.
debugger;

export const example = '// biome-ignore lint/suspicious/noDebugger: TODO';
`,
  );

  expect(pluginLines(findings)).toEqual([1, 3, 5]);
});

test('catch a lone placeholder in a leading line comment', () => {
  const findings = lint(
    'leading.js',
    `// biome-ignore lint/suspicious/noDebugger: TODO
debugger;
`,
  );

  expect(pluginLines(findings)).toEqual([1]);
});

test('warn about identifier self-comparisons without treating repeated calls as identical', () => {
  const findings = lint(
    'result.spec.ts',
    `import { expect, test } from 'bun:test';

test('value', () => {
  const result = run();

  expect(result).toBe(result);
  expect(result).toBe(expected);
  expect(run()).toBe(run());
});
`,
  );

  expect(pluginLines(findings)).toEqual([6]);
});

test('review thresholds catch deep nesting, long functions and implicit length checks', () => {
  const calls = Array.from({ length: 36 }, () => '  load();').join('\n');
  const findings = lint(
    'complex.ts',
    `export function processItems(items: Array<string>) {
  if (items.length) {
    for (const item of items) {
      if (item) {
        if (item.startsWith('a')) {
          load();
        }
      }
    }
  }
}

export function longTask() {
${calls}
}
`,
  );

  expect(findings.map(d => d.category)).toEqual(
    expect.arrayContaining([
      'lint/style/useExplicitLengthCheck',
      'lint/nursery/noExcessiveNestedBlocks',
      'lint/nursery/noExcessiveStatementsPerFunction',
    ]),
  );
});

test('direct transformations count once and ignore assertion and data containers', () => {
  const findings = lint(
    'transforms.test.ts',
    `expect(render(parse(read(input))));
expect(render(parse(clean(read(input)))));
const result = send(render(parse(clean(read(input)))));
const data = define({ schema: field(optional(text())) });
const rows = items.filter(active).map(label).sort(compare).slice(1);
const price = format(round(convert(value, rate)));
`,
  );

  expect(
    pluginLines(
      findings.filter(d => ruleOf(d) === 'lint/plugin/nestedTransformations'),
    ),
  ).toEqual([2, 3]);
});

test('loop sources distinguish a pipeline from a lookup, fallback or await', () => {
  const findings = lint(
    'collections.ts',
    `async function visit(rows) {
  for (const x of rows ?? []) { visitOne(x); }
  for (const x of await readRows()) { visitOne(x); }
  for (const x of Object.keys(rows).sort()) { visitOne(x); }
  for (const x of rows.filter(active).map(label).sort()) { visitOne(x); }
  for (const x of await load().filter(active).collect()) { visitOne(x); }
}`,
  );

  expect(
    pluginLines(
      findings.filter(d => ruleOf(d) === 'lint/plugin/complexLoopSource'),
    ),
  ).toEqual([5, 6]);
});

test('only longer guarded loop bodies suggest continue and hooks stay unconditional', () => {
  const findings = lint(
    'guard.tsx',
    `function Panel({ rows }) {
  const locale = intlLocaleOf(useLocale());

  if (!rows) { return null; }

  for (const row of rows) {
    if (row.active) { a(); b(); c(); }
  }

  for (const row of rows) {
    if (row.active) { a(); b(); c(); d(); }
  }

  return locale;
}`,
  );

  expect(
    findings
      .filter(d => d.category === 'lint/nursery/useEarlyContinue')
      .map(d => [d.location.start.line, d.severity]),
  ).toEqual([[11, 'warning']]);
  expect(
    findings.some(
      d => d.category === 'lint/nursery/noDeclarationsBeforeEarlyExit',
    ),
  ).toBe(false);
});
