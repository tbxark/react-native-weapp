# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

`react-native-weapp` compiles React Native (0.88 API surface) / Expo apps into real WeChat Mini Program projects (not a WebView wrapper), plus an optional browser preview build. User code keeps `import { View } from 'react-native'`; the CLI rewrites that import at bundle time. Docs are in Chinese (README.md); `SPEC.md` and `docs/expo-weapp-research/` are the original research/prototypes, not shipping code.

## Commands

TypeScript sources live in the `src/` facade and six `packages/*/src/` workspaces, compiled to their respective `dist/` directories with tsc. The hand-written public type surface remains in `types/`; package declarations are generated at build time. Use pnpm 12.25.1, Node ^20.19 or >=22.12 and React 19.3.0 (pinned peer dep); there is no linter.

```sh
pnpm install --frozen-lockfile
pnpm test                                          # pnpm run build && node --import tsx --test test/*.test.ts
node --import tsx --test test/styles.test.ts        # single test file (after pnpm run build)
node --import tsx --test --test-name-pattern="regex" test/pipeline.test.ts
pnpm run build                                     # compiles package and facade sources to dist/
pnpm run typecheck                                 # strict check for packages, facade, tests and scripts
pnpm run lint                                      # Oxlint correctness rules
pnpm run fmt:check                                 # Oxfmt formatting check (pnpm run fmt writes)
pnpm run build:example                             # builds weapp.config.mjs -> dist-weapp/
pnpm run build:components                          # builds examples/Components.tsx -> dist-weapp-components/
pnpm run build:showcase                            # builds Mini Program and Web showcase
pnpm run pack:facade <existing-directory>          # packs normalized bundled internal packages
node dist/cli.js <config.mjs>                      # build any config
```

`weapp.verify.config.mjs` (outputs `dist-weapp-verify/`, `dist-web-verify/`) builds `examples/Verify.tsx` for manual DevTools verification. Generated `dist-*` dirs, `.probe-wx/`, `.pnpm-store/`, `docs/expo-weapp-research/repos/` and AI tool dirs are gitignored. `types/index.d.ts` is the hand-written public type surface — update it when adding exports.

## Architecture

**Build pipeline (`packages/cli/src/build.ts`, `buildWeapp(config, cwd)`)**: for each config `pages` entry (or each route scanned from `router.appDir`) it writes a generated entry file into a staging dir, then runs **rolldown** (CJS, minified, code-split) over all entries at once. Output is staged then atomically swapped into `outDir`; a `.react-native-weapp` marker file is how it knows a directory is safe to overwrite (it refuses non-empty unmarked dirs). Key bundle-time rules live in `modulePolicyPlugin`:
- `react-native` is aliased to the compiled components entry (`packages/components/src/index.ts`); `react-native/Libraries|src/...` deep imports map via `rnInternalExports` to the compiled `packages/components/src/apis/rn-internals.ts`, unknown ones become throw-on-call stubs (`packages/cli/src/build/stub.ts`) with a build warning.
- Resolution order: user `alias` > built-in shim (`packages/shims/src/shims/index.ts` `shimMap`, exact package names only) > original package. `exclude` and `defaultExcludes` produce stubs that only throw when called.
- Extension order is `.weapp.*`, `.native.*`, then plain. Images/fonts are copied to `assets/` by content hash (`imagesPlugin`).
- Missing `react-native` exports are tolerated (`shimMissingExports`) and summarized in one warning; other unresolved imports and Flow-typed packages are hard errors. Optional `reactCompiler` is off by default and transforms only eligible application sources on both targets.
- Compile-time constants: `define`, `EXPO_PUBLIC_*` env (`env`), `expoConfig` from app.json, and `__RN_WEAPP_UNIT__`/`__RN_WEAPP_RPX_RATIO__`.
- The same pipeline builds the web preview (`platform: 'browser'`, IIFE, `packages/web/src/web/web-runtime.ts` hash router) when `web` is set.

