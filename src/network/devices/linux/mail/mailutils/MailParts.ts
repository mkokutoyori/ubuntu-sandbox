import { bytesToFileText } from '@/crypto/encoding';
import { decodeBase64Filter } from '@/network/crypto/openssl/Base64Filter';
import { headerName, headerText, readMailContent, type MailContent } from '../MailContent';

export interface MailPart {
  readonly path: string;
  readonly type: string;
  readonly encoding: string;
  readonly content: MailContent;
}

const fieldOf = ({ headers }: MailContent, name: string): string | null => {
  const found = headers.find((header) => headerName(header) === name);
  return found === undefined ? null : headerText(found).replace(/\n[ \t]*/g, ' ');
};

function enclosedParts(body: readonly string[], boundary: string): string[][] {
  const parts: string[][] = [];
  let current: string[] | null = null;
  for (const line of body) {
    const delimiter = line.trimEnd();
    if (delimiter === `--${boundary}` || delimiter === `--${boundary}--`) {
      if (current !== null) parts.push(current[current.length - 1] === '' ? current.slice(0, -1) : current);
      current = delimiter.endsWith('--') && delimiter.length > boundary.length + 2 ? null : [];
      if (current === null) break;
    } else current?.push(line);
  }
  return parts;
}

export function partsOf(content: MailContent, path: string): MailPart[] {
  const type = fieldOf(content, 'content-type') ?? 'text/plain';
  const boundary = /^multipart\//i.test(type) ? /;\s*boundary=(?:"([^"]*)"|([^\s;]+))/i.exec(type) : null;
  if (boundary !== null) {
    return enclosedParts(content.body, boundary[1] ?? boundary[2]).flatMap((lines, index) => partsOf(readMailContent(lines), `${path}.${index + 1}`));
  }
  if (/^message\/rfc822/i.test(type)) return partsOf(readMailContent(content.body), path);
  return [{ path, type, encoding: fieldOf(content, 'content-transfer-encoding') ?? '7bit', content }];
}

export const partText = ({ content }: MailPart): string => `${content.headers.map((header) => `${header}\n`).join('')}\n${content.body.map((line) => `${line}\n`).join('')}`;

function decodeQuotedPrintable(text: string): string {
  return text.replace(/[ \t]*=\n/g, '').replace(/(?:=[0-9A-F]{2})+/gi, (run) =>
    bytesToFileText(Uint8Array.from(run.slice(1).split('='), (pair) => parseInt(pair, 16))));
}

export function decodedBody({ content, encoding }: MailPart): string {
  const text = content.body.map((line) => `${line}\n`).join('');
  if (/^base64$/i.test(encoding)) return bytesToFileText(decodeBase64Filter(new TextEncoder().encode(text), false));
  return /^quoted-printable$/i.test(encoding) ? decodeQuotedPrintable(text) : text;
}
