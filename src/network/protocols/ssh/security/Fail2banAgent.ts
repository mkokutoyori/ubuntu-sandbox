import { simulationNowMs } from '@/network/core/SystemClock';
import { IPAddress, IPv6Address, SubnetMask } from '@/network/core/types';
import { getDefaultScheduler, type IScheduler, type TimerHandle } from '@/events/Scheduler';

import type { Fail2banJailSettings } from './Fail2banJailConfig';
import { matchSshdLine } from './Fail2banSshdFilter';

export interface Fail2banLogSink {
  appendLog(line: string): void;
}

export interface Fail2banIptablesSink {
  execute(args: string[]): { exitCode: number };
}

export interface Fail2banJournalSink {
  log(action: string): void;
}

export interface Fail2banWatchedLogs {
  read(path: string): string | null;
  onWrite(path: string, listener: () => void): () => void;
}

export interface Fail2banAgentOptions {
  readonly jail?: Fail2banJailSettings | null;
  readonly isActive?: () => boolean;
  readonly scheduler?: IScheduler;
  readonly pid?: () => number | undefined;
  readonly clock?: () => number;
  readonly journal?: Fail2banJournalSink;
  readonly logs?: Fail2banWatchedLogs;
  readonly isOwnAddress?: (ip: string) => boolean;
}

export interface Fail2banBan {
  readonly ip: string;
  readonly bannedAt: number;
  readonly until: number;
}

interface FailTicket {
  firstTime: number;
  time: number;
  retry: number;
}

interface ConnectionState {
  pending: boolean;
  readonly users: Set<string>;
}

type IgnoreEntry = { readonly v4: IPAddress; readonly mask: SubnetMask } | { readonly v6: IPv6Address; readonly prefix: number };

const CHAIN_PREFIX = 'f2b-';
const BLOCKTYPE = ['REJECT', '--reject-with', 'icmp-port-unreachable'];
const SYSLOG_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const DEFAULT_FAIL2BAN_SSHD_JAIL: Fail2banJailSettings = {
  name: 'sshd', maxretry: 5, findtimeSeconds: 600, bantimeSeconds: 600,
  ignoreip: [], ignoreself: true, port: 'ssh', logpath: ['/var/log/auth.log'], mode: 'normal',
};

function parseIgnoreEntry(entry: string): IgnoreEntry | null {
  const [address, prefixText] = entry.split('/', 2);
  try {
    if (address.includes(':')) {
      return { v6: new IPv6Address(address), prefix: prefixText === undefined ? 128 : Number(prefixText) };
    }
    const prefix = prefixText === undefined ? 32 : Number(prefixText);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
    return { v4: new IPAddress(address), mask: SubnetMask.fromCIDR(prefix) };
  } catch {
    return null;
  }
}

