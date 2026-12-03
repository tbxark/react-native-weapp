import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { stubModuleCode } from './stub.js';
import { components, rnInternals } from './paths.js';

const rnInternalExports = new Map(
  Object.entries({
    'Libraries/Utilities/codegenNativeComponent': 'codegenNativeComponent',
    'Libraries/ReactNative/requireNativeComponent': 'requireNativeComponent',
    'Libraries/Components/TextInput/TextInputState': 'TextInputState',
    'Libraries/ReactNative/AppContainer': 'AppContainer',
    'Libraries/Pressability/PressabilityDebug': 'PressabilityDebug',
    'Libraries/Utilities/Platform': 'Platform',
    'Libraries/StyleSheet/StyleSheet': 'StyleSheet',
    'Libraries/Utilities/useColorScheme': 'useColorScheme',
    'Libraries/Utilities/Dimensions': 'Dimensions',
    'Libraries/Components/View/View': 'View',
    'Libraries/Text/Text': 'Text',
    'Libraries/Image/Image': 'Image',
    'Libraries/Utilities/PixelRatio': 'PixelRatio',
    'Libraries/Utilities/Appearance': 'Appearance',
    'Libraries/Components/Keyboard/Keyboard': 'Keyboard',
    'Libraries/Animated/Animated': 'Animated',
    'Libraries/Animated/Easing': 'Easing',
  }),
);
export const fixedAliases = new Set(['react-native', 'react', 'react/jsx-runtime', 'react/jsx-dev-runtime']);
export const shimLimitations: Record<string, string> = {
  'expo-secure-store': 'is unavailable; storage operations fail rather than use unencrypted storage',
  'expo-clipboard':
    'supports plain text via wx clipboard APIs; HTML, sensitive flags, images, typed URLs and change listeners are unavailable; Web operations fail',
  'expo-location':
    'requires explicit location privacy declarations; foreground watches reacquire WGS84 fixes and require exclusive ownership of wx continuous location; native intervals, background tasks, geocoding and heading are unavailable; Web operations fail',
  'expo-camera':
    'embeds one ready camera in the active Page outside segments; raw photos require skipProcessing; recording requires an explicit 1–300 second limit; processing, scanners, zoom, lenses and Web camera access are unavailable',
  'expo-image-picker':
    'camera permissions check scope and WeChat APP settings; library read permission, editing, EXIF/base64 and exact compression are unavailable; video capture requires an explicit 3–60 second limit; Web operations fail',
  'expo-av':
    'legacy Video uses a Page-owned video host and Sound uses InnerAudioContext; async playback waits for native events; recording, background audio and session policy are unavailable; Web audio fails',
  'expo-video':
    'VideoView requires one mounted view per player, outside segments; metadata is not playback readiness; system PiP, AirPlay, DRM, caching, tracks and per-player volume are unavailable; Web uses HTML video',
  'expo-sharing':
    'OS-wide file sharing and incoming-share intents are unavailable; wx.shareFileMessage only forwards files within WeChat and is not substituted',
  'expo-web-browser':
    'system browser lifecycle and auth sessions are unavailable; web-view is not an equivalent authentication session and Web operations also fail',
  'expo-media-library':
    'SDK 58 Asset/Album/Query and library read access are unavailable; explicit write-only permissions are supported; use /legacy for local image or mp4 saving',
  'expo-media-library/legacy':
    'only write-only permissions and saving resolved WeChat image or mp4 paths are supported; no asset IDs, enumeration, album operations or Web access',
  'expo-notifications':
    'Expo push tokens, OS permissions, local scheduling, channels and notification listeners are unavailable; WeChat subscription messages require explicit template consent and server delivery',
  'react-native-gesture-handler': 'gestures do not fire',
  '@react-native-community/datetimepicker': 'supports declarative date and time modes; Android dialogs are unavailable',
};

function stubId(name: any) {
  return `\0react-native-weapp-stub:${name}`;
}

function barePackageName(value: any) {
  return !value.includes('/') || /^@[^/]+\/[^/]+$/.test(value);
}

function pathWithoutExtension(value: any) {
  return value.replace(/\\/g, '/').replace(/\.(?:tsx?|jsx?|json)$/i, '');
}

function specifierMatch(rule: any, source: any) {
  if (rule.endsWith('/')) return source.startsWith(rule);
  return source === rule || source.startsWith(`${rule}/`);
}

