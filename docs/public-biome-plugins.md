# Public Biome linter plugins

[Preset decisions and research index](agentic-biome.md) · 30 December 2026

**No third-party plugin was selected for the shared preset.** The native cast rule below was tried and left off. The [final design](agentic-biome.md) bundles local plugins for the narrower checks. For a team that wants to ban TypeScript casts, try Biome’s [`nursery.noUnsafeTypeAssertion`](https://biomejs.dev/linter/rules/no-unsafe-type-assertion/) first. It exempts const assertions and requires 2.5.9+. Our [2.6.11 config](https://github.com/nivalis-studio/biome-config/blob/75556571b4c62499a5a3b5592f0cfa0e8b113173/biome.json) already rejects *redundant* casts with [`noUselessTypeAssertion`](https://biomejs.dev/linter/rules/no-useless-type-assertion/). A broader ban is a policy change. For [2.4.10 callers](../AGENTS.md), the first plugin below is a possible interim option.

## What counts and how popular it is

[Biome supports GritQL and JavaScript plugins](https://biomejs.dev/guides/plugins/). JavaScript plugins can access file paths and bindings, but their API is in developer preview. The published rules tested below use GritQL. The [VS Code extension](https://github.com/biomejs/biome-vscode) integrates the tool into an editor. [Shared configs](https://biomejs.dev/guides/big-projects/) supply settings through `extends`. Neither category alone supplies a new lint rule.

I screened GitHub searches for [biome-plugin in repository names](https://github.com/search?q=biome-plugin+in%3Aname&type=repositories&s=stars&o=desc) and [Biome + GritQL](https://github.com/search?q=biome+gritql&type=repositories&s=stars&o=desc), then checked [npm packages](https://registry.npmjs.org/-/v1/search?text=biome-plugin&size=150) and inspected published archives. This is a shortlist. Stars are repository totals observed 2026-12-30 and can change. Downloads cover 2026-11-30 through 2026-12-29 across package versions, including repeat downloads. Neither metric counts production users. Package links show version and license declarations. Peer ranges describe author claims only.

| Repository and GitHub stars | npm downloads | Release and shipped file | Fit for Nivalis |
| --- | ---: | --- | --- |
| [albertodeago/biome-plugin-no-type-assertion · 27](https://github.com/albertodeago/biome-plugin-no-type-assertion) | [222,388](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-29/biome-plugin-no-type-assertion) | [1.1.1, MIT](https://registry.npmjs.org/biome-plugin-no-type-assertion/1.1.1) · [`no-type-assertion.grit`](https://github.com/albertodeago/biome-plugin-no-type-assertion/blob/4f8144904661da07d13fedeee508cb8a82335d7a/no-type-assertion.grit) | Strongest adoption signal here. Errors on `as T`, excludes `as const` and import aliases, misses `<T>x`. No peer range. |
| [TeamWarp/biome-plugin-drizzle · 10](https://github.com/TeamWarp/biome-plugin-drizzle) | [3,048](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-29/biome-plugin-drizzle) | [0.1.0, MIT, ≥2.0](https://registry.npmjs.org/biome-plugin-drizzle/0.1.0) · [`dist/drizzle.grit`](https://registry.npmjs.org/biome-plugin-drizzle/-/biome-plugin-drizzle-0.1.0.tgz) | Matches unrelated receivers such as caches. Prefer native [delete](https://biomejs.dev/linter/rules/no-drizzle-delete-without-where/) and [update](https://biomejs.dev/linter/rules/no-drizzle-update-without-where/) checks available since 2.4.8 in Drizzle apps. |
| [NorbertBodziony/biome-anti-slop · 9](https://github.com/NorbertBodziony/biome-anti-slop) | [3,198](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-29/biome-anti-slop) | [0.1.0, MIT, ≥2.5](https://registry.npmjs.org/biome-anti-slop/0.1.0) · [`plugins/no-chained-type-assertions.grit`](https://registry.npmjs.org/biome-anti-slop/-/biome-anti-slop-0.1.0.tgz) | Worth piloting on 2.6.11 if the policy targets chains like `x as unknown as T` while allowing single casts. Excludes 2.4.10. |
| [victorpatru/biome-plugin-no-use-effect · 4](https://github.com/victorpatru/biome-plugin-no-use-effect) | [3,031](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-29/biome-plugin-no-use-effect) | [1.0.2, MIT](https://registry.npmjs.org/biome-plugin-no-use-effect/1.0.2) · [`no-use-effect.grit`](https://github.com/victorpatru/biome-plugin-no-use-effect/blob/4f484809ca540af91378ebd7fbb51399d8e68d9d/no-use-effect.grit) | Bans bare calls, misses `React.useEffect`. Keep [our hook placement and dependency checks](https://github.com/nivalis-studio/biome-config/blob/75556571b4c62499a5a3b5592f0cfa0e8b113173/biome.json) and allow [effects for external synchronization](https://react.dev/reference/react/useEffect). No peer range. |
| [LukastBorges/biome-plugin-tanstack-query · 1](https://github.com/LukastBorges/biome-plugin-tanstack-query) | [2,659](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-29/biome-plugin-tanstack-query) | [1.1.3, MIT, ≥2.5.2](https://registry.npmjs.org/biome-plugin-tanstack-query/1.1.3) · [`rules/stable-query-client.grit`](https://registry.npmjs.org/biome-plugin-tanstack-query/-/biome-plugin-tanstack-query-1.1.3.tgz) | Prefer the [native stable-client rule](https://biomejs.dev/linter/rules/use-tanstack-query-stable-query-client/) since 2.6.5. Avoid the whole bundle given [our explicit opt-outs](https://github.com/nivalis-studio/biome-config/blob/75556571b4c62499a5a3b5592f0cfa0e8b113173/biome.json) for unstable deps and query options. |

Two packages illustrate why download counts need context. [@gracefullight/biome-plugin](https://github.com/gracefullight/pkgs/tree/main/packages/biome-plugin) had [9,929 downloads](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-29/@gracefullight/biome-plugin). Its [0.2.11 archive](https://registry.npmjs.org/@gracefullight/biome-plugin/-/biome-plugin-0.2.11.tgz) includes test rules such as `no-console-in-test.grit` that conflict with [our test override](https://github.com/nivalis-studio/biome-config/blob/75556571b4c62499a5a3b5592f0cfa0e8b113173/biome.json). Review the [custom MITNC license](https://github.com/gracefullight/pkgs/blob/eff1e601aa95da91cb14bf8abbbc8d59518acc91/packages/biome-plugin/LICENSE) before considering reuse. [@styled-cva/biome-plugin](https://github.com/alanrsoares/styled-cva) had [6,486 downloads](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-29/@styled-cva/biome-plugin). Its [0.6.1 Unlicense archive](https://registry.npmjs.org/@styled-cva/biome-plugin/-/biome-plugin-0.6.1.tgz) includes `rules/prefer-size-class.grit` for tagged templates. Consider only where that syntax is used.

For Next.js, skip [biome-no-router-push-plugin](https://github.com/alexcraviotto/biome-no-router-push-plugin) despite [5,555 downloads](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-29/biome-no-router-push-plugin). Its [1.0.1 rule](https://registry.npmjs.org/biome-no-router-push-plugin/-/biome-no-router-push-plugin-1.0.1.tgz) suggests `router.navigate()` for a receiver named `router`. The [Next.js App Router API](https://nextjs.org/docs/app/api-reference/functions/use-router) explicitly supports `router.push()`.

Pilot one pinned file in a consuming app using a [scoped plugin entry](https://biomejs.dev/linter/plugins/). Check both expected diagnostics and valid examples before adopting it. The [published preset](../package.json) currently ships only two JSON files, so do not assume a plugin will be present in downstream installs.

## Local compatibility check

**First-party test, 30 December 2026.** I unpacked each exact npm release with `npm pack --ignore-scripts` and enabled one extracted Grit file at a time by relative path in a clean config. I ran `biome lint --reporter=json --max-diagnostics=none cases.ts` with each CLI. The table gives line numbers of diagnostics whose category was `plugin`. Repeated numbers indicate multiple reports. This tests matching and compilation independently of package name resolution.

| Release and tested file | Biome 2.4.10 | Biome 2.6.11 |
| --- | --- | --- |
| biome-plugin-no-type-assertion@1.1.1 · no-type-assertion.grit | 2, 3, 3 | 2, 3, 3 |
| biome-anti-slop@0.1.0 · plugins/no-chained-type-assertions.grit | Failed to compile | 3 |
| biome-plugin-no-use-effect@1.0.2 · no-use-effect.grit | 6 | 6 |
| biome-plugin-drizzle@0.1.0 · dist/drizzle.grit | 8, 10, 11 | 8, 10, 11 |

~~~ts
import {x as y} from 'pkg';
const a = x as number;
const b = x as unknown as Foo;
const c = 1 as const;
const d = <Foo>x;
useEffect(f, []);
React.useEffect(f, []);
db.delete(users);
db.delete(users).where(eq(id,1));
cache.delete(key);
db.update(users).set(data);
db.update(users).set(data).where(eq(id,1));
~~~

The broad assertion plugin missed the angle-bracket assertion on line 5. In a separate Biome 2.6.11 run, `--only=nursery/noUnsafeTypeAssertion` reported lines 2, 3, 3 and 5. The narrower chained rule warrants a separate trial if the team wants to allow single assertions. The effect plugin skipped the namespaced call on line 7. The Drizzle plugin flagged the unrelated cache operation on line 10.

I also tested the native `noDrizzleDeleteWithoutWhere` and `noDrizzleUpdateWithoutWhere` rules with `{"level":"error","options":{"drizzleObjectName":["db"]}}` on each. Both versions reported only lines 8 and 11. The group is `nursery` on 2.4.10 and `suspicious` on 2.6.11. The older CLI rejected both keys under `suspicious`. Check the consumer version before sharing that config.

In these tests the reporter used the same category for all plugins. [Insights keeps the category as the rule identifier](../scripts/insights/collect.mjs#L40-L53), and the report skips identifiers without a group. Plugin hits are therefore missing from its rule table and counted only in the total per repository.
