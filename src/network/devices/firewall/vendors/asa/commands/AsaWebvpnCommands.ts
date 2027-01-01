import { fileTextByteLength } from '@/crypto/encoding';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { traceTransfert } from '@/network/devices/shells/cisco/CiscoTftpCopy';
import { AsaCopy, copiedLine } from '../files/AsaCopy';
import { isWellFormed } from '../webvpn/portal/AsaUrlLists';
import type { AsaWebvpnHost } from '@/cli/vendors/asa/asaWebvpnFamily';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import type { AsaGroupPolicy, SecondsAttribute } from '../vpn/AsaGroupPolicies';
import { DEFAULT_WEBVPN_IDLE_SECONDS, DEFAULT_WEBVPN_PORT, type AsaWebProof } from '../webvpn/AsaWebvpnSettings';
import type { AsaModeControl } from './AsaAccessCommands';

const LONGEST_DENY_MESSAGE = 491;
const LONGEST_LIST_NAME = 64;
const LONGEST_LIST_SOURCE = 255;
const TEMPLATE = 'Template';
const CONTENT_FILTERS = ['java', 'images', 'scripts', 'cookies'] as const;
const NO_CONFIGURATION = { directory: () => '', runningText: () => '', writeMemory: () => '', mergeStartup: () => '', captureText: () => '' };
const IMAGE_MISSING = 'ERROR: Unable to load SVC image - extraction failed';
const SERVICE_STOPPED = 'ERROR: WebVPN is not running.';
const DEFAULT_CERTIFICATE_INTERFACE = 'inside';
const LAST_ORDER = 65535;
const SECONDS: Readonly<Record<SecondsAttribute, readonly [number, number]>> = { keepalive: [15, 600], clientDpd: [30, 3600], gatewayDpd: [30, 3600] };
const CLIENT_BANNER = ['  CISCO STC'];

export interface AsaWebvpnPorts extends AsaModeControl {
  policyAttributes(): AsaGroupPolicy;
  selectedTunnelGroup(): string;
  later(run: Promise<string>): string;
}

export class AsaWebvpnCommands implements AsaWebvpnHost {
  constructor(private readonly fw: AsaFirewall, private readonly ports: AsaWebvpnPorts) {}

  private get settings() { return this.fw.siteToSite().webvpn; }

  private settled(): string { this.fw.sslSessions().apply(); return ''; }

  openGlobal(): string { this.ports.enter('config-webvpn'); return ''; }

  closeGlobal(): string { this.settings.reset(); this.fw.sslSessions().closeAll('Administrator Reset'); return this.settled(); }

  enableOn(nameif: string | undefined, present: boolean): string {
    const { interfaces } = this.settings;
    if (!present) { if (nameif === undefined) interfaces.clear(); else if (!interfaces.delete(nameif)) return ASA_INVALID_INPUT; return this.settled(); }
    if (this.fw.portNamed(nameif ?? '') === undefined) return ASA_INVALID_INPUT;
    interfaces.add(nameif ?? '');
    return this.settled();
  }

  listeningPort(port: string | undefined): string { this.settings.port = Number(port ?? DEFAULT_WEBVPN_PORT); return this.settled(); }

  dtlsPort(port: string | undefined): string { this.settings.dtlsPort = Number(port ?? DEFAULT_WEBVPN_PORT); return this.settled(); }

  dtlsOn(nameif: string, present: boolean): string {
    if (this.fw.portNamed(nameif) === undefined) return ASA_INVALID_INPUT;
    if (present) this.settings.withoutDtls.delete(nameif); else this.settings.withoutDtls.add(nameif);
    return '';
  }

  idleSeconds(seconds: string | undefined): string { this.settings.idleSeconds = Number(seconds ?? DEFAULT_WEBVPN_IDLE_SECONDS); return ''; }

  clientImage(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const typed = words.take();
    const order = words.done() ? 1 : words.require((word) => (/^\d{1,5}$/.test(word) && Number(word) >= 1 && Number(word) <= LAST_ORDER ? Number(word) : undefined));
    words.finish();
    const path = this.fw.flash().resolve(typed, '');
    if (path === undefined) return ASA_INVALID_INPUT;
    const named = `disk0:/${path}`;
    const { images } = this.settings;
    if (!present) return images.get(order) === named && images.delete(order) ? '' : ASA_INVALID_INPUT;
    if (this.fw.flash().files.get(path) === undefined || this.fw.flash().isDirectory(path)) return IMAGE_MISSING;
    images.set(order, named);
    return '';
  }

  serveClient(on: boolean): string { this.settings.servesClient = on; return ''; }

  listGroups(on: boolean): string { this.settings.listsGroups = on; return ''; }

