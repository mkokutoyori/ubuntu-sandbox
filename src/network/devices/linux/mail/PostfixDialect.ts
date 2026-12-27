import type { SmtpDialect, SmtpSituation } from '@/network/smtp/dialect';
import { reply, replyEnhanced } from '@/network/smtp/replies';
import type { EsmtpCapabilities, SmtpReply } from '@/network/smtp/types';

const HARD_ERROR_LIMIT = 20;
const badSequence = (text: string): SmtpReply => replyEnhanced(503, '5.5.1', `Error: ${text}`);

function smtpdReply(situation: SmtpSituation, hostname: string, detail = ''): SmtpReply {
  switch (situation) {
    case 'greeting': return reply(220, `${hostname} ESMTP Postfix`);
    case 'helo-syntax': return reply(501, 'Syntax: HELO hostname');
    case 'ehlo-syntax': return reply(501, 'Syntax: EHLO hostname');
    case 'not-greeted': return badSequence('send HELO/EHLO first');
    case 'nested-mail': return badSequence('nested MAIL command');
    case 'auth-required': return replyEnhanced(530, '5.7.0', 'Authentication required');
    case 'mail-syntax': return replyEnhanced(501, '5.5.4', 'Syntax: MAIL FROM:<address>');
    case 'bad-sender': return replyEnhanced(501, '5.1.7', 'Bad sender address syntax');
    case 'message-too-large': return replyEnhanced(552, '5.3.4', 'Message size exceeds fixed limit');
    case 'content-too-large': return replyEnhanced(552, '5.3.4', 'Error: message file too big');
    case 'sender-ok': return replyEnhanced(250, '2.1.0', 'Ok');
    case 'need-mail': return badSequence('need MAIL command');
    case 'rcpt-syntax': return replyEnhanced(501, '5.5.4', 'Syntax: RCPT TO:<address>');
    case 'bad-recipient': return replyEnhanced(501, '5.1.3', 'Bad recipient address syntax');
    case 'relay-denied': return replyEnhanced(554, '5.7.1', `<${detail}>: Relay access denied`);
    case 'recipient-ok': return replyEnhanced(250, '2.1.5', 'Ok');
    case 'need-rcpt': case 'data-unexpected': return badSequence('need RCPT command');
    case 'no-valid-recipient': return replyEnhanced(554, '5.5.1', 'Error: no valid recipients');
    case 'start-data': return reply(354, 'End data with <CR><LF>.<CR><LF>');
    case 'reset': case 'noop': return replyEnhanced(250, '2.0.0', 'Ok');
    case 'bye': return replyEnhanced(221, '2.0.0', 'Bye');
    case 'help': case 'unknown-command': return replyEnhanced(502, '5.5.2', 'Error: command not recognized');
    case 'bad-syntax': case 'line-too-long': case 'pipelining-refused': return replyEnhanced(500, '5.5.2', 'Error: bad syntax');
    case 'vrfy-disabled': return replyEnhanced(502, '5.5.1', 'VRFY command is disabled');
    case 'vrfy-syntax': return replyEnhanced(501, '5.5.4', 'Syntax: VRFY address [SMTPUTF8]');
    case 'vrfy-ok': return replyEnhanced(252, '2.0.0', detail);
    case 'tls-required': return replyEnhanced(530, '5.7.0', 'Must issue a STARTTLS command first');
    case 'tls-syntax': return replyEnhanced(501, '5.5.4', 'Syntax: STARTTLS');
    case 'tls-unavailable': return replyEnhanced(502, '5.5.1', 'Error: command not implemented');
    case 'tls-active': return replyEnhanced(554, '5.5.1', 'Error: TLS already active');
    case 'tls-ready': return replyEnhanced(220, '2.0.0', 'Ready to start TLS');
    case 'auth-unavailable': return badSequence('authentication not enabled');
    case 'already-authenticated': return badSequence('already authenticated');
    case 'unsupported-option': return replyEnhanced(555, '5.5.4', `Unsupported option: ${detail}`);
    case 'too-many-errors': return replyEnhanced(421, '4.7.0', `${hostname} Error: too many errors`);
  }
}

function ehloKeywords(capabilities: EsmtpCapabilities): string[] {
  return [
    'PIPELINING',
    capabilities.size === undefined ? 'SIZE' : `SIZE ${capabilities.size}`,
    ...(capabilities.vrfy === false ? [] : ['VRFY']),
    'ETRN',
    ...(capabilities.startTls ? ['STARTTLS'] : []),
    ...(capabilities.authMechanisms.length === 0 ? [] : [`AUTH ${capabilities.authMechanisms.join(' ')}`]),
    'ENHANCEDSTATUSCODES', '8BITMIME', 'DSN', 'SMTPUTF8', 'CHUNKING',
  ];
}

export const POSTFIX_DIALECT: SmtpDialect = {
  commands: new Set(['HELO', 'EHLO', 'STARTTLS', 'AUTH', 'MAIL', 'RCPT', 'DATA', 'BDAT', 'RSET', 'NOOP', 'VRFY', 'ETRN', 'QUIT']),
  pipelinesAlways: true,
  acceptsBareLineFeed: true,
  acceptsBareAddresses: true,
  errorLimit: HARD_ERROR_LIMIT,
  reply: smtpdReply,
  helo: (hostname) => reply(250, hostname),
  ehlo: (hostname, _client, capabilities) => reply(250, hostname, ...ehloKeywords(capabilities)),
};
