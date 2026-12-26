const HEADER_LINE = /^[!-9;-~]+[ \t]*:/;

export interface MailContent {
  readonly headers: readonly string[];
  readonly body: readonly string[];
}

export function readMailContent(lines: readonly string[]): MailContent {
  const headers: string[] = [];
  let at = 0;
  for (; at < lines.length; at++) {
    if (/^[ \t]/.test(lines[at]) && headers.length > 0) headers[headers.length - 1] += `\n${lines[at]}`;
    else if (HEADER_LINE.test(lines[at])) headers.push(lines[at]);
    else break;
  }
  return { headers, body: lines[at] === '' ? lines.slice(at + 1) : lines.slice(at) };
}

export function headerName(header: string): string {
  return header.slice(0, header.indexOf(':')).trim().toLowerCase();
}

export function headerText(header: string): string {
  return header.slice(header.indexOf(':') + 1).trim();
}

export function hasHeader(content: MailContent, name: string): boolean {
  return content.headers.some((header) => headerName(header) === name.toLowerCase());
}

export function addressesOf(list: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quoted = false;
  let depth = 0;
  for (const character of list) {
    if (character === '"') quoted = !quoted;
    if (!quoted && character === '(') depth++;
    if (depth === 0 && !quoted && (character === ',' || character === ';')) {
      parts.push(current);
      current = '';
    } else if (depth === 0) current += character;
    if (!quoted && character === ')' && depth > 0) depth--;
  }
  parts.push(current);
  return parts.map((part) => (/<([^>]*)>/.exec(part)?.[1] ?? part).trim()).filter((address) => address !== '');
}
