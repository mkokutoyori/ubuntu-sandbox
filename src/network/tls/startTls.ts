import { encodeBasicCredentials } from '@/network/http/auth/BasicAuth';

export const START_TLS_PROTOCOLS = [
  'smtp', 'pop3', 'imap', 'ftp', 'xmpp', 'xmpp-server', 'telnet', 'irc', 'mysql', 'postgres', 'lmtp', 'nntp', 'sieve', 'ldap',
] as const;

export type StartTlsProtocol = (typeof START_TLS_PROTOCOLS)[number];

export interface ProxyTunnel {
  readonly host: string;
  readonly port: string;
  readonly user?: string;
  readonly password?: string;
}

export interface StartTlsRequest {
  readonly protocol: StartTlsProtocol;
  readonly name?: string;
  readonly host: string;
}

export interface ClearSocket {
  write(data: string): unknown;
  onData(callback: (data: unknown) => void): (() => void) | void;
}

export interface StartTlsOutcome {
  readonly accepted: boolean;
  readonly notices: readonly string[];
  readonly lastReply: string;
}

const NOT_ANNOUNCED = "Didn't find STARTTLS in server response, trying anyway...";
const IRC_TIMEOUT_SECONDS = 8;
const TELNET_DO = '\xff\xfd\x2e';
const TELNET_WILL = '\xff\xfb\x2e';
const TELNET_FOLLOWS = '\xff\xfa\x2e\x01\xff\xf0';
const POSTGRES_REQUEST = '\x00\x00\x00\x08\x04\xd2\x16\x2f';
const MYSQL_REQUEST = `\x20\x00\x00\x01\x85\xae\x7f\x00\x00\x00\x00\x01\x21${'\x00'.repeat(23)}`;
const MYSQL_SSL_FLAG = 0x800;
const XMPP_NAMESPACE = 'urn:ietf:params:xml:ns:xmpp-tls';
const LDAP_START_TLS = '\x30\x1d\x02\x01\x01\x77\x18\x80\x161.3.6.1.4.1.1466.20037';

class Refusal extends Error {
  constructor(readonly notices: readonly string[]) { super(notices.join('\n')); }
}

class ClearDialogue {
  readonly notices: string[] = [];
  lastReply = '';
  private pending = '';
  private readonly unsubscribe: (() => void) | void;

  constructor(private readonly socket: ClearSocket) {
    this.unsubscribe = socket.onData((data) => { this.pending += String(data); });
  }

  close(): void {
    if (typeof this.unsubscribe === 'function') this.unsubscribe();
  }

  send(text: string): void {
    this.socket.write(text);
  }

  line(): string {
    const end = this.pending.indexOf('\n');
    const taken = end < 0 ? this.pending : this.pending.slice(0, end + 1);
    this.pending = this.pending.slice(taken.length);
    this.lastReply = taken;
    return taken;
  }

  rest(): string {
    const taken = this.pending;
    this.pending = '';
    return taken;
  }

  linesWhile(continues: (line: string) => boolean): readonly string[] {
    const lines: string[] = [];
    let line: string;
    do { line = this.line(); lines.push(line); } while (line !== '' && continues(line));
    return lines;
  }

  announced(lines: readonly string[]): void {
    if (!lines.some((line) => line.includes('STARTTLS'))) this.notices.push(NOT_ANNOUNCED);
  }

  refuse(...notices: readonly string[]): never {
    throw new Refusal([...this.notices, ...notices]);
  }
}

type Negotiation = (dialogue: ClearDialogue, request: StartTlsRequest) => void;

const continuesReply = (line: string): boolean => line[3] === '-';

const mailNegotiation = (greeting: 'EHLO' | 'LHLO'): Negotiation => (dialogue, { name = 'mail.example.com' }) => {
  dialogue.linesWhile(continuesReply);
  dialogue.send(`${greeting} ${name}\r\n`);
  dialogue.announced(dialogue.linesWhile(continuesReply));
  dialogue.send('STARTTLS\r\n');
  dialogue.rest();
};

