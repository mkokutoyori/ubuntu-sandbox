import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import type { SqlPlusDefineValue } from './SqlPlusDefine';
import { alphanumericFormatWidth } from './ColumnCommand';

export type TitleName = 'ttitle' | 'btitle' | 'repheader' | 'repfooter';
export type TitlePosition = 'top' | 'bottom';
type TitleAlignment = 'LEFT' | 'CENTER' | 'RIGHT';

type TitleItem =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'word'; readonly word: string }
  | { readonly kind: 'align'; readonly alignment: TitleAlignment }
  | { readonly kind: 'column'; readonly column: number | null }
  | { readonly kind: 'tab'; readonly count: number }
  | { readonly kind: 'skip'; readonly count: number }
  | { readonly kind: 'bold' }
  | { readonly kind: 'format'; readonly model: string };

export interface SqlPlusTitle {
  readonly source: string | null;
  readonly on: boolean;
  readonly oldForm: string | null;
  readonly items: readonly TitleItem[];
  readonly page: boolean;
}

export const UNDEFINED_TITLE: SqlPlusTitle = { source: null, on: false, oldForm: null, items: [], page: false };

const REPORT_TITLES: ReadonlySet<TitleName> = new Set<TitleName>(['repheader', 'repfooter']);
const PAGE_KEYWORD = /^PAGE(?:\s+|$)/i;

export const DEFAULT_PAGE_LABEL = 'page &P4';

export interface TitleContext {
  readonly linesize: number;
  readonly page: number;
  readonly firstLine: number;
  readonly headsep: string;
  readonly statement: string;
  readonly date: string;
  readonly pageLabel: string;
  readonly sqlCode: number;
  readonly user: string;
  readonly release: string;
  variable(name: string): SqlPlusDefineValue | undefined;
  number(value: number, model: string | undefined): string;
}

interface Token { readonly quoted: boolean; readonly text: string; readonly quote?: string }

const ALIGNMENTS: ReadonlyArray<readonly [TitleAlignment, RegExp]> = [
  ['LEFT', /^LE(?:F|FT)?$/],
  ['CENTER', /^CE(?:N|NT|NTE|NTER)?$/],
  ['RIGHT', /^R(?:I|IG|IGH|IGHT)?$/],
];
const SKIP = /^S(?:K|KI|KIP)?$/;

function tokenize(source: string): Token[] | string {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (/\s/.test(character)) { index++; continue; }
    if (character === "'" || character === '"') {
      let text = '';
      let cursor = index + 1;
      let closed = false;
      while (cursor < source.length) {
        if (source[cursor] === character) {
          if (source[cursor + 1] === character) { text += character; cursor += 2; continue; }
          closed = true;
          break;
        }
        text += source[cursor++];
      }
      if (!closed) return oracleError(ORACLE_ERRORS.SQLPLUS_UNTERMINATED_STRING, source.slice(index), character);
      tokens.push({ quoted: true, text, quote: character });
      index = cursor + 1;
      continue;
    }
    let cursor = index;
    while (cursor < source.length && !/\s/.test(source[cursor])) cursor++;
    tokens.push({ quoted: false, text: source.slice(index, cursor) });
    index = cursor;
  }
  return tokens;
}

function splitLeadingNumber(token: Token | undefined, signed: boolean): { value: number; rest: string } | null {
  if (token === undefined || token.quoted) return null;
  const match = (signed ? /^(-?\d+)(.*)$/ : /^(\d+)(.*)$/).exec(token.text);
  return match === null ? null : { value: Number(match[1]), rest: match[2] };
}

