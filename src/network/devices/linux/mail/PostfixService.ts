import type { IEventBus } from '@/events/EventBus';
import type { IScheduler } from '@/events/Scheduler';
import { IPAddress, IPv6Address, SubnetMask } from '@/network/core/types';
import { deliverLocalMessage, resolveAliasRecipients, splitAddress, type MailDropFileSystem } from '@/network/smtp/localDelivery';
import { DeliveryQueue } from '@/network/smtp/queue';
import type { DnsLookup } from '@/network/smtp/relay';
import { reply, replyEnhanced } from '@/network/smtp/replies';
import type { SmtpDeliveredMessage, SmtpRecipientRequest, SmtpServerPolicy } from '@/network/smtp/SmtpServerSession';
import type { ReceivedHeader } from '@/network/smtp/trace';
import type { SmtpReply } from '@/network/smtp/types';
import { hasHeader, headerText, headerName, readMailContent } from './MailContent';
import { listMailQueue, type QueuedMail } from './MailQueueListing';
import { readMaildropFile, writeMaildropFile, type MaildropSubmission } from './MaildropFile';
import type { MailSubmissionService } from './Sendmail';
import type { TcpStack } from '@/network/tcp/TcpStack';
import { formatLocalTime } from '../system/SystemInfo';
import { POSTFIX_MAIN_CF, PostfixParameters } from './PostfixConfig';

export interface PostfixHost {
  readonly files: MailDropFileSystem;
  readonly bus: IEventBus;
  hostname(): string;
  zone(): string | undefined;
  nowMs(): number;
  account(name: string): { readonly uid: number; readonly gid: number } | undefined;
  reverseNameOf(address: string): string | null;
  log(program: string, message: string, pid: number): void;
  nextPid(): number;
  tcp(): TcpStack;
  scheduler(): IScheduler;
  localAddress(): string | undefined;
  ownsAddress(address: string): boolean;
  readonly maildrop: Maildrop;
  dns(): DnsLookup | undefined;
}

export interface MaildropEntry {
  readonly name: string;
  readonly uid: number;
  readonly queuedAtMs: number;
  readonly text: string;
}

export interface Maildrop {
  store(name: string, uid: number, text: string): void;
  list(): readonly MaildropEntry[];
  remove(name: string): void;
}

interface AcceptedMail {
  readonly from: string;
  readonly to: readonly string[];
  readonly raw: string;
  readonly localOrigin: boolean;
  readonly fullName: string;
}

type PermitOrDeny = 'permit' | { readonly code: number; readonly dsn: string; readonly text: string } | 'dunno';

export const POSTFIX_PROCESS_LIMIT = 100;
const FIRST_INODE = 0x40001;
const NO_DELAY = 'delay=0, delays=0/0/0/0';
const LOOPBACK = '127.0.0.1';
const NO_LOOKUP: DnsLookup = { resolveMx: async () => [], resolveAddress: async () => null };

const relayKey = (entry: { readonly recipient: string; readonly rawMessage: string }): string => `${entry.recipient}\n${entry.rawMessage}`;

