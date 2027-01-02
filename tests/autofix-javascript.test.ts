import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createConsumer } from '#tests/consumer';

const { cwd, run } = createConsumer();

test.each([
  {
    rule: 'complexity/useArrowFunction',
    source: `const Ticket = function () { /* Default ticket */ };
console.log(new Ticket() instanceof Ticket);`,
    expected: 'true',
  },
  {
    rule: 'style/useConsistentObjectDefinitions',
    source: `const constructors = { Ticket: function (id) { this.id = id; } };
console.log(new constructors.Ticket(42).id);`,
    expected: '42',
  },
  {
    rule: 'complexity/useFlatMap',
    source: `const shared = [];
const values = [1, 2].map(value => {
  shared.push(value);
  return shared;
}).flat();
console.log(JSON.stringify(values));`,
    expected: '[1,2,1,2]',
  },
  {
    rule: 'style/useObjectSpread',
    source: `const cart = { total: 10 };
const applyCoupon = () => {
  cart.total -= 2;
  return { discount: 2 };
};
console.log(Object.assign({}, cart, applyCoupon()).total);`,
    expected: '8',
  },
  {
    rule: 'complexity/useRegexLiterals',
    source: String.raw`console.log(new RegExp('\x2e').test('a'));`,
    expected: 'true',
  },
])(
  'check --write preserves runtime behavior and reports $rule',
  ({ rule, source, expected }) => {
    const file = 'example.mjs';
    const execute = () =>
      execFileSync('node', [file], { cwd, encoding: 'utf8' }).trim();

    writeFileSync(join(cwd, file), source);
    expect(execute()).toBe(expected);

    const diagnostics = run(file, 'check', '--write');

    expect(execute()).toBe(expected);
    expect(diagnostics.map(d => d.category)).toContain(`lint/${rule}`);
  },
);