function parseTitle(source: string, oldFormAllowed: boolean): { title?: SqlPlusTitle; output: string[] } {
  const tokenized = tokenize(source);
  if (typeof tokenized === 'string') return { output: [tokenized] };
  const tokens = tokenized;
  if (oldFormAllowed && tokens.length === 1) return { title: { source: tokens[0].text, on: true, oldForm: tokens[0].text, items: [], page: false }, output: [] };
  const items: TitleItem[] = [];
  const replaceNext = (index: number, rest: string): void => {
    if (rest === '') tokens.splice(index, 1);
    else tokens[index] = { quoted: false, text: rest };
  };
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index++];
    if (token.quoted) { items.push({ kind: 'text', text: token.text }); continue; }
    const upper = token.text.toUpperCase();
    const alignment = ALIGNMENTS.find(([, pattern]) => pattern.test(upper));
    if (alignment !== undefined) { items.push({ kind: 'align', alignment: alignment[0] }); continue; }
    if (SKIP.test(upper)) {
      const count = splitLeadingNumber(tokens[index], false);
      if (count !== null) replaceNext(index, count.rest);
      items.push({ kind: 'skip', count: count?.value ?? 1 });
      continue;
    }
    if (upper === 'COL') {
      const column = splitLeadingNumber(tokens[index], false);
      if (column === null) return { output: [ORACLE_ERRORS.SP2_0277] };
      replaceNext(index, column.rest);
      items.push({ kind: 'column', column: column.rest === '' ? column.value : null });
      continue;
    }
    if (upper === 'TAB') {
      const next = tokens[index];
      if (next?.quoted === true) return { output: [oracleError(ORACLE_ERRORS.SQLPLUS_UNTERMINATED_STRING, next.quote ?? "'", next.quote ?? "'")] };
      const count = splitLeadingNumber(next, true);
      if (count !== null) replaceNext(index, count.rest);
      else if (next !== undefined) index++;
      items.push({ kind: 'tab', count: count !== null && count.rest === '' ? count.value : 0 });
      continue;
    }
    if (upper === 'BOLD') { items.push({ kind: 'bold' }); continue; }
    if (upper === 'FORMAT') {
      const model = tokens[index++];
      if (model === undefined) {
        const output = [ORACLE_ERRORS.SP2_0311, oracleError(ORACLE_ERRORS.SP2_0246, '')];
        const printed = items.some(item => item.kind === 'text' || item.kind === 'word');
        return printed ? { title: { source, on: true, oldForm: null, items, page: false }, output } : { output };
      }
      items.push({ kind: 'format', model: model.text });
      continue;
    }
    items.push({ kind: 'word', word: token.text });
  }
  return { title: { source, on: true, oldForm: null, items, page: false }, output: [] };
}

export function titleListing(name: TitleName, title: SqlPlusTitle): string[] {
  const state = title.on ? 'ON' : 'OFF';
  if (title.source === null) return [REPORT_TITLES.has(name) ? `${name} ${state} and is NULL` : `${name} ${state} and is the first few characters of the next SELECT statement`];
  return [`${name} ${state}${title.page ? ' page' : ''} and is the following ${title.source.length} ${title.source.length === 1 ? 'character' : 'characters'}:`, title.source];
}

export function runTitleCommand(name: TitleName, current: SqlPlusTitle, args: string): { title: SqlPlusTitle; output: string[] } {
  const source = args.trim();
  if (source === '') return { title: current, output: titleListing(name, current) };
  if (/^ON$/i.test(source)) return { title: { ...current, on: true }, output: [] };
  if (/^OFF$/i.test(source)) return { title: { ...current, on: false }, output: [] };
  if (!REPORT_TITLES.has(name)) {
    const parsed = parseTitle(source, true);
    return { title: parsed.title ?? current, output: parsed.output };
  }
  const page = PAGE_KEYWORD.exec(source);
  const specification = page === null ? source : source.slice(page[0].length);
  if (specification === '') return { title: { ...current, on: true, page: true }, output: [] };
  const parsed = parseTitle(specification, false);
  return { title: { ...(parsed.title ?? current), page: page !== null }, output: parsed.output };
}

class TitleLine {
  private readonly characters: string[] = [];
  private readonly emphasised: boolean[] = [];

  constructor(private readonly width: number) {}

  write(at: number, text: string, bold: boolean | readonly boolean[]): void {
    [...text].forEach((character, offset) => {
      const position = at + offset;
      if (position < 0 || position >= this.width) return;
      this.characters[position] = character;
      this.emphasised[position] = typeof bold === 'boolean' ? bold : bold[offset];
    });
  }

  text(): string {
    return Array.from(this.characters, character => character ?? ' ').join('');
  }

  boldText(): string {
    return Array.from(this.characters, (character, position) => (this.emphasised[position] === true ? character : ' ')).join('').trimEnd();
  }
}

function pageLabel(template: string, page: number): string {
  return template.replace(/&P(\d+)/gi, (_, width: string) => String(page).padStart(Number(width)));
}

