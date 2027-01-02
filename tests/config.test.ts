import { expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createConsumer,
  type Diagnostic,
  pluginRules,
  ruleOf,
} from '#tests/consumer';

const { cwd, lint, run } = createConsumer();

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
