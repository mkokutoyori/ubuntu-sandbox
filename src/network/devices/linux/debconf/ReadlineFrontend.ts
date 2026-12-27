import type { Question } from '../apparmor/utils/PromptDialog';

export type DebconfDialogue<T> = Generator<Question, T, string>;

const NONE_OF_THE_ABOVE = 'none of the above';

export const DIALOG_FALLBACK = [
  'debconf: unable to initialize frontend: Dialog',
  'debconf: (No usable dialog-like program is installed, so the dialog based frontend cannot be used. at /usr/share/perl5/Debconf/FrontEnd/Dialog.pm line 78.)',
  'debconf: falling back to frontend: Readline',
  '',
].join('\n');

function numberedColumns(choices: readonly string[], width: number): string[] {
  const cell = (index: number): number => 2 + String(choices.length).length + 2 + choices[index].length;
  const shortest = Math.min(...choices.map((choice) => choice.length));
  let columns = Math.min(Math.floor(width / (2 + String(choices.length).length + 2 + shortest)), choices.length);
  let rows = choices.length;
  for (; columns > 0; columns--) {
    rows = Math.ceil(choices.length / columns);
    if (Math.ceil(choices.length / rows) < columns) continue;
    const widths: number[] = [];
    choices.forEach((_, index) => {
      const column = Math.floor(index / rows);
      widths[column] = Math.max(widths[column] ?? 0, cell(index));
    });
    if (widths.reduce((total, one) => total + one, 0) <= width) break;
  }
  const lines: string[] = Array.from({ length: rows }, () => '');
  choices.forEach((choice, index) => {
    const row = index % rows;
    if (row === 0 && index > 0) {
      const widest = Math.max(...lines.map((line) => line.length));
      lines.forEach((line, at) => { lines[at] = line.padEnd(widest); });
    }
    lines[row] += `  ${index + 1}. ${choice}`;
  });
  return lines.map((line) => line.trimEnd());
}

function expandAbbreviation(input: string, choices: readonly string[]): string {
  if (/^[0-9]+$/.test(input) && Number(input) > 0 && Number(input) <= choices.length) return choices[Number(input) - 1];
  for (const same of [(text: string): string => text, (text: string): string => text.toLowerCase()]) {
    const exact = choices.find((choice) => same(choice) === same(input));
    if (exact !== undefined) return exact;
    const starting = choices.filter((choice) => same(choice).startsWith(same(input)));
    if (starting.length > 0) return starting.length === 1 ? starting[0] : '';
  }
  return '';
}

function expandRange(item: string): string[] {
  const range = /^(\d+)-(\d+)$/.exec(item);
  if (range === null) return [item];
  const [from, to] = [Number(range[1]), Number(range[2])];
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, at) => String(from + at));
}

export class ReadlineFrontend {
  constructor(private readonly print: (text: string) => void, private readonly width: number) {}

  private heading(title: string): string { return `${title}\n${'-'.repeat(title.length)}\n\n`; }

  *note(title: string, description: string, extended: string): DebconfDialogue<void> {
    this.print(`${this.heading(title)}${description}\n\n${extended}\n\n`);
  }

  *multiselect(title: string, description: string, choices: readonly string[], selected: readonly string[]): DebconfDialogue<readonly string[]> {
    const offered = selected.length > 0 ? [...choices, NONE_OF_THE_ABOVE] : choices;
    this.print(`${this.heading(title)}\n${numberedColumns(offered, this.width).join('\n')}\n\n(Enter the items or ranges you want to select, separated by spaces.)\n\n`);
    for (;;) {
      const typed = yield { kind: 'line', prompt: `${description} `, initial: '' };
      this.print('\n');
      const chosen = typed.split(/[\t ,]+/).filter((item, at) => at > 0 || item !== '').flatMap(expandRange).map((item) => expandAbbreviation(item, offered));
      if (chosen.includes('') || (chosen.length > 1 && chosen.includes(NONE_OF_THE_ABOVE))) continue;
      this.print('\n');
      return choices.filter((choice) => chosen.includes(choice));
    }
  }
}
