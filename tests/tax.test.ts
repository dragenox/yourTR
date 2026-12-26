import { describe, expect, it } from 'vitest';
import { calculateBothRegimes, calculateRegime, determineEligibility } from '../src/shared/tax.js';

const empty = { salaryPaise: 0, interestPaise: 0, dividendsPaise: 0, deduction80cPaise: 0, tdsPaise: 0 };

describe('AY 2026–27 income tax estimates', () => {
  it('computes a resident employee example under both regimes', () => {
    const result = calculateBothRegimes({ ...empty, salaryPaise: 100_000_000, deduction80cPaise: 15_000_000 }, 'resident', 35);
    expect(result.new.taxableIncomeRupees).toBe(925_000);
    expect(result.new.totalTaxRupees).toBe(0);
    expect(result.old.taxableIncomeRupees).toBe(800_000);
    expect(result.old.totalTaxRupees).toBe(75_400);
  });
  it('applies new-regime rebate at ₹12 lakh and marginal relief above it', () => {
    const atLimit = calculateRegime({ ...empty, salaryPaise: 1_275_000 * 100 }, 'resident', 35, 'new');
    expect(atLimit.taxableIncomeRupees).toBe(1_200_000);
    expect(atLimit.totalTaxRupees).toBe(0);
    const justAbove = calculateRegime({ ...empty, salaryPaise: 1_300_000 * 100 }, 'resident', 35, 'new');
    expect(justAbove.taxableIncomeRupees).toBe(1_225_000);
    expect(justAbove.slabTaxRupees - justAbove.rebateRupees).toBe(25_000);
    expect(justAbove.totalTaxRupees).toBe(26_000);
  });
  it('uses the old-regime senior citizen basic exemption when resident', () => {
    const senior = calculateRegime({ ...empty, salaryPaise: 3_250_000 * 100 }, 'resident', 62, 'old');
    const ordinary = calculateRegime({ ...empty, salaryPaise: 3_250_000 * 100 }, 'resident', 59, 'old');
    expect(senior.slabTaxRupees).toBeLessThan(ordinary.slabTaxRupees);
  });
  it('does not call an unknown eligibility profile ready', () => {
    const result = determineEligibility('unknown', 900_000, {});
    expect(result.ready).toBe(false);
    expect(result.blockers.length).toBeGreaterThan(0);
  });
  it('routes business cases away from the ITR-1 candidate', () => {
    const answers = Object.fromEntries(['capitalGains','foreignIncomeOrAssets','companyDirector','unlistedShares','deferredEsop','section194N','losses','specialRateIncome','agricultureOver5000'].map((key) => [key, 'no'])) as Record<string, 'yes'|'no'|'unknown'>;
    answers.business = 'yes';
    expect(determineEligibility('resident', 900_000, answers).candidateForm).toBe('ITR-3 or ITR-4');
  });
});
