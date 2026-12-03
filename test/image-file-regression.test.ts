import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import {
  FlipType,
  ImageManipulator,
  manipulateAsync,
  SaveFormat,
} from '../packages/shims/src/shims/expo-image-manipulator.js';
import {
  Directory,
  File,
  FileMode,
  Paths,
  downloadAsync,
  writeAsStringAsync,
} from '../packages/shims/src/shims/expo-file-system.js';

async function withWx(wx?, callback?): Promise<any> {
  const previous = globalThis.wx;
  globalThis.wx = wx;
  try {
    return await callback();
  } finally {
    if (previous === undefined) delete globalThis.wx;
    else globalThis.wx = previous;
  }
}

const original = [
  ['A', 'B', 'C', 'D', 'E'],
  ['F', 'G', 'H', 'I', 'J'],
  ['K', 'L', 'M', 'N', 'O'],
  ['P', 'Q', 'R', 'S', 'T'],
];

function imageWx(rows = original): any {
  const files = new Map<any, any>();
  const encodings: any[] = [];
  const removed: any[] = [];
  const source = { width: rows[0].length, height: rows.length, pixels: rows.map((row) => row.slice()) };
  const manager = {
    writeFileSync(path, data, encoding): any {
      assert.equal(encoding, 'base64');
      files.set(path, JSON.parse(Buffer.from(data, 'base64').toString()));
    },
    unlinkSync(path): any {
      removed.push(path);
      files.delete(path);
    },
  };
  const wx = {
    env: { USER_DATA_PATH: 'wxfile://usr' },
    files,
    encodings,
    removed,
    rejectIntermediateLoads: false,
    getFileSystemManager: () => manager,
    getImageInfo({ src, success, fail }): any {
      if (src === 'img://source') success({ width: source.width, height: source.height });
      else fail({ errMsg: 'missing image' });
    },
    createOffscreenCanvas({ width, height }): any {
      const canvas = {
        width,
        height,
        pixels: Array.from({ length: height }, () => Array(width).fill(null)),
        createImage(): any {
          return {
            set src(uri) {
              queueMicrotask(() => {
                const image = uri === 'img://source' ? source : files.get(uri);
                if (!image || (uri !== 'img://source' && wx.rejectIntermediateLoads)) {
                  this.onerror?.();
                  return;
                }
                this.width = image.width;
                this.height = image.height;
                this.pixels = image.pixels.map((row) => row.slice());
                this.onload?.();
              });
            },
          };
        },
        getContext(): any {
          let matrix = [1, 0, 0, 1, 0, 0];
          const stack: any[] = [];
          const transform = ([a, b, c, d, e, f]) => {
            const [A, B, C, D, E, F] = matrix;
            matrix = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F];
          };
          return {
            save() {
              stack.push(matrix.slice());
            },
            restore() {
              matrix = stack.pop();
            },
            translate(x, y) {
              transform([1, 0, 0, 1, x, y]);
            },
            scale(x, y) {
              transform([x, 0, 0, y, 0, 0]);
            },
            rotate(angle) {
              transform([Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0]);
            },
            drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh): any {
              const [a, b, c, d, e, f] = matrix;
              const determinant = a * d - b * c;
              for (let y = 0; y < height; y += 1) {
                for (let x = 0; x < width; x += 1) {
                  const px = x + 0.5 - e;
                  const py = y + 0.5 - f;
                  const localX = (d * px - c * py) / determinant;
                  const localY = (-b * px + a * py) / determinant;
                  const u = (localX - dx) / dw;
                  const v = (localY - dy) / dh;
                  if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
                  const sourceX = Math.floor(sx + u * sw);
                  const sourceY = Math.floor(sy + v * sh);
                  if (sourceX >= 0 && sourceX < image.width && sourceY >= 0 && sourceY < image.height) {
                    canvas.pixels[y][x] = image.pixels[sourceY][sourceX];
                  }
                }
              }
            },
          };
        },
        toDataURL(mime, quality): any {
          encodings.push({ mime, quality });
          const data = Buffer.from(JSON.stringify({ width, height, pixels: canvas.pixels })).toString('base64');
          return `data:${mime};base64,${data}`;
        },
      };
      return canvas;
    },
  };
  return wx;
}

