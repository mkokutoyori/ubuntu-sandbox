import { FLOW_EVENTS } from '../netflow/AsaNetflow';
import type { AsaServicePolicyHost } from '@/cli/vendors/asa/asaServicePolicyFamily';
import { DSCP_CODEPOINTS } from '@/network/core/IpHeaderFields';
import type { DnsInspectionSettings, DnsLengthLimit } from '../../../inspection/DnsInspection';
import type { TreatedFlow } from '../../../session/FlowTreatment';
import type { AsaFirewall } from '../AsaFirewall';
import { parseHost, parseNetwork } from '../acl/AsaAddress';
import { asaIcmpType, asaPortNumber, asaProtocol, asaProtocolNumber } from '../acl/AsaLiterals';
import { parsePortMatch } from '../acl/AsaService';
import { WordCursor } from '../acl/WordCursor';
import { parseAsaClock } from '../AsaClock';
import {
  ASA_INCOMPLETE, ASA_INVALID_INPUT, asaAccessListMissing, asaClassMapInUse, asaPolicyAlreadyApplied, asaSingleInspection,
} from '../AsaMessages';
import { CLASS_DEFAULT,
  CONNECTION_COUNTS, renderClassMatch,
  type AsaClassActions, type ConfiguredInspection, type AsaClassMap, type AsaClassMatch, type AsaDnsMap, type AsaPolicyMap, type AsaServicePolicies, type PolicyAttachment,
} from '../mpf/AsaServicePolicies';
import { ASA_INSPECTIONS, inspectionNamed } from '../mpf/AsaInspections';
import { DEFAULT_ESMTP_MAP } from '../mpf/inspection/AsaInspectPolicies';
import { POLICE_DIRECTIONS } from '../mpf/AsaPolicing';
import { ASA_TIMEOUT_NAMES, type AsaTimeoutName } from '../mpf/AsaTimeouts';
import type { AsaModeControl } from './AsaAccessCommands';

export const NAME_LIMIT = 40;
export const DESCRIPTION_LIMIT = 200;
export const MAXIMUM_CLASS_MAPS = 255;
export const RESERVED_NAME = /^(_internal|_default|class-default$)/;
const LONGEST = 1193 * 3600;
const CEILING = 2000000;

const wholeWithin = (least: number, most: number) => (word: string): number | undefined => (
  /^\d{1,7}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);

const rateWithin = (least: number, most: number) => (word: string): number | undefined => (
  /^\d{1,12}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);

const clockWithin = (least: number, most = LONGEST, zero = false) => (word: string): number | undefined => {
  const seconds = parseAsaClock(word);
  if (seconds === undefined) return undefined;
  return (seconds >= least && seconds <= most) || (zero && seconds === 0) ? seconds : undefined;
};

export class AsaServicePolicyCommands implements AsaServicePolicyHost {
  private classMap?: AsaClassMap;
  private policyMap?: AsaPolicyMap;
  private actions?: { readonly className: string; readonly settings: AsaClassActions };
  private dnsMap?: AsaDnsMap;

  constructor(private readonly fw: AsaFirewall, private readonly modes: AsaModeControl) {}

  private get policies(): AsaServicePolicies { return this.fw.servicePolicies(); }

  openClassMap(name: string): string {
    const known = this.policies.classMaps.get(name);
    if (known === undefined && (name.length > NAME_LIMIT || RESERVED_NAME.test(name) || this.policies.nameIsTaken(name) || this.policies.classCount >= MAXIMUM_CLASS_MAPS)) return ASA_INVALID_INPUT;
    this.forgetSelection();
    this.classMap = known ?? { name };
    this.policies.addClassMap(this.classMap);
    this.modes.enter('config-cmap');
    return '';
  }

  removeClassMap(name: string): string {
    if (!this.policies.nameIsTaken(name)) return ASA_INVALID_INPUT;
    if (this.policies.classIsReferenced(name)) return asaClassMapInUse(name);
    this.policies.dropClass(name);
    this.fw.accessPolicy().refresh();
    return '';
  }

