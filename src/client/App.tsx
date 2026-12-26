import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { formatInputRupees, formatRupees, parseInputRupees } from '../shared/format.js';

const api = async <T,>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(`/api${path}`, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers || {}) } });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Could not save that change.');
  return body as T;
};
const json = (value: unknown) => JSON.stringify(value);
const steps = ['Profile', 'Income sources', 'Records', 'Review transactions', 'Match records', 'Tax savings', 'Return form', 'Tax estimate', 'Review', 'Filing checklist'];
const questions = [
  ['business', 'Business or professional income'], ['propertyIncome', 'Home, rent or home loan'], ['otherIncome', 'Other money you received'], ['capitalGains', 'Money from selling shares, investments or property'],
  ['foreignIncomeOrAssets', 'Income or property in another country'], ['companyDirector', 'Are you a director of a company?'],
  ['unlistedShares', 'Shares in a private company'], ['deferredEsop', 'Company share payments with tax due later'],
  ['section194N', 'A bank took tax from a large cash withdrawal'], ['losses', 'A tax loss from an earlier year'],
  ['specialRateIncome', 'Lottery, betting or other specially taxed income'], ['agricultureOver5000', 'Farm income over ₹5,000']
] as const;
const sourceKeys = ['sourceSalary', 'sourceInterest', 'sourceDividends', 'sourcePension', 'business', 'propertyIncome', 'capitalGains', 'otherIncome'] as const;
const sourceLabels: Record<string, string> = {
  sourceSalary: 'Salary', sourceInterest: 'Bank interest', sourceDividends: 'Dividends (company share payments)',
  sourcePension: 'Pension', business: 'Work for yourself or run a business', propertyIncome: 'Home, rent or home loan', capitalGains: 'Money from selling investments', otherIncome: 'Other money you received'
};
const sourceDescriptions: Record<string, string> = {
  sourceSalary: 'Pay from an employer. A yearly payslip or Form 16 can help.',
  sourceInterest: 'Extra money your bank adds to savings or fixed deposits.',
  sourceDividends: 'A company may share some of its profits with people who own its shares. That payment is a dividend.',
  sourcePension: 'Regular payments from a pension plan or former employer.',
  business: 'Money from work you do on your own or a business you run. We’ll need more details.',
  propertyIncome: 'Select if you own a home, get rent from one, pay rent, or have a home loan. We’ll ask which applies.',
  capitalGains: 'Money gained or lost when you sell shares, investments or property. More details are needed.',
  otherIncome: 'Money from a source not listed above. Tell us what it was.'
};
const transactionCategories = [
  ['salary_review', 'Salary suggestion'], ['interest_review', 'Interest suggestion'], ['dividend_review', 'Dividend suggestion'],
  ['transfer_review', 'Possible transfer'], ['expense_review', 'Possible expense'], ['needs_review', 'Needs review'],
  ['user_confirmed_income', 'User confirmed income'], ['user_confirmed_transfer', 'User confirmed transfer'], ['user_confirmed_expense', 'User confirmed expense']
];

type Workspace = { id: string; name: string; isDemo: boolean; createdAt: number };
type Profile = { workspaceId: string; ageAtYearEnd: number | null; residency: 'resident' | 'rnor' | 'non_resident' | 'unknown'; updatedAt: number };
type Inputs = { salaryPaise: number; interestPaise: number; dividendsPaise: number; deduction80cPaise: number; tdsPaise: number; updatedAt?: number };
type InputKey = Exclude<keyof Inputs, 'updatedAt'>;
type Transaction = { id: string; batchId: string; postedDate: string; description: string; amountPaise: number; suggestedCategory: string; category: string; reviewState: string; originalRow: string };
type Batch = { id: string; fileName: string; state: string; rowCount: number; createdAt: number };
type TaxResult = { regime: 'new' | 'old'; grossIncomePaise: number; standardDeductionPaise: number; otherDeductionsPaise: number; taxableIncomeRupees: number; slabTaxRupees: number; rebateRupees: number; cessRupees: number; totalTaxRupees: number; tdsRupees: number; balanceRupees: number };
type Calculation = { ruleVersion: string; period: string; calculatedAt: number; eligibility: { candidateForm: string; ready: boolean; supportStatus: string; blockers: string[] }; regimes: { new: TaxResult; old: TaxResult }; scopeNote: string };
type Data = { workspace: Workspace; profile: Profile | null; inputs: Inputs | null; answers: Record<string, string>; batches: Batch[]; transactions: Transaction[]; latest: Calculation | null };
const initialInputs: Inputs = { salaryPaise: 0, interestPaise: 0, dividendsPaise: 0, deduction80cPaise: 0, tdsPaise: 0 };

