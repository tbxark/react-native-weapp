function unavailableError(method: string) {
  return Object.assign(
    new Error(
      `[react-native-weapp] expo-sharing.${method} is unavailable: WeChat chat forwarding is not equivalent to system sharing across apps, and incoming OS shares are not supported`,
    ),
    { code: 'ERR_SHARING_UNAVAILABLE' },
  );
}

function unsupportedAsync(method: string) {
  return async (..._args: unknown[]): Promise<never> => {
    throw unavailableError(method);
  };
}

function unsupportedSync(method: string) {
  return (..._args: unknown[]): never => {
    throw unavailableError(method);
  };
}

export async function isAvailableAsync(..._args: unknown[]): Promise<boolean> {
  return false;
}

export const shareAsync = unsupportedAsync('shareAsync');
export const getResolvedSharedPayloadsAsync = unsupportedAsync('getResolvedSharedPayloadsAsync');
export const getSharedPayloads = unsupportedSync('getSharedPayloads');
export const clearSharedPayloads = unsupportedSync('clearSharedPayloads');
export const useIncomingShare = unsupportedSync('useIncomingShare');
