import { useEffect, useState } from 'react';

const downloads = new Map();
const wxApi = () => (typeof wx === 'undefined' ? undefined : wx);

function uriOf(module: any) {
  if (typeof module === 'string') return module;
  if (typeof module === 'number') return '';
  if (module && typeof module === 'object') return module.uri ?? '';
  return '';
}

function assetsFor(modules: any) {
  return (Array.isArray(modules) ? modules : [modules]).map((module: any) => Asset.fromModule(module));
}

function download(uri: any) {
  const pending = downloads.get(uri);
  if (pending) return pending;
  const request = new Promise((resolve: any, reject: any) => {
    const api = wxApi();
    if (!api?.downloadFile) {
      reject(new Error('expo-asset requires wx.downloadFile to download network assets'));
      return;
    }
    api.downloadFile({
      url: uri,
      success({ tempFilePath, statusCode }: any = {}) {
        if (!Number.isInteger(statusCode) || statusCode < 200 || statusCode >= 300) {
          reject(new Error(`Asset download failed with HTTP status ${statusCode}`));
        } else if (typeof tempFilePath !== 'string' || !tempFilePath) {
          reject(new Error('Asset download did not return a temporary file'));
        } else {
          resolve(tempFilePath);
        }
      },
      fail: (error: any) => reject(new Error(error?.errMsg ?? 'Asset download failed')),
    });
  }).finally(() => downloads.delete(uri));
  downloads.set(uri, request);
  return request;
}

export class Asset {
  declare downloaded: any;
  declare hash: any;
  declare height: any;
  declare localUri: any;
  declare name: any;
  declare type: any;
  declare uri: any;
  declare width: any;
  constructor({ uri, name = '', type = '', hash = null, width = null, height = null }: any) {
    // DevTools uses HTTP-looking paths for its local file system.
    const needsDownload =
      Boolean(wxApi()) && /^https?:\/\//i.test(uri) && !/^http:\/\/(?:usr|tmp|store)(?:\/|$)/i.test(uri);
    this.uri = uri;
    this.localUri = needsDownload ? null : uri;
    this.name = name;
    this.type = type;
    this.hash = hash;
    this.width = width;
    this.height = height;
    this.downloaded = !needsDownload;
  }
  static fromModule(module: any) {
    const uri = uriOf(module);
    const name = uri.split(/[?#]/, 1)[0].split('/').pop();
    const type = name.includes('.') ? name.split('.').pop() : '';
    return new Asset({ uri, name, type, width: module?.width, height: module?.height });
  }
  static fromURI(uri: any) {
    return new Asset({ uri });
  }
  static async loadAsync(list: any) {
    return Promise.all(assetsFor(list).map((asset: any) => asset.downloadAsync()));
  }
  async downloadAsync() {
    if (!this.downloaded) {
      this.localUri = await download(this.uri);
      this.downloaded = true;
    }
    return this;
  }
}
export function useAssets(modules: any) {
  const [list] = useState(() => assetsFor(modules));
  const [[assets, error], setResult] = useState(() => [
    list.every((asset: any) => asset.downloaded) ? list : undefined,
    undefined,
  ]);
  useEffect(() => {
    if (assets) return;
    let active = true;
    Promise.all(list.map((asset: any) => asset.downloadAsync())).then(
      (result: any) => {
        if (active) setResult([result, undefined]);
      },
      (error: any) => {
        if (active) setResult([undefined, error]);
      },
    );
    return () => {
      active = false;
    };
  }, [list, assets]);
  return [assets, error];
}
export default { Asset, useAssets };
