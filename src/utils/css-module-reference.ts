import type { Rule, Scope } from 'eslint';

import { resolveCssModulePath } from './css-parser';

export function isCssModuleReference(
  context: Rule.RuleContext,
  identifier: { type: 'Identifier'; name: string }
): boolean {
  for (
    let scope: Scope.Scope | null = context.sourceCode.getScope(identifier);
    scope;
    scope = scope.upper
  ) {
    const variable = scope.set.get(identifier.name);
    if (variable) {
      return variable.defs.some(
        (definition) =>
          definition.type === 'ImportBinding' &&
          typeof definition.parent.source.value === 'string' &&
          resolveCssModulePath(definition.parent.source.value) !== null
      );
    }
  }
  return false;
}
