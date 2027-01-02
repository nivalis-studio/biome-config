import { expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createConsumer, pluginLines, ruleOf } from '#tests/consumer';

const { cwd, lint, run } = createConsumer();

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

test('find the first module item after directives and skip later exports', () => {
  const file = 'module-start.ts';
  const source = `#!/usr/bin/env node
'use client';

import { read } from 'store';
import { save } from 'db';

const x = read();
// Persist.
save(x);
`;
  const expected = source.replace('// Persist.', '\n// Persist.');

  expect(pluginLines(lint(file, source))).toEqual([7]);
  run(file, 'lint', '--write');
  expect(readFileSync(join(cwd, file), 'utf8')).toBe(expected);
  expect(pluginLines(run(file, 'lint'))).toEqual([]);

  const later = `const value = read();
save(value);
namespace Nested {
  export const x = read();
  save(x);
}
export const last = read();
save(last);
`;
  const findings = lint(file, later);

  expect(findings.map(ruleOf)).toContain(
    'lint/plugin/paddingBetweenStatements',
  );
  expect(findings.map(ruleOf)).not.toContain('lint/plugin/statement-spacing');
  run(file, 'lint', '--write');
  expect(readFileSync(join(cwd, file), 'utf8')).toBe(later);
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
