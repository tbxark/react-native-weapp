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
function fsError(code: any, message: any) {
  const error = new Error(message);
  (error as any).code = code;
  return error;
}
function uriPart(part: any) {
  if (part instanceof File || part instanceof Directory) return part.uri;
  return String(part);
}

function splitPath(uri: any) {
  const authority = /^[a-z][a-z\d+.-]*:\/\/[^/]*/i.exec(uri)?.[0];
  let root = authority ?? (uri.startsWith('/') ? '/' : '');
  if (root.endsWith('://')) root += '/';
  const parts: any[] = [];
  for (const part of uri.slice(root.length).split('/')) {
    if (!part || part === '.') continue;
    if (part === '..' && parts.length && parts[parts.length - 1] !== '..') parts.pop();
    else if (part !== '..' || !root) parts.push(part);
  }
  return { root, parts };
}

function formatPath(root: any, parts: any) {
  if (!parts.length) return root || '.';
  const prefix = root && !root.endsWith('/') ? `${root}/` : root;
  return prefix + parts.join('/');
}

function joinUris(uris: any) {
  const { root, parts } = splitPath(uris.map(uriPart).filter(Boolean).join('/'));
  return formatPath(root, parts);
}

function assertDisjointDirectories(source: any, target: any) {
  const from = splitPath(source);
  const to = splitPath(target);
  if (from.root !== to.root) return;
  const [shorter, longer] = from.parts.length <= to.parts.length ? [from.parts, to.parts] : [to.parts, from.parts];
  if (shorter.every((part: any, index: any) => part === longer[index])) {
    throw fsError('ERR_FILESYSTEM_OVERLAPPING_DIRECTORIES', `Directory paths overlap: ${source} and ${target}`);
  }
}

function extensionOf(base: any) {
  const index = base.lastIndexOf('.');
  return index > 0 && base !== '..' ? base.slice(index) : '';
}

export const Paths = {
  get document() {
    return new Directory(userPath());
  },
  get cache() {
    return new Directory(`${userPath()}/cache`);
  },
  bundle: '',
  join: (...parts: any[]) => joinUris(parts),
  dirname(path: any) {
    const { root, parts } = splitPath(uriPart(path));
    return formatPath(root, parts.slice(0, -1));
  },
  basename(path: any, ext?: any) {
    const { parts } = splitPath(uriPart(path));
    const base = parts[parts.length - 1] ?? '';
    return ext && base.endsWith(ext) ? base.slice(0, -ext.length) : base;
  },
  extname: (path: any) => extensionOf(Paths.basename(path)),
  isAbsolute: (path: any) => Boolean(splitPath(uriPart(path)).root),
  normalize: (path: any) => joinUris([path]),
  parse(path: any) {
    const { root, parts } = splitPath(uriPart(path));
    const base = parts[parts.length - 1] ?? '';
    const ext = extensionOf(base);
    const dir = root || parts.length > 1 ? formatPath(root, parts.slice(0, -1)) : '';
    return { root, dir, base, ext, name: ext ? base.slice(0, -ext.length) : base };
  },
  relative(from: any, to: any) {
    const start = splitPath(uriPart(from));
    const end = splitPath(uriPart(to));
    if (start.root !== end.root) return formatPath(end.root, end.parts);
    let shared = 0;
    while (shared < start.parts.length && start.parts[shared] === end.parts[shared]) shared++;
    return [...Array(start.parts.length - shared).fill('..'), ...end.parts.slice(shared)].join('/');
  },
  info: (path: any) => {
    const uri = uriPart(path);
    try {
      const stat = fs().statSync(uri, false);
      return {
        exists: true,
        uri,
        size: stat.size ?? 0,
        isDirectory: stat.isDirectory?.() ?? false,
        modificationTime: stat.lastModifiedTime ?? 0,
      };
    } catch {
      return { exists: false, uri };
    }
  },
};

function statOrNull(uri: any) {
  try {
    return fs().statSync(uri, false);
  } catch {
    return null;
  }
}