function originator(mail: AcceptedMail, parameters: PostfixParameters): string {
  if (mail.from === '') return `MAILER-DAEMON@${parameters.value('myorigin')}`;
  if (mail.fullName === '') return mail.from;
  const name = /[%!()<>@,;:\\".[\]]/.test(mail.fullName) ? `"${mail.fullName.replace(/["\\]/g, '\\$&')}"` : mail.fullName.replace(/\s+/g, ' ').trim();
  return `${name} <${mail.from}>`;
}

const byteLength = (text: string): number => new TextEncoder().encode(text.replace(/\r\n/g, '\n')).length;

export class PostfixService implements MailSubmissionService {
  private readonly smtpdSessions = new Map<string, { readonly pid: number; readonly program: string }>();
  private readonly openQueueFiles = new Map<string, string>();
  private readonly daemonPids = new Map<string, number>();
  private readonly queuedMessages = new Map<string, string>();
  private readonly relayedAt = new Map<string, number>();
  private inode = FIRST_INODE;
  private relayQueue: DeliveryQueue | null = null;
  private watching = false;
  private running = false;

  constructor(private readonly host: PostfixHost) {}

  start(): void {
    this.watchSessions();
    this.running = true;
    this.pickup();
  }

  stop(): void { this.running = false; }

  isRunning(): boolean { return this.running; }

  submit(uid: number, submission: MaildropSubmission): void {
    this.host.maildrop.store(this.newQueueId(), uid, writeMaildropFile(submission, this.host.nowMs()));
    if (this.running) this.pickup();
  }

  queueListing(): string {
    const dropped = this.host.maildrop.list().map((entry): QueuedMail => {
      const submission = readMaildropFile(entry.text);
      return {
        id: entry.name, queue: 'maildrop', size: byteLength((submission?.lines ?? []).join('\n')), arrivedAtMs: entry.queuedAtMs,
        sender: submission?.sender ?? '', recipients: (submission?.recipients ?? []).map((address) => ({ address, reason: '' })),
      };
    });
    const deferred = (this.relayQueue?.peekAll() ?? []).map((entry): QueuedMail => {
      const key = relayKey(entry);
      return {
        id: this.queuedMessages.get(key) ?? '', queue: 'deferred', size: byteLength(entry.rawMessage), arrivedAtMs: this.relayedAt.get(key) ?? this.host.nowMs(),
        sender: entry.envelopeFrom, recipients: [{ address: entry.recipient, reason: entry.lastError ?? '' }],
      };
    });
    return listMailQueue([...dropped, ...deferred], this.host.zone());
  }

  private pickup(): void {
    for (const entry of this.host.maildrop.list()) {
      const submission = readMaildropFile(entry.text);
      if (submission === null) continue;
      this.host.maildrop.remove(entry.name);
      const id = this.newQueueId();
      this.daemon('pickup', `${id}: uid=${entry.uid} from=<${submission.sender}>`);
      const parameters = this.parameters();
      const received = [
        `Received: by ${parameters.value('myhostname')} (${parameters.value('mail_name')}, from userid ${entry.uid})`,
        `\tid ${id}; ${this.mailDate(entry.queuedAtMs)}`,
      ];
      this.process(id, { from: submission.sender, to: submission.recipients, raw: [...received, ...submission.lines].join('\r\n'), localOrigin: true, fullName: submission.fullName });
    }
  }

  private mailDate(atMs: number): string {
    return formatLocalTime('%a, %e %b %Y %H:%M:%S %z (%Z)', atMs, this.host.zone());
  }

  watchSessions(): void {
    if (this.watching) return;
    this.watching = true;
    const { bus } = this.host;
    bus.subscribe('smtp.session.opened', ({ payload }) => {
      this.smtpdSessions.set(payload.connectionId, { pid: this.host.nextPid(), program: `${payload.syslogName ?? 'postfix'}/smtpd` });
      this.smtpd(payload.connectionId, `connect from ${this.peer(payload.remoteIp)}`);
    });
    bus.subscribe('smtp.mail.accepted', ({ payload }) => { this.openQueueFiles.delete(payload.connectionId); });
    bus.subscribe('smtp.session.closed', ({ payload }) => {
      const { abort, connectionId } = payload;
      const peer = this.peer(payload.remoteIp);
      if (abort !== undefined && abort.where !== 'END-OF-MESSAGE') {
        this.smtpd(connectionId, `${this.openQueueFiles.get(connectionId) ?? 'NOQUEUE'}: ${abort.reason} after ${abort.where} from ${peer}`);
      }
      this.smtpd(connectionId, `disconnect from ${peer}${payload.commandStats}`);
      this.smtpdSessions.delete(connectionId);
      this.openQueueFiles.delete(connectionId);
    });
  }

  policyOf(overrides: ReadonlyMap<string, string>): SmtpServerPolicy {
    return {
      banner: () => this.parameters(overrides).value('smtpd_banner'),
      recipientRefusal: (request) => this.recipientRefusal(request, this.parameters(overrides)),
      verification: (request) => this.verification(request, this.parameters(overrides)),
      etrn: (domain) => reply(459, `<${domain}>: service unavailable`),
      receivedHeader: (connectionId, facts) => this.receivedHeader(connectionId, facts),
      accept: (connectionId, message) => this.accept(connectionId, message),
    };
  }

  private recipientRefusal(request: SmtpRecipientRequest, parameters: PostfixParameters): SmtpReply | null {
    const verdict = this.relayVerdict(parameters, request) ?? this.unknownLocalRecipient(parameters, request.recipient);
    if (verdict === undefined) {
      if (!this.openQueueFiles.has(request.connectionId)) {
        const id = this.newQueueId();
        this.openQueueFiles.set(request.connectionId, id);
        this.smtpd(request.connectionId, `${id}: client=${this.peer(request.clientIp)}`);
      }
      return null;
    }
    return this.rejected('RCPT', request, verdict);
  }

  private verification(request: SmtpRecipientRequest, parameters: PostfixParameters): SmtpReply | null {
    const verdict = this.relayVerdict(parameters, request) ?? this.unknownLocalRecipient(parameters, request.recipient);
    return verdict === undefined ? null : this.rejected('VRFY', request, verdict);
  }

  private rejected(command: 'RCPT' | 'VRFY', request: SmtpRecipientRequest, verdict: Exclude<PermitOrDeny, string>): SmtpReply {
    const id = this.openQueueFiles.get(request.connectionId) ?? 'NOQUEUE';
    this.smtpd(request.connectionId, `${id}: reject: ${command} from ${this.peer(request.clientIp)}: ${verdict.code} ${verdict.dsn} ${verdict.text};`
      + ` from=<${request.sender}> to=<${request.recipient}> proto=${request.protocol} helo=<${request.helo}>`);
    return replyEnhanced(verdict.code, verdict.dsn, verdict.text);
  }

  private receivedHeader(connectionId: string, facts: ReceivedHeader): string {
    const parameters = this.parameters();
    const date = this.mailDate(facts.timestamp);
    const by = `\tby ${parameters.value('myhostname')} (${parameters.value('mail_name')}) with ${facts.withProtocol} id ${this.openQueueFiles.get(connectionId)}`;
    return [
      `Received: from ${facts.fromHelo} (${this.host.reverseNameOf(facts.fromIp) ?? 'unknown'} [${facts.fromIp}])`,
      ...(facts.forRecipient === undefined ? [`${by};`, `\t${date}`] : [by, `\tfor <${facts.forRecipient}>; ${date}`]),
    ].join('\r\n');
  }

  private accept(connectionId: string, message: SmtpDeliveredMessage): SmtpReply {
    const id = this.openQueueFiles.get(connectionId) ?? this.newQueueId();
    this.openQueueFiles.delete(connectionId);
    const { envelope } = message;
    this.process(id, { from: envelope.from, to: envelope.to, raw: message.rawMessage, localOrigin: this.host.ownsAddress(message.clientIp), fullName: '' });
    return reply(250, `2.0.0 Ok: queued as ${id}`);
  }

  private process(id: string, mail: AcceptedMail): void {
    const parameters = this.parameters();
    const complete = (address: string): string => (address === '' || address.includes('@') ? address : `${address}@${parameters.value('myorigin')}`);
    const from = complete(mail.from);
    const raw = this.cleanup(id, { ...mail, from }, parameters);
    this.daemon('qmgr', `${id}: from=<${from}>, size=${byteLength(raw)}, nrcpt=${mail.to.length} (queue active)`);
    let relayed = false;
    for (const recipient of mail.to) {
      if (this.isLocal(parameters, recipient)) this.deliver(id, { from, raw }, recipient, parameters);
      else {
        this.relay(id, { from, raw }, recipient);
        relayed = true;
      }
    }
    if (!relayed) this.daemon('qmgr', `${id}: removed`);
  }

  private cleanup(id: string, mail: AcceptedMail, parameters: PostfixParameters): string {
    const content = readMailContent(mail.raw.split(/\r?\n/));
    const known = content.headers.find((header) => headerName(header) === 'message-id');
    const added: string[] = [];
    let messageId = known === undefined ? '<>' : headerText(known);
    if (mail.localOrigin) {
      if (known === undefined) {
        messageId = `<${formatLocalTime('%Y%m%d%H%M%S', this.host.nowMs(), 'UTC')}.${id}@${parameters.value('myhostname')}>`;
        added.push(`Message-Id: ${messageId}`);
      }
      if (!hasHeader(content, 'Date')) added.push(`Date: ${this.mailDate(this.host.nowMs())}`);
      if (!hasHeader(content, 'From')) added.push(`From: ${originator(mail, parameters)}`);
    }
    this.daemon('cleanup', `${id}: message-id=${messageId}`);
    const kept = content.headers.filter((header) => !['bcc', 'resent-bcc', 'return-path'].includes(headerName(header)));
    return [...kept.map((header) => header.replace(/\n/g, '\r\n')), ...added, '', ...content.body].join('\r\n');
  }

  private deliver(id: string, message: { readonly from: string; readonly raw: string }, recipient: string, parameters: PostfixParameters): void {
    for (const target of resolveAliasRecipients(this.host.files, recipient)) {
      const address = target.includes('@') ? target : `${target}@${parameters.value('myorigin')}`;
      if (!this.isLocal(parameters, address)) { this.relay(id, message, address); continue; }
      const account = this.host.account(this.mailboxName(parameters, target));
      if (account === undefined) continue;
      const delivered = deliverLocalMessage(this.host.files, address, {
        envelopeFrom: message.from, receivedAt: this.host.nowMs(), zone: this.host.zone(), rawMessage: message.raw,
        originalRecipient: recipient, deliveredTo: address,
      }, account, this.host.bus);
      if (!delivered) continue;
      const original = address === recipient ? '' : `, orig_to=<${recipient}>`;
      this.daemon('local', `${id}: to=<${address}>${original}, relay=local, ${NO_DELAY}, dsn=2.0.0, status=sent (delivered to mailbox)`);
    }
  }

  private relay(id: string, message: { readonly from: string; readonly raw: string }, recipient: string): void {
    const queue = this.queue();
    const entry = queue.enqueue(recipient, message.from, message.raw, this.parameters().value('myhostname'));
    this.queuedMessages.set(relayKey(entry), id);
    this.relayedAt.set(relayKey(entry), this.host.nowMs());
    void queue.retryNow(splitAddress(recipient)[1]);
  }

  private queue(): DeliveryQueue {
    this.relayQueue ??= new DeliveryQueue({
      tcpStack: this.host.tcp(), localIp: this.host.localAddress() ?? LOOPBACK, scheduler: this.host.scheduler(), eventBus: this.host.bus,
      lookup: {
        resolveMx: domain => (this.host.dns() ?? NO_LOOKUP).resolveMx(domain),
        resolveAddress: name => (this.host.dns() ?? NO_LOOKUP).resolveAddress(name),
      },
      onDelivered: entry => { this.reportRelay(entry, '2.0.0', 'sent'); },
      onDeferred: entry => { this.reportRelay(entry, '4.4.1', 'deferred'); },
      onExpired: entry => { this.reportRelay(entry, '5.0.0', 'bounced'); },
    });
    return this.relayQueue;
  }

  private reportRelay(entry: { recipient: string; rawMessage: string; lastError?: string }, dsn: string, status: string): void {
    const id = this.queuedMessages.get(relayKey(entry));
    if (id === undefined) return;
    this.daemon('smtp', `${id}: to=<${entry.recipient}>, relay=${status === 'sent' ? splitAddress(entry.recipient)[1] : 'none'}, ${NO_DELAY}, dsn=${dsn}, status=${status} (${entry.lastError ?? '250 2.0.0 Ok'})`);
    if (status !== 'deferred') this.daemon('qmgr', `${id}: removed`);
  }

  private relayVerdict(parameters: PostfixParameters, request: SmtpRecipientRequest): Exclude<PermitOrDeny, string> | undefined {
    for (const restriction of parameters.list('smtpd_relay_restrictions')) {
      const verdict = this.restriction(parameters, restriction, request);
      if (verdict === 'permit') return undefined;
      if (verdict !== 'dunno') return verdict;
    }
    return undefined;
  }

  private restriction(parameters: PostfixParameters, name: string, request: SmtpRecipientRequest): PermitOrDeny {
    const denied = (code: number, dsn: string): PermitOrDeny =>
      this.isLocal(parameters, request.recipient) ? 'dunno' : { code, dsn, text: `<${request.recipient}>: Relay access denied` };
    switch (name) {
      case 'permit': return 'permit';
      case 'permit_mynetworks': return this.isInMyNetworks(parameters, request.clientIp) ? 'permit' : 'dunno';
      case 'permit_sasl_authenticated': return request.authenticated ? 'permit' : 'dunno';
      case 'permit_auth_destination': return this.isLocal(parameters, request.recipient) ? 'permit' : 'dunno';
      case 'defer_unauth_destination': return denied(454, '4.7.1');
      case 'reject_unauth_destination': return denied(554, '5.7.1');
      case 'reject': return { code: 554, dsn: '5.7.1', text: `<${request.recipient}>: Recipient address rejected: Access denied` };
      default: return { code: 451, dsn: '4.3.5', text: 'Server configuration error' };
    }
  }

  private unknownLocalRecipient(parameters: PostfixParameters, recipient: string): Exclude<PermitOrDeny, string> | undefined {
    if (!this.isLocal(parameters, recipient)) return undefined;
    const known = /^(postmaster|mailer-daemon)$/i.test(splitAddress(recipient)[0])
      || resolveAliasRecipients(this.host.files, recipient).some(target => target !== recipient)
      || this.host.account(this.mailboxName(parameters, recipient)) !== undefined;
    return known ? undefined
      : { code: 550, dsn: '5.1.1', text: `<${recipient}>: Recipient address rejected: User unknown in local recipient table` };
  }

  private mailboxName(parameters: PostfixParameters, address: string): string {
    const local = splitAddress(address)[0].toLowerCase();
    const delimiter = parameters.value('recipient_delimiter');
    const at = delimiter === '' ? -1 : [...local].findIndex(character => delimiter.includes(character));
    return at <= 0 ? local : local.slice(0, at);
  }

  private isLocal(parameters: PostfixParameters, address: string): boolean {
    const domain = splitAddress(address)[1].toLowerCase();
    return domain === '' || parameters.list('mydestination').some(name => name.toLowerCase() === domain);
  }

  private isInMyNetworks(parameters: PostfixParameters, client: string): boolean {
    const v4 = IPAddress.tryParse(client);
    const v6 = v4 === null ? IPv6Address.tryParse(client) : null;
    return parameters.list('mynetworks').some((block) => {
      const [, bracketed, plain, length] = /^(?:\[([^\]]+)\]|([^/]+))(?:\/(\d+))?$/.exec(block) ?? [];
      if (v6 !== null && bracketed !== undefined) {
        const base = IPv6Address.tryParse(bracketed);
        return base !== null && base.isInSameSubnet(v6, Number(length ?? 128));
      }
      const base = plain === undefined ? null : IPAddress.tryParse(plain);
      return v4 !== null && base !== null && base.isInSameSubnet(v4, SubnetMask.fromCIDR(Number(length ?? 32)));
    });
  }

  parameters(overrides?: ReadonlyMap<string, string>): PostfixParameters {
    return new PostfixParameters(this.host.files.readFile(POSTFIX_MAIN_CF) ?? '', this.host.hostname(), overrides);
  }

  private newQueueId(): string {
    const microseconds = Math.floor((this.host.nowMs() % 1000) * 1000);
    return `${microseconds.toString(16).toUpperCase().padStart(5, '0')}${(this.inode++).toString(16).toUpperCase()}`;
  }

  private peer(address: string): string {
    return `${this.host.reverseNameOf(address) ?? 'unknown'}[${address}]`;
  }

  private smtpd(connectionId: string, message: string): void {
    const { program, pid } = this.smtpdSessions.get(connectionId) ?? { program: 'postfix/smtpd', pid: this.host.nextPid() };
    this.host.log(program, message, pid);
  }

  private daemon(name: string, message: string): void {
    const pid = this.daemonPids.get(name) ?? this.host.nextPid();
    this.daemonPids.set(name, pid);
    this.host.log(`postfix/${name}`, message, pid);
  }
}
