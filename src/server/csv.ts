export type CsvRow = { date: string; description: string; amountPaise: number; original: Record<string, string>; category: string };

function parseCsvText(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += char;
  }
  row.push(field.replace(/\r$/, ''));
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  if (quoted) throw new Error('The CSV ends inside a quoted field.');
  return rows;
}

function parseMoney(value: string) {
  const clean = value.replace(/[₹,\s]/g, '').replace(/[()]/g, (match) => match === '(' ? '-' : '');
  if (!clean || !/^-?\d+(\.\d{1,2})?$/.test(clean)) return null;
  const amount = Number(clean);
  if (!Number.isFinite(amount)) return null;
  return Math.round(amount * 100);
}

function normalizeDate(value: string) {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (day > 12 && month <= 12) return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (month > 12 && day <= 12) return `${year}-${String(day).padStart(2, '0')}-${String(month).padStart(2, '0')}`;
  return null;
}

export function suggestCategory(description: string, amountPaise: number) {
  const normalized = description.toLowerCase();
  if (/salary|payroll|wages/.test(normalized)) return 'salary_review';
  if (/interest|int\. paid|fd int/.test(normalized)) return 'interest_review';
  if (/dividend/.test(normalized)) return 'dividend_review';
  if (/transfer|upi|neft|imps|own a\/c|self transfer/.test(normalized)) return 'transfer_review';
  if (amountPaise < 0) return 'expense_review';
  return 'needs_review';
}

export function parseBankCsv(text: string): CsvRow[] {
  if (text.length > 5_000_000) throw new Error('CSV files must be 5 MB or smaller.');
  const rawRows = parseCsvText(text);
  if (rawRows.length < 2) throw new Error('Add a header row and at least one transaction.');
  const headers = rawRows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, ''));
  const find = (...names: string[]) => headers.findIndex((h) => names.includes(h));
  const dateIndex = find('date', 'transactiondate', 'valuedate', 'postingdate');
  const descriptionIndex = find('description', 'narration', 'details', 'particulars', 'transactiondetails');
  const amountIndex = find('amount', 'transactionamount');
  const debitIndex = find('debit', 'withdrawal', 'withdrawals');
  const creditIndex = find('credit', 'deposit', 'deposits');
  if (dateIndex < 0 || descriptionIndex < 0 || (amountIndex < 0 && debitIndex < 0 && creditIndex < 0)) {
    throw new Error('Use columns for date, description or narration, and amount, or debit and credit.');
  }
  const parsed: CsvRow[] = [];
  for (const values of rawRows.slice(1)) {
    const cells = headers.map((_, index) => values[index] ?? '');
    const date = normalizeDate(cells[dateIndex]);
    const description = cells[descriptionIndex].trim();
    let amountPaise: number | null;
    if (amountIndex >= 0) amountPaise = parseMoney(cells[amountIndex]);
    else {
      const credit = parseMoney(cells[creditIndex] ?? '') ?? 0;
      const debit = parseMoney(cells[debitIndex] ?? '') ?? 0;
      amountPaise = credit > 0 ? credit : debit > 0 ? -Math.abs(debit) : null;
    }
    if (!date || !description || amountPaise === null) continue;
    const original = Object.fromEntries(headers.map((header, index) => [header || `column${index + 1}`, cells[index]]));
    parsed.push({ date, description, amountPaise, original, category: suggestCategory(description, amountPaise) });
  }
  if (!parsed.length) throw new Error('No valid transaction rows found. Check the date and amount columns.');
  if (parsed.length > 10_000) throw new Error('A single import may contain up to 10,000 transaction rows.');
  return parsed;
}
