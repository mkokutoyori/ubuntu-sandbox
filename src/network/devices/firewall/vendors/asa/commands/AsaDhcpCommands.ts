import type { AsaDhcpHost } from '@/cli/vendors/asa/asaDhcpFamily';
import { isValidIPv4 } from '@/network/core/ip';
import { ciscoClientIdText } from '@/network/dhcp/ClientIdText';
import type { DHCPClientState } from '@/network/dhcp/types';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { MACAddress } from '../../../../../core/types';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT, ASA_NO_RELAY_SERVER } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import type { AsaDhcp, AsaDhcpOption, AsaDhcpRole, AsaDhcpSettings } from '../dhcp/AsaDhcp';

const RESERVED_OPTIONS = [0, 1, 12, 50, 51, 52, 53, 54, 58, 59, 61, 67, 82, 255];
const TFTP_SERVER_NAME = 66;
const TFTP_SERVER_ADDRESS = 150;
const MOST_RELAY_SERVERS = 10;
const LONGEST_RELAY_TIMEOUT = 3600;

const ROLES: Readonly<Record<AsaDhcpRole, string>> = {
  server: 'DHCP SERVER', client: 'DHCP CLIENT', relay: 'DHCP RELAY', 'relay-server': 'DHCP RELAY SERVER',
};

const LEASE_STATES: Readonly<Record<DHCPClientState, string>> = {
  INIT: 'Initial', SELECTING: 'Selecting', REQUESTING: 'Requesting', BOUND: 'Bound', RENEWING: 'Renewing', REBINDING: 'Rebinding',
  'INIT-REBOOT': 'Initial', REBOOTING: 'Requesting',
};
const BOUND_NUMBER = 3;

const REQUESTS = ['BOOTREQUEST', 'DHCPDISCOVER', 'DHCPREQUEST', 'DHCPDECLINE', 'DHCPRELEASE', 'DHCPINFORM'];
const REPLIES = ['BOOTREPLY', 'DHCPOFFER', 'DHCPACK', 'DHCPNAK'];
const UDP_ERRORS = ['DHCP UDP Unreachable Errors: 0', 'DHCP Other UDP Errors: 0'];

const ipv4 = (word: string): string | undefined => (isValidIPv4(word) ? word : undefined);
const within = (least: number, most: number) => (word: string): number | undefined => (
  /^\d{1,7}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);
const row = (label: string, value: number | string): string => `${padToWidth(label, 21)}${value}`;

type Setting = (of: AsaDhcpSettings, words: WordCursor, present: boolean) => void;

const addressPair = (key: 'dns' | 'wins'): Setting => (of, words, present) => {
  if (!present && (words.done() || words.peek() === 'interface')) { of[key] = undefined; return; }
  const typed = [words.require(ipv4)];
  if (words.peek() !== undefined && words.peek() !== 'interface') typed.push(words.require(ipv4));
  of[key] = present ? typed : undefined;
};

const value = <K extends 'domain' | 'lease' | 'pingTimeout'>(key: K, read: (word: string) => AsaDhcpSettings[K]): Setting => (of, words, present) => {
  const given = !present && (words.done() || words.peek() === 'interface') ? undefined : words.require(read);
  of[key] = present ? given : undefined;
};

const SETTINGS: ReadonlyMap<string, Setting> = new Map(Object.entries<Setting>({
  dns: addressPair('dns'), wins: addressPair('wins'),
  domain: value('domain', (word) => (/^[\w.-]{1,255}$/.test(word) ? word : undefined)),
  lease: value('lease', within(300, 1048575)),
  ping_timeout: value('pingTimeout', within(10, 10000)),
  update: (of, words, present) => {
    words.expect('dns');
    const both = words.accept('both');
    const override = words.accept('override');
    of.updateDns = present ? { both, override } : undefined;
  },
  option: (of, words, present) => {
    const code = words.require(within(0, 255));
    if (RESERVED_OPTIONS.includes(code)) words.refuse();
    if (!present) { if (!of.options.delete(code)) words.refuse(); return; }
    of.options.set(code, optionTyped(code, words));
  },
}));

