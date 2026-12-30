// Downloads the insights of every repo and writes one report: pnpm insights
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { glob, readFile, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { buildReport } from '#insights/report';

const OWNER = 'nivalis-studio';
const ARTIFACT = 'biome-insights';
// Kept between runs: GitHub deletes artifacts after 90 days.
const DATA = '.biome-insights';
const ARTIFACT_LIFE = 7_776_000_000;
const PARALLEL = { concurrency: 8 };

const gh = async (...args) => {
  const { stdout } = await promisify(execFile)('gh', args);

  return stdout;
};

const listRepos = async () => {
  const repos = JSON.parse(
    await gh(
      'repo',
      'list',
      OWNER,
      '--limit=1000',
      '--json=nameWithOwner,pushedAt',
    ),
  );

  return repos
    .filter(({ pushedAt }) => Date.parse(pushedAt) > Date.now() - ARTIFACT_LIFE)
    .map(({ nameWithOwner }) => nameWithOwner);
};

const listRuns = async repo => {
  const runs = await gh(
    'api',
    '--paginate',
    `repos/${repo}/actions/artifacts?name=${ARTIFACT}&per_page=100`,
    '--jq=.artifacts[] | select(.expired | not) | .workflow_run.id',
  );

  return runs
    .split('\n')
    .filter(Boolean)
    .map(run => ({ repo, run }));
};

const download = async ({ repo, run }) => {
  const directory = `${DATA}/${repo}/${run}`;

  if (!existsSync(`${directory}/${ARTIFACT}.json`)) {
    await gh(
      'run',
      'download',
      run,
      `--repo=${repo}`,
      `--name=${ARTIFACT}`,
      `--dir=${directory}`,
    );
  }
};

await Readable.from(await listRepos())
  .flatMap(listRuns, PARALLEL)
  .forEach(download, PARALLEL);

const files = await Array.fromAsync(glob(`${DATA}/**/${ARTIFACT}.json`));
const records = await Promise.all(
  files.map(async file => JSON.parse(await readFile(file, 'utf8'))),
);

if (records.length === 0) {
  console.warn('No insights yet. Repos send them on their next push.');
} else {
  const { linter } = JSON.parse(await readFile('biome.json', 'utf8'));

  await writeFile(`${DATA}/report.md`, buildReport(records, linter.rules));
  console.warn(`${records.length} runs. Report: ${DATA}/report.md`);
}
