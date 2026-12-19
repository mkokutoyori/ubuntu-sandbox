const SECONDS_PER_DAY = 24 * 60 * 60;
const SECONDS_PER_YEAR = ((365 * 3 + 366) * SECONDS_PER_DAY) / 4;

const UNIT_REPLACEMENTS: ReadonlyArray<readonly [RegExp, number]> = [
  [/days?|da|dd?/, SECONDS_PER_DAY],
  [/weeks?|wee?|ww?/, 7 * SECONDS_PER_DAY],
  [/months?|mon?/, SECONDS_PER_YEAR / 12],
  [/years?|yea?|yy?/, SECONDS_PER_YEAR],
  [/seconds?|sec?|ss?/, 1],
  [/minutes?|min?|mm?/, 60],
  [/hours?|hou?|hh?/, 60 * 60],
];

function unitPattern(alternatives: RegExp): RegExp {
  return new RegExp(`(?<=[\\d\\s])(${alternatives.source})\\b`, 'gi');
}

function evaluateArithmetic(expression: string): number | null {
  const tokens = expression.match(/\d+(?:\.\d+)?|[-+*/()]|\S/g) ?? [];
  let position = 0;
  const peek = (): string | undefined => tokens[position];
  const factor = (): number | null => {
    const token = tokens[position++];
    if (token === '-') { const value = factor(); return value === null ? null : -value; }
    if (token === '+') return factor();
    if (token === '(') {
      const value = sum();
      return tokens[position++] === ')' ? value : null;
    }
    return token !== undefined && /^\d/.test(token) ? Number(token) : null;
  };
  const product = (): number | null => {
    let value = factor();
    while (value !== null && (peek() === '*' || peek() === '/')) {
      const operator = tokens[position++];
      const right = factor();
      if (right === null) return null;
      value = operator === '*' ? value * right : value / right;
    }
    return value;
  };
  const sum = (): number | null => {
    let value = product();
    while (value !== null && (peek() === '+' || peek() === '-')) {
      const operator = tokens[position++];
      const right = product();
      if (right === null) return null;
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  };
  if (tokens.length === 0) return null;
  const value = sum();
  return position === tokens.length && value !== null && Number.isFinite(value) ? value : null;
}

export function fail2banSeconds(text: string): number | null {
  let expression = text.replace(/(?<=[a-z])(\d)/gi, ' $1');
  for (const [alternatives, seconds] of UNIT_REPLACEMENTS) {
    expression = expression.replace(unitPattern(alternatives), `*${seconds}`);
  }
  expression = expression.replace(/(\d)\s+(\d)/g, '$1+$2');
  return evaluateArithmetic(expression);
}
