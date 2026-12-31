import type { AsaBfdHost } from '@/cli/vendors/asa/asaBfdFamily';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { BfdSessionRuntime } from '@/network/bfd/types';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';

const MICROSECONDS = 1000;
const RATE_MS: readonly [number, number] = [50, 999];
const MULTIPLIER: readonly [number, number] = [3, 50];
const DEFAULT_MULTIPLIER = 3;

const within = ([least, most]: readonly [number, number], scale = 1) => (word: string): number | undefined => (
  /^\d{1,6}$/.test(word) && Number(word) >= least * scale && Number(word) <= most * scale ? Number(word) / scale : undefined);

export class AsaBfdCommands implements AsaBfdHost {
  private selected = '';

  constructor(private readonly fw: AsaFirewall, private readonly selectedPort: () => string, private readonly modes: { enter(mode: 'config-bfd'): void }) {}

  template(name: string): string {
    this.fw.bfdTemplates.declare(name);
    this.selected = name;
    this.modes.enter('config-bfd');
    return '';
  }

  dropTemplate(name: string): string {
    if (this.fw.failover().settings.healthTemplate === name) return ASA_INVALID_INPUT;
    return this.fw.bfdTemplates.remove(name) ? '' : ASA_INVALID_INPUT;
  }

  templateInterval(text: string | undefined): string {
    if (text === undefined) { this.fw.bfdTemplates.setTimers(this.selected, undefined); return ''; }
    const words = WordCursor.of(text);
    const rate = within(RATE_MS, words.accept('microseconds') ? MICROSECONDS : 1);
    const both = words.accept('both');
    if (!both) words.expect('min-tx');
    const txMs = words.require(rate);
    if (!both) words.expect('min-rx');
    const rxMs = both ? txMs : words.require(rate);
    if (!both || !words.done()) words.expect('multiplier');
    const multiplier = both && words.done() ? DEFAULT_MULTIPLIER : words.require(within(MULTIPLIER));
    words.finish();
    this.fw.bfdTemplates.setTimers(this.selected, { txMs, rxMs, multiplier });
    return '';
  }

  private get timers() { return this.fw.dynamicRouting().bfdTimers; }

  interval(txMs: string | undefined, rxMs: string | undefined, multiplier: string | undefined): string {
    const port = this.selectedPort();
    if (txMs === undefined) {
      if (!this.timers.delete(port)) return ASA_INVALID_INPUT;
    } else {
      const timers = { txMs: Number(txMs), rxMs: Number(rxMs), multiplier: Number(multiplier) };
      this.timers.set(port, timers);
      this.fw.getBfdAgent().setInterfaceTimers(port, timers.txMs, timers.rxMs, timers.multiplier);
    }
    this.fw.dynamicRouting().applyBgp();
    return '';
  }

  interfaceLines(port: string): string[] {
    const held = this.timers.get(port);
    return held === undefined ? [] : [` bfd interval ${held.txMs} min_rx ${held.rxMs} multiplier ${held.multiplier}`];
  }

  private sessions(): readonly BfdSessionRuntime[] { return this.timers.size === 0 ? [] : this.fw.getBfdAgent().listSessions(); }

  private row(ours: string, theirs: string, discriminators: string, heard: string, holdown: string, state: string, iface: string): string {
    return `${padToWidth(ours, 16)}${padToWidth(theirs, 16)}${padToWidth(discriminators, 14)}${padToWidth(heard, 9)}${padToWidth(holdown, 24)}${padToWidth(state, 6)}${iface}`;
  }

  neighbors(detailed: boolean): string {
    const rows = this.sessions().flatMap((session) => {
      const { iface, neighborIp, localDiscriminator, remoteDiscriminator, state, remoteState, detectMultiplier } = session;
      const ours = this.fw.getInterfaceTable().get(iface)?.ip ?? '';
      const line = this.row(ours, neighborIp, `${localDiscriminator}/${remoteDiscriminator}`, remoteState === 'down' ? '0' : '1', `${(Math.max(session.requiredMinRxUs, session.remoteMinTxUs) / MICROSECONDS) * detectMultiplier} (${detectMultiplier} )`,
        state === 'up' ? 'Up' : 'Down', this.fw.getZoneTable().zoneOf(iface) ?? iface);
      return detailed ? [line, 'Session Host: Software',
        `MinTxInt: ${session.desiredMinTxUs}, MinRxInt: ${session.requiredMinRxUs}, Multiplier: ${detectMultiplier}`,
        `Received MinRxInt: ${session.remoteMinRxUs}, Received Multiplier: ${detectMultiplier}`, 'Registered protocols: BGP'] : [line];
    });
    return rows.length === 0 ? '' : [this.row('OurAddr', 'NeighAddr', 'LD/RD', 'RH', 'Holdown(mult)', 'State', 'Int'), ...rows].join('\n');
  }

  summary(bySession: boolean): string {
    const all = this.sessions();
    const up = all.filter(({ state }) => state === 'up').length;
    const counts = [all.length, up, all.length - up].map((count) => padToWidth(String(count), 8)).join('').trimEnd();
    return [`${padToWidth(bySession ? 'Protocol' : '', 16)}${padToWidth('Session', 8)}${padToWidth('Up', 8)}Down`, `${padToWidth(bySession ? 'IPV4' : 'Total', 16)}${counts}`].join('\n');
  }
}
