import type { AsaFailoverHost } from '@/cli/vendors/asa/asaFailoverFamily';
import { cidrPrefixLength, inSameSubnet, isValidIPv4, isValidIPv6, isValidSubnetMask } from '@/network/core/ip';
import { MACAddress } from '../../../../../core/types';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_FAILOVER_DISABLED, ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { DEFAULT_INTERFACE_TIMERS, DEFAULT_LINK_STATE_MS, DEFAULT_UNIT_TIMERS, REPLICATION_RATES, type FailoverUnit, type PollTimers } from '../failover/AsaFailoverSettings';
import { sameNetwork6 } from '../ipv6/AsaIpv6';
import { FailoverViews } from '../failover/FailoverViews';

const HOLD_POLLS_UNIT = 3;
const HOLD_POLLS_INTERFACE = 5;
const LONGEST_RECONNECT_HOURS = 1193;
const MOST_INTERFACES = 1025;
const MATE_WORDS = ['active', 'standby', 'mate'];
const PROMPT_WORDS = ['hostname', 'domain', 'context', 'slot', 'state', 'priority'];

type Setting = (words: WordCursor, present: boolean) => void;

const ipv4 = (word: string): string | undefined => (isValidIPv4(word) ? word : undefined);
const between = (least: number, most: number) => (word: string): number | undefined => (
  /^\d{1,5}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);

interface TimerRange { readonly seconds: readonly [number, number]; readonly milliseconds?: readonly [number, number] }

const UNIT_POLL: TimerRange = { seconds: [1, 15], milliseconds: [200, 999] };
const UNIT_HOLD: TimerRange = { seconds: [1, 45], milliseconds: [800, 999] };
const INTERFACE_POLL: TimerRange = { seconds: [1, 15], milliseconds: [500, 999] };
const INTERFACE_HOLD: TimerRange = { seconds: [5, 75] };

function duration(words: WordCursor, { seconds, milliseconds }: TimerRange): number {
  if (words.accept('msec')) return milliseconds === undefined ? words.refuse() : words.require(between(...milliseconds));
  return words.require(between(...seconds)) * 1000;
}

export class AsaFailoverCommands implements AsaFailoverHost {
  private readonly views: FailoverViews;

  constructor(private readonly fw: AsaFirewall) { this.views = new FailoverViews(fw); }

  private get unit() { return this.fw.failover(); }

  private get settings() { return this.unit.settings; }

  failover(text: string | undefined, present: boolean): string {
    const words = WordCursor.of(text);
    if (words.done()) return this.unit.enable(present) ? '' : ASA_INVALID_INPUT;
    const setting = this.words.get(words.take());
    if (setting === undefined) return ASA_INVALID_INPUT;
    setting(words, present);
    words.finish();
    return '';
  }

  private readonly words: ReadonlyMap<string, Setting> = new Map<string, Setting>([
    ['lan', (words, present) => { this.lan(words, present); }],
    ['link', (words, present) => { this.link(words, present); }],
    ['interface', (words, present) => { this.linkAddress(words, present); }],
    ['interface-policy', (words, present) => { this.interfacePolicy(words, present); }],
    ['key', (words, present) => { this.key(words, present); }],
    ['ipsec', (words, present) => {
      words.expect('pre-shared-key');
      if (this.settings.key !== undefined && present) words.refuse();
      this.settings.ipsecKey = present ? this.secret(words) : dropped(words, undefined);
    }],
    ['mac', (words, present) => { this.virtualMac(words, present); }],
    ['polltime', (words, present) => { this.polltime(words, present); }],
    ['replication', (words, present) => {
      if (words.accept('rate')) { this.settings.replicationRate = present ? words.require(between(...REPLICATION_RATES)) : dropped(words, REPLICATION_RATES[1]); return; }
      words.expect('http');
      this.settings.replicatesHttp = present;
    }],
    ['health-check', (words, present) => { this.healthCheck(words, present); }],
    ['standby', (words, present) => { words.expect('config-lock'); this.settings.standbyLocked = present; }],
    ['timeout', (words, present) => { this.settings.reconnectSeconds = present ? words.require(reconnectTime) : dropped(words, 0); }],
    ['wait-disable', (_words, present) => { this.settings.waitDisabled = present; }],
  ]);

  private lan(words: WordCursor, present: boolean): void {
    if (words.accept('unit')) {
      if (!present) { words.rest(); this.settings.unit = 'secondary'; return; }
      this.settings.unit = words.require((word): FailoverUnit | undefined => (word === 'primary' || word === 'secondary' ? word : undefined));
      return;
    }
    words.expect('interface');
    if (!present) { words.rest(); this.settings.lan = undefined; return; }
    const name = words.take();
    const port = this.linkPort(words);
    this.settings.lan = { name, port };
    this.reserve(port);
  }