function optionTyped(code: number, words: WordCursor): AsaDhcpOption {
  const form = words.require((word) => (word === 'ascii' || word === 'ip' || word === 'hex' ? word : undefined));
  if ((code === TFTP_SERVER_NAME && form !== 'ascii') || (code === TFTP_SERVER_ADDRESS && form !== 'ip')) words.refuse();
  if (form === 'hex') return { code, form, values: [words.require((word) => (/^([0-9a-f]{2})+$/i.test(word) ? word : undefined))] };
  if (form === 'ascii') return { code, form, values: [words.take()] };
  const values = [words.require(ipv4)];
  if (words.peek() !== undefined && words.peek() !== 'interface') values.push(words.require(ipv4));
  return { code, form, values };
}

export class AsaDhcpCommands implements AsaDhcpHost {
  constructor(private readonly fw: AsaFirewall, private readonly selectedPort: () => string) {}

  private get dhcp(): AsaDhcp { return this.fw.dhcpService(); }

  private nameif(words: WordCursor): string {
    return words.require((word) => (this.fw.nameifHolder(word) === undefined ? undefined : word));
  }

  private nameifRelaying(words: WordCursor): string {
    return words.require((word) => { const port = this.fw.nameifHolder(word); return port === undefined || this.fw.inBridgeGroup(port) ? undefined : word; });
  }

  dhcpd(text: string | undefined, present: boolean): string {
    const words = WordCursor.of(text);
    const setting = SETTINGS.get(words.peek() ?? '');
    if (setting !== undefined) return this.setting(setting, words, present);
    if (words.accept('address')) return this.address(words, present);
    if (words.accept('enable')) return this.enable(words, present);
    if (words.accept('reserve-address')) return this.reserve(words, present);
    if (words.accept('auto_config')) return this.autoConfig(words, present);
    words.take();
    return words.refuse();
  }

  private setting(setting: Setting, words: WordCursor, present: boolean): string {
    words.take();
    const { options, ...values } = this.dhcp.everywhere;
    const draft: AsaDhcpSettings = { ...values, options: new Map(options) };
    const probe = new WordCursor(words.rest().split(' ').filter(Boolean));
    const where = this.trailingInterface(probe);
    setting(where.of ?? draft, where.words, present);
    where.words.finish();
    if (where.of === undefined) {
      Object.assign(this.dhcp.everywhere, { ...draft, options: this.dhcp.everywhere.options });
      this.dhcp.everywhere.options.clear();
      for (const [code, option] of draft.options) this.dhcp.everywhere.options.set(code, option);
    }
    this.dhcp.apply();
    return '';
  }

  private trailingInterface(words: WordCursor): { of?: AsaDhcpSettings; words: WordCursor } {
    const typed = words.rest().split(' ').filter(Boolean);
    const at = typed.lastIndexOf('interface');
    if (at < 0 || at !== typed.length - 2) return { words: new WordCursor(typed) };
    const nameif = this.nameif(new WordCursor(typed.slice(at + 1)));
    return { of: this.dhcp.settingsFor(nameif), words: new WordCursor(typed.slice(0, at)) };
  }

  private address(words: WordCursor, present: boolean): string {
    if (!present && this.fw.nameifHolder(words.peek() ?? '') !== undefined) {
      const nameif = words.take();
      words.finish();
      return this.dhcp.removePool(nameif) ? '' : ASA_INVALID_INPUT;
    }
    const [first, last = first] = words.require((word) => {
      const ends = word.split('-');
      return ends.length <= 2 && ends.every((end) => isValidIPv4(end)) ? ends : undefined;
    });
    const nameif = this.nameif(words);
    words.finish();
    return (present ? this.dhcp.setPool(nameif, first, last) : this.dhcp.removePool(nameif)) ? '' : ASA_INVALID_INPUT;
  }

  private enable(words: WordCursor, present: boolean): string {
    const nameif = this.nameif(words);
    words.finish();
    return this.dhcp.enable(nameif, present) ? '' : ASA_INVALID_INPUT;
  }

