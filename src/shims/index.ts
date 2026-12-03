import { fileURLToPath } from 'node:url';

const shim = (name: any) => fileURLToPath(new URL(`./${name}.js`, import.meta.url));

export const shimMap = {
  expo: shim('expo'),
  'expo-asset': shim('expo-asset'),
  'expo-constants': shim('expo-constants'),
  'expo-clipboard': shim('expo-clipboard'),
  'expo-location': shim('expo-location'),
  'expo-font': shim('expo-font'),
  'expo-haptics': shim('expo-haptics'),
  'expo-localization': shim('expo-localization'),
  'expo-status-bar': shim('expo-status-bar'),
  'expo-splash-screen': shim('expo-splash-screen'),
  'expo-system-ui': shim('expo-system-ui'),
  'expo-glass-effect': shim('expo-glass-effect'),
  'expo-linear-gradient': shim('expo-linear-gradient'),
  'expo-image': shim('expo-image'),
  'expo-image-picker': shim('expo-image-picker'),
  'expo-camera': shim('expo-camera'),
  'expo-av': shim('expo-av'),
  'expo-video': shim('expo-video'),
  'expo-file-system': shim('expo-file-system'),
  'expo-file-system/legacy': shim('expo-file-system'),
  'expo-image-manipulator': shim('expo-image-manipulator'),
  'expo-secure-store': shim('expo-secure-store'),
  '@react-native-async-storage/async-storage': shim('async-storage'),
  'react-native-safe-area-context': shim('safe-area-context'),
  'react-native-gesture-handler': shim('gesture-handler'),
  'react-native-screens': shim('screens'),
  'react-native-svg': shim('svg'),
  '@react-native-community/datetimepicker': shim('datetimepicker'),
  'expo-linking': shim('expo-linking'),
  'expo-router': shim('expo-router'),
  'expo-router/js-tabs': shim('expo-router-js-tabs'),
  'expo-router/entry': shim('expo-router-entry'),
};

export const defaultExcludes = [
  'expo-widgets',
  '@expo/ui',
  'expo-build-properties',
  'expo-dev-client',
  'expo-dev-launcher',
  'expo-dev-menu',
  'expo-updates',
  'expo/',
];
