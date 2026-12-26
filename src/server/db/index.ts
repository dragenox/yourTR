import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import * as schema from './schema.js';
import { copyLegacyDatabase } from './migrate-location.js';

const browserDataDir = join(homedir(), '.yourtr');
const dataDir = process.env.YOURTR_DATA_DIR || browserDataDir;
mkdirSync(dataDir, { recursive: true });
const databasePath = join(dataDir, 'yourtr.sqlite');
// The desktop app asks for data saved by the browser version to be carried over once.
if (process.env.YOURTR_COPY_BROWSER_DATA === '1') copyLegacyDatabase(join(browserDataDir, 'yourtr.sqlite'), databasePath);
export const sqlite = new DatabaseSync(databasePath);
sqlite.exec('PRAGMA busy_timeout = 5000');
sqlite.exec('PRAGMA foreign_keys = ON');
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS profiles (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    age_at_year_end INTEGER, residency TEXT NOT NULL DEFAULT 'unknown', updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS answers (
    id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    question_key TEXT NOT NULL, value TEXT NOT NULL, updated_at INTEGER NOT NULL,
    UNIQUE(workspace_id, question_key)
  );
  CREATE TABLE IF NOT EXISTS tax_inputs (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    salary_paise INTEGER NOT NULL DEFAULT 0, interest_paise INTEGER NOT NULL DEFAULT 0,
    dividends_paise INTEGER NOT NULL DEFAULT 0, deduction_80c_paise INTEGER NOT NULL DEFAULT 0,
    tds_paise INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS import_batches (
    id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL, content_hash TEXT NOT NULL, state TEXT NOT NULL, row_count INTEGER NOT NULL, created_at INTEGER NOT NULL,
    undone_at INTEGER, undo_reason TEXT
  );
  CREATE TABLE IF NOT EXISTS bank_transactions (
    id TEXT PRIMARY KEY, batch_id TEXT NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
    posted_date TEXT NOT NULL, description TEXT NOT NULL, amount_paise INTEGER NOT NULL,
    suggested_category TEXT NOT NULL, category TEXT NOT NULL,
    review_state TEXT NOT NULL DEFAULT 'needs_review', original_row TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS income_items (
    id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    category TEXT NOT NULL, amount_paise INTEGER NOT NULL, label TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS calculation_snapshots (
    id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    rule_version TEXT NOT NULL, result_json TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS import_batches_workspace ON import_batches(workspace_id);
  CREATE INDEX IF NOT EXISTS bank_transactions_batch ON bank_transactions(batch_id);
  CREATE INDEX IF NOT EXISTS income_items_workspace ON income_items(workspace_id);
  CREATE INDEX IF NOT EXISTS snapshots_workspace ON calculation_snapshots(workspace_id);
`);
export const db = drizzle({ client: sqlite });

const batchColumns = sqlite.prepare('PRAGMA table_info(import_batches)').all() as Array<{ name: string }>;
if (!batchColumns.some((column) => column.name === 'content_hash')) sqlite.exec("ALTER TABLE import_batches ADD COLUMN content_hash TEXT NOT NULL DEFAULT ''");
sqlite.exec("UPDATE import_batches SET content_hash = id WHERE content_hash = ''");
sqlite.exec('DROP INDEX IF EXISTS import_batch_source_hash');
sqlite.exec("CREATE UNIQUE INDEX IF NOT EXISTS import_batch_active_source_hash ON import_batches(workspace_id, content_hash) WHERE state <> 'undone'");
