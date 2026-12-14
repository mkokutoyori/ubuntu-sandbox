import { OracleError } from '../../engine/types/DatabaseError';
import { DEFAULT_NUMBER_LOCALE, type NumberLocale } from '../nls/NlsSettings';

const ROMAN: readonly [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];

function roundHalfAway(value: number, decimals: number): number {
  const scale = 10 ** decimals;
  const scaled = Number((Math.abs(value) * scale).toPrecision(15));
  return Math.sign(value) * Math.round(scaled) / scale;
}

function toRoman(value: number): string {
  let remaining = Math.round(value);
  let out = '';
  for (const [amount, letters] of ROMAN) {
    while (remaining >= amount) { out += letters; remaining -= amount; }
  }
  return out;
}

const DEFAULT_TEXT_LENGTH = 40;
const TEXT_MINIMUM_LENGTH = 64;
const ROMAN_NUMERAL_LENGTH = 15;
const EXPONENT_LENGTH = 5;

interface CurrencyElement {
  readonly symbol: (locale: NumberLocale) => string;
  readonly width: number;
}

const CURRENCY_ELEMENTS: Readonly<Record<string, CurrencyElement>> = {
  L: { symbol: locale => locale.currency, width: 10 },
  U: { symbol: locale => locale.dualCurrency, width: 10 },
  C: { symbol: locale => locale.isoCurrency, width: 7 },
};

function decimalParts(value: number): { digits: string; exponent: number } {
  const [mantissa, exponent] = Math.abs(value).toExponential().split('e');
  return { digits: mantissa.replace('.', '').replace(/0+$/, '') || '0', exponent: Number(exponent) };
}

function plainText(value: number): string {
  const { digits, exponent } = decimalParts(value);
  const sign = value < 0 ? '-' : '';
  if (exponent >= digits.length - 1) return `${sign}${digits}${'0'.repeat(exponent - digits.length + 1)}`;
  if (exponent >= 0) return `${sign}${digits.slice(0, exponent + 1)}.${digits.slice(exponent + 1)}`;
  return `${sign}.${'0'.repeat(-exponent - 1)}${digits}`;
}

function scientificText(value: number, width?: number): string {
  const { digits, exponent } = decimalParts(value);
  const sign = value < 0 ? '-' : '';
  const exponentText = `E${exponent < 0 ? '-' : '+'}${String(Math.abs(exponent)).padStart(2, '0')}`;
  const fraction = digits.slice(1);
  if (width === undefined) return `${sign}${digits[0]}${fraction ? `.${fraction}` : ''}${exponentText}`;
  return `${sign}${digits[0]}.${fraction.padEnd(width - sign.length - 2 - exponentText.length, '0')}${exponentText}`;
}

function textWithin(value: number, length: number, scientificWidth?: number): string {
  if (value === 0) return '0';
  if (!Number.isFinite(value)) return String(value);
  const plain = plainText(value);
  return plain.length <= length ? plain : scientificText(value, scientificWidth);
}

export function numberText(value: number, locale: NumberLocale = DEFAULT_NUMBER_LOCALE): string {
  const text = textWithin(value, DEFAULT_TEXT_LENGTH, DEFAULT_TEXT_LENGTH);
  return locale.decimal === '.' ? text : text.replace('.', locale.decimal);
}

export function implicitCharacterText(value: unknown, locale: NumberLocale = DEFAULT_NUMBER_LOCALE): string {
  return typeof value === 'number' ? numberText(value, locale) : String(value);
}

interface NumberModel {
  fill: boolean;
  dollar: boolean;
  signMode: 'none' | 'leading' | 'trailing' | 'minus' | 'angle';
  currency: CurrencyElement | undefined;
  blankZero: boolean;
  integerSlots: Array<'9' | '0' | ',' | 'G'>;
  fractionSlots: Array<'9' | '0'>;
  hasPoint: boolean;
  localePoint: boolean;
  scientific: boolean;
  shiftDigits: number;
}

