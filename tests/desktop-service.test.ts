import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyLegacyDatabase } from '../src/server/db/migrate-location.js';

let folder: string;
let child: ChildProcessWithoutNullStreams | undefined;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'yourtr-test-')); });
afterEach(() => { child?.kill(); child = undefined; rmSync(folder, { recursive: true, force: true }); });

function makeDatabase(path: string, value: string) {
  const db = new DatabaseSync(path);
  db.exec('CREATE TABLE sample (value TEXT)');
  db.prepare('INSERT INTO sample VALUES (?)').run(value);
  db.close();
}
function readValue(path: string) {
  const db = new DatabaseSync(path);
  try { return (db.prepare('SELECT value FROM sample').get() as { value: string }).value; } finally { db.close(); }
}

describe('moving saved data to the desktop app folder', () => {
  it('copies once, keeps the original and never overwrites', () => {
    const source = join(folder, 'old.sqlite');
    const destination = join(folder, 'new.sqlite');
    makeDatabase(source, 'synthetic');
    const before = readFileSync(source);
    expect(copyLegacyDatabase(source, destination)).toBe(true);
    expect(readValue(destination)).toBe('synthetic');
    expect(readFileSync(source)).toEqual(before);
    rmSync(source);
    makeDatabase(source, 'newer');
    expect(copyLegacyDatabase(source, destination)).toBe(false);
    expect(readValue(destination)).toBe('synthetic');
  });
  it('does nothing when there is no earlier data', () => {
    expect(copyLegacyDatabase(join(folder, 'missing'), join(folder, 'new.sqlite'))).toBe(false);
  });
  it('fails instead of starting empty when earlier data is unreadable', () => {
    const source = join(folder, 'broken.sqlite');
    writeFileSync(source, 'not a database');
    expect(() => copyLegacyDatabase(source, join(folder, 'new.sqlite'))).toThrow();
  });
});

describe('desktop service process', () => {
  it('reports a random port, requires the token and stops when its input closes', async () => {
    const home = join(folder, 'home');
    mkdirSync(home);
    child = spawn(process.execPath, ['--import', 'tsx', 'src/server/index.ts'], {
      env: { ...process.env, HOME: home, USERPROFILE: home, YOURTR_DESKTOP: '1', YOURTR_PORT: '0', YOURTR_API_TOKEN: 'test-token', YOURTR_DATA_DIR: join(folder, 'data') }
    });
    const port = await new Promise<number>((resolve, reject) => {
      let output = '';
      child!.stdout.on('data', (chunk) => {
        output += chunk;
        const match = output.match(/YOURTR_READY (\{.*\})/);
        if (match) resolve(JSON.parse(match[1]).port);
      });
      child!.once('exit', (code) => reject(new Error(`service exited with ${code}`)));
    });
    const url = `http://127.0.0.1:${port}/api/health`;
    expect((await fetch(url)).status).toBe(403);
    expect((await fetch(url, { headers: { 'x-yourtr-token': 'wrong-token' } })).status).toBe(403);
    expect((await fetch(url, { headers: { 'x-yourtr-token': 'test-token' } })).status).toBe(200);
    const exited = once(child, 'exit');
    child.stdin.end();
    expect((await exited)[0]).toBe(0);
  }, 20_000);
});