  private link(words: WordCursor, present: boolean): void {
    if (!present) { words.rest(); this.settings.link = undefined; return; }
    const name = words.take();
    const shared = this.settings.lan?.name === name ? this.settings.lan.port : undefined;
    const port = words.done() && shared !== undefined ? shared : this.linkPort(words);
    this.settings.link = { name, port };
    this.reserve(port);
  }

  private linkPort(words: WordCursor): string {
    const first = words.take();
    const port = this.fw.interfaceTyped(first) ?? (words.done() ? undefined : this.fw.interfaceTyped(`${first} ${words.take()}`));
    if (port === undefined || this.fw.getPort(port) === undefined || this.fw.getZoneTable().zoneOf(port) !== undefined) words.refuse();
    return port;
  }

  private reserve(port: string): void { this.fw.setInterfaceUp(port, true); }

  private linkAddress(words: WordCursor, present: boolean): void {
    words.expect('ip');
    const name = words.take();
    if (!present) { words.rest(); this.settings.linkAddresses.delete(name); return; }
    if (this.settings.lan?.name !== name && this.settings.link?.name !== name) words.refuse();
    if (words.peek()?.includes(':')) { this.ipv6LinkAddress(words, name); return; }
    const active = words.require(ipv4);
    const mask = words.require((word) => (isValidSubnetMask(word) ? word : undefined));
    words.expect('standby');
    const standby = words.require((word) => (isValidIPv4(word) && word !== active && inSameSubnet(word, active, mask) ? word : undefined));
    this.settings.linkAddresses.set(name, { active, standby, configured: `${active} ${mask}` });
    this.unit.refreshHealthCheck();
  }

  private ipv6LinkAddress(words: WordCursor, name: string): void {
    const configured = words.require((word) => (cidrPrefixLength(word, true) === null ? undefined : word.toLowerCase()));
    const length = cidrPrefixLength(configured, true)!;
    const active = configured.slice(0, configured.lastIndexOf('/'));
    words.expect('standby');
    const standby = words.require((word) => (isValidIPv6(word) && word.toLowerCase() !== active && sameNetwork6(word, active, length) ? word.toLowerCase() : undefined));
    this.settings.linkAddresses.set(name, { active, standby, configured });
    this.unit.refreshHealthCheck();
  }

  private healthCheck(words: WordCursor, present: boolean): void {
    words.expect('bfd');
    const template = words.require((word) => (this.fw.bfdSettings().templates.get(word)?.hop === 'single-hop' || !present ? word : undefined));
    if (!present && this.settings.healthTemplate !== template) words.refuse();
    this.settings.healthTemplate = present ? template : undefined;
    this.unit.refreshHealthCheck();
  }

  private interfacePolicy(words: WordCursor, present: boolean): void {
    if (!present) { words.rest(); this.settings.restoreDefaultPolicy(); return; }
    this.settings.interfacePolicy = words.require((word) => {
      const typed = /^(\d{1,4})(%?)$/.exec(word);
      if (typed === null) return undefined;
      const count = Number(typed[1]);
      const percent = typed[2] === '%';
      return count >= 1 && count <= (percent ? 100 : MOST_INTERFACES) ? { count, percent } : undefined;
    });
  }

  private key(words: WordCursor, present: boolean): void {
    if (!present) { words.rest(); this.settings.key = undefined; return; }
    if (this.settings.ipsecKey !== undefined) words.refuse();
    if (words.accept('hex')) { this.settings.key = words.require((word) => (/^[0-9a-f]{32}$/i.test(word) ? `hex ${word.toLowerCase()}` : undefined)); return; }
    this.settings.key = this.secret(words);
  }

  private secret(words: WordCursor): string {
    words.accept('0');
    return words.require((word) => (word.length <= 63 ? word : undefined));
  }

  private virtualMac(words: WordCursor, present: boolean): void {
    words.expect('address');
    const port = this.fw.interfaceTyped(words.take());
    if (port === undefined || this.fw.getPort(port) === undefined || this.fw.getVlanInterface(port) !== undefined) words.refuse();
    if (present) {
      const hardware = (word: string): MACAddress | undefined => { const mac = MACAddress.tryParse(word); return mac === null || mac.isGroup() ? undefined : mac; };
      this.settings.virtualMacs.set(port, { active: words.require(hardware), standby: words.require(hardware) });
    } else {
      words.rest();
      this.settings.virtualMacs.delete(port);
    }
    this.unit.refreshIdentity();
  }

