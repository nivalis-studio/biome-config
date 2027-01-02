// biome-ignore lint/correctness/noUndeclaredDependencies: Biome provides this module when it loads a plugin.
import { ast, defineRule, registerDiagnostic } from '@biomejs/runtime/plugin';

// Biome labels every plugin finding "plugin". Name the rule as biome-ignore expects it.
const warn = (rule, node, message) =>
  registerDiagnostic(node, 'warning', `lint/plugin/${rule}: ${message}`);

const assertions = ['TS_AS_EXPRESSION', 'TS_TYPE_ASSERTION_EXPRESSION'];
const functions = new Set([
  'JS_ARROW_FUNCTION_EXPRESSION',
  'JS_FUNCTION_EXPRESSION',
  'JS_METHOD_OBJECT_MEMBER',
]);
const testFile = /(?:\.(?:test|spec)\.[cm]?[jt]sx?|[/\\]__tests__[/\\].*)$/;

const unwrap = node => {
  let inner = node;

  while (inner?.kind === 'JS_PARENTHESIZED_EXPRESSION') {
    inner = inner.expression;
  }

  return inner;
};

const hasFunction = node =>
  functions.has(node.kind) || [...node.children()].some(hasFunction);

const isPlainData = value =>
  (value?.elements ?? value?.members)?.length > 0 && !hasFunction(value);

// Undeclared globals have no type to narrow. In tests, a stub of a large
// interface rarely has a better form, but plain data can be checked.
const isAccepted = (value, filePath) => {
  if (value?.text === 'globalThis' || value?.text === 'window') {
    return true;
  }

  return testFile.test(filePath) && !isPlainData(value);
};

export const noDoubleAssertion = defineRule({
  query: ast(...assertions),
  run(node, { filePath }) {
    const inner = unwrap(node.expression);

    if (
      !assertions.includes(inner?.kind) ||
      isAccepted(unwrap(inner.expression), filePath)
    ) {
      return;
    }

    if (
      inner.ty?.kind === 'TS_UNKNOWN_TYPE' ||
      inner.ty?.kind === 'TS_ANY_TYPE'
    ) {
      warn(
        'noDoubleAssertion',
        inner.ty,
        'Replace the double assertion with a type guard or validation. For mocks, check the fixture against its response type.',
      );
    }
  },
});

const directive = /^\/(?:\/+|\*+)\s*@ts-expect-error\b[\s:-]*/;
const blockEnd = /\*\/$/;
const minDescription = 10;

const checkExpectError = comment => {
  if (!directive.test(comment.text)) {
    return;
  }

  const reason = comment.text
    .replace(directive, '')
    .replace(blockEnd, '')
    .trim();

  if (reason.length < minDescription) {
    warn(
      'explainSuppressions',
      comment,
      'Explain the expected TypeScript error in at least 10 characters, or fix the type and remove the directive.',
    );
  }
};

const suppression =
  /^\/(?:\/|\*)\s*biome-ignore(?:-all|-start)?\s+([^:]+):(.*)$/s;
const blanket = /(?:^|\s)lint(?:\/[a-zA-Z]+)?(?=\s|$)/;
const placeholder =
  /^(?:[\s.?!-]*|todo|fixme|ignore|needed|because|explanation|reason|ok|temporary|false positive)$/i;

const suppressionIssue = text => {
  const match = suppression.exec(text);

  if (!match) {
    return;
  }

  const [, rules, explanation] = match;

  if (blanket.test(rules)) {
    return 'Narrow this suppression to the specific lint rule and explain why it cannot be fixed here.';
  }

  if (placeholder.test(explanation.replace(blockEnd, '').trim())) {
    return 'Replace the placeholder suppression reason with the constraint that makes this exception necessary.';
  }
};

const checkComment = comment => {
  const issue = suppressionIssue(comment.text);

  if (issue) {
    warn('explainSuppressions', comment, issue);
  } else {
    checkExpectError(comment);
  }
};

// Avoid a full token walk for ordinary line suppressions in large files.
// Always inspect block comments and confirm matches on real comment tokens.
const possibleDirective = /@ts-expect-error|\/\*\s*biome-ignore/;
const lineSuppression = /\/\/\s*biome-ignore[^\r\n]*/g;

const needsInspection = text => {
  if (possibleDirective.test(text)) {
    return true;
  }

  for (const [line] of text.matchAll(lineSuppression)) {
    if (suppressionIssue(line)) {
      return true;
    }
  }

  return false;
};

export const explainSuppressions = defineRule({
  query: ast('JS_MODULE', 'JS_SCRIPT'),
  run(root) {
    // Root text omits comments before the first token.
    const hasDirective =
      needsInspection(root.text) ||
      root
        .leadingTrivia()
        .some(piece => piece.isComment() && needsInspection(piece.text));

    if (!hasDirective) {
      return;
    }

    const stack = [root];

    while (stack.length > 0) {
      const item = stack.pop();

      if (item.childrenWithTokens) {
        for (const child of item.childrenWithTokens()) {
          stack.push(child);
        }
      } else {
        for (const comment of item.leadingComments()) {
          checkComment(comment);
        }

        for (const comment of item.trailingComments()) {
          checkComment(comment);
        }
      }
    }
  },
});
