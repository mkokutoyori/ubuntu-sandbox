import { addressMask, choice, count, enable, text, word, type FortiTableSpec } from './types';

const integerKey = (help: string) => ({
  name: 'id', help, quoted: false, readOnly: true,
  parts: [{ name: 'id', type: 'INT' as const, description: help, range: [0, 4294967295] as [number, number] }],
});

const VIRTUAL_PATCH_EXEMPTION: FortiTableSpec = {
  path: ['exemption'], kind: 'table', keyType: 'integer', ordered: false, scope: 'vdom', accessGroup: 'utmgrp', renderOrder: 480.01,
  help: 'IDs.',
  attributes: [
    integerKey('IDs.'),
    enable('status', 'Enable/disable exemption.', true),
    { ...text('rule', 'Patch signature rule IDs.'), quoted: false, multiValue: true, defaultValue: [] },
    { ...text('device', 'Device MAC addresses.'), quoted: false, multiValue: true, defaultValue: [] },
  ],
  onCommit(object) {
    return object.effective('rule').length === 0 && object.effective('device').length === 0
      ? 'Error: must set at least one rule or one device.\nobject check operator error, -56, discard the setting\n@end -56' : undefined;
  },
};

const DYNAMIC_PORT_POLICY_POLICY: FortiTableSpec = {
  path: ['policy'], kind: 'table', keyType: 'name', ordered: false, scope: 'vdom', accessGroup: 'wifi', renderOrder: 490.01,
  help: 'Port policies with matching criteria and actions.',
  attributes: [
    { ...word('name', 'Policy name.'), readOnly: true },
    { ...text('description', 'Description for the policy.'), quoted: true },
    enable('status', 'Enable/disable policy.', true),
    choice('category', 'Category of Dynamic port policy.', [{ keyword: 'device', description: 'Device category.' }, { keyword: 'interface-tag', description: 'Interface Tag category.' }], 'device'),
    choice('match-type', 'Match and retain the devices based on the type.', [{ keyword: 'dynamic', description: 'Matched devices will be removed on dynamic events like link-down,device-inactivity,switch-offline.' }, { keyword: 'override', description: 'Matched devices will be retained until the match-period.' }], 'dynamic'),
    { ...text('mac', 'Match policy based on MAC address.'), quoted: true },
    { ...text('hw-vendor', 'Match policy based on hardware vendor.'), quoted: true },
    { ...text('type', 'Match policy based on type.'), quoted: true },
    { ...text('family', 'Match policy based on family.'), quoted: true },
    { ...text('host', 'Match policy based on host.'), quoted: true },
    { ...text('lldp-profile', 'LLDP profile to be applied when using this policy.'), quoted: true },
    { ...text('qos-policy', 'QoS policy to be applied when using this policy.'), quoted: true },
    { ...text('802-1x', '802.1x security policy to be applied when using this policy.'), quoted: true },
    { ...text('vlan-policy', 'VLAN policy to be applied when using this policy.'), quoted: true },
    enable('bounce-port-link', 'Enable/disable bouncing (administratively bring the link down, up) of a switch port where this policy is applied. Helps to clear and reassign VLAN from lldp-profile.', true),
    count('bounce-port-duration', 'Bounce duration in seconds of a switch port where this policy is applied.', 1, 30, 5),
    enable('poe-reset', 'Enable/disable POE reset of a switch port where this policy is applied.'),
  ],
};

