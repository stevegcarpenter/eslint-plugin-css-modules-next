import { Linter, RuleTester } from 'eslint';
import { describe, expect, it } from 'vitest';

import rule from '../../src/rules/no-dynamic-class-access';

// RuleTester.run() creates its own describe/it blocks internally, so it must
// be called at the top level of a describe, not inside an it().
describe('no-dynamic-class-access', () => {
  const ruleTester = new RuleTester({
    languageOptions: { ecmaVersion: 2020, sourceType: 'module' },
  });

  for (const specifier of ['styles', '* as styles']) {
    ruleTester.run(`shadowed bindings (${specifier})`, rule, {
      valid: [
        `import ${specifier} from './button.module.css';
         function render(styles) { return styles[key]; }`,
        `import ${specifier} from './button.module.css';
         { const styles = {}; styles[key]; }`,
        `import ${specifier} from './button.module.css';
         function render({ styles }) { return styles[key]; }`,
      ],
      invalid: [
        {
          code: `import ${specifier} from './button.module.css';
                 function render(styles) { return styles[key]; }
                 function readImport() { return styles[key]; }`,
          errors: [{ messageId: 'dynamicClassAccess' }],
        },
      ],
    });
  }

  ruleTester.run('static access patterns are allowed', rule, {
    valid: [
      // Dot notation — always fine
      {
        code: `import styles from './Button.module.css'; const el = styles.container;`,
      },
      // String literal bracket notation — statically known class name
      {
        code: `import styles from './Button.module.css'; const el = styles['container'];`,
      },
      // Numeric literal — unusual but static
      {
        code: `import styles from './Button.module.css'; const el = styles[0];`,
      },
      // Variable access on a non-CSS-module object — not tracked by this rule
      {
        code: `import obj from './utils'; const el = obj[name];`,
      },
      // Namespace import with dot notation — fine
      {
        code: `import * as styles from './Button.module.css'; const el = styles.container;`,
      },
    ],
    invalid: [],
  });

  ruleTester.run('dynamic variable access is flagged', rule, {
    valid: [],
    invalid: [
      // Identifier (variable)
      {
        code: `import styles from './Button.module.css'; const el = styles[name];`,
        errors: [
          {
            messageId: 'dynamicClassAccess',
            data: { objectName: 'styles' },
          },
        ],
      },
      // Namespace import — dynamic access still flagged
      {
        code: `import * as styles from './Button.module.css'; const el = styles[name];`,
        errors: [
          {
            messageId: 'dynamicClassAccess',
            data: { objectName: 'styles' },
          },
        ],
      },
    ],
  });

  ruleTester.run('message text', rule, {
    valid: [],
    invalid: [
      {
        code: `import css from './Button.module.css'; const el = css[name];`,
        errors: [
          {
            message:
              'Dynamic CSS class access via "css[...]" is restricted. ' +
              'Use named access ("css.className") or a switch statement ' +
              'to map values to specific class names.',
          },
        ],
      },
    ],
  });

  ruleTester.run('dynamic call expression access is flagged', rule, {
    valid: [],
    invalid: [
      {
        code: `import styles from './Button.module.css'; const el = styles[getClass()];`,
        errors: [
          {
            messageId: 'dynamicClassAccess',
            data: { objectName: 'styles' },
          },
        ],
      },
    ],
  });

  ruleTester.run('dynamic template literal access is flagged', rule, {
    valid: [],
    invalid: [
      {
        code: "import styles from './Button.module.css'; const el = styles[`${prefix}Button`];",
        errors: [
          {
            messageId: 'dynamicClassAccess',
            data: { objectName: 'styles' },
          },
        ],
      },
    ],
  });

  ruleTester.run('computed destructuring keys', rule, {
    valid: [
      `import styles from './button.module.css'; const { container } = styles;`,
      `import styles from './button.module.css'; const { ['container']: c } = styles;`,
      `import styles from './button.module.css';
       function render(styles) { const { [key]: c } = styles; }`,
      `import obj from './utils'; const { [key]: c } = obj;`,
      {
        code: `import styles from './button.module.css'; const { [key]: c } = styles;`,
        options: [{ allow: ['computed-destructuring'] }],
      },
    ],
    invalid: [
      {
        code: `import styles from './button.module.css'; const { [key]: c } = styles;`,
        errors: [
          {
            message:
              'Dynamic CSS class access via a computed destructuring key on ' +
              '"styles" is restricted. Use a static key ' +
              '("const { className } = styles") or a switch statement ' +
              'to map values to specific class names.',
          },
        ],
      },
      {
        code: `import * as styles from './button.module.css';
               const { container, [a]: x, [\`\${b}\`]: y } = styles;`,
        errors: [
          { messageId: 'dynamicDestructuringKey' },
          { messageId: 'dynamicDestructuringKey' },
        ],
      },
      // Allowing other patterns does not allow computed keys.
      {
        code: `import styles from './button.module.css'; const { [key]: c } = styles;`,
        options: [{ allow: ['argument', 'rest'] }],
        errors: [{ messageId: 'dynamicDestructuringKey' }],
      },
    ],
  });

  const jsxTester = new RuleTester({
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  });

  const indirect = (usage: string, objectName = 'styles') => ({
    messageId: 'indirectClassAccess',
    data: { objectName, usage },
  });

  // Each escape pattern, its allow option, and the usage text in its message.
  const escapeCases: [string, string, string][] = [
    ['foo(styles);', 'argument', 'passed as a function argument'],
    ['new Foo(styles);', 'argument', 'passed as a function argument'],
    ['Object.keys(styles);', 'argument', 'passed as a function argument'],
    [
      'const cx = classNames.bind(styles);',
      'argument',
      'passed as a function argument',
    ],
    [
      'const el = <Child classes={styles} />;',
      'jsx-prop',
      'passed as a JSX prop',
    ],
    ['const s = styles;', 'alias', 'assigned to another variable or property'],
    ['let s; s = styles;', 'alias', 'assigned to another variable or property'],
    ['obj.s = styles;', 'alias', 'assigned to another variable or property'],
    ['function f() { return styles; }', 'return', 'returned from a function'],
    ['const f = () => styles;', 'return', 'returned from a function'],
    ['export default styles;', 'export', 'exported'],
    ['export { styles };', 'export', 'exported'],
    ['const s = { ...styles };', 'spread', 'spread into another value'],
    ['foo(...styles);', 'spread', 'spread into another value'],
    ['const el = <div {...styles} />;', 'spread', 'spread into another value'],
    [
      'const { container, ...rest } = styles;',
      'rest',
      'copied with a rest element',
    ],
  ];

  for (const specifier of ['styles', '* as styles']) {
    const imp = `import ${specifier} from './button.module.css';`;

    jsxTester.run(`indirect access (${specifier})`, rule, {
      valid: [
        `${imp} const a = styles.container;`,
        `${imp} const a = styles?.container;`,
        `${imp} const a = <div className={styles.container} />;`,
        `${imp} const { container, button: b } = styles;`,
        `${imp} if (typeof styles === 'object') {}`,
        // A parameter that shadows the import is a different variable.
        `${imp} function render(styles) { return foo(styles); }`,
        // Non-module CSS and non-CSS imports are ignored.
        `import styles from './global.css'; foo(styles);`,
        `import styles from './theme'; foo(styles);`,
        // Each pattern is allowed by its own option.
        ...escapeCases.map(([code, kind]) => ({
          code: `${imp} ${code}`,
          options: [{ allow: [kind] }],
        })),
      ],
      invalid: [
        ...escapeCases.map(([code, , usage]) => ({
          code: `${imp} ${code}`,
          errors: [indirect(usage)],
        })),
        // An allow option covers only its own pattern.
        {
          code: `${imp} foo(styles); const s = styles;`,
          options: [{ allow: ['argument'] }],
          errors: [indirect('assigned to another variable or property')],
        },
        // Uses with no category are always reported.
        ...[
          'const s = [styles];',
          'const s = { s: styles };',
          'const s = cond ? styles : other;',
          'const s = other || styles;',
          'const [first] = styles;',
          'for (const key in styles) {}',
          'const el = <div>{styles}</div>;',
        ].map((code) => ({
          code: `${imp} ${code}`,
          options: [
            {
              allow: [
                'computed-destructuring',
                'argument',
                'jsx-prop',
                'alias',
                'return',
                'export',
                'spread',
                'rest',
              ],
            },
          ],
          errors: [indirect('used as a value')],
        })),
        {
          code: `${imp} foo(styles); bar(styles);`,
          errors: [
            indirect('passed as a function argument'),
            indirect('passed as a function argument'),
          ],
        },
      ],
    });
  }

  jsxTester.run('indirect access message text', rule, {
    valid: [],
    invalid: [
      {
        code: `import css from './button.module.css'; render(css);`,
        errors: [
          {
            message:
              'The CSS module object "css" is passed as a function argument, ' +
              'so the classes read from it cannot be checked. Read classes ' +
              'directly ("css.className") instead.',
            line: 1,
            column: 47,
          },
        ],
      },
    ],
  });

  jsxTester.run('named imports are not the styles object', rule, {
    valid: [`import { container } from './button.module.css'; foo(container);`],
    invalid: [
      {
        code: `import styles, { container } from './button.module.css';
               foo(container); foo(styles);`,
        errors: [indirect('passed as a function argument')],
      },
    ],
  });

  // Dynamic keys are the rule's core check, and uses with no category have no
  // option, so neither can be allowed.
  it('rejects allow values that are not options', () => {
    const linter = new Linter();
    for (const value of ['dynamic-key', 'other']) {
      expect(() =>
        linter.verify('const a = 1;', {
          plugins: { 'css-modules-next': { rules: { r: rule } } },
          rules: { 'css-modules-next/r': ['error', { allow: [value] }] },
        })
      ).toThrow(/allow/);
    }
  });
});
