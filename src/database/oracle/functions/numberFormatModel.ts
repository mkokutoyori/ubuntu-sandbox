import { OracleError } from '../../engine/types/DatabaseError';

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

interface NumberModel {
  fill: boolean;
  dollar: boolean;
  signMode: 'none' | 'leading' | 'trailing' | 'minus' | 'angle';
  currency: boolean;
  blankZero: boolean;
  integerSlots: Array<'9' | '0' | ','>;
  fractionSlots: Array<'9' | '0'>;
  hasPoint: boolean;
  scientific: boolean;
}

function analyse(rawModel: string): NumberModel {
  let model = rawModel.toUpperCase();
  const result: NumberModel = { fill: false, dollar: false, signMode: 'none', currency: false, blankZero: false, integerSlots: [], fractionSlots: [], hasPoint: false, scientific: false };
  if (model.startsWith('FM')) { result.fill = true; model = model.slice(2); }
  if (model.endsWith('PR')) { result.signMode = 'angle'; model = model.slice(0, -2); }
  else if (model.endsWith('MI')) { result.signMode = 'minus'; model = model.slice(0, -2); }
  if (model.endsWith('S')) { result.signMode = 'trailing'; model = model.slice(0, -1); }
  if (model.startsWith('S')) { result.signMode = 'leading'; model = model.slice(1); }
  if (model.includes('EEEE')) { result.scientific = true; model = model.replace('EEEE', ''); }
  let afterPoint = false;
  for (const ch of model) {
    if (ch === '$') result.dollar = true;
    else if (ch === 'L' || ch === 'C' || ch === 'U') result.currency = true;
    else if (ch === 'B') result.blankZero = true;
    else if (ch === '.' || ch === 'D') { afterPoint = true; result.hasPoint = true; }
    else if (ch === ',' || ch === 'G') { if (!afterPoint) result.integerSlots.push(','); }
    else if (ch === '9' || ch === '0') {
      if (afterPoint) result.fractionSlots.push(ch); else result.integerSlots.push(ch);
    } else throw new OracleError(1481, 'invalid number format model');
  }
  return result;
}

export function formatNumberModel(value: number, rawModel: string): string {
  const upperModel = rawModel.toUpperCase().trim();
  if (/^FM?X+$/.test(upperModel) || /^X+$/.test(upperModel)) {
    const digits = upperModel.replace(/^FM/, '').length;
    const text = Math.round(Math.abs(value)).toString(16).toUpperCase();
    if (text.length > digits) return '#'.repeat(digits + 1);
    return upperModel.startsWith('FM') ? text : text.padStart(digits, '0').padStart(digits + 1, ' ');
  }
  if (/^(FM)?RN$/.test(upperModel)) {
    if (value < 1 || value >= 4000) return '#'.repeat(15);
    const roman = toRoman(value);
    const cased = rawModel.replace(/^fm/i, '').startsWith('rn') ? roman.toLowerCase() : roman;
    return upperModel.startsWith('FM') ? cased : cased.padStart(15, ' ');
  }
  const model = analyse(rawModel);
  const negative = value < 0;
  const decimals = model.fractionSlots.length;
  if (model.scientific) {
    const digits = model.integerSlots.filter(slot => slot !== ',').length + decimals;
    const exponential = Math.abs(value).toExponential(Math.max(0, digits - 1));
    const [mantissa, exponent] = exponential.split('e');
    const exponentText = `E${exponent[0]}${exponent.slice(1).padStart(2, '0')}`;
    const body = `${mantissa}${exponentText}`;
    const withSign = negative ? `-${body}` : ` ${body}`;
    return model.fill ? withSign.trim() : withSign;
  }
  const rounded = roundHalfAway(Math.abs(value), decimals);
  const [wholeText, fractionText = ''] = rounded.toFixed(decimals).split('.');
  const integerDigitSlots = model.integerSlots.filter(slot => slot !== ',').length;
  const firstZero = model.integerSlots.findIndex(slot => slot === '0');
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
    if (slot === ',') {
      integerOut += started ? ',' : (firstZero >= 0 && slotIndex > firstZero ? ',' : ' ');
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
    fractionOut = text.length > 0 || !model.fill ? `.${text}` : '';
    if (model.fill && text.length === 0 && decimals > 0 && model.fractionSlots.some(slot => slot === '0')) fractionOut = `.${text}`;
  }
  let body = `${digits.join('')}${fractionOut}`;
  if (model.fill) body = body.replace(/^ +/, '');
  if (model.dollar) body = `$${body.replace(/^( *)/, '')}`.padStart(body.length + 1, ' ');
  if (model.currency) body = `$${body.trimStart()}`;
  const zeroValue = rounded === 0;
  const isNegative = negative && !zeroValue;
  const trimmed = body.trimStart();
  const lead = body.length - trimmed.length;
  switch (model.signMode) {
    case 'leading': body = `${' '.repeat(Math.max(0, lead - 1))}${isNegative ? '-' : '+'}${trimmed}`; break;
    case 'trailing': body = `${trimmed.padStart(body.length, ' ')}${isNegative ? '-' : '+'}`; break;
    case 'minus': body = `${body}${isNegative ? '-' : ' '}`; break;
    case 'angle': body = isNegative ? `<${trimmed}>`.padStart(body.length + 1, ' ') : ` ${body} `; break;
    default:
      body = isNegative ? `${' '.repeat(Math.max(0, lead - 1))}-${trimmed}` : ` ${body}`;
      if (!isNegative && lead === 0) body = ` ${body.trimStart()}`;
  }
  if (model.fill) body = body.trim();
  return body;
}

export function parseNumberModel(text: string, rawModel: string): number {
  const model = analyse(rawModel);
  const hex = /^FM?X+$/i.test(rawModel.trim()) || /^X+$/i.test(rawModel.trim());
  if (hex) {
    if (!/^\s*[0-9a-fA-F]+\s*$/.test(text)) throw new OracleError(1722, 'invalid number');
    return parseInt(text.trim(), 16);
  }
  void model;
  let cleaned = text.trim().replace(/[$,]/g, '').replace(/\s+/g, '');
  let negative = false;
  if (/^<.*>$/.test(cleaned)) { negative = true; cleaned = cleaned.slice(1, -1); }
  if (cleaned.endsWith('-')) { negative = true; cleaned = cleaned.slice(0, -1); }
  if (cleaned.startsWith('-')) { negative = true; cleaned = cleaned.slice(1); }
  else if (cleaned.startsWith('+')) cleaned = cleaned.slice(1);
  if (!/^\d*\.?\d*$/.test(cleaned) || cleaned === '' || cleaned === '.') throw new OracleError(1722, 'invalid number');
  const value = Number(cleaned);
  return negative ? -value : value;
}