async function savedPixels(context?): Promise<any> {
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.PNG, base64: true });
  const image = JSON.parse(Buffer.from(saved.base64, 'base64').toString());
  assert.equal(saved.width, image.width);
  assert.equal(saved.height, image.height);
  return image.pixels;
}

function manipulate(): any {
  return ImageManipulator.manipulate('img://source');
}

test('consecutive crops use the previous crop as their source', async () => {
  const wx = imageWx();
  await withWx(wx, async () => {
    const pixels = await savedPixels(
      manipulate()
        .crop({ originX: 1, originY: 1, width: 4, height: 3 })
        .crop({ originX: 1, originY: 1, width: 2, height: 2 }),
    );
    assert.deepEqual(pixels, [
      ['M', 'N'],
      ['R', 'S'],
    ]);
    assert.equal(wx.removed.length, 1);
    assert.equal(wx.files.size, 1);
  });
});

test('crop, resize, rotate and flip are applied in call order', async () => {
  await withWx(imageWx(), async () => {
    assert.deepEqual(
      await savedPixels(
        manipulate().resize({ width: 10, height: 8 }).crop({ originX: 2, originY: 1, width: 4, height: 4 }),
      ),
      [
        ['B', 'B', 'C', 'C'],
        ['G', 'G', 'H', 'H'],
        ['G', 'G', 'H', 'H'],
        ['L', 'L', 'M', 'M'],
      ],
    );
    assert.deepEqual(
      await savedPixels(
        manipulate().crop({ originX: 2, originY: 1, width: 2, height: 2 }).resize({ width: 4, height: 4 }),
      ),
      [
        ['H', 'H', 'I', 'I'],
        ['H', 'H', 'I', 'I'],
        ['M', 'M', 'N', 'N'],
        ['M', 'M', 'N', 'N'],
      ],
    );
    assert.deepEqual(await savedPixels(manipulate().rotate(90).crop({ originX: 1, originY: 1, width: 2, height: 3 })), [
      ['L', 'G'],
      ['M', 'H'],
      ['N', 'I'],
    ]);
    assert.deepEqual(
      await savedPixels(
        manipulate().crop({ originX: 1, originY: 0, width: 3, height: 2 }).flip(FlipType.Horizontal).rotate(90),
      ),
      [
        ['I', 'D'],
        ['H', 'C'],
        ['G', 'B'],
      ],
    );
    assert.deepEqual(await savedPixels(manipulate().flip(FlipType.Vertical).rotate(90)), [
      ['A', 'F', 'K', 'P'],
      ['B', 'G', 'L', 'Q'],
      ['C', 'H', 'M', 'R'],
      ['D', 'I', 'N', 'S'],
      ['E', 'J', 'O', 'T'],
    ]);
    assert.deepEqual(await savedPixels(manipulate().rotate(-90).flip(FlipType.Horizontal)), [
      ['T', 'O', 'J', 'E'],
      ['S', 'N', 'I', 'D'],
      ['R', 'M', 'H', 'C'],
      ['Q', 'L', 'G', 'B'],
      ['P', 'K', 'F', 'A'],
    ]);
  });
});

test('each resize is rasterized and aspect ratio uses the current dimensions', async () => {
  await withWx(imageWx(), async () => {
    assert.deepEqual(await savedPixels(manipulate().resize({ width: 2, height: 2 }).resize({ width: 4, height: 4 })), [
      ['G', 'G', 'I', 'I'],
      ['G', 'G', 'I', 'I'],
      ['Q', 'Q', 'S', 'S'],
      ['Q', 'Q', 'S', 'S'],
    ]);
    assert.deepEqual(await savedPixels(manipulate().resize({ height: 2 })), [
      ['F', 'H', 'J'],
      ['P', 'R', 'T'],
    ]);
    assert.deepEqual(
      await savedPixels(manipulate().crop({ originX: 1, originY: 1, width: 4, height: 2 }).resize({ width: 2 })),
      [['M', 'O']],
    );
    assert.deepEqual(
      await savedPixels(manipulate().crop({ originX: 1, originY: 1, width: 4, height: 3 }).resize({ height: 2 })),
      [
        ['G', 'I', 'J'],
        ['Q', 'S', 'T'],
      ],
    );
    const rotated = await manipulate().rotate(45).renderAsync();
    assert.equal(rotated.width, 7);
    assert.equal(rotated.height, 7);
    const halfTurn = await manipulate().rotate(180).renderAsync();
    assert.equal(halfTurn.width, 5);
    assert.equal(halfTurn.height, 4);
  });
});

