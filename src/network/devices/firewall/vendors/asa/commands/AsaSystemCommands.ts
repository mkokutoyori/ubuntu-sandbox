import type { AsaSystemHost } from '@/cli/vendors/asa/asaSystemFamily';
import { isValidIPv4 } from '@/network/core/ip';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { AsaFirewall } from '../AsaFirewall';
import { DEFAULT_UNREACHABLE_RATE, type AsaIcmpRule } from '../AsaIcmpRules';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { ASA_PROFILE } from '../AsaProfile';
import { ASA_DEFAULT_DNS_GROUP } from '../AsaRunningState';
import { asaIcmpType } from '../acl/AsaLiterals';
import { WordCursor } from '../acl/WordCursor';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const YEAR_DAYS = 365;
const SSH_COLUMNS = [4, 16, 8, 5, 11, 21, 21] as const;
const counted = (count: number, unit: string): string => `${count} ${unit}${count === 1 ? '' : 's'}`;
const share = (part: number, whole: number): number => Math.round((part * 100) / whole);
const bytes = (value: number): string => padToWidth(String(value), 16, 'right');
const within = (least: number, most: number) => (word: string): number | undefined => (/^\d{1,3}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);

function upFor(milliseconds: number): string {
  const days = Math.floor(milliseconds / DAY_MS);
  const hours = Math.floor((milliseconds % DAY_MS) / HOUR_MS);
  const years = Math.floor(days / YEAR_DAYS);
  if (years > 0) return `${counted(years, 'year')} ${counted(days % YEAR_DAYS, 'day')}`;
  if (days > 0) return `${counted(days, 'day')} ${counted(hours, 'hour')}`;
  const minutes = Math.floor((milliseconds % HOUR_MS) / 60_000);
  return hours > 0 ? `${counted(hours, 'hour')} ${counted(minutes, 'min')}` : `${counted(minutes, 'min')} ${counted(Math.floor((milliseconds % 60_000) / 1000), 'sec')}`;
}

export class AsaSystemCommands implements AsaSystemHost {
  constructor(private readonly fw: AsaFirewall, private readonly history: () => readonly string[]) {}

  private get state() { return this.fw.runningState(); }

  version(): string {
    const { fw } = this;
    const { chassis, model } = fw.getProfile();
    const changed = fw.lastConfigured();
    return [
      `Cisco Adaptive Security Appliance Software Version ${ASA_PROFILE.defaultVersion}`, '', 'Config file at boot was "startup-config"', '',
      `${fw.getName()} up ${upFor(fw.getUptimeMs())}`,
      ...(fw.failover().settings.enabled ? [`failover cluster up ${upFor(fw.getUptimeMs())}`] : []), '',
      `Hardware:   ${model}, ${chassis.memoryMb} MB RAM, ${chassis.cpuCount} CPU`, '',
      ...fw.getPorts().filter((port) => !port.getName().includes('.')).map((port, at) => `${padToWidth(String(at), 2, 'right')}: Ext: ${padToWidth(port.getName(), 20)}: address is ${dotted(port.getMAC().toString())}`), '',
      `Serial Number: ${fw.serialNumber()}`, '',
      changed === undefined ? 'Configuration has not been modified since last system restart.' : `Configuration last modified by ${changed.user} at ${fw.deviceClock().now(changed.at)}`,
    ].join('\n');
  }

  inventory(): string {
    return [`Name: "Chassis", DESCR: "${this.fw.getProfile().model} Adaptive Security Virtual Appliance"`, `PID: ${padToWidth(this.fw.getProfile().model, 18)}, VID: V01     , SN: ${this.fw.serialNumber()}`].join('\n');
  }

  cpuUsage(): string {
    const percent = Math.round(this.fw.getSystemLoad().cpuUsagePercent());
    return `CPU utilization for 5 seconds = ${percent}%; 1 minute: ${percent}%; 5 minutes: ${percent}%`;
  }

  memory(): string {
    const { usedKib, totalKib } = this.fw.getSystemLoad().memory();
    const used = Math.round(usedKib) * 1024;
    const total = totalKib * 1024;
    return [
      `Free memory:  ${bytes(total - used)} bytes (${100 - share(used, total)}%)`, `Used memory:  ${bytes(used)} bytes (${share(used, total)}%)`,
      '-------------     ------------------', `Total memory: ${bytes(total)} bytes (100%)`,
    ].join('\n');
  }

  hostname(qualified: boolean): string {
    const domain = this.state.dnsGroups.get(ASA_DEFAULT_DNS_GROUP)?.domain ?? '';
    return qualified && domain !== '' ? `${this.fw.getName()}.${domain}` : this.fw.getName();
  }

  checksum(): string { return `Cryptochecksum: ${this.state.savedChecksum ?? '00000000 00000000 00000000 00000000'}`; }

  commandHistory(): string { return this.history().map((line) => `  ${line}`).join('\n'); }

