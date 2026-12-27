import { DnsClass, RRType } from '@/network/dns/wire/RRType';
import { DnsRcode } from '@/network/dns/wire/DnsHeaderFlags';
import type { DnsMessage } from '@/network/dns/wire/DnsMessage';
import type { ResourceRecord, ResourceRecordData } from '@/network/dns/wire/ResourceRecord';
import { isIpLiteral, ptrQName, rcodeFromWire, rrClassFromName, rrTypeFromName, type DnsQueryFn } from '@/network/dns/compat/DnsWireCompat';
import type { NslookupInterpreter, NslookupReply } from '@/network/dns/tools/NslookupInterpreter';
import { bindVersionOf } from '../../bind9/BindVersion';
import { nameserversToAsk, searchCandidates, type AddressFamilies } from '../../nss/ResolvConf';
import { formatAnswerLines, isDisplayableRecord } from './RecordFormat';
import { DIG_NO_SERVERS } from './DigRunner';

export interface BindNslookupHost {
  readonly query: DnsQueryFn;
  readonly nameservers: readonly string[];
  readonly families: AddressFamilies;
  readonly search?: readonly string[];
  readonly ndots?: number;
  readonly resolveServer?: (name: string) => Promise<string | null>;
}

export interface NslookupResult {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export const NSLOOKUP_USAGE = [
  'Usage:',
  '   nslookup [-opt ...]             # interactive mode using default server',
  "   nslookup [-opt ...] - server    # interactive mode using 'server'",
  "   nslookup [-opt ...] host        # just look up 'host' using default server",
  "   nslookup [-opt ...] host server # just look up 'host' using 'server'",
].join('\n');

const NAMESERVER_PORT = 53;
const MAX_PORT = 0xffff;
const DEFAULT_TRIES = 3;
const DEFAULT_TIMEOUT_SECONDS = 5;
const UNIMPLEMENTED_COMMANDS: ReadonlySet<string> = new Set(['finger', 'root', 'ls', 'view']);

class UnknownServer extends Error {
  constructor(readonly server: string) { super(`nslookup: couldn't get address for '${server}': not found`); }
}

export class BindNslookup implements NslookupInterpreter {
  private serverName = '';
  private serverAddress = '';
  private otherServers: readonly string[] = [];
  private type: string | null = null;
  private className = 'IN';
  private port = NAMESERVER_PORT;
  private timeoutSeconds = DEFAULT_TIMEOUT_SECONDS;
  private tries = DEFAULT_TRIES;
  private recurse = true;
  private tcp = false;
  private searches = true;
  private search: readonly string[];
  private ndots: number;
  private answeredBy = '';
  private unansweredAttempts: readonly string[] = [];
  private failed = false;
  private replied = false;

  constructor(private readonly host: BindNslookupHost) {
    this.askFirst(nameserversToAsk(host.nameservers, host.families));
    this.search = host.search ?? [];
    this.ndots = host.ndots ?? 1;
  }

  private askFirst([first, ...others]: readonly string[]): void {
    this.serverName = first;
    this.serverAddress = first;
    this.otherServers = others;
  }

  get exitCode(): number { return this.replied && !this.failed ? 0 : 1; }

  bannerLines(): Promise<string[]> { return Promise.resolve([]); }

  async interpret(line: string): Promise<NslookupReply> {
    const [command, argument] = line.split(/[ \t\r\n]+/).filter(Boolean);
    if (command === undefined) return { lines: [], exit: false };
    const verb = command.toLowerCase();
    if (verb === 'exit') return { lines: [], exit: true };
    try {
      return { lines: await this.perform(verb, command, argument), exit: false };
    } catch (error) {
      if (error instanceof UnknownServer) return { lines: [error.message], exit: true };
      throw error;
    }
  }

  private async perform(verb: string, command: string, argument: string | undefined): Promise<string[]> {
    if (verb === 'set' && argument !== undefined) return this.set(argument);
    if (verb === 'server' || verb === 'lserver') {
      if (argument !== undefined) await this.useServer(argument);
      return this.serverLines();
    }
    if (verb === 'help' || verb === '?') return [`The '${command}' command is not yet implemented.`];
    if (UNIMPLEMENTED_COMMANDS.has(verb)) return [`The '${command}' command is not implemented.`];
    return this.lookup(command);
  }

  async useServer(name: string): Promise<void> {
    const address = isIpLiteral(name) ? name : await this.host.resolveServer?.(name) ?? null;
    if (address === null) throw new UnknownServer(name);
    this.serverName = name;
    this.serverAddress = address;
    this.otherServers = [];
  }

