import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

type Manifest = Record<string, unknown>;

const packageNames = ['host-spec', 'runtime', 'components', 'shims', 'cli', 'web'] as const;
const scopedName = (name: string) => `@react-native-weapp/${name}`;
const semver =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const packEnv = {
  ...process.env,
  COREPACK_ENABLE_NETWORK: '0',
  PNPM_CONFIG_OFFLINE: 'true',
  PNPM_CONFIG_IGNORE_SCRIPTS: 'true',
  PNPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS: 'false',
  npm_config_offline: 'true',
  npm_config_ignore_scripts: 'true',
  npm_config_manage_package_manager_versions: 'false',
};

function fail(message: string): never {
  throw new Error(message);
}

function run(command: string, args: string[], cwd: string): string {
  const result = spawnSync(command, args, { cwd, env: packEnv, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    const detail = [result.error?.message, result.stderr?.trim(), result.stdout?.trim()].filter(Boolean).join('\n');
    fail(`${command} failed${result.status === null ? '' : ` (exit ${result.status})`}${detail ? `:\n${detail}` : ''}`);
  }
  return result.stdout;
}

function inside(parent: string, child: string): boolean {
  const path = relative(parent, child);
  return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`));
}

function directory(path: string): void {
  if (!lstatSync(path).isDirectory()) fail(`Expected a real directory: ${path}`);
}

function regularFile(path: string): void {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size === 0) fail(`Expected a nonempty regular file: ${path}`);
}

function manifest(path: string, expectedName: string, expectedVersion?: string): Manifest {
  regularFile(path);
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`Invalid manifest: ${path}`);
  const data = value as Manifest;
  if (data.name !== expectedName) fail(`Expected ${expectedName} in ${path}, got ${String(data.name)}`);
  if (typeof data.version !== 'string' || !semver.test(data.version)) fail(`Invalid version in ${path}`);
  if (expectedVersion !== undefined && data.version !== expectedVersion)
    fail(`Version mismatch in ${path}: expected ${expectedVersion}, got ${data.version}`);
  return data;
}

function checkNormalized(data: Manifest, label: string): void {
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    const dependencies = data[field];
    if (dependencies === undefined) continue;
    if (!dependencies || typeof dependencies !== 'object' || Array.isArray(dependencies))
      fail(`Invalid ${field} in ${label}`);
    for (const [name, range] of Object.entries(dependencies)) {
      if (typeof range !== 'string' || /^\s*workspace:/i.test(range)) fail(`Unnormalized ${field}.${name} in ${label}`);
    }
  }
}

function checkFacade(data: Manifest, label: string): void {
  const dependencies = data.dependencies;
  if (!dependencies || typeof dependencies !== 'object' || Array.isArray(dependencies))
    fail(`Missing facade dependencies in ${label}`);
  const lists = [data.bundledDependencies, data.bundleDependencies].filter((value) => value !== undefined);
  if (
    !lists.length ||
    lists.some((list) => !Array.isArray(list) || packageNames.some((name) => !list.includes(scopedName(name))))
  ) {
    fail(`Facade must bundle all six scoped packages in ${label}`);
  }
  for (const name of packageNames) {
    if (typeof (dependencies as Manifest)[scopedName(name)] !== 'string')
      fail(`Facade must depend on ${scopedName(name)} in ${label}`);
  }
}

// pnpm-generated archives must only contain files and directories under package/.
// Reject links rather than allowing an archive to redirect extraction outside staging.
function checkArchive(path: string, cwd: string): void {
  regularFile(path);
  const names = run('tar', ['-tzf', path], cwd).split('\n').filter(Boolean);
  if (!names.length) fail(`Empty archive: ${path}`);
  const seen = new Set<string>();
  for (const name of names) {
    const normalized = name.endsWith('/') ? name.slice(0, -1) : name;
    const parts = normalized.split('/');
    if (
      parts[0] !== 'package' ||
      parts.some((part) => !part || part === '.' || part === '..') ||
      /[\\\x00-\x1f\x7f]/.test(name)
    ) {
      fail(`Unsafe archive path in ${path}: ${JSON.stringify(name)}`);
    }
    if (seen.has(normalized)) fail(`Duplicate archive path in ${path}: ${name}`);
    seen.add(normalized);
  }
  const listing = run('tar', ['-tvzf', path], cwd).split('\n').filter(Boolean);
  if (listing.length !== names.length || listing.some((line) => !/^[d-]/.test(line)))
    fail(`Archive contains links or unsupported entries: ${path}`);
}

function checkEntry(root: string, target: string, label: string): void {
  if (!target || target.includes('\\') || isAbsolute(target)) fail(`Invalid ${label} target: ${target}`);
  const path = resolve(root, target);
  if (!inside(root, path)) fail(`${label} target escapes the package: ${target}`);
  if (target.includes('*')) return;
  const stat = lstatSync(path);
  if (!stat.isFile() && !stat.isDirectory()) fail(`Invalid ${label} target: ${target}`);
}

function checkExports(root: string, value: unknown): void {
  if (typeof value === 'string') {
    if (value.startsWith('./')) checkEntry(root, value, 'exports');
  } else if (Array.isArray(value)) {
    for (const entry of value) checkExports(root, entry);
  } else if (value && typeof value === 'object') {
    for (const entry of Object.values(value)) checkExports(root, entry);
  }
}

function checkPackageEntries(root: string, data: Manifest): void {
  for (const field of ['types', 'typings', 'main']) {
    if (typeof data[field] === 'string') checkEntry(root, data[field] as string, field);
  }
  if (typeof data.bin === 'string') checkEntry(root, data.bin, 'bin');
  else if (data.bin && typeof data.bin === 'object' && !Array.isArray(data.bin)) {
    for (const target of Object.values(data.bin)) {
      if (typeof target !== 'string') fail('Invalid facade bin target');
      checkEntry(root, target, 'bin');
    }
  } else if (data.bin !== undefined) fail('Invalid facade bin');
  checkExports(root, data.exports);
}

function checkNoNestedCopies(root: string): void {
  const allowed = new Set(packageNames.map((name) => join(root, 'node_modules', '@react-native-weapp', name)));
  function visit(dir: string): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isSymbolicLink()) fail(`Unexpected link in staging: ${path}`);
      if (!entry.isDirectory()) continue;
      if (
        packageNames.some((name) => path.endsWith(`${sep}node_modules${sep}@react-native-weapp${sep}${name}`)) &&
        !allowed.has(path)
      ) {
        fail(`Nested internal package would duplicate a singleton: ${path}`);
      }
      visit(path);
    }
  }
  visit(root);
}

function fileHash(path: string): string {
  const hash = createHash('sha256');
  const fd = openSync(path, 'r');
  try {
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let count: number;
    while ((count = readSync(fd, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, count));
  } finally {
    closeSync(fd);
  }
  return hash.digest('hex');
}

// External dependencies are installed separately; facade and bundled workspace files must remain identical.
function checkRepacked(staged: string, repacked: string): void {
  function files(root: string): string[] {
    const result: string[] = [];
    function visit(dir: string): void {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) visit(path);
        else if (entry.isFile()) result.push(relative(root, path));
        else fail(`Unexpected entry in packed facade: ${path}`);
      }
    }
    visit(root);
    return result
      .filter(
        (file) =>
          !file.startsWith(`node_modules${sep}`) || file.startsWith(`node_modules${sep}@react-native-weapp${sep}`),
      )
      .sort();
  }
  const stagedFiles = files(staged);
  const packedFiles = files(repacked);
  if (!isDeepStrictEqual(stagedFiles, packedFiles))
    fail(
      `Repacking changed the facade file list; missing: ${stagedFiles.filter((file) => !packedFiles.includes(file))}; added: ${packedFiles.filter((file) => !stagedFiles.includes(file))}`,
    );
  for (const file of stagedFiles) {
    const original = join(staged, file);
    const actual = join(repacked, file);
    const originalStat = lstatSync(original);
    const actualStat = lstatSync(actual);
    if (
      originalStat.size !== actualStat.size ||
      (originalStat.mode & 0o111) !== (actualStat.mode & 0o111) ||
      fileHash(original) !== fileHash(actual)
    ) {
      fail(`Repacking changed facade file or executable mode: ${file}`);
    }
  }
}

function main(): string {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !args[0])
    fail('Usage: node --import tsx scripts/pack-workspace.ts <existing-output-directory> (run from workspace root)');
  const workspace = realpathSync(process.cwd());
  const output = realpathSync(resolve(args[0]));
  directory(output);
  const sourceFacade = manifest(join(workspace, 'package.json'), 'react-native-weapp');
  checkFacade(sourceFacade, 'workspace facade');
  directory(join(workspace, 'packages'));
  const sourcePackages = new Map<string, Manifest>();
  for (const name of packageNames) {
    const dir = join(workspace, 'packages', name);
    directory(dir);
    sourcePackages.set(name, manifest(join(dir, 'package.json'), scopedName(name)));
  }

  const temp = realpathSync(tmpdir());
  if (inside(workspace, temp)) fail(`Temporary directory must be outside the workspace: ${temp}`);
  const scratch = mkdtempSync(join(temp, 'react-native-weapp-pack-'));
  try {
    const archives = new Map<string, string>();
    for (const name of [...packageNames, 'facade']) {
      const dir = name === 'facade' ? workspace : join(workspace, 'packages', name);
      const archive = join(scratch, `${name}.tgz`);
      if (basename(archive) !== `${name}.tgz` || !inside(scratch, archive)) fail('Invalid temporary tarball path');
      run('pnpm', ['pack', '--offline', '--ignore-scripts', '--ignore-pnpmfile', '--out', archive], dir);
      checkArchive(archive, scratch);
      archives.set(name, archive);
    }

    const staging = join(scratch, 'staging');
    mkdirSync(staging);
    run('tar', ['-xzf', archives.get('facade')!, '-C', staging, '-p', '--no-same-owner'], scratch);
    const root = join(staging, 'package');
    directory(root);
    const packedFacade = manifest(join(root, 'package.json'), 'react-native-weapp', sourceFacade.version as string);
    checkFacade(packedFacade, 'packed facade');
    checkNormalized(packedFacade, 'packed facade');
    for (const field of ['bin', 'types', 'typings', 'exports', 'main']) {
      if (!isDeepStrictEqual(sourceFacade[field], packedFacade[field])) fail(`pnpm changed facade ${field}`);
    }
    checkPackageEntries(root, packedFacade);
    const nodeModules = join(root, 'node_modules');
    const scope = join(nodeModules, '@react-native-weapp');
    directory(nodeModules);
    directory(scope);
    for (const name of packageNames) {
      const destination = join(scope, name);
      directory(destination);
      const version = sourcePackages.get(name)!.version as string;
      manifest(join(destination, 'package.json'), scopedName(name), version);
      rmSync(destination, { recursive: true });
      mkdirSync(destination);
      run(
        'tar',
        ['-xzf', archives.get(name)!, '-C', destination, '--strip-components=1', '-p', '--no-same-owner'],
        scratch,
      );
      const packed = manifest(join(destination, 'package.json'), scopedName(name), version);
      checkNormalized(packed, scopedName(name));
      checkPackageEntries(destination, packed);
    }
    checkNoNestedCopies(root);
    const result = join(scratch, 'result.tgz');
    run(
      'pnpm',
      ['pack', '--ignore-workspace', '--offline', '--ignore-scripts', '--ignore-pnpmfile', '--out', result],
      root,
    );
    checkArchive(result, scratch);
    const verification = join(scratch, 'verification');
    mkdirSync(verification);
    run('tar', ['-xzf', result, '-C', verification, '-p', '--no-same-owner'], scratch);
    checkRepacked(root, join(verification, 'package'));
    const destination = join(output, `react-native-weapp-${sourceFacade.version as string}.tgz`);
    copyFileSync(result, destination, constants.COPYFILE_EXCL);
    return destination;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

try {
  console.log(main());
} catch (error) {
  console.error(`pack-workspace: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
