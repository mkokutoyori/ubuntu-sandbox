import type { AsaArgs } from '@/cli/vendors/asa/asaCommandSpec';
import type { AsaBfdHost, AsaBfdNeighborFilter } from '@/cli/vendors/asa/asaBfdFamily';
import { bfdSessionDetail } from '@/network/devices/shells/cli/bfdDetail';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { BfdDropReason, BfdPacketFamily } from '@/network/bfd/BfdDropCounters';
import { DEFAULT_BFD_SLOW_TIMERS_MS, detectionTimeMs, type BfdAuthenticationType, type BfdSessionRuntime } from '@/network/bfd/types';
import { cidrPrefixLength } from '@/network/core/ip';
import { IPv6Address } from '@/network/core/types';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import type { AsaBfdHop, AsaBfdTemplate } from '../bfd/AsaBfd';
import { clearKey } from './AsaOspfCommands';

const RATE_MS = [50, 999] as const;
const MICROSECONDS_PER_MILLISECOND = 1000;
const LONGEST_KEY = 17;
const KEY_STRING = /^[A-Za-z][A-Za-z0-9]*$/;
const BFD_MODE = 'config-bfd';
const CLIENT = 'BGP';
const DROP_LABEL_WIDTH = 30;
const ADDRESS_WIDTH = 15;

const addressCell = (address: string): string => `${padToWidth(address, ADDRESS_WIDTH)} `;

const DROP_ROWS: ReadonlyArray<readonly [BfdDropReason, string]> = [
  ['invalid-ttl', 'Invalid TTL'], ['not-configured', 'BFD Not Configured'], ['no-adjacency', 'No BFD Adjacency'], ['invalid-header', 'Invalid Header Bits'],
  ['invalid-discriminator', 'Invalid Discriminator'], ['admin-down', 'Session AdminDown'], ['auth-version', 'Authen invalid BFD ver'], ['auth-length', 'Authen invalid len'],
  ['auth-sequence', 'Authen invalid seq'], ['auth-failed', 'Authen failed'],
];
const DROP_COLUMNS: ReadonlyArray<readonly [BfdPacketFamily, string, number]> = [['ipv4', 'IPV4', 5], ['ipv6', 'IPV6', 5], ['ipv4-multihop', 'IPV4-M', 7], ['ipv6-multihop', 'IPV6-M', 6]];

export class AsaBfdCommands implements AsaBfdHost {
  private selected?: string;

  constructor(private readonly fw: AsaFirewall, private readonly cli: { readonly selectedPort: () => string; readonly enter: (mode: string) => void }) {}

  private get settings() { return this.fw.bfdSettings(); }

  private applied(): string { this.settings.apply(); return ''; }

  interval({ tx, rx, multiplier }: AsaArgs, present: boolean): string {
    const held = this.settings.interfaceSettings(this.cli.selectedPort());
    const typed = { txMs: Number(tx), rxMs: Number(rx), multiplier: Number(multiplier) };
    if (!present) {
      const { timers } = held;
      if (timers === undefined || (tx !== undefined && (timers.txMs !== typed.txMs || timers.rxMs !== typed.rxMs || timers.multiplier !== typed.multiplier))) return ASA_INVALID_INPUT;
    }
    held.timers = present ? typed : undefined;
    if (present) held.template = undefined;
    return this.applied();
  }

  interfaceTemplate(name: string | undefined, present: boolean): string {
    const held = this.settings.interfaceSettings(this.cli.selectedPort());
    if (!present && (held.template === undefined || (name !== undefined && held.template !== name))) return ASA_INVALID_INPUT;
    held.template = present ? name : undefined;
    if (present) held.timers = undefined;
    return this.applied();
  }

  echo(on: boolean): string {
    this.settings.interfaceSettings(this.cli.selectedPort()).echo = on ? true : undefined;
    return this.applied();
  }

  slowTimers(milliseconds: string | undefined): string {
    this.settings.slowTimersMs = milliseconds === undefined ? DEFAULT_BFD_SLOW_TIMERS_MS : Number(milliseconds);
    return this.applied();
  }

