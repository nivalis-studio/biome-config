import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createConsumer } from '#tests/consumer';

const { cwd, run } = createConsumer();

const write = (file: string, source: string) =>
  writeFileSync(join(cwd, file), source);

const checkBehavior = (file: string, expected: string) => {
  const execute = () =>
    execFileSync(file.endsWith('.jsx') ? 'bun' : 'node', [file], {
      cwd,
      encoding: 'utf8',
    }).trim();

  expect(execute()).toBe(expected);

  run(file, 'check', '--write');

  expect(execute()).toBe(expected);

  return readFileSync(join(cwd, file), 'utf8');
};

test('check --write sorts named imports after explicit initialization', () => {
  write('init.mjs', 'globalThis.ready = true;');
  write('setup.mjs', 'export const ready = globalThis.ready;');
  write('app.mjs', 'export const initialized = globalThis.ready === true;');
  write(
    'main.mjs',
    `import './init.mjs';
import { ready } from './setup.mjs';
import { initialized } from './app.mjs';

console.log(ready, initialized);`,
  );

  const output = checkBehavior('main.mjs', 'true true');

  expect(output).toContain(`import './init.mjs';
import { initialized } from './app.mjs';
import { ready } from './setup.mjs';`);
});

test('check --write sorts JSX attributes after ordered expressions are evaluated', () => {
  // Use Bun's classic JSX transform without installing React.
  write(
    'tsconfig.json',
    '{"compilerOptions":{"jsx":"react","jsxFactory":"render"}}',
  );
  write(
    'attributes.jsx',
    `export const render = (_, props) => props;
let count = 0;
const next = () => ++count;
const z = next();
const a = next();
const result = <div z={z} a={a} />;

console.log(result.z, result.a);`,
  );

  const output = checkBehavior('attributes.jsx', '1 2');

  expect(output).toContain('<div a={a} z={z} />');
});

test('check --write converts type imports and preserves explicit module initialization', () => {
  // Node strips annotations but preserves value imports, like verbatimModuleSyntax.
  write('register.mts', 'globalThis.registered = true; export class Plugin {}');
  write(
    'registry.mts',
    `import './register.mts';
import { Plugin } from './register.mts';

export const plugins: Array<Plugin> = [];

console.log(globalThis.registered);`,
  );

  const output = checkBehavior('registry.mts', 'true');

  expect(output).toContain("import './register.mts';");
  expect(output).toContain("import type { Plugin } from './register.mts';");
});
