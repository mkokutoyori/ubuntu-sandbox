import { stuffDotLines } from '@/network/smtp/envelope';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const X_MAILER = 'X-Mailer: rsyslog-ommail\r\n';

export interface OmmailMessage {
  readonly from: string;
  readonly recipients: readonly string[];
  readonly subject: string;
  readonly body: string | null;
  readonly atMs: number;
}

export function smtpDateHeader(atMs: number): string {
  const at = new Date(atMs);
  const two = (value: number): string => String(value).padStart(2, '0');
  const day = String(at.getUTCDate()).padStart(2, ' ');
  const clock = `${two(at.getUTCHours())}:${two(at.getUTCMinutes())}:${two(at.getUTCSeconds())}`;
  return `Date: ${DAYS[at.getUTCDay()]}, ${day} ${MONTHS[at.getUTCMonth()]} ${String(at.getUTCFullYear()).padStart(4, ' ')} ${clock} +0000\r\n`;
}

function headerValue(value: string): string {
  return value.replace(/[\r\n]/g, ' ');
}

export function renderMail(message: OmmailMessage, escapeDots: boolean): string {
  const body = message.body ?? '';
  return [
    smtpDateHeader(message.atMs),
    `From: <${message.from}>\r\n`,
    `To: ${message.recipients.map((recipient) => `<${recipient}>`).join(', ')}\r\n`,
    `Subject: ${headerValue(message.subject)}\r\n`,
    X_MAILER,
    '\r\n',
    escapeDots ? stuffDotLines(body) : body,
  ].join('');
}
