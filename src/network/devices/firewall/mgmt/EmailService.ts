import type { TcpStack } from '../../../tcp/TcpStack';
import { SmtpClientSession } from '../../../smtp/SmtpClientSession';
import type { TlsClientConfig } from '../../../tls/TlsClientSession';

export type EmailSecurity = 'none' | 'starttls' | 'smtps';

export interface EmailServerSettings {
  readonly server: string;
  readonly port?: number;
  readonly security: EmailSecurity;
  readonly replyTo: string;
  readonly validateServer: boolean;
  readonly credentials?: { readonly username: string; readonly password: string };
}

export const NO_EMAIL_SERVER: EmailServerSettings = Object.freeze({
  server: '', security: 'smtps', replyTo: '', validateServer: false,
});

export interface OutgoingEmail {
  readonly recipients: readonly string[];
  readonly sender?: string;
  readonly subject: string;
  readonly body: string;
}

export interface EmailServiceDeps {
  readonly tcp: () => TcpStack;
  readonly hostname: () => string;
  readonly settings: () => EmailServerSettings;
  readonly addressOf: (server: string) => Promise<string | null>;
  readonly localAddressToward: (address: string) => string | undefined;
  readonly tls: (server: string, validate: boolean) => TlsClientConfig;
}

const DEFAULT_REPLY_TO = 'DoNotReply@fortinet-notifications.com';
const DEFAULT_PORT: Readonly<Record<EmailSecurity, number>> = Object.freeze({ none: 25, starttls: 25, smtps: 465 });

export function emailPort(settings: EmailServerSettings): number {
  return settings.port ?? DEFAULT_PORT[settings.security];
}

export class EmailService {
  constructor(private readonly deps: EmailServiceDeps) {}

  async send(email: OutgoingEmail): Promise<boolean> {
    const settings = this.deps.settings();
    if (settings.server === '' || email.recipients.length === 0) return false;
    const address = await this.deps.addressOf(settings.server);
    const local = address === null ? undefined : this.deps.localAddressToward(address);
    if (address === null || local === undefined) return false;

    const session = new SmtpClientSession(
      this.deps.tcp(), address, local, emailPort(settings), this.deps.tls(settings.server, settings.validateServer));
    try {
      return this.greet(session, settings) && this.submit(session, settings, email);
    } finally {
      session.sendCommand({ verb: 'QUIT' });
      session.close();
    }
  }

  private greet(session: SmtpClientSession, settings: EmailServerSettings): boolean {
    if (settings.security === 'smtps') {
      session.connectImplicitTls();
      if (!session.isTlsActive()) return false;
    } else if (session.connect()?.code !== 220) {
      return false;
    }
    const hello = (): boolean => session.sendCommand({ verb: 'EHLO', argument: this.deps.hostname() })?.code === 250;
    if (!hello()) return false;
    if (settings.security === 'starttls') {
      session.startTls();
      if (!session.isTlsActive() || !hello()) return false;
    }
    if (settings.credentials === undefined) return true;
    return session.authPlain(settings.credentials.username, settings.credentials.password)?.code === 235;
  }

  private submit(session: SmtpClientSession, settings: EmailServerSettings, email: OutgoingEmail): boolean {
    const envelopeSender = settings.credentials?.username || settings.replyTo || email.recipients[0];
    if (session.sendCommand({ verb: 'MAIL', argument: `FROM:<${envelopeSender}>` })?.code !== 250) return false;
    const accepted = email.recipients.filter(recipient =>
      session.sendCommand({ verb: 'RCPT', argument: `TO:<${recipient}>` })?.code === 250);
    if (accepted.length === 0) return false;
    if (session.sendCommand({ verb: 'DATA' })?.code !== 354) return false;
    const message = [
      `From: ${email.sender || envelopeSender}`,
      `To: ${email.recipients.join(', ')}`,
      `Reply-To: ${settings.replyTo || DEFAULT_REPLY_TO}`,
      `Subject: ${email.subject}`,
      '', ...email.body.split('\n'), '',
    ].join('\r\n');
    return session.sendDataBody(message)?.code === 250;
  }
}
