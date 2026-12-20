import { dirname, relative, resolve } from 'path';

import type { JSSyntaxElement, Rule } from 'eslint';

import type { LocalsConvention } from '../types';
import { localsConventionSchema } from '../types';
import { getCachedClassLocations } from '../utils/css-cache';
import { findEscapingReferences } from '../utils/css-module-escape';
import { isCssModuleReference } from '../utils/css-module-reference';
import { isClassUsed, resolveCssModulePath } from '../utils/css-parser';
import {
  applyCacheSettings,
  resolveLocalsConvention,
  resolveRelativePaths,
} from '../utils/settings';

/**
 * Reports when a CSS module file contains class definitions that are never
 * referenced in the importing TypeScript/JavaScript file.
 *
 * Example — given `styles.module.css` that defines `.container` and `.unused`:
 *
 *   import styles from './styles.module.css';
 *   <div className={styles.container} />   // ✅ used
 *   // .unused is never referenced           // ❌ reported
 *
 * If the classes read from the module cannot all be known, nothing is
 * reported for that module: the styles object is passed somewhere the rule
 * cannot follow, such as `render(styles)`, or a class is read with a dynamic
 * key, such as `styles[name]` or `const { [name]: cls } = styles`.
 * no-dynamic-class-access reports those uses.
 */
const rule: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow CSS classes in a CSS module file that are never used in the importing file',
      recommended: true,
    },
    messages: {
      unusedClass:
        'Class "{{className}}" in CSS module {{moduleFile}}:{{line}}:{{column}} is never used in this file.',
      // Fallback for the rare case where PostCSS reports no source position.
      unusedClassUnknownLocation:
        'Class "{{className}}" in CSS module {{moduleFile}} is never used in this file.',
    },
    schema: localsConventionSchema,
  },

  create(context) {
    applyCacheSettings(context);

    const localsConvention: LocalsConvention = resolveLocalsConvention(context);
    const relativePaths = resolveRelativePaths(context);

    // Map CSS module path → { importNode, usedClasses, usageUnknown }
    // Consolidates usages from member expressions, named imports, and destructuring.
    // `usageUnknown` is set when the styles object escapes or is read with a
    // dynamic key, so the set of classes read cannot be known.
    const cssModulesByPath = new Map<
      string,
      {
        importNode: JSSyntaxElement;
        usedClasses: Set<string>;
        usageUnknown: boolean;
      }
    >();

    // Map import identifier (default/namespace) → CSS module absolute path
    const identifierToCssPath = new Map<string, string>();

    return {
      ImportDeclaration(node) {
        const importPath = node.source.value;
        if (typeof importPath !== 'string') return;
        const resolvedCssPath = resolveCssModulePath(importPath);
        if (!resolvedCssPath) return;

        const currentFileDir = dirname(context.filename);
        const absoluteCssPath = resolve(currentFileDir, resolvedCssPath);

        if (!cssModulesByPath.has(absoluteCssPath)) {
          cssModulesByPath.set(absoluteCssPath, {
            importNode: node,
            usedClasses: new Set(),
            usageUnknown: false,
          });
        }
        const entry = cssModulesByPath.get(absoluteCssPath)!;

        for (const specifier of node.specifiers) {
          if (
            specifier.type === 'ImportDefaultSpecifier' ||
            specifier.type === 'ImportNamespaceSpecifier'
          ) {
            identifierToCssPath.set(specifier.local.name, absoluteCssPath);
            if (findEscapingReferences(context, specifier).length > 0) {
              entry.usageUnknown = true;
            }
          } else if (specifier.type === 'ImportSpecifier') {
            const importedName =
              specifier.imported.type === 'Identifier'
                ? specifier.imported.name
                : typeof specifier.imported.value === 'string'
                  ? specifier.imported.value
                  : null;
            if (!importedName) continue;
            entry.usedClasses.add(importedName);
          }
        }
      },

      MemberExpression(node) {
        if (node.object.type !== 'Identifier') return;

        const cssPath = identifierToCssPath.get(node.object.name);
        if (!cssPath) return;
        if (!isCssModuleReference(context, node.object)) return;

        let className: string | null = null;
        if (!node.computed && node.property.type === 'Identifier') {
          className = node.property.name;
        } else if (
          node.computed &&
          node.property.type === 'Literal' &&
          typeof node.property.value === 'string'
        ) {
          className = node.property.value;
        }
        const entry = cssModulesByPath.get(cssPath);
        if (!entry) return;
        if (className) {
          entry.usedClasses.add(className);
        } else if (node.computed && node.property.type !== 'Literal') {
          // styles[name] could read any class.
          entry.usageUnknown = true;
        }
      },

      VariableDeclarator(node) {
        if (node.id.type !== 'ObjectPattern') return;
        if (!node.init || node.init.type !== 'Identifier') return;

        const cssPath = identifierToCssPath.get(node.init.name);
        if (!cssPath) return;
        if (!isCssModuleReference(context, node.init)) return;

        const entry = cssModulesByPath.get(cssPath);
        if (!entry) return;

        for (const prop of node.id.properties) {
          if (prop.type !== 'Property') continue;
          if (!prop.computed && prop.key.type === 'Identifier') {
            entry.usedClasses.add(prop.key.name);
          } else if (prop.key.type === 'Literal') {
            if (typeof prop.key.value === 'string') {
              entry.usedClasses.add(prop.key.value);
            }
          } else if (prop.computed) {
            // const { [name]: cls } = styles could read any class.
            entry.usageUnknown = true;
          }
        }
      },

      'Program:exit'() {
        for (const [
          absolutePath,
          { importNode, usedClasses, usageUnknown },
        ] of cssModulesByPath) {
          if (usageUnknown) continue;

          const definedClasses = getCachedClassLocations(absolutePath);
          if (!definedClasses) continue;

          // Absolute path (default), or a `./`-prefixed project-relative path.
          const moduleFile = relativePaths
            ? `./${relative(context.cwd, absolutePath)}`
            : absolutePath;

          for (const [className, location] of definedClasses) {
            if (!isClassUsed(className, usedClasses, localsConvention)) {
              // ESLint can only place the report on the import in the JS file,
              // so we surface the CSS-side line in the message text instead.
              const hasLocation = location.line > 0;
              context.report({
                node: importNode,
                messageId: hasLocation
                  ? 'unusedClass'
                  : 'unusedClassUnknownLocation',
                data: hasLocation
                  ? {
                      className,
                      moduleFile,
                      line: String(location.line),
                      column: String(location.column),
                    }
                  : {
                      className,
                      moduleFile,
                    },
              });
            }
          }
        }
      },
    };
  },
};

export default rule;
