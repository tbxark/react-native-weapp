import { base64ToBytes, bytesToBase64 } from './base64.js';

function fs() {
  if (typeof wx === 'undefined' || typeof wx.getFileSystemManager !== 'function') {
    throw new Error('expo-file-system is not available outside WeChat');
  }
  return wx.getFileSystemManager();
}
function userPath() {
  return typeof wx !== 'undefined' ? (wx.env?.USER_DATA_PATH ?? 'wxfile://usr') : 'wxfile://usr';
}
function fsError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}
function uriPart(part) {
  if (part instanceof File || part instanceof Directory) return part.uri;
  return String(part);
}
function joinUris(parts) {
  const joined = parts.map(uriPart).join('/').replace(/\/$/, '');
  return joined.replace('://', ':\0').replace(/\/+/g, '/').replace(':\0', '://');
}
export const Paths = {
  get document() { return userPath(); },
  get cache() { return `${userPath()}/cache`; },
  bundle: '',
  join: (...parts) => joinUris(parts),
  dirname: (path) => String(path).replace(/\/+$/, '').split('/').slice(0, -1).join('/') || '/',
  basename: (path, ext) => {
    const base = String(path).replace(/\/+$/, '').split('/').pop() ?? '';
    return ext && base.endsWith(ext) ? base.slice(0, -ext.length) : base;
  },
  extname: (path) => {
    const base = Paths.basename(path);
    const index = base.lastIndexOf('.');
    return index > 0 ? base.slice(index) : '';
  },
  isAbsolute: (path) => /^(\/|\w+:\/\/)/.test(String(path)),
  normalize: (path) => joinUris([path]),
  parse(path) {
    const base = Paths.basename(path);
    const ext = Paths.extname(path);
    return { root: '/', dir: Paths.dirname(path), base, ext, name: ext ? base.slice(0, -ext.length) : base };
  },
  info: (path) => {
    try {
      const stat = fs().statSync(String(path), false);
      return { exists: true, uri: path, size: stat.size ?? 0, isDirectory: stat.isDirectory?.() ?? false, modificationTime: stat.lastModifiedTime ?? 0 };
    } catch {
      return { exists: false, uri: path };
    }
  },
};
Paths.relative = (from, to) => String(to);

function statOrNull(uri) {
  try {
    return fs().statSync(uri, false);
  } catch {
    return null;
  }
}
function ensureParent(uri) {
  const parent = Paths.dirname(uri);
  if (parent && parent !== uri && !statOrNull(parent)) {
    ensureParent(parent);
    try { fs().mkdirSync(parent, false); } catch { /* exists */ }
  }
}
function bytesOf(value) {
  if (value instanceof Uint8Array) return value;
  if (typeof value === 'string') return base64ToBytes(value);
  return new Uint8Array(value ?? []);
}

export const FileMode = { ReadOnly: 'r', WriteOnly: 'w', ReadWrite: 'rw' };

