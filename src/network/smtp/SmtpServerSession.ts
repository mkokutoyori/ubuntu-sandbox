import { simulationNowMs } from '@/network/core/SystemClock';

import type { SmtpCommand, SmtpReply, SmtpSessionState, MailEnvelope, MimeMessage } from './types';
import { reply, replyEnhanced, ENHANCED } from './replies';
import { parseMailFromArgument, parseRcptToArgument, buildEnvelope, stuffDotLines, unstuffDotLines, splitHeadersAndBody } from './envelope';
import { determineProtocolLabel, formatReceivedLine, type ReceivedHeader } from './trace';
import { GENERIC_DIALECT, type SmtpDialect, type SmtpSituation } from './dialect';
import { buildCapabilities, parseMailFromExtensionParams, hasNonAsciiBytes } from './extensions';
import {
  type AuthMechanism, toBase64, fromBase64, decodePlainResponse, generateCramMd5Challenge, decodeCramMd5Response, computeCramMd5Digest,
} from './auth';
import { buildSubmissionContext, formatSenderLine, insertSenderHeader } from './submission';
import { evaluateRcpt } from './relayPolicy';
import { parseRcptDsnParams, type DsnRequest } from './dsn';
import type { IEventBus } from '@/events/EventBus';
import { randomSmtpConnectionId } from './events';
import { SmtpCommandStats } from './commandStats';

export interface SmtpServerConfig {
  readonly hostname: string;
  readonly verifyEnabled?: boolean;
  readonly allowPlainTextAuth?: boolean;
  readonly maxMessageSize?: number;
  readonly pipeliningEnabled?: boolean;
  readonly eightBitMimeEnabled?: boolean;
  readonly tlsSupported?: boolean;
  readonly tlsRequired?: boolean;
  readonly syslogName?: string;
  readonly users?: ReadonlyMap<string, string>;
  readonly authenticate?: (username: string, password: string) => boolean;
  readonly submissionMode?: boolean;
  readonly authEnabled?: boolean;
  readonly localDomains?: ReadonlySet<string>;
  readonly eventBus?: IEventBus;
  readonly policy?: SmtpServerPolicy;
  readonly dialect?: SmtpDialect;
  readonly heloRequired?: boolean;
}

export interface SmtpRecipientRequest {
  readonly connectionId: string;
  readonly clientIp: string;
  readonly sender: string;
  readonly recipient: string;
  readonly authenticated: boolean;
  readonly protocol: 'SMTP' | 'ESMTP';
  readonly helo: string;
}

export interface SmtpServerPolicy {
  banner(): string;
  recipientRefusal(request: SmtpRecipientRequest): SmtpReply | null;
  verification?(request: SmtpRecipientRequest): SmtpReply | null;
  etrn?(domain: string): SmtpReply;
  receivedHeader(connectionId: string, facts: ReceivedHeader): string;
  accept(connectionId: string, message: SmtpDeliveredMessage): SmtpReply;
}

export interface SmtpDeliveredMessage {
  readonly envelope: MailEnvelope;
  readonly rawMessage: string;
  readonly message: MimeMessage;
  readonly dsnRequests: ReadonlyMap<string, DsnRequest>;
  readonly authIdentity: string | null;
  readonly clientIp: string;
}

const CRLF = '\r\n';
const MAIL_OPTIONS = /^(?:SIZE=\d+|BODY=(?:7BIT|8BITMIME)|AUTH=\S+|RET=(?:FULL|HDRS)|ENVID=\S+|SMTPUTF8)$/i;
const RCPT_OPTIONS = /^(?:NOTIFY|ORCPT)=\S+$/i;
const COMMANDS_BEFORE_TLS: ReadonlySet<string> = new Set(['HELO', 'EHLO', 'STARTTLS', 'NOOP', 'QUIT']);

export class SmtpServerSession {
  result: 'open' | 'closed' = 'open';
  heloDomain: string | null = null;
  readonly connectionId = randomSmtpConnectionId();
  readonly commandStats = new SmtpCommandStats();