  map(family: 'ipv4' | 'ipv6', { destination, source, template }: AsaArgs, present: boolean): string {
    const { maps } = this.settings;
    for (const prefix of [destination, source]) if (cidrPrefixLength(prefix!, family === 'ipv6') === null) return ASA_INVALID_INPUT;
    const at = maps.findIndex((each) => each.family === family && each.destination === destination && each.source === source);
    if (!present && (at < 0 || maps[at].template !== template)) return ASA_INVALID_INPUT;
    const entry = { family, destination: destination!, source: source!, template: template! };
    maps.splice(at < 0 ? maps.length : at, at < 0 ? 0 : 1, ...(present ? [entry] : []));
    return this.applied();
  }

  template(hop: AsaBfdHop, name: string, present: boolean): string {
    const { templates } = this.settings;
    const held = templates.get(name);
    if (held === undefined ? !present : held.hop !== hop || (!present && this.fw.failover().settings.healthTemplate === name)) return ASA_INVALID_INPUT;
    if (!present) { templates.delete(name); return this.applied(); }
    if (held === undefined) templates.set(name, { name, hop });
    this.selected = name;
    this.cli.enter(BFD_MODE);
    return '';
  }

  private change(edit: (template: AsaBfdTemplate) => void | string): string {
    const template = this.settings.templates.get(this.selected ?? '');
    if (template === undefined) return ASA_INVALID_INPUT;
    const refusal = edit(template);
    return typeof refusal === 'string' ? refusal : this.applied();
  }

  templateInterval(text: string | undefined): string {
    if (text === undefined) return this.change((template) => { template.interval = undefined; });
    const words = WordCursor.of(text);
    const microseconds = words.accept('microseconds');
    const [least, most] = RATE_MS.map((bound) => bound * (microseconds ? MICROSECONDS_PER_MILLISECOND : 1));
    const inside = (low: number, high: number) => (word: string): number | undefined => (/^\d+$/.test(word) && Number(word) >= low && Number(word) <= high ? Number(word) : undefined);
    const rate = (): number => words.require(inside(least, most));
    const both = words.accept('both');
    if (!both) words.expect('min-tx');
    const tx = rate();
    if (!both) words.expect('min-rx');
    const rx = both ? tx : rate();
    const multiplier = words.accept('multiplier') ? words.require(inside(3, 50)) : undefined;
    words.finish();
    return this.change((template) => { template.interval = { microseconds, both, tx, rx, multiplier }; });
  }

  templateAuthentication(type: BfdAuthenticationType | undefined, text: string | undefined): string {
    if (type === undefined || text === undefined) return this.change((template) => { template.authentication = undefined; });
    const typed = /^(.*\S)\s+key-id\s+(\d{1,3})$/.exec(text);
    if (typed === null || Number(typed[2]) > 255) return ASA_INVALID_INPUT;
    const secret = clearKey(typed[1], LONGEST_KEY);
    if (!KEY_STRING.test(secret)) return ASA_INVALID_INPUT;
    return this.change((template) => { template.authentication = { type, keyId: Number(typed[2]), secret }; });
  }

  templateEcho(on: boolean): string {
    return this.change((template) => {
      if (template.hop === 'multi-hop') return ASA_INVALID_INPUT;
      template.echo = on ? true : undefined;
      return undefined;
    });
  }

  private sessions(): readonly BfdSessionRuntime[] { return this.fw.getBfdAgent().listSessions(); }

  private portNamed(nameif: string): string | undefined { return this.fw.nameifHolder(nameif); }

  private row(ours: string, theirs: string, discriminators: string, heard: string, holdown: string, state: string, iface: string): string {
    return `${addressCell(ours)}${addressCell(theirs)}${padToWidth(discriminators, 14)}${padToWidth(heard, 9)}${padToWidth(holdown, 24)}${padToWidth(state, 6)}${iface}`.trimEnd();
  }

  private listed({ iface, neighborIp, multihopSource }: BfdSessionRuntime, { by, value }: AsaBfdNeighborFilter): boolean {
    const six = IPv6Address.tryParse(neighborIp) !== null;
    if (by === 'interface') return iface === this.portNamed(value ?? '');
    if (by === undefined || by === 'client' || by === 'details') return true;
    const named = six ? IPv6Address.tryParse(value ?? '')?.toString() : value;
    return six === by.endsWith('ipv6') && (multihopSource !== null) === by.startsWith('multihop') && neighborIp === named;
  }

