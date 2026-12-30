import type { IntervalLiteralText } from '../../engine/parser/ASTNode';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailureAt } from '../OracleFailure';
import { formatInterval, parseIntervalText, withinLeadingPrecision, type IntervalPrecision } from './intervalValue';

const HIGHEST_PRECISION = 9;
const DEFAULT_LEADING_PRECISION = 2;
const DEFAULT_FRACTIONAL_PRECISION = 6;

const TRAILING_LIMITS: Readonly<Record<string, readonly [limit: number, refusal: string]>> = {
  MONTH: [12, ORACLE_ERRORS.ORA_01843],
  HOUR: [24, ORACLE_ERRORS.ORA_01850],
  MINUTE: [60, ORACLE_ERRORS.ORA_01851],
  SECOND: [60, ORACLE_ERRORS.ORA_01852],
};

const FIELD_ORDER: readonly string[] = ['YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND'];

function requireTrailingFieldsInRange({ text, textOffset, fields }: IntervalLiteralText): void {
  if (fields.length < 2) return;
  const [first, last] = fields.map(field => FIELD_ORDER.indexOf(field));
  const parts = text.trim().replace(/^[+-]/, '').split(/[ :-]+/);
  for (const [index, field] of FIELD_ORDER.slice(first, last + 1).entries()) {
    const bound = index === 0 ? undefined : TRAILING_LIMITS[field];
    if (bound !== undefined && Number(parts[index]) >= bound[0]) throw oracleFailureAt(textOffset, bound[1]);
  }
}

function declaredPrecision({ fields, precisions }: IntervalLiteralText): IntervalPrecision {
  for (const { value, offset } of precisions) if (value > HIGHEST_PRECISION) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_30088);
  const inSeconds = precisions.filter(({ field }) => field === 'SECOND');
  const secondsLead = fields[0] === 'SECOND';
  const leading = precisions.find(({ field }) => field === fields[0]);
  const fraction = secondsLead ? inSeconds[1] : inSeconds[0];
  return {
    leading: leading?.value ?? DEFAULT_LEADING_PRECISION,
    fraction: fields.includes('SECOND') ? fraction?.value ?? DEFAULT_FRACTIONAL_PRECISION : 0,
  };
}

export function readIntervalLiteral(written: IntervalLiteralText, missingFieldOffset: number): { readonly value: string; readonly precision: IntervalPrecision } {
  const { text, textOffset, fields } = written;
  if (fields.length === 0) throw oracleFailureAt(missingFieldOffset, ORACLE_ERRORS.ORA_30089);
  const precision = declaredPrecision(written);
  requireTrailingFieldsInRange(written);
  const interval = fields[0] !== 'SECOND' && fields.length === 1 && text.includes('.') ? null : parseIntervalText(`${text} ${fields.join(' TO ')}`);
  if (interval === null) throw oracleFailureAt(textOffset, ORACLE_ERRORS.ORA_01867);
  try {
    return { value: formatInterval(withinLeadingPrecision(interval, precision.leading), precision), precision };
  } catch {
    throw oracleFailureAt(textOffset, ORACLE_ERRORS.ORA_01873);
  }
}
