import type { AsaInterfaceHost } from '@/cli/vendors/asa/asaInterfaceFamily';
import { classfulMask, inSameSubnet, isValidIPv4, isValidSubnetMask, networkAddress } from '@/network/core/ip';
import { CliInvalidInput } from '../../../../shells/cli/CliDiagnostic';
import type { AsaDhcpCommands } from './AsaDhcpCommands';
import type { AsaVpnCommands } from './AsaVpnCommands';
import type { AsaFirewall } from '../AsaFirewall';
import { asaDefaultSecurityLevel } from '../AsaProfile';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT, asaSecurityLevelNotice } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { asaMacTyped } from '../acl/AsaLiterals';
import { bridgeGroupOfInterface } from '../../../l2/BridgeGroups';
import { AsaInterfaceViews } from './AsaInterfaceViews';
import { isAsaRouteProtocol, NUMBERED_ROUTE_PROTOCOLS, renderAsaRoutes } from './AsaRouteView';
import { linesNaming } from './InterfaceNameReferences';

const MAX_NAME = 48;
const SUBINTERFACE = /^(.+)\.(\d+)$/;
const MAX_SUBINTERFACE = 4294967293;
const SPEED_CHOICES = [10, 100, 1000];

export interface AsaInterfaceSelection {
  enter(mode: 'config-if' | 'config-subif'): void;
  replay(lines: readonly string[]): void;
  configurationLines(): readonly string[];
}

export class AsaInterfaceCommands implements AsaInterfaceHost {
  private selected?: string;
  readonly views: AsaInterfaceViews;

  constructor(private readonly fw: AsaFirewall, private readonly shell: AsaInterfaceSelection, private readonly siteToSite: AsaVpnCommands,
    private readonly dhcp: AsaDhcpCommands) {
    this.views = new AsaInterfaceViews(fw);
  }

  forgetSelection(): void { this.selected = undefined; }

  selectedPort(): string {
    if (this.selected === undefined || this.fw.getInterfaceTable().get(this.selected) === undefined) throw new Error('no interface selected');
    return this.selected;
  }

  selectedRoutedPort(): string {
    const name = this.selectedPort();
    if (this.fw.tunnelInterface(name)) throw new CliInvalidInput();
    return name;
  }

  selectInterface(text: string): string {
    const name = this.fw.interfaceTyped(text);
    if (name === undefined) return ASA_INVALID_INPUT;
    const sub = SUBINTERFACE.exec(name);
    if (sub === null) this.siteToSite.forgetSelection();
    if (this.fw.tunnelInterface(name)) {
      if (this.fw.getInterfaceTable().get(name) === undefined) this.fw.configureInterface(name, { up: false });
      this.siteToSite.openTunnel(name);
    }
    if (bridgeGroupOfInterface(name) !== undefined) this.fw.openBridgeInterface(name);
    if (sub !== null && this.fw.getPort(name) === undefined) {
      if (Number(sub[2]) < 1 || Number(sub[2]) > MAX_SUBINTERFACE) return ASA_INVALID_INPUT;
      this.fw.declareVlanInterface(name, sub[1], null);
      this.fw.configureInterface(name, { up: true });
    }
    this.selected = name;
    this.shell.enter(sub === null ? 'config-if' : 'config-subif');
    return '';
  }

  removeInterface(text: string): string {
    const name = this.fw.interfaceTyped(text);
    if (name !== undefined && this.fw.tunnelInterface(name)) return this.removeTunnel(name);
    if (name !== undefined && bridgeGroupOfInterface(name) !== undefined) return this.removeBridgeInterface(name);
    if (name === undefined || this.fw.getVlanInterface(name) === undefined) return ASA_INVALID_INPUT;
    this.withdrawName(name);
    this.fw.failover().forgetAddress(name);
    this.fw.dynamicDns().forgetInterface(name);
    this.fw.removeVlanInterface(name);
    if (this.selected === name) this.selected = undefined;
    return '';
  }

  private removeBridgeInterface(name: string): string {
    if (this.fw.getPort(name) === undefined) return ASA_INVALID_INPUT;
    this.withdrawName(name);
    this.fw.failover().forgetAddress(name);
    this.fw.closeBridgeInterface(name);
    if (this.selected === name) this.selected = undefined;
    return '';
  }