  private state: SmtpSessionState = 'connected';
  private envelopeFrom: string | null = null;
  private envelopeTo: string[] = [];
  private envelopeToDsn: Map<string, DsnRequest> = new Map();
  private envelopeSize: number | undefined;
  private envelopeBodyType: '7BIT' | '8BITMIME' | undefined;
  private usedEhlo = false;
  private tlsActive = false;
  private authActive = false;
  private pendingTlsUpgrade = false;
  private authMechanismPending: AuthMechanism | null = null;
  private awaitingAuthContinuation = false;
  private authLoginUsername: string | null = null;
  private cramChallenge: string | null = null;
  authIdentity: string | null = null;
  authMechanism: AuthMechanism | null = null;
  lastDelivered: SmtpDeliveredMessage | null = null;

  private readonly dialect: SmtpDialect;
  private errors = 0;
  private chunk: { readonly size: number; readonly last: boolean } | null = null;
  private chunks = '';

  constructor(private readonly config: SmtpServerConfig, private readonly remoteIp: string = '0.0.0.0') {
    this.dialect = config.dialect ?? GENERIC_DIALECT;
  }

  private say(situation: SmtpSituation, detail?: string): SmtpReply { return this.dialect.reply(situation, this.config.hostname, detail); }

  greeting(): SmtpReply {
    if (this.config.policy) return reply(220, this.config.policy.banner());
    return this.say('greeting');
  }

  currentState(): SmtpSessionState {
    return this.state;
  }

  handle(cmd: SmtpCommand): readonly SmtpReply[] {
    this.config.eventBus?.publish({ topic: 'smtp.command.received', payload: { connectionId: this.connectionId, verb: cmd.verb } });
    const replies = this.dispatch(cmd);
    this.lastCommand = this.config.dialect === undefined || this.dialect.commands.has(cmd.verb) ? cmd.verb.toUpperCase() : 'UNKNOWN';
    if (replies.length === 0) return replies;
    this.commandStats.record(cmd.verb, replies[0].code);
    return this.withinErrorLimit(replies);
  }

  private withinErrorLimit(replies: readonly SmtpReply[]): readonly SmtpReply[] {
    if (replies[0].code >= 400) this.errors++;
    if (this.dialect.errorLimit === null || this.errors < this.dialect.errorLimit || this.result === 'closed') return replies;
    this.result = 'closed';
    this.limitReached = true;
    return [...replies, this.say('too-many-errors')];
  }

  limitReached = false;

  get acceptsBareLineFeed(): boolean { return this.dialect.acceptsBareLineFeed; }

  badSyntax(): readonly SmtpReply[] { return this.withinErrorLimit([this.say('bad-syntax')]); }

  lineTooLong(): SmtpReply { return this.say('line-too-long'); }

  pipeliningRefused(): SmtpReply { return this.say('pipelining-refused'); }

  getRemoteIp(): string {
    return this.remoteIp;
  }

  private lastCommand = 'CONNECT';

  abortContext(): { where: string; transactionOpen: boolean } {
    return { where: this.lastCommand, transactionOpen: this.envelopeFrom !== null };
  }

  private dispatch(cmd: SmtpCommand): readonly SmtpReply[] {
    if (!this.dialect.commands.has(cmd.verb)) return [this.say('unknown-command', cmd.verb)];
    if (this.config.tlsRequired === true && !this.tlsActive && !COMMANDS_BEFORE_TLS.has(cmd.verb)) return [this.say('tls-required')];
    switch (cmd.verb) {
      case 'HELO': return [this.handleHelo(cmd)];
      case 'EHLO': return [this.handleEhlo(cmd)];
      case 'MAIL': return [this.handleMail(cmd)];
      case 'RCPT': return [this.handleRcpt(cmd)];
      case 'DATA': return [this.handleData()];
      case 'BDAT': return this.handleBdat(cmd);
      case 'RSET': return [this.handleRset()];
      case 'NOOP': return [this.say('noop')];
      case 'QUIT':
        this.state = 'closed';
        this.result = 'closed';
        return [this.say('bye')];
      case 'VRFY': return [this.handleVrfy(cmd)];
      case 'EXPN': return [this.handleVrfy(cmd)];
      case 'ETRN': return [this.handleEtrn(cmd)];
      case 'STARTTLS': return [this.handleStartTls(cmd)];
      case 'AUTH': return [this.handleAuth(cmd)];
      default: return [this.say('help')];
    }
  }