function analyse(rawModel: string): NumberModel {
  let model = rawModel.toUpperCase();
  const result: NumberModel = { fill: false, dollar: false, signMode: 'none', currency: undefined, blankZero: false, integerSlots: [], fractionSlots: [], hasPoint: false, localePoint: false, scientific: false, shiftDigits: 0 };
  if (model.startsWith('FM')) { result.fill = true; model = model.slice(2); }
  if (model.endsWith('PR')) { result.signMode = 'angle'; model = model.slice(0, -2); }
  else if (model.endsWith('MI')) { result.signMode = 'minus'; model = model.slice(0, -2); }
  if (model.endsWith('S')) { result.signMode = 'trailing'; model = model.slice(0, -1); }
  if (model.startsWith('S')) { result.signMode = 'leading'; model = model.slice(1); }
  if (model.includes('EEEE')) { result.scientific = true; model = model.replace('EEEE', ''); }
  let afterPoint = false;
  let afterShift = false;
  for (const ch of model) {
    if (ch === '$') result.dollar = true;
    else if (CURRENCY_ELEMENTS[ch] !== undefined) result.currency = CURRENCY_ELEMENTS[ch];
    else if (ch === 'B') result.blankZero = true;
    else if ((ch === '.' || ch === 'D') && !afterShift) { afterPoint = true; result.hasPoint = true; result.localePoint = ch === 'D'; }
    else if (ch === 'V' && !afterPoint && !afterShift) afterShift = true;
    else if ((ch === ',' || ch === 'G') && !afterShift) { if (!afterPoint) result.integerSlots.push(ch); }
    else if (ch === '9' || ch === '0') {
      if (afterShift) { result.integerSlots.push('0'); result.shiftDigits++; }
      else if (afterPoint) result.fractionSlots.push(ch);
      else result.integerSlots.push(ch);
    } else throw new OracleError(1481, 'invalid number format model');
  }
  if (result.scientific && result.integerSlots.length + result.fractionSlots.length === 0) throw new OracleError(1481, 'invalid number format model');
  return result;
}

function isHexadecimalModel(upperModel: string): boolean {
  return /^(FM)?0*X+$/.test(upperModel);
}

function textMinimumModel(upperModel: string): 'plain' | 'scientific' | undefined {
  const body = upperModel.replace(/^FM/, '');
  if (body === 'TM' || body === 'TM9') return 'plain';
  if (body === 'TME') return 'scientific';
  return undefined;
}

export function numberFormatLength(rawModel: string): number {
  const upperModel = rawModel.toUpperCase().trim();
  if (isHexadecimalModel(upperModel)) return upperModel.replace(/^FM/, '').length + 1;
  if (/^(FM)?RN$/.test(upperModel)) return ROMAN_NUMERAL_LENGTH;
  if (textMinimumModel(upperModel) !== undefined) return TEXT_MINIMUM_LENGTH;
  const model = analyse(rawModel);
  const signWidth = model.signMode === 'angle' ? 2 : 1;
  const fractionWidth = model.hasPoint ? 1 + model.fractionSlots.length : 0;
  if (model.scientific) return signWidth + 1 + fractionWidth + EXPONENT_LENGTH;
  return signWidth + model.integerSlots.length + fractionWidth + (model.dollar ? 1 : 0) + (model.currency?.width ?? 0);
}

