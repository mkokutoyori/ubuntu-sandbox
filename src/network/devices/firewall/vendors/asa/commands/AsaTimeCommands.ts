import type { AsaTimeHost } from '@/cli/vendors/asa/asaTimeFamily';
import { isValidIPv4 } from '@/network/core/ip';
import { showNtpAssociations, showNtpAssociationsDetail, showNtpStatus } from '@/network/devices/shells/cisco/CiscoCommonShow';
import { parseSummerTimeRule } from '@/network/devices/shells/cisco/clockSummerTime';
import type { ShowStateDevice } from '@/network/devices/shells/cli/showState';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { clockSetting } from '../time/AsaDeviceClock';

const ALGORITHMS: ReadonlyMap<string, string> = new Map([['md5', 'MD5'], ['sha1', 'SHA1'], ['sha256', 'SHA256'], ['sha512', 'SHA512'], ['cmac', 'CMAC']]);
const LONGEST_KEY = 32;
const HIGHEST_KEY_ID = 4294967295;
const ROUTER_ONLY = /^(ntp uptime|loopfilter state|system poll)/;
const LEGEND = '* master (synced), # master (unsynced), + selected, - candidate, ~ configured';

const keyId = (word: string): number | undefined => (/^\d{1,10}$/.test(word) && Number(word) >= 1 && Number(word) <= HIGHEST_KEY_ID ? Number(word) : undefined);

export class AsaTimeCommands implements AsaTimeHost {
  constructor(private readonly fw: AsaFirewall) {}

  private get clock() { return this.fw.deviceClock(); }

  private get agent() { return this.fw.getNtpAgent(); }

  private get viewed(): ShowStateDevice { return this.fw as unknown as ShowStateDevice; }

  setClock(time: string, date: string): string {
    const local = clockSetting(time, date.trim().split(/\s+/));
    if (local === undefined) return ASA_INVALID_INPUT;
    this.fw.setLocalClock(local);
    return '';
  }

  timezone(name: string | undefined, hours?: string, minutes?: string): string {
    if (name === undefined) { this.clock.clearZone(); return ''; }
    const whole = Number(hours);
    const sign = hours!.startsWith('-') ? -1 : 1;
    this.clock.setZone(name, sign * (Math.abs(whole) * 60 + Number(minutes ?? 0)));
    return '';
  }

  summerTime(zone: string | undefined, rule?: string): string {
    if (zone === undefined) { this.clock.clearSummer(); return ''; }
    const parsed = parseSummerTimeRule((rule ?? '').trim().split(/\s+/)).rule;
    if (parsed === null) return ASA_INVALID_INPUT;
    this.clock.setSummer(zone, parsed);
    return '';
  }

  showClock(detail: boolean): string {
    const now = this.fw.getSystemClockMs();
    const source = this.agent.isSynced() ? 'NTP' : this.fw.getSystemClock().isSetManually() ? 'user configuration' : 'hardware calendar';
    return [this.clock.now(now), ...(detail ? [`Time source is ${source}`, ...this.clock.summerTime(now)] : [])].join('\n');
  }

  ntpServer(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const address = words.require((word) => (isValidIPv4(word) ? word : undefined));
    if (!present) {
      if (this.agent.getAssociation(address) === undefined) return ASA_INVALID_INPUT;
      this.agent.removeServer(address);
      return '';
    }
    const key = words.accept('key') ? words.require(keyId) : undefined;
    const nameif = words.accept('source') ? words.require((word) => (this.fw.portNamed(word) === undefined ? undefined : word)) : undefined;
    const prefer = words.accept('prefer');
    words.finish();
    this.agent.removeServer(address);
    this.agent.addServer(address, prefer, key, 'ntp', nameif === undefined ? {} : { sourceInterface: this.fw.portNamed(nameif) });
    return '';
  }

  ntpAuthenticate(on: boolean): string {
    this.agent.setAuthenticate(on);
    return '';
  }

  ntpTrustedKey(id: string, present: boolean): string {
    if (present) this.agent.addTrustedKey(Number(id));
    else this.agent.removeTrustedKey(Number(id));
    return '';
  }

  ntpKey(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const id = words.require(keyId);
    if (!present) {
      if (!this.agent.getConfig().authKeys.has(id)) return ASA_INVALID_INPUT;
      this.agent.removeAuthKey(id);
      return '';
    }
    const algorithm = words.require((word) => ALGORITHMS.get(word));
    if (words.peek() === '0' && words.after(1) !== undefined) words.take();
    const key = words.require((word) => (word.length <= LONGEST_KEY ? word : undefined));
    words.finish();
    this.agent.addAuthKey(id, algorithm, key);
    return '';
  }

  showNtpAssociations(detail: boolean): string {
    if (detail) return showNtpAssociationsDetail(this.viewed);
    return showNtpAssociations(this.viewed, LEGEND);
  }

  showNtpStatus(): string { return showNtpStatus(this.viewed).split('\n').filter((line) => !ROUTER_ONLY.test(line)).join('\n'); }

  clearNtp(): void {
    const { associations, authKeys, trustedKeys } = this.agent.getConfig();
    for (const address of [...associations.keys()]) this.agent.removeServer(address);
    for (const id of [...authKeys.keys()]) this.agent.removeAuthKey(id);
    for (const id of [...trustedKeys]) this.agent.removeTrustedKey(id);
    this.agent.setAuthenticate(false);
  }

  clearClock(): void { this.clock.reset(); }

  ntpLines(): string[] {
    const { associations, authKeys, trustedKeys, authenticate } = this.agent.getConfig();
    const nameifOf = (port: string): string => this.fw.getZoneTable().zoneOf(port) ?? port;
    return [
      ...[...authKeys.values()].map(({ id, algo, key }) => `ntp authentication-key ${id} ${algo.toLowerCase()} ${key}`),
      ...(authenticate ? ['ntp authenticate'] : []),
      ...[...trustedKeys].map((id) => `ntp trusted-key ${id}`),
      ...[...associations.values()].map(({ serverIp, keyId: key, sourceInterface, prefer }) => [
        `ntp server ${serverIp}`, ...(key === undefined ? [] : [`key ${key}`]), ...(sourceInterface ? [`source ${nameifOf(sourceInterface)}`] : []), ...(prefer ? ['prefer'] : []),
      ].join(' ')),
    ];
  }
}