function assertFileDestination(uri: any, overwrite: any) {
  const stat = statOrNull(uri);
  if (!stat) return;
  if (stat.isDirectory?.())
    throw fsError('ERR_FILESYSTEM_INVALID_DESTINATION', `File destination is a directory: ${uri}`);
  if (!overwrite) throw fsError('ERR_FILESYSTEM_FILE_EXISTS', `File already exists: ${uri}`);
}

function ensureParent(uri: any) {
  const parent = Paths.dirname(uri);
  if (parent === '.' || parent === uri) return;

  const stat = statOrNull(parent);
  if (stat) {
    if (!stat.isDirectory?.()) {
      throw fsError('ERR_FILESYSTEM_INVALID_DESTINATION', `Parent path is not a directory: ${parent}`);
    }
    return;
  }

  ensureParent(parent);
  try {
    fs().mkdirSync(parent, false);
  } catch (error: any) {
    if (!statOrNull(parent)?.isDirectory?.()) throw error;
  }
}

function prepareFileDestination(source: any, destination: any, overwrite: any) {
  if (!source.exists) throw fsError('ERR_FILESYSTEM_FILE_NOT_FOUND', `File does not exist: ${source.uri}`);

  let target = destination;
  if (destination instanceof Directory) {
    if (!destination.exists) {
      throw fsError('ERR_FILESYSTEM_DIRECTORY_NOT_FOUND', `Directory does not exist: ${destination.uri}`);
    }
    target = new File(destination, source.name);
  } else if (!(destination instanceof File)) {
    target = new File(destination);
  }

  if (Paths.normalize(source) === Paths.normalize(target)) {
    throw fsError('ERR_FILESYSTEM_INVALID_DESTINATION', `File destination matches the source: ${source.uri}`);
  }
  assertFileDestination(target.uri, overwrite);
  ensureParent(target.uri);
  return target;
}

function bytesOf(value: any) {
  if (value instanceof Uint8Array) return value;
  if (typeof value === 'string') return base64ToBytes(value);
  return new Uint8Array(value ?? []);
}

function downloadFile(url: any, destination: any, { overwrite = false }: any = {}) {
  return new Promise((resolve: any, reject: any) => {
    if (typeof wx === 'undefined' || typeof wx.downloadFile !== 'function') {
      reject(new Error('expo-file-system downloadFileAsync is not available outside WeChat'));
      return;
    }
    if (destination instanceof Directory) {
      reject(new Error('expo-file-system directory downloads are not supported on WeChat'));
      return;
    }
    const target = new File(destination);
    assertFileDestination(target.uri, overwrite);
    wx.downloadFile({
      url,
      success: (result: any) => {
        if (!Number.isInteger(result.statusCode) || result.statusCode < 200 || result.statusCode >= 300) {
          reject(fsError('ERR_FILESYSTEM_DOWNLOAD_FAILED', `Download failed with HTTP status ${result.statusCode}`));
          return;
        }
        try {
          new File(result.tempFilePath).copy(target, { overwrite });
          resolve({ file: target, status: result.statusCode, headers: result.header ?? {} });
        } catch (error: any) {
          reject(error);
        }
      },
      fail: (error: any) => reject(new Error(error?.errMsg ?? 'download failed')),
    });
  });
}

export const FileMode = { ReadOnly: 'r', WriteOnly: 'w', ReadWrite: 'rw' };