test('zero-operation saves load the original for base64 and explicit formats', async () => {
  const wx = imageWx();
  await withWx(wx, async () => {
    const rendered = await manipulate().renderAsync();
    assert.deepEqual(await rendered.saveAsync(), { uri: 'img://source', width: 5, height: 4 });
    for (const [format, extension, mime] of [
      [SaveFormat.JPEG, 'jpg', 'image/jpeg'],
      [SaveFormat.PNG, 'png', 'image/png'],
      [SaveFormat.WEBP, 'webp', 'image/webp'],
    ]) {
      const saved = await rendered.saveAsync({ format, compress: 0.6, base64: true });
      assert.match(saved.uri, new RegExp(`\\.${extension}$`));
      assert.deepEqual(JSON.parse(Buffer.from(saved.base64, 'base64').toString()).pixels, original);
      assert.deepEqual(wx.files.get(saved.uri).pixels, original);
      assert.deepEqual(wx.encodings.at(-1), { mime, quality: 0.6 });
    }
    const explicit = await (await manipulate().renderAsync()).saveAsync({ format: SaveFormat.PNG });
    assert.match(explicit.uri, /\.png$/);
    assert.deepEqual(wx.files.get(explicit.uri).pixels, original);
    const legacy = await manipulateAsync('img://source', [], { base64: true });
    assert.deepEqual(JSON.parse(Buffer.from((legacy as any).base64, 'base64').toString()).pixels, original);
    const transformed = await manipulateAsync(
      'img://source',
      [{ crop: { originX: 1, originY: 0, width: 3, height: 2 } }, { rotate: 90 }, { flip: FlipType.Vertical }],
      { format: SaveFormat.WEBP, base64: true },
    );
    assert.match(transformed.uri, /\.webp$/);
    assert.deepEqual(JSON.parse(Buffer.from((transformed as any).base64, 'base64').toString()).pixels, [
      ['I', 'D'],
      ['H', 'C'],
      ['G', 'B'],
    ]);
  });
});

test('unsupported canvas formats fail instead of producing a mislabeled file', async () => {
  const wx = imageWx();
  const createCanvas = wx.createOffscreenCanvas;
  wx.createOffscreenCanvas = (options) => {
    const canvas = createCanvas(options);
    const toDataURL = canvas.toDataURL;
    canvas.toDataURL = (_mime, quality) => toDataURL('image/png', quality);
    return canvas;
  };
  await withWx(wx, async () => {
    const rendered = await manipulate().rotate(90).renderAsync();
    await assert.rejects(rendered.saveAsync({ format: SaveFormat.WEBP }), /does not support image\/webp/);
    assert.equal(wx.files.size, 0);
  });

  const noPng = imageWx();
  const createWithoutPng = noPng.createOffscreenCanvas;
  noPng.createOffscreenCanvas = (options) => {
    const canvas = createWithoutPng(options);
    const toDataURL = canvas.toDataURL;
    canvas.toDataURL = (_mime, quality) => toDataURL('image/jpeg', quality);
    return canvas;
  };
  await withWx(noPng, async () => {
    await assert.rejects(manipulate().resize({ width: 3 }).rotate(90).renderAsync(), /does not support image\/png/);
    assert.equal(noPng.files.size, 0);
  });
});

test('partially written intermediate PNG files are removed on write failure', async () => {
  const wx = imageWx();
  const manager = wx.getFileSystemManager();
  const write = manager.writeFileSync;
  manager.writeFileSync = (...args) => {
    write(...args);
    throw new Error('disk full');
  };
  await withWx(wx, async () => {
    await assert.rejects(manipulate().resize({ width: 3 }).rotate(90).renderAsync(), /disk full/);
    assert.equal(wx.removed.length, 1);
    assert.equal(wx.files.size, 0);
  });
});