export function formatNumberModel(value: number, rawModel: string, locale: NumberLocale = DEFAULT_NUMBER_LOCALE): string {
  const upperModel = rawModel.toUpperCase().trim();
  const textMinimum = textMinimumModel(upperModel);
  if (textMinimum === 'plain') return textWithin(value, TEXT_MINIMUM_LENGTH);
  if (textMinimum === 'scientific') return Number.isFinite(value) ? scientificText(value) : String(value);
  if (isHexadecimalModel(upperModel)) {
    const body = upperModel.replace(/^FM/, '');
    const digits = body.length;
    const zeroPadded = body.startsWith('0');
    const hex = Math.round(Math.abs(value)).toString(16);
    const text = rawModel.replace(/^fm/i, '').replace(/^0+/, '').startsWith('x') ? hex : hex.toUpperCase();
    if (text.length > digits) return '#'.repeat(digits + 1);
    if (upperModel.startsWith('FM')) return text;
    return (zeroPadded ? text.padStart(digits, '0') : text.padStart(digits, ' ')).padStart(digits + 1, ' ');
  }
  if (/^(FM)?RN$/.test(upperModel)) {
    if (value < 1 || value >= 4000) return '#'.repeat(ROMAN_NUMERAL_LENGTH);
    const roman = toRoman(value);
    const cased = rawModel.replace(/^fm/i, '').startsWith('rn') ? roman.toLowerCase() : roman;
    return upperModel.startsWith('FM') ? cased : cased.padStart(ROMAN_NUMERAL_LENGTH, ' ');
  }
  const model = analyse(rawModel);
  if (model.shiftDigits > 0) value = roundHalfAway(value * 10 ** model.shiftDigits, 0);
  const negative = value < 0;
  const decimals = model.fractionSlots.length;
  if (model.scientific) {
    const [mantissa, exponent] = Math.abs(value).toExponential(decimals).split('e');
    const pointed = !model.hasPoint ? mantissa : decimals === 0 ? `${mantissa}.` : value === 0 ? mantissa.slice(1) : mantissa;
    const shown = model.fill && model.hasPoint ? pointed.replace(/0+$/, '') : pointed;
    const sign = negative ? '-' : model.signMode === 'leading' ? '+' : '';
    const body = `${sign}${shown}E${exponent[0]}${exponent.slice(1).padStart(2, '0')}`;
    return model.fill ? body : body.padStart(numberFormatLength(rawModel), ' ');
  }
  const rounded = roundHalfAway(Math.abs(value), decimals);
  const [wholeText, fractionText = ''] = rounded.toFixed(decimals).split('.');
  const isSeparator = (slot: string): boolean => slot === ',' || slot === 'G';
  const integerDigitSlots = model.integerSlots.filter(slot => !isSeparator(slot)).length;
  const lastDigitSlot = model.integerSlots.reduce((last, slot, index) => (slot === ',' || slot === 'G' ? last : index), -1);
  const declaredZero = model.integerSlots.findIndex(slot => slot === '0');
  const firstZero = declaredZero < 0 && rounded === 0 && decimals === 0 ? lastDigitSlot : declaredZero;
  const wholeSignificant = rounded >= 1 ? wholeText : '';
  if (wholeSignificant.length > integerDigitSlots) return '#'.repeat(model.integerSlots.length + (model.hasPoint ? 1 + decimals : 0) + 1);
  if (model.blankZero && rounded === 0) return ' '.repeat(model.integerSlots.length + (model.hasPoint ? 1 + decimals : 0) + 1);
  const digits: string[] = [];
  const padded = wholeSignificant.padStart(integerDigitSlots, ' ');
  let slotIndex = 0;
  let integerOut = '';
  let started = false;
  let digitCursor = 0;
  for (const slot of model.integerSlots) {
    if (isSeparator(slot)) {
      const separator = slot === 'G' ? locale.group : ',';
      integerOut += started ? separator : (firstZero >= 0 && slotIndex > firstZero ? separator : ' ');
      slotIndex++;
      continue;
    }
    const digit = padded[digitCursor++];
    const forced = firstZero >= 0 && slotIndex >= firstZero;
    if (digit !== ' ') { started = true; integerOut += digit; }
    else if (forced) { started = true; integerOut += '0'; }
    else integerOut += ' ';
    slotIndex++;
  }
  digits.push(integerOut);
  let fractionOut = '';
  if (model.hasPoint) {
    let text = '';
    for (let i = 0; i < decimals; i++) text += fractionText[i] ?? '0';
    if (model.fill) {
      for (let i = decimals - 1; i >= 0 && model.fractionSlots[i] === '9' && text.endsWith('0'); i--) text = text.slice(0, -1);
    }
    const pointText = model.localePoint ? locale.decimal : '.';
    fractionOut = text.length > 0 || !model.fill || model.hasPoint ? `${pointText}${text}` : '';
    if (model.fill && text.length === 0 && decimals > 0 && model.fractionSlots.some(slot => slot === '0')) fractionOut = `${pointText}${text}`;
  }
  if (model.fill && digits.join('').trim() === '' && !/\d/.test(fractionOut) && integerDigitSlots > 0) digits[0] = '0';
  let body = `${digits.join('')}${fractionOut}`;
  if (model.fill) body = body.replace(/^ +/, '');
  if (model.dollar) body = `$${body.replace(/^( *)/, '')}`.padStart(body.length + 1, ' ');
  if (model.currency) body = `${model.currency.symbol(locale)}${body.trimStart()}`;
  const isNegative = negative && value !== 0;
  const trimmed = body.trimStart();
  const lead = body.length - trimmed.length;
  switch (model.signMode) {
    case 'leading': body = `${' '.repeat(lead)}${isNegative ? '-' : '+'}${trimmed}`; break;
    case 'trailing': body = `${trimmed.padStart(body.length, ' ')}${isNegative ? '-' : '+'}`; break;
    case 'minus': body = `${body}${isNegative ? '-' : ' '}`; break;
    case 'angle': body = isNegative ? `<${trimmed}>`.padStart(body.length + 2, ' ') : ` ${body} `; break;
    default:
      body = isNegative ? `${' '.repeat(lead)}-${trimmed}` : ` ${body}`;
      if (!isNegative && lead === 0) body = ` ${body.trimStart()}`;
  }
  if (model.fill) return body.trim();
  if (model.currency) return body.trimStart().padStart(numberFormatLength(rawModel), ' ');
  return body;
}