  neighbors(filter: AsaBfdNeighborFilter): string {
    if (filter.by === 'interface' && this.portNamed(filter.value ?? '') === undefined) return ASA_INVALID_INPUT;
    const rows = this.sessions().filter((session) => this.listed(session, filter)).flatMap((session) => {
      const { iface, neighborIp, localDiscriminator, remoteDiscriminator, state, remoteState, detectMultiplier, remoteDetectMultiplier, multihopSource } = session;
      const ours = multihopSource ?? this.settings.localAddress(iface, neighborIp) ?? '';
      const line = this.row(ours, neighborIp, `${localDiscriminator}/${remoteDiscriminator}`, remoteState === 'down' ? '0' : '1', `${detectionTimeMs(session)} (${remoteDetectMultiplier || detectMultiplier} )`,
        state === 'up' ? 'Up' : 'Down', this.fw.getZoneTable().zoneOf(iface) ?? iface);
      return filter.by === 'details' ? [line, ...bfdSessionDetail(session, [CLIENT])] : [line];
    });
    return rows.length === 0 ? '' : [this.row('OurAddr', 'NeighAddr', 'LD/RD', 'RH', 'Holdown(mult)', 'State', 'Int'), ...rows].join('\n');
  }

  summary(by: 'client' | 'session' | undefined): string {
    const all = this.sessions();
    const line = (label: string, sessions: readonly BfdSessionRuntime[]): string => {
      const up = sessions.filter(({ state }) => state === 'up').length;
      return `${padToWidth(label, 16)}${[sessions.length, up, sessions.length - up].map((count) => padToWidth(String(count), 8)).join('')}`.trimEnd();
    };
    const title = by === 'client' ? 'Client' : by === 'session' ? 'Protocol' : '';
    const six = (session: BfdSessionRuntime): boolean => IPv6Address.tryParse(session.neighborIp) !== null;
    const families = ([['IPV4', all.filter((session) => !six(session))], ['IPV6', all.filter(six)]] as const).filter(([, sessions]) => sessions.length > 0);
    const detail = by === undefined || all.length === 0 ? [] : by === 'client' ? [line(CLIENT, all)] : families.map(([label, sessions]) => line(label, sessions));
    return [`${padToWidth(title, 16)}${padToWidth('Session', 8)}${padToWidth('Up', 8)}Down`, ...detail, line('Total', all)].join('\n');
  }

  showDrops(): string {
    const { drops } = this.fw.getBfdAgent();
    const row = (label: string, cells: readonly string[]): string => `${padToWidth(label, DROP_LABEL_WIDTH)}${cells.map((cell, at) => padToWidth(cell, DROP_COLUMNS[at][2])).join('')}`.trimEnd();
    return ['BFD Drop Statistics', row('', DROP_COLUMNS.map(([, title]) => title)),
      ...DROP_ROWS.map(([reason, label]) => row(label, DROP_COLUMNS.map(([family]) => String(drops.count(reason, family)))))].join('\n');
  }

  showMaps(): string {
    return this.settings.maps.flatMap(({ destination, source, template }) => {
      const authentication = this.settings.templates.get(template)?.authentication;
      return [`Destination: ${destination}`, ` Source: ${source}`, ` Template: ${template}`, ...(authentication === undefined ? [] : [` Authentication(Type): ${authentication.type}`])];
    }).join('\n');
  }

  clearCounters({ ld, nameif, address, address6 }: AsaArgs): string {
    const agent = this.fw.getBfdAgent();
    if (ld !== undefined) agent.clearCounters({ localDiscriminator: Number(ld) });
    else if (nameif !== undefined) {
      const iface = this.portNamed(nameif);
      if (iface === undefined) return ASA_INVALID_INPUT;
      agent.clearCounters({ iface });
    } else if (address !== undefined) agent.clearCounters({ neighborIp: address });
    else if (address6 !== undefined) {
      const neighborIp = IPv6Address.tryParse(address6)?.toString();
      if (neighborIp === undefined) return ASA_INVALID_INPUT;
      agent.clearCounters({ neighborIp });
    } else agent.clearCounters();
    return '';
  }
}
