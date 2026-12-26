import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, sqlite } from './db/index.js';
import { answers, bankTransactions, importBatches, profiles, snapshots, taxInputs, workspaces } from './db/schema.js';
import { parseBankCsv } from './csv.js';
import { requireToken } from './access.js';
import { calculateBothRegimes, determineEligibility, RULE_VERSION, type EligibilityAnswers, type Residency, type TaxInputs } from '../shared/tax.js';

const app = express();
app.disable('x-powered-by');
// Set only by the desktop app, so other programs and web pages cannot use its local service.
const apiToken = process.env.YOURTR_API_TOKEN;
if (apiToken) app.use(requireToken(apiToken));
app.use(express.json({ limit: '6mb' }));
const now = () => Date.now();
const questionKeys = ['sourceSalary', 'sourceInterest', 'sourceDividends', 'sourcePension', 'business', 'propertyIncome', 'otherIncome', 'capitalGains', 'foreignIncomeOrAssets', 'companyDirector', 'unlistedShares', 'deferredEsop', 'section194N', 'losses', 'specialRateIncome', 'agricultureOver5000'] as const;
const answerSchema = z.enum(['yes', 'no', 'unknown']);
const profileSchema = z.object({ ageAtYearEnd: z.number().int().min(16).max(120).nullable(), residency: z.enum(['resident', 'rnor', 'non_resident', 'unknown']) });
const taxSchema = z.object({
  salaryPaise: z.number().int().nonnegative().max(100_000_000_000),
  interestPaise: z.number().int().nonnegative().max(100_000_000_000),
  dividendsPaise: z.number().int().nonnegative().max(100_000_000_000),
  deduction80cPaise: z.number().int().nonnegative().max(100_000_000_000),
  tdsPaise: z.number().int().nonnegative().max(100_000_000_000)
});
const transactionSchema = z.object({
  postedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().trim().min(1).max(300),
  amountPaise: z.number().int().min(-100_000_000_000).max(100_000_000_000),
  category: z.enum(['salary_review', 'interest_review', 'dividend_review', 'transfer_review', 'expense_review', 'needs_review', 'user_confirmed_income', 'user_confirmed_transfer', 'user_confirmed_expense']),
  reviewState: z.enum(['needs_review', 'reviewed'])
});

function workspaceExists(id: string) { return Boolean(db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, id)).get()); }
function validateWorkspace(req: express.Request, res: express.Response) {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success || !workspaceExists(id.data)) { res.status(404).json({ error: 'Workspace not found.' }); return null; }
  return id.data;
}
function routeError(error: unknown, res: express.Response) {
  const message = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
  res.status(400).json({ error: message });
}