  openAttributes(of: 'group-policy' | 'username'): string { this.ports.enter(of === 'username' ? 'config-username-webvpn' : 'config-group-webvpn'); return ''; }

  closeAttributes(): string {
    const attributes = this.ports.policyAttributes();
    attributes.urlList = attributes.webFilter = attributes.homepage = attributes.denyMessage = attributes.contentFilter = undefined;
    attributes.mtu = attributes.keepalive = attributes.clientDpd = attributes.gatewayDpd = undefined;
    return '';
  }

  webAttribute(which: 'urlList' | 'webFilter' | 'homepage' | 'denyMessage', text: string | undefined): string {
    const attributes = this.ports.policyAttributes();
    if (text === undefined || text.trim() === 'none') { attributes[which] = text === undefined ? undefined : null; return ''; }
    const value = /^(?:value )(.+)$/.exec(text.trim())?.[1];
    if (value === undefined || !this.accepts(which, value)) return ASA_INVALID_INPUT;
    attributes[which] = which === 'urlList' ? value.split(' ')[0] : value;
    return '';
  }

  private accepts(which: 'urlList' | 'webFilter' | 'homepage' | 'denyMessage', value: string): boolean {
    if (which === 'urlList') return /^\S+(?: \d+)?$/.test(value) && this.fw.urlLists.has(value.split(' ')[0]);
    if (which === 'webFilter') return this.fw.accessPolicy().lists.filtersWeb(value);
    return which === 'homepage' ? /^https?:\/\/\S+$/i.test(value) : value.length <= LONGEST_DENY_MESSAGE;
  }

  contentFilter(text: string | undefined): string {
    const words = text?.trim().split(/\s+/) ?? [];
    if (words.length > 1 && words.includes('none')) return ASA_INVALID_INPUT;
    if (words.some((word, at) => ![...CONTENT_FILTERS, 'none'].includes(word) || words.indexOf(word) !== at)) return ASA_INVALID_INPUT;
    this.ports.policyAttributes().contentFilter = text === undefined ? undefined : words[0] === 'none' ? null : CONTENT_FILTERS.filter((each) => words.includes(each));
    return '';
  }

  importUrlList(name: string, source: string): string {
    if (name.length > LONGEST_LIST_NAME || source.length > LONGEST_LIST_SOURCE || name === TEMPLATE) return ASA_INVALID_INPUT;
    const from = this.copies.end(source);
    if (from === undefined || (from.kind !== 'remote' && from.kind !== 'flash')) return ASA_INVALID_INPUT;
    const stored = (held: { readonly content: string } | { readonly refusal: string }): string => {
      if ('refusal' in held) return held.refusal;
      return isWellFormed(held.content) && this.fw.urlLists.store(name, held.content) ? '' : `%ERROR: XML syntax error in ${source}`;
    };
    if (from.kind === 'flash') return stored(this.copies.contentOf(from));
    return this.ports.later(this.copies.contentAt(from.file, from.file.password).then(async (held) => {
      const refusal = stored(held);
      if (refusal !== '' || 'refusal' in held) return refusal;
      const marks = traceTransfert(fileTextByteLength(held.content));
      return `Accessing ${source}...\n${marks}\nWriting file disk0:/${this.fw.urlLists.path(name)}...\n${marks}${copiedLine(fileTextByteLength(held.content))}`;
    }));
  }

  exportUrlList(name: string, destination: string): string {
    const content = this.fw.urlLists.content(name);
    const to = this.copies.end(destination);
    if (content === undefined || to === undefined || (to.kind !== 'remote' && to.kind !== 'flash')) return ASA_INVALID_INPUT;
    const outcome = this.copies.copied({ unasked: true, raw: false, from: { kind: 'flash', path: this.fw.urlLists.path(name) }, to });
    return typeof outcome === 'string' ? outcome : this.ports.later(outcome);
  }

  revertUrlList(name: string): string { return this.fw.urlLists.forget(name) ? '' : ASA_INVALID_INPUT; }

  showUrlLists(): string { return this.fw.urlLists.names().join('\n'); }

  showStatistics(): string {
    if (this.settings.interfaces.size === 0) return SERVICE_STOPPED;
    const { html, js, css, vb, javaArchive, javaClass, image, undetermined } = this.fw.sslSessions().portal.statistics;
    const row = (label: string, count: number): string => `${padToWidth(label, 32)}${count}`;
    return [
      row('Total number of objects served', html + js + css + vb + javaArchive + javaClass + image + undetermined), row('html', html), row('js', js), row('css', css), row('vb', vb), row('java archive', javaArchive), row('java class', javaClass), row('image', image), row('undetermined', undetermined),
    ].join('\n');
  }