  private handleHelo(cmd: SmtpCommand): SmtpReply {
    if (!cmd.argument) return this.say('helo-syntax');
    this.heloDomain = cmd.argument.trim();
    this.usedEhlo = false;
    this.resetTransaction();
    this.state = 'greeted';
    return this.dialect.helo(this.config.hostname, this.heloDomain);
  }

  private handleEhlo(cmd: SmtpCommand): SmtpReply {
    if (!cmd.argument) return this.say('ehlo-syntax');
    this.heloDomain = cmd.argument.trim();
    this.usedEhlo = true;
    this.resetTransaction();
    this.state = 'greeted';
    const capabilities = this.currentCapabilities();
    return this.dialect.ehlo(this.config.hostname, this.heloDomain, {
      ...capabilities, authMechanisms: this.config.dialect === undefined || this.config.authEnabled === true ? capabilities.authMechanisms : [],
      startTls: capabilities.startTls && this.offersTls(), vrfy: this.config.verifyEnabled,
    });
  }

  private offersTls(): boolean { return this.config.dialect === undefined || this.config.tlsSupported === true; }

  private currentCapabilities() {
    return buildCapabilities({
      tlsActive: this.tlsActive,
      authActive: this.authActive,
      allowPlainAuth: this.config.allowPlainTextAuth ?? false,
      maxMessageSize: this.config.maxMessageSize,
      pipeliningEnabled: this.config.pipeliningEnabled ?? false,
      eightBitMimeEnabled: this.config.eightBitMimeEnabled ?? false,
    });
  }

  pipeliningNegotiated(): boolean {
    return this.dialect.pipelinesAlways || (this.usedEhlo && (this.config.pipeliningEnabled ?? false));
  }

  private rejectMail(argument: string | undefined, reason: string, situation: SmtpSituation, detail?: string): SmtpReply {
    this.config.eventBus?.publish({
      topic: 'smtp.mail.rejected', payload: { connectionId: this.connectionId, envelopeFrom: argument ?? '', reason },
    });
    return this.say(situation, detail);
  }

  private get mustGreet(): boolean { return this.config.heloRequired ?? this.config.dialect === undefined; }

  private handleMail(cmd: SmtpCommand): SmtpReply {
    if (this.state === 'connected' && this.mustGreet) return this.rejectMail(cmd.argument, 'not-greeted', 'not-greeted');
    if (this.state !== 'greeted' && this.state !== 'connected') return this.rejectMail(cmd.argument, 'transaction-in-progress', 'nested-mail');
    if (this.config.submissionMode && !this.authActive) return this.rejectMail(cmd.argument, 'auth-required', 'auth-required');
    const from = this.addressIn(cmd.argument, 'FROM', parseMailFromArgument);
    if (typeof from !== 'string') return this.rejectMail(cmd.argument, 'syntax-error', from === null ? 'mail-syntax' : 'bad-sender');
    const unsupported = this.unsupportedOption(cmd.argument, MAIL_OPTIONS);
    if (unsupported !== null) return this.rejectMail(cmd.argument, 'syntax-error', 'unsupported-option', unsupported);
    const ext = parseMailFromExtensionParams(cmd.argument);
    if (ext.size !== undefined && this.config.maxMessageSize !== undefined && ext.size > this.config.maxMessageSize) {
      return this.rejectMail(cmd.argument, 'size-exceeded', 'message-too-large');
    }
    this.config.eventBus?.publish({ topic: 'smtp.mail.accepted', payload: { connectionId: this.connectionId, envelopeFrom: from } });
    this.envelopeFrom = from;
    this.envelopeTo = [];
    this.envelopeSize = ext.size;
    this.envelopeBodyType = ext.bodyType;
    this.state = 'mail-set';
    return this.say('sender-ok');
  }

