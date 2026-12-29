import { bytesToHex, utf8ToBytes } from '@/crypto/encoding';
import { md5 } from '@/crypto/hash';
import type { AsaConfigurationHost } from '@/cli/vendors/asa/asaConfigurationFamily';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_PROFILE } from '../AsaProfile';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT } from '../AsaMessages';
import type { AsaAccessCommands } from './AsaAccessCommands';

const NO_STARTUP = 'No Configuration';

export class AsaConfiguration implements AsaConfigurationHost {
  constructor(private readonly fw: AsaFirewall, private readonly access: AsaAccessCommands) {}

  showConfiguration(which: 'running' | 'startup', section: readonly string[]): string {
    const { startupConfiguration } = this.fw.runningState();
    if (which === 'startup') return startupConfiguration ?? NO_STARTUP;
    if (section.length === 0) return [': Saved', '', ':', `ASA Version ${ASA_PROFILE.defaultVersion} `, '!', ...this.lines(), ': end'].join('\n');
    return this.section(section).join('\n');
  }

  private section(words: readonly string[]): string[] {
    const wanted = words.map((word) => word.toLowerCase());
    const kept: string[] = [];
    let keeping = false;
    for (const line of this.lines()) {
      if (line === '!') { keeping = false; continue; }
      if (!line.startsWith(' ')) {
        const typed = line.toLowerCase().split(' ');
        keeping = wanted.every((word, at) => typed[at] === word);
      }
      if (keeping) kept.push(line);
    }
    return kept;
  }

  lines(): string[] {
    const { fw } = this;
    const state = fw.runningState();
    const policy = fw.accessPolicy();
    const natLines = [...state.manualNatLines.values()];
    const after = (line: string): boolean => line.split(' ')[2] === 'after-auto';
    const lines = [
      `hostname ${fw.getName()}`,
      ...(state.enablePassword === null ? [] : [`enable password ${state.enablePassword} pbkdf2`]),
      ...(state.loginPassword === null ? [] : [`passwd ${state.loginPassword} encrypted`]),
      'names', ...[...state.names].map(([name, address]) => `name ${address} ${name}`),
      '!', ...this.interfaceLines(),
      ...policy.timeRangeLines(),
      ...this.dnsLines(),
      ...(fw.sameSecurityTrafficEnabled('inter-interface') ? ['same-security-traffic permit inter-interface'] : []),
      ...(fw.sameSecurityTrafficEnabled('intra-interface') ? ['same-security-traffic permit intra-interface'] : []),
      ...policy.catalog.configurationLines(),
      ...policy.catalog.groupLines(),
      ...policy.lists.configurationLines(),
      ...this.denyFlowLines(),
      ...this.loggingLines(),
      ...natLines.filter((line) => !after(line)),
      '!',
      ...[...state.objectNatLines].flatMap(([name, line]) => [`object network ${name}`, ` ${line}`]),
      ...(state.objectNatLines.size > 0 ? ['!'] : []),
      ...natLines.filter(after),
      ...policy.lists.bindingLines(),
      ...state.routeLines.map((route) => `route ${route.nameif} ${route.network} ${route.mask} ${route.gateway} ${route.metric}`),
      ...state.aaaLines,
      ...this.managementLines(),
      ...[...state.accounts.values()].map((account) => `username ${account.name}${account.secret === null ? '' : ` password ${account.secret} pbkdf2`} privilege ${account.privilege}`),
    ];
    return lines;
  }

  private interfaceLines(): string[] {
    return this.fw.getInterfaceTable().names().flatMap((name) => {
      const info = this.fw.getInterfaceTable().get(name);
      const zone = this.fw.getZoneTable().zoneOf(name);
      return [
        `interface ${name}`,
        ...(info?.description ? [` description ${info.description}`] : []),
        ...(this.fw.getInterfaceTable().isUp(name) ? [] : [' shutdown']),
        zone === undefined ? ' no nameif' : ` nameif ${zone}`,
        zone === undefined ? ' no security-level' : ` security-level ${this.fw.securityLevelOf(name) ?? 0}`,
        info?.ip && info.mask ? ` ip address ${info.ip} ${info.mask}` : ' no ip address',
        '!',
      ];
    });
  }

