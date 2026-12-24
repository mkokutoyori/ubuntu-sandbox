import { addressMask, choice, count, enable, refList, reference, text, word, type FortiAttributeSpec, type FortiTableSpec } from './types';

function multiChoice(
  name: string, help: string, values: readonly (readonly [string, string])[], defaults: readonly string[] = [],
): FortiAttributeSpec {
  return {
    name, help, quoted: false, multiValue: true,
    parts: [{ name, type: 'ENUM', description: help, values: values.map(([keyword, description]) => ({ keyword, description })) }],
    defaultValue: [...defaults],
  };
}

const ACL_INGRESS_CLASSIFIER: FortiTableSpec = {
  path: ['classifier'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.021,
  help: 'ACL classifiers.',
  attributes: [
    { ...addressMask('dst-ip-prefix', 'Destination IP address to be matched.', ['0.0.0.0', '0.0.0.0']), anyNetmask: true },
    { ...text('dst-mac', 'Destination MAC address to be matched.'), quoted: false, defaultValue: ['00:00:00:00:00:00'] },
    { ...addressMask('src-ip-prefix', 'Source IP address to be matched.', ['0.0.0.0', '0.0.0.0']), anyNetmask: true },
    { ...text('src-mac', 'Source MAC address to be matched.'), quoted: false, defaultValue: ['00:00:00:00:00:00'] },
    count('vlan', 'VLAN ID to be matched.', 0, 4094, 0),
  ],
};

const ACL_INGRESS_ACTION: FortiTableSpec = {
  path: ['action'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.022,
  help: 'ACL actions.',
  attributes: [enable('drop', 'Enable/disable drop.'), enable('count', 'Enable/disable count.')],
};

const AUTO_CONFIG_SWITCH_BINDING: FortiTableSpec = {
  path: ['switch-binding'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.031,
  help: 'Switch binding list.',
  attributes: [
    { ...word('switch-id', 'Switch name.'), readOnly: true },
    { ...reference('policy', 'Custom auto-config policy.', ['switch-controller auto-config policy'], 'default'), datasourceReference: true },
  ],
};

const DSCP_MAP_ENTRY: FortiTableSpec = {
  path: ['map'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.111,
  help: 'Maps between IP-DSCP value to COS queue.',
  attributes: [
    { ...word('name', 'Dscp mapping entry name.'), readOnly: true },
    count('cos-queue', 'COS queue number.', 0, 7, 0),
    multiChoice('diffserv', 'Differentiated service.', ['CS0', 'CS1', 'AF11', 'AF12', 'AF13', 'CS2', 'AF21', 'AF22', 'AF23', 'CS3', 'AF31', 'AF32', 'AF33', 'CS4', 'AF41', 'AF42', 'AF43', 'CS5', 'EF', 'CS6', 'CS7'].map((k) => [k, `DSCP ${k}.`] as const)),
    multiChoice('ip-precedence', 'IP Precedence.', [['network-control', 'Network control.'], ['internetwork-control', 'Internetwork control.'], ['critic-ecp', 'Critic ECP.'], ['flashoverride', 'Flash override.'], ['flash', 'Flash.'], ['immediate', 'Immediate.'], ['priority', 'Priority.'], ['routine', 'Routine.']]),
    { ...text('value', 'Raw values of DSCP (0 - 63).'), quoted: false, defaultValue: [] },
  ],
  onCommit(object) {
    const empty = (name: string) => object.effective(name).length === 0 || (object.effective(name)[0] ?? '') === '';
    return empty('diffserv') && empty('ip-precedence') && empty('value')
      ? 'No DSCP, IP-precedence or Raw value is configured.\nobject set operator error, 5 discard the setting\n@end 5'
      : undefined;
  },
};

const QUEUE_POLICY_COS_QUEUE: FortiTableSpec = {
  path: ['cos-queue'],
  kind: 'table',
  predefined: ['queue-0', 'queue-1', 'queue-2', 'queue-3', 'queue-4', 'queue-5', 'queue-6', 'queue-7'],
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.131,
  help: 'COS queue configuration.',
  attributes: [
    { ...word('name', 'Cos queue ID.'), readOnly: true },
    { ...text('description', 'Description of the COS queue.'), quoted: true },
    count('min-rate', 'Minimum rate (0 - 4294967295 kbps, 0 to disable).', 0, 4294967295, 0),
    count('max-rate', 'Maximum rate (0 - 4294967295 kbps, 0 to disable).', 0, 4294967295, 0),
    choice('drop-policy', 'COS queue drop policy.', [{ keyword: 'taildrop', description: 'Taildrop policy.' }, { keyword: 'weighted-random-early-detection', description: 'Weighted random early detection drop policy.' }], 'taildrop'),
    count('weight', 'Weight of weighted round robin scheduling.', 0, 63, 1),
  ],
};

export const SWITCH_CONTROLLER_ACL_GROUP: FortiTableSpec = {
  path: ["switch-controller", "acl", "group"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.01,
  help: "switch-controller acl group",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { name: 'ingress', help: 'Configure ingress ACL policies in group.', quoted: false, multiValue: true, parts: [{ name: 'id', type: 'INT', description: 'ACL ID.', range: [0, 4294967295] }], defaultValue: [] },
  ],  onCommit(object) {
    return object.effective('ingress').length === 0 ? "Attribute 'ingress' MUST be set." : undefined;
  },
};

export const SWITCH_CONTROLLER_ACL_INGRESS: FortiTableSpec = {
  path: ["switch-controller", "acl", "ingress"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.02,
  help: "switch-controller acl ingress",
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("description", "Description for the ACL policy."), quoted: true },
  ],  children: [ACL_INGRESS_ACTION, ACL_INGRESS_CLASSIFIER],
};

export const SWITCH_CONTROLLER_AUTO_CONFIG_CUSTOM: FortiTableSpec = {
  path: ["switch-controller", "auto-config", "custom"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.03,
  help: "switch-controller auto-config custom",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },

  ],  children: [AUTO_CONFIG_SWITCH_BINDING],
};

export const SWITCH_CONTROLLER_AUTO_CONFIG_DEFAULT: FortiTableSpec = {
  path: ["switch-controller", "auto-config", "default"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.04,
  help: "switch-controller auto-config default",
  attributes: [
    { ...reference("fgt-policy", "Default FortiLink auto-config policy.", ["switch-controller auto-config policy"], "default"), datasourceReference: true },
    { ...reference("isl-policy", "Default ISL auto-config policy.", ["switch-controller auto-config policy"], "default"), datasourceReference: true },
    { ...reference("icl-policy", "Default ICL auto-config policy.", ["switch-controller auto-config policy"], "default-icl"), datasourceReference: true },
  ],
};

export const SWITCH_CONTROLLER_AUTO_CONFIG_POLICY: FortiTableSpec = {
  predefined: ["pse", "default", "default-icl"],
  path: ["switch-controller", "auto-config", "policy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.05,
  help: "switch-controller auto-config policy",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...reference("qos-policy", "Auto-Config QoS policy.", ["switch-controller qos qos-policy"], "default"), datasourceReference: true },
    { ...reference("storm-control-policy", "Auto-Config storm control policy.", ["switch-controller storm-control-policy"], "auto-config"), datasourceReference: true },
    enable("poe-status", "Enable/disable PoE status.", true),
    enable("igmp-flood-report", "Enable/disable IGMP flood report."),
    enable("igmp-flood-traffic", "Enable/disable IGMP flood traffic."),
  ],
};

export const SWITCH_CONTROLLER_INITIAL_CONFIG_TEMPLATE: FortiTableSpec = {
  predefined: ["_default", "quarantine", "rspan", "voice", "video", "onboarding", "nac_segment"],
  path: ["switch-controller", "initial-config", "template"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.06,
  help: "switch-controller initial-config template",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...count("vlanid", "Unique VLAN ID.", 1, 4094, 0), unsetRefusal: () => ({ lines: ['Cannot unset vlanid ...... there is no default vlanid value for this template'], code: -651 }) },
    multiChoice("allowaccess", "Permitted types of management access to this interface.", [["ping", "PING access."],["https", "HTTPS access."],["ssh", "SSH access."],["snmp", "SNMP access."],["http", "HTTP access."],["telnet", "TELNET access."],["fgfm", "FortiManager access."],["radius-acct", "RADIUS accounting access."],["probe-response", "Probe access."],["fabric", "Security Fabric access."],["ftm", "FTM access."]], []),
    enable("dhcp-server", "Enable/disable a DHCP server on this interface."),
  ],  onCommit(object) {
    return (object.effective('vlanid')[0] ?? '0') === '0' ? 'The vlanid value 0 must be in the range of 1-4094.\nAttribute \'vlanid\' value \'0\' checking fail -61\n@end -61' : undefined;
  },
};

export const SWITCH_CONTROLLER_INITIAL_CONFIG_VLANS: FortiTableSpec = {
  path: ["switch-controller", "initial-config", "vlans"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.07,
  help: "switch-controller initial-config vlans",
  attributes: [
    { ...reference("default-vlan", "Default VLAN (native) assigned to all switch ports upon discovery.", ["switch-controller initial-config template"], "_default"), datasourceReference: true },
    { ...reference("quarantine", "VLAN for quarantined traffic.", ["switch-controller initial-config template"], "quarantine"), datasourceReference: true },
    { ...reference("rspan", "VLAN for RSPAN/ERSPAN mirrored traffic.", ["switch-controller initial-config template"], "rspan"), datasourceReference: true },
    { ...reference("voice", "VLAN dedicated for voice devices.", ["switch-controller initial-config template"], "voice"), datasourceReference: true },
    { ...reference("video", "VLAN dedicated for video devices.", ["switch-controller initial-config template"], "video"), datasourceReference: true },
    { ...reference("nac", "VLAN for NAC onboarding devices.", ["switch-controller initial-config template"], "onboarding"), datasourceReference: true },
    { ...reference("nac-segment", "VLAN for NAC segment primary interface.", ["switch-controller initial-config template"], "nac_segment"), datasourceReference: true },
  ],
};

export const SWITCH_CONTROLLER_PTP_INTERFACE_POLICY: FortiTableSpec = {
  predefined: ["default"],
  path: ["switch-controller", "ptp", "interface-policy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.08,
  help: "switch-controller ptp interface-policy",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("description", "Description."), quoted: true },
    { ...reference("vlan", "PTP VLAN.", ["system interface"]), datasourceReference: true },
    count("vlan-pri", "Configure PTP VLAN priority (0 - 7, default = 4).", 0, 7, 4),
  ],
};

export const SWITCH_CONTROLLER_PTP_PROFILE: FortiTableSpec = {
  predefined: ["default"],
  path: ["switch-controller", "ptp", "profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.09,
  help: "switch-controller ptp profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("description", "Description."), quoted: true },
    choice("mode", "Select PTP mode.", [{ keyword: "transparent-e2e", description: "End-to-end transparent clock." },{ keyword: "transparent-p2p", description: "Peer-to-peer transparent clock." }], "transparent-e2e"),
  ],
};

export const SWITCH_CONTROLLER_QOS_DOT1P_MAP: FortiTableSpec = {
  predefined: ["voice-dot1p"],
  path: ["switch-controller", "qos", "dot1p-map"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.10,
  help: "switch-controller qos dot1p-map",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("description", "Description of the 802.1p name."), quoted: true },
    enable("egress-pri-tagging", "Enable/disable egress priority-tag frame."),
    choice("priority-0", "COS queue mapped to dot1p priority number.", [{ keyword: "queue-0", description: "COS queue 0 (lowest priority)." },{ keyword: "queue-1", description: "COS queue 1." },{ keyword: "queue-2", description: "COS queue 2." },{ keyword: "queue-3", description: "COS queue 3." },{ keyword: "queue-4", description: "COS queue 4." },{ keyword: "queue-5", description: "COS queue 5." },{ keyword: "queue-6", description: "COS queue 6." },{ keyword: "queue-7", description: "COS queue 7 (highest priority)." }], "queue-0"),
    choice("priority-1", "COS queue mapped to dot1p priority number.", [{ keyword: "queue-0", description: "COS queue 0 (lowest priority)." },{ keyword: "queue-1", description: "COS queue 1." },{ keyword: "queue-2", description: "COS queue 2." },{ keyword: "queue-3", description: "COS queue 3." },{ keyword: "queue-4", description: "COS queue 4." },{ keyword: "queue-5", description: "COS queue 5." },{ keyword: "queue-6", description: "COS queue 6." },{ keyword: "queue-7", description: "COS queue 7 (highest priority)." }], "queue-0"),
    choice("priority-2", "COS queue mapped to dot1p priority number.", [{ keyword: "queue-0", description: "COS queue 0 (lowest priority)." },{ keyword: "queue-1", description: "COS queue 1." },{ keyword: "queue-2", description: "COS queue 2." },{ keyword: "queue-3", description: "COS queue 3." },{ keyword: "queue-4", description: "COS queue 4." },{ keyword: "queue-5", description: "COS queue 5." },{ keyword: "queue-6", description: "COS queue 6." },{ keyword: "queue-7", description: "COS queue 7 (highest priority)." }], "queue-0"),
    choice("priority-3", "COS queue mapped to dot1p priority number.", [{ keyword: "queue-0", description: "COS queue 0 (lowest priority)." },{ keyword: "queue-1", description: "COS queue 1." },{ keyword: "queue-2", description: "COS queue 2." },{ keyword: "queue-3", description: "COS queue 3." },{ keyword: "queue-4", description: "COS queue 4." },{ keyword: "queue-5", description: "COS queue 5." },{ keyword: "queue-6", description: "COS queue 6." },{ keyword: "queue-7", description: "COS queue 7 (highest priority)." }], "queue-0"),
    choice("priority-4", "COS queue mapped to dot1p priority number.", [{ keyword: "queue-0", description: "COS queue 0 (lowest priority)." },{ keyword: "queue-1", description: "COS queue 1." },{ keyword: "queue-2", description: "COS queue 2." },{ keyword: "queue-3", description: "COS queue 3." },{ keyword: "queue-4", description: "COS queue 4." },{ keyword: "queue-5", description: "COS queue 5." },{ keyword: "queue-6", description: "COS queue 6." },{ keyword: "queue-7", description: "COS queue 7 (highest priority)." }], "queue-0"),
    choice("priority-5", "COS queue mapped to dot1p priority number.", [{ keyword: "queue-0", description: "COS queue 0 (lowest priority)." },{ keyword: "queue-1", description: "COS queue 1." },{ keyword: "queue-2", description: "COS queue 2." },{ keyword: "queue-3", description: "COS queue 3." },{ keyword: "queue-4", description: "COS queue 4." },{ keyword: "queue-5", description: "COS queue 5." },{ keyword: "queue-6", description: "COS queue 6." },{ keyword: "queue-7", description: "COS queue 7 (highest priority)." }], "queue-0"),
    choice("priority-6", "COS queue mapped to dot1p priority number.", [{ keyword: "queue-0", description: "COS queue 0 (lowest priority)." },{ keyword: "queue-1", description: "COS queue 1." },{ keyword: "queue-2", description: "COS queue 2." },{ keyword: "queue-3", description: "COS queue 3." },{ keyword: "queue-4", description: "COS queue 4." },{ keyword: "queue-5", description: "COS queue 5." },{ keyword: "queue-6", description: "COS queue 6." },{ keyword: "queue-7", description: "COS queue 7 (highest priority)." }], "queue-0"),
    choice("priority-7", "COS queue mapped to dot1p priority number.", [{ keyword: "queue-0", description: "COS queue 0 (lowest priority)." },{ keyword: "queue-1", description: "COS queue 1." },{ keyword: "queue-2", description: "COS queue 2." },{ keyword: "queue-3", description: "COS queue 3." },{ keyword: "queue-4", description: "COS queue 4." },{ keyword: "queue-5", description: "COS queue 5." },{ keyword: "queue-6", description: "COS queue 6." },{ keyword: "queue-7", description: "COS queue 7 (highest priority)." }], "queue-0"),
  ],  creationDefaults: { 'priority-0': ['queue-0'], 'priority-1': ['queue-0'], 'priority-2': ['queue-0'], 'priority-3': ['queue-0'], 'priority-4': ['queue-0'], 'priority-5': ['queue-0'], 'priority-6': ['queue-0'], 'priority-7': ['queue-0'] },
};