test('intermediate PNG files are cleaned up when image loading fails', async () => {
  const wx = imageWx();
  wx.rejectIntermediateLoads = true;
  await withWx(wx, async () => {
    await assert.rejects(manipulate().resize({ width: 3 }).rotate(90).renderAsync(), /failed to load/);
    assert.equal(wx.encodings[0].mime, 'image/png');
    assert.equal(wx.removed.length, 1);
    assert.equal(wx.files.size, 0);
  });
});

function fileWx(): any {
  const files = new Map<any, any>();
  const writes: any[] = [];
  const directories = new Set(['wxfile://usr', 'wxfile://usr/cache']);
  const manager = {
    statSync(path): any {
      if (directories.has(path)) return { size: 0, isDirectory: () => true };
      if (files.has(path))
        return { size: files.get(path).data.byteLength ?? files.get(path).data.length, isDirectory: () => false };
      throw new Error('not found');
    },
    writeFileSync(path, data, encoding): any {
      const copy = encoding === 'binary' ? data.slice(0) : data;
      files.set(path, { data: copy, encoding });
      writes.push({ path, data: copy, encoding });
    },
    appendFileSync(path, data, encoding): any {
      const previous = files.get(path)?.data ?? '';
      if (encoding === 'utf8') files.set(path, { data: String(previous) + data, encoding });
      writes.push({ path, data, encoding, append: true });
    },
    readFileSync(path): any {
      return files.get(path).data;
    },
    copyFileSync(from, to): any {
      if (!files.has(from)) throw new Error('not found');
      files.set(to, files.get(from));
    },
    renameSync(from, to): any {
      this.copyFileSync(from, to);
      files.delete(from);
    },
    mkdirSync(path) {
      directories.add(path);
    },
  };
  return { env: { USER_DATA_PATH: 'wxfile://usr' }, getFileSystemManager: () => manager, files, writes };
}

test('document and cache paths are Directory objects usable in paths and constructors', async () => {
  await withWx(fileWx(), async () => {
    assert.ok(Paths.document instanceof Directory);
    assert.ok(Paths.cache instanceof Directory);
    assert.equal(Paths.document.uri, 'wxfile://usr');
    assert.equal(Paths.cache.uri, 'wxfile://usr/cache');
    assert.equal(Paths.document.exists, true);
    assert.equal(Paths.cache.exists, true);
    assert.equal(Paths.join(Paths.document, 'pets', 'image.png'), 'wxfile://usr/pets/image.png');
    assert.equal(new Directory(Paths.document, 'pets').uri, 'wxfile://usr/pets');
    assert.equal(new File(Paths.cache, 'image.png').uri, 'wxfile://usr/cache/image.png');
    assert.equal(Paths.basename(Paths.cache), 'cache');
    assert.equal(Paths.dirname(Paths.cache), 'wxfile://usr');
    assert.equal(Paths.normalize(Paths.cache), 'wxfile://usr/cache');
    assert.equal(Paths.isAbsolute(Paths.cache), true);
    assert.equal(Paths.info(Paths.document).uri, 'wxfile://usr');
  });
});

test('file path operations preserve roots and resolve relative segments consistently', () => {
  for (const root of ['/', 'wxfile://usr', 'http://usr', 'file:///']) {
    const path = new Directory(root);
    const prefix = root.endsWith('/') ? root : `${root}/`;
    assert.equal(path.uri, root);
    assert.equal(path.parentDirectory.uri, root);
    assert.equal(Paths.dirname(path), root);
    assert.equal(Paths.join(path, 'one', '..', 'two'), `${prefix}two`);
    assert.equal(Paths.normalize(Paths.join(path, '..', 'two')), `${prefix}two`);
    assert.equal(Paths.basename(path), '');
  }
  assert.equal(Paths.dirname('photo.png'), '.');
  assert.equal(Paths.normalize('../pics//./a/..'), '../pics');
  assert.equal(
    Paths.relative(new Directory('wxfile://usr/photos/.'), new File('wxfile://usr/documents/note.txt')),
    '../documents/note.txt',
  );
  assert.equal(Paths.relative('wxfile://usr/a', 'wxfile://usr/a/foo/..'), '');
  assert.equal(Paths.relative('wxfile://usr/a', 'wxfile://tmp/b'), 'wxfile://tmp/b');
  assert.deepEqual(Paths.parse('pics/photo.png'), {
    root: '',
    dir: 'pics',
    base: 'photo.png',
    ext: '.png',
    name: 'photo',
  });
  assert.deepEqual(Paths.parse('wxfile://usr/photos/../.keep'), {
    root: 'wxfile://usr',
    dir: 'wxfile://usr',
    base: '.keep',
    ext: '',
    name: '.keep',
  });
});