export default function App() {
  const [data, setData] = useState<Data | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [age, setAge] = useState('');
  const [residency, setResidency] = useState<Profile['residency']>('unknown');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [amounts, setAmounts] = useState<Record<InputKey, string>>({ salaryPaise: '0', interestPaise: '0', dividendsPaise: '0', deduction80cPaise: '0', tdsPaise: '0' });
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [undoNote, setUndoNote] = useState('');
  const [activeResult, setActiveResult] = useState<Calculation | null>(null);

  const refresh = useCallback(async (id?: string) => {
    if (id) {
      const next = await api<Data>(`/workspaces/${id}`);
      setData(next);
      setAge(next.profile?.ageAtYearEnd?.toString() || '');
      setResidency(next.profile?.residency || 'unknown');
      setAnswers(next.answers || {});
      const values = next.inputs || initialInputs;
      setAmounts({
        salaryPaise: formatInputRupees(values.salaryPaise), interestPaise: formatInputRupees(values.interestPaise),
        dividendsPaise: formatInputRupees(values.dividendsPaise), deduction80cPaise: formatInputRupees(values.deduction80cPaise),
        tdsPaise: formatInputRupees(values.tdsPaise)
      });
      setActiveResult(next.latest);
    } else {
      const latest = await api<{ workspace: Workspace | null }>('/workspaces/latest');
      if (latest.workspace) await refresh(latest.workspace.id);
      else setData(null);
    }
  }, []);
  useEffect(() => { refresh().catch((e) => setError(e.message)); }, [refresh]);

  const run = async (fn: () => Promise<void>) => {
    setError(''); setNotice(''); setBusy(true);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  };
  const createWorkspace = (demo: boolean) => run(async () => {
    const created = await api<{ id: string }>('/workspaces', { method: 'POST', body: json({ demo }) });
    await refresh(created.id); setStep(0); setNotice(demo ? 'Sample values are marked as an example. You can edit or remove them.' : 'Your local workspace is ready.');
  });
  const updateProfile = () => data && run(async () => {
    const parsedAge = age.trim() ? Number(age) : null;
    if (parsedAge !== null && (!Number.isInteger(parsedAge) || parsedAge < 16 || parsedAge > 120)) throw new Error('Enter an age from 16 to 120, or leave it blank.');
    await api(`/workspaces/${data.workspace.id}/profile`, { method: 'PATCH', body: json({ ageAtYearEnd: parsedAge, residency }) });
    await refresh(data.workspace.id); setNotice('Profile saved on this device.');
  });
  const saveAnswers = (next: Record<string, string>) => data && run(async () => {
    setAnswers(next);
    await api(`/workspaces/${data.workspace.id}/answers`, { method: 'PUT', body: json(next) });
    await refresh(data.workspace.id);
  });
  const saveAmounts = async () => {
    if (!data) return;
    const parsed = Object.fromEntries(Object.entries(amounts).map(([key, value]) => [key, parseInputRupees(value)]));
    await api(`/workspaces/${data.workspace.id}/tax-inputs`, { method: 'PUT', body: json(parsed) });
  };
  const calculate = () => data && run(async () => {
    await updateProfilePromise(data.workspace.id);
    await saveAmounts();
    const next = await api<Calculation>(`/workspaces/${data.workspace.id}/calculate`, { method: 'POST', body: '{}' });
    setActiveResult(next); await refresh(data.workspace.id); setActiveResult(next); setStep(7);
  });
  const updateProfilePromise = async (id: string) => {
    const parsedAge = age.trim() ? Number(age) : null;
    if (parsedAge !== null && (!Number.isInteger(parsedAge) || parsedAge < 16 || parsedAge > 120)) throw new Error('Enter an age from 16 to 120, or leave it blank.');
    if (residency === 'resident' && parsedAge === null) throw new Error('Add your age before comparing regimes because old-regime tax bands use age.');
    await api(`/workspaces/${id}/profile`, { method: 'PATCH', body: json({ ageAtYearEnd: parsedAge, residency }) });
  };
  const importCsv = () => data && csvFile && run(async () => {
    const csv = await csvFile.text();
    const response = await api<{ batchId: string; rowCount: number }>(`/workspaces/${data.workspace.id}/imports`, { method: 'POST', body: json({ fileName: csvFile.name, csv }) });
    await refresh(data.workspace.id); setCsvFile(null); setNotice(`Upload checked: ${response.rowCount} transaction rows are ready. Choose Add to review below when you want them in transaction review.`);
  });
  const commitBatch = (batchId: string) => data && run(async () => {
    await api(`/workspaces/${data.workspace.id}/imports/${batchId}/commit`, { method: 'POST', body: '{}' });
    await refresh(data.workspace.id); setNotice('Rows added to transaction review. Please check the suggested labels.');
  });
  const restoreBatch = (batchId: string) => data && run(async () => {
    await api(`/workspaces/${data.workspace.id}/imports/${batchId}/restore`, { method: 'POST', body: '{}' });
    await refresh(data.workspace.id); setNotice('Rows from this upload are back in transaction review.');
  });
  const undoBatch = (batchId: string) => data && run(async () => {
    const result = await api<{ undone: boolean; reviewedRows: number; note: string }>(`/workspaces/${data.workspace.id}/imports/${batchId}/undo`, { method: 'POST', body: json({ reason: undoNote || 'Removed by user' }) });
    await refresh(data.workspace.id); setNotice(`The uploaded rows were removed from active review. You can upload this file again anytime.${result.reviewedRows ? ` ${result.reviewedRows} rows had been reviewed.` : ''}`); setUndoNote('');
  });
  const updateTransaction = (transaction: Transaction, patch: Partial<Transaction>) => data && run(async () => {
    const changed = { ...transaction, ...patch };
    await api(`/workspaces/${data.workspace.id}/transactions/${transaction.id}`, {
      method: 'PATCH', body: json({ postedDate: changed.postedDate, description: changed.description, amountPaise: changed.amountPaise, category: changed.category, reviewState: changed.reviewState })
    });
    await refresh(data.workspace.id);
  });
  const deleteWorkspace = () => data && run(async () => {
    if (!window.confirm('Delete this local workspace and its saved data? This cannot be undone.')) return;
    await api(`/workspaces/${data.workspace.id}`, { method: 'DELETE' }); await refresh(); setStep(0); setActiveResult(null);
  });

  const activeTransactions = useMemo(() => {
    const committed = new Set((data?.batches || []).filter((batch) => batch.state === 'committed').map((batch) => batch.id));
    const staged = new Set((data?.batches || []).filter((batch) => batch.state === 'staged').map((batch) => batch.id));
    return (data?.transactions || []).filter((transaction) => committed.has(transaction.batchId) || staged.has(transaction.batchId));
  }, [data]);
  const latestResult = activeResult || data?.latest || null;

  if (!data) return <Welcome createWorkspace={createWorkspace} busy={busy} error={error} />;

  return <main className="app-shell">
    <header className="topbar">
      <button className="brand" onClick={() => setStep(0)} aria-label="YourTR home"><span className="brand-mark">YTR</span><span>YourTR<small>Return preparation</small></span></button>
      <div className="topbar-right"><span className="local-pill"><i /> Local workspace</span><span className="period-tag">AY 2026–27</span><button className="text-button" onClick={deleteWorkspace}>Delete workspace</button></div>
    </header>
    <div className="page-wrap">
      <div className="page-intro"><div><p className="eyebrow">Your ITR preparation</p><h1>Prepare your income tax return</h1><p className="muted">Follow each step at your own pace. Your information stays on this computer.</p></div>{data.workspace.isDemo && <span className="sample-pill">Example data</span>}</div>
      {error && <div className="alert alert-error" role="alert">{error}<button onClick={() => setError('')} aria-label="Dismiss error">×</button></div>}
      {notice && <div className="alert alert-success" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss notice">×</button></div>}
      <h2 className="stepper-heading">Preparation steps</h2><nav className="stepper" aria-label="Preparation steps">{steps.map((label, index) => <button key={label} className={`step ${step === index ? 'active' : ''} ${index < step ? 'done' : ''}`} onClick={() => setStep(index)} aria-current={step === index ? 'step' : undefined}><span className="step-number">{index < step ? '✓' : index + 1}</span><span>{label}</span></button>)}</nav>
      <div className="content-grid"><section className="main-card">{step === 0 && <ProfileStep age={age} setAge={setAge} residency={residency} setResidency={setResidency} save={() => updateProfile()} profile={data.profile} />}
        {step === 1 && <SourcesStep answers={answers} saveAnswers={saveAnswers} />}
        {step === 2 && <RecordsStep file={csvFile} setFile={setCsvFile} importCsv={importCsv} busy={busy} batches={data.batches} commitBatch={commitBatch} undoBatch={undoBatch} restoreBatch={restoreBatch} undoNote={undoNote} setUndoNote={setUndoNote} />}
        {step === 3 && <CategoriesStep transactions={activeTransactions} updateTransaction={updateTransaction} busy={busy} />}
        {step === 4 && <ReconcileStep transactions={activeTransactions} inputs={data.inputs || initialInputs} />}
        {step === 5 && <DeductionsStep amounts={amounts} setAmounts={setAmounts} saveAmounts={() => run(async () => { await saveAmounts(); if (data) await refresh(data.workspace.id); setNotice('Amounts saved locally.'); })} busy={busy} />}
        {step === 6 && <EligibilityStep answers={answers} saveAnswers={saveAnswers} result={latestResult} />}
        {step === 7 && <TaxStep amounts={amounts} setAmounts={setAmounts} calculate={calculate} result={latestResult} busy={busy} residency={residency} />}
        {step === 8 && <ReviewStep result={latestResult} />}
        {step === 9 && <PrepareStep result={latestResult} workspace={data.workspace} />}
        <div className="card-footer"><button className="button secondary" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0}>Back</button><span className="step-count">Step {step + 1} of {steps.length}</span><button className="button primary" onClick={() => setStep(Math.min(steps.length - 1, step + 1))} disabled={step === steps.length - 1}>Continue</button></div>
      </section>
      <aside className="side-card"><h2>For this year</h2><p><strong>AY 2026–27</strong></p><p className="muted">Income from 1 April 2025 to 31 March 2026</p><div className="side-rule" /><h3>What you can prepare here</h3><ul className="check-list"><li>Salary or pension inputs</li><li>Bank interest and dividends</li><li>CSV bank transaction review</li><li>New and old regime estimates</li></ul><div className="info-box"><strong>Scope reminder</strong><p>Business income, capital gains, foreign income and property income need another preparation path. YourTR will show a review message for those cases.</p></div><div className="side-rule" /><p className="privacy-line"><span className="lock-icon">⌂</span> No sign-in, bank login or PAN is needed for this preparation flow.</p></aside></div>
      <footer className="site-footer">YourTR is an independent preparation assistant. Confirm current eligibility and amounts in the official Income Tax Department portal before filing.</footer>
    </div>
  </main>;
}

