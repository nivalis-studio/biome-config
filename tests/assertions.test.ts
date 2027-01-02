import { expect, test } from 'bun:test';
import { createConsumer, pluginLines } from '#tests/consumer';

const { lint } = createConsumer();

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

test('warn on direct self-comparisons but allow calls, property reads and dynamic matchers', () => {
  const findings = lint(
    'result.spec.ts',
    `import { expect, test } from 'bun:test';

test('value', () => {
  const result = run();

  expect(result).toBe(result);
  expect(result).toEqual(result);
  expect(result).toStrictEqual(result);
  expect(result).toBe(expected);
  expect(result).toEqual(expected);
  expect(result).toStrictEqual({ result });
  expect(result).not.toEqual(result);
  expect(result)[toEqual](result);
  expect(result.value).toEqual(result.value);
  expect(run()).toStrictEqual(run());
  expect(run()).toBe(run());
});
`,
  );

  expect(pluginLines(findings)).toEqual([6, 7, 8]);
});

test('only flag passing boolean constants and respect targeted suppressions', () => {
  const findings = lint(
    'booleans.test.ts',
    `import { expect } from 'bun:test';

// biome-ignore lint/plugin/no-self-assertion: Exercise a passing matcher.
expect(true).toBeTruthy();
expect(true).toBeTruthy();
expect(false).toBeFalsy();
expect(false).toBeTruthy();
expect(true).toBeFalsy();
expect(flag).toBeTruthy();
expect(isReady()).toBeFalsy();
expect(false).not.toBeFalsy();
`,
  );

  expect(pluginLines(findings)).toEqual([5, 6]);
  expect(findings.map(d => d.category)).not.toContain('suppressions/unused');
});
