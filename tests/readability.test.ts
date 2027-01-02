import { expect, test } from 'bun:test';
import { createConsumer, pluginLines, ruleOf } from '#tests/consumer';

const { lint } = createConsumer();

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

test('respect the arity of named callbacks and follow their binding across scopes', () => {
  const findings = lint(
    'callbacks.js',
    `const label = (value, suffix = '!') => value + suffix;
const display = value => label(value);
const rows = items.map(display);
const aliased = value => label(value);
const alias = aliased;
const mixed = value => label(value);
const one = mixed('one');
const many = items.map(mixed);
const extra = value => label(value);
const two = extra('two', 42);
const variadic = value => label(value);
const three = variadic(...rows);

function fromEvent(value) {
  return label(value);
}

registerHandler(fromEvent);

const direct = value => label(value);
const result = direct('ok');
const shadow = items => items.map(direct => items.map(direct));
const named = value => label(value);
const main = value => label(value);

export { named as publicLabel };
export default main;
`,
  );

  expect(
    pluginLines(
      findings.filter(d => ruleOf(d) === 'lint/plugin/redundantForwarding'),
    ),
  ).toEqual([20, 23, 24]);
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
