import { existsSync, renameSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

/**
 * Copies an existing database to a new location without changing the original.
 * Does nothing if the destination already exists. Throws rather than letting the
 * caller start with an empty database when existing data cannot be copied.
 */
export function copyLegacyDatabase(source: string, destination: string): boolean {
  if (existsSync(destination) || !existsSync(source)) return false;
  const temporary = `${destination}.copying`;
  rmSync(temporary, { force: true });
  const original = new DatabaseSync(source);
  try {
    original.exec('PRAGMA busy_timeout = 5000');
    // VACUUM INTO takes a consistent snapshot, including changes still in SQLite's journal.
    original.prepare('VACUUM INTO ?').run(temporary);
  } finally {
    original.close();
  }
  renameSync(temporary, destination);
  return true;
}
