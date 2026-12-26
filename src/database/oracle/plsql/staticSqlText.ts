export interface StaticCursor {
  readonly text: string;
  readonly binds: readonly (string | null)[];
}

export type StaticSqlPiece =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'verbatim'; readonly text: string }
  | { readonly kind: 'gap' }
  | { readonly kind: 'variable'; readonly key: string }
  | { readonly kind: 'hostBind'; readonly key: string }
  | { readonly kind: 'outBind'; readonly index: number };

export function numberByLatestLastOccurrence(keys: readonly string[], firstNumber: number): Map<string, number> {
  const numbers = new Map<string, number>();
  for (let i = keys.length - 1; i >= 0; i--) {
    if (!numbers.has(keys[i])) numbers.set(keys[i], firstNumber + numbers.size);
  }
  return numbers;
}

export function staticCursorText(pieces: readonly StaticSqlPiece[]): string {
  const hostKeys = pieces.flatMap(piece => (piece.kind === 'hostBind' ? [piece.key] : []));
  const variableKeys = pieces.flatMap(piece => (piece.kind === 'variable' ? [piece.key] : []));
  const hostNumbers = numberByLatestLastOccurrence(hostKeys, 1);
  const variableNumbers = numberByLatestLastOccurrence(variableKeys, hostNumbers.size + 1);
  let text = '';
  let blankPending = false;
  const append = (part: string): void => {
    if (blankPending && text.length > 0) text += ' ';
    blankPending = false;
    text += part;
  };
  for (const piece of pieces) {
    switch (piece.kind) {
      case 'text':
        piece.text.split(/\s+/).forEach((word, index) => {
          if (index > 0) blankPending = true;
          if (word !== '') append(word.toUpperCase());
        });
        break;
      case 'verbatim':
        append(piece.text);
        break;
      case 'gap':
        blankPending = true;
        break;
      case 'variable':
        append(`:B${variableNumbers.get(piece.key)}`);
        blankPending = true;
        break;
      case 'hostBind':
        append(`:B${hostNumbers.get(piece.key)}`);
        break;
      case 'outBind':
        append(`:O${piece.index}`);
        blankPending = true;
        break;
    }
  }
  return blankPending && text.length > 0 ? `${text} ` : text;
}

export function quotedEnd(sql: string, start: number): number {
  const quote = sql[start];
  let i = start + 1;
  while (i < sql.length) {
    if (sql[i] === quote) {
      if (quote === "'" && sql[i + 1] === "'") { i += 2; continue; }
      return i + 1;
    }
    i++;
  }
  return sql.length;
}

export function standaloneSqlNames(sql: string): ReadonlySet<string> {
  const names = new Set<string>();
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c === "'" || c === '"') { i = quotedEnd(sql, i); continue; }
    if (c === '/' && sql[i + 1] === '*') { const close = sql.indexOf('*/', i + 2); i = close < 0 ? sql.length : close + 2; continue; }
    if (c === '-' && sql[i + 1] === '-') { const newline = sql.indexOf('\n', i); i = newline < 0 ? sql.length : newline; continue; }
    if (/[A-Za-z_]/.test(c) && !/[A-Za-z0-9_$#.:]/.test(sql[i - 1] ?? '')) {
      const word = /^[A-Za-z_][A-Za-z0-9_$#]*/.exec(sql.slice(i))![0];
      if (!/^\s*\./.test(sql.slice(i + word.length))) names.add(word.toUpperCase());
      i += word.length;
      continue;
    }
    i++;
  }
  return names;
}
