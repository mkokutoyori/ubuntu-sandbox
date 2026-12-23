export interface CronCommandLine {
  readonly command: string;
  readonly input: string;
}

export function splitCronCommand(text: string): CronCommandLine {
  let command = '';
  let escaped = false;
  for (let index = 0; index < text.length; index++) {
    const ch = text[index];
    if (!escaped && ch === '%') return { command, input: cronStandardInput(text.slice(index + 1)) };
    if (escaped && (ch === '%' || ch === '\\')) command = command.slice(0, -1);
    command += ch;
    escaped = !escaped && ch === '\\';
  }
  return { command, input: '' };
}

function cronStandardInput(tail: string): string {
  let input = '';
  let escaped = false;
  for (const read of tail) {
    let ch = read;
    if (escaped) {
      if (ch !== '%') input += '\\';
    } else if (ch === '%') {
      ch = '\n';
    }
    escaped = ch === '\\';
    if (!escaped) input += ch;
  }
  if (escaped) input += '\\';
  return input === '' || input.endsWith('\n') ? input : `${input}\n`;
}