  match(text: string, present: boolean): string {
    const selected = this.classMap!;
    const words = WordCursor.of(text);
    const match = this.parseMatch(words);
    words.finish();
    if (match.kind === 'access-list' && !this.fw.accessPolicy().lists.isUsable(match.acl)) return asaAccessListMissing(match.acl);
    if (!present) return this.withdrawMatch(selected, match);
    if (selected.match === undefined) selected.match = match;
    else if (selected.match.kind === 'default-inspection-traffic' && match.kind === 'access-list') selected.match = { ...selected.match, acl: match.acl };
    else if (match.kind === 'default-inspection-traffic' && selected.match.kind === 'access-list') selected.match = { ...match, acl: selected.match.acl };
    else if (renderClassMatch(selected.match).join() !== renderClassMatch(match).join()) return ASA_INVALID_INPUT;
    this.fw.accessPolicy().refresh();
    return '';
  }

  private withdrawMatch(selected: AsaClassMap, match: AsaClassMatch): string {
    const held = selected.match;
    if (held === undefined) return ASA_INVALID_INPUT;
    const [line] = renderClassMatch(match);
    if (!renderClassMatch(held).includes(line)) return ASA_INVALID_INPUT;
    if (held.kind !== 'default-inspection-traffic' || held.acl === undefined) selected.match = undefined;
    else selected.match = match.kind === 'access-list' ? { kind: held.kind } : { kind: 'access-list', acl: held.acl };
    this.fw.accessPolicy().refresh();
    return '';
  }

  private parseMatch(words: WordCursor): AsaClassMatch {
    if (words.accept('any')) return { kind: 'any' };
    if (words.accept('default-inspection-traffic')) return { kind: 'default-inspection-traffic' };
    if (words.accept('access-list')) return { kind: 'access-list', acl: words.take() };
    if (words.accept('port')) {
      const protocol = words.require((word) => (word === 'tcp' || word === 'udp' ? word : undefined));
      if (words.peek() !== undefined && words.peek() !== 'eq' && words.peek() !== 'range') { words.take(); words.refuse(); }
      return { kind: 'port', protocol, match: words.demand(() => parsePortMatch(words, protocol)) };
    }
    if (words.accept('rtp')) return { kind: 'rtp', start: words.require(wholeWithin(2000, 65535)), span: words.require(wholeWithin(0, 16383)) };
    if (words.accept('dscp')) return this.markings(words, 'dscp', 8, (word) => (DSCP_CODEPOINTS as Readonly<Record<string, number>>)[word] ?? wholeWithin(0, 63)(word));
    if (words.accept('precedence')) return this.markings(words, 'precedence', 4, wholeWithin(0, 7));
    words.take();
    return words.refuse();
  }

  private markings(words: WordCursor, kind: 'dscp' | 'precedence', most: number, read: (word: string) => number | undefined): AsaClassMatch {
    const typed: string[] = [];
    const values: number[] = [];
    do { typed.push(words.peek() ?? ''); values.push(words.require(read)); } while (!words.done() && values.length < most);
    return { kind, values, words: typed };
  }

  describe(text: string | undefined): string {
    if (text !== undefined && text.length > DESCRIPTION_LIMIT) return ASA_INVALID_INPUT;
    const target = this.dnsMap ?? this.policyMap ?? this.classMap;
    if (target !== undefined) target.description = text;
    return '';
  }

  openPolicyMap(name: string): string {
    if (name.length > NAME_LIMIT || RESERVED_NAME.test(name) || (!this.policies.policyMaps.has(name) && this.policies.policyNameIsTaken(name))) return ASA_INVALID_INPUT;
    this.forgetSelection();
    this.policyMap = this.policies.ensurePolicy(name);
    this.modes.enter('config-pmap');
    return '';
  }

