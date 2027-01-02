# Reviewing automatic fixes

Run `biome check --write` on the changed files and inspect the diff. The following cases changed behavior with Biome 2.6.12. The preset keeps the lint diagnostics and marks their fixes as unsafe. Passing `--unsafe` enables them again.

| Rule | What to check before editing |
| --- | --- |
| `useArrowFunction`, `useConsistentObjectDefinitions` | A function can be a constructor. Arrows and method shorthand cannot be called with `new`. |
| `useFlatMap` | If the callback returns a shared array, flattening immediately can observe earlier mutations than flattening after all calls. |
| `useObjectSpread` | `Object.assign({}, cart, applyCoupon())` evaluates the coupon before copying the cart. A spread copies the cart first. |
| `useRegexLiterals` | In `new RegExp('\x2e')`, the string parser passes a dot to the regex engine. The literal `/\x2e/` matches only a dot. |
| `useNullishCoalescing` | Check whether falsy values other than `null` and `undefined` should trigger the fallback. Biome can use stale type information after another fix. |

The [JavaScript tests](../tests/autofix-javascript.test.ts) and [import and JSX tests](../tests/autofix-assists.test.ts) execute examples before and after a write. The [preset tests](../tests/config.test.ts) also check nullish fallbacks and declaration merging. When upgrading Biome, temporarily restore each original setting to see whether its test still reproduces the problem.

## Keeping evaluation order explicit

The preset enables `organizeImports`, `useImportType` and `useSortedAttributes`. When a module must run at startup, give it a side-effect import before any modules that depend on it. That keeps initialization explicit even when Biome sorts named imports or converts a value import to `import type`.

```ts
import './register';
import type { Plugin } from './register';
```

JSX evaluates attribute expressions in source order. If two calls must happen in sequence, evaluate them before the element so sorting the attributes preserves the values.

```tsx
const z = next();
const a = next();

return <Widget a={a} z={z} />;
```