test('File.copy and File.move use the source name when given a Directory', async () => {
  await withWx(fileWx(), async () => {
    const source = new File(Paths.document, 'report.txt');
    source.writeSync('source');
    const original = source.uri;
    const target = new File(Paths.cache, source.name);
    target.writeSync('existing');

    assert.throws(() => source.copy(Paths.cache), { code: 'ERR_FILESYSTEM_FILE_EXISTS' });
    assert.throws(() => source.move(target), { code: 'ERR_FILESYSTEM_FILE_EXISTS' });
    assert.equal(source.uri, original);
    assert.equal(source.textSync(), 'source');
    assert.equal(target.textSync(), 'existing');

    const copied = source.copy(Paths.cache, { overwrite: true });
    assert.equal(copied.uri, target.uri);
    assert.equal(copied.textSync(), 'source');
    assert.equal(source.uri, original);

    target.writeSync('another existing file');
    const moved = source.move(Paths.cache, { overwrite: true });
    assert.equal(moved.uri, target.uri);
    assert.equal(source.uri, target.uri);
    assert.equal(source.textSync(), 'source');
    assert.equal(new File(original).exists, false);
  });
});

test('file relocation validates both paths and keeps the source URI on rename failure', async () => {
  const wx = fileWx();
  await withWx(wx, async () => {
    const source = new File(Paths.document, 'report.txt');
    const missing = new Directory(Paths.document, 'missing');
    const target = new File(missing, 'report.txt');
    for (const method of ['copy', 'move']) {
      assert.throws(() => source[method](target), { code: 'ERR_FILESYSTEM_FILE_NOT_FOUND' });
      assert.equal(missing.exists, false);
    }

    source.writeSync('source');
    for (const method of ['copy', 'move']) {
      assert.throws(() => source[method](missing), { code: 'ERR_FILESYSTEM_DIRECTORY_NOT_FOUND' });
      assert.throws(() => source[method](new File(Paths.document, 'cache', '..', source.name), { overwrite: true }), {
        code: 'ERR_FILESYSTEM_INVALID_DESTINATION',
      });
      assert.throws(() => source[method](new File(Paths.cache), { overwrite: true }), {
        code: 'ERR_FILESYSTEM_INVALID_DESTINATION',
      });
    }

    const existing = new File(Paths.cache, 'existing.txt');
    existing.writeSync('existing');
    wx.getFileSystemManager().renameSync = () => {
      throw new Error('rename failed');
    };
    assert.throws(() => source.move(existing, { overwrite: true }), /rename failed/);
    assert.equal(source.uri, Paths.join(Paths.document, 'report.txt'));
    assert.equal(source.textSync(), 'source');
    assert.equal(existing.textSync(), 'existing');
  });
});

test('creating file parents stops on a parent file or a genuine mkdir failure', async () => {
  const wx = fileWx();
  const manager = wx.getFileSystemManager();
  const mkdir = manager.mkdirSync;
  const attempted: any[] = [];
  const denied = new Error('permission denied');
  manager.mkdirSync = (uri) => {
    attempted.push(uri);
    if (uri === 'wxfile://usr/denied') throw denied;
    mkdir(uri);
    if (uri === 'wxfile://usr/concurrent') throw new Error('already exists');
  };

  await withWx(wx, async () => {
    const occupied = new File(Paths.document, 'occupied');
    occupied.writeSync('original');
    const child = new File(occupied, 'subdirectory', 'child.txt');
    assert.throws(() => child.writeSync('unwanted'), { code: 'ERR_FILESYSTEM_INVALID_DESTINATION' });
    assert.deepEqual(attempted, []);
    assert.equal(occupied.textSync(), 'original');

    const missing = new File(Paths.document, 'denied', 'subdirectory', 'child.txt');
    assert.throws(
      () => missing.create({ intermediates: true }),
      (error: any) => error === denied,
    );
    assert.deepEqual(attempted, ['wxfile://usr/denied']);
    assert.equal(wx.writes.length, 1);

    const concurrent = new File(Paths.document, 'concurrent', 'subdirectory', 'child.txt');
    concurrent.writeSync('ok');
    assert.equal(concurrent.textSync(), 'ok');
  });
});

