import { echoedCommand } from './batchEcho';
import { closingBraceAt, withoutBlockOpening } from './blockBody';
import { RMAN_ERRORS, closesWithABlank, opensWithABlank, rmanErrorCode, rmanMessage } from './RmanMessages';
import { INCLUDE_COMMAND, fileLines, type TranscriptShell } from './scriptTranscript';
import { isQuery } from './sqlStatement';
import { opensABlock, RmanStatementReader } from './statementReader';

export interface ReadFailure {
  readonly line: number;
  readonly column: number | null;
  readonly output: readonly string[];
}

export interface CommandFileShell extends TranscriptShell {
  readFailureOf(lines: readonly string[]): ReadFailure | null;
  recordCommandFile?(lines: readonly string[], readToTheEnd: boolean): void;
  recordRefusedFile?(lines: readonly string[], output: readonly string[]): void;
  recordEndOfFile?(blanks: number): void;
}

export interface CommandFileOptions {
  readonly fileName: string;
  readonly checkSyntaxOnly: boolean;
  readonly readScript: (path: string) => string | null;
}

interface FileLine {
  readonly shown: string;
  readonly run: string;
  readonly number: number;
  readonly file: string;
  readonly boundary?: 'include' | 'end-of-file';
}

const CHECKSYNTAX_PASSED = 'The cmdfile has no syntax errors';
const END_OF_FILE = '**end-of-file**';
const COMPLETE = 'Recovery Manager complete.';
const LEAVING = /^\s*(?:EXIT|QUIT)\s*;?\s*$/i;

const promptOf = (index: number): string => (index === 0 ? 'RMAN> ' : `${index + 1}> `);

function shownLine(line: string): string {
  return /^\s*(?:CONNECT|ALLOCATE)\b/i.test(line) ? `${/^\s*/.exec(line)?.[0] ?? ''}${echoedCommand(line, [])}` : line;
}

function expandedLines(script: readonly string[], file: string, readScript: CommandFileOptions['readScript']): FileLine[] {
  return script.flatMap((line, index): FileLine[] => {
    const own = { shown: shownLine(line), run: line, number: index + 1, file };
    const included = INCLUDE_COMMAND.exec(line.trim())?.[1];
    const text = included === undefined ? null : readScript(included);
    if (included === undefined || text === null) return [own];
    return [{ ...own, run: '', boundary: 'include' }, ...expandedLines(fileLines(text), included, readScript), { ...own, shown: END_OF_FILE, run: '', boundary: 'end-of-file' }];
  });
}

const typedText = (line: FileLine): string => (line.boundary === 'end-of-file' ? '' : line.shown);

const holdsAQuery = (body: string): boolean => withoutBlockOpening(body).split(';').some(isQuery);

function untilExit(lines: readonly FileLine[]): FileLine[] {
  let inBlock = false;
  for (const [index, { run }] of lines.entries()) {
    if (!inBlock && LEAVING.test(run)) return lines.slice(0, index + 1);
    inBlock = (inBlock || opensABlock(run)) && closingBraceAt(run) < 0;
  }
  return [...lines];
}

function statementLength(lines: readonly FileLine[], stopsAt: (completed: readonly string[], line: FileLine) => boolean): number | null {
  const reader = new RmanStatementReader();
  let block: string[] | null = null;
  for (const [index, line] of lines.entries()) {
    if (block !== null || opensABlock(line.run)) {
      block = [...(block ?? []), line.run];
      if (closingBraceAt(line.run) < 0) continue;
      const body = block.join('\n');
      block = null;
      if (stopsAt([body], line)) return index + 1;
      continue;
    }
    const completed = reader.read(line.run).map(unit => (unit.kind === 'line' ? unit.text : unit.statement.text));
    if (!reader.pending && stopsAt(completed, line)) return index + 1;
  }
  return null;
}

const runsAQuery = (completed: readonly string[]): boolean => completed.some(text => isQuery(text) || (opensABlock(text) && holdsAQuery(text)));

