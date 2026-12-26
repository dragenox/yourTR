import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const workspaces = sqliteTable('workspaces', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  isDemo: integer('is_demo', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at', { mode: 'number' }).notNull()
});

export const profiles = sqliteTable('profiles', {
  workspaceId: text('workspace_id').primaryKey().references(() => workspaces.id, { onDelete: 'cascade' }),
  ageAtYearEnd: integer('age_at_year_end'),
  residency: text('residency').notNull().default('unknown'),
  updatedAt: integer('updated_at', { mode: 'number' }).notNull()
});

export const answers = sqliteTable('answers', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  questionKey: text('question_key').notNull(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at', { mode: 'number' }).notNull()
}, (t) => [uniqueIndex('answers_workspace_question').on(t.workspaceId, t.questionKey)]);

export const taxInputs = sqliteTable('tax_inputs', {
  workspaceId: text('workspace_id').primaryKey().references(() => workspaces.id, { onDelete: 'cascade' }),
  salaryPaise: integer('salary_paise').notNull().default(0),
  interestPaise: integer('interest_paise').notNull().default(0),
  dividendsPaise: integer('dividends_paise').notNull().default(0),
  deduction80cPaise: integer('deduction_80c_paise').notNull().default(0),
  tdsPaise: integer('tds_paise').notNull().default(0),
  updatedAt: integer('updated_at', { mode: 'number' }).notNull()
});

export const importBatches = sqliteTable('import_batches', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  fileName: text('file_name').notNull(),
  contentHash: text('content_hash').notNull(),
  state: text('state').notNull(),
  rowCount: integer('row_count').notNull(),
  createdAt: integer('created_at', { mode: 'number' }).notNull(),
  undoneAt: integer('undone_at', { mode: 'number' }),
  undoReason: text('undo_reason')
}, (t) => [index('import_batches_workspace').on(t.workspaceId), index('import_batch_source_hash').on(t.workspaceId, t.contentHash)]);

export const bankTransactions = sqliteTable('bank_transactions', {
  id: text('id').primaryKey(),
  batchId: text('batch_id').notNull().references(() => importBatches.id, { onDelete: 'cascade' }),
  postedDate: text('posted_date').notNull(),
  description: text('description').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  suggestedCategory: text('suggested_category').notNull(),
  category: text('category').notNull(),
  reviewState: text('review_state').notNull().default('needs_review'),
  originalRow: text('original_row').notNull()
}, (t) => [index('bank_transactions_batch').on(t.batchId)]);

export const incomeItems = sqliteTable('income_items', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  category: text('category').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  label: text('label').notNull(),
  createdAt: integer('created_at', { mode: 'number' }).notNull()
}, (t) => [index('income_items_workspace').on(t.workspaceId)]);

export const snapshots = sqliteTable('calculation_snapshots', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  ruleVersion: text('rule_version').notNull(),
  resultJson: text('result_json').notNull(),
  createdAt: integer('created_at', { mode: 'number' }).notNull()
}, (t) => [index('snapshots_workspace').on(t.workspaceId)]);
