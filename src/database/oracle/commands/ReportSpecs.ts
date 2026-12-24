export type ComputeFunction = 'AVG' | 'COUNT' | 'MINIMUM' | 'MAXIMUM' | 'NUMBER' | 'SUM' | 'STD' | 'VARIANCE';

export type BreakTarget = { kind: 'column'; name: string; shown: string } | { kind: 'report' } | { kind: 'row' };

export interface BreakSpec {
  target: BreakTarget;
  skip: number | 'PAGE';
  duplicates: boolean;
}

export interface ComputeEntry {
  fn: ComputeFunction;
  label: string;
}

export interface ComputeSpec {
  column: string;
  shown: string;
  on: BreakTarget;
  entries: ComputeEntry[];
}

export interface SpecOutcome {
  output: string[];
}

export const FUNCTION_ORDER: ComputeFunction[] = ['AVG', 'COUNT', 'MINIMUM', 'MAXIMUM', 'NUMBER', 'SUM', 'STD', 'VARIANCE'];

const FUNCTION_WORDS: Array<[RegExp, ComputeFunction]> = [
  [/^AVG$/, 'AVG'],
  [/^COU(?:N(?:T)?)?$/, 'COUNT'],
  [/^MIN(?:I(?:M(?:U(?:M)?)?)?)?$/, 'MINIMUM'],
  [/^MAX(?:I(?:M(?:U(?:M)?)?)?)?$/, 'MAXIMUM'],
  [/^NUM(?:B(?:E(?:R)?)?)?$/, 'NUMBER'],
  [/^SUM$/, 'SUM'],
  [/^STD$/, 'STD'],
  [/^VAR(?:I(?:A(?:N(?:C(?:E)?)?)?)?)?$/, 'VARIANCE'],
];

const functionOf = (word: string): ComputeFunction | undefined => FUNCTION_WORDS.find(([pattern]) => pattern.test(word.toUpperCase()))?.[1];

const unquote = (text: string): string => text.replace(/^'(.*)'$/, '$1').replace(/^"(.*)"$/, '$1');

const tokenize = (text: string): string[] => text.match(/'[^']*'|"[^"]*"|\S+/g) ?? [];

const sameTarget = (left: BreakTarget, right: BreakTarget): boolean =>
  left.kind === right.kind && (left.kind !== 'column' || (right.kind === 'column' && left.name === right.name));

const shownName = (word: string): string => (unquote(word) === word ? word.toLowerCase() : unquote(word));

const targetFor = (word: string): BreakTarget => {
  const upper = unquote(word).toUpperCase();
  if (upper === 'REPORT') return { kind: 'report' };
  if (upper === 'ROW') return { kind: 'row' };
  return { kind: 'column', name: upper, shown: shownName(word) };
};

const targetName = (target: BreakTarget): string => (target.kind === 'column' ? target.shown : target.kind);

export class ReportSpecs {
  private breaks: BreakSpec[] = [];
  private computes: ComputeSpec[] = [];

  breakSpecs(): readonly BreakSpec[] {
    return this.breaks;
  }

  computeSpecs(): readonly ComputeSpec[] {
    return this.computes;
  }

  clearBreaks(): void {
    this.breaks = [];
  }

  clearComputes(): void {
    this.computes = [];
  }

