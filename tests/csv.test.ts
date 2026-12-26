import { describe, expect, it } from 'vitest';
import { parseBankCsv } from '../src/server/csv.js';

describe('bank CSV staging parser', () => {
  it('retains original fields and only suggests a label', () => {
    const rows = parseBankCsv('Date,Description,Amount\n2025-05-01,"Salary, Example Ltd",50000.00\n2025-05-02,UPI transfer,-1250');
    expect(rows).toHaveLength(2);
    expect(rows[0].amountPaise).toBe(5_000_000);
    expect(rows[0].original.description).toBe('Salary, Example Ltd');
    expect(rows[0].category).toBe('salary_review');
    expect(rows[1].category).toBe('transfer_review');
  });
  it('rejects ambiguous date formats', () => {
    expect(() => parseBankCsv('date,narration,amount\n03/04/2025,Interest,500')).toThrow();
  });
  it('handles debit and credit columns', () => {
    const rows = parseBankCsv('Date,Narration,Debit,Credit\n2025-05-01,Purchase,300.00,');
    expect(rows[0].amountPaise).toBe(-30_000);
  });
});