  private handleRcpt(cmd: SmtpCommand): SmtpReply {
    if (this.state !== 'mail-set' && this.state !== 'rcpt-set') return this.say('need-mail');
    const to = this.addressIn(cmd.argument, 'TO', parseRcptToArgument);
    if (typeof to !== 'string') return this.say(to === null ? 'rcpt-syntax' : 'bad-recipient');
    if (this.config.dialect !== undefined && to === '') return this.say('bad-recipient');
    const unsupported = this.unsupportedOption(cmd.argument, RCPT_OPTIONS);
    if (unsupported !== null) return this.say('unsupported-option', unsupported);
    if (this.config.localDomains && evaluateRcpt(to, this.config.localDomains, this.authActive) === 'deny-relay') {
      return this.say('relay-denied', to);
    }
    const refusal = this.config.policy?.recipientRefusal(this.requestFor(to));
    if (refusal) return refusal;
    this.envelopeTo.push(to);
    this.envelopeToDsn.set(to, parseRcptDsnParams(cmd.argument));
    this.state = 'rcpt-set';
    return this.say('recipient-ok');
  }

  private handleData(): SmtpReply {
    if (this.state !== 'rcpt-set') return this.say(this.state === 'mail-set' ? 'no-valid-recipient' : 'need-rcpt');
    this.state = 'data';
    return this.say('start-data');
  }

  private requestFor(recipient: string): SmtpRecipientRequest {
    return {
      connectionId: this.connectionId, clientIp: this.remoteIp, sender: this.envelopeFrom ?? '', recipient,
      authenticated: this.authActive, protocol: this.usedEhlo ? 'ESMTP' : 'SMTP', helo: this.heloDomain ?? '',
    };
  }

  private addressIn(argument: string | undefined, keyword: 'FROM' | 'TO', strict: (argument: string | undefined) => string | null): string | null | undefined {
    if (!this.dialect.acceptsBareAddresses) return strict(argument);
    const [, typed] = new RegExp(`^${keyword}:\\s*(<[^>]*>|\\S+)`, 'i').exec((argument ?? '').trim()) ?? [];
    if (typed === undefined) return null;
    const address = typed.replace(/^<(.*)>$/, '$1');
    return /[<>\s]/.test(address) ? undefined : address;
  }

  private unsupportedOption(argument: string | undefined, known: RegExp): string | null {
    if (this.config.dialect === undefined) return null;
    const options = (argument ?? '').trim().replace(/^\w+:\s*(?:<[^>]*>|\S+)\s*/, '').split(/\s+/).filter((option) => option !== '');
    return options.find((option) => !known.test(option)) ?? null;
  }

  private handleBdat(cmd: SmtpCommand): readonly SmtpReply[] {
    const [, size, last] = /^(\d+)(?:\s+(LAST))?$/i.exec((cmd.argument ?? '').trim()) ?? [];
    if (size === undefined) return [replyEnhanced(521, '5.5.4', 'Syntax: BDAT count [LAST]')];
    this.chunk = { size: Number(size), last: last !== undefined };
    return [];
  }

  get awaitedChunk(): number | null { return this.chunk?.size ?? null; }

  handleChunk(text: string): SmtpReply {
    const { size, last } = this.chunk!;
    this.chunk = null;
    const answer = this.acceptChunk(text, size, last);
    this.commandStats.record('BDAT', answer.code);
    return answer;
  }

  private acceptChunk(text: string, size: number, last: boolean): SmtpReply {
    if (size === 0 && !last) return replyEnhanced(551, '5.7.1', 'Null BDAT request');
    if (this.state !== 'rcpt-set') return this.say(this.state === 'mail-set' ? 'no-valid-recipient' : 'need-rcpt');
    this.chunks += text;
    if (!last) return replyEnhanced(250, '2.0.0', `Ok: ${size} bytes`);
    const body = this.chunks.replace(/\r?\n/g, CRLF);
    this.chunks = '';
    this.state = 'data';
    return this.handleDataBody(`${stuffDotLines(body)}${body.endsWith(CRLF) ? '' : CRLF}.${CRLF}`);
  }

