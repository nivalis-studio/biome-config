// biome-ignore lint/correctness/noUndeclaredDependencies: Biome provides this module when it loads a plugin.
import { ast, defineRule, registerDiagnostic } from '@biomejs/runtime/plugin';

// Biome labels every plugin finding "plugin". Name the rule as biome-ignore expects it.
const warn = (rule, node, message) =>
  registerDiagnostic(node, 'warning', `lint/plugin/${rule}: ${message}`);

const blocks = new Set([
  'JS_BLOCK_STATEMENT',
  'JS_CLASS_DECLARATION',
  'JS_CLASS_EXPORT_DEFAULT_DECLARATION',
  'JS_DO_WHILE_STATEMENT',
  'JS_FOR_IN_STATEMENT',
  'JS_FOR_OF_STATEMENT',
  'JS_FOR_STATEMENT',
  'JS_FUNCTION_DECLARATION',
  'JS_FUNCTION_EXPORT_DEFAULT_DECLARATION',
  'JS_IF_STATEMENT',
  'JS_SWITCH_STATEMENT',
  'JS_TRY_FINALLY_STATEMENT',
  'JS_TRY_STATEMENT',
  'JS_WHILE_STATEMENT',
]);

const exits = new Map([
  ['JS_BREAK_STATEMENT', 'break'],
  ['JS_CONTINUE_STATEMENT', 'continue'],
  ['JS_RETURN_STATEMENT', 'return'],
]);

const statementKind = statement => {
  const clause = statement.exportClause;
  const kind = clause?.declaration?.kind ?? clause?.kind ?? statement.kind;

  if (
    kind === 'JS_VARIABLE_DECLARATION_CLAUSE' ||
    kind === 'JS_VARIABLE_DECLARATION'
  ) {
    return 'JS_VARIABLE_STATEMENT';
  }

  return kind;
};

const boundary = (previous, current) => {
  if (exits.has(current)) {
    return `before ${exits.get(current)}`;
  }

  if (blocks.has(current)) {
    return 'before this block';
  }

  if (blocks.has(previous)) {
    return 'after the preceding block';
  }

  if (previous === 'JS_DIRECTIVE') {
    return 'after the directives';
  }

  if (previous === 'JS_VARIABLE_STATEMENT' && current !== previous) {
    return 'after the declarations';
  }
};

// Keep manual warnings for gaps outside statement-spacing.grit's safe subset.
const maxFixableStatements = 99;
const cleanGap =
  /^[ \t]*(?:\r?\n(?:[ \t]*\/\/[^\r\n]*\r?\n)*[ \t]*)?[^ \t\r\n/}]/;