const xmppNegotiation = (namespace: 'client' | 'server'): Negotiation => (dialogue, { name, host }) => {
  dialogue.send(`<stream:stream xmlns:stream='http://etherx.jabber.org/streams' xmlns='jabber:${namespace}' to='${name ?? host}' version='1.0'>`);
  const offer = dialogue.rest();
  if (!offer.includes(`<starttls xmlns='${XMPP_NAMESPACE}'`) && !offer.includes(`<starttls xmlns="${XMPP_NAMESPACE}"`)) dialogue.refuse();
  dialogue.send(`<starttls xmlns='${XMPP_NAMESPACE}'/>`);
  if (!dialogue.rest().includes('<proceed')) dialogue.refuse();
  dialogue.lastReply = '';
};

function mysqlProblem(packet: string): string | null {
  const byte = (index: number): number => packet.charCodeAt(index);
  if (packet.length < 21) return 'MySQL packet too short.';
  if (packet.length !== 4 + byte(0) + (byte(1) << 8) + (byte(2) << 16)) return 'MySQL packet length does not match.';
  if (byte(4) !== 0x0a) return 'Only MySQL protocol version 10 is supported.';
  const versionEnd = packet.indexOf('\0', 5);
  if (versionEnd < 0) return 'Cannot confirm server version. ';
  let position = versionEnd + 1;
  if (position + 15 > packet.length) return 'MySQL server handshake packet is broken.';
  position += 12;
  if (byte(position++) !== 0) return 'MySQL packet is broken.';
  return ((byte(position) + (byte(position + 1) << 8)) & MYSQL_SSL_FLAG) === 0 ? 'MySQL server does not support SSL.' : null;
}

function extendedResponseCode(reply: string): number | string {
  const header = (at: number): { tag: number; start: number; length: number } | null => {
    const first = reply.charCodeAt(at + 1);
    if (Number.isNaN(first)) return null;
    if (first < 0x80) return { tag: reply.charCodeAt(at), start: at + 2, length: first };
    const size = first & 0x7f;
    const length = Array.from(reply.slice(at + 2, at + 2 + size)).reduce((total, digit) => total * 256 + digit.charCodeAt(0), 0);
    return { tag: reply.charCodeAt(at), start: at + 2 + size, length };
  };
  const message = header(0);
  if (message === null || message.tag !== 0x30 || message.start + message.length > reply.length) return 'Unexpected LDAP response';
  const identifier = header(message.start);
  if (identifier === null || identifier.tag !== 0x02) return 'No MessageID';
  const operation = header(identifier.start + identifier.length);
  if (operation === null || operation.tag !== 0x78) return 'Not ExtendedResponse';
  const result = header(operation.start);
  if (result === null || result.tag !== 0x0a || result.length === 0) return 'Not LDAPResult';
  return Array.from(reply.slice(result.start, result.start + result.length)).reduce((total, digit) => total * 256 + digit.charCodeAt(0), 0);
}