function Welcome({ createWorkspace, busy, error }: { createWorkspace: (demo: boolean) => void; busy: boolean; error: string }) {
  return <main className="welcome-page"><div className="welcome-top"><div className="brand"><span className="brand-mark">YTR</span><span>YourTR<small>Return preparation</small></span></div><span className="local-pill"><i /> Runs locally</span></div><section className="welcome-hero"><div className="hero-copy"><p className="eyebrow">Indian income tax, made easier to organise</p><h1>Your personal guide to preparing an income tax return.</h1><p className="hero-lede">Understand your income, organise your records and compare tax estimates step by step.</p><div className="button-row"><button className="button primary large" onClick={() => createWorkspace(false)} disabled={busy}>Start a local workspace</button><button className="button secondary large" onClick={() => createWorkspace(true)} disabled={busy}>Try sample workspace</button></div><p className="tiny-note">No account or PAN required. Sample values are synthetic and labelled.</p></div><div className="hero-art"><div className="paper-card"><span className="paper-icon">₹</span><div className="fake-line wide" /><div className="fake-line" /><div className="paper-row"><span>Salary</span><strong>Ready to review</strong></div><div className="progress-track"><span /></div><div className="fake-line short" /><div className="fake-line wide" /></div><div className="floating-chip chip-top">AY 2026–27</div><div className="floating-chip chip-bottom">Your files stay here</div></div></section>{error && <div className="alert alert-error welcome-error" role="alert">{error}</div>}<section className="welcome-notice"><span className="notice-icon">i</span><div><strong>Preparation help, not official filing</strong><p>YourTR is not a government filing portal or professional tax advice. It prepares a review summary. You’ll use the official portal to submit and verify your return.</p></div></section><div className="welcome-features"><div><span>01</span><strong>Gather</strong><p>See which records help with your selected income.</p></div><div><span>02</span><strong>Review</strong><p>Check imported rows and suggested labels yourself.</p></div><div><span>03</span><strong>Prepare</strong><p>Compare a supported estimate and create a filing checklist.</p></div></div><footer className="site-footer">Designed to keep your tax preparation data on your computer.</footer></main>;
}

