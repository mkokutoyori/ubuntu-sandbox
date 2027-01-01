import type { AsaWebvpnHost } from '@/cli/vendors/asa/asaWebvpnFamily';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import type { AsaGroupPolicy, SecondsAttribute } from '../vpn/AsaGroupPolicies';
import { DEFAULT_WEBVPN_IDLE_SECONDS, DEFAULT_WEBVPN_PORT, type AsaTunnelGroupWebAttributes } from '../webvpn/AsaWebvpnSettings';
import type { AsaModeControl } from './AsaAccessCommands';

const IMAGE_MISSING = 'ERROR: Unable to load SVC image - extraction failed';
const SERVICE_STOPPED = 'ERROR: WebVPN is not running.';
const LAST_ORDER = 65535;
const SECONDS: Readonly<Record<SecondsAttribute, readonly [number, number]>> = { keepalive: [15, 600], clientDpd: [30, 3600], gatewayDpd: [30, 3600] };
const CLIENT_BANNER = ['  CISCO STC'];

export interface AsaWebvpnPorts extends AsaModeControl {
  policyAttributes(): AsaGroupPolicy;
  selectedTunnelGroup(): string;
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
    attributes.mtu = attributes.keepalive = attributes.clientDpd = attributes.gatewayDpd = undefined;
    return '';
  }

  clientMtu(bytes: string | undefined): string { this.ports.policyAttributes().mtu = bytes === undefined ? undefined : Number(bytes); return ''; }

  clientSeconds(which: SecondsAttribute, text: string | undefined): string {
    const [least, most] = SECONDS[which];
    const seconds = text === undefined ? undefined : text === 'none' ? text : Number(text);
    if (typeof seconds === 'number' && !(Number.isInteger(seconds) && seconds >= least && seconds <= most)) return ASA_INVALID_INPUT;
    this.ports.policyAttributes()[which] = seconds as 'none' | number | undefined;
    return '';
  }

  groupName(kind: keyof AsaTunnelGroupWebAttributes, name: string, state: string | undefined, present: boolean): string {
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

  showImages(): string {
    return [...this.settings.images].sort(([left], [right]) => left - right).flatMap(([order, path]) => [`${order}. ${path} ${order}`, ...CLIENT_BANNER]).join('\n');
  }

  showNames(kind: keyof AsaTunnelGroupWebAttributes, group: string | undefined): string {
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
