// ESLint 9 flat config. typescript-eslint "recommended" (not type-checked, to
// keep linting fast) plus the classic React Hooks rules (rules-of-hooks as an
// error, exhaustive-deps as a warning). The React Compiler rules that
// eslint-plugin-react-hooks 7 adds to its own "recommended" preset are not
// enabled: they flag the deliberate "latest value in a ref" pattern used by
// the surface hook and widgets.
const js = require("@eslint/js")
const tseslint = require("typescript-eslint")
const reactHooks = require("eslint-plugin-react-hooks")
const globals = require("globals")

module.exports = tseslint.config(
  {
    ignores: ["dist/**", "examples/**", "public/**", "node_modules/**", "coverage/**"]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    plugins: { "react-hooks": reactHooks },
    languageOptions: {
      globals: { ...globals.browser }
    },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      // Unused function parameters keep documented callback signatures
      // (e.g. onDraw's typeface); underscore-prefix anything else on purpose.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { args: "none", varsIgnorePattern: "^_", caughtErrors: "none" }
      ]
    }
  },
  {
    files: ["**/*.{js,cjs,mjs}", "bin/**", "*.config.*"],
    languageOptions: {
      globals: { ...globals.node }
    },
    rules: {
      "@typescript-eslint/no-require-imports": "off"
    }
  },
  {
    files: ["test/**"],
    languageOptions: {
      globals: { ...globals.node }
    }
  }
)