  removePolicyMap(name: string): string {
    if (!this.policies.policyMaps.has(name) || this.policies.attachments.some(({ policy }) => policy === name)) return ASA_INVALID_INPUT;
    this.policies.policyMaps.delete(name);
    return '';
  }

  openDnsMap(name: string): string {
    if (name.length > NAME_LIMIT || RESERVED_NAME.test(name) || (!this.policies.dnsMaps.has(name) && this.policies.policyNameIsTaken(name))) return ASA_INVALID_INPUT;
    this.forgetSelection();
    this.dnsMap = this.policies.ensureDnsMap(name);
    this.modes.enter('config-pmap');
    return '';
  }

  removeDnsMap(name: string): string {
    if (!this.policies.dnsMaps.has(name) || this.policies.inspectMapIsUsed(name)) return ASA_INVALID_INPUT;
    this.policies.dnsMaps.delete(name);
    return '';
  }

  openParameters(): string {
    if (this.dnsMap === undefined) return ASA_INVALID_INPUT;
    this.modes.enter('config-pmap-p');
    return '';
  }

  messageLength(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    words.expect('maximum');
    const side = words.accept('client') ? 'clientMaximum' : words.accept('server') ? 'serverMaximum' : 'maximum';
    const length = !present && words.done() ? undefined : words.require<DnsLengthLimit>((word) => (
      word === 'auto' && side !== 'maximum' ? 'auto' : wholeWithin(512, 65535)(word)));
    words.finish();
    return this.tuneDns({ [side]: present ? length : undefined });
  }

  tuneDns(changes: Partial<DnsInspectionSettings>): string {
    this.dnsMap!.settings = { ...this.dnsMap!.settings, ...changes };
    return '';
  }

  openClass(name: string): string {
    if (this.policyMap === undefined || !this.policies.knowsName(name)) return ASA_INVALID_INPUT;
    this.actions = { className: name, settings: this.policies.actionsFor(this.policyMap, name) };
    this.modes.enter('config-pmap-c');
    return '';
  }

  removeClass(name: string): string { return this.policyMap?.classes.delete(name) === true ? '' : ASA_INVALID_INPUT; }

  flowExport(text: string, present: boolean): string {
    const { settings, className } = this.actions!;
    const kind = this.policies.classMaps.get(className)?.match?.kind;
    if (className !== CLASS_DEFAULT && kind !== 'any' && kind !== 'access-list') return ASA_INVALID_INPUT;
    const words = WordCursor.of(text);
    words.expect('event-type');
    const event = words.require((word) => ([...FLOW_EVENTS, 'all'] as const).find((each) => each === word));
    words.expect('destination');
    const known = this.fw.netflow().collectors.map(({ typed }) => typed);
    const chosen: string[] = [];
    do chosen.push(words.require((word) => (known.includes(word) ? word : undefined))); while (!words.done());
    const held = settings.flowExports.get(event) ?? [];
    if (!present && !chosen.every((each) => held.includes(each))) return ASA_INVALID_INPUT;
    const kept = present ? [...new Set([...held, ...chosen])] : held.filter((each) => !chosen.includes(each));
    if (kept.length === 0) settings.flowExports.delete(event);
    else settings.flowExports.set(event, kept);
    return '';
  }

  police(text: string | undefined, present: boolean): string {
    const { police, buckets } = this.actions!.settings;
    const words = WordCursor.of(text);
    if (!present && words.done()) {
      if (police.size === 0) return ASA_INVALID_INPUT;
      police.clear();
      buckets.clear();
      return '';
    }
    const direction = words.require((word) => POLICE_DIRECTIONS.find((each) => each === word));
    if (present || !words.done()) {
      const bitsPerSecond = words.require(rateWithin(8000, 100_000_000_000));
      const burstBytes = /^\d/.test(words.peek() ?? '') ? words.require(rateWithin(1000, 25_600_000_000)) : undefined;
      const action = (): 'drop' | 'transmit' => words.require((word) => (word === 'drop' || word === 'transmit' ? word : undefined));
      const conformAction = words.accept('conform-action') ? action() : undefined;
      const exceedAction = conformAction !== undefined && words.accept('exceed-action') ? action() : 'drop';
      words.finish();
      if (present) police.set(direction, { bitsPerSecond, burstBytes, conformAction: conformAction ?? 'transmit', exceedAction });
    }
    if (!present && !police.delete(direction)) return ASA_INVALID_INPUT;
    for (const key of [...buckets.keys()]) if (key.endsWith(` ${direction}`)) buckets.delete(key);
    return '';
  }