  private dnsLines(): string[] {
    const { dnsLookupInterfaces, dnsGroups } = this.fw.runningState();
    return [
      ...[...dnsLookupInterfaces].map((nameif) => `dns domain-lookup ${nameif}`),
      ...[...dnsGroups].flatMap(([name, group]) => [
        `dns server-group ${name}`,
        ...group.servers.map((server) => ` name-server ${server}`),
        ...(group.domain === '' ? [] : [` domain-name ${group.domain}`]),
      ]),
    ];
  }

  private denyFlowLines(): string[] {
    const { denyFlow } = this.fw.runningState();
    return (['alert-interval', 'deny-flow-max'] as const)
      .flatMap((key) => (denyFlow[key] === undefined ? [] : [`access-list ${key} ${denyFlow[key]}`]));
  }

  private loggingLines(): string[] {
    const logging = this.fw.getLoggingConfig();
    const hosts = this.fw.runningState().loggingHostInterfaces;
    const configured = logging.asRunningConfigLines().filter((line) => line.startsWith('logging ')).map((line) => {
      const host = /^logging host (\S+)(.*)$/.exec(line);
      const nameif = host ? hosts.get(host[1]) : undefined;
      return host && nameif !== undefined ? `logging host ${nameif} ${host[1]}${host[2]}` : line;
    });
    return [...(logging.enabled ? ['logging enable'] : []), ...configured];
  }

  private managementLines(): string[] {
    const state = this.fw.runningState();
    return [
      ...state.managementSources.filter((source) => source.service === 'telnet').map((source) => `telnet ${source.network} ${source.mask} ${source.iface}`),
      ...state.managementSources.filter((source) => source.service === 'ssh').map((source) => `ssh ${source.network} ${source.mask} ${source.iface}`),
      `ssh timeout ${state.sshTimeoutMinutes}`,
      ...(state.sshVersion === null ? [] : [`ssh version ${state.sshVersion}`]),
      ...(state.sshScopy ? ['ssh scopy enable'] : []),
      ...(state.sshKeyExchangeGroup === null ? [] : [`ssh key-exchange group ${state.sshKeyExchangeGroup}`]),
      ...(state.sshEncryptionCustom.length === 0 ? [] : [`ssh cipher encryption custom ${state.sshEncryptionCustom.join(':')}`]),
      ...(state.sshIntegrityCustom.length === 0 ? [] : [`ssh cipher integrity custom ${state.sshIntegrityCustom.join(':')}`]),
    ];
  }

  writeMemory(): string {
    const text = this.showConfiguration('running', []);
    const bytes = utf8ToBytes(text);
    this.fw.runningState().startupConfiguration = text;
    const sum = bytesToHex(md5(bytes)).match(/.{8}/g)!.join(' ');
    return ['Building configuration...', `Cryptochecksum: ${sum}`, '', `${bytes.length} bytes copied in 0.210 secs`, '[OK]'].join('\n');
  }

  writeErase(): string {
    this.fw.runningState().startupConfiguration = null;
    return '[OK]';
  }

  clearConfigure(words: readonly string[]): string {
    const [section, name, ...rest] = words;
    if (section === undefined) return ASA_INCOMPLETE;
    if (rest.length > 0) return ASA_INVALID_INPUT;
    const state = this.fw.runningState();
    if (section === 'all') {
      for (const each of ['access-group', 'access-list', 'nat', 'route', 'object-group', 'object', 'time-range']) this.clearConfigure([each]);
      return '';
    }
    if (section === 'route') {
      for (const route of state.routeLines.splice(0)) this.fw.removeRoute(route.network, route.mask, route.gateway);
      return '';
    }
    if (section === 'nat') {
      for (const id of [...state.manualNatLines.keys(), ...state.objectNatLines.keys()]) this.fw.getNatPolicy().remove(id);
      state.manualNatLines.clear();
      state.objectNatLines.clear();
      return '';
    }
    return this.access.clearConfiguration(section, name) ? '' : ASA_INVALID_INPUT;
  }
}
