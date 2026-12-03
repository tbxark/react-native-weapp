# Repository Guidelines

## Project Structure

- `src/` contains the `react-native-weapp` facade. `packages/host-spec`, `runtime`, `components`, `shims`, `cli`, and `web` own their corresponding TypeScript sources; `pnpm run build` compiles their `dist/` outputs and the facade. Router runtime lives in `packages/runtime/src/router/`, with scanning in `packages/cli/src/router/`. The facade CLI entry point remains `dist/cli.js`.
- `examples/` holds the dashboard, component showcase, and standalone Expo integration. Example assets live alongside the demos, such as `examples/swatch.png`. Tests and fixtures live in `test/` and `test/fixtures/`.
- `docs/` contains compatibility and verification notes. Research prototypes live in `docs/expo-weapp-research/`. Keep generated `dist-*` directories out of commits.

## Build and Development

Use pnpm 12.25.1 with Node 20.19+ in the 20.x series or Node 22.12+. Run these commands from the repository root.

- `pnpm install --frozen-lockfile` installs dependencies from the lockfile.
- `pnpm run build:example` builds the dashboard in `dist-weapp/`. `pnpm run build:components` builds the component demo in `dist-weapp-components/`.
- `pnpm run build:showcase` builds `dist-weapp-showcase/` and `dist-web-showcase/`. Import the Mini Program output in WeChat Developer Tools. Serve the browser preview with `python3 -m http.server 4173 --directory dist-web-showcase`.
- Build first, then run `pnpm run pack:facade <existing-directory>` to create a normalized facade tarball containing the six internal packages.

## Coding Style

Use two-space indentation, single quotes, and semicolons. Follow existing ESM conventions, including explicit extensions on relative imports. Use kebab-case for multiword module names and PascalCase for React components. Oxlint enforces correctness rules and Oxfmt formats code with two spaces, single quotes, semicolons and a 120-column target; run `pnpm run lint` and `pnpm run fmt:check` after editing. Update the corresponding `types/*.d.ts` declaration when changing public exports, and check both renderers when changing shared host props or events.

## Testing

Run `pnpm test` for the full suite (it runs `pnpm run build` first, since pipeline tests exercise package and facade `dist/`) or `node --import tsx --test test/styles.test.ts` for one file. Name tests `test/<feature>.test.ts` and use `node:test` with `node:assert/strict`. Run `pnpm run typecheck` for the strict TypeScript check of packages, `src/`, `test/`, and scripts. `pnpm run lint` checks correctness rules; `pnpm run fmt` rewrites code and `pnpm run fmt:check` verifies formatting. Integration tests exercise generated bundles with mocked WeChat APIs. CI runs lint, the suite and example builds on Node 20 and 22 and checks the Expo integration separately. CI sets no coverage threshold.

## Commits and Pull Requests

Follow the history's Conventional Commit prefixes, such as `fix:`, `feat:`, `perf:`, and `chore:`. Summarize the change and list verification steps in the pull request. Link related issues when available and include screenshots for visible changes.