  private get copies(): AsaCopy { return new AsaCopy(this.fw, NO_CONFIGURATION); }

  clientMtu(bytes: string | undefined): string { this.ports.policyAttributes().mtu = bytes === undefined ? undefined : Number(bytes); return ''; }

  clientSeconds(which: SecondsAttribute, text: string | undefined): string {
    const [least, most] = SECONDS[which];
    const seconds = text === undefined ? undefined : text === 'none' ? text : Number(text);
    if (typeof seconds === 'number' && !(Number.isInteger(seconds) && seconds >= least && seconds <= most)) return ASA_INVALID_INPUT;
    this.ports.policyAttributes()[which] = seconds as 'none' | number | undefined;
    return '';
  }

  groupName(kind: 'aliases' | 'urls', name: string, state: string | undefined, present: boolean): string {
    const group = this.ports.selectedTunnelGroup();
    const held = this.settings.attributesOf(group)[kind];
    if (!present) return held.delete(name) ? '' : ASA_INVALID_INPUT;
    if (kind === 'urls' && (!/^https?:\/\/[^\s/]+(\/\S*)?$/i.test(name) || (this.settings.ownerOfUrl(name) ?? group) !== group)) return ASA_INVALID_INPUT;
    held.set(name, state !== 'disable');
    return '';
  }

  certificate(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const trustpoint = words.require((word) => (!present || this.fw.pki().pkiTrustpoints.has(word) ? word : undefined));
    const nameif = words.done() ? undefined : words.require((word) => (this.fw.portNamed(word) === undefined ? undefined : word));
    words.finish();
    const { certificates } = this.settings;
    const others = certificates.filter((each) => each.nameif !== nameif);
    if (!present && others.length === certificates.length) return ASA_INVALID_INPUT;
    this.settings.certificates = present ? [...others, { trustpoint, nameif }] : others;
    return '';
  }

  proofs(text: string | undefined): string {
    const attributes = this.settings.attributesOf(this.ports.selectedTunnelGroup());
    if (text === undefined) { attributes.proofs = undefined; return ''; }
    const words = text.trim().split(/\s+/);
    if (words.some((word, at) => (word !== 'aaa' && word !== 'certificate') || words.indexOf(word) !== at)) return ASA_INVALID_INPUT;
    attributes.proofs = [...words].sort() as AsaWebProof[];
    return '';
  }

  prefill(on: boolean): string { this.settings.attributesOf(this.ports.selectedTunnelGroup()).prefillsUser = on; return ''; }

  certificateOn(nameif: string | undefined, present: boolean): string {
    const { certificateInterfaces } = this.settings;
    if (nameif === undefined && !present) { certificateInterfaces.clear(); return ''; }
    const wanted = nameif ?? DEFAULT_CERTIFICATE_INTERFACE;
    if (!present) return certificateInterfaces.delete(wanted) ? '' : ASA_INVALID_INPUT;
    if (this.fw.portNamed(wanted) === undefined) return ASA_INVALID_INPUT;
    certificateInterfaces.add(wanted);
    return '';
  }

  certificateRule(text: string | undefined, present: boolean): string {
    const rules = this.settings.certificateRules;
    if (!present && (text ?? '') === '') { this.settings.certificateRules = []; return ''; }
    const words = WordCursor.of(text);
    const map = words.take();
    const index = words.require((word) => (/^\d{1,5}$/.test(word) && Number(word) >= 1 && Number(word) <= LAST_ORDER ? Number(word) : undefined));
    const group = !present && words.done() ? undefined : words.require((word) => (this.fw.siteToSite().configuration.tunnelGroups.has(word) ? word : undefined));
    words.finish();
    const others = rules.filter((rule) => rule.map !== map || rule.index !== index);
    if (present ? !this.fw.pki().certificateMaps.some(({ label, sequence }) => label === map && sequence === index) : others.length === rules.length) return ASA_INVALID_INPUT;
    this.settings.certificateRules = present ? [...others, { map, index, group: group! }].sort((left, right) => left.index - right.index) : others;
    return '';
  }

  showImages(): string {
    return [...this.settings.images].sort(([left], [right]) => left - right).flatMap(([order, path]) => [`${order}. ${path} ${order}`, ...CLIENT_BANNER]).join('\n');
  }

  showNames(kind: 'aliases' | 'urls', group: string | undefined): string {
    if (this.settings.interfaces.size === 0) return SERVICE_STOPPED;
    const groups = [...this.settings.groups].filter(([name]) => group === undefined || name === group);
    return groups.flatMap(([, held]) => [...held[kind].keys()]).join('\n');
  }

  clear(): void {
    this.settings.certificates = [];
    this.settings.groups.clear();
    this.closeGlobal();
  }
}