export function* commandFileTranscript(shell: CommandFileShell, script: readonly string[], out: string[], options: CommandFileOptions): Generator<void, void> {
  let rest = untilExit(expandedLines(script, options.fileName, options.readScript));
  let verbatimEnd = 0;
  const leaves = LEAVING.test(rest.at(-1)?.run ?? '');
  const trimTrailingBlanks = (): void => { while (out.length > verbatimEnd && out[out.length - 1] === '') out.pop(); };
  const leadingBlanks = (lines: readonly FileLine[]): number => Math.max(0, lines.findIndex(line => line.shown.trim() !== ''));
  const promptAt = (lines: readonly FileLine[], index: number): string => promptOf(Math.max(0, index - leadingBlanks(lines)));
  const echo = (lines: readonly FileLine[], count = lines.length): void => {
    lines.slice(0, count).forEach((line, index) => out.push(`${promptAt(lines, index)}${line.shown}`));
  };
  trimTrailingBlanks();
  out.push('');
  const queried = statementLength(rest, runsAQuery);
  let batchLength = queried ?? rest.length;
  while (rest.length > 0) {
    const batch = rest.slice(0, batchLength);
    rest = rest.slice(batchLength);
    const failure = shell.readFailureOf(batch.map(line => line.run));
    const readToTheEnd = queried === null && !leaves;
    if (failure !== null) {
      const refused = batch[failure.line - 1];
      const read = Math.min(failure.line - 1, batch.length);
      const refusedLine = refused === undefined ? '' : echoedUpTo(refused.shown, failure);
      const shown = failure.output.map(entry => (refused === undefined || failure.column === null ? entry : located(entry, failure, refused)));
      echo(batch, read);
      out.push(`${promptAt(batch, read)}${refusedLine}`, ...shown, '', '', COMPLETE);
      shell.recordRefusedFile?.([...batch.slice(0, read).map(typedText), refusedLine], shown);
      shell.recordEndOfFile?.(3);
      return;
    }
    if (batch.length === 1 && batch[0].boundary !== undefined) {
      echo(batch);
      out.push('');
    } else if (batch.every(line => line.shown.trim() === '')) echo(batch);
    else {
      echo(batch);
      if (readToTheEnd) out.push(promptAt(batch, batch.length));
      shell.recordCommandFile?.(batch.map(typedText), readToTheEnd);
      if (options.checkSyntaxOnly) out.push(CHECKSYNTAX_PASSED);
      else if ((yield* runBatch(batch)) === 'failed') {
        out.push('', COMPLETE);
        shell.recordEndOfFile?.(2);
        return;
      }
      trimTrailingBlanks();
      out.push('', ...(closesWithABlank(out[out.length - 1]) ? [''] : []));
    }
    batchLength = statementLength(rest, () => true) ?? rest.length;
  }
  const promptedAgain = script.length === 0 || (queried !== null && !leaves);
  if (promptedAgain) out.push('RMAN> ', '');
  shell.recordEndOfFile?.(promptedAgain ? 4 : 2);
  out.push(COMPLETE);

  function* runBatch(batch: readonly FileLine[]): Generator<void, 'done' | 'failed'> {
    let printed = false;
    for (const line of batch) {
      if (line.run.trim() === '' && shell.continuing?.() !== true) continue;
      const result = shell.processLine(line.run);
      let shown = [...result.output];
      while (result.verbatim !== true && shown.length > 0 && shown[0] === '') shown = shown.slice(1);
      if (LEAVING.test(line.run)) shown = [];
      trimTrailingBlanks();
      if (shown.length > 0) {
        if (printed && closesWithABlank(out[out.length - 1])) out.push('');
        if (printed || opensWithABlank(shown)) out.push('');
        printed = true;
        out.push(...shown.map(entry => located(entry, { line: 1, column: null, output: [] }, line)));
        if (result.verbatim === true) verbatimEnd = out.length;
      }
      if (shown.includes(RMAN_ERRORS.RMAN_00571)) return 'failed';
      if (result.exit) break;
      yield;
    }
    const unfinished = shell.endOfInput?.() ?? null;
    if (unfinished === null) return 'done';
    out.push(...unfinished, '');
    return 'failed';
  }
}

const STANDARD_INPUT = 'standard input';
const STANDARD_INPUT_POSITION = new RegExp(`^${rmanMessage(RMAN_ERRORS.RMAN_01007_AT, '\\d+', '(\\d+)')}$`);
const ERROR_POSITION_CODE = rmanErrorCode(RMAN_ERRORS.RMAN_01007_AT);

function echoedUpTo(line: string, failure: ReadFailure): string {
  if (failure.column === null) return line;
  const lead = /^\s*/.exec(line)?.[0] ?? '';
  const position = rmanMessage(RMAN_ERRORS.RMAN_01007_AT, 1, Math.max(1, failure.column - lead.length));
  return `${lead}${echoedCommand(line, failure.output.map(entry => (rmanErrorCode(entry) === ERROR_POSITION_CODE ? position : entry)))}`;
}

function located(entry: string, failure: ReadFailure, line: FileLine): string {
  const position = STANDARD_INPUT_POSITION.exec(entry);
  return position === null ? entry : rmanMessage(RMAN_ERRORS.RMAN_01007_AT, line.number, failure.column ?? position[1]).replace(STANDARD_INPUT, line.file);
}
