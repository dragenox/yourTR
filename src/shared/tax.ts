export const RULE_VERSION = 'ITR1961-AY2026-27-v0.1';
const RUPEE = 100;
const lakh = (amount: number) => amount * 100_000 * RUPEE;
const roundTo10 = (amount: number) => Math.round(amount / 10) * 10;

export type Residency = 'resident' | 'rnor' | 'non_resident' | 'unknown';
export type TaxInputs = {
  salaryPaise: number;
  interestPaise: number;
  dividendsPaise: number;
  deduction80cPaise: number;
  tdsPaise: number;
};
export type RegimeResult = {
  regime: 'new' | 'old';
  grossIncomePaise: number;
  standardDeductionPaise: number;
  otherDeductionsPaise: number;
  taxableIncomeRupees: number;
  slabTaxRupees: number;
  rebateRupees: number;
  cessRupees: number;
  totalTaxRupees: number;
  tdsRupees: number;
  balanceRupees: number;
};

function slabTax(taxableIncomeRupees: number, bands: Array<[number, number]>) {
  let remaining = taxableIncomeRupees;
  let lower = 0;
  let total = 0;
  for (const [upper, rate] of bands) {
    if (remaining <= 0) break;
    const width = Math.min(remaining, upper - lower);
    total += width * rate;
    remaining -= width;
    lower = upper;
  }
  return total;
}

export function calculateRegime(input: TaxInputs, residency: Residency, ageAtYearEnd: number | null, regime: 'new' | 'old'): RegimeResult {
  const gross = input.salaryPaise + input.interestPaise + input.dividendsPaise;
  const standard = Math.min(input.salaryPaise, regime === 'new' ? 75_000 * RUPEE : 50_000 * RUPEE);
  const deduction80c = regime === 'old' ? Math.min(Math.max(0, input.deduction80cPaise), 150_000 * RUPEE) : 0;
  const taxablePaise = Math.max(0, gross - standard - deduction80c);
  const taxable = roundTo10(taxablePaise / RUPEE);
  const bands: Array<[number, number]> = regime === 'new'
    ? [[400_000, 0], [800_000, 0.05], [1_200_000, 0.10], [1_600_000, 0.15], [2_000_000, 0.20], [2_400_000, 0.25], [Number.POSITIVE_INFINITY, 0.30]]
    : (() => {
      const base = residency === 'resident' && ageAtYearEnd !== null && ageAtYearEnd >= 80 ? 500_000 : residency === 'resident' && ageAtYearEnd !== null && ageAtYearEnd >= 60 ? 300_000 : 250_000;
      return [[base, 0], [500_000, 0.05], [1_000_000, 0.20], [Number.POSITIVE_INFINITY, 0.30]];
    })();
  const rawSlabTax = slabTax(taxable, bands);
  const slab = roundTo10(rawSlabTax);
  let rebate = 0;
  if (residency === 'resident') {
    if (regime === 'new') {
      if (taxable <= 1_200_000) rebate = Math.min(slab, 60_000);
      else rebate = Math.max(0, Math.min(slab, slab - (taxable - 1_200_000)));
    } else if (taxable <= 500_000) {
      rebate = Math.min(slab, 12_500);
    }
  }
  rebate = roundTo10(rebate);
  const afterRebate = Math.max(0, slab - rebate);
  const cess = roundTo10(afterRebate * 0.04);
  const totalTax = roundTo10(afterRebate + cess);
  const tds = Math.max(0, Math.round(input.tdsPaise / RUPEE));
  return {
    regime, grossIncomePaise: gross, standardDeductionPaise: standard,
    otherDeductionsPaise: deduction80c, taxableIncomeRupees: taxable,
    slabTaxRupees: slab, rebateRupees: rebate, cessRupees: cess,
    totalTaxRupees: totalTax, tdsRupees: tds, balanceRupees: totalTax - tds
  };
}

const ITR1_EXCLUSIONS = [
  ['business', 'Business or professional income'],
  ['propertyIncome', 'House property income outside this MVP'],
  ['otherIncome', 'Other income outside this MVP'],
  ['capitalGains', 'Capital gains requiring a different return path'],
  ['foreignIncomeOrAssets', 'Foreign income or foreign assets'],
  ['companyDirector', 'Company directorship'],
  ['unlistedShares', 'Unlisted equity shares'],
  ['deferredEsop', 'Tax-deferred ESOP income'],
  ['section194N', 'Section 194N deduction'],
  ['losses', 'Brought-forward or carried-forward losses'],
  ['specialRateIncome', 'Income taxed at special rates'],
  ['agricultureOver5000', 'Agricultural income over ₹5,000']
] as const;
export type EligibilityAnswers = Record<string, 'yes' | 'no' | 'unknown'>;
export function determineEligibility(residency: Residency, totalIncomeRupees: number, answers: EligibilityAnswers) {
  const blockers: string[] = [];
  if (residency === 'unknown') blockers.push('Confirm residential status.');
  else if (residency !== 'resident') blockers.push('ITR-1 is for a resident individual other than RNOR.');
  if (totalIncomeRupees > 5_000_000) blockers.push('Total income is above the ITR-1 limit of ₹50 lakh.');
  for (const [key, description] of ITR1_EXCLUSIONS) {
    if (answers[key] === 'yes') blockers.push(key === 'propertyIncome' || key === 'otherIncome' ? `${description}. Confirm the official form route and include the appropriate calculation.` : `${description} needs another form or further review.`);
    if (answers[key] !== 'yes' && answers[key] !== 'no') blockers.push(`Answer the question about ${description.toLowerCase()}.`);
  }
  const ready = blockers.length === 0;
  const business = answers.business === 'yes';
  const propertyOrGains = answers.propertyIncome === 'yes' || answers.capitalGains === 'yes';
  return {
    candidateForm: ready ? 'ITR-1' : business ? 'ITR-3 or ITR-4' : propertyOrGains ? 'ITR-1 or ITR-2, confirm details' : 'ITR-2 or further review',
    ready,
    supportStatus: ready ? 'Supported estimate' : 'More information or another return path is needed',
    blockers
  };
}

export function calculateBothRegimes(input: TaxInputs, residency: Residency, ageAtYearEnd: number | null) {
  return {
    new: calculateRegime(input, residency, ageAtYearEnd, 'new'),
    old: calculateRegime(input, residency, ageAtYearEnd, 'old')
  };
}