  inspect(text: string, present: boolean): string {
    const { settings, className } = this.actions!;
    const words = WordCursor.of(text);
    const first = words.take();
    const paired = [first, words.peek()].join(' ');
    const compound = inspectionNamed(paired);
    if (compound !== undefined) words.take();
    else if (ASA_INSPECTIONS.some(({ name }) => name.startsWith(`${first} `)) && inspectionNamed(first) === undefined) return words.done() ? ASA_INCOMPLETE : ASA_INVALID_INPUT;
    const inspection = compound ?? inspectionNamed(first);
    if (inspection === undefined) return words.refuse();
    const known = settings.inspections.findIndex((each) => each.inspection === inspection);
    const strict = inspection.name === 'ftp' && words.accept('strict');
    const map = words.done() || (inspection.name === 'ftp' && !strict) ? undefined : words.require((word) => (
      (inspection.name === 'dns' && this.policies.dnsMaps.has(word)) || this.policies.applications.maps.get(word)?.application === inspection.name || word === inspection.defaultMap ? word : undefined));
    words.finish();
    if (!present) {
      if (known < 0) return ASA_INVALID_INPUT;
      settings.inspections.splice(known, 1);
      return '';
    }
    const several = this.policies.classMaps.get(className)?.match?.kind === 'default-inspection-traffic';
    if (known < 0 && settings.inspections.length > 0 && !several) return asaSingleInspection();
    const entry = { inspection, ...(strict ? { strict } : {}), ...(map === undefined || map === inspection.defaultMap ? {} : { map }) };
    const held = settings.inspections[known];
    if (held !== undefined && !this.mayReplace(held, entry)) return ASA_INVALID_INPUT;
    if (known < 0) settings.inspections.push(entry); else settings.inspections[known] = entry;
    return '';
  }

  private mayReplace(held: ConfiguredInspection, entry: ConfiguredInspection): boolean {
    return entry.inspection.name === 'dns' || (held.map === entry.map && held.strict === entry.strict) || (held.map === undefined && held.strict === undefined);
  }

  connection(text: string, present: boolean): string {
    const { settings } = this.actions!;
    const words = WordCursor.of(text);
    if (words.accept('timeout')) return this.connectionTimeouts(words, present);
    if (words.accept('advanced-options')) {
      words.expect('tcp-state-bypass');
      words.finish();
      settings.bypassesTcpState = present;
      return '';
    }
    if (words.accept('decrement-ttl')) {
      words.finish();
      settings.decrementsTtl = present;
      return '';
    }
    const counts = new Map<typeof CONNECTION_COUNTS[number], number>();
    let randomizes: boolean | undefined;
    do {
      const name = words.require((word) => (word === 'random-sequence-number' ? word : CONNECTION_COUNTS.find((each) => each === word)));
      if (name === 'random-sequence-number') {
        randomizes = present || !words.done() ? words.require((word) => (word === 'enable' ? true : word === 'disable' ? false : undefined)) : true;
      } else if (present || /^\d/.test(words.peek() ?? '')) {
        counts.set(name, words.require(name === 'syn-cookie-mss' ? wholeWithin(48, 65535) : wholeWithin(0, CEILING)));
      } else counts.set(name, 0);
    } while (!words.done());
    for (const [name, value] of counts) if (present) settings.counts.set(name, value); else settings.counts.delete(name);
    if (randomizes !== undefined) settings.randomizesSequence = present ? randomizes : undefined;
    return '';
  }

