import { expect, test } from 'bun:test';
import { createConsumer, pluginLines } from '#tests/consumer';

const { lint } = createConsumer();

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
export const read = { nested: { get value() { return 1; } } } as unknown as Db;
export const write = [{ set value(v: number) { store(v); } }] as unknown as Db;
export const nested = [{ data: { id: 2 } }] as unknown as Rows;
`;

  expect(pluginLines(lint('stubs.ts', source))).toEqual([
    3, 4, 5, 6, 7, 8, 9, 10, 11,
  ]);
  expect(pluginLines(lint('stubs.test.ts', source))).toEqual([3, 4, 11]);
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

test('require a specific reason even when a placeholder meets the length limit', () => {
  const findings = lint(
    'directives.ts',
    `// @ts-expect-error: TypeScript error.
read(null);
// @ts-expect-error: Intentional
read(null);
// @ts-expect-error: Intentional null input exercises validation.
read(null);
// biome-ignore lint/suspicious/noDebugger: intentional!
debugger;
// biome-ignore lint/suspicious/noDebugger: Intentional breakpoint for browser tests.
debugger;
`,
  );

  expect(pluginLines(findings)).toEqual([1, 3, 7]);
});
