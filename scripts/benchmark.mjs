// Run from the preset checkout. Only benchmark repositories you trust to load plugins.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const config = createRequire(import.meta.url)('../biome.json');

const [project, ...files] = process.argv.slice(2);
const rounds = Number(process.env.ROUNDS ?? 7);

if (!(project && Number.isSafeInteger(rounds)) || rounds < 1) {
  throw new Error(
    'Usage: ROUNDS=7 node scripts/benchmark.mjs <repo> [files...]',
  );
}

const { plugins } = config;
const variants = [
  ['native', []],
  ['js', plugins.filter(plugin => plugin.path.endsWith('.js'))],
  ['all', plugins],
  ['grit', plugins.filter(plugin => plugin.path.endsWith('.grit'))],
];

if (process.env.ISOLATE === '1') {
  for (const plugin of plugins) {
    variants.push([plugin.path, [plugin]]);
  }
}

const git = (...args) =>
  execFileSync('git', ['-C', project, ...args], { encoding: 'utf8' }).trim();
const revision = git('rev-parse', 'HEAD');
const maxBuffer = 256 * 1024 * 1024;
const temp = mkdtempSync(join(tmpdir(), 'biome-bench-'));
const cwd = join(temp, 'consumer');
const pkg = join(cwd, 'node_modules/@nivalis/biome-config');
const biome = resolve('node_modules/.bin/biome');

const measure = ([name, enabled]) => {
  writeFileSync(
    join(pkg, 'biome.json'),
    JSON.stringify({ ...config, plugins: enabled }),
  );
  const start = performance.now();
  const result = spawnSync(
    biome,
    [
      'lint',
      '--reporter=json',
      '--max-diagnostics=0',
      '--',
      ...(files.length > 0 ? files : ['.']),
    ],
    { cwd, encoding: 'utf8', maxBuffer },
  );
  const wall = Math.round(performance.now() - start);

  // Lint findings set status 1. Configuration errors must not become timings.
  if (
    result.error ||
    !result.stdout ||
    result.status === null ||
    result.status > 1
  ) {
    throw result.error ?? new Error(result.stderr);
  }

  const { summary } = JSON.parse(result.stdout);

  if (!(summary?.unchanged && Number.isFinite(summary.duration))) {
    throw new Error(result.stderr || result.stdout);
  }

  return {
    name,
    wall,
    lint: Math.round(summary.duration / 1e6),
    files: summary.unchanged,
    errors: summary.errors,
    warnings: summary.warnings,
  };
};

const percentile = (values, fraction) =>
  values.toSorted((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];

const runRound = (round, count) =>
  variants.map((_, i) => {
    const current = measure(variants[(round + i) % variants.length]);

    if (current.files !== count) {
      throw new Error('The variants checked different numbers of files.');
    }

    return current;
  });

let attached = false;

try {
  git('worktree', 'add', '--quiet', '--detach', cwd, revision);
  attached = true;
  mkdirSync(pkg, { recursive: true });

  for (const file of ['package.json', 'absolute-imports.json', 'plugins']) {
    cpSync(file, join(pkg, file), { recursive: true });
  }

  const warm = measure(['all', plugins]);
  const inspection = execFileSync(
    biome,
    ['inspect', 'plugins', '--path=bench.test.ts', '--colors=off'],
    { cwd, encoding: 'utf8' },
  );

  if (!inspection.includes('@nivalis/biome-config/plugins/')) {
    throw new Error('The consumer root must extend @nivalis/biome-config.');
  }

  const samples = Array.from({ length: rounds }, (_, round) =>
    runRound(round, warm.files),
  ).flat();

  const stats = variants.map(([name]) => {
    const rows = samples.filter(row => row.name === name);
    const times = rows.map(row => row.wall);

    return {
      name,
      medianMs: percentile(times, 0.5),
      p95Ms: percentile(times, 0.95),
      lintMedianMs: percentile(
        rows.map(row => row.lint),
        0.5,
      ),
    };
  });

  console.log(JSON.stringify({ revision, rounds, stats, samples }, null, 2));
} finally {
  if (attached) {
    rmSync(pkg, { recursive: true, force: true });
    git('worktree', 'remove', cwd);
  }

  rmSync(temp, { recursive: true, force: true });
}