export function parseNumberModel(text: string, rawModel: string, locale: NumberLocale = DEFAULT_NUMBER_LOCALE): number {
  if (isHexadecimalModel(rawModel.toUpperCase().trim())) {
    if (!/^\s*[0-9a-fA-F]+\s*$/.test(text)) throw new OracleError(1722, 'invalid number');
    return parseInt(text.trim(), 16);
  }
  if (analyse(rawModel).shiftDigits > 0) throw new OracleError(1481, 'invalid number format model');
  const modelBody = rawModel.toUpperCase().replace(/^FM/, '');
  const decimalChar = modelBody.includes('D') ? locale.decimal : '.';
  const groupChar = modelBody.includes('G') ? locale.group : decimalChar === ',' ? '' : ',';
  let cleaned = text.trim().replace(/\$/g, '').replace(/\s+/g, '');
  if (groupChar !== '') cleaned = cleaned.split(groupChar).join('');
  cleaned = cleaned.replace(/\s+/g, '');
  if (decimalChar !== '.') cleaned = cleaned.replace(decimalChar, '.');
  let negative = false;
  if (/^<.*>$/.test(cleaned)) { negative = true; cleaned = cleaned.slice(1, -1); }
  if (cleaned.endsWith('-')) { negative = true; cleaned = cleaned.slice(0, -1); }
  if (cleaned.startsWith('-')) { negative = true; cleaned = cleaned.slice(1); }
  else if (cleaned.startsWith('+')) cleaned = cleaned.slice(1);
  if (!/^\d*\.?\d*$/.test(cleaned) || cleaned === '' || cleaned === '.') throw new OracleError(1722, 'invalid number');
  const value = Number(cleaned);
  return negative ? -value : value;
}
