# Repository Guidelines

## Project Structure

- `src/` contains the TypeScript sources of the build pipeline (`build.ts`), Mini Program runtime and WXML generation, and browser renderer (`web.ts`); `npm run build` compiles them to `dist/` with tsc. Expo routing lives in `src/router/` and compatibility shims in `src/shims/`. The CLI entry point is `bin/react-native-weapp.mjs`.
- `examples/` holds the dashboard, component showcase, and standalone Expo integration. Example assets live alongside the demos, such as `examples/swatch.png`. Tests and fixtures live in `test/` and `test/fixtures/`.
- `docs/` contains compatibility and verification notes. Research prototypes live in `expo-weapp-research/`. Keep generated `dist-*` directories out of commits.

## Build and Development

Use npm with Node 20.19+ in the 20.x series or Node 22.12+. Run these commands from the repository root.

- `npm ci` installs dependencies from the lockfile.
- `npm run build:example` builds the dashboard in `dist-weapp/`. `npm run build:components` builds the component demo in `dist-weapp-components/`.
- `npm run build:showcase` builds `dist-weapp-showcase/` and `dist-web-showcase/`. Import the Mini Program output in WeChat Developer Tools. Serve the browser preview with `python3 -m http.server 4173 --directory dist-web-showcase`.

## Coding Style

Use two-space indentation, single quotes, and semicolons. Follow existing ESM conventions, including explicit extensions on relative imports. Use kebab-case for multiword module names and PascalCase for React components. Match nearby formatting. The project has no configured linter or formatter. Update the corresponding `types/*.d.ts` declaration when changing public exports, and check both renderers when changing shared host props or events.

## Testing

Run `npm test` for the full suite (it runs `npm run build` first, since pipeline tests exercise `dist/`) or `node --import tsx --test test/styles.test.ts` for one file. Name tests `test/<feature>.test.ts` and use `node:test` with `node:assert/strict`. Run `npm run typecheck` for the strict TypeScript check of `src/` and `test/`. Integration tests exercise generated bundles with mocked WeChat APIs. CI runs the suite and example builds on Node 20 and 22 and checks the Expo integration separately. CI sets no coverage threshold.

## Commits and Pull Requests

Follow the history's Conventional Commit prefixes, such as `fix:`, `feat:`, `perf:`, and `chore:`. Summarize the change and list verification steps in the pull request. Link related issues when available and include screenshots for visible changes.