  private serverLines(): string[] {
    return [`Default server: ${this.serverName}`, `Address: ${this.serverAddress}#${this.port}`];
  }

  private settings(): string[] {
    return [
      ...this.serverLines(), '', 'Set options:',
      `  ${this.tcp ? 'vc' : 'novc'}\t\t\tnodebug\t\tnod2`,
      `  ${this.searches ? 'search' : 'nosearch'}\t\t${this.recurse ? 'recurse' : 'norecurse'}`,
      `  timeout = ${this.timeoutSeconds}\t\tretry = ${this.tries}\tport = ${this.port}\tndots = ${this.ndots}`,
      `  querytype = ${(this.type ?? 'A').padEnd(8)}\tclass = ${this.className}`,
      `  srchlist = ${this.search.join('/')}`,
    ];
  }

  set(option: string): string[] {
    const separator = option.indexOf('=');
    const name = (separator < 0 ? option : option.slice(0, separator)).toLowerCase();
    return separator < 0 ? this.flag(name, option) : this.assign(name, option.slice(separator + 1), option);
  }

  private flag(name: string, option: string): string[] {
    const wanted = name.startsWith('no') ? name.slice(2) : name;
    const on = wanted === name;
    const is = (full: string, shortest: number): boolean => wanted.length >= shortest && full.startsWith(wanted);
    if (on && is('all', 3)) return this.settings();
    if (is('recurse', 3)) this.recurse = on;
    else if (is('defname', 3) || is('search', 3)) this.searches = on;
    else if (is('vc', 2)) this.tcp = on;
    else if (is('debug', 3) || is('d2', 2)) return on ? [`nslookup: 'set ${option}' is not implemented in this simulator`] : [];
    else if (!is('fail', 3) && !(on && is('sil', 3))) return [`*** Invalid option: ${option}`];
    return [];
  }

  private assign(name: string, value: string, option: string): string[] {
    switch (name) {
      case 'type': case 'ty': case 'querytype': case 'query': case 'qu': case 'q':
        if (rrTypeFromName(value) === null) return [`unknown query type: ${value}`];
        this.type = value;
        return [];
      case 'class': case 'cl':
        if (rrClassFromName(value) === null) return [`unknown query class: ${value}`];
        this.className = value;
        return [];
      case 'domain': case 'do': this.search = [value]; this.searches = true; return [];
      case 'port': case 'po': return this.number(value, 'port', MAX_PORT, (port) => { this.port = port; });
      case 'timeout': case 't': return this.number(value, 'timeout', 0xffffffff, (seconds) => { this.timeoutSeconds = seconds; });
      case 'retry': case 'ret': return this.number(value, 'tries', 0x7fffffff, (tries) => { this.tries = tries; });
      case 'ndots': return this.number(value, 'ndots', 128, (ndots) => { this.ndots = ndots; });
      default: return [`*** Invalid option: ${option}`];
    }
  }

  private number(text: string, description: string, maximum: number, accept: (value: number) => void): string[] {
    const whole = /^\d+$/.test(text);
    if (!whole || Number(text) > maximum) return [`invalid ${description} '${text}': ${whole ? 'out of range' : 'not a valid number'}`];
    accept(Number(text));
    return [];
  }

  async lookup(name: string): Promise<string[]> {
    const reverse = isIpLiteral(name);
    const asked = reverse ? ptrQName(name) : name;
    const candidates = this.searches && !reverse ? searchCandidates(name, this.search, this.ndots) : [asked];
    const type = reverse ? 'PTR' : this.type ?? 'A';
    let question = candidates[0];
    let reply: DnsMessage | readonly string[] = await this.exchange(question, type);
    for (let index = 1; index < candidates.length && 'flags' in reply && reply.flags.rcode === DnsRcode.NXDOMAIN; index++) {
      question = candidates[index];
      reply = await this.exchange(question, type);
    }
    if (!('flags' in reply)) {
      this.failed = true;
      return [...reply, DIG_NO_SERVERS];
    }
    this.replied = true;
    const lines = [...this.unansweredAttempts, `Server:\t\t${this.answeredBy === this.serverAddress ? this.serverName : this.answeredBy}`, `Address:\t${this.answeredBy}#${this.port}`, ''];
    if (reply.flags.rcode !== DnsRcode.NOERROR) {
      this.failed = true;
      return [...lines, `** server can't find ${question.replace(/(.)\.$/, '$1')}: ${rcodeFromWire(reply.flags.rcode)}`];
    }
    return [...lines, ...await this.printed(name, question, type, reply)];
  }

