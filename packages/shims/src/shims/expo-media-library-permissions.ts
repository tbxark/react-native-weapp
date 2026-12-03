import { useCallback } from 'react';
import { mediaPermission, mediaUnavailable, useMediaPermissions } from './media-permissions.js';

export const PermissionStatus = { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' } as const;
const pkg = 'expo-media-library';

function validatePermission(writeOnly: boolean, granularPermissions?: unknown) {
  if (typeof writeOnly !== 'boolean') throw new TypeError('expo-media-library writeOnly must be boolean');
  if (!writeOnly)
    throw mediaUnavailable(
      pkg,
      'permissions',
      'photo library read access has no equivalent WeChat permission; scope.writePhotosAlbum is write-only',
    );
  if (granularPermissions !== undefined)
    throw mediaUnavailable(pkg, 'permissions', 'granular photo, video and audio permissions are unavailable');
}

export async function getPermissionsAsync(writeOnly = false, granularPermissions?: unknown) {
  validatePermission(writeOnly, granularPermissions);
  return mediaPermission(pkg, 'scope.writePhotosAlbum');
}
export async function requestPermissionsAsync(writeOnly = false, granularPermissions?: unknown) {
  validatePermission(writeOnly, granularPermissions);
  return mediaPermission(pkg, 'scope.writePhotosAlbum', undefined, true);
}
export function usePermissions(
  options: { get?: boolean; request?: boolean; writeOnly?: boolean; granularPermissions?: unknown } = {},
) {
  const get = useCallback(
    () => getPermissionsAsync(options.writeOnly, options.granularPermissions),
    [options.writeOnly, options.granularPermissions],
  );
  const request = useCallback(
    () => requestPermissionsAsync(options.writeOnly, options.granularPermissions),
    [options.writeOnly, options.granularPermissions],
  );
  return useMediaPermissions(get, request, options);
}