  addresses(text: string | undefined): string {
    const wanted = text === undefined ? undefined : this.fw.nameifHolder(text.trim()) ?? this.fw.interfaceTyped(text);
    if (text !== undefined && wanted === undefined) return ASA_INVALID_INPUT;
    const rows = (current: boolean): string[] => this.fw.interfaceNames().flatMap((name) => {
      if (wanted !== undefined && name !== wanted) return [];
      const info = this.fw.getInterfaceTable().get(name);
      const nameif = this.fw.getZoneTable().zoneOf(name);
      if (nameif === undefined || !info?.ip || !info.mask) return [];
      const ip = current ? info.ip : this.fw.failover().addressOf(name)?.active ?? info.ip;
      const method = this.state.addressMethods.get(name) ?? 'manual';
      return [`${padToWidth(name, 25)}${padToWidth(nameif, 23)}${padToWidth(ip, 16)}${padToWidth(info.mask, 16)}${method}`.trimEnd()];
    });
    const header = `${padToWidth('Interface', 25)}${padToWidth('Name', 23)}${padToWidth('IP address', 16)}${padToWidth('Subnet mask', 16)}Method`;
    return ['System IP Addresses:', header, ...rows(false), 'Current IP Addresses:', header, ...rows(true)].join('\n');
  }

  telnetSessions(address: string | undefined): string {
    if (address !== undefined && !isValidIPv4(address)) return ASA_INVALID_INPUT;
    return this.fw.administrativeSessions('telnet').filter(({ remote }) => address === undefined || remote.ip === address).map(({ id, remote }) => `\t${id}: ${remote.ip}`).join('\n');
  }

  kill(id: string): string { return this.fw.endAdministrativeSession('telnet', Number(id)) ? '' : ASA_INVALID_INPUT; }

  sshSessions(address: string | undefined): string {
    if (address !== undefined && !isValidIPv4(address)) return ASA_INVALID_INPUT;
    const row = (cells: readonly string[]): string => cells.map((cell, at) => (cell.length < SSH_COLUMNS[at] ? padToWidth(cell, SSH_COLUMNS[at]) : `${cell} `)).join('').trimEnd();
    return [
      row(['SID', 'Client IP', 'Version', 'Mode', 'Encryption', 'Hmac', 'State', 'Username']),
      ...this.fw.administrativeSessions('ssh').filter(({ remote }) => address === undefined || remote.ip === address).flatMap(({ id, remote, username, algorithms }) => {
        const way = (mode: string, cipher: string, mac: string | null, first: boolean): string => row([first ? String(id) : '', first ? remote.ip : '', first ? '2.0' : '', mode, cipher, mac ?? '-', 'SessionStarted', username]);
        return [
          way('IN', algorithms?.encryptionClientToServer ?? '-', algorithms?.macClientToServer ?? null, true), way('OUT', algorithms?.encryptionServerToClient ?? '-', algorithms?.macServerToClient ?? null, false),
        ];
      }),
    ].join('\n');
  }

  icmp(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const { icmp } = this.state;
    if (words.accept('unreachable')) {
      words.expect('rate-limit');
      const rate = words.require(within(1, 100));
      words.expect('burst-size');
      const burst = words.require(within(1, 10));
      words.finish();
      icmp.unreachable = present ? { rate, burst } : DEFAULT_UNREACHABLE_RATE;
      return '';
    }
    const rule = this.icmpRule(words);
    const at = icmp.rules.findIndex((each) => JSON.stringify(each) === JSON.stringify(rule));
    if (!present) {
      if (at < 0) return ASA_INVALID_INPUT;
      icmp.rules.splice(at, 1);
    } else if (at < 0) icmp.rules.push(rule);
    return '';
  }

  private icmpRule(words: WordCursor): AsaIcmpRule {
    const address = (word: string): string | undefined => (isValidIPv4(word) ? word : undefined);
    const permits = words.require((word) => ({ permit: true, deny: false }[word]));
    const where = words.accept('any') ? { network: '0.0.0.0', mask: '0.0.0.0' }
      : words.accept('host') ? { network: words.require(address), mask: '255.255.255.255' } : { network: words.require(address), mask: words.require(address) };
    const type = words.after(1) === undefined ? undefined : words.require(asaIcmpType);
    const nameif = words.require((word) => (this.fw.portNamed(word) === undefined ? undefined : word));
    words.finish();
    return { permits, ...where, ...(type === undefined ? {} : { type }), nameif };
  }

  managementAccess(nameif: string | undefined): string {
    if (nameif !== undefined && this.fw.portNamed(nameif) === undefined) return ASA_INVALID_INPUT;
    this.state.managementAccess = nameif ?? null;
    return '';
  }
}

function dotted(mac: string): string { return mac.replaceAll(':', '').toLowerCase().match(/.{4}/g)!.join('.'); }
