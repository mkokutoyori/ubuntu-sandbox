import { fileTextToBytes } from '@/crypto/encoding';
import { encodeBase64Filter } from '@/network/crypto/openssl/Base64Filter';
import { headerName, headerText } from '../MailContent';
import { parseAddressList, printableAddresses, unionOf } from './MailAddress';

const ADDRESS_FIELDS: ReadonlySet<string> = new Set(['to', 'cc', 'bcc']);
const BASE64_LINE = 76;

export interface MailAttachment {
  readonly text: string;
  readonly name: string | null;
  readonly fileName: string | null;
  readonly contentType: string;
  readonly encoding: string;
  readonly inline: boolean;
}

export interface MultipartFacts {
  readonly boundary: string;
  readonly subtype: 'mixed' | 'alternative';
  contentId(part: number): string;
}

const escaped = (text: string): string => text.replace(/[\\"]/g, '\\$&');

function encoded(text: string, encoding: string): string {
  if (encoding !== 'base64') return text;
  const letters = encodeBase64Filter(fileTextToBytes(text), true).trimEnd();
  return (letters.match(new RegExp(`.{1,${BASE64_LINE}}`, 'g')) ?? []).join('\n');
}

export class MailLetter {
  private fields: string[] = [];
  body = '';

  constructor(private readonly mailDomain: string) {}

  value(name: string): string | null {
    const found = this.fields.find((field) => headerName(field) === name.toLowerCase());
    return found === undefined ? null : headerText(found);
  }

  replace(name: string, value: string | null): void {
    if (value === null || value === '') return;
    const at = this.fields.findIndex((field) => headerName(field) === name.toLowerCase());
    if (at < 0) this.fields.push(`${name}: ${value}`);
    else this.fields[at] = `${name}: ${value}`;
  }

  append(name: string, value: string): void { this.fields.push(`${name}: ${value}`); }

  merge(name: string, value: string): void {
    const known = this.value(name);
    if (known === null) this.replace(name, value);
    else this.replace(name, this.printable(`${known},${value}`));
  }

  private printable(list: string): string { return printableAddresses(unionOf(parseAddressList(list), this.mailDomain), this.mailDomain); }

  expandAliases(expand: (name: string) => string | null): void {
    this.fields = this.fields.map((field) => {
      if (!ADDRESS_FIELDS.has(headerName(field))) return field;
      const addresses = parseAddressList(headerText(field)).flatMap((address) => {
        const expansion = address.domain === null ? expand(address.localPart) : null;
        return expansion === null ? [address] : parseAddressList(expansion);
      });
      return `${field.slice(0, field.indexOf(':'))}: ${printableAddresses(unionOf(addresses, this.mailDomain), this.mailDomain)}`;
    });
  }

  hasRecipient(): boolean { return [...ADDRESS_FIELDS].some((name) => this.value(name) !== null); }

  headerText(): string { return this.fields.map((field) => `${field}\n`).join(''); }

  text(): string { return `${this.headerText()}\n${this.body}`; }

  attach(attachments: readonly MailAttachment[], facts: MultipartFacts): void {
    if (attachments.length === 0) return;
    const parts = attachments.map((attachment, index) => {
      const name = attachment.name ?? attachment.fileName;
      return [
        `Content-Type: ${attachment.contentType}${name === null ? '' : `; name="${escaped(name)}"`}`,
        `Content-Disposition: ${attachment.inline ? 'inline' : `attachment${attachment.fileName === null ? '' : `; filename="${escaped(attachment.fileName)}"`}`}`,
        `Content-Transfer-Encoding: ${attachment.encoding}`,
        `Content-ID: ${facts.contentId(index)}`,
        '', encoded(attachment.text, attachment.encoding),
      ].join('\n');
    });
    if (parts.length === 1) {
      const [first] = attachments;
      this.fields = ['MIME-Version: 1.0', `Content-Type: ${first.contentType}`, `Content-Transfer-Encoding: ${first.encoding}`, ...this.fields];
      this.body = `${encoded(first.text, first.encoding)}\n`;
      return;
    }
    this.fields = ['MIME-Version: 1.0', `Content-Type: multipart/${facts.subtype}; boundary="${facts.boundary}"`, ...this.fields];
    this.body = `${parts.map((part) => `--${facts.boundary}\n${part}\n`).join('')}--${facts.boundary}--\n`;
  }
}
