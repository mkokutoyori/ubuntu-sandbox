import { echoGap, echoedCommand, echoedStatement } from './batchEcho';
import { RMAN_ERRORS, rmanErrorCode, closesWithABlank, opensWithABlank, printsABlankFirst } from './RmanMessages';
import { RmanStatementReader, statementEnds } from './statementReader';
import { endsWithItsLine, isQuery } from './sqlStatement';

export interface TranscriptShell {
  readonly echoesCommands: boolean;
  parseFailureOf?(line: string): string[] | null;
  getPrompt(): string;
  processLine(line: string): { readonly output: string[]; readonly exit: boolean; readonly statements?: readonly string[][]; readonly verbatim?: boolean };
  continuing?(): boolean;
  endOfInput?(): string[] | null;
  recordCommandFile?(lines: readonly string[]): void;
}

export interface TranscriptOptions {
  readonly fromFile: boolean;
  readonly asInclude: boolean;
  readonly closing: boolean;
  readonly typedAtKeyboard?: boolean;
  readonly fileName?: string;
  readonly checkSyntaxOnly?: boolean;
  readonly readScript: (path: string) => string | null;
}

const CHECKSYNTAX_PASSED = 'The cmdfile has no syntax errors';
const END_OF_SCRIPT_FILE = '\u0000end-of-file';

export function scriptLines(text: string): string[] {
  return text.split(/\r?\n/).map(line => line.trimEnd()).filter(line => line.trim() !== '');
}

