import { useEffect, useState } from 'react';

const downloads = new Map();
const wxApi = () => typeof wx === 'undefined' ? undefined : wx;

function uriOf(module) {
  if (typeof module === 'string') return module;
  if (typeof module === 'number') return '';
  if (module && typeof module === 'object') return module.uri ?? '';
  return '';
}

function assetsFor(modules) {
  return (Array.isArray(modules) ? modules : [modules]).map((module) => Asset.fromModule(module));
}

function download(uri) {
  const pending = downloads.get(uri);
  if (pending) return pending;
  const request = new Promise((resolve, reject) => {
    const api = wxApi();
    if (!api?.downloadFile) {
      reject(new Error('expo-asset requires wx.downloadFile to download network assets'));
      return;
    }
    api.downloadFile({
      url: uri,
      success({ tempFilePath, statusCode } = {}) {
        if (!Number.isInteger(statusCode) || statusCode < 200 || statusCode >= 300) {
          reject(new Error(`Asset download failed with HTTP status ${statusCode}`));
        } else if (typeof tempFilePath !== 'string' || !tempFilePath) {
          reject(new Error('Asset download did not return a temporary file'));
        } else {
          resolve(tempFilePath);
        }
      },
      fail: (error) => reject(new Error(error?.errMsg ?? 'Asset download failed')),
    });
  }).finally(() => downloads.delete(uri));
  downloads.set(uri, request);
  return request;
}

export class Asset {
  constructor({ uri, name = '', type = '', hash = null, width = null, height = null }) {
    // DevTools uses HTTP-looking paths for its local file system.
    const needsDownload = Boolean(wxApi()) && /^https?:\/\//i.test(uri) && !/^http:\/\/(?:usr|tmp|store)(?:\/|$)/i.test(uri);
    this.uri = uri;
    this.localUri = needsDownload ? null : uri;
    this.name = name;
    this.type = type;
    this.hash = hash;
    this.width = width;
    this.height = height;
    this.downloaded = !needsDownload;
  }
  static fromModule(module) {
    const uri = uriOf(module);
    const name = uri.split(/[?#]/, 1)[0].split('/').pop();
    const type = name.includes('.') ? name.split('.').pop() : '';
    return new Asset({ uri, name, type, width: module?.width, height: module?.height });
  }
  static fromURI(uri) {
    return new Asset({ uri });
  }
  static async loadAsync(list) {
    return Promise.all(assetsFor(list).map((asset) => asset.downloadAsync()));
  }
  async downloadAsync() {
    if (!this.downloaded) {
      this.localUri = await download(this.uri);
      this.downloaded = true;
    }
    return this;
  }
}
export function useAssets(modules) {
  const [list] = useState(() => assetsFor(modules));
  const [[assets, error], setResult] = useState(() => [list.every((asset) => asset.downloaded) ? list : undefined, undefined]);
  useEffect(() => {
    if (assets) return;
    let active = true;
    Promise.all(list.map((asset) => asset.downloadAsync())).then(
      (result) => { if (active) setResult([result, undefined]); },
      (error) => { if (active) setResult([undefined, error]); },
    );
    return () => { active = false; };
  }, [list, assets]);
  return [assets, error];
}
export default { Asset, useAssets };
