import type { ManualPage } from './ManualPages';

const MARGIN = 2;
const INDENT = 7;

function spread(left: string, center: string, right: string, width: number): string {
  const start = Math.max(left.length + 1, Math.ceil((width - center.length) / 2));
  const middle = `${left.padEnd(start)}${center}`;
  return `${middle}${' '.repeat(Math.max(1, width - middle.length - right.length))}${right}`;
}

function filled(text: string, width: number, indent: number, hanging = indent): string[] {
  const lines: string[] = [];
  let line = '';
  const room = (): number => width - (lines.length === 0 ? indent : hanging);
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line !== '' && line.length + 1 + word.length > room()) {
      lines.push(' '.repeat(lines.length === 0 ? indent : hanging) + line);
      line = word;
    } else line = line === '' ? word : `${line} ${word}`;
  }
  if (line !== '') lines.push(' '.repeat(lines.length === 0 ? indent : hanging) + line);
  return lines;
}

export function renderManual(page: ManualPage, body: string | null, columns: number): string {
  const width = Math.max(40, columns - MARGIN);
  const title = `${page.name.toUpperCase()}(${page.section})`;
  const lines = [spread(title, page.manual, title, width), '', 'NAME', ...filled(`${page.name} - ${page.description}`, width, INDENT), ''];
  if (page.synopsis.length > 0) {
    lines.push('SYNOPSIS');
    for (const synopsis of page.synopsis) lines.push(...filled(synopsis, width, INDENT, INDENT + synopsis.split(' ')[0].length + 1));
    lines.push('');
  }
  if (body !== null && body.trim() !== '') lines.push(...body.replace(/\n+$/, '').split('\n'), '');
  lines.push(spread(page.source, page.date, title, width));
  return lines.join('\n');
}