export class File {
  declare uri: any;
  constructor(...uris: any[]) {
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
  create({ intermediates = false, overwrite = false }: any = {}) {
    if (this.exists && !overwrite) throw fsError('ERR_FILESYSTEM_FILE_EXISTS', `File already exists: ${this.uri}`);
    if (intermediates) ensureParent(this.uri);
    fs().writeFileSync(this.uri, '', 'utf8');
  }
  async write(contents: any, options?: any) {
    this.writeSync(contents, options);
  }
  writeSync(contents: any, { encoding = 'utf8', append = false }: any = {}) {
    const manager = fs();
    if (!this.exists) ensureParent(this.uri);
    const type = Object.prototype.toString.call(contents);
    const write = append ? manager.appendFileSync : manager.writeFileSync;
    if (type === '[object ArrayBuffer]' || (ArrayBuffer.isView(contents) && type === '[object Uint8Array]')) {
      const bytes = type === '[object ArrayBuffer]' ? new Uint8Array(contents) : contents;
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      write.call(manager, this.uri, copy.buffer, 'binary');
    } else {
      write.call(manager, this.uri, String(contents), encoding);
    }
  }
  async text() {
    return this.textSync();
  }
  textSync() {
    if (!this.exists) throw fsError('ERR_FILESYSTEM_FILE_NOT_FOUND', `File does not exist: ${this.uri}`);
    return String(fs().readFileSync(this.uri, 'utf8') ?? '');
  }
  async base64() {
    return this.base64Sync();
  }
  base64Sync() {
    if (!this.exists) throw fsError('ERR_FILESYSTEM_FILE_NOT_FOUND', `File does not exist: ${this.uri}`);
    return String(fs().readFileSync(this.uri, 'base64') ?? '');
  }
  async bytes() {
    return this.bytesSync();
  }
  bytesSync() {
    const data = fs().readFileSync(this.uri, 'binary');
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (typeof data === 'string') return Uint8Array.from(data, (char: any) => char.charCodeAt(0) & 255);
    return new Uint8Array(data ?? []);
  }
  copy(destination: any, { overwrite = false }: any = {}) {
    const target = prepareFileDestination(this, destination, overwrite);
    fs().copyFileSync(this.uri, target.uri);
    return target;
  }
  move(destination: any, { overwrite = false }: any = {}) {
    const target = prepareFileDestination(this, destination, overwrite);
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
  open(mode: any = FileMode.ReadWrite) {
    return new FileHandle(this, mode);
  }
  static downloadFileAsync(url: any, destination: any, { idempotent = false }: any = {}) {
    return downloadFile(url, destination, { overwrite: idempotent }).then(({ file }: any) => file);
  }
}

export class FileHandle {
  #file;
  #mode;
  #offset: any = 0;

  constructor(file: any, mode: any) {
    this.#file = new File(file);
    this.#mode = mode;
    if (!this.#file.exists) throw fsError('ERR_FILESYSTEM_FILE_NOT_FOUND', `File does not exist: ${this.#file.uri}`);
  }
  #assertOpen() {
    if (this.#offset === null) throw fsError('ERR_FILESYSTEM_HANDLE_CLOSED', 'File handle is closed');
  }
  get offset() {
    return this.#offset;
  }
  set offset(value: any) {
    this.#assertOpen();
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('File offset must be a nonnegative integer');
    this.#offset = value;
  }
  get size() {
    return this.#offset === null ? null : this.#file.size;
  }
  async readBytes(length: any) {
    return this.readBytesSync(length);
  }
  readBytesSync(length: any) {
    this.#assertOpen();
    if (this.#mode === FileMode.WriteOnly) throw fsError('ERR_FILESYSTEM_WRITE_ONLY', 'File handle is write-only');
    if (length != null && (!Number.isSafeInteger(length) || length < 0))
      throw new RangeError('Read length must be a nonnegative integer');
    const bytes = this.#file.bytesSync();
    const slice = bytes.slice(this.#offset, length == null ? undefined : this.#offset + length);
    this.#offset += slice.length;
    return slice;
  }
  async writeBytes(bytes: any) {
    this.writeBytesSync(bytes);
  }
  writeBytesSync(bytes: any) {
    this.#assertOpen();
    if (this.#mode === FileMode.ReadOnly) throw fsError('ERR_FILESYSTEM_READ_ONLY', 'File handle is read-only');
    const current = this.#file.bytesSync();
    const input = bytesOf(bytes);
    const start = Math.min(this.#offset, current.length);
    const output = new Uint8Array(Math.max(current.length, start + input.length));
    output.set(current);
    output.set(input, start);
    this.#file.writeSync(output);
    this.#offset = start + input.length;
  }
  close() {
    this.#offset = null;
  }
}

export class Directory {
  declare uri: any;
  constructor(...uris: any[]) {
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
    return this.list().reduce((total: any, entry: any) => total + (entry.size ?? 0), 0);
  }
  create({ intermediates = false, idempotent = false, overwrite = false }: any = {}) {
    if (this.exists) {
      if (idempotent) return;
      throw fsError('ERR_FILESYSTEM_DIRECTORY_EXISTS', `Directory already exists: ${this.uri}`);
    }
    if (intermediates) ensureParent(this.uri);
    try {
      fs().mkdirSync(this.uri, Boolean(intermediates));
    } catch (error: any) {
      if (!idempotent || !this.exists) throw error;
    }
  }
  delete() {
    if (!this.exists) throw fsError('ERR_FILESYSTEM_DIRECTORY_NOT_FOUND', `Directory does not exist: ${this.uri}`);
    fs().rmdirSync(this.uri, true);
  }
  list() {
    if (!this.exists) throw fsError('ERR_FILESYSTEM_DIRECTORY_NOT_FOUND', `Directory does not exist: ${this.uri}`);
    return (fs().readdirSync(this.uri) ?? []).map((name: any) => {
      const uri = joinUris([this.uri, name]);
      const stat = statOrNull(uri);
      return stat?.isDirectory?.() ? new Directory(uri) : new File(uri);
    });
  }
  copy(destination: any) {
    const target = destination instanceof Directory ? destination : new Directory(destination);
    assertDisjointDirectories(this.uri, target.uri);
    const entries = this.list();
    target.create({ intermediates: true, idempotent: true });
    for (const entry of entries) {
      if (entry instanceof Directory) entry.copy(new Directory(target.uri, entry.name));
      else entry.copy(new File(target.uri, entry.name));
    }
    return target;
  }
  move(destination: any) {
    const target = destination instanceof Directory ? destination : new Directory(destination);
    assertDisjointDirectories(this.uri, target.uri);
    if (!this.exists) throw fsError('ERR_FILESYSTEM_DIRECTORY_NOT_FOUND', `Directory does not exist: ${this.uri}`);
    ensureParent(target.uri);
    fs().renameSync(this.uri, target.uri);
    this.uri = target.uri;
    return target;
  }
  createFile(name: any) {
    const file = new File(this.uri, name);
    file.create();
    return file;
  }
  createDirectory(name: any) {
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
export async function readAsStringAsync(uri: any, { encoding }: any = {}) {
  try {
    return String(fs().readFileSync(uri, encoding === EncodingType.Base64 ? 'base64' : 'utf8') ?? '');
  } catch {
    throw fsError('ERR_FILESYSTEM_FILE_NOT_FOUND', `File does not exist: ${uri}`);
  }
}
export async function writeAsStringAsync(uri: any, contents: any, { encoding, append = false }: any = {}) {
  const manager = fs();
  const write = append ? manager.appendFileSync : manager.writeFileSync;
  write.call(manager, uri, contents, encoding === EncodingType.Base64 ? 'base64' : 'utf8');
}
export async function deleteAsync(uri: any) {
  const stat = statOrNull(uri);
  if (!stat) return;
  if (stat.isDirectory?.()) fs().rmdirSync(uri, true);
  else fs().unlinkSync(uri);
}
export async function getInfoAsync(uri: any) {
  const stat = statOrNull(uri);
  return stat
    ? {
        exists: true,
        uri,
        size: stat.size ?? 0,
        isDirectory: stat.isDirectory?.() ?? false,
        modificationTime: stat.lastModifiedTime ?? 0,
      }
    : { exists: false, uri, isDirectory: false };
}
export async function makeDirectoryAsync(uri: any, { intermediates = false }: any = {}) {
  new Directory(uri).create({ intermediates, idempotent: true });
}
export async function copyAsync({ from, to }: any) {
  fs().copyFileSync(from, to);
}
export async function moveAsync({ from, to }: any) {
  fs().renameSync(from, to);
}
export async function readDirectoryAsync(uri: any) {
  return fs().readdirSync(uri) ?? [];
}
export async function downloadAsync(url: any, toUri: any) {
  const { file, status, headers }: any = await downloadFile(url, new File(toUri), { overwrite: true });
  return { uri: file.uri, status, headers, md5: undefined };
}
export default {
  File,
  Directory,
  Paths,
  FileMode,
  documentDirectory,
  cacheDirectory,
  EncodingType,
  readAsStringAsync,
  writeAsStringAsync,
  deleteAsync,
  getInfoAsync,
  makeDirectoryAsync,
  copyAsync,
  moveAsync,
  readDirectoryAsync,
  downloadAsync,
};
