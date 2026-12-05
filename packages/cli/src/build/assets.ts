import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { basename, extname, join, resolve } from 'node:path';

const imagePattern = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
const fontPattern = /\.(ttf|otf|woff2?)$/i;
const fontMimes: Record<string, string> = {
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

async function loadSharp(cwd: any) {
  const requireFromProject = createRequire(resolve(cwd, 'package.json'));
  let localSharp: any;
  try {
    localSharp = requireFromProject.resolve('sharp');
  } catch (error: any) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
  }
  if (localSharp) return requireFromProject(localSharp);
  try {
    return (await import('sharp')).default;
  } catch (error: any) {
    throw new Error(
      'optimizeImages requires the optional sharp dependency. Install it in your project with: npm install -D sharp',
      { cause: error },
    );
  }
}

const optimizablePattern = /\.(png|jpe?g)$/i;

async function optimizeImage(buffer: any, extension: any, optimize: any, cwd: any) {
  if (!optimize || !optimizablePattern.test(extension)) return { buffer, extension };
  const sharp = await loadSharp(cwd);
  const quality = optimize.quality ?? 80;
  if (optimize.format === 'webp')
    return { buffer: await sharp(buffer).webp({ quality }).toBuffer(), extension: '.webp' };
  if (extension === '.png')
    return { buffer: await sharp(buffer).png({ compressionLevel: 9, palette: true, quality }).toBuffer(), extension };
  return {
    buffer: await sharp(buffer)
      .jpeg({ quality: Math.min(quality, 85), mozjpeg: true })
      .toBuffer(),
    extension,
  };
}

export function imagesPlugin(
  project: any,
  prefix: any,
  optimize: any,
  cwd: any,
  fonts?: { mode?: 'inline' | 'remote'; publicBaseUrl?: string; inlineThresholdBytes?: number },
  remoteFontsDir?: string,
  remoteFonts?: Array<{ file: string; sourcePath: string; url: string; bytes: number }>,
) {
  return {
    name: 'react-native-weapp-images',
    async load(id: any) {
      if (!imagePattern.test(id) && !fontPattern.test(id)) return;
      const raw = await readFile(id);
      const sourceExtension = extname(id).toLowerCase();
      // Fonts default to inline data URIs because wx.loadFontFace rejects local
      // package paths; in remote mode, fonts >= inlineThresholdBytes emit to
      // remoteFontsDir and resolve to HTTPS URLs outside the 2 MiB main package.
      if (fontPattern.test(id)) {
        const threshold = fonts?.inlineThresholdBytes ?? 100 * 1024;
        if (fonts?.mode === 'remote' && raw.length >= threshold && remoteFontsDir) {
          const hash = createHash('sha256').update(raw).digest('hex').slice(0, 12);
          const filename = `${hash}-${basename(id, extname(id)).replace(/[^\w-]/g, '-')}${sourceExtension}`;
          await mkdir(remoteFontsDir, { recursive: true });
          await writeFile(join(remoteFontsDir, filename), raw);
          const baseUrl = String(fonts.publicBaseUrl).replace(/\/+$/, '');
          const url = `${baseUrl}/${filename}`;
          remoteFonts?.push({ file: filename, sourcePath: id, url, bytes: raw.length });
          return { code: `module.exports = ${JSON.stringify(url)};`, moduleType: 'js' };
        }
        const mime = fontMimes[sourceExtension] ?? 'font/ttf';
        if (raw.length > 200 * 1024)
          console.warn(
            `[react-native-weapp] font ${basename(id)} is ${Math.round(raw.length / 1024)}KB; inlining it as base64 adds ~${Math.round((raw.length * 4) / 3 / 1024)}KB to the JS bundle`,
          );
        return { code: `module.exports = "data:${mime};base64,${raw.toString('base64')}"`, moduleType: 'js' };
      }
      const { buffer: image, extension } = await optimizeImage(raw, sourceExtension, optimize, cwd);
      const hash = createHash('sha256').update(image).digest('hex').slice(0, 12);
      const filename = `${hash}-${basename(id, extname(id)).replace(/[^\w-]/g, '-')}${extension}`;
      await mkdir(join(project, 'assets'), { recursive: true });
      await writeFile(join(project, 'assets', filename), image);
      return { code: `module.exports = ${JSON.stringify(`${prefix}${filename}`)};`, moduleType: 'js' };
    },
  };
}
