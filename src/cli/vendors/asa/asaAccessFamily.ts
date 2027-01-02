import type { ArgumentSpec, EnumValue } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import { TIME_RANGE_FAMILY } from '../../commands/timeRange/timeRangeFamily';
import { ASA_ENABLED_MODES } from './asaModes';

export type AsaObjectKind = 'network' | 'service';
export type AsaGroupFamily = 'network' | 'service' | 'protocol' | 'icmp-type';

export interface AsaAccessHost {
  accessList(name: string, text: string, present: boolean): string;
  accessGroup(acl: string, text: string, present: boolean): string;
  openObject(kind: AsaObjectKind, name: string): string;
  removeObject(kind: AsaObjectKind, name: string): string;
  objectBody(keyword: 'host' | 'subnet' | 'range' | 'fqdn' | 'service', text: string, present: boolean): string;
  openGroup(kind: AsaGroupFamily, name: string, ports: string | undefined): string;
  removeGroup(kind: AsaGroupFamily, name: string): string;
  groupMember(keyword: string, text: string, present: boolean): string;
  describeObject(text: string | undefined): string;
  showAccessList(name: string | undefined, brief: boolean): string;
  clearAccessListCounters(name: string): string;
  showObjectGroups(kind: AsaGroupFamily | undefined, name: string | undefined): string;
}

const place = (name: string, description: string, alternatives: readonly EnumValue[], extra: Partial<ArgumentSpec> = {}): ArgumentSpec => ({
  name, type: 'REST', description, alternatives, formsAreExhaustive: alternatives.length > 0, leadingOnly: true, ...extra,
});

const LIST_NAME: ArgumentSpec = {
  name: 'name', type: 'WORD', description: 'WORD < 241 char, Access list identifier',
  alternatives: [
    { keyword: 'alert-interval', description: 'Specify the alert interval for generating syslog message 106001' },
    { keyword: 'deny-flow-max', description: 'Specify the maximum number of concurrent deny flows that can be created' },
  ],
};

const NAME = (description: string): ArgumentSpec => ({ name: 'name', type: 'WORD', description });

const ENTRY_FORMS: readonly EnumValue[] = [
  { keyword: '<1-4096>', description: 'After alert-interval or deny-flow-max: the value' },
  { keyword: 'ethertype', description: 'Configure access policy for non-IP traffic' },
  { keyword: 'extended', description: 'Configure access policy for IP traffic through the system' },
  { keyword: 'line', description: 'Use this to specify line number at which ACE should be entered' },
  { keyword: 'permit', description: 'Specify packets to forward' },
  { keyword: 'deny', description: 'Specify packets to reject' },
  { keyword: 'remark', description: 'Specify a comment (remark) for the access-list' },
  { keyword: 'rename', description: 'Rename an existing access-list' },
  { keyword: 'webtype', description: 'Use this to configure WebVPN related policy' },
  { keyword: 'standard', description: 'Use this to configure policy having destination host or destination network only' },
];

const BINDING_FORMS: readonly EnumValue[] = [
  { keyword: 'global', description: 'For traffic on all interfaces' },
  { keyword: 'in', description: 'For input traffic' },
  { keyword: 'out', description: 'For output traffic' },
];

const PORT_OPERATORS: readonly EnumValue[] = [
  { keyword: 'eq', description: 'Match only packets on a given port number' },
  { keyword: 'range', description: 'Match only packets in the range of port numbers' },
];

const ADDRESS_FORMS: readonly EnumValue[] = [
  { keyword: 'host', description: 'Enter this keyword to specify a single host object' },
  { keyword: 'object', description: 'Enter this keyword to specify a network object' },
  { keyword: 'A.B.C.D', description: 'Enter an IPv4 network address' },
];

interface MemberRow {
  readonly mode: string;
  readonly keyword: string;
  readonly description: string;
  readonly forms: readonly EnumValue[];
}

const MEMBERS: readonly MemberRow[] = [
  { mode: 'config-group', keyword: 'network-object', description: 'Configure a network object', forms: ADDRESS_FORMS },
  { mode: 'config-service-group', keyword: 'service-object', description: 'Configure a service object', forms: [] },
  { mode: 'config-service-group', keyword: 'port-object', description: 'Configure a port object', forms: PORT_OPERATORS },
  { mode: 'config-protocol-group', keyword: 'protocol-object', description: 'Configure a protocol object', forms: [] },
  { mode: 'config-icmp-group', keyword: 'icmp-object', description: 'Configure an ICMP object', forms: [] },
];

const GROUP_MODES = ['config-group', 'config-service-group', 'config-protocol-group', 'config-icmp-group'] as const;
const OBJECT_MODES = ['config-object', 'config-service-object'] as const;

interface BodyRow {
  readonly mode: string;
  readonly keyword: Parameters<AsaAccessHost['objectBody']>[0];
  readonly description: string;
}

const BODIES: readonly BodyRow[] = [
  { mode: 'config-object', keyword: 'host', description: 'Enter this keyword to specify a single host object' },
  { mode: 'config-object', keyword: 'subnet', description: 'Enter this keyword to specify a subnet' },
  { mode: 'config-object', keyword: 'range', description: 'Enter this keyword to specify a range' },
  { mode: 'config-object', keyword: 'fqdn', description: 'Enter this keyword to specify an FQDN' },
  { mode: 'config-service-object', keyword: 'service', description: 'Enter this keyword to specify a service' },
];