test('downloads reject HTTP errors and preserve successful response status', async () => {
  const wx = fileWx();
  wx.files.set('wxfile://tmp/response', { data: 'downloaded', encoding: 'utf8' });
  let statusCode = 206;
  let requests = 0;
  wx.downloadFile = ({ success }) => {
    requests += 1;
    success({ statusCode, tempFilePath: 'wxfile://tmp/response', header: { 'content-type': 'text/plain' } });
  };
  await withWx(wx, async () => {
    const uri = 'wxfile://usr/download.txt';
    const result = await downloadAsync('https://example.test/file', uri);
    assert.equal(result.status, 206);
    assert.deepEqual(result.headers, { 'content-type': 'text/plain' });
    assert.equal(new File(uri).textSync(), 'downloaded');
    await assert.rejects(File.downloadFileAsync('https://example.test/file', new File(uri)), /File already exists/);
    assert.equal(requests, 1, 'an existing destination is rejected before downloading');
    assert.equal(
      (await File.downloadFileAsync('https://example.test/file', new File(uri), { idempotent: true })).uri,
      uri,
    );
    statusCode = 404;
    const failed = new File('wxfile://usr/not-found.txt');
    await assert.rejects(File.downloadFileAsync('https://example.test/file', failed), /HTTP status 404/);
    assert.equal(failed.exists, false);
    await assert.rejects(downloadAsync('https://example.test/file', uri), /HTTP status 404/);
    assert.equal(new File(uri).textSync(), 'downloaded');
  });
});

test('non-overwriting downloads check the original destination again before copying', async () => {
  const wx = fileWx();
  const pending: any[] = [];
  wx.downloadFile = ({ success }) => pending.push(success);
  wx.files.set('wxfile://tmp/one', { data: 'first', encoding: 'utf8' });
  wx.files.set('wxfile://tmp/two', { data: 'second', encoding: 'utf8' });
  await withWx(wx, async () => {
    const url = 'https://example.test/file';
    const destination = new File(Paths.cache, 'shared.txt');
    const first = File.downloadFileAsync(url, destination);
    const second = File.downloadFileAsync(url, destination);
    pending.shift()({ statusCode: 200, tempFilePath: 'wxfile://tmp/one' });
    assert.equal((await first).textSync(), 'first');
    const rejected = assert.rejects(second, { code: 'ERR_FILESYSTEM_FILE_EXISTS' });
    pending.shift()({ statusCode: 200, tempFilePath: 'wxfile://tmp/two' });
    await rejected;
    assert.equal(destination.textSync(), 'first');

    const overwrite = File.downloadFileAsync(url, destination, { idempotent: true });
    pending.shift()({ statusCode: 200, tempFilePath: 'wxfile://tmp/two' });
    assert.equal((await overwrite).textSync(), 'second');

    await assert.rejects(File.downloadFileAsync(url, Paths.cache.uri, { idempotent: true }), {
      code: 'ERR_FILESYSTEM_INVALID_DESTINATION',
    });
    assert.equal(pending.length, 0);
  });
});

test('moving a File object does not redirect a pending download', async () => {
  const wx = fileWx();
  let finish;
  wx.downloadFile = ({ success }) => {
    finish = success;
  };
  wx.files.set('wxfile://tmp/source', { data: 'download', encoding: 'utf8' });
  await withWx(wx, async () => {
    const destination = new File(Paths.cache, 'original.txt');
    const original = destination.uri;
    const result = File.downloadFileAsync('https://example.test/file', destination);
    destination.writeSync('local data');
    destination.move(new File(Paths.cache, 'moved.txt'));
    finish({ statusCode: 200, tempFilePath: 'wxfile://tmp/source' });

    const file = await result;
    assert.equal(file.uri, original);
    assert.equal(file.textSync(), 'download');
    assert.equal(destination.textSync(), 'local data');
  });
});