function entryContains(entry: IgnoreEntry, ip: string): boolean {
  try {
    if ('v4' in entry) return !ip.includes(':') && entry.v4.isInSameSubnet(new IPAddress(ip), entry.mask);
    return ip.includes(':') && entry.v6.isInSameSubnet(new IPv6Address(ip), entry.prefix);
  } catch {
    return false;
  }
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

function isoSeconds(at: number): string {
  const d = new Date(at);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} `
    + `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function syslogTime(line: string, now: number): number | null {
  const stamp = /^(\w{3}) +(\d{1,2}) (\d\d):(\d\d):(\d\d) /.exec(line);
  if (stamp !== null) {
    const month = SYSLOG_MONTHS.indexOf(stamp[1]);
    if (month < 0) return null;
    const year = new Date(now).getUTCFullYear();
    const at = Date.UTC(year, month, Number(stamp[2]), Number(stamp[3]), Number(stamp[4]), Number(stamp[5]));
    return at > now + 24 * 3600 * 1000 ? Date.UTC(year - 1, month, Number(stamp[2]), Number(stamp[3]), Number(stamp[4]), Number(stamp[5])) : at;
  }
  const iso = /^(\d{4}-\d\d-\d\dT\S+) /.exec(line);
  if (iso === null) return null;
  const at = Date.parse(iso[1]);
  return Number.isFinite(at) ? at : null;
}

export class Fail2banAgent {
  private readonly pid: () => number | undefined;
  private readonly clock: () => number;
  private readonly active = new Map<string, Fail2banBan>();
  private readonly tickets = new Map<string, FailTicket>();
  private readonly connections = new Map<string, ConnectionState>();
  private readonly expiryTimers = new Map<string, TimerHandle>();
  private readonly offsets = new Map<string, number>();
  private readonly watchers: Array<() => void> = [];
  private readonly journal: Fail2banJournalSink | null;
  private readonly isActive: () => boolean;
  private readonly scheduler: IScheduler;
  private readonly logs: Fail2banWatchedLogs | null;
  private readonly isOwnAddress: (ip: string) => boolean;
  private jail: Fail2banJailSettings | null;
  private ignore: IgnoreEntry[] = [];
  private totalFailedCount = 0;
  private totalBannedCount = 0;
  private chainInstalled = false;

  constructor(
    private readonly iptables: Fail2banIptablesSink,
    private readonly log: Fail2banLogSink,
    opts: Fail2banAgentOptions = {},
  ) {
    this.pid = opts.pid ?? (() => undefined);
    this.clock = opts.clock ?? simulationNowMs;
    this.journal = opts.journal ?? null;
    this.isActive = opts.isActive ?? (() => true);
    this.scheduler = opts.scheduler ?? getDefaultScheduler();
    this.logs = opts.logs ?? null;
    this.isOwnAddress = opts.isOwnAddress ?? (() => false);
    this.jail = opts.jail === undefined ? DEFAULT_FAIL2BAN_SSHD_JAIL : opts.jail;
    this.ignore = this.parseIgnoreList();
    if (this.isActive()) this.watch();
  }

  get jailName(): string | null {
    return this.jail?.name ?? null;
  }

  dispose(): void {
    this.unwatch();
    for (const handle of this.expiryTimers.values()) this.scheduler.clear(handle);
    this.expiryTimers.clear();
  }

  consume(line: string): void {
    const jail = this.jail;
    if (jail === null || !this.isActive()) return;
    const found = matchSshdLine(line, jail.mode);
    if (found === null) return;
    const now = this.clock();
    let connection = this.connections.get(found.mlfid);
    if (connection === undefined && !found.forget) {
      connection = { pending: false, users: new Set() };
      this.connections.set(found.mlfid, connection);
    }
    if (found.user !== null) connection?.users.add(found.user);
    const promoted = connection !== undefined && (connection.pending || connection.users.size > 1);
    const counted = !found.gained && (!found.nofail || promoted);
    if (found.forget) this.connections.delete(found.mlfid);
    if (found.gained && connection !== undefined) connection.pending = false;
    if (!counted) return;
    if (found.host === null) {
      if (connection !== undefined && !found.forget) connection.pending = true;
      return;
    }
    if (connection !== undefined) connection.pending = false;
    this.addFailure(found.host, syslogTime(line, now) ?? now, now);
  }

  bannedIps(): readonly string[] {
    this.sweepExpired(this.clock());
    return Array.from(this.active.keys());
  }

  bans(): readonly Fail2banBan[] {
    this.sweepExpired(this.clock());
    return Array.from(this.active.values());
  }

  totalFailed(): number {
    return this.totalFailedCount;
  }

  currentlyFailed(): number {
    this.cleanupTickets(this.clock());
    return this.tickets.size;
  }

  totalBanned(): number {
    return this.totalBannedCount;
  }

  logFiles(): readonly string[] {
    return this.jail?.logpath ?? [];
  }

  ignoredAddresses(): readonly string[] {
    return this.jail?.ignoreip ?? [];
  }

  sweepExpired(now: number): readonly string[] {
    const lifted: string[] = [];
    for (const [ip, ban] of Array.from(this.active.entries())) {
      if (now < ban.until) continue;
      this.unban(ip, now);
      lifted.push(ip);
    }
    return lifted;
  }

  forceUnban(ip: string): boolean {
    if (!this.active.has(ip)) return false;
    this.unban(ip, this.clock());
    return true;
  }

  banIp(ip: string): boolean {
    if (this.jail === null || this.active.has(ip)) return false;
    this.ban(ip, this.clock());
    return true;
  }

  bantimeSeconds(): number {
    return this.jail?.bantimeSeconds ?? 0;
  }

  findtimeSeconds(): number {
    return this.jail?.findtimeSeconds ?? 0;
  }

  maxretry(): number {
    return this.jail?.maxretry ?? 0;
  }

  reconfigure(jail: Fail2banJailSettings | null): void {
    this.stop();
    this.jail = jail;
    this.ignore = this.parseIgnoreList();
    this.tickets.clear();
    this.connections.clear();
    this.totalFailedCount = 0;
    this.totalBannedCount = 0;
    if (jail === null) {
      for (const ip of Array.from(this.active.keys())) this.forget(ip);
      return;
    }
    const now = this.clock();
    for (const ban of Array.from(this.active.values())) {
      if (now >= ban.until) { this.forget(ban.ip); continue; }
      this.applyBan(ban.ip);
      this.totalBannedCount += 1;
      this.writeLog(now, 'fail2ban.actions', 'NOTICE', `Restore Ban ${ban.ip}`);
      this.journal?.log(`[${jail.name}] Restore Ban ${ban.ip}`);
    }
    this.watch();
  }

  stop(): void {
    this.unwatch();
    if (!this.chainInstalled || this.jail === null) return;
    const chain = this.chainName();
    this.iptables.execute(['-w', '-D', 'INPUT', '-p', 'tcp', '-m', 'multiport', '--dports', this.jail.port, '-j', chain]);
    this.iptables.execute(['-w', '-F', chain]);
    this.iptables.execute(['-w', '-X', chain]);
    this.chainInstalled = false;
  }

  private chainName(): string {
    return `${CHAIN_PREFIX}${this.jail?.name ?? 'sshd'}`;
  }

  private parseIgnoreList(): IgnoreEntry[] {
    return (this.jail?.ignoreip ?? []).map(parseIgnoreEntry).filter((entry): entry is IgnoreEntry => entry !== null);
  }

  private watch(): void {
    if (this.logs === null || this.jail === null) return;
    const findtimeMs = this.jail.findtimeSeconds * 1000;
    for (const path of this.jail.logpath) {
      const content = this.logs.read(path) ?? '';
      const stored = this.offsets.get(path) ?? 0;
      const start = content.length < stored ? 0 : stored;
      const cutoff = this.clock() - findtimeMs;
      const complete = content.lastIndexOf('\n') + 1;
      for (const line of content.slice(start, Math.max(start, complete)).split('\n')) {
        const at = syslogTime(line, this.clock());
        if (line !== '' && (at === null || at > cutoff)) this.consume(line);
      }
      this.offsets.set(path, Math.max(start, complete));
      this.watchers.push(this.logs.onWrite(path, () => this.readAppended(path)));
    }
  }

  private unwatch(): void {
    for (const off of this.watchers.splice(0)) off();
  }

  private readAppended(path: string): void {
    const content = this.logs?.read(path) ?? '';
    const offset = this.offsets.get(path) ?? 0;
    const start = content.length < offset ? 0 : offset;
    this.offsets.set(path, content.length);
    const fresh = content.slice(start);
    const complete = fresh.lastIndexOf('\n');
    if (complete < 0) { this.offsets.set(path, start); return; }
    this.offsets.set(path, start + complete + 1);
    for (const line of fresh.slice(0, complete).split('\n')) if (line !== '') this.consume(line);
  }

  private ignoredBy(ip: string): string | null {
    if (this.jail?.ignoreself && this.isOwnAddress(ip)) return 'ignoreself rule';
    return this.ignore.some((entry) => entryContains(entry, ip)) ? 'ip' : null;
  }

  private cleanupTickets(now: number): void {
    const findtimeMs = (this.jail?.findtimeSeconds ?? 0) * 1000;
    for (const [ip, ticket] of Array.from(this.tickets.entries())) {
      if (ticket.time + findtimeMs <= now) this.tickets.delete(ip);
    }
  }

  private addFailure(ip: string, at: number, now: number): void {
    const jail = this.jail;
    if (jail === null) return;
    this.sweepExpired(now);
    const ignoredBy = this.ignoredBy(ip);
    if (ignoredBy !== null) {
      this.writeLog(now, 'fail2ban.filter', 'INFO', `Ignore ${ip} by ${ignoredBy}`);
      return;
    }
    this.cleanupTickets(now);
    this.writeLog(now, 'fail2ban.filter', 'INFO', `Found ${ip} - ${isoSeconds(at)}`);
    const findtimeMs = jail.findtimeSeconds * 1000;
    const ticket = this.tickets.get(ip);
    if (ticket === undefined) {
      this.tickets.set(ip, { firstTime: at, time: at, retry: 1 });
    } else {
      if (at > ticket.time) {
        if (ticket.firstTime < at - findtimeMs) {
          ticket.retry = Math.round((ticket.retry / (at - ticket.firstTime)) * findtimeMs);
          ticket.firstTime = at - findtimeMs;
        }
        ticket.time = at;
      }
      ticket.retry += 1;
    }
    this.totalFailedCount += 1;
    if ((this.tickets.get(ip)?.retry ?? 0) < jail.maxretry) return;
    this.tickets.delete(ip);
    const existing = this.active.get(ip);
    if (existing === undefined) { this.ban(ip, now); return; }
    const sinceBan = (at - existing.bannedAt) / 1000;
    if (sinceBan >= 3) this.writeLog(now, 'fail2ban.actions', sinceBan < 60 ? 'NOTICE' : 'WARNING', `${ip} already banned`);
  }

  private ensureChain(): void {
    if (this.chainInstalled || this.jail === null) return;
    const chain = this.chainName();
    this.iptables.execute(['-w', '-N', chain]);
    this.iptables.execute(['-w', '-A', chain, '-j', 'RETURN']);
    this.iptables.execute(['-w', '-I', 'INPUT', '-p', 'tcp', '-m', 'multiport', '--dports', this.jail.port, '-j', chain]);
    this.chainInstalled = true;
  }

  private applyBan(ip: string): void {
    this.ensureChain();
    this.iptables.execute(['-w', '-I', this.chainName(), '1', '-s', ip, '-j', ...BLOCKTYPE]);
  }

  private ban(ip: string, now: number): void {
    const jail = this.jail;
    if (jail === null) return;
    const bantimeMs = jail.bantimeSeconds * 1000;
    this.active.set(ip, { ip, bannedAt: now, until: now + bantimeMs });
    this.totalBannedCount += 1;
    this.applyBan(ip);
    this.writeLog(now, 'fail2ban.actions', 'NOTICE', `Ban ${ip}`);
    this.journal?.log(`[${jail.name}] Ban ${ip}`);
    this.expiryTimers.set(ip, this.scheduler.setTimeout(() => this.sweepExpired(this.clock()), bantimeMs));
  }

  private forget(ip: string): void {
    this.active.delete(ip);
    const timer = this.expiryTimers.get(ip);
    if (timer !== undefined) this.scheduler.clear(timer);
    this.expiryTimers.delete(ip);
  }

  private unban(ip: string, now: number): void {
    if (this.chainInstalled) this.iptables.execute(['-w', '-D', this.chainName(), '-s', ip, '-j', ...BLOCKTYPE]);
    this.forget(ip);
    this.writeLog(now, 'fail2ban.actions', 'NOTICE', `Unban ${ip}`);
    this.journal?.log(`[${this.jail?.name ?? 'sshd'}] Unban ${ip}`);
  }

  private writeLog(at: number, logger: string, level: 'INFO' | 'NOTICE' | 'WARNING', message: string): void {
    const d = new Date(at);
    const stamp = `${isoSeconds(at)},${pad(d.getUTCMilliseconds(), 3)}`;
    this.log.appendLog(`${stamp} ${logger.padEnd(24)}[${this.pid() ?? 1717}]: ${level.padEnd(7)} [${this.jail?.name ?? 'sshd'}] ${message}`);
  }
}
