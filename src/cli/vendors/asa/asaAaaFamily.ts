import type { EnumValue } from '../../ArgumentTypes';
import type { CommandSpec } from '../../CommandTable';
import { asaSpec, choice, number, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export type AsaLdapSetting = 'baseDn' | 'groupBaseDn' | 'subtree' | 'namingAttribute' | 'loginDn' | 'loginPassword' | 'overSsl' | 'serverType' | 'attributeMap';

export interface AsaAaaHost {
  ldapSetting(which: AsaLdapSetting, text: string | undefined): string;
  trafficRule(service: 'authentication' | 'authorization' | 'accounting', acl: string, nameif: string, tag: string, present: boolean): string;
  httpPrompt(text: string | undefined): string;
  showUsers(user: string | undefined): string;
  clearUsers(user: string | undefined): string;
  attributeMap(name: string, present: boolean): string;
  mapName(attribute: string, cisco: string, present: boolean): string;
  mapValue(attribute: string, from: string, to: string, present: boolean): string;
  aaaServer(text: string, present: boolean): string;
  groupSetting(setting: 'max-failed-attempts' | 'reactivation-mode' | 'accounting-mode', text: string | undefined): string;
  serverKey(text: string | undefined): string;
  serverWait(which: 'timeout' | 'retry-interval', seconds: string | undefined): string;
  serverPort(which: 'authentication-port' | 'accounting-port' | 'server-port', port: string | undefined): string;
  requireMessageAuthenticator(required: boolean): string;
  mschapv2Capable(capable: boolean): string;
  accounting(console: string, group: string | undefined): string;
  commandAccounting(text: string | undefined): string;
  testAuthentication(text: string): string;
  showServers(text: string | undefined): string;
  clearStatistics(text: string | undefined): string;
}

const GROUP = 'config-aaa-server-group';
const HOST = 'config-aaa-server-host';

const REACTIVATION: readonly EnumValue[] = [
  { keyword: 'depletion', description: 'Reactivate the failed servers once all the servers of the group are inactive' },
  { keyword: 'timed', description: 'Reactivate the failed servers after 30 seconds of down time' },
];
const ACCOUNTING: readonly EnumValue[] = [
  { keyword: 'simultaneous', description: 'Send accounting messages to all servers in the group' },
  { keyword: 'single', description: 'Send accounting messages to a single server' },
];
const CHOSEN: readonly EnumValue[] = [{ keyword: 'protocol', description: 'Servers of a protocol: radius, tacacs+ or ldap' }];

const MAP = 'config-ldap-attribute-map';

function ldapSpecs(host: () => AsaAaaHost): CommandSpec[] {
  const setting = (path: string, which: AsaLdapSetting, description: string): CommandSpec =>
    asaSpec(`aaa-${path}`, [path, rest('text', description)], description, [HOST], ({ text }) => host().ldapSetting(which, text), () => host().ldapSetting(which, undefined));
  const kept = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false }) as CommandSpec;
  return [
    setting('ldap-base-dn', 'baseDn', 'Location in the LDAP hierarchy where the search begins'), setting('ldap-group-base-dn', 'groupBaseDn', 'Location where the groups are searched'),
    setting('ldap-naming-attribute', 'namingAttribute', 'Attribute that identifies an entry'), setting('ldap-login-dn', 'loginDn', 'Name of the directory object the ASA binds as'),
    setting('ldap-login-password', 'loginPassword', 'Password of the login DN'), setting('ldap-attribute-map', 'attributeMap', 'Attribute map to use'),
    asaSpec('aaa-ldap-scope', ['ldap-scope', choice([['onelevel', 'Search one level beneath the base DN'], ['subtree', 'Search all levels beneath the base DN']], 'scope')], 'Extent of the search', [HOST], ({ scope }) => host().ldapSetting('subtree', scope), () => host().ldapSetting('subtree', undefined)),
    asaSpec('aaa-ldap-over-ssl', ['ldap-over-ssl', 'enable'], 'Require an SSL connection to the LDAP server', [HOST], () => host().ldapSetting('overSsl', 'enable'), () => host().ldapSetting('overSsl', undefined)),
    asaSpec('aaa-server-type', ['server-type', word('type', 'auto-detect, microsoft, sun, generic, openldap or novell')], 'Model of the LDAP server', [HOST], ({ type }) => host().ldapSetting('serverType', type), () => host().ldapSetting('serverType', undefined)),
    kept(asaSpec('ldap-attribute-map', ['ldap', 'attribute-map', word('name', 'Name of the attribute map')], 'Configure an LDAP attribute map', ['config'], ({ name }) => host().attributeMap(name ?? '', true), ({ name }) => host().attributeMap(name ?? '', false))),
    kept(asaSpec('ldap-map-name', ['map-name', word('attribute', 'User-defined attribute name'), word('cisco', 'Cisco attribute name')], 'Map an attribute name', [MAP],
      ({ attribute, cisco }) => host().mapName(attribute ?? '', cisco ?? '', true), ({ attribute, cisco }) => host().mapName(attribute ?? '', cisco ?? '', false))),
    kept(asaSpec('ldap-map-value', ['map-value', word('attribute', 'User-defined attribute name'), word('from', 'User-defined value'), word('to', 'Cisco value')], 'Map an attribute value', [MAP],
      ({ attribute, from, to }) => host().mapValue(attribute ?? '', from ?? '', to ?? '', true), ({ attribute, from, to }) => host().mapValue(attribute ?? '', from ?? '', to ?? '', false))),
  ];
}

