import { profileSpecMatches, type NetFirewallRuleEntry } from './netFirewallRule';

export const FIREWALL_OPERATIONAL_LOG = 'Microsoft-Windows-Windows Firewall With Advanced Security/Firewall';
export const FIREWALL_PROVIDER = 'Microsoft-Windows-Windows Firewall With Advanced Security';
export const WMI_PROVIDER_HOST = 'C:\\Windows\\System32\\wbem\\WmiPrvSE.exe';
export const NETSH_IMAGE = 'C:\\Windows\\System32\\netsh.exe';

export type FirewallRuleChange = 'added' | 'modified' | 'deleted';

export interface FirewallModifier {
  readonly userSid: string;
  readonly application: string;
}

export interface FirewallLogRecord {
  readonly eventId: number;
  readonly message: string;
  readonly data: Record<string, string>;
}

const PROFILE_BITS: Readonly<Record<string, number>> = { Domain: 1, Private: 2, Public: 4 };
const ALL_PROFILES = 0x7fffffff;
const PROTOCOL_NUMBERS: Readonly<Record<string, string>> = { any: '256', tcp: '6', udp: '17', icmpv4: '1', icmpv6: '58' };

const wildcard = (value: string): string => (value === 'Any' ? '*' : value);

const firewallProfilesOf = (spec: string): string[] => Object.keys(PROFILE_BITS).filter((name) => profileSpecMatches(spec, name));

function profilesText(profile: string): string {
  const named = firewallProfilesOf(profile);
  if (named.length === 3) return 'Private,Domain, Public';
  return ['Private', 'Domain', 'Public'].filter((name) => named.includes(name)).join(',');
}

function profilesNumber(profile: string): string {
  const named = firewallProfilesOf(profile);
  return String(named.length === 3 ? ALL_PROFILES : named.reduce((bits, name) => bits + (PROFILE_BITS[name] ?? 0), 0));
}

const lines = (header: string, title: string, fields: ReadonlyArray<readonly [string, string]>): string =>
  [header, '', title, ...fields.map(([label, value]) => `\t${label}:\t${value}`)].join('\n');

const modifierFields = (by: FirewallModifier): ReadonlyArray<readonly [string, string]> =>
  [['Modifying User', by.userSid], ['Modifying Application', by.application]];

function ruleFields(rule: NetFirewallRuleEntry, by: FirewallModifier): ReadonlyArray<readonly [string, string]> {
  return [
    ['Rule ID', rule.name], ['Rule Name', rule.displayName], ['Origin', 'Local'], ['Active', rule.enabled ? 'Yes' : 'No'],
    ['Direction', rule.direction], ['Profiles', profilesText(rule.profile)], ['Action', rule.action], ['Application Path', ''],
    ['Service Name', ''], ['Protocol', rule.protocol], ['Security Options', 'None'], ['Edge Traversal', 'None'], ...modifierFields(by),
  ];
}

function ruleData(rule: NetFirewallRuleEntry, by: FirewallModifier): Record<string, string> {
  return {
    RuleId: rule.name, RuleName: rule.displayName, Origin: '1', ApplicationPath: '', ServiceName: '',
    Direction: rule.direction === 'Inbound' ? '1' : '2', Protocol: PROTOCOL_NUMBERS[rule.protocol.toLowerCase()] ?? rule.protocol,
    LocalPorts: wildcard(rule.localPort), RemotePorts: wildcard(rule.remotePort), Action: rule.action === 'Allow' ? '3' : '2',
    Profiles: profilesNumber(rule.profile), LocalAddresses: wildcard(rule.localAddress), RemoteAddresses: wildcard(rule.remoteAddress),
    RemoteMachineAuthorizationList: '', RemoteUserAuthorizationList: '', EmbeddedContext: rule.group, Flags: '1',
    Active: rule.enabled ? '1' : '0', EdgeTraversal: '0', LooseSourceMapped: '0', SecurityOptions: '0',
    ModifyingUser: by.userSid, ModifyingApplication: by.application,
  };
}

export function firewallRuleRecord(change: FirewallRuleChange, rule: NetFirewallRuleEntry, by: FirewallModifier): FirewallLogRecord {
  if (change === 'deleted') {
    return {
      eventId: 2006,
      message: lines('A rule has been deleted in the Windows Defender Firewall exception list.', 'Deleted Rule:',
        [['Rule ID', rule.name], ['Rule Name', rule.displayName], ...modifierFields(by)]),
      data: { RuleId: rule.name, RuleName: rule.displayName, ModifyingUser: by.userSid, ModifyingApplication: by.application },
    };
  }
  const header = change === 'added'
    ? 'A rule has been added to the Windows Defender Firewall exception list.'
    : 'A rule has been modified in the Windows Defender Firewall exception list.';
  return { eventId: change === 'added' ? 2004 : 2005, message: lines(header, 'Added Rule:', ruleFields(rule, by)), data: ruleData(rule, by) };
}

export function firewallProfileRecord(profile: string, setting: string, value: string, by: FirewallModifier): FirewallLogRecord {
  return {
    eventId: 2003,
    message: lines(`A Windows Defender Firewall setting in the ${profile} profile has changed.`, 'New Setting:',
      [['Type', setting], ['Value', value], ...modifierFields(by)]),
    data: {
      Profiles: String(PROFILE_BITS[profile] ?? 0), SettingType: setting, SettingValueString: value,
      ModifyingUser: by.userSid, ModifyingApplication: by.application,
    },
  };
}
