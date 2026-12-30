import type { ArgumentSpec } from '../../ArgumentTypes';
import type { CommandSpec } from '../../CommandTable';
import { asaSpec, number, rest, word } from './asaCommandSpec';
import { ASA_ALL_MODES } from './asaModes';

export interface AsaTimeHost {
  setClock(time: string, date: string): string;
  timezone(name: string | undefined, hours?: string, minutes?: string): string;
  summerTime(zone: string | undefined, rule?: string): string;
  showClock(detail: boolean): string;
  ntpServer(text: string, present: boolean): string;
  ntpAuthenticate(on: boolean): string;
  ntpTrustedKey(id: string, present: boolean): string;
  ntpKey(text: string, present: boolean): string;
  showNtpAssociations(detail: boolean): string;
  showNtpStatus(): string;
}

export interface AsaBannerHost {
  banner(kind: string, text: string | undefined): string;
}

const DETAIL: ArgumentSpec = { name: 'detail', type: 'ENUM', optional: true, description: 'Detail', values: [{ keyword: 'detail', description: 'Display detailed information' }] };
const KINDS: ArgumentSpec = {
  name: 'kind', type: 'ENUM', description: 'Banner',
  values: [
    { keyword: 'asdm', description: 'Display a post login banner (ASDM only)' }, { keyword: 'exec', description: 'Display a banner whenever an EXEC process is initiated' },
    { keyword: 'login', description: 'Display a banner before the username and password login prompts' }, { keyword: 'motd', description: 'Display a message-of-the-day banner' },
  ],
};
const HIGHEST_KEY_ID = 4294967295;

export function asaTimeFamily(host: () => AsaTimeHost, banners: () => AsaBannerHost): CommandSpec[] {
  const keepsArguments = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false });
  return [
    asaSpec('clock-set', ['clock', 'set', { name: 'time', type: 'WORD', literal: 'hh:mm:ss', description: 'Current time' }, rest('date', 'Month and day, then the year')], 'Manually set the clock', ['privileged'],
      ({ time, date }) => host().setClock(time ?? '', date ?? '')),
    asaSpec('clock-timezone', ['clock', 'timezone', word('zone', 'Name of the time zone'), number('hours', 'Hours of offset from UTC', [-23, 23]), number('minutes', 'Minutes of offset from UTC', [0, 59], true)],
      'Configure the time zone', ['config'], ({ zone, hours, minutes }) => host().timezone(zone, hours, minutes), () => host().timezone(undefined)),
    asaSpec('clock-summer-time', ['clock', 'summer-time', word('zone', 'Name of the time zone in summer'), rest('rule', 'When the summer time applies', [
      { keyword: 'recurring', description: 'Configure a recurring summer time' }, { keyword: 'date', description: 'Configure an absolute summer time' },
    ])], 'Configure the summer time', ['config'], ({ zone, rule }) => host().summerTime(zone, rule), () => host().summerTime(undefined)),
    asaSpec('show-clock', ['show', 'clock', DETAIL], 'Display the system clock', ASA_ALL_MODES, ({ detail }) => host().showClock(detail !== undefined)),
    keepsArguments(asaSpec('ntp-server', ['ntp', 'server', rest('text', 'IP address of the server, then key, source and prefer')], 'Configure an NTP server', ['config'],
      ({ text }) => host().ntpServer(text ?? '', true), ({ text }) => host().ntpServer(text ?? '', false))),
    asaSpec('ntp-authenticate', ['ntp', 'authenticate'], 'Authenticate the time sources', ['config'], () => host().ntpAuthenticate(true), () => host().ntpAuthenticate(false)),
    keepsArguments(asaSpec('ntp-trusted-key', ['ntp', 'trusted-key', number('id', 'Key ID', [1, HIGHEST_KEY_ID])], 'Key IDs for the trusted time sources', ['config'],
      ({ id }) => host().ntpTrustedKey(id ?? '', true), ({ id }) => host().ntpTrustedKey(id ?? '', false))),
    keepsArguments(asaSpec('ntp-authentication-key', ['ntp', 'authentication-key', rest('text', 'Key ID, then md5, sha1, sha256, sha512 or cmac, then the key')], 'Authentication key for the time sources', ['config'],
      ({ text }) => host().ntpKey(text ?? '', true), ({ text }) => host().ntpKey(text ?? '', false))),
    asaSpec('show-ntp-associations', ['show', 'ntp', 'associations', DETAIL], 'Display the NTP associations', ASA_ALL_MODES, ({ detail }) => host().showNtpAssociations(detail !== undefined)),
    asaSpec('show-ntp-status', ['show', 'ntp', 'status'], 'Display the NTP status', ASA_ALL_MODES, () => host().showNtpStatus()),
    asaSpec('banner', ['banner', KINDS, rest('text', 'Line of the banner')], 'Configure login/session banners', ['config'],
      ({ kind, text }) => banners().banner(kind ?? '', text ?? '')),
    asaSpec('no-banner', ['banner', KINDS], 'Configure login/session banners', ['config'], () => '', ({ kind }) => banners().banner(kind ?? '', undefined)),
  ];
}