function ProfileStep({ age, setAge, residency, setResidency, save, profile }: { age: string; setAge: (v: string) => void; residency: Profile['residency']; setResidency: (v: Profile['residency']) => void; save: () => void; profile: Profile | null }) {
  return <><SectionHead number="01" title="A little about your tax situation" description="These details help choose the right tax rules. You can leave age blank until you need the old regime comparison." />
    <div className="form-grid"><label className="field"><span>Age on 31 March 2026 <em>optional for now</em></span><input inputMode="numeric" type="number" min="16" max="120" placeholder="For example, 34" value={age} onChange={(e) => setAge(e.target.value)} onBlur={save} /></label><label className="field"><span>Residential status for FY 2025–26</span><select value={residency} onChange={(e) => setResidency(e.target.value as Profile['residency'])} onBlur={save}><option value="unknown">I’m not sure yet</option><option value="resident">Resident</option><option value="rnor">Resident but not ordinarily resident (RNOR)</option><option value="non_resident">Non-resident</option></select></label></div>
    <div className="info-box"><strong>You can start without PAN</strong><p>Your workspace is anonymous. This first release doesn’t need PAN or Aadhaar to save your preparation, calculate the supported estimates or print a review summary.</p></div>
    {profile && <p className="saved-caption">Saved locally on this device.</p>}<button className="button primary" onClick={save}>Save profile</button></>;
}
function SourcesStep({ answers, saveAnswers }: { answers: Record<string, string>; saveAnswers: (next: Record<string, string>) => void }) {
  const toggle = (key: string) => saveAnswers({ ...answers, [key]: answers[key] === 'yes' ? 'no' : 'yes' });
  return <><SectionHead number="02" title="Which income did you have?" description="Choose every way you received money. Your choices help us suggest useful records and show where we need more details." /><div className="source-grid">{sourceKeys.map((key) => <label key={key} className={`source-option ${answers[key] === 'yes' ? 'selected' : ''}`}><input type="checkbox" checked={answers[key] === 'yes'} onChange={() => toggle(key)} /><span><strong>{sourceLabels[key]}</strong><small>{sourceDescriptions[key]}</small></span></label>)}</div><div className="info-box"><strong>Current calculation scope</strong><p>The first estimate covers pay from work, money your bank adds to savings or fixed deposits, and company share payments. Pension and business income need extra checking and may not be fully included yet.</p></div></>;
}
function RecordsStep({ file, setFile, importCsv, busy, batches, commitBatch, undoBatch, restoreBatch, undoNote, setUndoNote }: { file: File | null; setFile: (f: File | null) => void; importCsv: () => void; busy: boolean; batches: Batch[]; commitBatch: (id: string) => void; undoBatch: (id: string) => void; restoreBatch: (id: string) => void; undoNote: string; setUndoNote: (v: string) => void }) {
  const [showHistory, setShowHistory] = useState(false);
  return <><SectionHead number="03" title="Upload your bank records" description="Choose a bank statement CSV if you have one. Your original file and rows stay saved here so you can review or correct them." /><div className="upload-card"><div className="upload-icon">↑</div><div><strong>Bank statement CSV</strong><p>Choose a CSV file with columns for date, description and amount. If a date like 03/04/2026 could mean two things, use a clearer format such as 2026-04-03.</p><label className="button secondary file-button">Choose CSV<input type="file" accept=".csv,text/csv" onChange={(e) => { setFile(e.target.files?.[0] || null); e.currentTarget.value = ''; }} /></label>{file && <span className="file-name">{file.name} · {(file.size / 1024).toFixed(0)} KB</span>}</div><button className="button primary" onClick={importCsv} disabled={!file || busy}>{busy ? 'Checking file…' : 'Upload CSV'}</button></div><div className="notice-row"><span>ⓘ</span><p>Your file is checked before its rows are added to transaction review. Adding rows does not decide whether money is taxable.</p></div><div className="history-heading"><h3>Recent uploads</h3><button className="text-button" onClick={() => setShowHistory(!showHistory)}>{showHistory ? 'Hide removed uploads' : 'Show removed uploads'}</button></div><div className="batch-list">{batches.length === 0 && <p className="empty-state">No bank files uploaded yet. You can continue without one.</p>}{batches.filter((b) => showHistory || b.state !== 'undone').map((batch) => <div className="batch-row" key={batch.id}><div className="batch-dot">▤</div><div className="batch-meta"><strong>{batch.fileName}</strong><small>{batch.rowCount} rows · {new Date(batch.createdAt).toLocaleString()}</small></div><span className={`status-chip ${batch.state}`}>{batch.state === 'staged' ? 'Needs review' : batch.state === 'committed' ? 'In review' : 'Removed'}</span>{batch.state === 'staged' && <button className="button small primary" onClick={() => commitBatch(batch.id)} disabled={busy}>Add to review</button>}{batch.state === 'committed' && <button className="button small secondary" onClick={() => undoBatch(batch.id)} disabled={busy}>Remove upload</button>}{batch.state === 'undone' && showHistory && <button className="button small secondary" onClick={() => restoreBatch(batch.id)} disabled={busy}>Use this upload again</button>}</div>)}</div>{batches.some((b) => b.state === 'committed') && <label className="field undo-reason"><span>Reason for removing an upload (optional)</span><input value={undoNote} onChange={(e) => setUndoNote(e.target.value)} placeholder="For your own notes" /></label>}</>;
}
function CategoriesStep({ transactions, updateTransaction, busy }: { transactions: Transaction[]; updateTransaction: (t: Transaction, p: Partial<Transaction>) => void; busy: boolean }) {
  return <><SectionHead number="04" title="Review the suggested labels" description="YourTR uses narration clues to suggest a category. Suggestions stay separate from tax calculations until you confirm the underlying income or transfer." />{transactions.length === 0 ? <div className="empty-panel"><strong>No transactions to review yet</strong><p>Upload a bank CSV in the Records step to see its rows here. Original values stay beside your corrections.</p></div> : <div className="table-wrap"><table><thead><tr><th>Date</th><th>Imported description</th><th>Amount</th><th>Suggested and chosen label</th><th>Review</th></tr></thead><tbody>{transactions.map((transaction) => <TransactionRow key={transaction.id} transaction={transaction} updateTransaction={updateTransaction} busy={busy} />)}</tbody></table></div>}<div className="info-box"><strong>A category is still just a label</strong><p>Even “user confirmed income” will not be counted in tax until you enter and reconcile that income in the tax inputs. You can change a label later.</p></div></>;
}
function TransactionRow({ transaction, updateTransaction, busy }: { transaction: Transaction; updateTransaction: (t: Transaction, p: Partial<Transaction>) => void; busy: boolean }) {
  const original = JSON.parse(transaction.originalRow) as Record<string, string>;
  const [date, setDate] = useState(transaction.postedDate);
  const [description, setDescription] = useState(transaction.description);
  const [amount, setAmount] = useState((transaction.amountPaise / 100).toFixed(2));
  const rawAmount = original.amount || original.transactionamount || [original.debit || original.withdrawal || '', original.credit || original.deposit || ''].filter(Boolean).join(' / ') || 'Original CSV row kept';
  useEffect(() => { setDate(transaction.postedDate); setDescription(transaction.description); setAmount((transaction.amountPaise / 100).toFixed(2)); }, [transaction.postedDate, transaction.description, transaction.amountPaise]);
  const save = () => {
    const number = Number(amount);
    if (date && description.trim() && Number.isFinite(number)) updateTransaction(transaction, { postedDate: date, description: description.trim(), amountPaise: Math.round(number * 100) });
  };
  return <tr><td><input aria-label="Corrected date" className="table-input date" type="date" value={date} onChange={(e) => setDate(e.target.value)} onBlur={save} /><small className="original-value">Original: {original.date || original.transactiondate || '—'}</small></td><td><input aria-label="Corrected description" className="table-input" value={description} onChange={(e) => setDescription(e.target.value)} onBlur={save} /><small className="original-value">Original: {original.description || original.narration || '—'}</small></td><td><input aria-label="Corrected amount in rupees" className={`table-input amount ${transaction.amountPaise < 0 ? 'negative' : ''}`} type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} onBlur={save} /><small className="original-value">Imported amount: {rawAmount}</small></td><td><small className="suggestion-label">Suggested: {transaction.suggestedCategory.replaceAll('_', ' ')}</small><select value={transaction.category} onChange={(e) => updateTransaction(transaction, { category: e.target.value })} aria-label="Reviewed category">{transactionCategories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td><td><button className={`review-button ${transaction.reviewState}`} disabled={busy} onClick={() => updateTransaction(transaction, { reviewState: transaction.reviewState === 'reviewed' ? 'needs_review' : 'reviewed' })}>{transaction.reviewState === 'reviewed' ? 'Reviewed ✓' : 'Mark reviewed'}</button></td></tr>;
}
function ReconcileStep({ transactions, inputs }: { transactions: Transaction[]; inputs: Inputs }) {
  const reviewedIncome = transactions.filter((t) => t.reviewState === 'reviewed' && t.category === 'user_confirmed_income').reduce((total, t) => total + t.amountPaise, 0);
  const activeRows = transactions.length;
  return <><SectionHead number="05" title="Check that nothing is counted twice" description="Use your source documents and tax statements together. Match information from AIS or bank statements to one underlying income item before adding totals." /><div className="reconcile-cards"><div><span>Bank transactions to check</span><strong>{activeRows}</strong><small>A bank entry is not automatically income.</small></div><div><span>User-confirmed income labels</span><strong>{formatRupees(reviewedIncome)}</strong><small>Review label total only. Not added to tax.</small></div><div><span>Interest entered for estimate</span><strong>{formatRupees(inputs.interestPaise)}</strong><small>Check savings and deposit accounts.</small></div></div><h3>Reconciliation checklist</h3><ul className="plain-checklist"><li>Have you included the extra money your bank paid on every savings account and fixed or recurring deposit?</li><li>Does each amount in your tax department’s yearly income summary (AIS/TIS) match a bank record you already counted?</li><li>Do bank credits include transfers between your own accounts, refunds or loans?</li><li>Does the tax your employer or bank already took match your salary statement and tax record (Form 26AS)?</li></ul><div className="notice-row"><span>ⓘ</span><p>Correct any mismatch with the employer, bank or deductor, then note the decision in your records. YourTR does not send feedback to the tax portal.</p></div></>;
}
function DeductionsStep({ amounts, setAmounts, saveAmounts, busy }: { amounts: Record<InputKey, string>; setAmounts: (v: Record<InputKey, string>) => void; saveAmounts: () => void; busy: boolean }) {
  const fields: Array<[InputKey, string, string]> = [['deduction80cPaise', 'Eligible section 80C claim', 'Some eligible savings and payments can reduce the income used for old-regime tax. The combined limit is ₹1.5 lakh.'], ['tdsPaise', 'TDS or tax already paid', 'Use the amount supported by Form 16, Form 26AS or a tax payment record.']];
  return <><SectionHead number="06" title="Add deductions and tax paid" description="Only enter amounts you can support. This first estimate asks for a manual section 80C claim and tax credits. Other deductions need additional review." /><div className="form-grid">{fields.map(([key, label, help]) => <label className="field" key={key}><span>{label}</span><div className="money-input"><b>₹</b><input inputMode="decimal" value={amounts[key]} onChange={(e) => setAmounts({ ...amounts, [key]: e.target.value })} /></div><small>{help}</small></label>)}</div><div className="info-box"><strong>Regime matters</strong><p>Section 80C is used in the old-regime estimate. It is not carried into the new-regime estimate.</p></div><button className="button primary" disabled={busy} onClick={saveAmounts}>Save amounts</button></>;
}
function EligibilityStep({ answers, saveAnswers, result }: { answers: Record<string, string>; saveAnswers: (next: Record<string, string>) => void; result: Calculation | null }) {
  const set = (key: string, value: string) => saveAnswers({ ...answers, [key]: value });
  return <><SectionHead number="07" title="Check which return form may fit" description="The questions below route to a candidate form. Your answers are saved locally and can be changed." /><div className="question-list">{questions.map(([key, label]) => <label className="question-row" key={key}><span>{label}</span><select value={answers[key] || 'unknown'} onChange={(e) => set(key, e.target.value)}><option value="unknown">Not sure yet</option><option value="no">No</option><option value="yes">Yes</option></select></label>)}</div>{result && <EligibilityCard result={result} />}</>;
}
function TaxStep({ amounts, setAmounts, calculate, result, busy, residency }: { amounts: Record<InputKey, string>; setAmounts: (v: Record<InputKey, string>) => void; calculate: () => void; result: Calculation | null; busy: boolean; residency: Profile['residency'] }) {
  const fields: Array<[InputKey, string]> = [['salaryPaise', 'Salary or pension amount'], ['interestPaise', 'Savings and deposit interest'], ['dividendsPaise', 'Domestic dividends']];
  return <><SectionHead number="08" title="Estimate your income tax" description="This estimate covers the amounts listed here under AY 2026–27 rules. Bank transaction labels do not fill these amounts automatically." /><div className="form-grid">{fields.map(([key, label]) => <label className="field" key={key}><span>{label}</span><div className="money-input"><b>₹</b><input inputMode="decimal" value={amounts[key]} onChange={(e) => setAmounts({ ...amounts, [key]: e.target.value })} /></div></label>)}</div><p className="muted small-copy">Salary deduction is applied by regime. The old regime also uses your eligible 80C amount from the Deductions step. Add age on the Profile step before calculating, because old-regime bands depend on age.</p><button className="button primary" disabled={busy} onClick={calculate}>{busy ? 'Calculating…' : 'Calculate both regimes'}</button>{residency === 'unknown' && <p className="inline-warning">Confirm residential status to get a supported ITR-1 result and resident rebate treatment.</p>}{result && <RegimeComparison result={result} />}</>;
}
function ReviewStep({ result }: { result: Calculation | null }) { return <><SectionHead number="09" title="Review the estimate and open questions" description="Use this page to see what is included, what changed the estimate and what still needs your attention." />{result ? <><EligibilityCard result={result} /><RegimeComparison result={result} /><div className="info-box"><strong>Calculation scope</strong><p>{result.scopeNote}</p><p>Rule package: {result.ruleVersion}. Calculated {new Date(result.calculatedAt).toLocaleString()}.</p></div></> : <div className="empty-panel"><strong>No calculation yet</strong><p>Enter supported income and choose Calculate both regimes.</p></div>}</>; }
function PrepareStep({ result, workspace }: { result: Calculation | null; workspace: Workspace }) {
  return <><SectionHead number="10" title="Prepare your filing handoff" description="Create a local review printout, then use the official Income Tax Department portal to finish and verify filing." />{result ? <div className="print-report"><div className="report-head"><span className="brand-mark">YTR</span><div><h2>YourTR preparation summary</h2><p>{workspace.name} · {result.period}</p></div></div><EligibilityCard result={result} /><RegimeComparison result={result} /><h3>Before filing</h3><ul className="plain-checklist"><li>Confirm income amounts against source documents and AIS/TIS.</li><li>Confirm TDS and tax payment credits against official records.</li><li>Review the candidate ITR form and answer every open eligibility question.</li><li>Enter the final figures in the official portal and verify the filed return there.</li></ul><p className="muted small-copy">This summary does not submit a return. It contains no PAN or Aadhaar.</p><button className="button primary" onClick={() => window.print()}>Print or save as PDF</button></div> : <div className="empty-panel"><strong>Run an estimate first</strong><p>Your preparation summary will appear after you calculate.</p></div>}</>;
}
function SectionHead({ number, title, description }: { number: string; title: string; description: string }) { return <div className="section-head"><span className="section-number">{number}</span><div><h2>{title}</h2><p>{description}</p></div></div>; }
function EligibilityCard({ result }: { result: Calculation }) { return <div className={`eligibility-card ${result.eligibility.ready ? 'ready' : 'needs-review'}`}><div className="eligibility-title"><div><small>Likely form path</small><strong>{result.eligibility.candidateForm}</strong></div><span className="status-chip">{result.eligibility.ready ? 'Supported scope' : 'Needs review'}</span></div><p>{result.eligibility.supportStatus}</p>{result.eligibility.blockers.length > 0 && <ul>{result.eligibility.blockers.map((item) => <li key={item}>{item}</li>)}</ul>}</div>; }
function RegimeComparison({ result }: { result: Calculation }) { return <div className="regime-grid"><RegimeCard title="New tax regime" result={result.regimes.new} featured /><RegimeCard title="Old tax regime" result={result.regimes.old} /></div>; }
function RegimeCard({ title, result, featured = false }: { title: string; result: TaxResult; featured?: boolean }) { return <div className={`regime-card ${featured ? 'featured' : ''}`}><div className="regime-title"><h3>{title}</h3>{featured && <span>Default regime</span>}</div><div className="result-line"><span>Income you entered</span><strong>{formatRupees(result.grossIncomePaise)}</strong></div><div className="result-line"><span>Automatic salary deduction</span><strong>− {formatRupees(result.standardDeductionPaise)}</strong></div>{result.otherDeductionsPaise > 0 && <div className="result-line"><span>Other deductions</span><strong>− {formatRupees(result.otherDeductionsPaise)}</strong></div>}<div className="result-line"><span>Income used to work out tax</span><strong>{formatRupees(result.taxableIncomeRupees, false)}</strong></div><div className="result-line"><span>Tax after any tax relief</span><strong>{formatRupees(result.slabTaxRupees - result.rebateRupees, false)}</strong></div><div className="result-line"><span>Health and education charge</span><strong>{formatRupees(result.cessRupees, false)}</strong></div><div className="result-line total"><span>Estimated total tax</span><strong>{formatRupees(result.totalTaxRupees, false)}</strong></div><div className="result-line"><span>Tax already taken or paid</span><strong>− {formatRupees(result.tdsRupees, false)}</strong></div><div className="balance"><span>{result.balanceRupees > 0 ? 'Estimated balance to pay' : result.balanceRupees < 0 ? 'Estimated excess credit' : 'Estimated balance'}</span><strong>{formatRupees(Math.abs(result.balanceRupees), false)}</strong></div><small>Late payment charges and late filing fees are not included.</small></div>; }
