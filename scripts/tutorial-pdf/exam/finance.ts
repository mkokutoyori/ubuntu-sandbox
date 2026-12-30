export function normalDensity(x: number): number {
  return Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
}

export function normalCdf(x: number): number {
  if (x === 0) return 0.5;
  const z = Math.abs(x);
  let tail: number;
  if (z < 3) {
    let term = z;
    let sum = z;
    for (let i = 1; i < 200; i += 1) {
      term *= z * z / (2 * i + 1);
      sum += term;
    }
    tail = 0.5 - sum * normalDensity(z);
  } else {
    let fraction = 0;
    for (let i = 200; i > 0; i -= 1) fraction = i / (z + fraction);
    tail = normalDensity(z) / (z + fraction);
  }
  return x > 0 ? 1 - tail : tail;
}

export function normalQuantile(probability: number): number {
  let low = -12;
  let high = 12;
  for (let i = 0; i < 200; i += 1) {
    const middle = (low + high) / 2;
    if (normalCdf(middle) < probability) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

interface OptionTerms {
  readonly S: number;
  readonly K: number;
  readonly r: number;
  readonly sigma: number;
  readonly T: number;
  readonly q?: number;
}

export function blackScholes({ S, K, r, sigma, T, q = 0 }: OptionTerms) {
  const d1 = (Math.log(S / K) + (r - q + sigma * sigma / 2) * T) / (sigma * Math.sqrt(T));
  const d2 = d1 - sigma * Math.sqrt(T);
  const spot = S * Math.exp(-q * T);
  const strike = K * Math.exp(-r * T);
  const call = spot * normalCdf(d1) - strike * normalCdf(d2);
  const put = strike * normalCdf(-d2) - spot * normalCdf(-d1);
  const gamma = Math.exp(-q * T) * normalDensity(d1) / (S * sigma * Math.sqrt(T));
  const vega = spot * normalDensity(d1) * Math.sqrt(T);
  const decay = -spot * normalDensity(d1) * sigma / (2 * Math.sqrt(T));
  return {
    d1, d2, call, put, gamma, vega,
    deltaCall: Math.exp(-q * T) * normalCdf(d1),
    deltaPut: -Math.exp(-q * T) * normalCdf(-d1),
    thetaCall: decay - r * strike * normalCdf(d2) + q * spot * normalCdf(d1),
    thetaPut: decay + r * strike * normalCdf(-d2) - q * spot * normalCdf(-d1),
    rhoCall: T * strike * normalCdf(d2),
    rhoPut: -T * strike * normalCdf(-d2),
  };
}

interface BondTerms {
  readonly face: number;
  readonly coupon: number;
  readonly yield: number;
  readonly years: number;
  readonly frequency?: number;
}

export function bondPrice({ face, coupon, yield: rate, years, frequency = 1 }: BondTerms): number {
  const periods = Math.round(years * frequency);
  let price = face / (1 + rate / frequency) ** periods;
  for (let k = 1; k <= periods; k += 1) price += face * coupon / frequency / (1 + rate / frequency) ** k;
  return price;
}

export function macaulayDuration(bond: BondTerms): number {
  const frequency = bond.frequency ?? 1;
  const periods = Math.round(bond.years * frequency);
  let weighted = 0;
  for (let k = 1; k <= periods; k += 1) {
    const flow = bond.face * bond.coupon / frequency + (k === periods ? bond.face : 0);
    weighted += (k / frequency) * flow / (1 + bond.yield / frequency) ** k;
  }
  return weighted / bondPrice(bond);
}

export function convexity(bond: BondTerms): number {
  const step = 1e-4;
  const at = (shift: number): number => bondPrice({ ...bond, yield: bond.yield + shift });
  return (at(step) + at(-step) - 2 * at(0)) / (at(0) * step * step);
}

export function solve(target: (x: number) => number, low: number, high: number): number {
  const rising = target(high) > target(low);
  for (let i = 0; i < 200; i += 1) {
    const middle = (low + high) / 2;
    if (target(middle) > 0 === rising) high = middle;
    else low = middle;
  }
  return (low + high) / 2;
}

export function choose(n: number, k: number): number {
  let result = 1;
  for (let i = 1; i <= k; i += 1) result = result * (n - k + i) / i;
  return result;
}

export const binomialMass = (n: number, k: number, p: number): number => choose(n, k) * p ** k * (1 - p) ** (n - k);

export function poissonMass(mean: number, k: number): number {
  let result = Math.exp(-mean);
  for (let i = 1; i <= k; i += 1) result *= mean / i;
  return result;
}

export const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

export function sampleVariance(values: readonly number[]): number {
  const centre = mean(values);
  return values.reduce((sum, value) => sum + (value - centre) ** 2, 0) / (values.length - 1);
}

export function sampleCovariance(x: readonly number[], y: readonly number[]): number {
  const [mx, my] = [mean(x), mean(y)];
  return x.reduce((sum, value, index) => sum + (value - mx) * (y[index] - my), 0) / (x.length - 1);
}

export const npv = (rate: number, flows: readonly number[]): number => flows.reduce((sum, flow, period) => sum + flow / (1 + rate) ** period, 0);

export const irr = (flows: readonly number[]): number => solve((rate) => npv(rate, flows), -0.99, 10);

export const annuity = (rate: number, periods: number): number => (1 - (1 + rate) ** -periods) / rate;

function studentDensity(x: number, degrees: number): number {
  let ratio = degrees % 2 === 0 ? Math.SQRT1_2 / 2 : 1 / Math.PI;
  for (let k = degrees % 2 === 0 ? 2 : 1; k < degrees; k += 2) ratio *= (k + 1) / Math.sqrt(k * (k + 2));
  return ratio * (1 + x * x / degrees) ** (-(degrees + 1) / 2);
}

const INTEGRATION_STEPS = 2000;

export function studentCdf(x: number, degrees: number): number {
  const step = Math.abs(x) / INTEGRATION_STEPS;
  let area = studentDensity(0, degrees) + studentDensity(x, degrees);
  for (let i = 1; i < INTEGRATION_STEPS; i += 1) area += (i % 2 === 1 ? 4 : 2) * studentDensity(i * step, degrees);
  return 0.5 + Math.sign(x) * area * step / 3;
}

export const studentQuantile = (probability: number, degrees: number): number => solve((x) => studentCdf(x, degrees) - probability, 0, 80);

export const deviation = (values: readonly number[]): number => Math.sqrt(sampleVariance(values));

export const correlation = (x: readonly number[], y: readonly number[]): number => sampleCovariance(x, y) / (deviation(x) * deviation(y));

export const geometricMean = (returns: readonly number[]): number => returns.reduce((product, rate) => product * (1 + rate), 1) ** (1 / returns.length) - 1;
