# eslint-plugin-css-modules-next

[![CircleCI](https://img.shields.io/circleci/build/gh/stevegcarpenter/eslint-plugin-css-modules-next/main)](https://dl.circleci.com/status-badge/redirect/gh/stevegcarpenter/eslint-plugin-css-modules-next/tree/main)
[![npm](https://img.shields.io/npm/v/eslint-plugin-css-modules-next)](https://www.npmjs.com/package/eslint-plugin-css-modules-next)
[![npm](https://img.shields.io/npm/dw/eslint-plugin-css-modules-next)](https://www.npmjs.com/package/eslint-plugin-css-modules-next)
[![license](https://img.shields.io/npm/l/eslint-plugin-css-modules-next)](https://github.com/stevegcarpenter/eslint-plugin-css-modules-next/blob/main/LICENSE)

ESLint plugin for CSS Modules validation. Catches undefined and unused CSS classes, enforces co-location conventions, and disallows dynamic class access patterns that cannot be statically verified.

Supports `.css`, `.scss`, and `.less` module files.

## Motivation

This plugin is inspired by [eslint-plugin-css-modules](https://github.com/atfzl/eslint-plugin-css-modules). That project is no longer maintained and has a number of unresolved issues. `eslint-plugin-css-modules-next` aims to provide the same core functionality while fixing many of the issues that existed with the original plugin.

## Capabilities

**Flat config**
Built for ESLint's flat config (`eslint.config.js`). The legacy `.eslintrc` format is not supported; ESLint 10 removed it.

**Pseudo-class selectors**
Classes referenced inside `:not()`, `:where()`, `:is()`, and `:has()` are correctly treated as local class names. A pattern like `.root { &:not(.selected) { } }` makes `.selected` a valid defined class — `styles.selected` will not produce a false positive. Classes inside `:global()` are correctly excluded since they belong to the global scope.

**Nested classes**
Classes defined in nested rules are each tracked as independent local class names, whether the nesting is CSS-native (`.card { .header { } }`) or a compound selector (`.card .header { }`). Both produce `card` and `header` as defined classes. SCSS and LESS nesting are handled equivalently.

**`import * as styles` syntax**
`import * as styles from './Foo.module.css'` works identically to `import styles from './Foo.module.css'`. All rules apply equally to both forms.

**Named imports and destructuring**
Named imports such as `import { container } from './Foo.module.css'` are checked by `no-undefined-class` and count as usage for `no-unused-class`. Destructuring the import (`const { container } = styles`) also counts as usage for `no-unused-class`.

**Scope-aware references**
Only references that resolve to the CSS module import are checked. A function parameter or local variable that happens to share the import's name (for example, `function render(styles) { ... }`) is a different variable, so its property accesses are ignored by `no-undefined-class`, `no-unused-class`, and `no-dynamic-class-access`. Passing the import into such a function (`render(styles)`) hides which classes are used, so [`no-dynamic-class-access`](#css-modules-nextno-dynamic-class-access) reports it.

**`@keyframes` blocks**
Animation names in `@keyframes` are never treated as CSS class names. A stylesheet that defines `@keyframes spin { }` and uses `animation: spin 1s infinite` will not report `spin` as a defined or unused class.

**`:global` and `:local` scoping**
All three forms of `:global` are correctly handled: the function form (`:global(.Foo)`), the space form (`:global .Foo { }`), and the block form (`:global { .Foo { } }`) each exclude their nested classes from the module's local export set. The function form excludes its entire argument, including nested functions such as `:global(:where(.theme-root).dark-theme)`, while local classes before or after it are still tracked. Within a `:global { }` block, `:local(.foo)` re-enables local scope and the class is included as an export.

**`@value` declarations**
Named values exported via `@value name: value;` are included as valid module exports. `styles.name` backed by a `@value` declaration is treated the same as a class name — the plugin validates both.

**`:export` blocks**
Properties declared inside `:export { }` (the ICSS mechanism for publishing arbitrary values from a CSS module) are included as valid exports. `styles.myProp` backed by `:export { myProp: something; }` is treated the same as a class name.

**Attribute selectors**
Class-like strings that appear as attribute selector values — for example `a[href=".notAClass"]` — are stripped before parsing so they never produce phantom class names.

## Installation

The minimum supported Node.js version is aligned with the minimum required by ESLint.

```sh
npm install --save-dev eslint-plugin-css-modules-next
# or
pnpm add -D eslint-plugin-css-modules-next
# or
yarn add --dev eslint-plugin-css-modules-next
```

## Usage

### Recommended config (flat config)

```js
// eslint.config.js
import cssModules from 'eslint-plugin-css-modules-next';

export default [
  cssModules.configs.recommended,
];
```

The recommended config enables all four rules with the following severity:

| Rule | Severity |
|------|----------|
| `css-modules-next/invalid-css-module-filepath` | error |
| `css-modules-next/no-dynamic-class-access` | error |
| `css-modules-next/no-undefined-class` | error |
| `css-modules-next/no-unused-class` | error |

### Manual config

```js
// eslint.config.js
import cssModules from 'eslint-plugin-css-modules-next';

export default [
  {
    plugins: { 'css-modules-next': cssModules },
    rules: {
      'css-modules-next/invalid-css-module-filepath': 'error',
      'css-modules-next/no-dynamic-class-access': 'error',
      'css-modules-next/no-undefined-class': 'error',
      'css-modules-next/no-unused-class': 'error',
    },
  },
];
```

## Settings

The shared `settings['css-modules-next']` block is plugin-wide configuration consumed by every rule. It currently holds three keys: `localsConvention`, `cacheSize`, and `relativePaths`.

### `localsConvention` (shared)

Type: `"asIs" | "camelCase" | "camelCaseOnly"`
Default: `"asIs"`

`localsConvention` describes how your CSS modules bundler exports kebab-case class names to JavaScript, and it needs to be consistent across both rules. Rather than repeating it in each rule's options (where the two copies can silently drift), set it once in shared settings as a single source of truth:

```js
// eslint.config.js
export default [
  {
    settings: {
      'css-modules-next': { localsConvention: 'camelCase' },
    },
    rules: {
      'css-modules-next/no-undefined-class': 'error',
      'css-modules-next/no-unused-class': 'error',
    },
  },
];
```

Precedence is: a rule's own `localsConvention` option (if set) wins; otherwise the shared `settings` value applies; otherwise the `"asIs"` default. So shared settings apply to every rule, while any single rule can still override the convention for itself. See each rule's [`localsConvention` option](#localsconvention) for the meaning of each value.

### `cacheSize` (shared)

These rules read each CSS module file from disk and parse it to determine its class names. To avoid re-parsing the same file repeatedly (a component with many `styles.x` accesses, and both rules running over the same file), parsed results are cached per file and reused across rules and files within a lint run. Each cache entry is automatically invalidated when the CSS file's modification time changes, so long-running editor/LSP sessions stay correct when a CSS file is edited between lint passes.

The cache is bounded by a small LRU to keep memory flat in long-lived sessions. The default holds **15** files, which comfortably covers typical single-file editor linting. Override it via the shared `settings` object if you run large batch lints and want more cross-file reuse:

```js
// eslint.config.js
export default [
  {
    settings: {
      'css-modules-next': { cacheSize: 15 },
    },
  },
];
```

Set `cacheSize: 0` to disable caching entirely (every lookup re-parses from disk). `cacheSize` is plugin-wide (shared by every rule) rather than a per-rule option, which is why it lives under `settings`. Non-numeric values are ignored. The cap only affects performance — neither eviction nor disabling changes lint results.

Caching is a meaningful speedup since parsing is the dominant cost and scales with the number of class accesses: linting a 150-class / 150-access component (both rules enabled) benchmarks at ~31 ms/lint without caching versus ~1.6–1.8 ms/lint with it — roughly a 17–19× improvement.

### `relativePaths` (shared)

Type: `boolean`
Default: `false`

Controls how the CSS module path is rendered in diagnostic messages. By default, paths are reported as full absolute filesystem paths (e.g. `/Users/you/project/src/Button.module.css`), which some integrated terminals can resolve more reliably into clickable links. Set `relativePaths: true` to report a `./`-prefixed path relative to the project root instead (e.g. `./src/Button.module.css`), which keeps messages shorter and portable across machines:

```js
// eslint.config.js
export default [
  {
    settings: {
      'css-modules-next': { relativePaths: true },
    },
  },
];
```

This affects message text only — it changes neither which classes are reported nor where the diagnostic is anchored. Only a strict boolean `true` enables it; any other value falls back to absolute paths.

## Rules

Errors are surfaced inline in your editor when using the ESLint Extension:

![ESLint error example](images/error.png)

### `css-modules-next/no-undefined-class`

**Severity in recommended:** `error`

Reports when a CSS class is accessed on a CSS module import (via dot notation, a string-literal bracket access such as `styles['container']`, or a named import) but that class is not defined in the corresponding CSS file. Prevents runtime `undefined` values caused by typos or stale references.

```css
/* Button.module.css */
.container { }
.label { }
```

```tsx
import styles from './Button.module.css';

<div className={styles.container} />  // OK
<div className={styles.missing} />    // Error: Class "missing" is not defined in CSS module /path/to/Button.module.css
```

#### Options

##### `localsConvention`

Type: `"asIs" | "camelCase" | "camelCaseOnly"`
Default: `"asIs"`

Controls which property names are considered valid when accessing CSS module classes. This should match the [`localsConvention`](https://github.com/css-modules/postcss-modules#localsconvention) setting in your CSS modules bundler configuration.

- **`"asIs"`** — class names are exported exactly as written in CSS. `styles["my-button"]` is valid; `styles.myButton` is not.
- **`"camelCase"`** — both the original name and its camelCase equivalent are valid. `styles["my-button"]` and `styles.myButton` both work.
- **`"camelCaseOnly"`** — only the camelCase equivalent is valid. `styles.myButton` works; `styles["my-button"]` does not.

```js
// eslint.config.js
export default [
  {
    rules: {
      'css-modules-next/no-undefined-class': ['error', { localsConvention: 'camelCase' }],
    },
  },
];
```

> Prefer setting `localsConvention` once in [shared settings](#localsconvention-shared) so it stays in sync with `no-unused-class`. The per-rule option above overrides the shared value for this rule only.

---

### `css-modules-next/no-unused-class`

**Severity in recommended:** `error`

Reports CSS classes that are defined in a CSS module file but never referenced in the importing TypeScript/JavaScript file. Helps keep CSS files free of dead code.

```css
/* Button.module.css */
.container { }
.label { }
.deprecated { }
```

```tsx
import styles from './Button.module.css';

<div className={styles.container}>   // OK
  <span className={styles.label} />  // OK
</div>
// Error: Class "deprecated" in CSS module /path/to/Button.module.css:3:1 is never used in this file.
```

Sometimes the classes read from a CSS module cannot all be known: the styles object is used in a way the rule cannot follow, such as `render(styles)`, `<Child classes={styles} />` or `const { a, ...rest } = styles`, or a class is read with a dynamic key, such as `styles[name]` or `const { [name]: cls } = styles`. The rule then reports nothing for that CSS module, instead of reporting classes that may be in use. [`no-dynamic-class-access`](#css-modules-nextno-dynamic-class-access) reports those uses.

#### Options

##### `localsConvention`

Type: `"asIs" | "camelCase" | "camelCaseOnly"`
Default: `"asIs"`

Controls which property accesses count as "using" a CSS class. This should match the [`localsConvention`](https://github.com/css-modules/postcss-modules#localsconvention) setting in your CSS modules bundler configuration.

- **`"asIs"`** — a class is considered used only if its original name is accessed. `styles.myButton` does not satisfy `.my-button`.
- **`"camelCase"`** — a class is considered used if either its original name or its camelCase equivalent is accessed. Both `styles["my-button"]` and `styles.myButton` satisfy `.my-button`.
- **`"camelCaseOnly"`** — a class is considered used only if its camelCase equivalent is accessed. `styles.myButton` satisfies `.my-button`; `styles["my-button"]` does not.

```js
// eslint.config.js
export default [
  {
    rules: {
      'css-modules-next/no-unused-class': ['error', { localsConvention: 'camelCase' }],
    },
  },
];
```

> Prefer setting `localsConvention` once in [shared settings](#localsconvention-shared) so it stays in sync with `no-undefined-class`. The per-rule option above overrides the shared value for this rule only.

---

### `css-modules-next/invalid-css-module-filepath`

**Severity in recommended:** `error`

Enforces that a CSS module file is co-located in the same directory as its importing file and shares the same base name. This keeps stylesheets easy to find and makes the relationship between a component and its styles unambiguous.

```
src/
  Button.tsx
  Button.module.css   <- correct
  Card.module.css     <- wrong base name
  styles/
    Button.module.css <- wrong directory
```

```tsx
// In Button.tsx:
import styles from './Button.module.css';        // OK
import styles from './Card.module.css';          // Error: wrong base name
import styles from '../styles/Button.module.css'; // Error: not co-located
```

**Sharing styles between components**

The co-location rule intentionally prevents a single CSS module from being consumed by multiple files. When common base styles need to be shared — a button reset, a spacing utility, a theme mixin — reach for the `composes` keyword rather than importing from a shared module:

```css
/* shared.css (a plain CSS file, not a module) */
.baseButton {
  padding: 8px 16px;
  border-radius: 4px;
  border: none;
  cursor: pointer;
}
```

```css
/* Button.module.css */
.primary {
  composes: baseButton from './shared.css';
  background: blue;
  color: white;
}

.secondary {
  composes: baseButton from './shared.css';
  background: transparent;
  border: 1px solid blue;
}
```

The shared styles are defined once; each component module composes from them without the plugin needing to track cross-file dependencies.

> **Note:** If you disable `invalid-css-module-filepath` and import the same CSS module into multiple files, the accuracy of `no-unused-class` will degrade. The plugin checks each importing file in isolation — a class that goes unreferenced in one file will be reported as unused even if it is used in another. Co-location is what makes the one-to-one relationship between a CSS module and its consumer reliable enough to enforce unused class detection.

---

### `css-modules-next/no-dynamic-class-access`

**Severity in recommended:** `error`

Disallows any use of a CSS module import that hides which class names are read. Every class access has to be visible in the source, so that `no-undefined-class` can catch typos and `no-unused-class` can tell which classes are unused.

The import may only be used to read classes by name:

```tsx
import styles from './Button.module.css';

styles.container                      // OK — dot notation
styles['container']                   // OK — static string literal
const { container, label } = styles;  // OK — static destructuring
typeof styles                         // OK — reads no class
type Keys = keyof typeof styles;      // OK — TypeScript type position
```

Two kinds of use are reported:

- **Dynamic keys**, where the class name is only known at runtime: `styles[name]`, `styles[getClass()]`, `` styles[`${x}Button`] `` and `const { [name]: cls } = styles`.
- **Indirect access**, where the styles object is passed somewhere else and classes are read from it there: `render(styles)`, `<Child classes={styles} />`, `const s = styles`, `export default styles`, `{ ...styles }` and similar.

**Why these are banned**

When the property key is a runtime value, there is no way to know which class names will actually be accessed without executing the code. When the styles object itself is passed on, the classes are read in code the plugin does not follow: another function, another component, or another file. Either way, the plugin can no longer verify that the accessed classes exist, or detect which CSS classes are unused. The two core rules of this plugin both rely on being able to enumerate every class access statically.

If the styles object is passed on or read with a dynamic key, `no-unused-class` reports nothing for that CSS module rather than reporting classes that may be in use. This happens whether or not the pattern is allowed with the [`allow` option](#allow).

#### Alternatives

Each reported pattern has an alternative the plugin can check.

**Dynamic key** (`styles[variant]`): use a `switch` statement, or an explicit map, to convert the dynamic value into a known class reference.

```tsx
// Error
const cls = styles[variant];

// OK
function getButtonClass(variant: 'primary' | 'secondary' | 'ghost') {
  switch (variant) {
    case 'primary':   return styles.primaryButton;
    case 'secondary': return styles.secondaryButton;
    case 'ghost':     return styles.ghostButton;
  }
}
```

Every branch references a class name that the plugin can verify statically, so typos and stale references are still caught.

**Computed destructuring key** (`const { [variant]: cls } = styles`): this is a dynamic key in another form. Use the same `switch`, or destructure with static keys.

```tsx
// Error
const { [variant]: cls } = styles;

// OK
const { primaryButton, secondaryButton } = styles;
const cls = variant === 'primary' ? primaryButton : secondaryButton;
```

**Function argument** (`render(styles)`): pass the classes the function needs, not the whole object. To pass several, use an object of named classes.

```tsx
// Error
function Header(styles) {
  return <h1 className={styles.title}>Hey</h1>;
}
Header(styles);

// OK
function Header(className: string) {
  return <h1 className={className}>Hey</h1>;
}
Header(styles.title);

// OK — several classes
Card({ root: styles.card, title: styles.cardTitle });
```

**`classnames/bind`** (`classNames.bind(styles)`): class names passed to `cx('foo')` are plain strings the plugin cannot link to the CSS. Pass the classes to `classnames` (or `clsx`) directly.

```tsx
// Error
import classNames from 'classnames/bind';
const cx = classNames.bind(styles);
<div className={cx('button', { active: isActive })} />

// OK
import classNames from 'classnames';
<div className={classNames(styles.button, { [styles.active]: isActive })} />
```

**JSX prop** (`<Child classes={styles} />`): pass the classes the child needs. If the child uses many of them, give it its own CSS module instead.

```tsx
// Error
<Child classes={styles} />

// OK
<Child className={styles.child} />
<Child classes={{ root: styles.childRoot, title: styles.childTitle }} />
```

**Alias** (`const s = styles`): use the import directly. For a shorter name, rename the import.

```tsx
// Error
const s = styles;
<div className={s.container} />

// OK
import s from './Button.module.css';
<div className={s.container} />
```

**Return value** (`return styles`): return the class, not the object.

```tsx
// Error
function getStyles() {
  return styles;
}
<div className={getStyles().container} />

// OK
function getContainerClass() {
  return styles.container;
}
<div className={getContainerClass()} />
```

**Export** (`export default styles`): import the CSS module in each file that uses it, where the plugin checks it. To share particular classes, export those.

```tsx
// Error
export default styles;

// OK — in the file that uses the classes
import styles from './Button.module.css';

// OK — share particular classes
export const buttonClass = styles.button;
```

**Spread** (`{ ...styles, extra: 'x' }`): build the object from named classes.

```tsx
// Error
const classes = { ...styles, extra: 'x' };

// OK
const classes = { root: styles.root, label: styles.label, extra: 'x' };
```

**Rest element** (`const { container, ...rest } = styles`): destructure only the classes you use.

```tsx
// Error
const { container, ...rest } = styles;

// OK
const { container, label, icon } = styles;
```

**Any other use**, such as `cond ? styles : otherStyles`, `[styles]`, or a TypeScript cast or non-null assertion (`(styles as Record<string, string>)[key]`, `styles!.container`): read the class at each place instead.

```tsx
// Error
const s = isCompact ? compactStyles : styles;
<div className={s.container} />

// OK
<div className={isCompact ? compactStyles.container : styles.container} />
```

#### Options

##### `allow`

Type: `Array<"computed-destructuring" | "argument" | "jsx-prop" | "alias" | "return" | "export" | "spread" | "rest">`
Default: `[]`

Patterns to stop reporting. Use it when a codebase depends on one of these patterns, such as `classNames.bind(styles)`, and cannot move away from it yet. Classes read through an allowed pattern are still not checked: `no-undefined-class` does not see them, and `no-unused-class` reports nothing for the CSS module.

| Value | Allows |
|-------|--------|
| `computed-destructuring` | `const { [name]: cls } = styles` |
| `argument` | `render(styles)`, `classNames.bind(styles)`, `Object.keys(styles)` |
| `jsx-prop` | `<Child classes={styles} />` |
| `alias` | `const s = styles`, `obj.s = styles` |
| `return` | `return styles`, `() => styles` |
| `export` | `export default styles`, `export { styles }` |
| `spread` | `{ ...styles }`, `foo(...styles)`, `<div {...styles} />` |
| `rest` | `const { container, ...rest } = styles` |

```js
// eslint.config.js
export default [
  {
    rules: {
      'css-modules-next/no-dynamic-class-access': [
        'error',
        { allow: ['argument', 'jsx-prop'] },
      ],
    },
  },
];
```

`styles[name]` cannot be allowed, because it is the rule's core check; turn the rule off to allow it. Uses with no category, such as `cond ? styles : other`, cannot be allowed either; disable them line by line with an `eslint-disable` comment.

## License

MIT