  private handleEtrn(cmd: SmtpCommand): SmtpReply {
    if (this.state === 'connected') return reply(503, 'Error: send HELO/EHLO first');
    if (this.state !== 'greeted') return reply(503, 'Error: MAIL transaction in progress');
    if (!cmd.argument || /\s/.test(cmd.argument.trim())) return reply(500, 'Syntax: ETRN domain');
    return this.config.policy?.etrn?.(cmd.argument.trim()) ?? this.say('unknown-command', cmd.verb);
  }

  handleDataBody(rawBlob: string): SmtpReply {
    const final = this.acceptDataBody(rawBlob);
    if (final.code >= 400) this.commandStats.retract('data');
    else this.lastCommand = 'END-OF-MESSAGE';
    return final;
  }

  private acceptDataBody(rawBlob: string): SmtpReply {
    if (this.state !== 'data') return this.say('data-unexpected');
    const lines = rawBlob.split(CRLF);
    const termIdx = lines.indexOf('.');
    const bodyLines = termIdx === -1 ? lines : lines.slice(0, termIdx);
    const unstuffed = unstuffDotLines(bodyLines.join(CRLF));

    const eightBitNegotiated = this.config.eightBitMimeEnabled ?? false;
    const bodyDeclared7Bit = this.envelopeBodyType === '7BIT' || (this.envelopeBodyType === undefined && !eightBitNegotiated);
    if (this.config.policy === undefined && bodyDeclared7Bit && hasNonAsciiBytes(unstuffed)) {
      this.resetTransaction();
      this.state = 'greeted';
      return replyEnhanced(554, ENHANCED.CONTENT_7BIT_VIOLATION, 'Transaction failed: message contains 8-bit data but 7BIT was declared.');
    }

    if (this.config.dialect !== undefined && this.config.maxMessageSize !== undefined && rawBlob.length > this.config.maxMessageSize) {
      this.resetTransaction();
      this.state = 'greeted';
      return this.say('content-too-large');
    }

    let withSender = unstuffed;
    if (this.config.submissionMode && this.authActive && this.authIdentity) {
      const declaredFrom = splitHeadersAndBody(unstuffed).headers.get('From') ?? '';
      const ctx = buildSubmissionContext(this.authIdentity, declaredFrom);
      if (ctx.senderHeaderAdded) {
        withSender = insertSenderHeader(unstuffed, formatSenderLine(this.authIdentity, this.config.hostname));
      }
    }

    const received: ReceivedHeader = {
      fromHelo: this.heloDomain ?? 'unknown',
      fromIp: this.remoteIp,
      by: this.config.hostname,
      withProtocol: determineProtocolLabel(this.usedEhlo, this.tlsActive, this.authActive),
      forRecipient: this.envelopeTo.length === 1 && this.config.policy ? this.envelopeTo[0] : undefined,
      timestamp: simulationNowMs(),
    };
    const receivedLine = this.config.policy?.receivedHeader(this.connectionId, received) ?? formatReceivedLine(received);
    const rawMessage = `${receivedLine}${CRLF}${withSender}`;

    this.lastDelivered = {
      envelope: buildEnvelope(this.envelopeFrom ?? '', this.envelopeTo),
      rawMessage,
      message: splitHeadersAndBody(rawMessage),
      dsnRequests: new Map(this.envelopeToDsn),
      authIdentity: this.authIdentity,
      clientIp: this.remoteIp,
    };
    this.resetTransaction();
    this.state = 'greeted';
    if (this.config.policy) return this.config.policy.accept(this.connectionId, this.lastDelivered);
    return replyEnhanced(250, ENHANCED.MESSAGE_ACCEPTED, 'OK: message accepted');
  }

