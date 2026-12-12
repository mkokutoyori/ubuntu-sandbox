import { echoGap, echoedCommand } from './batchEcho';

export interface TranscriptShell {
  readonly echoesCommands: boolean;
  getPrompt(): string;
  processLine(line: string): { readonly output: string[]; readonly exit: boolean };
}

export interface TranscriptOptions {
  readonly fromFile: boolean;
  readonly asInclude: boolean;
  readonly closing: boolean;
  readonly readScript: (path: string) => string | null;
}

const END_OF_SCRIPT_FILE = '\u0000end-of-file';

export function scriptLines(text: string): string[] {
  return text.split(/\r?\n/).map(line => line.trimEnd()).filter(line => line.trim() !== '');
}

export function* scriptTranscript(shell: TranscriptShell, script: readonly string[], out: string[], options: TranscriptOptions): Generator<void, boolean> {
  const { fromFile } = options;
  let previousFailed = false;
  let first = true;
  let echoingAfterPrevious = true;
  let rightAfterInclude = options.asInclude;
  let includeDepth = options.asInclude ? 1 : 0;
  const trimTrailingBlanks = (): void => { while (out.length > 0 && out[out.length - 1] === '') out.pop(); };
  const pushGap = (): void => { for (let gap = echoGap(previousFailed, first, echoingAfterPrevious); gap > 0; gap--) out.push(''); };
  if (fromFile) {
    trimTrailingBlanks();
    out.push('');
    script.forEach((line, index) => out.push(`${index === 0 ? 'RMAN> ' : `${index + 1}> `}${line}`));
    out.push(`${script.length + 1}> `);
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
      queue.unshift(...scriptLines(nestedText), END_OF_SCRIPT_FILE);
      continue;
    }
    if (line === END_OF_SCRIPT_FILE) {
      trimTrailingBlanks();
      pushGap();
      out.push(`${shell.getPrompt()}**end-of-file**`);
      includeDepth -= 1;
      previousFailed = false;
      echoingAfterPrevious = shell.echoesCommands;
      continue;
    }
    const included = includeDepth > 0;
    const echoing = shell.echoesCommands || included;
    const prompt = shell.getPrompt();
    const res = shell.processLine(line);
    let shown = res.output;
    trimTrailingBlanks();
    if (fromFile) out.push('');
    else {
      for (let gap = rightAfterInclude ? 0 : included ? 1 : echoGap(previousFailed, first, echoingAfterPrevious); gap > 0; gap--) out.push('');
      rightAfterInclude = false;
      out.push(`${prompt}${echoing ? echoedCommand(line, res.output) : ''}`);
    }
    while (shown.length > 0 && shown[0] === '') shown = shown.slice(1);
    if (res.exit && !fromFile) out.push('');
    first = false;
    echoingAfterPrevious = shell.echoesCommands;
    previousFailed = res.output.some(entry => entry.includes('ERROR MESSAGE STACK FOLLOWS'));
    for (const text of shown) out.push(text);
    if (res.exit) { exited = true; break; }
    yield;
  }
  if (!exited && options.closing) {
    trimTrailingBlanks();
    if (fromFile) out.push('');
    else {
      pushGap();
      out.push('RMAN> ', '');
    }
    out.push('Recovery Manager complete.');
  }
  return exited;
}