  private removeTunnel(name: string): string {
    if (this.fw.getInterfaceTable().get(name) === undefined) return ASA_INVALID_INPUT;
    this.withdrawName(name);
    this.siteToSite.removeTunnel(name);
    this.fw.failover().forgetAddress(name);
    this.fw.getInterfaceTable().remove(name);
    this.fw.runningState().addressMethods.delete(name);
    if (this.selected === name) this.selected = undefined;
    return '';
  }

  nameif(name: string | undefined): string {
    const iface = this.selectedPort();
    if (!this.fw.mayBeNamed(iface)) return ASA_INVALID_INPUT;
    if (name === undefined) { this.withdrawName(iface); return ''; }
    if (name.length > MAX_NAME || this.fw.getVlanInterface(iface)?.vid === null) return ASA_INVALID_INPUT;
    const holder = this.fw.nameifHolder(name);
    if (holder !== undefined && holder !== iface) return ASA_INVALID_INPUT;
    const previous = this.fw.getZoneTable().zoneOf(iface);
    if (previous === name) return '';
    if (previous !== undefined) {
      const level = this.fw.securityLevelOf(iface) ?? 0;
      const references = linesNaming(previous, this.shell.configurationLines());
      this.shell.replay(references.flatMap((reference) => reference.removal()));
      this.fw.withdrawNameif(iface);
      this.fw.nameif(iface, name, level);
      this.shell.replay(references.flatMap((reference) => reference.renamed(name)));
      return '';
    }
    const level = asaDefaultSecurityLevel(name.toLowerCase());
    this.fw.nameif(iface, name, level);
    return asaSecurityLevelNotice(name, level);
  }

  private withdrawName(iface: string): void {
    const name = this.fw.getZoneTable().zoneOf(iface);
    if (name === undefined) return;
    this.shell.replay(linesNaming(name, this.shell.configurationLines()).flatMap((reference) => reference.removal()));
    this.fw.withdrawNameif(iface);
  }

  securityLevel(level: string | undefined): string {
    const iface = this.selectedPort();
    const name = this.fw.getZoneTable().zoneOf(iface);
    if (name === undefined) return level === undefined ? '' : ASA_INVALID_INPUT;
    if (level === undefined) { this.fw.setSecurityLevel(iface, asaDefaultSecurityLevel(name.toLowerCase())); return ''; }
    if (!/^\d+$/.test(level) || Number(level) > 100) return ASA_INVALID_INPUT;
    return this.fw.setSecurityLevel(iface, Number(level)) ? '' : ASA_INVALID_INPUT;
  }

  ipAddress(text: string | undefined): string {
    const iface = this.selectedPort();
    if (text !== undefined && !this.fw.mayHoldAddress(iface)) return ASA_INVALID_INPUT;
    if (text !== undefined && /^\s*dhcp\b/.test(text)) return this.addressFromDhcp(iface, WordCursor.of(text));
    this.fw.dhcpService().stopClient(iface);
    if (text === undefined) {
      this.fw.failover().setAddress(iface, undefined);
      this.fw.runningState().addressMethods.delete(iface);
      return '';
    }
    const words = WordCursor.of(text);
    const named = (word: string): string | undefined => { const held = this.fw.runningState().addressNamed(word); return isValidIPv4(held) ? held : undefined; };
    const address = words.require(named);
    const mask = words.done() ? classfulMask(address) : words.require((word) => (isValidSubnetMask(word) ? word : undefined));
    const standby = words.accept('standby') ? words.require((word) => { const other = named(word); return other !== undefined && other !== address && inSameSubnet(other, address, mask) ? other : undefined; }) : undefined;
    words.finish();
    if (mask === '255.255.255.255' && bridgeGroupOfInterface(iface) !== undefined) return ASA_INVALID_INPUT;
    if (networkAddress(address, mask) === address && mask !== '255.255.255.255' && mask !== '255.255.255.254') return ASA_INVALID_INPUT;
    this.fw.failover().setAddress(iface, { active: address, mask, standby });
    this.fw.runningState().addressMethods.set(iface, this.fw.isReplaying() ? 'CONFIG' : 'manual');
    return '';
  }

