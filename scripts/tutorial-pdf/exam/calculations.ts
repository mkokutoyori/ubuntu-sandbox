import * as finance from './finance';

export type NumberLanguage = 'fr' | 'en';

const VOCABULARY: Readonly<Record<string, unknown>> = {
  ...finance,
  N: finance.normalCdf,
  n: finance.normalDensity,
  z: finance.normalQuantile,
  BS: finance.blackScholes,
  bond: finance.bondPrice,
  exp: Math.exp, ln: Math.log, sqrt: Math.sqrt, abs: Math.abs, max: Math.max, min: Math.min,
};

const DEFINITION = /^\{\{let ([A-Za-z]\w*) = (.+)\}\}\n?/gm;
const FORMULA = /\{\{= (.+?) ; (\d)\}\}/g;
const NO_BREAK_SPACE = '\u00A0';

export type Scope = Readonly<Record<string, unknown>>;

function evaluate(expression: string, scope: Scope): unknown {
  const names = { ...VOCABULARY, ...scope };
  return new Function(...Object.keys(names), `'use strict'; return (${expression});`)(...Object.values(names));
}

export function formatNumber(value: number, decimals: number, language: NumberLanguage): string {
  if (!Number.isFinite(value)) throw new Error('a calculation of the book is not a finite number');
  const rounded = Number(Math.abs(value).toFixed(decimals));
  const [whole, fraction] = rounded.toFixed(decimals).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, language === 'fr' ? NO_BREAK_SPACE : ',');
  const sign = value < 0 && rounded !== 0 ? '−' : '';
  return `${sign}${grouped}${fraction === undefined ? '' : `${language === 'fr' ? ',' : '.'}${fraction}`}`;
}

export function takeDefinitions(text: string, shared: Scope = {}): { readonly text: string; readonly scope: Scope } {
  const scope: Record<string, unknown> = { ...shared };
  const rest = text.replace(DEFINITION, (_, name: string, expression: string) => {
    scope[name] = evaluate(expression, scope);
    return '';
  });
  return { text: rest, scope };
}

export function renderFormulas(text: string, scope: Scope, language: NumberLanguage): string {
  return text.replace(FORMULA, (_, expression: string, decimals: string) => {
    const value = evaluate(expression, scope);
    if (typeof value !== 'number') throw new Error(`"${expression}" is not a number`);
    return formatNumber(value, Number(decimals), language);
  });
}
