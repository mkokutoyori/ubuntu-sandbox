import { parseColorSpec } from './ColorSpec';

const DIFF_DEFAULT_INDICATORS: Readonly<Record<string, string>> = {
  lc: '\x1b[', rc: 'm', ec: '', rs: '0', hd: '1', ad: '32', de: '31', ln: '36',
};

const ROW_END = '\u0000';

type Paint = (text: string) => string;

export interface DiffTerminal {
  readonly isTerminal: boolean;
  readonly term: string;
}

export interface DiffPainter {
  readonly header: Paint;
  readonly line: Paint;
  readonly added: Paint;
  readonly removed: Paint;
  readonly addedRow: Paint;
  readonly removedRow: Paint;
  readonly finish: Paint;
}

const unchanged: Paint = (text) => text;

export const PLAIN_DIFF: DiffPainter = {
  header: unchanged, line: unchanged, added: unchanged, removed: unchanged, addedRow: unchanged, removedRow: unchanged, finish: unchanged,
};

export function diffPainter(palette: string): { painter: DiffPainter; diagnostics: string } {
  const spec = parseColorSpec(palette, DIFF_DEFAULT_INDICATORS);
  if (!spec.parsable) {
    const unknown = spec.unknownPrefix === null ? '' : `diff: unrecognized prefix: ${spec.unknownPrefix}\n`;
    return { painter: PLAIN_DIFF, diagnostics: `${unknown}diff: unparsable value for --palette\n` };
  }
  const sequence = (label: string): string => `${spec.indicators.get('lc')}${spec.indicators.get(label)}${spec.indicators.get('rc')}`;
  const reset = sequence('rs');
  const painting = (label: string): Paint => (text) => `${sequence(label)}${text}${reset}`;
  const rowPainting = (label: string): Paint => (text) => `${sequence(label)}${text}${ROW_END}`;
  return {
    painter: {
      header: painting('hd'), line: painting('ln'), added: painting('ad'), removed: painting('de'),
      addedRow: rowPainting('ad'), removedRow: rowPainting('de'),
      finish: (text) => text.replaceAll(`${ROW_END}\n`, `\n${reset}`).replaceAll(ROW_END, reset),
    },
    diagnostics: '',
  };
}
