import type { Rule } from 'eslint';

import type { EscapeKind } from '../utils/css-module-escape';
import { findEscapingReferences } from '../utils/css-module-escape';
import { isCssModuleReference } from '../utils/css-module-reference';
import { resolveCssModulePath } from '../utils/css-parser';

/**
 * Disallows any use of a CSS module import that hides which class names are
 * read, since those classes cannot be statically verified.
 *
 *   import styles from './Button.module.css';
 *   styles.container                 // ✅ ok — named access
 *   styles['container']              // ✅ ok — static string literal
 *   const { container } = styles;    // ✅ ok — static destructuring
 *   styles[name]                     // ❌ dynamic key
 *   const { [name]: c } = styles;    // ❌ dynamic destructuring key
 *   render(styles)                   // ❌ object passed to a function
 *   <Child classes={styles} />       // ❌ object passed as a prop
 *   const s = styles;                // ❌ object aliased
 *
 * Instead, map dynamic values to specific class names, and pass classes
 * rather than the styles object:
 *
 *   switch (size) {
 *     case 'small': return styles.smallButton;
 *     case 'large': return styles.largeButton;
 *   }
 *
 * Every pattern except a dynamic `styles[...]` key can be allowed with the
 * `allow` option.
 */

// Escape kinds that `allow` accepts. `other` is not allowable: it covers
// uses with no common legitimate purpose, such as `cond ? styles : x`.
type AllowableEscape = Exclude<EscapeKind, 'other'>;
type AllowOption = AllowableEscape | 'computed-destructuring';

const ALLOW_OPTIONS: readonly AllowOption[] = [
  'computed-destructuring',
  'argument',
  'jsx-prop',
  'alias',
  'return',
  'export',
  'spread',
  'rest',
];

const ESCAPE_USAGE: Record<EscapeKind, string> = {
  argument: 'passed as a function argument',
  'jsx-prop': 'passed as a JSX prop',
  alias: 'assigned to another variable or property',
  return: 'returned from a function',
  export: 'exported',
  spread: 'spread into another value',
  rest: 'copied with a rest element',
  other: 'used as a value',
};

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow CSS module class access that cannot be statically verified',
      recommended: true,
    },
    messages: {
      dynamicClassAccess:
        'Dynamic CSS class access via "{{objectName}}[...]" is restricted. ' +
        'Use named access ("{{objectName}}.className") or a switch statement ' +
        'to map values to specific class names.',
      dynamicDestructuringKey:
        'Dynamic CSS class access via a computed destructuring key on ' +
        '"{{objectName}}" is restricted. Use a static key ' +
        '("const { className } = {{objectName}}") or a switch statement ' +
        'to map values to specific class names.',
      indirectClassAccess:
        'The CSS module object "{{objectName}}" is {{usage}}, so the classes ' +
        'read from it cannot be checked. Read classes directly ' +
        '("{{objectName}}.className") instead.',
    },
    schema: [
      {
        type: 'object',
        properties: {
          allow: {
            type: 'array',
            items: { enum: [...ALLOW_OPTIONS] },
            uniqueItems: true,
          },
        },
        additionalProperties: false,
      },
    ],
  },

  create(context) {
    const options = (context.options[0] ?? {}) as { allow?: AllowOption[] };
    const allowed = new Set<string>(options.allow ?? []);

    const cssModuleImports = new Set<string>();

    return {
      ImportDeclaration(node) {
        const importPath = node.source.value;
        if (typeof importPath !== 'string') return;
        if (!resolveCssModulePath(importPath)) return;

        for (const specifier of node.specifiers) {
          if (
            specifier.type !== 'ImportDefaultSpecifier' &&
            specifier.type !== 'ImportNamespaceSpecifier'
          ) {
            continue;
          }
          cssModuleImports.add(specifier.local.name);

          for (const { reference, kind } of findEscapingReferences(
            context,
            specifier
          )) {
            if (allowed.has(kind)) continue;
            context.report({
              node: reference.identifier,
              messageId: 'indirectClassAccess',
              data: {
                objectName: specifier.local.name,
                usage: ESCAPE_USAGE[kind],
              },
            });
          }
        }
      },

      MemberExpression(node) {
        if (!node.computed) return;
        if (node.object.type !== 'Identifier') return;

        const objectName = node.object.name;
        if (!cssModuleImports.has(objectName)) return;
        if (!isCssModuleReference(context, node.object)) return;

        // String/number literals are static — styles['container'] is fine
        if (node.property.type === 'Literal') return;

        context.report({
          node,
          messageId: 'dynamicClassAccess',
          data: { objectName },
        });
      },

      VariableDeclarator(node) {
        if (allowed.has('computed-destructuring')) return;
        if (node.id.type !== 'ObjectPattern') return;
        if (!node.init || node.init.type !== 'Identifier') return;

        const objectName = node.init.name;
        if (!cssModuleImports.has(objectName)) return;
        if (!isCssModuleReference(context, node.init)) return;

        for (const property of node.id.properties) {
          if (property.type !== 'Property' || !property.computed) continue;
          // const { ['container']: c } = styles is static
          if (property.key.type === 'Literal') continue;

          context.report({
            node: property.key,
            messageId: 'dynamicDestructuringKey',
            data: { objectName },
          });
        }
      },
    };
  },
};

export default rule;
