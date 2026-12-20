import type { Rule, Scope } from 'eslint';

type ImportObjectSpecifier = {
  type: 'ImportDefaultSpecifier' | 'ImportNamespaceSpecifier';
};

type Node = Rule.Node;

/**
 * The ways a CSS module object can escape static analysis. Each kind except
 * `other` can be allowed through no-dynamic-class-access's `allow` option.
 */
export const ESCAPE_KINDS = [
  'argument',
  'jsx-prop',
  'alias',
  'return',
  'export',
  'spread',
  'rest',
  'other',
] as const;

export type EscapeKind = (typeof ESCAPE_KINDS)[number];

export interface EscapingReference {
  reference: Scope.Reference;
  kind: EscapeKind;
}

// The few node shapes inspected below. Kept structural so JSX and TypeScript
// nodes, which are not in the ESTree types, can be checked the same way.
type ParentNode = {
  type: string;
  parent?: ParentNode | null;
  object?: unknown;
  init?: unknown;
  right?: unknown;
  body?: unknown;
  arguments?: unknown[];
  id?: { type: string; properties?: { type: string }[] };
  operator?: string;
};

/**
 * Classifies one use of a CSS module import. Returns null when the plugin can
 * analyse it statically: reading a property off it, destructuring it with
 * static keys, a `typeof` check, or a TypeScript type position. Any other use
 * lets the object "escape" to code the plugin cannot follow, and returns the
 * kind of escape.
 */
function classifyUse(identifier: Node): EscapeKind | null {
  const parent = identifier.parent as ParentNode | null;
  if (!parent) return 'other';

  switch (parent.type) {
    // styles.foo, styles['foo'], styles[name] (dynamic keys are reported
    // separately). <styles.Foo /> is the JSX equivalent.
    case 'MemberExpression':
    case 'JSXMemberExpression':
      return parent.object === identifier ? null : 'other';

    // const { foo, bar } = styles is static. A rest element copies the
    // remaining classes into a new object, which then escapes.
    case 'VariableDeclarator': {
      if (parent.init !== identifier) return 'other';
      if (parent.id?.type === 'Identifier') return 'alias';
      if (parent.id?.type !== 'ObjectPattern') return 'other';
      const hasRest = (parent.id.properties ?? []).some(
        (property) => property.type === 'RestElement'
      );
      return hasRest ? 'rest' : null;
    }

    // s = styles, obj.s = styles
    case 'AssignmentExpression':
      return parent.right === identifier ? 'alias' : 'other';

    // typeof styles reads no class.
    case 'UnaryExpression':
      return parent.operator === 'typeof' ? null : 'other';

    // TypeScript type positions: `keyof typeof styles`, `typeof styles.foo`.
    // typescript-eslint counts these as value references, but they do not run.
    case 'TSTypeQuery':
    case 'TSQualifiedName':
      return null;

    // foo(styles), new Foo(styles), classNames.bind(styles)
    case 'CallExpression':
    case 'NewExpression':
      return parent.arguments?.includes(identifier) ? 'argument' : 'other';

    // <Child classes={styles} />
    case 'JSXExpressionContainer':
      return parent.parent?.type === 'JSXAttribute' ? 'jsx-prop' : 'other';

    // { ...styles }, [...styles], foo(...styles), <div {...styles} />
    case 'SpreadElement':
    case 'JSXSpreadAttribute':
      return 'spread';

    // return styles, () => styles
    case 'ReturnStatement':
      return 'return';
    case 'ArrowFunctionExpression':
      return parent.body === identifier ? 'return' : 'other';

    // export { styles }, export default styles
    case 'ExportSpecifier':
    case 'ExportDefaultDeclaration':
      return 'export';

    default:
      return 'other';
  }
}

/**
 * Returns the references to a default or namespace CSS module import that
 * let the styles object escape static analysis, with the kind of each escape.
 * Type-only references are skipped because they do not run.
 */
export function findEscapingReferences(
  context: Rule.RuleContext,
  specifier: ImportObjectSpecifier
): EscapingReference[] {
  const escaping: EscapingReference[] = [];

  for (const variable of context.sourceCode.getDeclaredVariables(
    specifier as unknown as Node
  )) {
    for (const reference of variable.references) {
      // typescript-eslint's scope manager marks type-only references.
      const { isTypeReference, isValueReference } = reference as {
        isTypeReference?: boolean;
        isValueReference?: boolean;
      };
      if (isTypeReference === true && isValueReference !== true) continue;

      const kind = classifyUse(reference.identifier as Node);
      if (kind) escaping.push({ reference, kind });
    }
  }

  return escaping;
}