export const SWITCH_CONTROLLER_QOS_IP_DSCP_MAP: FortiTableSpec = {
  predefined: ["voice-dscp"],
  path: ["switch-controller", "qos", "ip-dscp-map"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.11,
  help: "switch-controller qos ip-dscp-map",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("description", "Description of the ip-dscp map name."), quoted: true },
  ],  children: [DSCP_MAP_ENTRY],
  onCommit(object) {
    return object.childEntries('map').length === 0 ? 'No entry is configured.\nobject set operator error, -20 discard the setting\n@end -20' : undefined;
  },
};

export const SWITCH_CONTROLLER_QOS_QOS_POLICY: FortiTableSpec = {
  predefined: ["default", "voice-qos"],
  path: ["switch-controller", "qos", "qos-policy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.12,
  help: "switch-controller qos qos-policy",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    count("default-cos", "Default cos queue for untagged packets.", 0, 7, 0),
    { ...reference("trust-dot1p-map", "QoS trust 802.1p map.", ["switch-controller qos dot1p-map"]), datasourceReference: true },
    { ...reference("trust-ip-dscp-map", "QoS trust ip dscp map.", ["switch-controller qos ip-dscp-map"]), datasourceReference: true },
    { ...reference("queue-policy", "QoS egress queue policy.", ["switch-controller qos queue-policy"], "default"), datasourceReference: true },
  ],
};

