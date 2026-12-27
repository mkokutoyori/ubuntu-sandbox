import { formatCapabilityLines } from './extensions';
import { ENHANCED, reply, replyEnhanced } from './replies';
import type { EsmtpCapabilities, SmtpReply } from './types';

export type SmtpSituation =
  | 'greeting' | 'helo-syntax' | 'ehlo-syntax' | 'not-greeted' | 'nested-mail' | 'auth-required' | 'mail-syntax' | 'bad-sender' | 'message-too-large' | 'sender-ok'
  | 'need-mail' | 'rcpt-syntax' | 'bad-recipient' | 'relay-denied' | 'recipient-ok' | 'need-rcpt' | 'no-valid-recipient' | 'start-data' | 'data-unexpected'
  | 'content-too-large' | 'reset' | 'noop' | 'bye' | 'help' | 'unknown-command' | 'bad-syntax' | 'line-too-long' | 'pipelining-refused' | 'vrfy-disabled' | 'vrfy-syntax' | 'vrfy-ok'
  | 'tls-required' | 'tls-syntax' | 'tls-unavailable' | 'tls-active' | 'tls-ready' | 'auth-unavailable' | 'already-authenticated' | 'unsupported-option' | 'too-many-errors';

export interface SmtpDialect {
  readonly commands: ReadonlySet<string>;
  readonly pipelinesAlways: boolean;
  readonly acceptsBareLineFeed: boolean;
  readonly acceptsBareAddresses: boolean;
  readonly errorLimit: number | null;
  reply(situation: SmtpSituation, hostname: string, detail?: string): SmtpReply;
  helo(hostname: string, client: string): SmtpReply;
  ehlo(hostname: string, client: string, capabilities: EsmtpCapabilities): SmtpReply;
}

const badSequence = (text: string): SmtpReply => replyEnhanced(503, ENHANCED.BAD_SEQUENCE, text);
const badArguments = (text: string): SmtpReply => replyEnhanced(501, ENHANCED.SYNTAX_ERROR_ARGS, text);

function genericReply(situation: SmtpSituation, hostname: string, detail = ''): SmtpReply {
  switch (situation) {
    case 'greeting': return replyEnhanced(220, ENHANCED.SERVICE_READY, `${hostname} Ubuntu Sandbox SMTP server ready.`);
    case 'helo-syntax': case 'ehlo-syntax': return badArguments('Syntax error in parameters.');
    case 'not-greeted': return badSequence('Send HELO/EHLO first.');
    case 'nested-mail': return badSequence('Mail transaction already in progress; send RSET first.');
    case 'auth-required': return replyEnhanced(530, ENHANCED.AUTH_REQUIRED, 'Authentication required for mail submission.');
    case 'mail-syntax': case 'bad-sender': return badArguments('Syntax error in MAIL command.');
    case 'message-too-large': case 'content-too-large': return replyEnhanced(552, ENHANCED.MESSAGE_TOO_LARGE, 'Message size exceeds fixed maximum message size.');
    case 'sender-ok': return replyEnhanced(250, ENHANCED.SENDER_OK, 'Sender ok');
    case 'need-mail': return badSequence('Need MAIL command first.');
    case 'rcpt-syntax': case 'bad-recipient': return badArguments('Syntax error in RCPT command.');
    case 'relay-denied': return replyEnhanced(550, ENHANCED.RELAY_DENIED, 'Relaying denied.');
    case 'recipient-ok': return replyEnhanced(250, ENHANCED.DEST_VALID, 'Recipient ok');
    case 'need-rcpt': case 'no-valid-recipient': return badSequence('Need RCPT (recipient) first.');
    case 'start-data': return replyEnhanced(354, ENHANCED.START_MAIL_INPUT, 'Start mail input; end with <CRLF>.<CRLF>');
    case 'data-unexpected': return badSequence('DATA not expected.');
    case 'reset': case 'noop': return replyEnhanced(250, ENHANCED.OK, 'OK');
    case 'bye': return replyEnhanced(221, ENHANCED.CLOSING, `${hostname} closing connection`);
    case 'help': return reply(214, 'Commands: HELO EHLO MAIL RCPT DATA RSET NOOP QUIT VRFY EXPN STARTTLS AUTH HELP');
    case 'unknown-command': return replyEnhanced(500, ENHANCED.SYNTAX_ERROR_COMMAND, `Command not recognized: '${detail}'`);
    case 'bad-syntax': return reply(500, 'Syntax error, command unrecognized.');
    case 'line-too-long': return replyEnhanced(500, ENHANCED.SYNTAX_ERROR_COMMAND, 'Line too long.');
    case 'pipelining-refused': return reply(503, 'Pipelining not negotiated; send one command at a time.');
    case 'vrfy-disabled': return replyEnhanced(502, ENHANCED.COMMAND_NOT_IMPLEMENTED, 'VRFY/EXPN disabled for security reasons.');
    case 'vrfy-syntax': case 'vrfy-ok': return replyEnhanced(252, ENHANCED.DEST_VALID, 'Cannot VRFY user, but will accept message and attempt delivery.');
    case 'tls-required': return replyEnhanced(530, ENHANCED.SECURITY_POLICY, 'Must issue a STARTTLS command first');
    case 'tls-syntax': return badArguments('Syntax error (no parameters allowed).');
    case 'tls-unavailable': return replyEnhanced(454, ENHANCED.SERVICE_NOT_AVAILABLE, 'TLS not available.');
    case 'tls-active': return badSequence('TLS already active.');
    case 'tls-ready': return replyEnhanced(220, ENHANCED.SERVICE_READY, 'Ready to start TLS');
    case 'auth-unavailable': return replyEnhanced(503, ENHANCED.AUTH_REQUIRED, 'AUTH not available.');
    case 'already-authenticated': return badSequence('Already authenticated.');
    case 'unsupported-option': return replyEnhanced(555, ENHANCED.SYNTAX_ERROR_ARGS, `Unsupported option: ${detail}`);
    case 'too-many-errors': return replyEnhanced(421, ENHANCED.SERVICE_NOT_AVAILABLE, 'Too many errors.');
  }
}

export const GENERIC_DIALECT: SmtpDialect = {
  commands: new Set(['HELO', 'EHLO', 'MAIL', 'RCPT', 'DATA', 'RSET', 'NOOP', 'QUIT', 'VRFY', 'EXPN', 'STARTTLS', 'AUTH', 'HELP']),
  pipelinesAlways: false,
  acceptsBareLineFeed: false,
  acceptsBareAddresses: false,
  errorLimit: null,
  reply: genericReply,
  helo: (hostname, client) => replyEnhanced(250, ENHANCED.OK, `${hostname} Hello ${client}`),
  ehlo: (hostname, client, capabilities) => reply(250, `${hostname} Hello ${client}`, ...formatCapabilityLines(capabilities)),
};