export function asaAaaFamily(host: () => AsaAaaHost): CommandSpec[] {
  const consoles = choice([
    ['enable', 'Account for the entry to and exit from privileged EXEC mode'], ['serial', 'Account for the serial console sessions'],
    ['ssh', 'Account for the SSH sessions'], ['telnet', 'Account for the Telnet sessions'],
  ], 'console');
  const groupSetting = (setting: 'max-failed-attempts' | 'reactivation-mode' | 'accounting-mode', description: string, values: readonly EnumValue[] = []): CommandSpec => asaSpec(
    `aaa-${setting}`, [setting, rest('text', description, values)], description, [GROUP], ({ text }) => host().groupSetting(setting, text ?? ''), () => host().groupSetting(setting, undefined));
  const port = (which: 'authentication-port' | 'accounting-port' | 'server-port', least: number, description: string): CommandSpec => asaSpec(
    `aaa-${which}`, [which, number('port', description, [least, 65535])], description, [HOST], (args) => host().serverPort(which, args.port), () => host().serverPort(which, undefined));
  const wait = (which: 'timeout' | 'retry-interval', most: number, description: string): CommandSpec => asaSpec(
    `aaa-${which}`, [which, number('seconds', description, [1, most])], description, [HOST], ({ seconds }) => host().serverWait(which, seconds), () => host().serverWait(which, undefined));
  return [
    ...ldapSpecs(host),
    ...(['authentication', 'authorization', 'accounting'] as const).map((service) => ({
      ...asaSpec(`aaa-${service}-match`, ['aaa', service, 'match', word('acl', 'Extended access list of the traffic'), word('nameif', 'Interface the users come from'), word('tag', 'Name of the AAA server group')], `Traffic that needs ${service}`, ['config'],
        ({ acl, nameif, tag }) => host().trafficRule(service, acl ?? '', nameif ?? '', tag ?? '', true), ({ acl, nameif, tag }) => host().trafficRule(service, acl ?? '', nameif ?? '', tag ?? '', false)), undoOmitsArguments: false,
    }) as CommandSpec),
    asaSpec('auth-prompt', ['auth-prompt', 'prompt', rest('text', 'Challenge text, up to 235 characters')], 'Challenge text for the users of the firewall', ['config'], ({ text }) => host().httpPrompt(text), () => host().httpPrompt(undefined)),
    asaSpec('show-uauth', ['show', 'uauth', word('user', 'Name of the user', true)], 'Display the authenticated users', ASA_ENABLED_MODES, ({ user }) => host().showUsers(user)),
    asaSpec('clear-uauth', ['clear', 'uauth', word('user', 'Name of the user', true)], 'Forget the authenticated users', ASA_ENABLED_MODES, ({ user }) => host().clearUsers(user)),
    { ...asaSpec('aaa-server', ['aaa-server', rest('text', 'Name of the group, then protocol, [(interface)] host, or active|fail host')], 'Configure a AAA server group or a AAA server, or change the state of a server', ['privileged', 'config'],
      ({ text }) => host().aaaServer(text ?? '', true), ({ text }) => host().aaaServer(text ?? '', false)), undoOmitsArguments: false } as CommandSpec,
    groupSetting('max-failed-attempts', '<1-5>  Number of failed transactions before a server is deactivated'),
    groupSetting('reactivation-mode', 'How the failed servers are reactivated', REACTIVATION),
    groupSetting('accounting-mode', 'Where the accounting messages are sent', ACCOUNTING),
    asaSpec('aaa-key', ['key', rest('text', 'Secret shared with the server, up to 127 characters')], 'Specify the secret used to authenticate the NAS to the AAA server', [HOST],
      ({ text }) => host().serverKey(text ?? ''), () => host().serverKey(undefined)),
    wait('timeout', 300, 'Time to wait for the server, in seconds'),
    wait('retry-interval', 10, 'Time between two attempts, in seconds'),
    port('authentication-port', 1, 'Port of the RADIUS authentication'),
    port('accounting-port', 1, 'Port of the RADIUS accounting'),
    port('server-port', 0, 'Port of the AAA server'),
    asaSpec('aaa-message-authenticator', ['message-authenticator-required'], 'Require the Message-Authenticator attribute', [HOST],
      () => host().requireMessageAuthenticator(true), () => host().requireMessageAuthenticator(false)),
    asaSpec('aaa-mschapv2', ['mschapv2-capable'], 'Use MS-CHAPv2 with the RADIUS server', [HOST], () => host().mschapv2Capable(true), () => host().mschapv2Capable(false)),
    asaSpec('aaa-accounting-console', ['aaa', 'accounting', consoles, 'console', word('group', 'Name of the AAA server group')], 'Account for administrative access', ['config'],
      (args) => host().accounting(args.console ?? '', args.group), (args) => host().accounting(args.console ?? '', undefined)),
    asaSpec('aaa-accounting-command', ['aaa', 'accounting', 'command', rest('text', '[privilege LEVEL], then the TACACS+ server group')], 'Account for the commands entered at the CLI', ['config'],
      ({ text }) => host().commandAccounting(text ?? ''), () => host().commandAccounting(undefined)),
    asaSpec('test-aaa-server', ['test', 'aaa-server', 'authentication', rest('text', 'Name of the group, then host, username and password')], 'Test the authentication of a user', ASA_ENABLED_MODES,
      ({ text }) => host().testAuthentication(text ?? '')),
    asaSpec('show-aaa-server', ['show', 'aaa-server', rest('text', 'Name of the group, then host', CHOSEN, true)], 'Display AAA server statistics', ASA_ENABLED_MODES, ({ text }) => host().showServers(text)),
    asaSpec('clear-aaa-server', ['clear', 'aaa-server', 'statistics', rest('text', 'Name of the group, then host', CHOSEN, true)], 'Reset AAA server statistics', ASA_ENABLED_MODES,
      ({ text }) => host().clearStatistics(text)),
  ];
}
