// Builds the files the desktop app ships: the service as one JavaScript file,
// and an official Node.js runtime for the machine being built for.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tauri = join(root, 'src-tauri');
const { version, targets } = JSON.parse(readFileSync(join(root, 'scripts', 'node-runtime.json'), 'utf8'));

await build({
  configFile: false,
  root,
  logLevel: 'warn',
  build: {
    ssr: 'src/server/index.ts',
    outDir: join(tauri, 'resources', 'server'),
    emptyOutDir: true,
    target: 'node24',
    rollupOptions: { output: { entryFileNames: 'server.mjs', codeSplitting: false } }
  },
  ssr: { noExternal: true, target: 'node' }
});

const triple = process.env.TAURI_ENV_TARGET_TRIPLE
  || execFileSync('rustc', ['--print', 'host-tuple'], { encoding: 'utf8' }).trim();
const target = targets[triple];
if (!target) throw new Error(`No Node.js runtime is configured for ${triple}. Add it to scripts/node-runtime.json.`);

const suffix = triple.includes('windows') ? '.exe' : '';
const binary = join(tauri, 'binaries', `yourtr-node-${triple}${suffix}`);
const license = join(tauri, 'resources', 'NODE_LICENSE.txt');
const stamp = `${binary}.version`;
if (!existsSync(binary) || !existsSync(license) || !existsSync(stamp) || readFileSync(stamp, 'utf8') !== version) {
  const work = mkdtempSync(join(tmpdir(), 'yourtr-node-'));
  try {
    const spec = `${target.package}@${version}`;
    console.log(`Downloading ${spec} from the npm registry…`);
    const npm = process.env.npm_execpath;
    const args = ['pack', spec, '--json', '--pack-destination', work];
    const output = npm
      ? execFileSync(process.execPath, [npm, ...args], { encoding: 'utf8' })
      : execFileSync('npm', args, { encoding: 'utf8' });
    const archive = join(work, JSON.parse(output)[0].filename);
    const integrity = `sha512-${createHash('sha512').update(readFileSync(archive)).digest('base64')}`;
    if (integrity !== target.integrity) throw new Error(`Checksum mismatch for ${spec}.`);
    execFileSync('tar', ['-xzf', `${target.package}-${version}.tgz`], { cwd: work });
    mkdirSync(dirname(binary), { recursive: true });
    copyFileSync(join(work, 'package', 'bin', suffix ? 'node.exe' : 'node'), binary);
    chmodSync(binary, 0o755);
    const source = join(work, 'package', 'LICENSE');
    if (!existsSync(source)) throw new Error(`${spec} does not include the Node.js license.`);
    copyFileSync(source, license);
    writeFileSync(stamp, version);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
console.log(`Desktop service ready (Node.js ${version}, ${triple}).`);