  private handleRset(): SmtpReply {
    this.resetTransaction();
    this.state = this.heloDomain ? 'greeted' : 'connected';
    return this.say('reset');
  }

  private handleVrfy(cmd: SmtpCommand): SmtpReply {
    if (this.config.verifyEnabled !== true) return this.say('vrfy-disabled');
    if (this.config.dialect === undefined) return this.say('vrfy-ok');
    const address = (cmd.argument ?? '').trim().replace(/\s+SMTPUTF8$/i, '');
    if (address === '') return this.say('vrfy-syntax');
    return this.config.policy?.verification?.(this.requestFor(address.replace(/^<(.*)>$/, '$1'))) ?? this.say('vrfy-ok', address);
  }

  private handleStartTls(cmd: SmtpCommand): SmtpReply {
    if (cmd.argument) return this.say('tls-syntax');
    if (this.config.dialect === undefined && !this.config.tlsSupported) return this.say('tls-unavailable');
    if (this.tlsActive) return this.say('tls-active');
    if (!this.config.tlsSupported) return this.say('tls-unavailable');
    this.pendingTlsUpgrade = true;
    return this.say('tls-ready');
  }

  consumeTlsUpgradeSignal(): boolean {
    const v = this.pendingTlsUpgrade;
    this.pendingTlsUpgrade = false;
    return v;
  }

  markTlsActive(): void {
    this.tlsActive = true;
    this.usedEhlo = false;
    this.heloDomain = null;
    this.state = 'connected';
    this.resetTransaction();
  }

  isTlsActive(): boolean {
    return this.tlsActive;
  }

  isAwaitingAuthContinuation(): boolean {
    return this.awaitingAuthContinuation;
  }

  private handleAuth(cmd: SmtpCommand): SmtpReply {
    if (this.authActive) return this.say('already-authenticated');
    if (this.config.dialect !== undefined && this.config.authEnabled !== true) return this.say('auth-unavailable');
    const [mechRaw, ...rest] = (cmd.argument ?? '').trim().split(/\s+/);
    const mechanism = mechRaw.toUpperCase();
    if (!this.currentCapabilities().authMechanisms.includes(mechanism as AuthMechanism)) {
      return this.say('auth-unavailable');
    }
    const initialResponse = rest.join(' ') || undefined;
    if (mechanism === 'PLAIN') return this.startAuthPlain(initialResponse);
    if (mechanism === 'LOGIN') return this.startAuthLogin(initialResponse);
    if (mechanism === 'CRAM-MD5') return this.startAuthCramMd5();
    return replyEnhanced(504, ENHANCED.COMMAND_NOT_IMPLEMENTED, 'Unrecognized authentication type.');
  }

  private startAuthPlain(initialResponse: string | undefined): SmtpReply {
    if (initialResponse !== undefined) return this.finishAuthPlain(initialResponse);
    this.authMechanismPending = 'PLAIN';
    this.awaitingAuthContinuation = true;
    return reply(334, '');
  }

  private finishAuthPlain(b64: string): SmtpReply {
    this.authMechanismPending = null;
    this.awaitingAuthContinuation = false;
    const creds = decodePlainResponse(b64);
    if (!creds) return replyEnhanced(501, ENHANCED.SYNTAX_ERROR_ARGS, 'Cannot decode response.');
    if (!this.checkCredentials(creds.authcid, creds.password)) return this.failAuth('PLAIN', 'invalid-credentials');
    return this.completeAuth('PLAIN', creds.authcid);
  }

  private startAuthLogin(initialResponse: string | undefined): SmtpReply {
    this.authMechanismPending = 'LOGIN';
    this.awaitingAuthContinuation = true;
    if (initialResponse !== undefined) {
      const username = fromBase64(initialResponse);
      if (username === null) return this.abortAuth(501, ENHANCED.SYNTAX_ERROR_ARGS, 'Cannot decode response.');
      this.authLoginUsername = username;
      return reply(334, toBase64('Password:'));
    }
    return reply(334, toBase64('Username:'));
  }