function centeredDown(text: string, width: number): string {
  const line = new TitleLine(width);
  line.write(Math.max(0, Math.floor((width - text.length) / 2)), text, false);
  return line.text();
}

function renderOldForm(segments: readonly string[], position: TitlePosition, context: TitleContext): string[] {
  const centered = segments.map(segment => centeredDown(segment, context.linesize));
  if (position === 'bottom') return centered;
  const header = new TitleLine(context.linesize);
  const label = pageLabel(context.pageLabel, context.page);
  header.write(0, context.date, false);
  header.write(context.linesize - label.length, label, false);
  return [header.text(), ...centered, ''];
}

function valueText(value: SqlPlusDefineValue, model: string | undefined, context: TitleContext): string {
  const width = model === undefined ? null : alphanumericFormatWidth(model);
  if (value.number !== undefined) return context.number(value.number, width === null ? model : undefined);
  if (width === null) return value.text;
  return value.text.slice(0, width).padEnd(width);
}

function renderNewForm(items: readonly TitleItem[], context: TitleContext): string[] {
  const width = context.linesize;
  const lines: string[] = [];
  let line = new TitleLine(width);
  let alignment: TitleAlignment = 'LEFT';
  let position = 0;
  let group: { text: string; bold: boolean[] } | null = null;
  let model: string | undefined;
  let bold = false;
  let started = false;
  const systemValue = (word: string): SqlPlusDefineValue | undefined => {
    switch (word) {
      case 'SQL.PNO': return { text: String(context.page), number: context.page };
      case 'SQL.LNO': { const lno = context.firstLine + lines.length; return { text: String(lno), number: lno }; }
      case 'SQL.SQLCODE': return { text: String(context.sqlCode), number: context.sqlCode };
      case 'SQL.USER': return { text: context.user };
      case 'SQL.RELEASE': return { text: context.release };
      default: return undefined;
    }
  };
  const flushGroup = (): void => {
    if (group === null) return;
    const start = alignment === 'CENTER' ? Math.ceil((width - group.text.length) / 2) : width - group.text.length;
    line.write(Math.max(0, start), group.text, group.bold);
    position = Math.max(0, start) + group.text.length;
    group = null;
  };
  const put = (text: string): void => {
    started = true;
    if (alignment === 'LEFT') {
      line.write(position, text, bold);
      position += text.length;
      return;
    }
    group ??= { text: '', bold: [] };
    group.text += text;
    group.bold.push(...Array.from(text, () => bold));
  };
  const endLine = (): void => {
    flushGroup();
    lines.push(line.text());
    if (bold) lines.push(line.boldText(), line.boldText(), '');
    line = new TitleLine(width);
    alignment = 'LEFT';
    position = 0;
    started = false;
  };
  for (const item of items) {
    switch (item.kind) {
      case 'text': put(item.text); break;
      case 'word': {
        const upper = item.word.toUpperCase();
        const value = systemValue(upper) ?? context.variable(upper);
        put(value === undefined ? item.word : valueText(value, model, context));
        break;
      }
      case 'align':
        flushGroup();
        alignment = item.alignment;
        if (alignment === 'LEFT') position = 0;
        break;
      case 'column':
        flushGroup();
        alignment = 'LEFT';
        if (item.column !== null) position = Math.max(0, item.column - 1);
        break;
      case 'tab':
        if (group !== null) group.text += ' '.repeat(Math.max(0, item.count));
        else position = Math.max(0, position + item.count);
        break;
      case 'skip':
        endLine();
        for (let blank = 1; blank < item.count; blank++) lines.push('');
        break;
      case 'bold': bold = true; break;
      case 'format': model = item.model; break;
    }
  }
  if (started || group !== null) endLine();
  return lines;
}

export function renderTitle(title: SqlPlusTitle, position: TitlePosition, context: TitleContext): string[] {
  if (!title.on) return [];
  if (title.source === null) return renderOldForm([context.statement], position, context);
  if (title.oldForm !== null) {
    const segments = context.headsep === '' ? [title.oldForm] : title.oldForm.split(context.headsep);
    return renderOldForm(segments, position, context);
  }
  return renderNewForm(title.items, context);
}

export function renderReportTitle(title: SqlPlusTitle, context: TitleContext): string[] {
  return title.on && title.source !== null ? renderNewForm(title.items, context) : [];
}
