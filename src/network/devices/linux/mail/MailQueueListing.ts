import { formatCtime } from '../time/ctime';

export interface QueuedMail {
  readonly id: string;
  readonly queue: 'active' | 'deferred' | 'maildrop';
  readonly size: number;
  readonly arrivedAtMs: number;
  readonly sender: string;
  readonly recipients: readonly { readonly address: string; readonly reason: string }[];
}

const HEADINGS = ['-Queue ID-', '--Size--', '----Arrival Time----', '-Sender/Recipient-------'] as const;

function row(id: string, size: string, arrival: string, address: string): string {
  return `${id.padEnd(11)} ${size.padStart(7)} ${arrival.padEnd(20)} ${address}`;
}

function describe(mail: QueuedMail, zone: string | undefined): string {
  const arrival = formatCtime(new Date(mail.arrivedAtMs), zone).slice(0, 20).padStart(20);
  const lines = [row(`${mail.id}${mail.queue === 'active' ? '*' : ''}`, String(mail.size), arrival, mail.sender === '' ? 'MAILER-DAEMON' : mail.sender)];
  let shown = '';
  for (const { address, reason } of mail.recipients) {
    if (reason !== shown) {
      const text = reason === '' ? 'reason unavailable' : reason;
      lines.push(`${' '.repeat(Math.max(0, 76 - text.length))}(${text})`);
      shown = reason;
    }
    lines.push(row('', '', '', address));
  }
  return lines.join('\n');
}

export function listMailQueue(mails: readonly QueuedMail[], zone: string | undefined): string {
  if (mails.length === 0) return 'Mail queue is empty';
  const kilobytes = Math.floor(mails.reduce((total, mail) => total + mail.size, 0) / 1024);
  return [
    row(...HEADINGS), mails.map((mail) => describe(mail, zone)).join('\n\n'),
    '', `-- ${kilobytes} Kbytes in ${mails.length} Request${mails.length === 1 ? '' : 's'}.`,
  ].join('\n');
}