  private continueAuthLogin(line: string): SmtpReply {
    if (this.authLoginUsername === null) {
      const username = fromBase64(line);
      if (username === null) return this.abortAuth(501, ENHANCED.SYNTAX_ERROR_ARGS, 'Cannot decode response.');
      this.authLoginUsername = username;
      return reply(334, toBase64('Password:'));
    }
    const username = this.authLoginUsername;
    const password = fromBase64(line);
    this.authMechanismPending = null;
    this.awaitingAuthContinuation = false;
    this.authLoginUsername = null;
    if (password === null) return replyEnhanced(501, ENHANCED.SYNTAX_ERROR_ARGS, 'Cannot decode response.');
    if (!this.checkCredentials(username, password)) return this.failAuth('LOGIN', 'invalid-credentials');
    return this.completeAuth('LOGIN', username);
  }

  private startAuthCramMd5(): SmtpReply {
    this.authMechanismPending = 'CRAM-MD5';
    this.awaitingAuthContinuation = true;
    this.cramChallenge = generateCramMd5Challenge(this.config.hostname);
    return reply(334, toBase64(this.cramChallenge));
  }

  private finishAuthCramMd5(line: string): SmtpReply {
    const challenge = this.cramChallenge!;
    this.authMechanismPending = null;
    this.awaitingAuthContinuation = false;
    this.cramChallenge = null;
    const decoded = decodeCramMd5Response(line);
    if (!decoded) return replyEnhanced(501, ENHANCED.SYNTAX_ERROR_ARGS, 'Cannot decode response.');
    const password = this.config.users?.get(decoded.username) ?? null;
    if (password === null || computeCramMd5Digest(challenge, password) !== decoded.digest) {
      return this.failAuth('CRAM-MD5', 'invalid-credentials');
    }
    return this.completeAuth('CRAM-MD5', decoded.username);
  }

  handleAuthContinuation(line: string): SmtpReply {
    if (line.trim() === '*') return this.abortAuth(501, ENHANCED.SYNTAX_ERROR_ARGS, 'Authentication cancelled.');
    switch (this.authMechanismPending) {
      case 'PLAIN': return this.finishAuthPlain(line);
      case 'LOGIN': return this.continueAuthLogin(line);
      case 'CRAM-MD5': return this.finishAuthCramMd5(line);
      default: return this.abortAuth(503, ENHANCED.BAD_SEQUENCE, 'Unexpected input.');
    }
  }

  private abortAuth(code: number, enhancedCode: string, message: string): SmtpReply {
    this.authMechanismPending = null;
    this.awaitingAuthContinuation = false;
    this.authLoginUsername = null;
    this.cramChallenge = null;
    return replyEnhanced(code, enhancedCode, message);
  }

  private checkCredentials(username: string, password: string): boolean {
    if (this.config.authenticate) return this.config.authenticate(username, password);
    return this.config.users?.get(username) === password;
  }

  private completeAuth(mechanism: AuthMechanism, identity: string): SmtpReply {
    this.authActive = true;
    this.authIdentity = identity;
    this.authMechanism = mechanism;
    this.config.eventBus?.publish({ topic: 'smtp.auth.succeeded', payload: { connectionId: this.connectionId, mechanism } });
    return replyEnhanced(235, ENHANCED.AUTH_SUCCEEDED, 'Authentication successful.');
  }

  private failAuth(mechanism: AuthMechanism, reason: string): SmtpReply {
    this.config.eventBus?.publish({ topic: 'smtp.auth.failed', payload: { connectionId: this.connectionId, mechanism, reason } });
    return replyEnhanced(535, ENHANCED.AUTH_CREDENTIALS_INVALID, 'Authentication credentials invalid.');
  }

  private resetTransaction(): void {
    this.envelopeFrom = null;
    this.envelopeTo = [];
    this.envelopeToDsn = new Map();
    this.envelopeSize = undefined;
    this.envelopeBodyType = undefined;
  }
}
