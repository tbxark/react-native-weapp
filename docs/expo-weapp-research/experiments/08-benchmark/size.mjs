import { readdirSync, readFileSync } from 'node:fs';
import { join, extname } from 'node:path';

function measure(directory) {
  const sizes = { jsBytes: 0, miniProgramBytes: 0, assets: 0 };
  function visit(path) {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name.startsWith('project.') || entry.name.endsWith('.map')) continue;
      const absolutePath = join(path, entry.name);
      if (entry.isDirectory()) {
        visit(absolutePath);
      } else if (entry.isFile()) {
        const bytes = readFileSync(absolutePath).byteLength;
        sizes.assets += 1;
        sizes.miniProgramBytes += bytes;
        if (extname(entry.name) === '.js') sizes.jsBytes += bytes;
      }
    }
  }
  const app = JSON.parse(readFileSync(join(directory, 'app.json'), 'utf8'));
  if (!Array.isArray(app.pages) || app.pages.length === 0) throw new Error(`Invalid app.json in ${directory}`);
  visit(directory);
  return sizes;
}

const [first, ...rest] = process.argv.slice(2);
if (!first) throw new Error('Usage: node size.mjs <mini-program-output> [...]');
console.table(Object.fromEntries([first, ...rest].map((directory) => [directory, measure(directory)])));