  runBreak(args: string): SpecOutcome {
    if (args === '') return { output: this.listBreaks() };
    const words = tokenize(args);
    if (!/^(ON|BY|ACROSS)$/i.test(words[0])) return { output: ['SP2-0016: break specification must start with ON/BY or ACROSS keyword'] };
    const specs: BreakSpec[] = [];
    let index = 0;
    while (index < words.length) {
      if (!/^(ON|BY|ACROSS)$/i.test(words[index])) return { output: [`SP2-0158: unknown BREAK option "${words[index].toLowerCase()}"`] };
      index++;
      if (index >= words.length) return { output: ['SP2-0017: missing column name after on keyword'] };
      const spec: BreakSpec = { target: targetFor(words[index]), skip: 0, duplicates: false };
      index++;
      while (index < words.length && !/^(ON|BY|ACROSS)$/i.test(words[index])) {
        const word = words[index].toUpperCase();
        if (word === 'SKIP') {
          const amount = words[index + 1];
          if (amount === undefined) { spec.skip = 0; index++; continue; }
          if (amount.toUpperCase() === 'PAGE') spec.skip = 'PAGE';
          else if (/^-?\d+$/.test(amount)) spec.skip = Math.max(0, Number(amount));
          else return { output: [`SP2-0158: unknown BREAK option "${amount.toLowerCase()}"`] };
          index += 2;
        } else if (word === 'DUPLICATES' || word === 'DUP') { spec.duplicates = true; index++; }
        else if (word === 'NODUPLICATES' || word === 'NODUP') { spec.duplicates = false; index++; }
        else return { output: [`SP2-0158: unknown BREAK option "${words[index].toLowerCase()}"`] };
      }
      if (spec.target.kind === 'report') {
        const earlier = specs.findIndex(existing => existing.target.kind === 'report');
        if (earlier >= 0) specs.splice(earlier, 1);
      }
      specs.push(spec);
    }
    this.breaks = specs;
    return { output: [] };
  }

  runCompute(args: string): SpecOutcome {
    if (args === '') return { output: this.listComputes() };
    const words = tokenize(args);
    const entries: ComputeEntry[] = [];
    const warnings: string[] = [];
    let index = 0;
    while (index < words.length && words[index].toUpperCase() !== 'OF') {
      const word = words[index];
      if (word.toUpperCase() === 'LABEL') return { output: ['SP2-0590: A COMPUTE function must appear before each LABEL keyword'] };
      const fn = functionOf(word);
      if (fn === undefined) return { output: [`SP2-0158: unknown COMPUTE option "${word.toLowerCase()}"`] };
      index++;
      let label: string = fn.toLowerCase();
      if (words[index]?.toUpperCase() === 'LABEL') {
        if (words[index + 1] === undefined) return { output: ['SP2-0590: A COMPUTE function must appear before each LABEL keyword'] };
        label = unquote(words[index + 1]);
        index += 2;
      }
      if (entries.some(entry => entry.fn === fn)) warnings.push(`SP2-0083: warning: COMPUTE option ${fn.toLowerCase()} specified 2 times`);
      entries.push({ fn, label });
    }
    if (index >= words.length || entries.length === 0) return { output: ['SP2-0088: missing ON keyword'] };
    index++;
    const columns: { name: string; shown: string }[] = [];
    while (index < words.length && words[index].toUpperCase() !== 'ON') {
      const typed = words[index++];
      columns.push({ name: unquote(typed).toUpperCase(), shown: shownName(typed) });
    }
    if (index >= words.length) return { output: ['SP2-0088: missing ON keyword'] };
    index++;
    const targets = words.slice(index).map(word => targetFor(word));
    if (columns.length === 0 || targets.length === 0) return { output: ['SP2-0092: missing columns for ON keyword'] };
    for (const column of columns) {
      for (const on of targets) {
        this.computes = this.computes.filter(existing => !(existing.column === column.name && sameTarget(existing.on, on)));
        this.computes.push({ column: column.name, shown: column.shown, on, entries: entries.map(entry => ({ ...entry })) });
      }
    }
    return { output: warnings };
  }

  private listBreaks(): string[] {
    if (this.breaks.length === 0) return ['SP2-0015: no break(s) defined'];
    const ordered = [...this.breaks.filter(spec => spec.target.kind === 'report'), ...this.breaks.filter(spec => spec.target.kind !== 'report')];
    const lines = ordered.map((spec, i) => {
      const skip = spec.skip === 'PAGE' ? ' page ' : spec.skip > 0 ? ` skip ${spec.skip}` : '';
      const body = `on ${targetName(spec.target)}${skip} ${spec.duplicates ? 'dup' : 'nodup'}`;
      return i === 0 ? `break ${body}` : `          ${body}`;
    });
    return [...lines, ''];
  }

  private listComputes(): string[] {
    if (this.computes.length === 0) return ['SP2-0080: no COMPUTES currently defined'];
    return [...this.computes.map(spec => `COMPUTE ${spec.entries.map(entry => `${entry.fn.toLowerCase()} LABEL '${entry.label}'`).join(' ')} OF ${spec.shown} ON ${targetName(spec.on)}`)];
  }
}
