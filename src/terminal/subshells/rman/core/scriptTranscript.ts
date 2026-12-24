import { echoGap, echoedCommand, echoedStatement } from './batchEcho';
import { RMAN_ERRORS, RMAN_NO_RESPONSE, closesWithABlank, rmanErrorCode, printsABlankFirst } from './RmanMessages';
import { statementEnds } from './statementReader';
import { endsWithItsLine } from './sqlStatement';

export interface TranscriptShell {
  readonly echoesCommands: boolean;
  getPrompt(): string;
  processLine(line: string): { readonly output: string[]; readonly exit: boolean; readonly statements?: readonly string[][]; readonly verbatim?: boolean };
  continuing?(): boolean;
  endOfInput?(): string[] | null;
  readonly awaitsConfirmation?: boolean;
  includeOpened?(line: string): void;
  includeClosed?(): void;
}

export interface TranscriptOptions {
  readonly asInclude: boolean;
  readonly closing: boolean;
  readonly typedAtKeyboard?: boolean;
  readonly readScript: (path: string) => string | null;
}

export const INCLUDE_COMMAND = /^@@?\s*(\S+?);?$/;
const END_OF_SCRIPT_FILE = '\u0000end-of-file';

export function scriptLines(text: string): string[] {
  return text.split(/\r?\n/).map(line => line.trimEnd()).filter(line => line.trim() !== '');
}

export function fileLines(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export function* scriptTranscript(shell: TranscriptShell, script: readonly string[], out: string[], options: TranscriptOptions): Generator<void, boolean> {
  let previousFailed = false;
  let previousConnected = false;
  let previousEndedItsLine = false;
  let first = true;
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
  const pushGap = (): void => {
    const closing = closingBlanks();
    for (let gap = gapAhead() + closing; gap > 0; gap--) out.push('');
  };
  const closingBlanks = (): number => (closesWithABlank(out[out.length - 1]) ? 1 : 0);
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
  const queue = options.asInclude ? [...script, END_OF_SCRIPT_FILE] : [...script];
  let exited = false;
  while (queue.length > 0) {
    const line = queue.shift() ?? '';
    const nested = INCLUDE_COMMAND.exec(line.trim());
    const nestedText = nested === null ? null : options.readScript(nested[1]);
    if (nestedText !== null) {
      trimTrailingBlanks();
      pushGap();
      out.push(`${shell.getPrompt()}${shell.echoesCommands ? line.trim() : ''}`);
      first = false;
      rightAfterInclude = true;
      includeDepth += 1;
      blankLines = 0;
      shell.includeOpened?.(line.trim());
      queue.unshift(...fileLines(nestedText), END_OF_SCRIPT_FILE);
      continue;
    }
    if (line === END_OF_SCRIPT_FILE) {
      trimTrailingBlanks();
      pushGap();
      out.push(`${shell.getPrompt()}**end-of-file**`);
      includeDepth -= 1;
      shell.includeClosed?.();
      restEchoed = false;
      blankLines = 0;
      previousFailed = false;
      echoingAfterPrevious = shell.echoesCommands;
      continue;
    }
    const included = includeDepth > 0;
    const echoing = shell.echoesCommands || included;
    const continuation = previousSilent && shell.continuing?.() === true;
    const prompt = shell.getPrompt();
    const answering = shell.awaitsConfirmation === true;
    const res = shell.processLine(line);
    const blank = line.trim() === '' && !continuation;
    let shown = [...res.output];
    const severalStatements = echoing && options.typedAtKeyboard !== true && (res.statements?.length ?? 0) > 0 && statementEnds(line)[0] !== undefined && line.slice(statementEnds(line)[0]) !== '';
    trimTrailingBlanks();
    if (continuation && !echoing && options.typedAtKeyboard !== true) out[out.length - 1] += prompt;
    else if (continuation) out.push(`${prompt}${(severalStatements ? line.slice(0, statementEnds(line)[0]) : line).trimEnd()}`);
    else {
      for (let gap = rightAfterInclude || (blankLines > 0 && included) || (previousSilent && blankLines === 0 && !first) ? 0 : (included ? (restEchoed ? 0 : 1) : gapAhead()) + closingBlanks(); gap > 0; gap--) out.push('');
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
    previousSilent = (res.verbatim !== true || res.output.length === 0) && res.output.every(entry => entry === '');
    while (res.verbatim !== true && shown.length > 0 && shown[0] === '') shown = shown.slice(1);
    if (res.verbatim !== true && printsABlankFirst(shown)) shown = ['', ...shown];
    previousEndedItsLine = (echoing || shell.echoesCommands) && endsWithItsLine(line);
    if (previousEndedItsLine && echoing && shown.length > 0) shown = ['', ...shown];
    restEchoed = false;
    first = false;
    echoingAfterPrevious = shell.echoesCommands;
    previousConnected = /^CONNECT\b/i.test(line.trim()) && !res.output.includes(RMAN_ERRORS.RMAN_00571);
    previousFailed = res.output.some(entry => rmanErrorCode(entry) === 558);
    if (answering && shell.awaitsConfirmation === true && !echoing && shown.length > 0) out[out.length - 1] += shown.shift();
    const closingLine = res.exit ? shown.pop() : undefined;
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
    yield;
  }
  const lastPrompt = shell.getPrompt();
  const unfinished = !exited && options.closing ? shell.endOfInput?.() ?? null : null;
  if (unfinished !== null) {
    trimTrailingBlanks();
    if (previousSilent) out[out.length - 1] += lastPrompt;
    else out.push('', lastPrompt);
    out.push(...unfinished, '', '', 'Recovery Manager complete.');
    return false;
  }
  if (!exited && options.closing && shell.continuing?.() === true) {
    trimTrailingBlanks();
    if (shell.echoesCommands) out.push(lastPrompt);
    else out[out.length - 1] += lastPrompt;
    out.push('', 'Recovery Manager complete.');
    return false;
  }
  if (!exited && options.closing) {
    trimTrailingBlanks();
    pushGap();
    if (shell.awaitsConfirmation === true) out.push(lastPrompt, RMAN_NO_RESPONSE, '');
    out.push('RMAN> ', '');
    out.push('Recovery Manager complete.');
  }
  return exited;
}