export const SWITCH_CONTROLLER_QOS_QUEUE_POLICY: FortiTableSpec = {
  predefined: ["default", "voice-egress"],
  path: ["switch-controller", "qos", "queue-policy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.13,
  help: "switch-controller qos queue-policy",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    choice("schedule", "COS queue scheduling.", [{ keyword: "strict", description: "Strict scheduling (queue7: highest priority, queue0: lowest priority)." },{ keyword: "round-robin", description: "Round robin scheduling." },{ keyword: "weighted", description: "Weighted round robin scheduling." }], "round-robin"),
    choice("rate-by", "COS queue rate by kbps or percent.", [{ keyword: "kbps", description: "Rate by kbps." },{ keyword: "percent", description: "Rate by percent." }], "kbps"),
  ],  creationDefaults: { schedule: ['round-robin'], 'rate-by': ['kbps'] },
  children: [QUEUE_POLICY_COS_QUEUE],
};

export const SWITCH_CONTROLLER_SECURITY_POLICY_802_1X: FortiTableSpec = {
  predefined: ["802-1X-policy-default"],
  path: ["switch-controller", "security-policy", "802-1X"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.14,
  help: "switch-controller security-policy 802-1X",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    choice("security-mode", "Port or MAC based 802.1X security mode.", [{ keyword: "802.1X", description: "802.1X port based authentication." },{ keyword: "802.1X-mac-based", description: "802.1X MAC based authentication." }], "802.1X"),
    { ...refList("user-group", "Name of user-group to assign to this MAC Authentication Bypass (MAB) policy.", ["user group"]), checkedName: 'name' },
    enable("mac-auth-bypass", "Enable/disable MAB for this policy."),
    enable("open-auth", "Enable/disable open authentication for this policy."),
    enable("eap-passthru", "Enable/disable EAP pass-through mode, allowing protocols (such as LLDP) to pass through ports for more flexible authentication.", true),
    enable("eap-auto-untagged-vlans", "Enable/disable automatic inclusion of untagged VLANs.", true),
    enable("guest-vlan", "Enable the guest VLAN feature to allow limited access to non-802.1X-compliant clients."),
    { ...text("guest-auth-delay", "Guest authentication delay (1 - 900  sec, default = 30)."), quoted: true, defaultValue: ["30"] },
    enable("auth-fail-vlan", "Enable to allow limited access to clients that cannot authenticate."),
    enable("framevid-apply", "Enable/disable the capability to apply the EAP/MAB frame VLAN to the port native VLAN.", true),
    enable("radius-timeout-overwrite", "Enable to override the global RADIUS session timeout."),
    choice('policy-type', 'Policy type.', [{ keyword: '802.1X', description: '802.1X security policy.' }], '802.1X'),
    enable("authserver-timeout-vlan", "Enable/disable the authentication server timeout VLAN to allow limited access when RADIUS is unavailable."),
    enable("dacl", "Enable/disable dynamic access control list on this interface."),
  ],  onCommit(object) {
    return object.effective('user-group').length === 0 ? "Attribute 'user-group' MUST be set." : undefined;
  },
};

