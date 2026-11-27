// What one policy costs from a lead source, and the most a lead can cost to break even.
export function leadCost({ costPerLead, contactRate, quoteRate = 100, closeRate, commission } = {}) {
  const n = { costPerLead, contactRate, quoteRate, closeRate, commission };
  for (const [k, v] of Object.entries(n)) {
    if (v === undefined || v === '' || !Number.isFinite(Number(v)) || Number(v) < 0) return { error: `${k} must be zero or a positive number.` };
    n[k] = Number(v);
  }
  if (n.contactRate > 100 || n.quoteRate > 100 || n.closeRate > 100) return { error: 'Rates are percentages from 0 to 100.' };
  const perLead = (n.contactRate / 100) * (n.quoteRate / 100) * (n.closeRate / 100);
  const round = (x) => Math.round(x * 100) / 100;
  return {
    policiesPer100Leads: round(perLead * 100),
    leadsPerPolicy: perLead ? round(1 / perLead) : null,
    costPerPolicy: perLead ? round(n.costPerLead / perLead) : null,
    breakEvenCostPerLead: round(n.commission * perLead),
    profitPerLead: round(n.commission * perLead - n.costPerLead),
    inputs: n,
    note: 'This uses only the first-year commission. Renewals make each lead worth more. Use your own rates from the last 90 days.',
  };
}