  private addressFromDhcp(iface: string, words: WordCursor): string {
    words.expect('dhcp');
    if (this.fw.bridging().mode === 'transparent') return ASA_INVALID_INPUT;
    const takesRoute = words.accept('setroute');
    words.finish();
    const nameif = this.fw.getZoneTable().zoneOf(iface);
    if (this.fw.tunnelInterface(iface) || this.fw.dhcpService().interfaceRelayServers.has(iface) || (nameif !== undefined && this.fw.dhcpService().isRelayServerSide(nameif))) return ASA_INVALID_INPUT;
    this.fw.failover().forgetAddress(iface);
    this.fw.runningState().addressMethods.set(iface, 'DHCP');
    this.fw.dhcpService().startClient(iface, takesRoute);
    return '';
  }

  vlan(id: string | undefined): string {
    const iface = this.selectedPort();
    const { parent } = this.fw.getVlanInterface(iface)!;
    if (id === undefined) { this.fw.declareVlanInterface(iface, parent, null); return ''; }
    const vid = Number(id);
    if (!/^\d+$/.test(id) || vid < 1 || vid > 4094) return ASA_INVALID_INPUT;
    const taken = this.fw.vlanInterfaceNames().some((name) => name !== iface && this.fw.getVlanInterface(name)?.parent === parent && this.fw.getVlanInterface(name)?.vid === vid);
    if (taken) return ASA_INVALID_INPUT;
    this.fw.declareVlanInterface(iface, parent, vid);
    return '';
  }

  describe(text: string | undefined): string {
    if (text !== undefined && text.length > 200) return ASA_INVALID_INPUT;
    this.fw.configureInterface(this.selectedPort(), { description: text ?? '' });
    return '';
  }

  shutdown(down: boolean): string {
    const iface = this.selectedPort();
    if (this.fw.tunnelInterface(iface)) return this.siteToSite.shutdownTunnel(down);
    this.fw.setInterfaceUp(iface, !down);
    if (!down) this.fw.dhcpService().askForLease(iface);
    if (!down) this.fw.dhcp6Service().attach(iface);
    return '';
  }

  speed(value: string | undefined): string {
    const port = this.fw.getPort(this.selectedPort());
    if (port === undefined) return ASA_INVALID_INPUT;
    const speed = Number(value);
    if (value === undefined || value === 'auto') { port.setAutoNegotiation(true); this.fw.runningState().forcedSpeeds.delete(port.getName()); return ''; }
    if (!SPEED_CHOICES.includes(speed)) return ASA_INVALID_INPUT;
    port.setAutoNegotiation(false);
    port.setSpeed(speed);
    this.fw.runningState().forcedSpeeds.set(port.getName(), speed);
    return '';
  }

  duplex(value: string | undefined): string {
    const port = this.fw.getPort(this.selectedPort());
    if (port === undefined) return ASA_INVALID_INPUT;
    if (value !== 'full' && value !== 'half') {
      this.fw.runningState().forcedDuplexes.delete(port.getName());
      if (!this.fw.runningState().forcedSpeeds.has(port.getName())) port.setAutoNegotiation(true);
      return '';
    }
    port.setAutoNegotiation(false);
    port.setDuplex(value);
    this.fw.runningState().forcedDuplexes.set(port.getName(), value);
    return '';
  }

  managementOnly(reserved: boolean): string {
    if (this.fw.tunnelInterface(this.selectedPort())) return ASA_INVALID_INPUT;
    this.fw.setManagementOnly(this.selectedPort(), reserved);
    return '';
  }

  mtu(nameif: string, bytes: string | undefined): string {
    const port = this.fw.portNamed(nameif);
    if (port === undefined) return ASA_INVALID_INPUT;
    if (bytes === undefined) { this.fw.setInterfaceMtu(port, undefined); this.fw.dynamicRouting().refresh(); return ''; }
    if (!/^\d+$/.test(bytes) || Number(bytes) < 64 || Number(bytes) > 9198) return ASA_INVALID_INPUT;
    this.fw.setInterfaceMtu(port, Number(bytes));
    this.fw.dynamicRouting().refresh();
    return '';
  }