export function fileLines(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function firstFileParseFailure(shell: TranscriptShell, lines: readonly string[]): { readonly index: number; readonly output: string[] } | null {
  let inBlock = false;
  for (const [index, line] of lines.entries()) {
    const text = line.trim();
    if (text === '') continue;
    if (inBlock) {
      inBlock = !text.endsWith('}');
      continue;
    }
    if (opensABlock(line)) {
      inBlock = !text.endsWith('}');
      continue;
    }
    if (!text.endsWith(';')) continue;
    const failure = shell.parseFailureOf?.(line) ?? null;
    if (failure !== null) return { index, output: failure };
  }
  return null;
}

function linesReadAhead(script: readonly string[]): number | null {
  const reader = new RmanStatementReader();
  let inBlock = false;
  for (const [index, line] of script.entries()) {
    if (inBlock || opensABlock(line)) {
      inBlock = !line.trim().endsWith('}');
      continue;
    }
    if (reader.read(line).some(unit => unit.kind === 'statement' && isQuery(unit.statement.text))) return index + 1;
  }
  return null;
}

function opensABlock(line: string): boolean {
  const text = line.trim();
  return /^(?:RUN|CREATE\s+(?:GLOBAL\s+)?SCRIPT|REPLACE\s+(?:GLOBAL\s+)?SCRIPT)\b/i.test(text) || text === '{';
}

const inFile = (entry: string, line: number, options: TranscriptOptions): string =>
  entry.replace(/at line 1 column (\d+) file: standard input/, `at line ${line} column $1 file: ${options.fileName ?? 'standard input'}`);

export function* scriptTranscript(shell: TranscriptShell, script: readonly string[], out: string[], options: TranscriptOptions): Generator<void, boolean> {
  const { fromFile } = options;
  let previousFailed = false;
  let previousConnected = false;
  let previousEndedItsLine = false;
  let misread = false;
  const readAhead = fromFile && options.checkSyntaxOnly !== true ? linesReadAhead(script) : null;
  const linesAhead = readAhead ?? script.length;
  let first = true;
  let filePrinted = false;
  let echoingAfterPrevious = true;
  let rightAfterInclude = options.asInclude;
  let previousSilent = false;
  let blankLines = 0;
  let restEchoed = false;
  let includeDepth = options.asInclude ? 1 : 0;
  let verbatimEnd = 0;
  const trimTrailingBlanks = (): void => { while (out.length > verbatimEnd && out[out.length - 1] === '') out.pop(); };
  const gapAhead = (): number => {
    if (blankLines > 0) return blankLines === 1 && echoingAfterPrevious ? 1 : 0;
    return echoGap(previousFailed || previousConnected || previousEndedItsLine, first, echoingAfterPrevious) - (restEchoed ? 1 : 0);
  };
  const pushGap = (): void => { for (let gap = gapAhead(); gap > 0; gap--) out.push(''); };
  const withoutBlanksAround = (lines: readonly string[]): string[] => {
    const start = lines.findIndex(entry => entry !== '');
    if (start === -1) return [];
    const kept = lines.slice(start);
    while (kept[kept.length - 1] === '') kept.pop();
    return printsABlankFirst(kept) ? ['', ...kept] : kept;
  };
  const pushStatements = (line: string, statements: readonly string[][]): void => {
    const ends = statementEnds(line);
    statements.forEach((lines, index) => {
      if (index > 0) out.push(echoedStatement(line, ends[index - 1], ends[index] ?? line.length, lines));
      out.push(...withoutBlanksAround(lines));
    });
    const failed = statements.at(-1)?.includes(RMAN_ERRORS.RMAN_00571);
    const rest = line.slice(ends[statements.length - 1] ?? line.length);
    restEchoed = !failed && rest !== '';
    if (restEchoed) out.push(rest);
  };
  if (fromFile) {
    trimTrailingBlanks();
    out.push('');
    const failure = firstFileParseFailure(shell, script.slice(0, linesAhead));
    if (failure !== null) {
      script.slice(0, failure.index + 1).forEach((line, index) => {
        const shown = index === failure.index ? echoedCommand(line, failure.output) : line;
        out.push(`${index === 0 ? 'RMAN> ' : `${index + 1}> `}${shown}`);
      });
      for (const entry of failure.output) {
        out.push(inFile(entry, failure.index + 1, options));
      }
      out.push('', ...(options.checkSyntaxOnly === true ? [''] : []), 'Recovery Manager complete.');
      return false;
    }
    shell.recordCommandFile?.(script);
    script.slice(0, linesAhead).forEach((line, index) => out.push(`${index === 0 ? 'RMAN> ' : `${index + 1}> `}${line}`));
    if (readAhead === null) out.push(`${script.length + 1}> `);
    if (options.checkSyntaxOnly === true) {
      out.push(CHECKSYNTAX_PASSED, '', 'Recovery Manager complete.');
      return false;
    }
  }
  const queue = options.asInclude ? [...script, END_OF_SCRIPT_FILE] : [...script];
  let exited = false;
  while (queue.length > 0) {
    const line = queue.shift() ?? '';
    const nested = !fromFile ? /^@@?\s*(\S+?);?$/.exec(line.trim()) : null;
    const nestedText = nested === null ? null : options.readScript(nested[1]);
    if (nestedText !== null) {
      trimTrailingBlanks();
      pushGap();
      out.push(`${shell.getPrompt()}${shell.echoesCommands ? line.trim() : ''}`);
      first = false;
      rightAfterInclude = true;
      includeDepth += 1;
      blankLines = 0;
      queue.unshift(...fileLines(nestedText), END_OF_SCRIPT_FILE);
      continue;
    }
    if (line === END_OF_SCRIPT_FILE) {
      trimTrailingBlanks();
      pushGap();
      out.push(`${shell.getPrompt()}**end-of-file**`);
      includeDepth -= 1;
      restEchoed = false;
      blankLines = 0;
      previousFailed = false;
      echoingAfterPrevious = shell.echoesCommands;
      continue;
    }
    const lineNumber = script.length - queue.length;
    if (fromFile && line.trim() === '') continue;
    const oneByOne = fromFile && lineNumber > linesAhead;
    const included = includeDepth > 0;
    const echoing = shell.echoesCommands || included;
    const continuation = previousSilent && shell.continuing?.() === true;
    const prompt = shell.getPrompt();
    const res = shell.processLine(line);
    const blank = !fromFile && line.trim() === '' && !continuation;
    let shown = [...res.output];
    const severalStatements = echoing && !fromFile && options.typedAtKeyboard !== true && (res.statements?.length ?? 0) > 0 && statementEnds(line)[0] !== undefined && line.slice(statementEnds(line)[0]) !== '';
    trimTrailingBlanks();
    if (oneByOne) {
      if (!continuation) out.push('');
      out.push(`${prompt}${line}`);
      shown = shown.map(entry => inFile(entry, lineNumber, options));
    } else if (fromFile) {
      if (closesWithABlank(out[out.length - 1])) out.push('');
      if (filePrinted || opensWithABlank(shown)) out.push('');
      filePrinted ||= shown.some(entry => entry !== '');
    } else if (continuation && !echoing && options.typedAtKeyboard !== true) out[out.length - 1] += prompt;
    else if (continuation) out.push(`${prompt}${(severalStatements ? line.slice(0, statementEnds(line)[0]) : line).trim()}`);
    else {
      for (let gap = rightAfterInclude || (blankLines > 0 && included) || (previousSilent && blankLines === 0 && !first) ? 0 : included ? (restEchoed ? 0 : 1) : gapAhead(); gap > 0; gap--) out.push('');
      rightAfterInclude = false;
      out.push(`${prompt}${options.typedAtKeyboard === true ? line.trim() : echoing ? echoedCommand(severalStatements ? line.slice(0, statementEnds(line)[0]) : line, res.output) : ''}`);
    }
    if (blank) {
      blankLines += 1;
      echoingAfterPrevious = shell.echoesCommands;
      first = false;
      yield;
      continue;
    }
    blankLines = 0;
    previousSilent = (!fromFile || lineNumber >= linesAhead) && (res.verbatim !== true || res.output.length === 0) && res.output.every(entry => entry === '');
    while (res.verbatim !== true && shown.length > 0 && shown[0] === '') shown = shown.slice(1);
    if (!fromFile && res.verbatim !== true && printsABlankFirst(shown)) shown = ['', ...shown];
    previousEndedItsLine = echoing && !fromFile && endsWithItsLine(line);
    if (previousEndedItsLine && shown.length > 0) shown = ['', ...shown];
    restEchoed = false;
    first = false;
    echoingAfterPrevious = shell.echoesCommands;
    previousConnected = /^CONNECT\b/i.test(line.trim()) && !res.output.includes(RMAN_ERRORS.RMAN_00571);
    misread = res.output.some(entry => rmanErrorCode(entry) === 558);
    previousFailed = res.output.some(entry => (fromFile ? entry.includes('ERROR MESSAGE STACK FOLLOWS') : rmanErrorCode(entry) === 558));
    const closingLine = res.exit && !fromFile ? shown.pop() : undefined;
    if (severalStatements) {
      const statements = res.statements ?? [];
      pushStatements(line, closingLine === undefined ? statements : [...statements.slice(0, -1), []]);
    } else for (const text of shown) out.push(text);
    if (res.verbatim === true && !severalStatements && shown.length > 0) verbatimEnd = out.length;
    if (closingLine !== undefined) {
      const printed = shown.length > 0 && !severalStatements;
      if (printed) trimTrailingBlanks();
      out.push(...(printed ? ['', ''] : ['']), closingLine);
    }
    if (res.exit) { exited = true; break; }
    if (fromFile && previousFailed) break;
    yield;
  }
  const lastPrompt = shell.getPrompt();
  const unfinished = !exited && options.closing && !fromFile ? shell.endOfInput?.() ?? null : null;
  if (unfinished !== null) {
    trimTrailingBlanks();
    if (previousSilent) out[out.length - 1] += lastPrompt;
    else out.push('', lastPrompt);
    out.push(...unfinished, '', '', 'Recovery Manager complete.');
    return false;
  }
  if (!exited && options.closing && !fromFile && shell.continuing?.() === true) {
    trimTrailingBlanks();
    if (shell.echoesCommands) out.push(lastPrompt);
    else out[out.length - 1] += lastPrompt;
    out.push('', 'Recovery Manager complete.');
    return false;
  }
  if (!exited && options.closing) {
    trimTrailingBlanks();
    if (readAhead !== null && !previousFailed) out.push('', 'RMAN> ', '');
    else if (readAhead !== null) out.push('', ...(misread ? [''] : []));
    else if (fromFile) out.push('', ...(closesWithABlank(out[out.length - 1]) ? [''] : []));
    else {
      pushGap();
      out.push('RMAN> ', '');
    }
    out.push('Recovery Manager complete.');
  }
  return exited;
}
