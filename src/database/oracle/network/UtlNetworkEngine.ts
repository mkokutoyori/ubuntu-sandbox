import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import type { NetworkPrivilege } from '../security/NetworkAclManager';
import { PlsqlException, backtraceLine } from '../plsql/PlsqlException';

export interface HttpAnswer {
  readonly statusCode: number;
  readonly reasonPhrase: string;
  readonly httpVersion: string;
  readonly body: string;
}

export interface HttpQuestion {
  readonly method: string;
  readonly target: string;
  readonly httpVersion: string;
  readonly headers: ReadonlyMap<string, string>;
}

export interface ServerConnection {
  exchange(question: HttpQuestion): HttpAnswer | 'CLOSED' | 'SILENT';
  close(): void;
}

export interface ServerNetwork {
  addressOf(host: string): string | null;
  nameOf(address: string): string | null;
  open(address: string, port: number): ServerConnection | null;
  hostName(): string;
}

export interface NetworkGate {
  mayExecute(packageName: string): boolean;
  allows(host: string, port: number | null, privileges: readonly NetworkPrivilege[]): boolean;
}

export interface HttpRequestHandle {
  readonly id: number;
  readonly url: string;
  readonly method: string;
  readonly httpVersion: string;
}

export interface HttpResponseHandle {
  readonly id: number;
  readonly answer: HttpAnswer;
}

interface OpenRequest {
  readonly connection: ServerConnection;
  readonly question: HttpQuestion & { readonly headers: Map<string, string> };
}

interface OpenResponse {
  readonly connection: ServerConnection;
  unread: string;
}

const HTTP_UNIT = 'SYS.UTL_HTTP';
const NAMES_UNIT = 'SYS.UTL_INADDR';
const HTTP_PORT = 80;
const PIECE_CHARACTERS = 2000;
const OPEN_REQUESTS = 5;
const HTTP_PRIVILEGES: readonly NetworkPrivilege[] = ['http', 'connect'];
const REQUEST_LINES = { outer: 1530, connect: [380, 1470], answer: [651, 1472] } as const;
const BEGIN_LINES = [380, 1148] as const;
const RESPONSE_LINES = { outer: 1288, answer: [651, 1278] } as const;
const READ_LINE_LINES = [857, 1357] as const;
const READ_TEXT_LINES = [837, 1350] as const;
const NAMES_LINES = [19, 40] as const;

class HttpTrouble extends Error {}

const linesOf = (unit: string, lines: readonly number[]): string[] => lines.map((line) => backtraceLine(unit, line));

function raised(message: string, origin: readonly string[]): PlsqlException {
  const error = new PlsqlException('USER_DEFINED', oracleErrorCode(message), message);
  error.origin.push(...origin);
  return error;
}

const requestFailed = (cause: string, lines: readonly number[], outer: readonly number[] = []): PlsqlException =>
  raised(ORACLE_ERRORS.ORA_29273, [...linesOf(HTTP_UNIT, outer), cause, ...linesOf(HTTP_UNIT, lines)]);

interface HttpUrl { readonly host: string; readonly port: number; readonly target: string }

function parseUrl(url: string | null): HttpUrl {
  if (url === null || url === '') throw new HttpTrouble(ORACLE_ERRORS.ORA_29261);
  const scheme = /^(\w+):\/\//.exec(url)?.[1].toLowerCase() ?? 'http';
  if (scheme !== 'http') throw new HttpTrouble(ORACLE_ERRORS.ORA_29264);
  const parts = /^(?:\w+:\/\/)?([^/:?]+)(?::(\d+))?([/?].*)?$/s.exec(url);
  if (parts === null) throw new HttpTrouble(ORACLE_ERRORS.ORA_29262);
  const path = parts[3] ?? '/';
  return { host: parts[1], port: parts[2] === undefined ? HTTP_PORT : Number(parts[2]), target: path.startsWith('/') ? path : `/${path}` };
}

export class UtlNetworkEngine {
  private readonly requests = new Map<number, OpenRequest>();
  private readonly responses = new Map<number, OpenResponse>();
  private lastHandle = 0;

  constructor(private readonly machine: () => ServerNetwork | null, private readonly gate: NetworkGate) {}

  mayExecute(packageName: string): boolean {
    return this.gate.mayExecute(packageName);
  }

  private get network(): ServerNetwork | null {
    return this.machine();
  }

  request(url: string | null): string {
    let opened: OpenRequest;
    try {
      opened = this.dial(url, 'GET', '1.1');
    } catch (error) {
      if (!(error instanceof HttpTrouble)) throw error;
      throw requestFailed(error.message, REQUEST_LINES.connect, [REQUEST_LINES.outer]);
    }
    const answer = opened.connection.exchange(opened.question);
    opened.connection.close();
    if (typeof answer === 'string') throw requestFailed(this.silence(answer), REQUEST_LINES.answer, [REQUEST_LINES.outer]);
    return answer.body.slice(0, PIECE_CHARACTERS);
  }