export class File {
  constructor(...uris) {
    this.uri = joinUris(uris);
  }
  get name() {
    return Paths.basename(this.uri);
  }
  get extension() {
    return Paths.extname(this.uri);
  }
  get exists() {
    const stat = statOrNull(this.uri);
    return Boolean(stat) && !(stat.isDirectory?.() ?? false);
  }
  get size() {
    return statOrNull(this.uri)?.size ?? 0;
  }
  get parentDirectory() {
    return new Directory(Paths.dirname(this.uri));
  }
  create({ intermediates = false, overwrite = false } = {}) {
    if (this.exists && !overwrite) throw fsError('ERR_FILESYSTEM_FILE_EXISTS', `File already exists: ${this.uri}`);
    if (intermediates) ensureParent(this.uri);
    fs().writeFileSync(this.uri, '', 'utf8');
  }
  write(contents) {
    const manager = fs();
    if (!this.exists) ensureParent(this.uri);
    if (contents instanceof Uint8Array) manager.writeFileSync(this.uri, contents.buffer.slice(contents.byteOffset, contents.byteOffset + contents.byteLength), 'binary');
    else manager.writeFileSync(this.uri, String(contents), 'utf8');
  }
  text() {
    return Promise.resolve(this.textSync());
  }
  textSync() {
    if (!this.exists) throw fsError('ERR_FILESYSTEM_FILE_NOT_FOUND', `File does not exist: ${this.uri}`);
    return String(fs().readFileSync(this.uri, 'utf8') ?? '');
  }
  base64() {
    return Promise.resolve(this.base64Sync());
  }
  base64Sync() {
    if (!this.exists) throw fsError('ERR_FILESYSTEM_FILE_NOT_FOUND', `File does not exist: ${this.uri}`);
    return String(fs().readFileSync(this.uri, 'base64') ?? '');
  }
  bytes() {
    return Promise.resolve(this.bytesSync());
  }
  bytesSync() {
    const data = fs().readFileSync(this.uri, 'binary');
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (typeof data === 'string') return Uint8Array.from(data, (char) => char.charCodeAt(0) & 255);
    return new Uint8Array(data ?? []);
  }
  copy(destination, { overwrite = true } = {}) {
    const target = destination instanceof File ? destination : new File(destination);
    if (!overwrite && target.exists) throw fsError('ERR_FILESYSTEM_FILE_EXISTS', `File already exists: ${target.uri}`);
    ensureParent(target.uri);
    fs().copyFileSync(this.uri, target.uri);
    return target;
  }
  move(destination) {
    const target = destination instanceof File ? destination : new File(destination);
    ensureParent(target.uri);
    fs().renameSync(this.uri, target.uri);
    this.uri = target.uri;
    return target;
  }
  delete() {
    if (!this.exists) throw fsError('ERR_FILESYSTEM_FILE_NOT_FOUND', `File does not exist: ${this.uri}`);
    fs().unlinkSync(this.uri);
  }
  info() {
    const stat = statOrNull(this.uri);
    return { exists: this.exists, uri: this.uri, size: stat?.size ?? 0, modificationTime: stat?.lastModifiedTime ?? 0 };
  }
  open(mode = FileMode.ReadWrite) {
    return new FileHandle(this, mode);
  }
  static downloadFileAsync(url, destination) {
    return new Promise((resolve, reject) => {
      if (typeof wx === 'undefined' || typeof wx.downloadFile !== 'function') {
        reject(new Error('expo-file-system downloadFileAsync is not available outside WeChat'));
        return;
      }
      wx.downloadFile({
        url,
        success: (result) => {
          try {
            const target = destination instanceof File ? destination : new File(destination);
            ensureParent(target.uri);
            fs().copyFileSync(result.tempFilePath, target.uri);
            resolve(target);
          } catch (error) {
            reject(error);
          }
        },
        fail: (error) => reject(new Error(error?.errMsg ?? 'download failed')),
      });
    });
  }
}

export class FileHandle {
  constructor(file, mode) {
    this.file = file;
    this.mode = mode;
    this.offset = 0;
  }
  get size() {
    return this.file.size;
  }
  readBytes(length) {
    const bytes = this.file.bytesSync();
    const slice = bytes.slice(this.offset, length == null ? undefined : this.offset + length);
    this.offset += slice.length;
    return slice;
  }
  writeBytes(bytes) {
    if (this.mode === FileMode.ReadOnly) throw fsError('ERR_FILESYSTEM_READ_ONLY', 'File handle is read-only');
    const current = this.file.exists ? this.file.bytesSync() : new Uint8Array(0);
    const input = bytesOf(bytes);
    const output = new Uint8Array(Math.max(current.length, this.offset + input.length));
    output.set(current);
    output.set(input, this.offset);
    this.file.write(output);
    this.offset += input.length;
  }
  close() {}
}

