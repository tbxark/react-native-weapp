function uriOf(module) {
  if (typeof module === 'string') return module;
  if (typeof module === 'number') return '';
  if (module && typeof module === 'object') return module.uri ?? '';
  return '';
}

export class Asset {
  constructor({ uri, name = '', type = '' }) {
    this.uri = uri;
    this.localUri = uri;
    this.name = name;
    this.type = type;
    this.hash = null;
    this.width = null;
    this.height = null;
    this.downloaded = true;
  }
  static fromModule(module) {
    const uri = uriOf(module);
    return new Asset({ uri, name: uri.split('/').pop() ?? '', type: uri.split('.').pop() ?? '' });
  }
  static fromURI(uri) {
    return new Asset({ uri });
  }
  static async loadAsync(list) {
    const assets = (Array.isArray(list) ? list : [list]).map((module) => Asset.fromModule(module));
    await Promise.all(assets.map((asset) => asset.downloadAsync()));
    return assets;
  }
  downloadAsync() {
    return Promise.resolve(this);
  }
}
export function useAssets(modules) {
  const list = (Array.isArray(modules) ? modules : [modules]).map((module) => Asset.fromModule(module));
  return [list, undefined];
}
export default { Asset, useAssets };