const directiveGap =
  /^[ \t]*\r?\n(?:[ \t]*\/\/[^\r\n]*\r?\n)*[ \t]*\/\/[ \t]*(?:[@#/]|(?:biome|c8|cspell|deno|eslint|istanbul|node:|noinspection|oxlint|prettier|spell-checker|tslint|turbopack|v8|webpack)|[\w-]+-(?:disable|enable|expect|ignore))/;

const fixableBodies = new Set([
  'JS_BLOCK_STATEMENT',
  'JS_CASE_CLAUSE',
  'JS_DEFAULT_CLAUSE',
  'JS_FUNCTION_BODY',
  'JS_MODULE',
]);

// statement-spacing.grit only fixes modules that start with one of these.
const moduleStarts = new Set(['JS_EXPORT', 'JS_IMPORT']);

// Empty when no gap in this list can be fixed.
const fixableSource = (body, statements) => {
  if (
    !fixableBodies.has(body?.kind) ||
    statements.length > maxFixableStatements ||
    (body.kind === 'JS_MODULE' && !moduleStarts.has(statements[0]?.kind))
  ) {
    return '';
  }

  return body.text;
};

const canFixGap = (source, previous) => {
  if (!(previous && source)) {
    return false;
  }

  const text = previous.text;
  const start = source.indexOf(text);
  const end = start + text.length;

  if (start === -1 || source.indexOf(text, end) !== -1) {
    return false;
  }

  const gap = source.slice(end);

  return cleanGap.test(gap) && !directiveGap.test(gap);
};

// Comments belong to the following statement. Count only real blank lines,
// never newlines inside a block comment.
const checkGap = (statement, reason, previous, getSource) => {
  let newline = false;
  let comment;

  for (const piece of statement.leadingTrivia()) {
    if (piece.kind === 'newline') {
      if (newline) {
        return;
      }

      newline = true;
    } else if (piece.isComment()) {
      comment ??= piece;
      newline = false;
    }
  }

  if (canFixGap(getSource(), previous)) {
    return;
  }

  const suffix = comment ? ', above the comment.' : '.';

  warn(
    'paddingBetweenStatements',
    comment ?? statement,
    `Add a blank line ${reason}${suffix}`,
  );
};

export const paddingBetweenStatements = defineRule({
  query: ast('JS_MODULE_ITEM_LIST', 'JS_STATEMENT_LIST'),
  run(list) {
    const statements = list.children();

    if (statements.length === 0) {
      return;
    }

    const body = list.parent;
    let previous;
    let previousKind = body?.directives?.at(-1)?.kind;
    let source;

    // Reading the body per gap is quadratic in large functions. Read it once.
    const getSource = () => {
      source ??= fixableSource(body, statements);

      return source;
    };

    for (const statement of statements) {
      const current = statementKind(statement);
      const reason = previousKind && boundary(previousKind, current);

      if (reason) {
        checkGap(statement, reason, previous, getSource);
      }

      previous = statement;
      previousKind = current;
    }
  },
});

const returnedExpression = body => {
  if (body?.kind !== 'JS_FUNCTION_BODY') {
    return body;
  }

  if (body.directives.length > 0 || body.statements.length !== 1) {
    return;
  }

  const [statement] = body.statements;

  if (statement.kind === 'JS_RETURN_STATEMENT') {
    return statement.argument;
  }
};

const parameterName = parameter => {
  if (parameter.kind === 'JS_IDENTIFIER_BINDING') {
    return parameter.nameToken;
  }

  if (
    parameter.kind === 'JS_FORMAL_PARAMETER' &&
    !parameter.initializer &&
    !parameter.questionMarkToken &&
    parameter.binding?.kind === 'JS_IDENTIFIER_BINDING'
  ) {
    return parameter.binding.nameToken;
  }
};

const simpleParameters = fn => {
  const params = fn.parameters;

  if (!params) {
    return [];
  }

  return (params.items ?? [params]).map(parameterName);
};

const statementLists = new Set(['JS_MODULE_ITEM_LIST', 'JS_STATEMENT_LIST']);

const routeFile = /(?:^|[/\\])route\.[cm]?[jt]sx?$/;
const httpMethods = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);

// JavaScript has no annotations. Accept the JSDoc on the enclosing statement.
const typedJsdoc = /^\/\*\*[\s\S]*@(?:returns?|type)\b/;

const hasTypedJsdoc = node => {
  let statement = node;

  while (statement.parent && !statementLists.has(statement.parent.kind)) {
    statement = statement.parent;
  }

  return statement.leadingTrivia().some(piece => typedJsdoc.test(piece.text));
};

// A callback may deliberately drop arguments (such as an array index).
// Follow the binding, so a shadowed name cannot hide a genuine wrapper.
const isDirectCallOrExport = (reference, arity) => {
  const parent = reference.syntax().parent;

  if (
    parent?.kind === 'JS_EXPORT_NAMED_SPECIFIER' ||
    parent?.kind === 'JS_EXPORT_NAMED_SHORTHAND_SPECIFIER'
  ) {
    return true;
  }

  if (parent?.kind !== 'JS_IDENTIFIER_EXPRESSION') {
    return false;
  }

  const use = parent.parent;

  if (use?.kind === 'JS_EXPORT_DEFAULT_EXPRESSION_CLAUSE') {
    return true;
  }

  // Arguments live inside JS_CALL_ARGUMENT_LIST. Only the callee is a
  // direct child of JS_CALL_EXPRESSION.
  if (use?.kind !== 'JS_CALL_EXPRESSION') {
    return false;
  }

  const args = use.arguments?.args;

  return args?.length === arity && !args.some(arg => arg.kind === 'JS_SPREAD');
};

const checkWrapper = (fn, call, { filePath, model, sourceType }) => {
  // A method call can bind a receiver. A callback can intentionally limit arity.
  const owner = fn.parent?.parent;
  const variable = owner?.kind === 'JS_VARIABLE_DECLARATOR' ? owner : undefined;
  const name = fn.id ?? variable?.id;

  if (
    name?.kind !== 'JS_IDENTIFIER_BINDING' ||
    variable?.variableAnnotation ||
    (routeFile.test(filePath) && httpMethods.has(name.text)) ||
    call.callee?.kind !== 'JS_IDENTIFIER_EXPRESSION' ||
    call.typeArguments ||
    call.optionalChainToken ||
    call.callee.text === name.text
  ) {
    return;
  }

  const params = simpleParameters(fn);
  const args = call.arguments?.args;

  if (
    params.length > 0 &&
    args?.length === params.length &&
    params.every((param, index) => param && param === args[index].text) &&
    !params.includes(call.callee.text)
  ) {
    const references = model.asBinding(name)?.allReferences();

    if (!references?.every(ref => isDirectCallOrExport(ref, params.length))) {
      return;
    }

    const isScript = sourceType.language.kind === 'javascript';

    if (isScript && hasTypedJsdoc(fn)) {
      return;
    }

    const contract = isScript
      ? 'its return type with a JSDoc @returns tag'
      : 'its return type';

    warn(
      'redundantForwarding',
      name,
      `This wrapper forwards every argument to ${call.callee.text}. If it is internal, call ${call.callee.text} directly. If callers depend on this name, keep it and declare ${contract}, which clears this warning.`,
    );
  }
};

// A projection may hide sensitive fields. Only question fields already
// spread from the same object, never a hand-picked subset or a plain copy.
const repeatedField = (object, item) => {
  const [first, ...fields] = object.members;

  if (first?.kind !== 'JS_SPREAD' || first.argument?.text !== item) {
    return;
  }

  for (const field of fields) {
    if (
      field.kind !== 'JS_PROPERTY_OBJECT_MEMBER' ||
      field.name?.kind !== 'JS_LITERAL_MEMBER_NAME'
    ) {
      return;
    }

    const value = field.value;

    if (
      value?.kind === 'JS_STATIC_MEMBER_EXPRESSION' &&
      value.object?.text === item &&
      value.member?.text === field.name?.text
    ) {
      return field;
    }
  }
};

const checkMapping = (fn, result) => {
  const args = fn.parent;

  if (args?.kind !== 'JS_CALL_ARGUMENT_LIST') {
    return;
  }

  const call = args.parent?.parent;

  if (
    call?.kind !== 'JS_CALL_EXPRESSION' ||
    call.callee?.member?.text !== 'map' ||
    call.arguments?.args.length !== 1
  ) {
    return;
  }

  const params = simpleParameters(fn);
  const [item] = params;

  if (params.length !== 1 || !item) {
    return;
  }

  if (result.kind === 'JS_OBJECT_EXPRESSION') {
    const field = repeatedField(result, item);

    if (field) {
      warn(
        'redundantForwarding',
        field,
        'The spread may already copy this field. Check for getters and inherited properties before removing the repeated assignment.',
      );
    }
  } else if (item === result.text) {
    warn(
      'redundantForwarding',
      result,
      'This map returns each item unchanged. Remove the pass if the caller can reuse the collection. Preserve an intentional copy or lazy iterator.',
    );
  }
};

export const redundantForwarding = defineRule({
  query: ast('JS_FUNCTION_DECLARATION', 'JS_ARROW_FUNCTION_EXPRESSION', {
    semantic: true,
  }),
  run(fn, context) {
    if (
      fn.asyncToken ||
      fn.starToken ||
      fn.typeParameters ||
      fn.returnTypeAnnotation
    ) {
      return;
    }

    const expression = returnedExpression(fn.body);
    const result =
      expression?.kind === 'JS_PARENTHESIZED_EXPRESSION'
        ? expression.expression
        : expression;

    if (result?.kind === 'JS_CALL_EXPRESSION') {
      checkWrapper(fn, result, context);
    } else if (
      result?.kind === 'JS_IDENTIFIER_EXPRESSION' ||
      result?.kind === 'JS_OBJECT_EXPRESSION'
    ) {
      checkMapping(fn, result);
    }
  },
});

const placeholder =
  /^(?:not implemented(?: yet)?|todo|unimplemented|implement me)[.!]?$/i;

export const noPlaceholderImplementation = defineRule({
  query: ast('JS_THROW_STATEMENT'),
  run(statement) {
    const error = statement.argument;

    if (error?.kind !== 'JS_NEW_EXPRESSION' || error.callee?.text !== 'Error') {
      return;
    }

    const message = error.arguments?.args[0];

    if (
      message?.kind === 'JS_STRING_LITERAL_EXPRESSION' &&
      placeholder.test(message.valueToken.slice(1, -1).trim())
    ) {
      warn(
        'noPlaceholderImplementation',
        message,
        'Implement the missing behavior. If this operation is unsupported by design, identify the operation and explain the limitation.',
      );
    }
  },
});

// Empty blocks are already covered by noEmptyBlockStatements. A bare return
// hides failures too, unless the catch documents why ignoring them is valid.
const silentReturn = /^\{\s*return\s*;?\s*\}$/;

export const noSilentCatch = defineRule({
  query: ast('JS_CATCH_CLAUSE'),
  run(clause) {
    if (
      clause.body?.statements.length === 1 &&
      silentReturn.test(clause.body.text)
    ) {
      warn(
        'noSilentCatch',
        clause.body,
        'This catch silently returns for every error. Handle the expected failure and propagate unexpected ones, or explain why every failure is safe to ignore.',
      );
    }
  },
});

// Follow direct inputs only. Objects, callbacks and method chains have
// their own structure. An assertion around the result adds no conversion.
const nestedInput = call => {
  if (call?.kind !== 'JS_CALL_EXPRESSION') {
    return;
  }

  const callee = call.callee;

  if (callee?.kind !== 'JS_IDENTIFIER_EXPRESSION') {
    return;
  }

  const args = call.arguments?.args;

  if (
    args?.length === 1 &&
    args[0]?.kind === 'JS_CALL_EXPRESSION' &&
    callee.text !== 'expect'
  ) {
    return args[0];
  }
};

export const nestedTransformations = defineRule({
  query: ast('JS_CALL_EXPRESSION'),
  run(call) {
    const second = nestedInput(call);
    const third = second && nestedInput(second);

    if (!(third && nestedInput(third))) {
      return;
    }

    // Only the outermost call in a longer chain should report.
    const args = call.parent;

    if (
      args?.kind === 'JS_CALL_ARGUMENT_LIST' &&
      nestedInput(args.parent?.parent)
    ) {
      return;
    }

    warn(
      'nestedTransformations',
      call,
      'Four or more calls are nested directly. Name a meaningful intermediate result. Keep the same evaluation order and conditional execution.',
    );
  },
});

export const complexLoopSource = defineRule({
  query: ast('JS_FOR_OF_STATEMENT'),
  run(loop) {
    const input = loop.expression;
    const source =
      input?.kind === 'JS_AWAIT_EXPRESSION' ? input.argument : input;

    // Require three linked calls. A single lookup followed by entries() is common.
    const receiver = source?.callee?.object;

    if (receiver?.callee?.object?.kind === 'JS_CALL_EXPRESSION') {
      warn(
        'complexLoopSource',
        source,
        'Name the collection before the loop so the body and its input can be read separately. Keep the same evaluation order.',
      );
    }
  },
});
