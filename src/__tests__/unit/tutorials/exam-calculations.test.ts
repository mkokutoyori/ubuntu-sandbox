/*
 * The numbers of the exam books are computed when the chapters are rendered. These cases check the calculator itself against published
 * values: the standard normal table, the Black-Scholes example of John Hull's textbook (S 42, K 40, r 10 %, sigma 20 %, 6 months:
 * call 4.76, put 0.81), and hand-checkable bonds.
 */
import { describe, it, expect } from 'vitest';
import { binomialMass, blackScholes, bondPrice, convexity, macaulayDuration, normalCdf, normalQuantile, poissonMass, irr, sampleVariance, solve, studentQuantile } from '../../../../scripts/tutorial-pdf/exam/finance';
import { formatNumber, renderFormulas, takeDefinitions } from '../../../../scripts/tutorial-pdf/exam/calculations';

describe('the calculator of the exam books', () => {
  it('agrees with the standard normal table', () => {
    expect(normalCdf(1.96)).toBeCloseTo(0.9750, 4);
    expect(normalCdf(-1.645)).toBeCloseTo(0.0500, 4);
    expect(normalCdf(3.5)).toBeCloseTo(0.99977, 5);
    expect(normalQuantile(0.99)).toBeCloseTo(2.3263, 4);
  });

  it('agrees with the printed Student table', () => {
    expect(studentQuantile(0.975, 10)).toBeCloseTo(2.228, 3);
    expect(studentQuantile(0.95, 5)).toBeCloseTo(2.015, 3);
    expect(studentQuantile(0.975, 1)).toBeCloseTo(12.706, 3);
  });

  it('finds the internal rate of return of a project', () => {
    expect(irr([-100, 110])).toBeCloseTo(0.1, 10);
    expect(irr([-100, 60, 60])).toBeCloseTo(0.1307, 4);
  });

  it('agrees with the Black-Scholes example of Hull', () => {
    const option = blackScholes({ S: 42, K: 40, r: 0.1, sigma: 0.2, T: 0.5 });
    expect(option.call).toBeCloseTo(4.76, 2);
    expect(option.put).toBeCloseTo(0.81, 2);
    expect(option.call - option.put).toBeCloseTo(42 - 40 * Math.exp(-0.05), 10);
  });

  it('prices bonds, their duration and their convexity', () => {
    expect(bondPrice({ face: 100, coupon: 0.05, yield: 0.05, years: 7 })).toBeCloseTo(100, 10);
    expect(macaulayDuration({ face: 100, coupon: 0, yield: 0.04, years: 5 })).toBeCloseTo(5, 10);
    expect(convexity({ face: 100, coupon: 0, yield: 0.04, years: 5 })).toBeCloseTo(30 / 1.04 ** 2, 3);
    expect(solve((y) => 95 - bondPrice({ face: 100, coupon: 0.05, yield: y, years: 3 }), 0, 1)).toBeCloseTo(0.0690, 4);
  });

  it('counts defaults and measures dispersion', () => {
    expect(binomialMass(10, 0, 0.05)).toBeCloseTo(0.5987, 4);
    expect(poissonMass(2, 3)).toBeCloseTo(0.1804, 4);
    expect(sampleVariance([1, 2, 3, 4])).toBeCloseTo(5 / 3, 10);
  });

  it('writes a number in the language of the text', () => {
    expect(formatNumber(1234567.891, 1, 'fr')).toBe('1\u00A0234\u00A0567,9');
    expect(formatNumber(-1234.5, 2, 'en')).toBe('−1,234.50');
    expect(formatNumber(-0.001, 1, 'fr')).toBe('0,0');
    const { text, scope } = takeDefinitions('{{let a = 2}}\n{{let b = a * 3}}\nVaR : {{= b / 4 ; 1}}');
    expect(renderFormulas(text, scope, 'fr')).toBe('VaR : 1,5');
  });
});