  private connectionTimeouts(words: WordCursor, present: boolean): string {
    const next = { ...this.actions!.settings.timeouts };
    const clock = (least: number, zero: boolean): number | undefined => (
      present || parseAsaClock(words.peek() ?? '') !== undefined ? words.require(clockWithin(least, LONGEST, zero)) : undefined);
    do {
      const keyword = words.require((word) => (['embryonic', 'idle', 'tcp', 'half-closed', 'dcd'].includes(word) ? word : undefined));
      if (keyword === 'embryonic') next.embryonic = clock(5, true);
      else if (keyword === 'half-closed') next.halfClosed = clock(30, true);
      else if (keyword === 'dcd') next.deadDetection = this.deadDetection(words);
      else { next.idle = clock(1, true); next.resets = words.accept('reset') || undefined; }
      if (!present) for (const field of ({ embryonic: ['embryonic'], 'half-closed': ['halfClosed'], dcd: ['deadDetection'] } as const)[keyword as 'dcd'] ?? ['idle', 'resets'] as const) delete next[field];
    } while (!words.done());
    for (const field of Object.keys(next) as (keyof typeof next)[]) if (next[field] === undefined) delete next[field];
    this.actions!.settings.timeouts = next;
    return '';
  }

  private deadDetection(words: WordCursor): { interval: number; retries: number } {
    const timed = parseAsaClock(words.peek() ?? '') !== undefined;
    const interval = timed ? words.require(clockWithin(1, 86400)) : 15;
    return { interval, retries: timed && /^\d+$/.test(words.peek() ?? '') ? words.require(wholeWithin(1, 255)) : 5 };
  }

  servicePolicy(name: string, text: string | undefined, present: boolean): string {
    const { attachments, policyMaps } = this.policies;
    if (!policyMaps.has(name)) return ASA_INVALID_INPUT;
    const words = WordCursor.of(text);
    const nameif = this.parseWhere(words);
    words.finish();
    const at = attachments.findIndex((each) => each.nameif === nameif);
    if (!present) {
      if (at < 0 || attachments[at].policy !== name) return ASA_INVALID_INPUT;
      attachments.splice(at, 1);
      return '';
    }
    if (at >= 0) return attachments[at].policy === name ? '' : asaPolicyAlreadyApplied(attachments[at].policy);
    attachments.push({ policy: name, ...(nameif === undefined ? {} : { nameif }) });
    return '';
  }

  private parseWhere(words: WordCursor): string | undefined {
    if (words.accept('global')) return undefined;
    words.expect('interface');
    return words.require((word) => (this.fw.portNamed(word) === undefined ? undefined : word));
  }

  private chosen(words: WordCursor): readonly PolicyAttachment[] {
    const { attachments } = this.policies;
    const ordered = [...attachments].sort((left, right) => Number(left.nameif !== undefined) - Number(right.nameif !== undefined));
    if (words.peek() !== 'global' && words.peek() !== 'interface') return ordered;
    const nameif = this.parseWhere(words);
    return ordered.filter((each) => each.nameif === nameif);
  }

  showServicePolicy(text: string | undefined): string {
    const words = WordCursor.of(text);
    const chosen = this.chosen(words);
    if (words.accept('flow')) {
      const flow = this.parseFlow(words);
      return this.policies.explain(flow, (acl) => this.fw.accessPolicy().entryMatching(acl, flow));
    }
    let only: Parameters<AsaServicePolicies['show']>[2] = () => true;
    if (words.accept('inspect')) {
      const wanted = words.rest();
      if (wanted === '') return ASA_INCOMPLETE;
      if (!ASA_INSPECTIONS.some(({ name }) => name === wanted || name.startsWith(`${wanted} `))) return ASA_INVALID_INPUT;
      only = (kind, name) => kind === 'inspect' && (name === wanted || name.startsWith(`${wanted} `));
    } else if (words.accept('police')) {
      only = (kind) => kind === 'police';
    } else if (words.accept('set')) {
      words.expect('connection');
      only = (kind) => kind === 'connection';
    }
    words.finish();
    return this.policies.show(chosen, this.fw.getSessionTable().view().all(), only);
  }