  private reserve(words: WordCursor, present: boolean): string {
    const address = words.require(ipv4);
    const mac = words.require((word) => MACAddress.tryParse(word) ?? undefined);
    const nameif = this.nameif(words);
    words.finish();
    return (present ? this.dhcp.reserve(nameif, address, mac) : this.dhcp.release(nameif, address)) ? '' : ASA_INVALID_INPUT;
  }

  private autoConfig(words: WordCursor, present: boolean): string {
    const client = this.nameif(words);
    const vpnClientWins = words.accept('vpnclient-wins-override');
    if (vpnClientWins && words.done()) return ASA_INCOMPLETE;
    const nameif = words.accept('interface') ? this.nameif(words) : undefined;
    words.finish();
    const of = this.dhcp.settingsFor(nameif);
    if (!present && of.autoConfig?.client !== client) return ASA_INVALID_INPUT;
    of.autoConfig = present ? { client, vpnClientWins } : undefined;
    this.dhcp.apply();
    return '';
  }

  dhcprelay(text: string | undefined, present: boolean): string {
    const words = WordCursor.of(text);
    if (words.accept('timeout')) {
      const seconds = !present && words.done() ? undefined : words.require(within(1, LONGEST_RELAY_TIMEOUT));
      words.finish();
      this.dhcp.setRelayTimeout(present ? seconds : undefined);
      return '';
    }
    if (words.accept('server')) return this.relayServer(words, present);
    if (words.accept('information')) {
      words.expect('trust-all');
      words.finish();
      this.dhcp.trust(undefined, present);
      return '';
    }
    if (words.accept('setroute')) {
      const nameif = this.nameif(words);
      words.finish();
      if (present) this.dhcp.relayGateways.add(nameif);
      else if (!this.dhcp.relayGateways.delete(nameif)) return ASA_INVALID_INPUT;
      this.dhcp.apply();
      return '';
    }
    words.expect('enable');
    const nameif = this.nameifRelaying(words);
    words.finish();
    if (present && !this.dhcp.hasRelayServer()) return ASA_NO_RELAY_SERVER;
    return this.dhcp.relay(nameif, present) ? '' : ASA_INVALID_INPUT;
  }

  interfaceRelay(text: string | undefined, present: boolean): string {
    const words = WordCursor.of(text);
    const port = this.selectedPort();
    if (words.accept('information')) {
      words.expect('trusted');
      words.finish();
      return this.dhcp.trust(port, present) ? '' : ASA_INVALID_INPUT;
    }
    words.expect('server');
    const address = words.require(ipv4);
    words.finish();
    return (present ? this.dhcp.addInterfaceRelayServer(port, address) : this.dhcp.removeInterfaceRelayServer(port, address)) ? '' : ASA_INVALID_INPUT;
  }

  private relayServer(words: WordCursor, present: boolean): string {
    const address = words.require(ipv4);
    const nameif = this.nameifRelaying(words);
    words.finish();
    const { relayServers } = this.dhcp;
    const at = relayServers.findIndex((server) => server.address === address && server.nameif === nameif);
    if (!present) {
      if (at < 0) return ASA_INVALID_INPUT;
      relayServers.splice(at, 1);
    } else if (at < 0) {
      const crowded = relayServers.filter((server) => server.nameif === nameif).length >= MOST_RELAY_SERVERS;
      if (crowded || this.dhcp.clientTakesRoute(this.fw.nameifHolder(nameif)!) !== undefined) return ASA_INVALID_INPUT;
      relayServers.push({ address, nameif });
    }
    this.dhcp.apply();
    return '';
  }

  showDhcpd(text: string | undefined): string {
    const words = WordCursor.of(text);
    if (words.accept('state')) { words.finish(); return this.state('DHCP Server', ['server']); }
    if (words.accept('statistics')) { words.finish(); return this.serverStatistics(); }
    words.expect('binding');
    const address = words.done() ? undefined : words.require(ipv4);
    words.finish();
    return this.bindings(address);
  }

  private bindings(address: string | undefined): string {
    const now = this.fw.now();
    const held = [...this.fw.getDhcp().getServer().getBindings()].filter(([ip]) => address === undefined || ip === address);
    return ['IP Address Client-id         Lease Expiration Type', ...held.map(([ip, binding]) =>
      `${ip} ${ciscoClientIdText(binding.clientId)} ${Math.max(0, Math.round((binding.leaseExpiration - now) / 1000))} seconds ${binding.type}`)].join('\n');
  }