  private async printed(name: string, question: string, type: string, reply: DnsMessage): Promise<string[]> {
    const lines = reply.flags.aa ? [] : ['Non-authoritative answer:'];
    const answers = reply.answers.filter(isDisplayableRecord);
    lines.push(...formatAnswerLines(answers));
    const defaultLookup = this.type === null && type === 'A';
    if (!defaultLookup) {
      if (answers.length === 0) lines.push(`*** Can't find ${name}: No answer`);
      if (!reply.flags.aa && !['A', 'AAAA'].includes(type.toUpperCase())) {
        lines.push('', 'Authoritative answers can be found from:', ...formatAnswerLines([...reply.authorities, ...reply.additionals].filter(isDisplayableRecord), false));
      }
      return lines;
    }
    const canonical = followAliases(question, answers);
    const second = await this.exchange(canonical, 'AAAA');
    if (!('flags' in second)) {
      this.failed = true;
      return [...lines, ...second, DIG_NO_SERVERS];
    }
    if (second.flags.rcode !== DnsRcode.NOERROR) {
      this.failed = true;
      return [...lines, `** server can't find ${canonical.replace(/(.)\.$/, '$1')}: ${rcodeFromWire(second.flags.rcode)}`];
    }
    lines.push(...this.unansweredAttempts);
    const sixes = second.answers.filter(isDisplayableRecord);
    if (sixes.length > 0) return [...lines, ...formatAnswerLines(sixes)];
    return answers.length === 0 ? [...lines, `*** Can't find ${canonical}: No answer`] : lines;
  }

  private async exchange(name: string, type: string): Promise<DnsMessage | readonly string[]> {
    const communications: string[] = [];
    const rotation = [...Array<string>(Math.max(1, this.tries)).fill(this.serverAddress), ...this.otherServers];
    for (const address of rotation) {
      let refused = false;
      const message = await this.host.query(address, name, type.toUpperCase(), this.timeoutSeconds * 1000, {
        recursionDesired: this.recurse, tcp: this.tcp || type.toUpperCase() === 'ANY', port: this.port,
        qclass: rrClassFromName(this.className) ?? DnsClass.IN, onTransportFailure: () => { refused = true; },
      });
      if (message !== null) {
        this.answeredBy = address;
        this.unansweredAttempts = communications;
        return message;
      }
      communications.push(`;; communications error to ${address}#${this.port}: ${refused ? 'connection refused' : 'timed out'}`);
    }
    return communications;
  }
}

function followAliases(name: string, records: readonly ResourceRecord<ResourceRecordData>[]): string {
  const plain = (text: string): string => text.replace(/\.$/, '').toLowerCase();
  let current = name;
  for (let hops = 0; hops <= records.length; hops++) {
    const alias = records.find((record) => record.data.type === RRType.CNAME && plain(record.name) === plain(current));
    if (alias === undefined || alias.data.type !== RRType.CNAME) break;
    current = alias.data.cname;
  }
  return current;
}

export async function executeNslookup(args: readonly string[], host: BindNslookupHost, stdin = ''): Promise<NslookupResult> {
  const session = new BindNslookup(host);
  const lines: string[] = [];
  let asked: string | null = null;
  let interactive = false;
  const settled = (exitCode: number, stderr = ''): NslookupResult => ({ output: lines.join('\n'), stderr, exitCode });
  try {
    for (const [index, word] of args.entries()) {
      if (/^-ver/i.test(word)) return settled(0, `nslookup ${bindVersionOf('dnsutils')}`);
      if (word === '-') interactive = true;
      else if (word.startsWith('-')) lines.push(...session.set(word.slice(1)));
      else if (asked === null && !interactive) asked = word;
      else if (index < args.length - 1) return settled(1, NSLOOKUP_USAGE);
      else await session.useServer(word);
    }
    if (asked !== null) lines.push(...await session.lookup(asked));
    for (const line of asked === null ? stdin.split('\n') : []) {
      const { lines: printed, exit } = await session.interpret(line);
      lines.push(...printed);
      if (exit) break;
    }
  } catch (error) {
    if (!(error instanceof UnknownServer)) throw error;
    return settled(1, error.message);
  }
  lines.push('');
  return settled(session.exitCode);
}
