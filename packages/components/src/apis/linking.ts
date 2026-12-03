const wxApi = () => (typeof wx === 'undefined' ? undefined : wx);

function encodeEntryPart(value: any) {
  // WeChat exposes the original percent escapes in entry queries. Normalize
  // them before encoding so that a URL consumer decodes each value once.
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    /* Keep malformed escapes as text. */
  }
  return encodeURIComponent(decoded);
}

function entryPath(options: any) {
  if (!options?.path) return null;
  const path = `/${options.path.replace(/^\/+/, '')}`;
  const query = Object.entries(options.query ?? {})
    .map(([key, value]: any) => `${encodeEntryPart(key)}=${encodeEntryPart(value)}`)
    .join('&');
  return query ? `${path}?${query}` : path;
}

export function getLatestEntryPath() {
  const api = wxApi();
  return entryPath(api?.getEnterOptionsSync?.() ?? api?.getLaunchOptionsSync?.());
}

export const Linking = {
  openURL(_url?: any) {
    return Promise.reject(new Error('Linking.openURL is not supported on WeChat'));
  },
  canOpenURL: () => Promise.resolve(false),
  async getInitialURL() {
    return entryPath(wxApi()?.getLaunchOptionsSync?.());
  },
  addEventListener(type: any, listener: any) {
    const api = wxApi();
    if (type !== 'url' || !api?.onAppShow) return { remove() {} };
    let active = true;
    const show = (options: any) => {
      if (!active) return;
      const url = entryPath(options);
      if (url) listener({ url });
    };
    api.onAppShow(show);
    return {
      remove() {
        if (!active) return;
        active = false;
        api.offAppShow?.(show);
      },
    };
  },
  openSettings(_options?: any) {
    const api = wxApi();
    if (!api?.openSetting) return Promise.resolve();
    return new Promise((resolve: any, reject: any) => api.openSetting({ success: resolve, fail: reject }));
  },
};