  staticArp(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const nameif = words.take();
    const port = this.fw.portNamed(nameif);
    if (port === undefined) return ASA_INVALID_INPUT;
    const address = words.require((word) => (isValidIPv4(word) ? word : undefined));
    const { staticArps } = this.fw.runningState();
    const key = `${nameif} ${address}`;
    if (!present) {
      if (!staticArps.delete(key)) return ASA_INVALID_INPUT;
      this.fw.getArpService().removeStatic(address, port);
      return '';
    }
    const mac = words.require(asaMacTyped);
    words.finish();
    this.fw.getArpService().setStatic(address, mac, port);
    staticArps.set(key, mac.toCiscoString());
    return '';
  }

  private portsAsked(text: string | undefined): readonly string[] | undefined {
    if (text === undefined || text.trim() === '') return this.fw.interfaceNames();
    const name = this.fw.nameifHolder(text.trim()) ?? this.fw.interfaceTyped(text);
    return name === undefined || this.fw.getInterfaceTable().get(name) === undefined ? undefined : [name];
  }

  showInterface(text: string | undefined): string {
    const words = (text ?? '').trim().split(/\s+/).filter(Boolean);
    const at = words.findIndex((word, index) => word.length >= 1 && 'ip'.startsWith(word.toLowerCase()) && index === words.length - 2);
    const brief = at >= 0 && 'brief'.startsWith(words[at + 1].toLowerCase());
    if (words[words.length - 1] === 'ip') return ASA_INCOMPLETE;
    const ports = this.portsAsked((brief ? words.slice(0, at) : words).join(' '));
    if (ports === undefined) return ASA_INVALID_INPUT;
    return brief ? this.views.brief(ports) : ports.map((port) => this.views.detail(port)).join('\n');
  }

  showIpAddress(text: string | undefined): string {
    const [, asked, detail] = /^(.*?)\s+dhcp(?:\s+(\S+))?\s*$/.exec(text ?? '') ?? [];
    const ports = this.portsAsked(asked ?? text);
    if (ports === undefined) return ASA_INVALID_INPUT;
    if (asked === undefined) return this.views.addresses(ports);
    if (detail === undefined) return ASA_INCOMPLETE;
    return detail === 'lease' ? this.dhcp.showLease(ports[0]) : ASA_INVALID_INPUT;
  }

  showRoute(text: string | undefined): string {
    const asked = text?.trim();
    const [protocol, instance, ...extra] = (asked ?? '').split(/\s+/);
    if (isAsaRouteProtocol(protocol) && this.fw.nameifHolder(protocol) === undefined) {
      if (extra.length > 0 || (instance !== undefined && (!/^\d+$/.test(instance) || !NUMBERED_ROUTE_PROTOCOLS.includes(protocol)))) return ASA_INVALID_INPUT;
      return renderAsaRoutes(this.fw, { protocol, instance: instance === undefined ? undefined : Number(instance) });
    }
    const iface = asked === undefined || asked === '' ? undefined : this.fw.nameifHolder(asked);
    if (asked && iface === undefined && !isValidIPv4(asked.split(/\s+/)[0])) return ASA_INVALID_INPUT;
    return renderAsaRoutes(this.fw, iface === undefined ? { destination: asked || undefined } : { iface });
  }

  showArp(): string {
    const now = this.fw.now();
    return this.fw.getArpService().entries().filter(({ entry }) => entry.type !== 'failed').map(({ address, entry }) => {
      const age = entry.type === 'static' ? '-' : String(Math.max(0, Math.floor((now - entry.timestamp) / 1000)));
      return `\t${this.fw.getZoneTable().zoneOf(entry.iface) ?? entry.iface} ${address} ${entry.mac.toCiscoString()} ${age}`;
    }).join('\n');
  }

  clearArp(): string {
    this.fw.getArpService().forgetLearned();
    return '';
  }

  clearInterface(text: string | undefined): string {
    const ports = this.portsAsked(text);
    if (ports === undefined) return ASA_INVALID_INPUT;
    for (const port of ports) this.fw.getPort(port)?.resetCounters();
    return '';
  }

  showNames(): string {
    return this.fw.runningState().nameLines().join('\n');
  }
}