const NEGOTIATIONS: Readonly<Record<StartTlsProtocol, Negotiation>> = {
  smtp: mailNegotiation('EHLO'),
  lmtp: mailNegotiation('LHLO'),
  pop3: (dialogue) => {
    dialogue.lastReply = dialogue.rest();
    dialogue.send('STLS\r\n');
    dialogue.lastReply = dialogue.lastReply.slice(0, dialogue.rest().length);
  },
  imap: (dialogue) => {
    dialogue.line();
    dialogue.send('. CAPABILITY\r\n');
    dialogue.announced(dialogue.linesWhile((line) => !line.startsWith('.')));
    dialogue.send('. STARTTLS\r\n');
    dialogue.rest();
  },
  ftp: (dialogue) => {
    dialogue.linesWhile((line) => !/^\d{3} /.test(line));
    dialogue.send('AUTH TLS\r\n');
    dialogue.rest();
  },
  xmpp: xmppNegotiation('client'),
  'xmpp-server': xmppNegotiation('server'),
  telnet: (dialogue) => {
    if (dialogue.rest() !== TELNET_DO) dialogue.refuse();
    dialogue.send(TELNET_WILL);
    dialogue.send(TELNET_FOLLOWS);
    if (dialogue.rest() !== TELNET_FOLLOWS) dialogue.refuse();
  },
  irc: (dialogue) => {
    dialogue.send('STARTTLS\r\n');
    for (;;) {
      const line = dialogue.line();
      if (line === '') return dialogue.refuse(`Timeout waiting for response (${IRC_TIMEOUT_SECONDS} seconds).`, 'Server does not support STARTTLS.');
      const numeric = /^\S+\s+(\d+)/.exec(line)?.[1];
      if (numeric === '670') return;
      if ((numeric === '451' || numeric === '421') && line.includes('STARTTLS')) {
        return dialogue.refuse(`STARTTLS not supported: ${line.trimEnd()}`, 'Server does not support STARTTLS.');
      }
      if (numeric === '691') return dialogue.refuse('STARTTLS negotiation failed: Server does not support STARTTLS.');
      if (numeric === undefined) return dialogue.refuse('Server does not support STARTTLS.');
    }
  },
  mysql: (dialogue) => {
    const problem = mysqlProblem(dialogue.rest());
    if (problem !== null) dialogue.refuse(problem);
    dialogue.send(MYSQL_REQUEST);
  },
  postgres: (dialogue) => {
    dialogue.send(POSTGRES_REQUEST);
    if (dialogue.rest() !== 'S') dialogue.refuse();
  },
  nntp: (dialogue) => {
    dialogue.line();
    dialogue.send('CAPABILITIES\r\n');
    const first = dialogue.line();
    dialogue.announced(first.includes('101') ? dialogue.linesWhile((line) => !line.startsWith('.')) : []);
    dialogue.send('STARTTLS\r\n');
    const answer = dialogue.rest();
    if (!answer.includes('382')) dialogue.refuse(`STARTTLS failed: ${answer.trimEnd()}`);
  },
  sieve: (dialogue) => {
    dialogue.announced(dialogue.linesWhile((line) => line.startsWith('"')).filter((line) => line.toUpperCase().startsWith('"STARTTLS"')).map((line) => line.toUpperCase()));
    dialogue.send('STARTTLS\r\n');
    const answer = dialogue.rest();
    if (answer.length < 2) dialogue.refuse(`STARTTLS failed: ${answer}`);
    if (!answer.toUpperCase().startsWith('OK')) dialogue.refuse(`STARTTLS not supported: ${answer.trimEnd()}`);
  },
  ldap: (dialogue) => {
    dialogue.send(LDAP_START_TLS);
    const result = extendedResponseCode(dialogue.rest());
    if (typeof result === 'string') return dialogue.refuse(result, 'ldap_ExtendedResponse_parse failed');
    if (result > 0) dialogue.refuse(`STARTTLS failed, LDAP Result Code: ${result}`);
  },
};

function concluded(socket: ClearSocket, negotiate: (dialogue: ClearDialogue) => void): StartTlsOutcome {
  const dialogue = new ClearDialogue(socket);
  try {
    negotiate(dialogue);
    return { accepted: true, notices: dialogue.notices, lastReply: dialogue.lastReply };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return { accepted: false, notices: error.notices, lastReply: dialogue.lastReply };
  } finally {
    dialogue.close();
  }
}

export function negotiateStartTls(socket: ClearSocket, request: StartTlsRequest): StartTlsOutcome {
  return concluded(socket, (dialogue) => NEGOTIATIONS[request.protocol](dialogue, request));
}

export function openProxyTunnel(socket: ClearSocket, { host, port, user, password }: ProxyTunnel, program: string): StartTlsOutcome {
  return concluded(socket, (dialogue) => {
    const authorization = user === undefined ? '' : `Proxy-Authorization: ${encodeBasicCredentials(user, password ?? '')}\r\n`;
    dialogue.send(`CONNECT ${host}:${port} HTTP/1.0\r\nProxy-Connection: Keep-Alive\r\n${authorization}\r\n`);
    const status = dialogue.line();
    const failure = (reason: string): never => dialogue.refuse(`${program}: HTTP CONNECT ${reason}`);
    if (status === '') failure('failed waiting for data');
    if (!status.startsWith('HTTP/')) failure('failed, non-HTTP response');
    if (!status.startsWith('HTTP/1.')) failure(`failed, bad HTTP version ${status.slice(5, 8)}`);
    if (!status.startsWith(' 2', 8)) failure(`failed, reason=${status.slice(8).trimEnd()}`);
    dialogue.linesWhile((line) => line.length > 2);
    dialogue.lastReply = '';
  });
}