const FLOW_COLLECTORS: FortiTableSpec = {
  path: ['collectors'], kind: 'table', getAfter: 'format', keyType: 'name', ordered: false, scope: 'vdom', accessGroup: 'wifi', renderOrder: 491.01,
  help: 'Configure collectors for the flow.',
  attributes: [
    { ...word('name', 'Collector name.'), readOnly: true },
    { name: 'ip', help: 'Collector IP address.', quoted: false, parts: [{ name: 'ip', type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'] },
    count('port', 'Collector port number(0-65535, default:0, netflow:2055, ipfix:4739).', 0, 65535, 0),
    choice('transport', 'Collector L4 transport protocol for exporting packets.', [{ keyword: 'udp', description: 'UDP protocol.' }, { keyword: 'tcp', description: 'TCP protocol.' }, { keyword: 'sctp', description: 'SCTP protocol.' }], 'udp'),
  ],
};

const FLOW_AGGREGATES: FortiTableSpec = {
  path: ['aggregates'], kind: 'table', keyType: 'integer', ordered: false, scope: 'vdom', accessGroup: 'wifi', renderOrder: 491.02,
  help: 'Configure aggregates in which all traffic sessions matching the IP Address will be grouped into the same flow.',
  attributes: [
    integerKey('Aggregate id.'),
    { ...addressMask('ip', 'IP address to group all matching traffic sessions to a flow.', ['0.0.0.0', '0.0.0.0']), anyNetmask: true },
  ],
};

const SNIFFER_TARGET_MAC: FortiTableSpec = {
  path: ['target-mac'], kind: 'table', keyType: 'name', ordered: false, scope: 'vdom', accessGroup: 'wifi', renderOrder: 492.01,
  help: 'Sniffer MACs to filter.',
  attributes: [{ ...word('mac', 'Sniffer MAC.'), readOnly: true }, { ...text('description', 'Description for the sniffer MAC.'), quoted: true }],
};

const SNIFFER_TARGET_IP: FortiTableSpec = {
  path: ['target-ip'], kind: 'table', keyType: 'name', ordered: false, scope: 'vdom', accessGroup: 'wifi', renderOrder: 492.02,
  help: 'Sniffer IPs to filter.',
  attributes: [{ ...word('ip', 'Sniffer IP.'), readOnly: true }, { ...text('description', 'Description for the sniffer IP.'), quoted: true }],
};

function accessRules(version: '4' | '6', order: number): FortiTableSpec {
  const label = version === '4' ? 'IPv4' : 'IPv6';
  const addressHelp = (side: string) => version === '4'
    ? `${side} IP address (any | local-LAN | IPv4 address[/<network mask | mask length>], default = any).`
    : `${side} IPv6 address (any | local-LAN | IPv6 address[/prefix length]), default = any.`;
  return {
    path: [`layer3-ipv${version}-rules`], kind: 'table', keyType: 'integer', ordered: false, scope: 'vdom', accessGroup: 'wifi', renderOrder: order,
    help: `AP ACL layer3 ${label} rule list.`,
    attributes: [
      integerKey('Rule ID (1 - 65535).'),
      { ...text('comment', 'Description.'), quoted: true },
      { ...text('srcaddr', addressHelp('Source')), quoted: false, defaultValue: ['any'] },
      count('srcport', 'Source port (0 - 65535, default = 0, meaning any).', 0, 65535, 0),
      { ...text('dstaddr', addressHelp('Destination')), quoted: false, defaultValue: ['any'] },
      count('dstport', 'Destination port (0 - 65535, default = 0, meaning any).', 0, 65535, 0),
      count('protocol', 'Protocol type as defined by IANA (0 - 255, default = 255, meaning any).', 0, 255, 255),
      choice('action', 'Policy action (allow | deny).', [{ keyword: 'allow', description: 'Allows traffic matching the policy.' }, { keyword: 'deny', description: 'Blocks traffic matching the policy.' }], 'allow'),
    ],
    onCommit(object) {
      return object.isExplicit('action') ? undefined : 'Please set policy\nobject set operator error, -9999 discard the setting\n@end -9999';
    },
  };
}

const MPSK_GROUP: FortiTableSpec = {
  path: ['mpsk-group'], kind: 'table', keyType: 'name', ordered: false, scope: 'vdom', accessGroup: 'wifi', renderOrder: 493.01,
  help: 'List of multiple PSK groups.',
  attributes: [
    { ...word('name', 'MPSK group name.'), readOnly: true },
    choice('vlan-type', 'MPSK group VLAN options.', [{ keyword: 'no-vlan', description: 'No VLAN.' }, { keyword: 'fixed-vlan', description: 'Fixed VLAN ID.' }], 'no-vlan'),
  ],
  onCommit() {
    return 'At least one key must be configured in a MPSK group.\nobject set operator error, -651 discard the setting\n@end -651';
  },
};

const WIRELESS_SNMP_USER: FortiTableSpec = {
  path: ['user'], kind: 'table', keyType: 'name', ordered: false, scope: 'vdom', accessGroup: 'wifi', renderOrder: 494.01,
  help: 'SNMP User Configuration.',
  attributes: [
    { ...word('name', 'SNMP user name.'), readOnly: true },
    enable('status', 'SNMP user enable.', true),
    enable('queries', 'Enable/disable SNMP queries for this user.', true),
    enable('trap-status', 'Enable/disable traps for this SNMP user.'),
    choice('security-level', 'Security level for message authentication and encryption.', [{ keyword: 'no-auth-no-priv', description: 'Message with no authentication and no privacy (encryption).' }, { keyword: 'auth-no-priv', description: 'Message with authentication but no privacy (encryption).' }, { keyword: 'auth-priv', description: 'Message with authentication and privacy (encryption).' }], 'no-auth-no-priv'),
  ],
};

const WIRELESS_SNMP_COMMUNITY: FortiTableSpec = {
  path: ['community'], kind: 'table', keyType: 'integer', ordered: false, scope: 'vdom', accessGroup: 'wifi', renderOrder: 494.02,
  help: 'SNMP Community Configuration.',
  attributes: [
    integerKey('Community ID.'),
    { ...text('name', 'Community name.'), quoted: true },
    enable('status', 'Enable/disable this SNMP community.', true),
    enable('query-v1-status', 'Enable/disable SNMP v1 queries.', true),
    enable('query-v2c-status', 'Enable/disable SNMP v2c queries.', true),
    enable('trap-v1-status', 'Enable/disable SNMP v1 traps.', true),
    enable('trap-v2c-status', 'Enable/disable SNMP v2c traps.', true),
  ],
};

const APCFG_COMMAND_LIST: FortiTableSpec = {
  path: ['command-list'], kind: 'table', keyType: 'integer', ordered: false, scope: 'vdom', accessGroup: 'wifi', renderOrder: 495.611,
  help: 'AP local configuration command list.',
  attributes: [
    integerKey('Command ID.'),
    choice('type', 'The command type (default = non-password).', [{ keyword: 'non-password', description: 'Non-password command.' }, { keyword: 'password', description: 'Password command.' }], 'non-password'),
    { ...text('name', 'AP local configuration command name.'), quoted: true },
    { ...text('value', 'AP local configuration command value.'), quoted: true },
  ],
};

const BONJOUR_POLICY_LIST: FortiTableSpec = {
  path: ['policy-list'], kind: 'table', keyType: 'integer', ordered: false, scope: 'vdom', accessGroup: 'wifi', renderOrder: 495.612,
  help: 'Bonjour policy list.',
  attributes: [
    integerKey('Policy ID.'),
    { ...text('description', 'Description.'), quoted: true },
    { ...text('from-vlan', 'VLAN ID from which the Bonjour service is advertised (0 - 4094, default = 0).'), quoted: true, defaultValue: ['0'] },
    { ...text('to-vlan', 'VLAN ID to which the Bonjour service is made available (0 - 4094, default = all).'), quoted: true, defaultValue: ['all'] },
    { ...text('services', 'Bonjour services for the VLAN connecting to the Bonjour network.'), quoted: false, multiValue: true, defaultValue: ['all'] },
  ],
};

const INTER_CONTROLLER_PEER: FortiTableSpec = {
  path: ['inter-controller-peer'], kind: 'table', keyType: 'integer', ordered: false, scope: 'vdom', accessGroup: 'wifi', renderOrder: 495.613,
  help: 'Fast failover peer wireless controller list.',
  attributes: [
    integerKey('ID.'),
    { name: 'peer-ip', help: "Peer wireless controller's IP address.", quoted: false, parts: [{ name: 'peer-ip', type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'] },
    count('peer-port', "Port used by the wireless controller's for inter-controller communications (1024 - 49150, default = 5246).", 1024, 49150, 5246),
  ],
};

export const ATTACHED_CHILDREN: Readonly<Record<string, readonly FortiTableSpec[]>> = {
  'virtual-patch profile': [VIRTUAL_PATCH_EXEMPTION],
  'switch-controller dynamic-port-policy': [DYNAMIC_PORT_POLICY_POLICY],
  'switch-controller flow-tracking': [FLOW_COLLECTORS, FLOW_AGGREGATES],
  'switch-controller traffic-sniffer': [SNIFFER_TARGET_MAC, SNIFFER_TARGET_IP],
  'wireless-controller access-control-list': [accessRules('4', 495.601), accessRules('6', 495.602)],
  'wireless-controller mpsk-profile': [MPSK_GROUP],
  'wireless-controller apcfg-profile': [APCFG_COMMAND_LIST],
  'wireless-controller bonjour-profile': [BONJOUR_POLICY_LIST],
  'wireless-controller inter-controller': [INTER_CONTROLLER_PEER],
  'wireless-controller snmp': [WIRELESS_SNMP_COMMUNITY, WIRELESS_SNMP_USER],
};
