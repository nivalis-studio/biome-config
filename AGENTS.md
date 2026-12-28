# AGENTS.md

- `main` is production: about 18 repos call `.github/workflows/biome-insights-artifact.yaml@main`. Test changes to it, or to `scripts/insights/collect.mjs` which it runs, from a branch: open a draft PR in `nextjs-template` that points both `uses:` and `config-ref` at that branch.
- Keep that workflow's file name and inputs: callers depend on them.
- Callers run Biome versions back to 2.4.10. Check a new CLI flag against that version.
- Rule changes in `biome.json` reach other repos through an npm release (a `v*` tag), once they upgrade.