export function asaAccessFamily(host: () => AsaAccessHost): CommandSpec[] {
  const spec = (
    id: string, path: readonly CommandStep[], description: string, modes: readonly string[],
    run: (args: Readonly<Record<string, string>>) => string, undo?: (args: Readonly<Record<string, string>>) => string,
  ): CommandSpec => ({
    id, path, description, modes, minPrivilege: 15,
    run: (_session, args) => run(args),
    ...(undo ? { undo: (_session: unknown, args: Readonly<Record<string, string>>) => undo(args) } : {}),
  } as CommandSpec);

  const object = (kind: AsaObjectKind, description: string): CommandSpec => spec(
    `object-${kind}`, ['object', kind, NAME('Name of the object')], description, ['config'],
    (args) => host().openObject(kind, args.name), (args) => host().removeObject(kind, args.name));

  const group = (kind: Exclude<AsaGroupFamily, 'service'>, description: string): CommandSpec => spec(
    `object-group-${kind}`, ['object-group', kind, NAME('Name of the object group')], description, ['config'],
    (args) => host().openGroup(kind, args.name, undefined), (args) => host().removeGroup(kind, args.name));

  return [
    spec('access-list-entry', ['access-list', LIST_NAME, place('entry', 'Access list entry', ENTRY_FORMS, { optional: true })],
      'Configure an access control element', ['config'],
      (args) => host().accessList(args.name, args.entry ?? '', true), (args) => host().accessList(args.name, args.entry ?? '', false)),
    spec('access-group', ['access-group', NAME('Name of the access list'), place('binding', 'Where the access list applies', BINDING_FORMS)],
      'Bind an access-list to an interface to filter traffic', ['config'],
      (args) => host().accessGroup(args.name, args.binding, true), (args) => host().accessGroup(args.name, args.binding, false)),

    object('network', 'Configure a network object'),
    object('service', 'Configure a service object'),
    group('network', 'Specifies a group of host or subnet IP addresses'),
    group('protocol', 'Specifies a group of protocols, such as TCP, etc'),
    group('icmp-type', 'Specifies a group of ICMP types, such as echo'),
    spec('object-group-service', ['object-group', 'service', NAME('Name of the object group'), {
      name: 'ports', type: 'ENUM', optional: true, description: 'Protocol of the ports in the group',
      values: [
        { keyword: 'tcp', description: 'Specifies this object-group is for TCP protocol only' },
        { keyword: 'udp', description: 'Specifies this object-group is for UDP protocol only' },
        { keyword: 'tcp-udp', description: 'Specifies this object-group is for both TCP & UDP' },
      ],
    }], 'Specifies a group of TCP/UDP ports/services', ['config'],
    (args) => host().openGroup('service', args.name, args.ports), (args) => host().removeGroup('service', args.name)),

    ...BODIES.map((row) => spec(`${row.mode}-${row.keyword}`, [row.keyword, place('body', row.description, [])], row.description, [row.mode],
      (args) => host().objectBody(row.keyword, args.body, true), (args) => host().objectBody(row.keyword, args.body, false))),
    ...MEMBERS.map((row) => spec(`${row.mode}-${row.keyword}`, [row.keyword, place('member', row.description, row.forms, { formsAreExhaustive: false })], row.description, [row.mode],
      (args) => host().groupMember(row.keyword, args.member, true), (args) => host().groupMember(row.keyword, args.member, false))),
    spec('group-object', ['group-object', NAME('Name of the object group to include')], 'Configure an object group as an object', GROUP_MODES,
      (args) => host().groupMember('group-object', args.name, true), (args) => host().groupMember('group-object', args.name, false)),
    {
      ...spec('object-description', ['description', { name: 'text', type: 'LINE', description: 'Up to 200 characters describing this object' }],
        'Specify description text', [...OBJECT_MODES, ...GROUP_MODES],
        (args) => host().describeObject(args.text), () => host().describeObject(undefined)),
      undoOmitsArguments: true,
    },

    spec('show-access-list', ['show', 'access-list', { ...NAME('Name of the access list'), optional: true, alternatives: [{ keyword: 'element-count', description: 'Display the total number of access control entries' }] }, {
      name: 'brief', type: 'ENUM', optional: true, description: 'Display access list identifiers and hit counts', values: [{ keyword: 'brief', description: 'Display access list identifiers, hit count and time stamp of the last rule hit' }],
    }], 'Display access lists and their hit counts', ASA_ENABLED_MODES,
    (args) => host().showAccessList(args.name, args.brief !== undefined)),
    spec('show-object-group', ['show', 'object-group'], 'Display the object groups and their hit counts', ASA_ENABLED_MODES, () => host().showObjectGroups(undefined, undefined)),
    spec('show-object-group-id', ['show', 'object-group', 'id', NAME('Name of the object group')], 'Display one object group', ASA_ENABLED_MODES, (args) => host().showObjectGroups(undefined, args.name)),
    ...(['network', 'service', 'protocol', 'icmp-type'] as const).map((kind) => spec(`show-object-group-${kind}`, ['show', 'object-group', kind], `Display the ${kind} object groups`, ASA_ENABLED_MODES,
      () => host().showObjectGroups(kind, undefined))),
    spec('clear-access-list-counters', ['clear', 'access-list', NAME('Name of the access list'), 'counters'],
      'Clear access list counters', ASA_ENABLED_MODES, (args) => host().clearAccessListCounters(args.name)),

    ...TIME_RANGE_FAMILY.map((shared) => (shared.modes.includes('user') ? { ...shared, modes: ASA_ENABLED_MODES } : shared)),
  ];
}