  private state(title: string, roles: readonly AsaDhcpRole[]): string {
    const named = this.fw.interfaceNames().flatMap((port) => {
      const nameif = this.fw.getZoneTable().zoneOf(port);
      return nameif === undefined ? [] : [{ nameif, role: this.dhcp.roleOf(port) }];
    });
    const configured = named.some(({ role }) => role !== undefined && roles.includes(role));
    return [
      configured ? `Context Configured as ${title}` : 'Context Not Configured for DHCP',
      ...named.map(({ nameif, role }) => `Interface ${nameif}, ${role === undefined ? 'Not Configured for DHCP' : `Configured for ${ROLES[role]}`}`),
    ].join('\n');
  }

  private serverStatistics(): string {
    const server = this.fw.getDhcp().getServer();
    const { discovers, requests, declines, releases, informs, offers, acks, naks } = server.getStats();
    const bindings = [...server.getBindings().values()];
    return [
      ...UDP_ERRORS, '',
      row('Address pools', server.getAllPools().size),
      row('Automatic bindings', bindings.length),
      row('Expired bindings', this.dhcp.expiredBindings()),
      row('Malformed messages', 0), '',
      row('Message', 'Received'),
      ...[0, discovers, requests, declines, releases, informs].map((count, at) => row(REQUESTS[at], count)), '',
      row('Message', 'Sent'),
      ...[0, offers, acks, naks].map((count, at) => row(REPLIES[at], count)),
    ].join('\n');
  }

  clearDhcpd(text: string | undefined): string {
    const words = WordCursor.of(text);
    if (words.accept('statistics')) { words.finish(); this.dhcp.clearStatistics(); return ''; }
    words.expect('binding');
    const address = words.done() || words.accept('all') ? undefined : words.require(ipv4);
    words.finish();
    if (address === undefined) this.fw.getDhcp().clearAllLeases();
    else this.fw.getDhcp().clearLease(address);
    return '';
  }

  showDhcprelay(text: string | undefined): string {
    const words = WordCursor.of(text);
    if (words.accept('state')) { words.finish(); return this.state('DHCP Relay', ['relay']); }
    words.expect('statistics');
    words.finish();
    const relayed = this.fw.getDhcp().relayedMessages();
    return [...UDP_ERRORS, '', 'Packets Relayed',
      ...REQUESTS.map((name) => row(name, relayed.get(name) ?? 0)), '', ...REPLIES.map((name) => row(name, relayed.get(name) ?? 0))].join('\n');
  }

  clearDhcprelay(): string {
    this.fw.getDhcp().clearRelayedMessages();
    return '';
  }

  showLease(port: string): string {
    if (this.dhcp.clientTakesRoute(port) === undefined) return '';
    const lease = this.dhcp.lease(port);
    const nameif = this.fw.getZoneTable().zoneOf(port) ?? '';
    const state = this.fw.getDhcp().clientState(port);
    if (lease === null) return '';
    const elapsed = Math.floor((this.fw.now() - lease.leaseStart) / 1000);
    const left = (state === 'BOUND' ? lease.renewalTime : lease.leaseDuration) - elapsed;
    return [
      `Temp IP Addr:${lease.ipAddress} for peer on interface:${nameif}`,
      `Temp sub net mask:${lease.subnetMask}`,
      `   DHCP Lease server:${lease.serverIdentifier}, state:${BOUND_NUMBER} ${LEASE_STATES[state]}`,
      `   DHCP Transaction id:0x${lease.xid.toString(16).toUpperCase()}`,
      `   Lease:${lease.leaseDuration} secs, Renewal:${lease.renewalTime} secs, Rebind:${lease.rebindingTime} secs`,
      ...(lease.defaultGateway === null ? [] : [`   Temp default-gateway addr:${lease.defaultGateway}`]),
      `   Next timer fires after:${Math.max(0, left)} secs`,
      `   Retry count:0, Client-ID:cisco-${this.fw.getPort(port)?.getMAC().toCiscoString()}-${nameif}`,
    ].join('\n');
  }
}