export class Directory {
  constructor(...uris) {
    this.uri = joinUris(uris);
  }
  get name() {
    return Paths.basename(this.uri);
  }
  get exists() {
    const stat = statOrNull(this.uri);
    return Boolean(stat) && (stat.isDirectory?.() ?? false);
  }
  get parentDirectory() {
    return new Directory(Paths.dirname(this.uri));
  }
  get size() {
    return this.list().reduce((total, entry) => total + (entry.size ?? 0), 0);
  }
  create({ intermediates = false, idempotent = false, overwrite = false } = {}) {
    if (this.exists) {
      if (idempotent) return;
      throw fsError('ERR_FILESYSTEM_DIRECTORY_EXISTS', `Directory already exists: ${this.uri}`);
    }
    if (intermediates) ensureParent(joinUris([this.uri, 'x']));
    try {
      fs().mkdirSync(this.uri, Boolean(intermediates));
    } catch (error) {
      if (!idempotent) throw error;
    }
  }
  delete() {
    if (!this.exists) throw fsError('ERR_FILESYSTEM_DIRECTORY_NOT_FOUND', `Directory does not exist: ${this.uri}`);
    fs().rmdirSync(this.uri, true);
  }
  list() {
    if (!this.exists) throw fsError('ERR_FILESYSTEM_DIRECTORY_NOT_FOUND', `Directory does not exist: ${this.uri}`);
    return (fs().readdirSync(this.uri) ?? []).map((name) => {
      const uri = joinUris([this.uri, name]);
      const stat = statOrNull(uri);
      return stat?.isDirectory?.() ? new Directory(uri) : new File(uri);
    });
  }
  copy(destination) {
    const target = destination instanceof Directory ? destination : new Directory(destination);
    target.create({ intermediates: true, idempotent: true });
    for (const entry of this.list()) {
      if (entry instanceof Directory) entry.copy(new Directory(target.uri, entry.name));
      else entry.copy(new File(target.uri, entry.name));
    }
    return target;
  }
  move(destination) {
    const target = destination instanceof Directory ? destination : new Directory(destination);
    ensureParent(joinUris([target.uri, 'x']));
    fs().renameSync(this.uri, target.uri);
    this.uri = target.uri;
    return target;
  }
  createFile(name) {
    const file = new File(this.uri, name);
    file.create({ overwrite: true });
    return file;
  }
  createDirectory(name) {
    const directory = new Directory(this.uri, name);
    directory.create({ intermediates: true, idempotent: true });
    return directory;
  }
  info() {
    const stat = statOrNull(this.uri);
    return { exists: this.exists, uri: this.uri, size: stat?.size ?? 0, modificationTime: stat?.lastModifiedTime ?? 0 };
  }
}

export const documentDirectory = `${userPath()}/`;
export const cacheDirectory = `${userPath()}/cache/`;
export const EncodingType = { UTF8: 'utf8', Base64: 'base64' };
export function readAsStringAsync(uri, { encoding } = {}) {
  try {
    return Promise.resolve(String(fs().readFileSync(uri, encoding === EncodingType.Base64 ? 'base64' : 'utf8') ?? ''));
  } catch {
    return Promise.reject(fsError('ERR_FILESYSTEM_FILE_NOT_FOUND', `File does not exist: ${uri}`));
  }
}
export function writeAsStringAsync(uri, contents, { encoding } = {}) {
  fs().writeFileSync(uri, contents, encoding === EncodingType.Base64 ? 'base64' : 'utf8');
  return Promise.resolve();
}
export function deleteAsync(uri) {
  const stat = statOrNull(uri);
  if (!stat) return Promise.resolve();
  if (stat.isDirectory?.()) fs().rmdirSync(uri, true);
  else fs().unlinkSync(uri);
  return Promise.resolve();
}
export function getInfoAsync(uri) {
  const stat = statOrNull(uri);
  return Promise.resolve(stat
    ? { exists: true, uri, size: stat.size ?? 0, isDirectory: stat.isDirectory?.() ?? false, modificationTime: stat.lastModifiedTime ?? 0 }
    : { exists: false, uri, isDirectory: false });
}
export function makeDirectoryAsync(uri, { intermediates = false } = {}) {
  new Directory(uri).create({ intermediates, idempotent: true });
  return Promise.resolve();
}
export function copyAsync({ from, to }) {
  fs().copyFileSync(from, to);
  return Promise.resolve();
}
export function moveAsync({ from, to }) {
  fs().renameSync(from, to);
  return Promise.resolve();
}
export function readDirectoryAsync(uri) {
  return Promise.resolve(fs().readdirSync(uri) ?? []);
}
export function downloadAsync(url, toUri) {
  return File.downloadFileAsync(url, new File(toUri)).then((file) => ({ uri: file.uri, status: 200, headers: {}, md5: undefined }));
}
export default {
  File, Directory, Paths, FileMode, documentDirectory, cacheDirectory, EncodingType,
  readAsStringAsync, writeAsStringAsync, deleteAsync, getInfoAsync, makeDirectoryAsync, copyAsync, moveAsync, readDirectoryAsync, downloadAsync,
};