export const SWITCH_CONTROLLER_SECURITY_POLICY_LOCAL_ACCESS: FortiTableSpec = {
  predefined: ["default"],
  path: ["switch-controller", "security-policy", "local-access"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.15,
  help: "switch-controller security-policy local-access",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    multiChoice("mgmt-allowaccess", "Allowed access on the switch management interface.", [["https", "HTTPS access."],["ping", "PING access."],["ssh", "SSH access."],["snmp", "SNMP access."],["http", "HTTP access."],["telnet", "TELNET access."],["radius-acct", "RADIUS accounting access."]], ["https", "ping", "ssh"]),
    multiChoice("internal-allowaccess", "Allowed access on the switch internal interface.", [["https", "HTTPS access."],["ping", "PING access."],["ssh", "SSH access."],["snmp", "SNMP access."],["http", "HTTP access."],["telnet", "TELNET access."],["radius-acct", "RADIUS accounting access."]], ["https", "ping", "ssh"]),
  ],  creationDefaults: { 'mgmt-allowaccess': ['https', 'ping', 'ssh'], 'internal-allowaccess': ['https', 'ping', 'ssh'] },
};

export const SWITCH_CONTROLLER_STORM_CONTROL_POLICY: FortiTableSpec = {
  path: ['switch-controller', 'storm-control-policy'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 497.5,
  help: 'Configure FortiSwitch storm control policy to be applied on managed-switch ports.',
  predefined: ['default', 'auto-config'],
  attributes: [
    { ...word('name', 'Policy name.'), readOnly: true },
    { ...text('description', 'Description of the storm control policy.'), quoted: true },
    choice('storm-control-mode', 'Set Storm control mode.', [{ keyword: 'global', description: 'Apply Global or switch level storm control configuration.' }, { keyword: 'override', description: 'Override global and switch level storm control to use port level configuration.' }, { keyword: 'disabled', description: 'Disable storm control on the port entirely overriding global and switch level storm control.' }], 'global'),
  ],
};


export interface PredefinedSeed {
  readonly settings?: Readonly<Record<string, readonly string[]>>;
  readonly children?: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>>>;
}

export const SWITCH_PREDEFINED_SEEDS: Readonly<Record<string, Readonly<Record<string, PredefinedSeed>>>> = {
  'switch-controller auto-config policy': {
    'default-icl': { settings: { 'poe-status': ['disable'], 'igmp-flood-report': ['enable'], 'igmp-flood-traffic': ['enable'] } },
  },
  'switch-controller qos qos-policy': {
    'voice-qos': { settings: { 'trust-dot1p-map': ['voice-dot1p'], 'trust-ip-dscp-map': ['voice-dscp'], 'queue-policy': ['voice-egress'] } },
  },
  'switch-controller initial-config template': {
    _default: { settings: { vlanid: ['1'] } },
    quarantine: { settings: { vlanid: ['4093'], 'dhcp-server': ['enable'] } },
    rspan: { settings: { vlanid: ['4092'], 'dhcp-server': ['enable'] } },
    voice: { settings: { vlanid: ['4091'] } },
    video: { settings: { vlanid: ['4090'] } },
    onboarding: { settings: { vlanid: ['4089'] } },
    nac_segment: { settings: { vlanid: ['4088'], 'dhcp-server': ['enable'] } },
  },
  'switch-controller qos dot1p-map': {
    'voice-dot1p': { settings: { 'priority-0': ['queue-4'], 'priority-1': ['queue-4'], 'priority-2': ['queue-3'], 'priority-3': ['queue-2'], 'priority-4': ['queue-3'], 'priority-5': ['queue-1'], 'priority-6': ['queue-2'], 'priority-7': ['queue-2'] } },
  },
  'switch-controller qos ip-dscp-map': {
    'voice-dscp': { children: { map: { 1: { 'cos-queue': ['1'], value: ['46'] }, 2: { 'cos-queue': ['2'], value: ['24,26,48,56'] }, 5: { 'cos-queue': ['3'], value: ['34'] } } } },
  },
  'switch-controller qos queue-policy': {
    'voice-egress': { settings: { schedule: ['weighted'] }, children: { 'cos-queue': { 'queue-1': { weight: ['0'] }, 'queue-2': { weight: ['6'] }, 'queue-3': { weight: ['37'] }, 'queue-4': { weight: ['12'] } } } },
  },
  'switch-controller security-policy 802-1X': {
    '802-1X-policy-default': { settings: { 'user-group': ['SSO_Guest_Users'] } },
  },
  'switch-controller storm-control-policy': {
    default: { settings: { description: ['default storm control on all port'] } },
    'auto-config': { settings: { description: ['storm control policy for fortilink-isl-icl port'], 'storm-control-mode': ['disabled'] } },
  },
};

export const ABSENT_SWITCH_SPECS: readonly FortiTableSpec[] = [SWITCH_CONTROLLER_STORM_CONTROL_POLICY, SWITCH_CONTROLLER_ACL_GROUP, SWITCH_CONTROLLER_ACL_INGRESS, SWITCH_CONTROLLER_AUTO_CONFIG_CUSTOM, SWITCH_CONTROLLER_AUTO_CONFIG_DEFAULT, SWITCH_CONTROLLER_AUTO_CONFIG_POLICY, SWITCH_CONTROLLER_INITIAL_CONFIG_TEMPLATE, SWITCH_CONTROLLER_INITIAL_CONFIG_VLANS, SWITCH_CONTROLLER_PTP_INTERFACE_POLICY, SWITCH_CONTROLLER_PTP_PROFILE, SWITCH_CONTROLLER_QOS_DOT1P_MAP, SWITCH_CONTROLLER_QOS_IP_DSCP_MAP, SWITCH_CONTROLLER_QOS_QOS_POLICY, SWITCH_CONTROLLER_QOS_QUEUE_POLICY, SWITCH_CONTROLLER_SECURITY_POLICY_802_1X, SWITCH_CONTROLLER_SECURITY_POLICY_LOCAL_ACCESS];
