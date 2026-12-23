import type { IEventBus } from '@/events/EventBus';
import { formatCtime } from '@/network/devices/linux/time/ctime';
import { parseAliasesFile, expandAlias } from '@/network/devices/linux/nss/aliasesFile';

export interface MboxEntry {
  readonly envelopeFrom: string;
  readonly receivedAt: number;
  readonly rawMessage: string;
  readonly zone?: string;
  readonly originalRecipient?: string;
  readonly deliveredTo?: string;
}

export interface MailDropFileSystem {
  exists(path: string): boolean;
  readFile(path: string): string | null;
  writeFile(path: string, content: string, uid: number, gid: number, umask: number, append?: boolean): boolean;
  chown(path: string, uid: number, gid?: number): boolean;
  chmod(path: string, mode: number): boolean;
}

export function createMailbox(fs: MailDropFileSystem, path: string, owner: { uid: number; gid: number }): boolean {
  if (fs.exists(path)) return true;
  if (!fs.writeFile(path, '', 0, 0, 0o022)) return false;
  const mail = /^mail:[^:]*:(\d+):/m.exec(fs.readFile('/etc/group') ?? '');
  fs.chown(path, owner.uid, mail === null ? owner.gid : Number(mail[1]));
  fs.chmod(path, mail === null ? 0o600 : 0o660);
  return true;
}

export function splitAddress(address: string): readonly [string, string] {
  const at = address.indexOf('@');
  return at === -1 ? [address, ''] : [address.slice(0, at), address.slice(at + 1)];
}

export function addressesEqualStrict(a: string, b: string): boolean {
  const [aLocal, aDomain] = splitAddress(a);
  const [bLocal, bDomain] = splitAddress(b);
  return aLocal === bLocal && aDomain.toLowerCase() === bDomain.toLowerCase();
}

export function addressesEqualPragmatic(a: string, b: string): boolean {
  const [aLocal, aDomain] = splitAddress(a);
  const [bLocal, bDomain] = splitAddress(b);
  return aLocal.toLowerCase() === bLocal.toLowerCase() && aDomain.toLowerCase() === bDomain.toLowerCase();
}

export function resolveLocalPart(address: string): string {
  return splitAddress(address)[0].toLowerCase();
}

export function mailboxPathFor(address: string): string {
  return `/var/mail/${resolveLocalPart(address)}`;
}

const MAILER_DAEMON = 'MAILER-DAEMON';

export function mboxFromLine(envelopeFrom: string, receivedAt: number, zone?: string): string {
  return `From ${envelopeFrom === '' ? MAILER_DAEMON : envelopeFrom}  ${formatCtime(new Date(receivedAt), zone)}`;
}

export function formatMboxEntry(entry: MboxEntry): string {
  const lines = entry.rawMessage.split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  return [
    mboxFromLine(entry.envelopeFrom, entry.receivedAt, entry.zone),
    `Return-Path: <${entry.envelopeFrom}>`,
    ...(entry.originalRecipient === undefined ? [] : [`X-Original-To: ${entry.originalRecipient}`]),
    ...(entry.deliveredTo === undefined ? [] : [`Delivered-To: ${entry.deliveredTo}`]),
    ...lines.map(line => (line.startsWith('From ') ? `>${line}` : line)),
    '', '',
  ].join('\n');
}

/**
 * Recipients a local address really resolves to, after `/etc/aliases`.
 * An address with no alias resolves to itself, so this is safe to call
 * unconditionally.
 */
export function resolveAliasRecipients(fs: MailDropFileSystem, recipientAddress: string): string[] {
  const entries = parseAliasesFile(fs.readFile('/etc/aliases'));
  if (entries.length === 0) return [recipientAddress];
  return expandAlias(entries, recipientAddress, resolveLocalPart);
}

export function deliverLocalMessage(
  fs: MailDropFileSystem,
  recipientAddress: string,
  entry: MboxEntry,
  owner: { uid: number; gid: number },
  eventBus?: IEventBus,
): boolean {
  // `/etc/aliases` first: a message to `postmaster` has to land in the
  // real recipients' mailboxes, not in a `postmaster` one nobody reads.
  const recipients = resolveAliasRecipients(fs, recipientAddress);
  let allOk = true;
  for (const rcpt of recipients) {
    const path = mailboxPathFor(rcpt);
    const ok = createMailbox(fs, path, owner) && fs.writeFile(path, formatMboxEntry(entry), owner.uid, owner.gid, 0o022, true);
    if (ok) eventBus?.publish({ topic: 'smtp.delivery.local', payload: { recipient: rcpt } });
    else allOk = false;
  }
  return allOk;
}