  private parseFlow(words: WordCursor): TreatedFlow {
    const protocol = words.require(asaProtocol);
    const endpoint = (): { address: string; port: number } => {
      const from = words.accept('host') ? parseHost(words) : parseNetwork(words);
      const port = words.accept('eq') ? words.require((word) => asaPortNumber(word, protocol)) : 0;
      return { address: from.kind === 'subnet' ? from.network : from.kind === 'host' ? from.address : words.refuse(), port };
    };
    const source = endpoint();
    const destination = endpoint();
    const icmpType = protocol === 'icmp' && !words.done() ? words.require(asaIcmpType) : undefined;
    words.finish();
    return {
      protocol: asaProtocolNumber(protocol) ?? 0, tos: 0, 
      ingressInterface: this.fw.egressInterfaceOf(source.address) ?? '', egressInterface: this.fw.egressInterfaceOf(destination.address) ?? '',
      sourceIP: source.address, sourcePort: source.port, destIP: destination.address, destPort: destination.port, icmpType,
    };
  }

  clearServicePolicy(text: string | undefined): string {
    const words = WordCursor.of(text);
    const chosen = this.chosen(words);
    words.finish();
    this.policies.clearCounters(chosen);
    return '';
  }

  timeout(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const { timeouts } = this.policies;
    const typed: { name: AsaTimeoutName; seconds?: number }[] = [];
    do {
      const first = words.take();
      const name = first === 'igp' ? (words.expect('stale-route'), 'igp stale-route') : ASA_TIMEOUT_NAMES.find((each) => each === first);
      if (name === undefined) return words.refuse();
      const known = name as AsaTimeoutName;
      const seconds = present || parseAsaClock(words.peek() ?? '') !== undefined ? words.require(parseAsaClock) : undefined;
      if (known === 'uauth' && (words.peek() === 'absolute' || words.peek() === 'inactivity')) {
        const mode = words.take() as 'absolute' | 'inactivity';
        if (present) timeouts.uauthMode = mode;
      }
      typed.push({ name: known, seconds });
    } while (!words.done());
    for (const { name, seconds } of typed) {
      if (!present) timeouts.reset(name);
      else if (!timeouts.set(name, seconds!)) return ASA_INVALID_INPUT;
    }
    return '';
  }

  clearConfiguration(section: string, name: string | undefined): string {
    const { policies } = this;
    if (section === 'timeout') policies.timeouts.reset();
    else if (section === 'service-policy') policies.attachments.length = 0;
    else if (section === 'class-map') this.dropUnusedClasses(name);
    if (section === 'policy-map') {
      for (const known of name === undefined ? [...policies.policyMaps.keys()] : [name]) if (!policies.attachments.some(({ policy }) => policy === known)) policies.policyMaps.delete(known);
      for (const known of name === undefined ? [...policies.applications.maps.keys()] : [name]) if (known !== DEFAULT_ESMTP_MAP && !policies.inspectMapIsUsed(known)) policies.applications.maps.delete(known);
    }
    this.fw.accessPolicy().refresh();
    return '';
  }

  private dropUnusedClasses(name: string | undefined): void {
    const { policies } = this;
    const unused = (name === undefined ? policies.classes() : [name]).filter((known) => !policies.classIsReferenced(known));
    for (const known of unused) policies.dropClass(known);
    if (name === undefined && unused.length > 0) this.dropUnusedClasses(undefined);
  }

  forgetSelection(): void {
    this.classMap = undefined;
    this.policyMap = undefined;
    this.actions = undefined;
    this.dnsMap = undefined;
  }
}