test('File.write preserves ArrayBuffer and Uint8Array bytes across realms and offsets', async () => {
  const wx = fileWx();
  await withWx(wx, async () => {
    const file = new File(Paths.cache, 'bytes.bin');
    const cases = [
      [new Uint8Array([0, 128, 255]).buffer, [0, 128, 255]],
      [new Uint8Array([9, 1, 128, 255, 9]).subarray(1, 4), [1, 128, 255]],
      [runInNewContext('new Uint8Array([17, 128, 255]).buffer'), [17, 128, 255]],
      [runInNewContext('new Uint8Array([9, 32, 0, 255, 9]).subarray(1, 4)'), [32, 0, 255]],
      [new Uint8Array(0).buffer, []],
    ];
    for (const [input, expected] of cases) {
      await file.write(input);
      const write = wx.writes.at(-1);
      assert.equal(write.encoding, 'binary');
      assert.ok(write.data instanceof ArrayBuffer);
      assert.deepEqual([...new Uint8Array(write.data)], expected);
      assert.deepEqual([...file.bytesSync()], expected);
    }
    await file.write('hello');
    assert.equal(wx.writes.at(-1).encoding, 'utf8');
    assert.equal(file.textSync(), 'hello');
    await file.write(' world', { append: true });
    assert.equal(wx.writes.at(-1).append, true);
    assert.equal(file.textSync(), 'hello world');
    file.writeSync('SGk=', { encoding: 'base64' });
    assert.equal(wx.writes.at(-1).encoding, 'base64');
    assert.equal(wx.writes.at(-1).data, 'SGk=');
  });
});

test('legacy writeAsStringAsync appends without replacing existing contents', async () => {
  const wx = fileWx();
  await withWx(wx, async () => {
    const file = new File(Paths.cache, 'legacy.txt');
    await writeAsStringAsync(file.uri, 'original');
    await writeAsStringAsync(file.uri, ' suffix', { append: true });
    assert.equal(file.textSync(), 'original suffix');

    await writeAsStringAsync(file.uri, 'replacement');
    assert.equal(file.textSync(), 'replacement');

    await writeAsStringAsync(file.uri, 'SGk=', { append: true, encoding: 'base64' });
    assert.deepEqual(wx.writes.at(-1), { path: file.uri, data: 'SGk=', append: true, encoding: 'base64' });
  });
});

test('file handles enforce modes, advance the cursor, and stop accepting operations after close', async () => {
  await withWx(fileWx(), async () => {
    const file = new File(Paths.cache, 'bytes.bin');
    assert.throws(() => file.open(), { code: 'ERR_FILESYSTEM_FILE_NOT_FOUND' });
    file.writeSync(new Uint8Array([1, 2, 3]));

    const reader = file.open(FileMode.ReadOnly);
    assert.throws(() => {
      reader.offset = -1;
    }, RangeError);
    await assert.rejects(reader.readBytes(-1), RangeError);
    assert.deepEqual([...reader.readBytesSync(1)], [1]);
    assert.deepEqual([...(await reader.readBytes(2))], [2, 3]);
    assert.equal(reader.offset, 3);
    assert.deepEqual([...(await reader.readBytes(2))], []);
    await assert.rejects(reader.writeBytes(new Uint8Array([9])), { code: 'ERR_FILESYSTEM_READ_ONLY' });

    const writer = file.open(FileMode.WriteOnly);
    assert.throws(() => writer.readBytesSync(1), { code: 'ERR_FILESYSTEM_WRITE_ONLY' });
    writer.offset = 1;
    await writer.writeBytes(new Uint8Array([4, 5]));
    writer.offset = 100;
    writer.writeBytesSync(new Uint8Array([6]));
    assert.equal(writer.offset, 4);
    assert.deepEqual([...file.bytesSync()], [1, 4, 5, 6]);

    writer.close();
    writer.close();
    assert.equal(writer.offset, null);
    assert.equal(writer.size, null);
    assert.throws(
      () => {
        writer.offset = 0;
      },
      { code: 'ERR_FILESYSTEM_HANDLE_CLOSED' },
    );
    assert.throws(() => writer.writeBytesSync(new Uint8Array([9])), { code: 'ERR_FILESYSTEM_HANDLE_CLOSED' });
    reader.close();
    await assert.rejects(reader.readBytes(1), { code: 'ERR_FILESYSTEM_HANDLE_CLOSED' });
    assert.deepEqual([...file.bytesSync()], [1, 4, 5, 6]);
  });
});
