import { Platform } from 'react-native';
import * as Location from 'expo-location';
import { createPermissionHook } from 'expo-modules-core';
export const deviceSurface = { Platform, Location, createPermissionHook };
