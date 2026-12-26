import { binaryStringToBytes, bytesToBinaryString, bytesToFileText, wireStringOfFileText } from '@/crypto/encoding';

export interface MaildropSubmission {
  readonly sender: string;
  readonly fullName: string;
  readonly recipients: readonly string[];
  readonly lines: readonly string[];
}

const RECORD = { time: 'T', fullName: 'F', sender: 'S', recipient: 'R', attribute: 'A', message: 'M', line: 'N', extracted: 'X', end: 'E' } as const;

function lengthPrefix(length: number): string {
  let written = '';
  let rest = length;
  do {
    const low = rest & 0x7f;
    rest >>>= 7;
    written += String.fromCharCode(rest > 0 ? low | 0x80 : low);
  } while (rest > 0);
  return written;
}

function record(type: string, text: string): string {
  const data = bytesToBinaryString(new TextEncoder().encode(text));
  return `${type}${lengthPrefix(data.length)}${data}`;
}

export function writeMaildropFile(submission: MaildropSubmission, atMs: number): string {
  const { time, fullName, sender, recipient, attribute, message, line, extracted, end } = RECORD;
  const wire = [
    record(time, `${Math.floor(atMs / 1000)} ${Math.floor((atMs % 1000) * 1000)}`),
    record(attribute, 'rewrite_context=local'),
    ...(submission.fullName === '' ? [] : [record(fullName, submission.fullName)]),
    record(sender, submission.sender),
    ...submission.recipients.map((address) => record(recipient, address)),
    record(message, ''),
    ...submission.lines.map((text) => record(line, text)),
    record(extracted, ''), record(end, ''),
  ].join('');
  return bytesToFileText(binaryStringToBytes(wire));
}

export function readMaildropFile(fileText: string): MaildropSubmission | null {
  const wire = wireStringOfFileText(fileText);
  const decoder = new TextDecoder();
  const recipients: string[] = [];
  const lines: string[] = [];
  let sender: string | null = null;
  let fullName = '';
  let at = 0;
  while (at < wire.length) {
    const type = wire[at++];
    let length = 0;
    for (let shift = 0; ; shift += 7) {
      if (at >= wire.length || shift > 28) return null;
      const octet = wire.charCodeAt(at++);
      length |= (octet & 0x7f) << shift;
      if ((octet & 0x80) === 0) break;
    }
    if (at + length > wire.length) return null;
    const text = decoder.decode(binaryStringToBytes(wire.slice(at, at + length)));
    at += length;
    if (type === RECORD.end) return sender === null ? null : { sender, fullName, recipients, lines };
    if (type === RECORD.sender) sender = text;
    else if (type === RECORD.fullName) fullName = text;
    else if (type === RECORD.recipient) recipients.push(text);
    else if (type === RECORD.line) lines.push(text);
  }
  return null;
}
