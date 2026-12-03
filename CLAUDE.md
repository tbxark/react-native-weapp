# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

`react-native-weapp` compiles React Native (0.88 API surface) / Expo apps into real WeChat Mini Program projects (not a WebView wrapper), plus an optional browser preview build. User code keeps `import { View } from 'react-native'`; the CLI rewrites that import at bundle time. Docs are in Chinese (README.md); `SPEC.md` and `expo-weapp-research/` are the original research/prototypes, not shipping code.

## Commands

TypeScript sources in `src/` compiled to `dist/` with tsc (strict, no declaration emit; the hand-written public type surface lives in `types/`), no linter. Node ^20.19 or >=22.12, React 19.3.0 (pinned peer dep).

```sh
npm test                                          # npm run build && node --import tsx --test test/*.test.ts
node --import tsx --test test/styles.test.ts      # single test file (after npm run build)
node --import tsx --test --test-name-pattern="regex" test/pipeline.test.ts   # single test by name
npm run build                                     # compiles src/**/*.ts -> dist/ (required before tests/CLI)
npm run typecheck                                 # strict tsc --noEmit for src and test
npm run build:example                             # builds weapp.config.mjs -> dist-weapp/
npm run build:components                          # builds examples/Components.tsx -> dist-weapp-components/
npm run build:showcase                            # builds the tabbed component/feature showcase -> dist-weapp-showcase/ and dist-web-showcase/
node bin/react-native-weapp.mjs <config.mjs>      # build any config (CLI takes exactly one config path)
```

`weapp.verify.config.mjs` (outputs `dist-weapp-verify/`, `dist-web-verify/`) builds `examples/Verify.tsx` for manual DevTools verification. Generated `dist-*` dirs, `.probe-wx/`, `.pnpm-store/`, `expo-weapp-research/repos/` and AI tool dirs are gitignored. `types/index.d.ts` is the hand-written public type surface — update it when adding exports.

## Architecture

**Build pipeline (`src/build.ts`, `buildWeapp(config, cwd)`)**: for each config `pages` entry (or each route scanned from `router.appDir`) it writes a generated entry file into a staging dir, then runs **rolldown** (CJS, minified, code-split) over all entries at once. Output is staged then atomically swapped into `outDir`; a `.react-native-weapp` marker file is how it knows a directory is safe to overwrite (it refuses non-empty unmarked dirs). Key bundle-time rules live in `modulePolicyPlugin`:
- `react-native` is aliased to `src/index.ts`; `react-native/Libraries|src/...` deep imports map via `rnInternalExports` to `src/rn-internals.ts`, unknown ones become throw-on-call stubs (`src/stub.ts`) with a build warning.
- Resolution order: user `alias` > built-in shim (`src/shims/index.js` `shimMap`, exact package names only) > original package. `exclude` and `defaultExcludes` produce stubs that only throw when called.
- Extension order is `.weapp.*`, `.native.*`, then plain. Images/fonts are copied to `assets/` by content hash (`imagesPlugin`).
- Missing `react-native` exports are tolerated (`shimMissingExports`) and summarized in one warning; other unresolved imports and Flow-typed packages are hard errors.
- Compile-time constants: `define`, `EXPO_PUBLIC_*` env (`env`), `expoConfig` from app.json, and `__RN_WEAPP_UNIT__`/`__RN_WEAPP_RPX_RATIO__`.
- The same pipeline builds the web preview (`platform: 'browser'`, IIFE, `src/web-runtime.ts` hash router) when `web` is set.

**Runtime rendering (WeChat)**: a custom `react-reconciler` host (`src/renderer.ts`) builds an in-memory node tree instead of touching a DOM. Components in `src/primitives.ts`, `lists.js`, `platform-components.js` etc. render to a small fixed set of host types declared in `src/host.ts` (view/text/image/input/textarea/switch/button/progress/scroll-view); **WXML cannot be dynamic**, so `host.js` is the single allow-list of attributes/events that cross the `setData` boundary, and `src/template.ts` generates `templates/node.wxml` from it. Adding a host prop or event means editing `host.js` (and the web side in `src/web.ts`), not just the component.
- `src/page.ts` `createPage` mounts the React root in `Page.onLoad`; each commit is diffed (`src/diff.ts`) into a minimal `setData` path patch. Commits of one turn are coalesced: the holder's `dispatch` flushes pending work when an event returns, other commits flush in a microtask, and nothing is sent after unload.
- WXML templates are recursive only to `templateDepth` (16). Deeper subtrees are split into `rn-segment` custom components (`src/segments.ts`, uses `virtualHost`, needs base lib 2.11.2+), which have their own `setData` and a global `registry`. `onLayout` measurement (`createSelectorQuery`) is also coordinated across page and segments there.
- `src/styles.ts` converts RN style objects to CSS strings (px or rpx). `animated.js` is JS-driven only (every frame = React commit + setData). `lists.js` windowizes FlatList/SectionList on top of ScrollView with estimated sizes.
- `src/apis.ts` / `rn-extra.js` map RN APIs (Dimensions, Alert, Linking, ...) onto `wx.*`, guarded by `typeof wx === 'undefined'` so they also run under Node tests and the web build.

**Web preview (`src/web.ts`)**: a second renderer that mounts the same components to real DOM (jsdom in tests). Anything touching host nodes must work in both renderers.

**Shims (`src/shims/`)**: one file per Expo/RN-ecosystem package, implemented over `wx.*` where available (file system, image picker, svg → data-URI image, etc.); secure-store fails closed because no equivalent secure backend exists. The README table documents each shim's known gaps; keep it in sync when changing a shim.

**Expo Router (`src/router/`, `src/shims/expo-router.js`)**: with `router.appDir` set, `scan.js` turns the file-based route tree into WeChat page paths (collision = build error), `page.js` wraps each page with nested `_layout` components via `Slot`, and `router.js` maps `push/replace/navigate/back` onto `wx.navigateTo/redirectTo/switchTab/reLaunch` (respecting the 10-page stack limit; tab pages can't take query so params are stashed). Route data is injected through the virtual module `react-native-weapp:router-manifest`.

## Testing notes

Tests use `node:test` + `node:assert/strict`. `test/pipeline.test.ts`, `router-integration.test.ts` and `shims-integration.test.ts` build real projects from temp fixtures through the CLI and execute the compiled `.js` with `node:vm` against a fake `wx`/`Page`/`Component`. Unit tests (`shims.test.ts`, `animated`, `lists`, `styles`, ...) import `src/` directly. `test/fixtures/pawdays-surface` is a real-app import surface used for compatibility checks (see `docs/pawdays-compatibility-report.md`).

## Mini Program gotchas

- `docs/wx-api-verification.md` records behavior verified in WeChat DevTools (iOS simulator only; not real devices/Android). Notable: never use `instanceof ArrayBuffer` (different JS realm); `wx.loadFontFace` cannot load package-relative paths, only data URIs/remote URLs.
- `Platform.OS` is always `'weapp'`, including in the web preview.