  private polltime(words: WordCursor, present: boolean): void {
    if (words.accept('link-state')) {
      if (present) words.expect('msec');
      this.settings.linkStateMs = present ? words.require(between(300, 799)) : dropped(words, DEFAULT_LINK_STATE_MS);
    } else if (words.accept('interface')) {
      this.settings.interfaceTimers = present ? this.timers(words, INTERFACE_POLL, INTERFACE_HOLD, HOLD_POLLS_INTERFACE, 5000) : dropped(words, DEFAULT_INTERFACE_TIMERS);
    } else {
      words.accept('unit');
      this.settings.unitTimers = present ? this.timers(words, UNIT_POLL, UNIT_HOLD, HOLD_POLLS_UNIT, 3000) : dropped(words, DEFAULT_UNIT_TIMERS);
    }
    this.unit.restartTimers();
  }

  private timers(words: WordCursor, poll: TimerRange, hold: TimerRange, polls: number, leastHold: number): PollTimers {
    const pollMs = duration(words, poll);
    if (!words.accept('holdtime')) return { pollMs, holdMs: Math.max(leastHold, pollMs * polls) };
    const holdMs = duration(words, hold);
    if (holdMs < pollMs * polls) words.refuse();
    return { pollMs, holdMs };
  }

  switchRole(active: boolean): string {
    if (!this.settings.enabled) return ASA_INVALID_INPUT;
    this.unit.requestRole(active ? 'active' : 'standby');
    return '';
  }

  resetFailover(): string { this.unit.clearFailure(); return ''; }

  reloadStandby(): string { this.unit.reloadStandby(); return ''; }

  executeOn(text: string): string {
    const words = WordCursor.of(text);
    const target = words.require((word) => (MATE_WORDS.includes(word) ? word : undefined));
    if (words.done()) words.take();
    const line = words.rest();
    if (!this.settings.enabled) return ASA_FAILOVER_DISABLED;
    const here = target !== 'mate' && (target === 'active') === this.unit.isActive();
    return (here ? this.fw.shellForMate().execute(line) : this.unit.executeOnMate(line)) ?? '';
  }

  monitorInterface(nameif: string, on: boolean): string {
    const port = this.fw.nameifHolder(nameif);
    if (port === undefined || this.fw.getPort(port) === undefined) return ASA_INVALID_INPUT;
    const byDefault = this.fw.getVlanInterface(port) === undefined;
    if (on === byDefault) this.settings.monitoring.delete(nameif);
    else this.settings.monitoring.set(nameif, on);
    return '';
  }

  setPrompt(text: string | undefined): string {
    const typed = WordCursor.of(text);
    const chosen: string[] = [];
    while (!typed.done()) chosen.push(typed.require((word) => (PROMPT_WORDS.includes(word) && !chosen.includes(word) ? word : undefined)));
    this.fw.runningState().promptWords = chosen;
    return '';
  }

  writeStandby(): string {
    if (!this.unit.sendWholeConfiguration()) return this.settings.enabled ? '' : ASA_FAILOVER_DISABLED;
    return 'Beginning configuration replication: Sending to mate.\nEnd Configuration Replication to mate';
  }

  showFailover(): string { return this.views.overview(); }

  showFailoverState(): string { return this.views.state(); }

  showFailoverHistory(): string { return this.views.history(); }

  showFailoverInterface(): string { return this.views.links(); }

  showFailoverStatistics(): string { return this.views.statistics(); }

  showFailoverExec(text: string): string {
    const words = WordCursor.of(text);
    const target = words.require((word) => (MATE_WORDS.includes(word) ? word : undefined));
    words.finish();
    if (!this.settings.enabled) return ASA_FAILOVER_DISABLED;
    const here = target !== 'mate' && (target === 'active') === this.unit.isActive();
    const mode = here ? this.fw.shellForMate().modeWords() : this.unit.modeOnMate();
    const active = target === 'mate' ? !this.unit.isActive() : target === 'active';
    return mode === undefined ? '' : `${active ? 'Active' : 'Standby'} unit Failover EXEC is at ${mode} mode`;
  }

  showMonitorInterface(): string { return this.views.monitored(); }

  clearConfiguration(section: string | undefined): string {
    if (section === 'monitor-interface') this.settings.monitoring.clear();
    else if (section === 'prompt') this.fw.runningState().promptWords = [];
    else {
      this.unit.enable(false);
      this.settings.reset();
    }
    return '';
  }
}

function dropped<T>(words: WordCursor, value: T): T {
  words.rest();
  return value;
}

function reconnectTime(word: string): number | undefined {
  if (word === '-1') return -1;
  const typed = /^(\d{1,4})(?::(\d{1,2}))?(?::(\d{1,2}))?$/.exec(word);
  if (typed === null) return undefined;
  const [hours, minutes = 0, seconds = 0] = typed.slice(1).filter(Boolean).map(Number);
  return hours > LONGEST_RECONNECT_HOURS || minutes > 59 || seconds > 59 ? undefined : hours * 3600 + minutes * 60 + seconds;
}