**Runtime rendering (WeChat)**: a custom `react-reconciler` host (`packages/runtime/src/runtime/renderer.ts`) builds an in-memory node tree instead of touching a DOM. Components in `packages/components/src/components/primitives.ts`, `lists.ts`, `platform-components.ts` etc. render to a small fixed set of host types declared in `packages/host-spec/src/host.ts` (including view, text, video, map and web-view); **WXML cannot be dynamic**, so `host.ts` lists the attributes/events bound by WXML; wrappers must filter attributes before serialization, and `packages/cli/src/build/template.ts` generates `templates/node.wxml` from it. Adding a host prop or event means editing `host.ts` (and the web side in `packages/web/src/web/web.ts`), not just the component.
- `packages/runtime/src/runtime/page.ts` `createPage` mounts the React root in `Page.onLoad`; each commit is diffed (`packages/runtime/src/runtime/diff.ts`) into a minimal `setData` path patch. Commits of one turn are coalesced: the holder's `dispatch` flushes pending work when an event returns, other commits flush in a microtask, and nothing is sent after unload.
- WXML templates are recursive only to `templateDepth` (16). Deeper subtrees are split into `rn-segment` custom components (`packages/runtime/src/runtime/segments.ts`, uses `virtualHost`, needs base lib 2.11.2+), which have their own `setData` and a global `registry`. `onLayout` measurement (`createSelectorQuery`) is also coordinated across page and segments there.
- `packages/components/src/components/styles.ts` converts RN style objects to CSS strings (px or rpx). `animated.ts` is JS-driven only (every frame = React commit + setData). `lists.ts` windowizes FlatList/SectionList on top of ScrollView with estimated sizes.
- `packages/components/src/apis/apis.ts` / `rn-extra.ts` map RN APIs (Dimensions, Alert, Linking, ...) onto `wx.*`, guarded by `typeof wx === 'undefined'` so they also run under Node tests and the web build.

**Web preview (`packages/web/src/web/web.ts`)**: a second renderer that mounts the same components to real DOM (jsdom in tests). Anything touching host nodes must work in both renderers.

**Shims (`packages/shims/src/shims/`)**: one file per Expo/RN-ecosystem package, implemented over `wx.*` where available (file system, image picker, svg → data-URI image, etc.); secure-store fails closed because no equivalent secure backend exists. The README table documents each shim's known gaps; keep it in sync when changing a shim.

**Expo Router (`packages/runtime/src/router/`, `packages/shims/src/shims/expo-router.ts`)**: with `router.appDir` set, `packages/cli/src/router/scan.ts` turns the file-based route tree into WeChat page paths (collision = build error), `page.ts` wraps each page with nested `_layout` components via `Slot`, and `router.ts` maps `push/replace/navigate/back` onto `wx.navigateTo/redirectTo/switchTab/reLaunch` (respecting the 10-page stack limit; tab pages can't take query so params are stashed). Route data is injected through the virtual module `react-native-weapp:router-manifest`.

## Testing notes

Tests use `node:test` + `node:assert/strict`. `test/pipeline.test.ts`, `router-integration.test.ts` and `shims-integration.test.ts` build real projects from temp fixtures through the CLI and execute the compiled `.js` with `node:vm` against a fake `wx`/`Page`/`Component`. Unit tests (`shims.test.ts`, `animated`, `lists`, `styles`, ...) import package sources directly. `test/fixtures/pawdays-surface` is a real-app import surface used for compatibility checks (see `docs/pawdays-compatibility-report.md`).

## Mini Program gotchas

- `docs/wx-api-verification.md` records behavior verified in WeChat DevTools (iOS simulator only; not real devices/Android). Notable: never use `instanceof ArrayBuffer` (different JS realm); `wx.loadFontFace` cannot load package-relative paths, only data URIs/remote URLs.
- `Platform.OS` is always `'weapp'`, including in the web preview.
