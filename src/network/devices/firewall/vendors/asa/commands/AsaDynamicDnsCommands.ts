import type { AsaDynamicDnsHost } from '@/cli/vendors/asa/asaDynamicDnsFamily';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { AsaUpdateMethod, DEFAULT_WEB_UPDATE_TYPE, webUpdateUrl, type AsaDynamicDns, type AsaServerUpdates, type AsaUpdateInterval, type AsaWebUpdateType } from '../ddns/AsaDynamicDns';

const METHOD_COLUMN = 30;
const HOST_NAME = /^[\w-]+(?:\.[\w-]+)*$/;
const LONGEST_NAME = 253;

export class AsaDynamicDnsCommands implements AsaDynamicDnsHost {
  private selected?: string;

  constructor(private readonly fw: AsaFirewall, private readonly shell: { selectedPort(): string; enterMethod(): void }) {}

  private get updates(): AsaDynamicDns { return this.fw.dynamicDns(); }

  method(name: string, present: boolean): string {
    if (!present) return this.updates.removeMethod(name) ? '' : ASA_INVALID_INPUT;
    if (!this.updates.methods.has(name)) this.updates.methods.set(name, new AsaUpdateMethod(name));
    this.selected = name;
    this.shell.enterMethod();
    return '';
  }

  private change(apply: (method: AsaUpdateMethod) => boolean): string {
    const method = this.updates.methods.get(this.selected ?? '');
    if (method === undefined || !apply(method)) return ASA_INVALID_INPUT;
    this.updates.methodChanged(method);
    return '';
  }

  standard(both: boolean, present: boolean): string {
    return this.change((method) => {
      if (!present && method.kind?.by !== 'ddns') return false;
      method.kind = present ? { by: 'ddns', both } : undefined;
      return true;
    });
  }

  interval(typed: AsaUpdateInterval | undefined): string {
    return this.change((method) => { method.interval = typed; return true; });
  }

  webUrl(url: string | undefined, present: boolean): string {
    if (present && (url === undefined || webUpdateUrl(url) === undefined)) return url === undefined ? ASA_INCOMPLETE : ASA_INVALID_INPUT;
    return this.change((method) => {
      if (!present && (method.kind?.by !== 'web' || (url !== undefined && method.kind.url !== url))) return false;
      method.kind = present ? { by: 'web', url: url! } : undefined;
      return true;
    });
  }

  webType(text: string | undefined, present: boolean): string {
    if (!present) return this.change((method) => { method.webType = undefined; return true; });
    const words = WordCursor.of(text);
    const family = words.require((word) => (word === 'ipv4' || word === 'ipv6' || word === 'both' ? word : undefined));
    const type: AsaWebUpdateType = family !== 'ipv4' && words.accept('all') ? `${family} all` : family;
    words.finish();
    return this.change((method) => { method.webType = type; return true; });
  }

  association(text: string | undefined, present: boolean): string {
    const port = this.shell.selectedPort();
    const words = WordCursor.of(text);
    if (words.done()) {
      if (present) return ASA_INCOMPLETE;
      this.updates.configure(port, (held) => { held.method = undefined; held.hostname = undefined; });
      return '';
    }
    if (words.accept('hostname')) {
      const name = words.require((word) => (word.length <= LONGEST_NAME && HOST_NAME.test(word) ? word : undefined));
      words.finish();
      if (!present && this.updates.on(port)?.hostname !== name) return ASA_INVALID_INPUT;
      this.updates.configure(port, (held) => { held.hostname = present ? name : undefined; });
      return '';
    }
    const method = words.require((word) => this.updates.methods.get(word));
    words.finish();
    if (!present && this.updates.on(port)?.method !== method) return ASA_INVALID_INPUT;
    this.updates.configure(port, (held) => { held.method = present ? method : undefined; });
    return '';
  }

  clientUpdates(server: AsaServerUpdates | undefined): string {
    this.updates.requestedFromServers = server;
    return '';
  }

  interfaceClientUpdates(server: AsaServerUpdates | undefined): string {
    this.updates.configure(this.shell.selectedPort(), (held) => { held.serverUpdates = server; });
    return '';
  }

  showInterfaces(nameif: string | undefined): string {
    const chosen = nameif === undefined ? undefined : this.fw.nameifHolder(nameif);
    if (nameif !== undefined && chosen === undefined) return ASA_INVALID_INPUT;
    return this.fw.interfaceNames().filter((port) => chosen === undefined || port === chosen).flatMap((port) => {
      const held = this.updates.on(port);
      if (held?.method === undefined) return [];
      return [[
        `Dynamic DNS Update on ${this.fw.getZoneTable().zoneOf(port) ?? port}:`,
        `  ${padToWidth('Update Method Name', METHOD_COLUMN)}Update Destination`,
        `  ${padToWidth(held.method.name, METHOD_COLUMN)}not available`,
        ...(held.method.kind?.by === 'web' ? ['', ...this.lastUpdate(held.lastWeb)] : []),
      ].join('\n')];
    }).join('\n\n');
  }

  private lastUpdate(last: NonNullable<ReturnType<AsaDynamicDns['on']>>['lastWeb']): string[] {
    if (last === undefined) return ['Last Update Not attempted'];
    return [
      `Last Update attempted on ${this.fw.deviceClock().now(last.at)}`,
      ...(last.failure === undefined ? ['Status : Success', `FQDN : ${last.fqdn}`, `IP addresses(s): ${last.addresses.join(',')}`] : ['Status : Failed', `Reason : ${last.failure}`]),
    ];
  }

  showMethods(name: string | undefined): string {
    const { methods } = this.updates;
    if (name !== undefined && !methods.has(name)) return ASA_INVALID_INPUT;
    return [...methods.values()].filter((method) => name === undefined || method.name === name).map(({ name: called, kind, webType, interval }) => [
      `Dynamic DNS Update Method: ${called}`,
      ...(kind?.by === 'ddns' ? [`IETF standardized Dynamic DNS ${kind.both ? '\'A\' and \'PTR\' records' : '\'A\' record'} update`] : []),
      ...(kind?.by === 'web' ? ['Dynamic DNS updated via HTTP(s) protocols', '  URL used to update record:', kind.url, `  Update type configured: ${webType ?? DEFAULT_WEB_UPDATE_TYPE}`] : []),
      ...(interval === undefined ? [] : [`${kind?.by === 'web' ? '  ' : ''}Maximum update interval: ${interval.days} days ${interval.hours} hours ${interval.minutes} minutes ${interval.seconds} seconds`]),
    ].join('\n')).join('\n\n');
  }
}
