export const formatRupees = (paiseOrRupees: number, inputIsPaise = true) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
    .format(inputIsPaise ? paiseOrRupees / 100 : paiseOrRupees);
export const formatInputRupees = (value: number) => String(Math.round(value / 100));
export const parseInputRupees = (value: string) => {
  const clean = value.replace(/,/g, '').trim();
  if (!clean) return 0;
  const number = Number(clean);
  if (!Number.isFinite(number) || number < 0 || number > 1_000_000_000) throw new Error('Enter a valid amount in rupees.');
  return Math.round(number * 100);
};