function pathMatch(rule: any, resolved: any) {
  if (barePackageName(rule)) return false;
  const wanted = pathWithoutExtension(rule);
  const actual = pathWithoutExtension(resolved);
  return actual === wanted || actual.endsWith(`/${wanted}`);
}

function exclusionMatch(rule: any, value: any, matchString: any) {
  if (typeof rule === 'string') return matchString(rule, value);
  rule.lastIndex = 0;
  return rule.test(value);
}

export function validateCompilerRuntime(alias: Record<string, unknown>, exclude: (string | RegExp)[]) {
  const name = 'react/compiler-runtime';
  const runtime = createRequire(import.meta.url).resolve(name);
  if (Object.keys(alias).some((key) => specifierMatch(key, name)))
    throw new Error('alias cannot override the fixed react/compiler-runtime mapping when reactCompiler is enabled.');
  if (
    exclude.some((rule) => {
      const copy = typeof rule === 'string' ? rule : new RegExp(rule);
      return exclusionMatch(copy, name, specifierMatch) || exclusionMatch(copy, runtime, pathMatch);
    })
  )
    throw new Error('exclude cannot match react/compiler-runtime when reactCompiler is enabled.');
}

export function modulePolicyPlugin({
  cwd,
  alias = {},
  exclude = [],
  unknownDeep,
  shimAliases = {},
  usedShims,
  stubbedModules,
  compilerRuntime,
}: any) {
  const aliasEntries = (Object.entries(alias) as [string, any][]).sort(([left], [right]) => right.length - left.length);
  const exclusions = exclude.map((rule: any) => (typeof rule === 'string' ? rule : new RegExp(rule)));
  return {
    name: 'react-native-weapp-module-policy',
    async resolveId(this: any, source: any, importer: any): Promise<any> {
      if (compilerRuntime && source === 'react/compiler-runtime') return { id: compilerRuntime };
      const deep = /^react-native\/(Libraries|src)\//.test(source) || source === 'react-native/index';
      if (deep) {
        const path = source.slice('react-native/'.length);
        if (path === 'index') return { id: components };
        const exportName = rnInternalExports.get(path);
        if (exportName) return { id: `\0react-native-weapp-rn-internal:${path}` };
        if (!unknownDeep.has(path)) {
          unknownDeep.add(path);
          console.warn(`[react-native-weapp] stubbed React Native internal import: react-native/${path}`);
        }
        return { id: stubId(`react-native/${path}`) };
      }

      const aliasHit = aliasEntries.find(([key]: any) => specifierMatch(key, source));
      if (aliasHit) {
        const [key, target] = aliasHit;
        if (target === false) {
          stubbedModules.add(source);
          return { id: stubId(source) };
        }
        const rest = source.slice(key.length).replace(/^\//, '');
        const aliased = rest ? `${target.replace(/\/$/, '')}/${rest}` : target;
        const resolvedTarget = /^(?:\.{1,2})?\//.test(aliased) ? resolve(cwd, aliased) : aliased;
        const resolved = await this.resolve(resolvedTarget, importer, { skipSelf: true });
        if (resolved) return resolved;
        return { id: resolvedTarget };
      }
      if (Object.prototype.hasOwnProperty.call(shimAliases, source)) {
        usedShims.add(source);
        return { id: shimAliases[source] };
      }

      if (exclusions.some((rule: any) => exclusionMatch(rule, source, specifierMatch))) {
        stubbedModules.add(source);
        return { id: stubId(source) };
      }
      const resolved = await this.resolve(source, importer, { skipSelf: true });
      if (resolved?.id && exclusions.some((rule: any) => exclusionMatch(rule, resolved.id, pathMatch))) {
        stubbedModules.add(source);
        return { id: stubId(source) };
      }
      return null;
    },
    load(id: any) {
      if (id.startsWith('\0react-native-weapp-stub:')) {
        return { code: stubModuleCode(id.slice('\0react-native-weapp-stub:'.length)), moduleType: 'js' };
      }
      if (id.startsWith('\0react-native-weapp-rn-internal:')) {
        const path = id.slice('\0react-native-weapp-rn-internal:'.length);
        const exportName = rnInternalExports.get(path);
        return { code: `module.exports = require(${JSON.stringify(rnInternals)}).${exportName};`, moduleType: 'js' };
      }
    },
  };
}