  beginRequest(url: string | null, method: string | null, httpVersion: string | null): HttpRequestHandle {
    const chosenMethod = method ?? 'GET';
    const version = httpVersion ?? 'HTTP/1.1';
    try {
      if (this.requests.size + this.responses.size >= OPEN_REQUESTS) throw new HttpTrouble(ORACLE_ERRORS.ORA_29270);
      const opened = this.dial(url, chosenMethod, version.replace(/^HTTP\//i, ''));
      const id = ++this.lastHandle;
      this.requests.set(id, opened);
      return { id, url: url ?? '', method: chosenMethod, httpVersion: version };
    } catch (error) {
      if (!(error instanceof HttpTrouble)) throw error;
      throw requestFailed(error.message, BEGIN_LINES);
    }
  }

  setHeader(id: number | null, name: string, value: string): void {
    this.openRequest(id).question.headers.set(name, value);
  }

  getResponse(id: number | null): HttpResponseHandle {
    const { connection, question } = this.openRequest(id);
    this.requests.delete(id!);
    const answer = connection.exchange(question);
    if (typeof answer === 'string') {
      connection.close();
      throw requestFailed(this.silence(answer), RESPONSE_LINES.answer, [RESPONSE_LINES.outer]);
    }
    this.responses.set(id!, { connection, unread: answer.body });
    return { id: id!, answer };
  }

  readLine(id: number | null, withoutEnd: boolean): string {
    const response = this.openResponse(id, READ_LINE_LINES);
    const end = response.unread.indexOf('\n');
    const line = end < 0 ? response.unread : response.unread.slice(0, end + 1);
    response.unread = response.unread.slice(line.length);
    return withoutEnd ? line.replace(/\r?\n$/, '') : line;
  }

  readText(id: number | null, length: number | null): string {
    const response = this.openResponse(id, READ_TEXT_LINES);
    const text = length === null ? response.unread : response.unread.slice(0, length);
    response.unread = response.unread.slice(text.length);
    return text;
  }

  endRequest(id: number | null): void {
    this.openRequest(id).connection.close();
    this.requests.delete(id!);
  }

  endResponse(id: number | null): void {
    const response = id === null ? undefined : this.responses.get(id);
    if (response === undefined) return;
    response.connection.close();
    this.responses.delete(id!);
  }

  hostAddress(name: string | null): string {
    const host = name ?? this.network?.hostName() ?? '';
    this.requireResolve(host);
    const address = this.network?.addressOf(host) ?? null;
    if (address === null) throw raised(oracleError(ORACLE_ERRORS.ORA_29257, host), linesOf(NAMES_UNIT, NAMES_LINES));
    return address;
  }

  nameOfAddress(address: string | null): string {
    if (address === null) {
      const own = this.network?.hostName() ?? '';
      this.requireResolve(own);
      return own;
    }
    this.requireResolve(address);
    const name = this.network?.nameOf(address) ?? null;
    if (name === null) throw raised(oracleError(ORACLE_ERRORS.ORA_29257, address), linesOf(NAMES_UNIT, NAMES_LINES));
    return name;
  }

  endSession(): void {
    for (const { connection } of [...this.requests.values(), ...this.responses.values()]) connection.close();
    this.requests.clear();
    this.responses.clear();
  }

  private requireResolve(host: string): void {
    if (!this.gate.allows(host, null, ['resolve'])) throw raised(ORACLE_ERRORS.ORA_24247, linesOf(NAMES_UNIT, NAMES_LINES));
  }

  private dial(url: string | null, method: string, httpVersion: string): OpenRequest {
    const { host, port, target } = parseUrl(url);
    if (!this.gate.allows(host, port, HTTP_PRIVILEGES)) throw new HttpTrouble(ORACLE_ERRORS.ORA_24247);
    const address = this.network?.addressOf(host) ?? null;
    if (address === null) throw new HttpTrouble(ORACLE_ERRORS.ORA_12545);
    const connection = this.network?.open(address, port) ?? null;
    if (connection === null) throw new HttpTrouble(ORACLE_ERRORS.ORA_12541);
    const headers = new Map([['Host', port === HTTP_PORT ? host : `${host}:${port}`], ['Connection', 'close']]);
    return { connection, question: { method, target, httpVersion, headers } };
  }

  private silence(answer: 'CLOSED' | 'SILENT'): string {
    return answer === 'CLOSED' ? ORACLE_ERRORS.ORA_29259 : ORACLE_ERRORS.ORA_29276;
  }

  private openRequest(id: number | null): OpenRequest {
    const request = id === null ? undefined : this.requests.get(id);
    if (request === undefined) throw requestFailed(ORACLE_ERRORS.ORA_29261, []);
    return request;
  }

  private openResponse(id: number | null, lines: readonly number[]): OpenResponse {
    const response = id === null ? undefined : this.responses.get(id);
    if (response === undefined) throw requestFailed(ORACLE_ERRORS.ORA_29261, lines);
    if (response.unread === '') throw raised(ORACLE_ERRORS.ORA_29266, linesOf(HTTP_UNIT, lines));
    return response;
  }
}