app.get('/api/health', (_req, res) => res.json({ status: 'local', ruleVersion: RULE_VERSION }));
app.get('/api/workspaces/latest', (_req, res) => {
  const workspace = db.select().from(workspaces).orderBy(desc(workspaces.createdAt)).limit(1).get();
  if (!workspace) return res.json({ workspace: null });
  res.json({ workspace });
});
app.post('/api/workspaces', (req, res) => {
  const parsed = z.object({ name: z.string().trim().max(60).optional(), demo: z.boolean().default(false) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Check the workspace details.' });
  const id = randomUUID();
  const createdAt = now();
  db.insert(workspaces).values({ id, name: parsed.data.name || (parsed.data.demo ? 'Example workspace' : 'My workspace'), isDemo: parsed.data.demo, createdAt }).run();
  db.insert(profiles).values({ workspaceId: id, ageAtYearEnd: parsed.data.demo ? 35 : null, residency: parsed.data.demo ? 'resident' : 'unknown', updatedAt: createdAt }).run();
  db.insert(taxInputs).values({ workspaceId: id, salaryPaise: parsed.data.demo ? 100_000_000 : 0, interestPaise: parsed.data.demo ? 800_000 : 0, dividendsPaise: 0, deduction80cPaise: parsed.data.demo ? 15_000_000 : 0, tdsPaise: 0, updatedAt: createdAt }).run();
  for (const key of questionKeys) db.insert(answers).values({ id: randomUUID(), workspaceId: id, questionKey: key, value: parsed.data.demo ? (key === 'sourceSalary' || key === 'sourceInterest' ? 'yes' : 'no') : 'unknown', updatedAt: createdAt }).run();
  res.status(201).json({ id });
});
app.get('/api/workspaces/:id', (req, res) => {
  const id = validateWorkspace(req, res); if (!id) return;
  const workspace = db.select().from(workspaces).where(eq(workspaces.id, id)).get();
  const profile = db.select().from(profiles).where(eq(profiles.workspaceId, id)).get();
  const inputs = db.select().from(taxInputs).where(eq(taxInputs.workspaceId, id)).get();
  let answerRows = db.select().from(answers).where(eq(answers.workspaceId, id)).all();
  const presentKeys = new Set(answerRows.map((item) => item.questionKey));
  for (const key of questionKeys) if (!presentKeys.has(key)) db.insert(answers).values({ id: randomUUID(), workspaceId: id, questionKey: key, value: workspace?.isDemo ? 'no' : 'unknown', updatedAt: now() }).run();
  answerRows = db.select().from(answers).where(eq(answers.workspaceId, id)).all();
  const batches = db.select().from(importBatches).where(eq(importBatches.workspaceId, id)).orderBy(desc(importBatches.createdAt)).all();
  const transactions = db.select().from(bankTransactions).all().filter((transaction) => batches.some((batch) => batch.id === transaction.batchId));
  const latest = db.select().from(snapshots).where(eq(snapshots.workspaceId, id)).orderBy(desc(snapshots.createdAt)).limit(1).get();
  res.json({ workspace, profile, inputs, answers: Object.fromEntries(answerRows.map((item) => [item.questionKey, item.value])), batches, transactions, latest: latest ? JSON.parse(latest.resultJson) : null });
});
app.patch('/api/workspaces/:id/profile', (req, res) => {
  const id = validateWorkspace(req, res); if (!id) return;
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Check age and residential status.' });
  db.insert(profiles).values({ workspaceId: id, ...parsed.data, updatedAt: now() }).onConflictDoUpdate({ target: profiles.workspaceId, set: { ...parsed.data, updatedAt: now() } }).run();
  res.json({ saved: true });
});
app.put('/api/workspaces/:id/answers', (req, res) => {
  const id = validateWorkspace(req, res); if (!id) return;
  const parsed = z.record(z.string(), answerSchema).safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data ?? {}).some((key) => !questionKeys.includes(key as typeof questionKeys[number]))) return res.status(400).json({ error: 'Check the eligibility answers.' });
  for (const [questionKey, value] of Object.entries(parsed.data)) {
    db.insert(answers).values({ id: randomUUID(), workspaceId: id, questionKey, value, updatedAt: now() }).onConflictDoUpdate({ target: [answers.workspaceId, answers.questionKey], set: { value, updatedAt: now() } }).run();
  }
  res.json({ saved: true });
});
app.put('/api/workspaces/:id/tax-inputs', (req, res) => {
  const id = validateWorkspace(req, res); if (!id) return;
  const parsed = taxSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter valid non-negative amounts in rupees.' });
  db.insert(taxInputs).values({ workspaceId: id, ...parsed.data, updatedAt: now() }).onConflictDoUpdate({ target: taxInputs.workspaceId, set: { ...parsed.data, updatedAt: now() } }).run();
  res.json({ saved: true });
});
app.post('/api/workspaces/:id/imports', (req, res) => {
  const id = validateWorkspace(req, res); if (!id) return;
  const parsed = z.object({ fileName: z.string().trim().min(1).max(180), csv: z.string().min(1).max(5_000_000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Select a CSV file under 5 MB.' });
  try {
    const contentHash = createHash('sha256').update(parsed.data.csv).digest('hex');
    const duplicate = db.select().from(importBatches).where(eq(importBatches.workspaceId, id)).all().find((batch) => batch.contentHash === contentHash && batch.state !== 'undone');
    if (duplicate) return res.status(409).json({ error: `This file is already in your uploads as ${duplicate.fileName}. Find it under Recent uploads to review or remove it.` });
    const rows = parseBankCsv(parsed.data.csv);
    const batchId = randomUUID();
    const createdAt = now();
    sqlite.exec('BEGIN');
    try {
      db.insert(importBatches).values({ id: batchId, workspaceId: id, fileName: parsed.data.fileName, contentHash, state: 'staged', rowCount: rows.length, createdAt, undoneAt: null, undoReason: null }).run();
      for (const row of rows) db.insert(bankTransactions).values({ id: randomUUID(), batchId, postedDate: row.date, description: row.description, amountPaise: row.amountPaise, suggestedCategory: row.category, category: row.category, reviewState: 'needs_review', originalRow: JSON.stringify(row.original) }).run();
      sqlite.exec('COMMIT');
    } catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    res.status(201).json({ batchId, rowCount: rows.length, preview: rows.slice(0, 8) });
  } catch (error) { routeError(error, res); }
});
app.post('/api/workspaces/:id/imports/:batchId/commit', (req, res) => {
  const id = validateWorkspace(req, res); if (!id) return;
  const batchId = z.string().uuid().safeParse(req.params.batchId);
  if (!batchId.success) return res.status(404).json({ error: 'Import not found.' });
  const batch = db.select().from(importBatches).where(eq(importBatches.id, batchId.data)).get();
  if (!batch || batch.workspaceId !== id) return res.status(404).json({ error: 'Import not found.' });
  if (batch.state === 'undone') return res.status(400).json({ error: 'This import has been undone.' });
  db.update(importBatches).set({ state: 'committed' }).where(eq(importBatches.id, batch.id)).run();
  res.json({ committed: true });
});
app.patch('/api/workspaces/:id/transactions/:transactionId', (req, res) => {
  const id = validateWorkspace(req, res); if (!id) return;
  const transactionId = z.string().uuid().safeParse(req.params.transactionId);
  if (!transactionId.success) return res.status(404).json({ error: 'Transaction not found.' });
  const batch = db.select().from(bankTransactions).where(eq(bankTransactions.id, transactionId.data)).get();
  if (!batch) return res.status(404).json({ error: 'Transaction not found.' });
  const sourceBatch = db.select().from(importBatches).where(eq(importBatches.id, batch.batchId)).get();
  if (!sourceBatch || sourceBatch.workspaceId !== id || sourceBatch.state === 'undone') return res.status(404).json({ error: 'Transaction not found.' });
  const parsed = transactionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Check the edited transaction.' });
  db.update(bankTransactions).set(parsed.data).where(eq(bankTransactions.id, batch.id)).run();
  res.json({ saved: true, originalRow: JSON.parse(batch.originalRow) });
});
app.post('/api/workspaces/:id/imports/:batchId/restore', (req, res) => {
  const id = validateWorkspace(req, res); if (!id) return;
  const batchId = z.string().uuid().safeParse(req.params.batchId);
  if (!batchId.success) return res.status(404).json({ error: 'Import not found.' });
  const batch = db.select().from(importBatches).where(eq(importBatches.id, batchId.data)).get();
  if (!batch || batch.workspaceId !== id) return res.status(404).json({ error: 'Import not found.' });
  const activeDuplicate = db.select().from(importBatches).where(eq(importBatches.workspaceId, id)).all().find((candidate) => candidate.id !== batch.id && candidate.contentHash === batch.contentHash && candidate.state !== 'undone');
  if (activeDuplicate) return res.status(409).json({ error: `This file is already active as ${activeDuplicate.fileName}. Remove that upload before using this saved copy.` });
  db.update(importBatches).set({ state: 'committed', undoneAt: null, undoReason: null }).where(eq(importBatches.id, batch.id)).run();
  res.json({ restored: true });
});
app.post('/api/workspaces/:id/imports/:batchId/undo', (req, res) => {
  const id = validateWorkspace(req, res); if (!id) return;
  const batchId = z.string().uuid().safeParse(req.params.batchId);
  const reason = z.object({ reason: z.string().trim().max(200).optional() }).safeParse(req.body ?? {});
  if (!batchId.success || !reason.success) return res.status(400).json({ error: 'Check the import undo request.' });
  const batch = db.select().from(importBatches).where(eq(importBatches.id, batchId.data)).get();
  if (!batch || batch.workspaceId !== id) return res.status(404).json({ error: 'Import not found.' });
  if (batch.state === 'undone') return res.json({ undone: true, alreadyUndone: true });
  const rows = db.select().from(bankTransactions).where(eq(bankTransactions.batchId, batch.id)).all();
  const reviewedCount = rows.filter((row) => row.reviewState === 'reviewed').length;
  db.update(importBatches).set({ state: 'undone', undoneAt: now(), undoReason: reason.data.reason || 'Removed by user' }).where(eq(importBatches.id, batch.id)).run();
  res.json({ undone: true, retainedRows: rows.length, reviewedRows: reviewedCount, note: 'The uploaded rows were removed from active review. The saved copy remains in removed uploads and can be used again.' });
});
app.post('/api/workspaces/:id/calculate', (req, res) => {
  const id = validateWorkspace(req, res); if (!id) return;
  const profile = db.select().from(profiles).where(eq(profiles.workspaceId, id)).get();
  const inputs = db.select().from(taxInputs).where(eq(taxInputs.workspaceId, id)).get();
  if (!profile || !inputs) return res.status(400).json({ error: 'Complete the taxpayer profile and income amounts first.' });
  const answerRows = db.select().from(answers).where(eq(answers.workspaceId, id)).all();
  if (profile.residency === 'resident' && profile.ageAtYearEnd === null) return res.status(400).json({ error: 'Add your age to compare the old regime, which uses age-based tax bands.' });
  const answerMap = Object.fromEntries(answerRows.map((item) => [item.questionKey, item.value])) as EligibilityAnswers;
  const taxInput: TaxInputs = {
    salaryPaise: inputs.salaryPaise, interestPaise: inputs.interestPaise, dividendsPaise: inputs.dividendsPaise,
    deduction80cPaise: inputs.deduction80cPaise, tdsPaise: inputs.tdsPaise
  };
  const regimes = calculateBothRegimes(taxInput, profile.residency as Residency, profile.ageAtYearEnd);
  const totalIncomeRupees = Math.max(regimes.new.taxableIncomeRupees, regimes.old.taxableIncomeRupees);
  const eligibility = determineEligibility(profile.residency as Residency, totalIncomeRupees, answerMap);
  const result = { ruleVersion: RULE_VERSION, period: 'AY 2026–27 (FY 2025–26)', calculatedAt: now(), eligibility, regimes, scopeNote: 'Estimate covers salary, bank interest and domestic dividends only. Interest, late-filing fees and unsupported deductions are not included.' };
  db.insert(snapshots).values({ id: randomUUID(), workspaceId: id, ruleVersion: RULE_VERSION, resultJson: JSON.stringify(result), createdAt: now() }).run();
  res.json(result);
});
app.delete('/api/workspaces/:id', (req, res) => {
  const id = validateWorkspace(req, res); if (!id) return;
  db.delete(workspaces).where(eq(workspaces.id, id)).run();
  res.json({ deleted: true });
});

if (process.env.YOURTR_DESKTOP !== '1') {
  const clientDir = join(process.cwd(), 'dist', 'client');
  if (existsSync(clientDir)) {
    app.use(express.static(clientDir));
    app.get(/.*/, (_req, res) => res.sendFile(join(clientDir, 'index.html')));
  }
}
// Port 0 lets the operating system pick a free port (used by the desktop app).
const server = app.listen(Number(process.env.YOURTR_PORT || 4174), '127.0.0.1', (error?: Error) => {
  if (error) { console.error(`YourTR local service could not start: ${error.message}`); process.exit(1); }
  const { port } = server.address() as AddressInfo;
  if (process.env.YOURTR_DESKTOP === '1') console.log(`YOURTR_READY ${JSON.stringify({ port })}`);
  else console.log(`YourTR local service ready at http://127.0.0.1:${port}`);
});

// The desktop app keeps our input open. When it closes (normal exit or crash), stop as well.
if (process.env.YOURTR_DESKTOP === '1') {
  const shutdown = () => { sqlite.close(); process.exit(0); };
  process.stdin.on('end', shutdown).on('error', shutdown).resume();
}
