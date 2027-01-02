const WEEK = 604_800_000;
const TREND_WEEKS = 6;
const WEEKS_AGO = Array.from(
  { length: TREND_WEEKS },
  (_, index) => TREND_WEEKS - 1 - index,
);
const OLD_WEEKS = 4;
const MIN_REPOS = 2;
const MIN_SUPPRESSIONS = 3;
const TEST_FILE = /\.(?:test|spec)\.|__tests__\//;

const time = record => Date.parse(record.createdAt);
const isRule = ({ rule }) => rule.includes('/');
const countRepos = rows => new Set(rows.map(({ repo }) => repo)).size;

const table = (headers, rows) =>
  rows.length === 0
    ? 'Nothing yet.'
    : [headers, headers.map(() => '---'), ...rows]
        .map(cells => `| ${cells.join(' | ')} |`)
        .join('\n');

const suggest = ({ fixed, ignored, old, open, overridden }) => {
  if (countRepos(overridden) >= MIN_REPOS) {
    return `Change it in the shared config: ${countRepos(overridden)} repos override it`;
  }

  if (ignored.length >= MIN_SUPPRESSIONS && countRepos(ignored) >= MIN_REPOS) {
    return 'Relax it or turn it off: often ignored';
  }

  if (old.length > 0) {
    return `Turn it off or make it an error: open for ${OLD_WEEKS}+ weeks`;
  }

  if (fixed.length > 0 && open.length === 0 && ignored.length === 0) {
    return 'Keep it: caught in PRs, then fixed';
  }

  return '';
};

const matchesShared = ({ level, rule, scope }, sharedRules) => {
  const [group, name] = rule.split('/');
  const shared = sharedRules[group]?.[name];

  return scope === 'all files' && level === (shared?.level ?? shared);
};

export const buildReport = (records, sharedRules, now = Date.now()) => {
  const sorted = records.toSorted((left, right) => time(left) - time(right));
  const pushes = Object.groupBy(
    sorted.filter(({ ref }) => ref === 'refs/heads/main'),
    ({ repo }) => repo,
  );
  const repos = Object.keys(pushes).toSorted((left, right) =>
    left.localeCompare(right),
  );
  // The state of `main` at a date, so that pushing more often doesn't count twice.
  const mainAt = (repo, date) =>
    pushes[repo].findLast(record => time(record) <= date);
  const latest = repos.map(repo => mainAt(repo, now)).filter(Boolean);
  const collect = key =>
    latest.flatMap(record =>
      record[key].map(row => ({ ...row, repo: record.repo })),
    );

  const open = collect('diagnostics').filter(isRule);
  const ignored = collect('suppressions').filter(isRule);
  const overridden = collect('overrides').filter(
    row => !matchesShared(row, sharedRules),
  );
  const oldKeys = new Set(
    repos.flatMap(repo =>
      (mainAt(repo, now - OLD_WEEKS * WEEK)?.diagnostics ?? []).map(
        ({ rule }) => `${repo} ${rule}`,
      ),
    ),
  );
  const pullRequests = sorted.filter(({ pullRequest }) => pullRequest);
  const lastRuns = new Map(
    pullRequests.map(record => [
      `${record.repo}#${record.pullRequest}`,
      record,
    ]),
  );
  const isFixed = (pr, rule) =>
    lastRuns.get(pr).diagnostics.every(row => row.rule !== rule);
  const caught = pullRequests.flatMap(({ diagnostics, pullRequest, repo }) =>
    diagnostics
      .filter(isRule)
      .map(({ rule }) => ({ pr: `${repo}#${pullRequest}`, rule })),
  );

  const rules = new Set(
    [...open, ...ignored, ...overridden, ...caught].map(({ rule }) => rule),
  );
  const ruleRows = [...rules]
    .map(rule => {
      const of = rows => rows.filter(row => row.rule === rule);
      const signals = {
        caught: new Set(of(caught).map(({ pr }) => pr)),
        fixed: of(caught).filter(({ pr }) => isFixed(pr, rule)),
        ignored: of(ignored),
        old: of(open).filter(({ repo }) => oldKeys.has(`${repo} ${rule}`)),
        open: of(open),
        overridden: of(overridden),
      };

      return { ...signals, rule, suggestion: suggest(signals) };
    })
    .sort(
      (left, right) =>
        Number(right.suggestion !== '') - Number(left.suggestion !== '') ||
        right.open.length +
          right.ignored.length -
          (left.open.length + left.ignored.length) ||
        left.rule.localeCompare(right.rule),
    );

  // Older artifacts can still list rules we've enabled since the run.
  const disabled = collect('candidates').filter(({ rule }) => {
    const [group, name] = rule.split('/');
    const shared = sharedRules[group]?.[name];

    return (shared?.level ?? shared ?? 'off') === 'off';
  });
  const candidates = Object.entries(
    Object.groupBy(disabled, ({ rule }) => rule),
  ).map(([rule, rows]) => ({
    hits: rows.reduce((total, row) => total + row.hits, 0),
    rule,
    tried: rows.length,
    withHits: rows.filter(({ hits }) => hits > 0).length,
  }));

  return [
    '# Biome insights',
    `${records.length} runs from ${repos.length} repos, up to ${new Date(now).toISOString()}.`,
    '## Rules to review',
    'Open, ignored and overridden describe `main` today. "In tests" is the part of the open ones found in test files.',
    table(
      [
        'Rule',
        'Suggestion',
        'Open',
        'In tests',
        'Ignored',
        'Overridden',
        'PRs',
      ],
      ruleRows.map(row => [
        row.rule,
        row.suggestion,
        row.open.length,
        row.open.filter(({ path }) => TEST_FILE.test(path)).length,
        row.ignored.length,
        [
          ...new Set(
            row.overridden.map(
              ({ level, repo, scope }) => `${repo}: ${level} (${scope})`,
            ),
          ),
        ].join('<br>'),
        row.caught.size,
      ]),
    ),
    '## Rules to consider turning on',
    table(
      ['Rule', 'Hits', 'Repos with hits', 'Repos tried'],
      candidates
        .sort((left, right) => left.hits - right.hits)
        .map(row => [row.rule, row.hits, row.withHits, row.tried]),
    ),
    '## Reasons given for ignoring a rule',
    table(
      ['Rule', 'Reason', 'Where'],
      ignored
        .toSorted((left, right) => left.rule.localeCompare(right.rule))
        .map(({ line, path, reason, repo, rule }) => [
          rule,
          reason.replaceAll('|', String.raw`\|`),
          `${repo} ${path}:${line}`,
        ]),
    ),
    '## Open problems per repo',
    'Everything Biome reports on `main`, at the end of each of the last weeks.',
    table(
      [
        'Repo',
        'Config',
        'Biome',
        ...WEEKS_AGO.map(week => (week === 0 ? 'Now' : `-${week}w`)),
      ],
      latest.map(({ biomeVersion, configVersion, repo }) => [
        repo,
        configVersion ?? 'none',
        biomeVersion,
        ...WEEKS_AGO.map(
          week => mainAt(repo, now - week * WEEK)?.diagnostics.length ?? '',
        ),
      ]),
    ),
    '',
  ].join('\n\n');
};
