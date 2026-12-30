interface Accounts {
  readonly sales: number;
  readonly costOfSales: number;
  readonly selling: number;
  readonly research: number;
  readonly depreciation: number;
  readonly interest: number;
  readonly dividends: number;
  readonly cash: number;
  readonly receivables: number;
  readonly inventory: number;
  readonly equipment: number;
  readonly intangibles: number;
  readonly payables: number;
  readonly shortDebt: number;
  readonly longDebt: number;
  readonly equity: number;
}

export const taxRate = 0.25;
export const shares = 10;
export const price = 24;

function complete(accounts: Accounts) {
  const gross = accounts.sales - accounts.costOfSales;
  const ebitda = gross - accounts.selling - accounts.research;
  const ebit = ebitda - accounts.depreciation;
  const pretax = ebit - accounts.interest;
  const tax = pretax * taxRate;
  const currentAssets = accounts.cash + accounts.receivables + accounts.inventory;
  const currentLiabilities = accounts.payables + accounts.shortDebt;
  const debt = accounts.shortDebt + accounts.longDebt;
  return {
    ...accounts, gross, ebitda, ebit, pretax, tax, net: pretax - tax,
    currentAssets, currentLiabilities, debt,
    assets: currentAssets + accounts.equipment + accounts.intangibles,
    liabilities: currentLiabilities + accounts.longDebt,
  };
}

export const a = complete({
  sales: 180, costOfSales: 108, selling: 36, research: 6, depreciation: 9, interest: 4, dividends: 5,
  cash: 8, receivables: 22, inventory: 26, equipment: 84, intangibles: 10,
  payables: 18, shortDebt: 7, longDebt: 65, equity: 60,
});

export const b = complete({
  sales: 200, costOfSales: 118, selling: 40, research: 7, depreciation: 10, interest: 5, dividends: 6,
  cash: 10, receivables: 25, inventory: 30, equipment: 95, intangibles: 10,
  payables: 21, shortDebt: 7, longDebt: 73, equity: 69,
});

const capex = b.equipment - a.equipment + b.depreciation;
const borrowed = b.debt - a.debt;
const operating = b.net + b.depreciation - (b.receivables - a.receivables) - (b.inventory - a.inventory) + (b.payables - a.payables);

export const cf = {
  operating, capex, borrowed,
  investing: -capex,
  financing: borrowed - b.dividends,
  toFirm: operating + b.interest * (1 - taxRate) - capex,
  toEquity: operating - capex + borrowed,
};

export const eps = b.net / shares;
export const marketValue = price * shares;
export const enterpriseValue = marketValue + b.debt - b.cash;
