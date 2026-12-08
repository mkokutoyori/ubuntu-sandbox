import { choice, count, enable, refList, reference, text, word, type FortiAttributeSpec, type FortiTableSpec } from './types';

function multiChoice(
  name: string, help: string, values: readonly (readonly [string, string])[], defaults: readonly string[] = [],
): FortiAttributeSpec {
  return {
    name, help, quoted: false, multiValue: true,
    parts: [{ name, type: 'ENUM', description: help, values: values.map(([keyword, description]) => ({ keyword, description })) }],
    defaultValue: [...defaults],
  };
}

export const DIAMETER_FILTER_PROFILE: FortiTableSpec = {
  path: ["diameter-filter", "profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 480.01,
  help: "diameter-filter profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    enable("monitor-all-messages", "Enable/disable logging for all User Name and Result Code AVP messages."),
    enable("log-packet", "Enable/disable packet log for triggered diameter settings."),
    enable("track-requests-answers", "Enable/disable validation that each answer has a corresponding request.", true),
    choice("missing-request-action", "Action to be taken for answers without corresponding request.", [{ keyword: "allow", description: "Allow or pass matching traffic." },{ keyword: "block", description: "Block or drop matching traffic." },{ keyword: "reset", description: "Reset sessions for matching traffic." },{ keyword: "monitor", description: "Allow and log matching traffic." }], "block"),
    choice("protocol-version-invalid", "Action to be taken for invalid protocol version.", [{ keyword: "allow", description: "Allow or pass matching traffic." },{ keyword: "block", description: "Block or drop matching traffic." },{ keyword: "reset", description: "Reset sessions for matching traffic." },{ keyword: "monitor", description: "Allow and log matching traffic." }], "block"),
    choice("message-length-invalid", "Action to be taken for invalid message length.", [{ keyword: "allow", description: "Allow or pass matching traffic." },{ keyword: "block", description: "Block or drop matching traffic." },{ keyword: "reset", description: "Reset sessions for matching traffic." },{ keyword: "monitor", description: "Allow and log matching traffic." }], "block"),
    choice("request-error-flag-set", "Action to be taken for request messages with error flag set.", [{ keyword: "allow", description: "Allow or pass matching traffic." },{ keyword: "block", description: "Block or drop matching traffic." },{ keyword: "reset", description: "Reset sessions for matching traffic." },{ keyword: "monitor", description: "Allow and log matching traffic." }], "block"),
    choice("cmd-flags-reserve-set", "Action to be taken for messages with cmd flag reserve bits set.", [{ keyword: "allow", description: "Allow or pass matching traffic." },{ keyword: "block", description: "Block or drop matching traffic." },{ keyword: "reset", description: "Reset sessions for matching traffic." },{ keyword: "monitor", description: "Allow and log matching traffic." }], "block"),
    choice("command-code-invalid", "Action to be taken for messages with invalid command code.", [{ keyword: "allow", description: "Allow or pass matching traffic." },{ keyword: "block", description: "Block or drop matching traffic." },{ keyword: "reset", description: "Reset sessions for matching traffic." },{ keyword: "monitor", description: "Allow and log matching traffic." }], "block"),
    { ...text("command-code-range", "Valid range for command codes (0-16777215)."), quoted: true, defaultValue: ["256-1677213"] },
  ],
};

export const EXTENSION_CONTROLLER_DATAPLAN: FortiTableSpec = {
  path: ["extension-controller", "dataplan"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 480.02,
  help: "extension-controller dataplan",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    choice("modem-id", "Dataplan's modem specifics, if any.", [{ keyword: "modem1", description: "Modem one." },{ keyword: "modem2", description: "Modem two." },{ keyword: "all", description: "All modems." }], "all"),
    choice("type", "Type preferences configuration.", [{ keyword: "carrier", description: "Assign by SIM carrier." },{ keyword: "slot", description: "Assign to SIM slot 1 or 2." },{ keyword: "iccid", description: "Assign to a specific SIM by ICCID." },{ keyword: "generic", description: "Compatible with any SIM. Assigned if no other dataplan matches the chosen SIM." }], "generic"),
    { ...text("apn", "APN configuration."), quoted: true },
    choice("auth-type", "Authentication type.", [{ keyword: "none", description: "No authentication." },{ keyword: "pap", description: "PAP." },{ keyword: "chap", description: "CHAP." }], "none"),
    choice("pdn", "PDN type.", [{ keyword: "ipv4-only", description: "IPv4 only PDN activation." },{ keyword: "ipv6-only", description: "IPv6 only PDN activation." },{ keyword: "ipv4-ipv6", description: "Both IPv4 and IPv6 PDN activations." }], "ipv4-only"),
    count("signal-threshold", "Signal threshold. Specify the range between 50 - 100, where 50/100 means -50/-100 dBm.", 50, 100, 100),
    count("signal-period", "Signal period (600 to 18000 seconds).", 600, 18000, 3600),
    count("capacity", "Capacity in MB (0 - 102400000).", 0, 102400000, 0),
    count("monthly-fee", "Monthly fee of dataplan (0 - 100000, in local currency).", 0, 1000000, 0),
    count("billing-date", "Billing day of the month (1 - 31).", 1, 31, 1),
    enable("overage", "Enable/disable dataplan overage detection."),
    count("preferred-subnet", "Preferred subnet mask (0 - 32).", 0, 32, 0),
    enable("private-network", "Enable/disable dataplan private network support."),
  ],
  onCommit(object) {
    if ((object.effective("type")[0] ?? '') === '') return "VAP type not set. Please set VAP type.\nnode_check_object fail! for type\nAttribute 'type' MUST be set.\n@end -651";
    return undefined;
  },
};

export const EXTENSION_CONTROLLER_EXTENDER_VAP: FortiTableSpec = {
  path: ["extension-controller", "extender-vap"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 480.03,
  help: "extension-controller extender-vap",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    multiChoice("type", "Wi-Fi VAP type local-vap / lan-extension-vap.", [["local-vap", "Local VAP."],["lan-ext-vap", "Lan Extension VAP."]], []),
    { ...text("ssid", "Wi-Fi SSID."), quoted: true },
    count("max-clients", "Wi-Fi max clients (0 - 512), default = 0 (no limit) ", 0, 512, 0),
    enable("broadcast-ssid", "Wi-Fi broadcast SSID enable / disable.", true),
    choice("security", "Wi-Fi security.", [{ keyword: "OPEN", description: "Wi-Fi security OPEN" },{ keyword: "WPA2-Personal", description: "Wi-Fi security WPA2 Personal" },{ keyword: "WPA-WPA2-Personal", description: "Wi-Fi security WPA-WPA2 Personal" },{ keyword: "WPA3-SAE", description: "Wi-Fi security WPA3 SAE" },{ keyword: "WPA3-SAE-Transition", description: "Wi-Fi security WPA3 SAE Transition" },{ keyword: "WPA2-Enterprise", description: "Wi-Fi security WPA2 Enterprise" },{ keyword: "WPA3-Enterprise-only", description: "Wi-Fi security WPA3 Enterprise only" },{ keyword: "WPA3-Enterprise-transition", description: "Wi-Fi security WPA3 Enterprise Transition" },{ keyword: "WPA3-Enterprise-192-bit", description: "Wi-Fi security WPA3 Enterprise 192-bit" }], "WPA2-Personal"),
    count("dtim", "Wi-Fi DTIM (1 - 255) default = 1.", 1, 255, 1),
    count("rts-threshold", "Wi-Fi RTS Threshold (256 - 2347), default = 2347 (RTS/CTS disabled).", 256, 2347, 2347),
    choice("pmf", "Wi-Fi pmf enable/disable, default = disable.", [{ keyword: "disabled", description: "Disable PMF (Protected Management Frames)." },{ keyword: "optional", description: "Set PMF (Protected Management Frames) optional." },{ keyword: "required", description: "Require PMF (Protected Management Frames)." }], "disabled"),
    enable("target-wake-time", "Wi-Fi 802.11AX target wake time enable / disable, default = enable.", true),
    enable("bss-color-partial", "Wi-Fi 802.11AX bss color partial enable / disable, default = enable.", true),
    enable("mu-mimo", "Wi-Fi multi-user MIMO enable / disable, default = enable.", true),
    { ...text("passphrase", "Wi-Fi passphrase."), quoted: true, defaultValue: ["ENC wNQx0PUdcRbjBYHKjTTdSe0Ij5xIPB/cdfa18NLw864wEdpSm9Y1lkSSlxxX7IOt/oVwY5lrEKUczZ+4y48JdHcjsTwxTHuH7MBz7EtvtaH0ApcxakAUlL6isI3egy5GvfaDEjsyxlNRO+63xUwsD9/K5u87MBdWGCcinDomeG09nsB9UkZ/+nak0cVEFv4y+RMlnFlmMjY3dkVA"] },
    { ...text("ip-address", "Extender ip address."), quoted: true, defaultValue: ["0.0.0.0 0.0.0.0"] },
    { ...text("start-ip", "Start ip address."), quoted: true, defaultValue: ["0.0.0.0"] },
    { ...text("end-ip", "End ip address."), quoted: true, defaultValue: ["0.0.0.0"] },
    multiChoice("allowaccess", "Control management access to the managed extender. Separate entries with a space.", [["ping", "PING access."],["telnet", "TELNET access."],["http", "HTTP access."],["https", "HTTPS access."],["ssh", "SSH access."],["snmp", "SNMP access."]], []),
  ],
  onCommit(object) {
    if ((object.effective("type")[0] ?? '') === '') return "Attribute 'type' MUST be set."; if ((object.effective("ssid")[0] ?? '') === '') return "Attribute 'ssid' MUST be set."; if ((object.effective("security")[0] ?? '') === '') return "Attribute 'security' MUST be set."; if ((object.effective("passphrase")[0] ?? '') === '') return "Attribute 'passphrase' MUST be set.";
    return undefined;
  },
};

export const EXTENSION_CONTROLLER_FORTIGATE: FortiTableSpec = {
  path: ["extension-controller", "fortigate"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 480.04,
  help: "extension-controller fortigate",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("id", "FortiGate serial number."), quoted: true },
    choice("authorized", "Enable/disable FortiGate administration.", [{ keyword: "discovered", description: "Controller discovered this FortiGate." },{ keyword: "disable", description: "Controller is configured to not provide service to this FortiGate." },{ keyword: "enable", description: "Controller is configured to provide service to this FortiGate." }], "discovered"),
    { ...text("hostname", "FortiGate hostname."), quoted: true },
    { ...text("description", "Description."), quoted: true },
    { ...count('vdom', 'vdom', 0, 4294967295, 0), hidden: true },
    count("device-id", "Device ID.", 0, 4294967295, 1026),
    { ...text("profile", "FortiGate profile configuration."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("id")[0] ?? '') === '') return "Attribute 'id' MUST be set."; if ((object.effective("authorized")[0] ?? '') === '') return "Attribute 'authorized' MUST be set.";
    return undefined;
  },
};

export const VIRTUAL_PATCH_PROFILE: FortiTableSpec = {
  path: ["virtual-patch", "profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 480.05,
  help: "virtual-patch profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    multiChoice("severity", "Relative severity of the signature (low, medium, high, critical).", [["info", "info"],["low", "low"],["medium", "medium"],["high", "high"],["critical", "critical"]], ["info", "low", "medium", "high", "critical"]),
    choice("action", "Action (pass/block).", [{ keyword: "pass", description: "Allows session that match the profile." },{ keyword: "block", description: "Blocks sessions that match the profile." }], "block"),
    enable("log", "Enable/disable logging of detection.", true),
  ],
};

export const SWITCH_CONTROLLER_CUSTOM_COMMAND: FortiTableSpec = {
  path: ["switch-controller", "custom-command"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.06,
  help: "switch-controller custom-command",
  attributes: [
    { ...word('command-name', 'Name.'), readOnly: true },
    { ...text("description", "Description."), quoted: true },
    { ...text("command", "String of commands to send to FortiSwitch devices (For example (%0a = return key): config switch trunk %0a edit myTrunk %0a set members port1 port2 %0a end %0a)."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("command")[0] ?? '') === '') return "Attribute 'command' MUST be set.";
    return undefined;
  },
};

export const SWITCH_CONTROLLER_DYNAMIC_PORT_POLICY: FortiTableSpec = {
  path: ["switch-controller", "dynamic-port-policy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.07,
  help: "switch-controller dynamic-port-policy",
  creationDefaults: { fortilink: ['fortilink'] },
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("description", "Description for the Dynamic port policy."), quoted: true },
    { ...text("fortilink", "FortiLink interface for which this Dynamic port policy belongs to."), quoted: true, defaultValue: ["fortilink"] },
  ],
  onCommit(object) {
    if ((object.effective("fortilink")[0] ?? '') === '') return "Attribute 'fortilink' MUST be set.";
    return undefined;
  },
};

export const SWITCH_CONTROLLER_FLOW_TRACKING: FortiTableSpec = {
  path: ["switch-controller", "flow-tracking"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.08,
  help: "switch-controller flow-tracking",
  attributes: [
    choice("sample-mode", "Configure sample mode for the flow tracking.", [{ keyword: "local", description: "Set local mode which samples on the specific switch port." },{ keyword: "perimeter", description: "Set perimeter mode which samples on all switch fabric ports and fortilink port at the ingress." },{ keyword: "device-ingress", description: "Set device -ingress mode which samples across all switch ports at the ingress." }], "perimeter"),
    count("sample-rate", "Configure sample rate for the perimeter and device-ingress sampling(0 - 99999).", 0, 99999, 512),
    choice("format", "Configure flow tracking protocol.", [{ keyword: "netflow1", description: "Netflow version 1 sampling." },{ keyword: "netflow5", description: "Netflow version 5 sampling." },{ keyword: "netflow9", description: "Netflow version 9 sampling." },{ keyword: "ipfix", description: "Ipfix sampling." }], "netflow9"),
    choice("level", "Configure flow tracking level.", [{ keyword: "vlan", description: "Collects srcip/dstip/srcport/dstport/protocol/tos/vlan from the sample packet." },{ keyword: "ip", description: "Collects srcip/dstip from the sample packet." },{ keyword: "port", description: "Collects srcip/dstip/srcport/dstport/protocol from the sample packet." },{ keyword: "proto", description: "Collects srcip/dstip/protocol from the sample packet." },{ keyword: "mac", description: "Collects smac/dmac from the sample packet." }], "ip"),
    count("max-export-pkt-size", "Configure flow max export packet size (512-9216, default=512 bytes).", 512, 9216, 512),
    count("template-export-period", "Configure template export period (1-60, default=5 minutes).", 1, 60, 5),
    count("timeout-general", "Configure flow session general timeout (60-604800, default=3600 seconds).", 60, 604800, 3600),
    count("timeout-icmp", "Configure flow session ICMP timeout (60-604800, default=300 seconds).", 60, 604800, 300),
    count("timeout-max", "Configure flow session max timeout (60-604800, default=604800 seconds).", 60, 604800, 604800),
    count("timeout-tcp", "Configure flow session TCP timeout (60-604800, default=3600 seconds).", 60, 604800, 3600),
    count("timeout-tcp-fin", "Configure flow session TCP FIN timeout (60-604800, default=300 seconds).", 60, 604800, 300),
    count("timeout-tcp-rst", "Configure flow session TCP RST timeout (60-604800, default=120 seconds).", 60, 604800, 120),
    count("timeout-udp", "Configure flow session UDP timeout (60-604800, default=300 seconds).", 60, 604800, 300),
  ],
};

export const SWITCH_CONTROLLER_GLOBAL: FortiTableSpec = {
  path: ["switch-controller", "global"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.09,
  help: "switch-controller global",
  attributes: [
    count("mac-aging-interval", "Time after which an inactive MAC is aged out (10 - 1000000 sec, default = 300, 0 = disable).", 10, 1000000, 300),
    enable("https-image-push", "Enable/disable image push to FortiSwitch using HTTPS.", true),
    choice("vlan-optimization", "FortiLink VLAN optimization.", [{ keyword: "prune", description: "Enable VLAN optimization (only VLANs necessary on or along path between destinations) on FortiSwitch units for auto-generated trunks." },{ keyword: "configured", description: "Enable VLAN optimization (only VLANs created on Fortilink interface) on FortiSwitch units for auto-generated trunks." },{ keyword: "none", description: "Disable VLAN optimization on FortiSwitch units for auto-generated trunks." }], "configured"),
    choice("vlan-identity", "Identity of the VLAN. Commonly used for RADIUS Tunnel-Private-Group-Id.", [{ keyword: "description", description: "Configure the VLAN description to that of the FortiOS interface description if available; otherwise use the interface name." },{ keyword: "name", description: "Configure the VLAN description to that of the FortiOS interface name." }], "name"),
    { ...text("disable-discovery", "Prevent this FortiSwitch from discovering."), quoted: true, multiValue: true, defaultValue: [] },
    count("mac-retention-period", "Time in hours after which an inactive MAC is removed from client DB (0 = aged out based on mac-aging-interval).", 0, 168, 24),
    { ...text("default-virtual-switch-vlan", "Default VLAN for ports when added to the virtual-switch."), quoted: true },
    enable("dhcp-server-access-list", "Enable/disable DHCP snooping server access list."),
    choice("dhcp-option82-format", "DHCP option-82 format string.", [{ keyword: "ascii", description: "Allow user to choose values for circuit-id and remote-id." },{ keyword: "legacy", description: "Generate predefine fixed format for circuit-id and remote." }], "ascii"),
    multiChoice("dhcp-option82-circuit-id", "List the parameters to be included to inform about client identification.", [["intfname", "Interface name."],["vlan", "VLAN name."],["hostname", "Hostname."],["mode", "Mode."],["description", "Description."]], ["intfname", "vlan", "mode"]),
    choice("dhcp-option82-remote-id", "List the parameters to be included to inform about client identification.", [{ keyword: "mac", description: "MAC address." },{ keyword: "hostname", description: "Hostname." },{ keyword: "ip", description: "IP address." }], "mac"),
    choice("dhcp-snoop-client-req", "Client DHCP packet broadcast mode.", [{ keyword: "drop-untrusted", description: "Broadcast packets on trusted ports in the VLAN." },{ keyword: "forward-untrusted", description: "Broadcast packets on all ports in the VLAN." }], "drop-untrusted"),
    count("dhcp-snoop-client-db-exp", "Expiry time for DHCP snooping server database entries (300 - 259200 sec, default = 86400 sec).", 300, 259200, 86400),
    count("dhcp-snoop-db-per-port-learn-limit", "Per Interface dhcp-server entries learn limit (0 - 1024, default = 64).", 0, 2048, 64),
    enable("log-mac-limit-violations", "Enable/disable logs for Learning Limit Violations."),
    enable("sn-dns-resolution", "Enable/disable DNS resolution of the FortiSwitch unit's IP address with switch name.", true),
    enable("mac-event-logging", "Enable/disable MAC address event logging."),
    enable("bounce-quarantined-link", "Enable/disable bouncing (administratively bring the link down, up) of a switch port where a quarantined device was seen last. Helps to re-initiate the DHCP process for a device."),
    choice("quarantine-mode", "Quarantine mode.", [{ keyword: "by-vlan", description: "Quarantined device traffic is sent to FortiGate on a separate quarantine VLAN." },{ keyword: "by-redirect", description: "Quarantined device traffic is redirected only to the FortiGate on the received VLAN." }], "by-vlan"),
    multiChoice("update-user-device", "Control which sources update the device user list.", [["mac-cache", "Update MAC address from switch-controller mac-cache."],["lldp", "Update from FortiSwitch LLDP neighbor database."],["dhcp-snooping", "Update from FortiSwitch DHCP snooping client and server databases."],["l2-db", "Update from FortiSwitch Network-monitor Layer 2 tracking database."],["l3-db", "Update from FortiSwitch Network-monitor Layer 3 tracking database."]], ["mac-cache", "lldp", "dhcp-snooping", "l2-db", "l3-db"]),
    enable("fips-enforce", "Enable/disable enforcement of FIPS on managed FortiSwitch devices.", true),
    enable("firmware-provision-on-authorization", "Enable/disable automatic provisioning of latest firmware on authorization."),
    choice("switch-on-deauth", "No-operation/Factory-reset the managed FortiSwitch on deauthorization.", [{ keyword: "no-op", description: "No-operation on the managed FortiSwitch on deauthorization." },{ keyword: "factory-reset", description: "Factory-reset the managed FortiSwitch on deauthorization." }], "no-op"),
  ],
};

export const SWITCH_CONTROLLER_IGMP_SNOOPING: FortiTableSpec = {
  path: ["switch-controller", "igmp-snooping"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.10,
  help: "switch-controller igmp-snooping",
  attributes: [
    count("aging-time", "Maximum number of seconds to retain a multicast snooping entry for which no packets have been seen (15 - 3600 sec, default = 300).", 15, 3600, 300),
    enable("flood-unknown-multicast", "Enable/disable unknown multicast flooding."),
    count("query-interval", "Maximum time after which IGMP query will be sent (10 - 1200 sec, default = 125).", 10, 1200, 125),
  ],
};

export const SWITCH_CONTROLLER_LLDP_SETTINGS: FortiTableSpec = {
  path: ["switch-controller", "lldp-settings"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.11,
  help: "switch-controller lldp-settings",
  attributes: [
    { ...text("tx-hold", "Number of tx-intervals before local LLDP data expires (1 - 16, default = 4). Packet TTL is tx-hold * tx-interval."), quoted: true, defaultValue: ["4"] },
    { ...text("tx-interval", "Frequency of LLDP PDU transmission from FortiSwitch (5 - 4095 sec, default = 30). Packet TTL is tx-hold * tx-interval."), quoted: true, defaultValue: ["30"] },
    { ...text("fast-start-interval", "Frequency of LLDP PDU transmission from FortiSwitch for the first 4 packets when the link is up (2 - 5 sec, default = 2, 0 = disable fast start)."), quoted: true, defaultValue: ["2"] },
    choice("management-interface", "Primary management interface to be advertised in LLDP and CDP PDUs.", [{ keyword: "internal", description: "Use internal interface." },{ keyword: "mgmt", description: "Use management interface." }], "internal"),
    enable("device-detection", "Enable/disable dynamic detection of LLDP neighbor devices for VLAN assignment.", true),
  ],
};

export const SWITCH_CONTROLLER_MAC_POLICY: FortiTableSpec = {
  path: ["switch-controller", "mac-policy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.12,
  help: "switch-controller mac-policy",
  creationDefaults: { fortilink: ['fortilink'] },
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("description", "Description for the MAC policy."), quoted: true },
    { ...text("fortilink", "FortiLink interface for which this MAC policy belongs to."), quoted: true, defaultValue: ["fortilink"] },
    { ...text("vlan", "Ingress traffic VLAN assignment for the MAC address matching this MAC policy."), quoted: true },
    { ...text("traffic-policy", "Traffic policy to be applied when using this MAC policy."), quoted: true },
    enable("count", "Enable/disable packet count on the NAC device."),
    enable("bounce-port-link", "Enable/disable bouncing (administratively bring the link down, up) of a switch port where this mac-policy is applied.", true),
    count("bounce-port-duration", "Bounce duration in seconds of a switch port where this mac-policy is applied.", 1, 30, 5),
    enable("poe-reset", "Enable/disable POE reset of a switch port where this mac-policy is applied."),
  ],
  onCommit(object) {
    if ((object.effective("fortilink")[0] ?? '') === '') return "Attribute 'fortilink' MUST be set.";
    return undefined;
  },
};

export const SWITCH_CONTROLLER_NETWORK_MONITOR_SETTINGS: FortiTableSpec = {
  path: ["switch-controller", "network-monitor-settings"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.13,
  help: "switch-controller network-monitor-settings",
  attributes: [
    enable("network-monitoring", "Enable/disable passive gathering of information by FortiSwitch units concerning other network devices."),
  ],
};

export const SWITCH_CONTROLLER_SFLOW: FortiTableSpec = {
  path: ["switch-controller", "sflow"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.14,
  help: "switch-controller sflow",
  attributes: [
    { ...text("collector-ip", "Collector IP."), quoted: true, defaultValue: ["0.0.0.0"] },
    count("collector-port", "SFlow collector port (0 - 65535).", 0, 65535, 6343),
  ],
  onCommit(object) {
    if ((object.effective("collector-ip")[0] ?? '') === '') return "Attribute 'collector-ip' MUST be set.";
    return undefined;
  },
};

export const SWITCH_CONTROLLER_SNMP_COMMUNITY: FortiTableSpec = {
  path: ["switch-controller", "snmp-community"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.15,
  help: "switch-controller snmp-community",
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("name", "SNMP community name."), quoted: true },
    enable("status", "Enable/disable this SNMP community.", true),
    enable("query-v1-status", "Enable/disable SNMP v1 queries.", true),
    count("query-v1-port", "SNMP v1 query port (default = 161).", 0, 65535, 161),
    enable("query-v2c-status", "Enable/disable SNMP v2c queries.", true),
    count("query-v2c-port", "SNMP v2c query port (default = 161).", 0, 65535, 161),
    enable("trap-v1-status", "Enable/disable SNMP v1 traps.", true),
    count("trap-v1-lport", "SNMP v2c trap local port (default = 162).", 0, 65535, 162),
    count("trap-v1-rport", "SNMP v2c trap remote port (default = 162).", 0, 65535, 162),
    enable("trap-v2c-status", "Enable/disable SNMP v2c traps.", true),
    count("trap-v2c-lport", "SNMP v2c trap local port (default = 162).", 0, 65535, 162),
    count("trap-v2c-rport", "SNMP v2c trap remote port (default = 162).", 0, 65535, 162),
    multiChoice("events", "SNMP notifications (traps) to send.", [["cpu-high", "Send a trap when CPU usage too high."],["mem-low", "Send a trap when available memory is low."],["log-full", "Send a trap when log disk space becomes low."],["intf-ip", "Send a trap when an interface IP address is changed."],["ent-conf-change", "Send a trap when an entity MIB change occurs (RFC4133)."],["l2mac", "Send a trap for Learning event (add/delete/movefrom/moveto)."]], ["cpu-high", "mem-low", "log-full", "intf-ip", "ent-conf-change", "l2mac"]),
  ],
  onCommit(object) {
    if ((object.effective('name')[0] ?? '') === '') return 'SNMP community name can not be empty.\nnode_check_object fail! for name is empty.\nAttribute \'name\' MUST be set.';
    if ((object.effective("name")[0] ?? '') === '') return "Attribute 'name' MUST be set.";
    return undefined;
  },
};

export const SWITCH_CONTROLLER_SNMP_SYSINFO: FortiTableSpec = {
  path: ["switch-controller", "snmp-sysinfo"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.16,
  help: "switch-controller snmp-sysinfo",
  attributes: [
    enable("status", "Enable/disable SNMP."),
    { ...text("engine-id", "Local SNMP engine ID string (max 24 char)."), quoted: true },
    { ...text("description", "System description."), quoted: true },
    { ...text("contact-info", "Contact information."), quoted: true },
    { ...text("location", "System location."), quoted: true },
  ],
};

export const SWITCH_CONTROLLER_SNMP_TRAP_THRESHOLD: FortiTableSpec = {
  path: ["switch-controller", "snmp-trap-threshold"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.17,
  help: "switch-controller snmp-trap-threshold",
  attributes: [
    { ...text("trap-high-cpu-threshold", "CPU usage when trap is sent."), quoted: true, defaultValue: ["80"] },
    { ...text("trap-low-memory-threshold", "Memory usage when trap is sent."), quoted: true, defaultValue: ["80"] },
    { ...text("trap-log-full-threshold", "Log disk usage when trap is sent."), quoted: true, defaultValue: ["90"] },
  ],
};

export const SWITCH_CONTROLLER_SNMP_USER: FortiTableSpec = {
  path: ["switch-controller", "snmp-user"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.18,
  help: "switch-controller snmp-user",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    enable("queries", "Enable/disable SNMP queries for this user.", true),
    count("query-port", "SNMPv3 query port (default = 161).", 0, 65535, 161),
    choice("security-level", "Security level for message authentication and encryption.", [{ keyword: "no-auth-no-priv", description: "Message with no authentication and no privacy (encryption)." },{ keyword: "auth-no-priv", description: "Message with authentication but no privacy (encryption)." },{ keyword: "auth-priv", description: "Message with authentication and privacy (encryption)." }], "no-auth-no-priv"),
  ],
};

export const SWITCH_CONTROLLER_STORM_CONTROL: FortiTableSpec = {
  path: ["switch-controller", "storm-control"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.19,
  help: "switch-controller storm-control",
  attributes: [
    { ...text("rate", "Rate in packets per second at which storm control drops excess traffic(0-10000000, default=500, drop-all=0)."), quoted: true, defaultValue: ["500"] },
    enable("unknown-unicast", "Enable/disable storm control to drop unknown unicast traffic."),
    enable("unknown-multicast", "Enable/disable storm control to drop unknown multicast traffic."),
    enable("broadcast", "Enable/disable storm control to drop broadcast traffic."),
  ],
};

export const SWITCH_CONTROLLER_STORM_CONTROL_POLICY: FortiTableSpec = {
  path: ["switch-controller", "storm-control-policy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.20,
  help: "switch-controller storm-control-policy",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("description", "Description of the storm control policy."), quoted: true },
    choice("storm-control-mode", "Set Storm control mode.", [{ keyword: "global", description: "Apply Global or switch level storm control configuration." },{ keyword: "override", description: "Override global and switch level storm control to use port level configuration." },{ keyword: "disabled", description: "Disable storm control on the port entirely overriding global and switch level storm control." }], "global"),
  ],
};

export const SWITCH_CONTROLLER_STP_INSTANCE: FortiTableSpec = {
  path: ["switch-controller", "stp-instance"],
  kind: 'table',
  keyType: 'integer',
  keyRejects: (key: string) => Number(key) >= 1 && Number(key) <= 14 ? null : { lines: ['please enter a value of 1 to 14.', `node_check_object fail! for id ${key}`], code: -651 },
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.21,
  help: "switch-controller stp-instance",
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("vlan-range", "Configure VLAN range for STP instance."), quoted: true, multiValue: true, defaultValue: [] },
  ],
};

export const SWITCH_CONTROLLER_STP_SETTINGS: FortiTableSpec = {
  path: ["switch-controller", "stp-settings"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.22,
  help: "switch-controller stp-settings",
  attributes: [
    { ...text("name", "Name of global STP settings configuration."), quoted: true },
    count("revision", "STP revision number (0 - 65535).", 0, 65535, 0),
    count("hello-time", "Period of time between successive STP frame Bridge Protocol Data Units (BPDUs) sent on a port (1 - 10 sec, default = 2).", 1, 10, 2),
    count("forward-time", "Period of time a port is in listening and learning state (4 - 30 sec, default = 15).", 4, 30, 15),
    count("max-age", "Maximum time before a bridge port expires its configuration BPDU information (6 - 40 sec, default = 20).", 6, 40, 20),
    count("max-hops", "Maximum number of hops between the root bridge and the furthest bridge (1- 40, default = 20).", 1, 40, 20),
  ],
};

export const SWITCH_CONTROLLER_SWITCH_GROUP: FortiTableSpec = {
  path: ["switch-controller", "switch-group"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.23,
  help: "switch-controller switch-group",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("description", "Optional switch group description."), quoted: true },
    { ...text("fortilink", "FortiLink interface to which switch group members belong."), quoted: true },
    { ...text("members", "FortiSwitch members belonging to this switch group."), quoted: true, multiValue: true, defaultValue: [] },
  ],
  onCommit(object) {
    if ((object.effective('fortilink')[0] ?? '') === '') return 'FortiLink interface should not be empty ..\nobject set operator error, -9999 discard the setting\n@end -9999';
    return undefined;
  },
};

export const SWITCH_CONTROLLER_SWITCH_LOG: FortiTableSpec = {
  path: ["switch-controller", "switch-log"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.24,
  help: "switch-controller switch-log",
  attributes: [
    enable("status", "Enable/disable adding FortiSwitch logs to FortiGate event log.", true),
    choice("severity", "Severity of FortiSwitch logs that are added to the FortiGate event log.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "notification"),
  ],
};

export const SWITCH_CONTROLLER_SWITCH_PROFILE: FortiTableSpec = {
  path: ["switch-controller", "switch-profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.25,
  help: "switch-controller switch-profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    enable("login-passwd-override", "Enable/disable overriding the admin administrator password for a managed FortiSwitch with the FortiGate admin administrator account password."),
    enable("login", "Enable/disable FortiSwitch serial console.", true),
    enable("revision-backup-on-logout", "Enable/disable automatic revision backup upon logout from FortiSwitch."),
    enable("revision-backup-on-upgrade", "Enable/disable automatic revision backup upon FortiSwitch image upgrade."),
  ],
};

export const SWITCH_CONTROLLER_SYSTEM: FortiTableSpec = {
  path: ["switch-controller", "system"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.26,
  help: "switch-controller system",
  attributes: [
    enable("parallel-process-override", "Enable/disable parallel process override."),
    count("data-sync-interval", "Time interval between collection of switch data (30 - 1800 sec, default = 60, 0 = disable).", 30, 1800, 60),
    count("iot-weight-threshold", "MAC entry's confidence value. Value is re-queried when below this value (default = 1, 0 = disable).", 0, 255, 1),
    count("iot-scan-interval", "IoT scan interval (2 - 10080 mins, default = 60 mins, 0 = disable).", 2, 10080, 60),
    count("iot-holdoff", "MAC entry's creation time. Time must be greater than this value for an entry to be created (0 - 10080 mins, default = 5 mins).", 0, 10080, 5),
    count("iot-mac-idle", "MAC entry's idle time. MAC entry is removed after this value (0 - 10080 mins, default = 1440 mins).", 0, 10080, 1440),
    count("nac-periodic-interval", "Periodic time interval to run NAC engine (5 - 180 sec, default = 60).", 5, 180, 60),
    count("dynamic-periodic-interval", "Periodic time interval to run Dynamic port policy engine (5 - 180 sec, default = 60).", 5, 180, 60),
    choice("tunnel-mode", "Compatible/strict tunnel mode.", [{ keyword: "compatible", description: "Least restrictive. Supports the widest variety of hardware and software versions." },{ keyword: "moderate", description: "Moderate level of security. Supports recent generations of hardware and latest software versions." },{ keyword: "strict", description: "Highest level of security. Supports only the latest generation of hardware and latest software version." }], "compatible"),
    count("caputp-echo-interval", "Echo interval for the caputp echo requests from swtp.", 8, 600, 30),
    count("caputp-max-retransmit", "Maximum retransmission count for the caputp tunnel packets.", 0, 64, 5),
  ],
};

export const SWITCH_CONTROLLER_TRAFFIC_POLICY: FortiTableSpec = {
  path: ["switch-controller", "traffic-policy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.27,
  help: "switch-controller traffic-policy",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("description", "Description of the traffic policy."), quoted: true },
    enable("policer-status", "Enable/disable policer config on the traffic policy.", true),
    count("guaranteed-bandwidth", "Guaranteed bandwidth in kbps (max value = 524287000).", 0, 524287000, 10000),
    count("guaranteed-burst", "Guaranteed burst size in bytes (max value = 4294967295).", 0, 4294967295, 45000),
    count("maximum-burst", "Maximum burst size in bytes (max value = 4294967295).", 0, 4294967295, 67500),
    { ...choice('type', 'Policy type.', [{ keyword: 'ingress', description: 'Ingress.' }], 'ingress'), hidden: true },
    { ...text("cos-queue", "COS queue(0 - 7), or unset to disable."), quoted: true },
  ],
};

export const SWITCH_CONTROLLER_TRAFFIC_SNIFFER: FortiTableSpec = {
  path: ["switch-controller", "traffic-sniffer"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.28,
  help: "switch-controller traffic-sniffer",
  attributes: [
    choice("mode", "Configure traffic sniffer mode.", [{ keyword: "erspan-auto", description: "Mirror traffic using a GRE tunnel." },{ keyword: "rspan", description: "Mirror traffic on a layer2 VLAN." },{ keyword: "none", description: "Disable traffic mirroring (sniffer)." }], "erspan-auto"),
    { ...text("erspan-ip", "Configure ERSPAN collector IP address."), quoted: true, defaultValue: ["0.0.0.0"] },
  ],
};

export const SWITCH_CONTROLLER_VIRTUAL_PORT_POOL: FortiTableSpec = {
  path: ["switch-controller", "virtual-port-pool"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.29,
  help: "switch-controller virtual-port-pool",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("description", "Virtual switch pool description."), quoted: true },
  ],
};

export const WIRELESS_CONTROLLER_ACCESS_CONTROL_LIST: FortiTableSpec = {
  path: ["wireless-controller", "access-control-list"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.30,
  help: "wireless-controller access-control-list",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Description."), quoted: true },
  ],
};

export const WIRELESS_CONTROLLER_AP_STATUS: FortiTableSpec = {
  path: ["wireless-controller", "ap-status"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.31,
  help: "wireless-controller ap-status",
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("bssid", "Access Point's (AP's) BSSID."), quoted: true, defaultValue: ["00:00:00:00:00:00"] },
    { ...text("ssid", "Access Point's (AP's) SSID."), quoted: true },
    choice("status", "Access Point's (AP's) status: rogue, accepted, or suppressed.", [{ keyword: "rogue", description: "Rogue AP." },{ keyword: "accepted", description: "Accepted AP." },{ keyword: "suppressed", description: "Suppressed AP." }], "rogue"),
  ],
  onCommit(object) {
    if ((object.effective('bssid')[0] ?? '') === '00:00:00:00:00:00') return 'Invalid bssid value\nobject set operator error, -33 discard the setting\n@end -33';
    return undefined;
  },
};

export const WIRELESS_CONTROLLER_APCFG_PROFILE: FortiTableSpec = {
  path: ["wireless-controller", "apcfg-profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.32,
  help: "wireless-controller apcfg-profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    choice("ap-family", "FortiAP family type (default = fap).", [{ keyword: "fap", description: "FortiAP Family." },{ keyword: "fap-u", description: "FortiAP-U Family." },{ keyword: "fap-c", description: "FortiAP-C Family." }], "fap"),
    { ...text("comment", "Comment."), quoted: true },
    choice("ac-type", "Validation controller type (default = default).", [{ keyword: "default", description: "This controller is the one and only controller that the AP could join after applying AP local configuration." },{ keyword: "specify", description: "Specified controller is the one and only controller that the AP could join after applying AP local configuration." },{ keyword: "apcfg", description: "Any controller defined by AP local configuration after applying AP local configuration." }], "default"),
    count("ac-timer", "Maximum waiting time for the AP to join the validation controller after applying AP local configuration (3 - 30 min, default = 10).", 3, 30, 10),
  ],
};

export const WIRELESS_CONTROLLER_ARRP_PROFILE: FortiTableSpec = {
  path: ["wireless-controller", "arrp-profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.33,
  help: "wireless-controller arrp-profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    count("selection-period", "Period in seconds to measure average channel load, noise floor, spectral RSSI (default = 3600).", 0, 65535, 3600),
    count("monitor-period", "Period in seconds to measure average transmit retries and receive errors (default = 300).", 0, 65535, 300),
    count("weight-managed-ap", "Weight in DARRP channel score calculation for managed APs (0 - 2000, default = 50).", 0, 2000, 50),
    count("weight-rogue-ap", "Weight in DARRP channel score calculation for rogue APs (0 - 2000, default = 10).", 0, 2000, 10),
    count("weight-noise-floor", "Weight in DARRP channel score calculation for noise floor (0 - 2000, default = 40).", 0, 2000, 40),
    count("weight-channel-load", "Weight in DARRP channel score calculation for channel load (0 - 2000, default = 20).", 0, 2000, 20),
    count("weight-spectral-rssi", "Weight in DARRP channel score calculation for spectral RSSI (0 - 2000, default = 40).", 0, 2000, 40),
    count("weight-weather-channel", "Weight in DARRP channel score calculation for weather channel (0 - 2000, default = 1000).", 0, 2000, 0),
    count("weight-dfs-channel", "Weight in DARRP channel score calculation for DFS channel (0 - 2000, default = 500).", 0, 2000, 0),
    count("threshold-ap", "Threshold to reject channel in DARRP channel selection phase 1 due to surrounding APs (0 - 500, default = 250).", 0, 500, 250),
    { ...text("threshold-noise-floor", "Threshold in dBm to reject channel in DARRP channel selection phase 1 due to noise floor (-95 to -20, default = -85)."), quoted: true, defaultValue: ["-85"] },
    count("threshold-channel-load", "Threshold in percentage to reject channel in DARRP channel selection phase 1 due to channel load (0 - 100, default = 60).", 0, 100, 60),
    { ...text("threshold-spectral-rssi", "Threshold in dBm to reject channel in DARRP channel selection phase 1 due to spectral RSSI (-95 to -20, default = -65)."), quoted: true, defaultValue: ["-65"] },
    count("threshold-tx-retries", "Threshold in percentage for transmit retries to trigger channel reselection in DARRP monitor stage (0 - 1000, default = 300).", 0, 1000, 300),
    count("threshold-rx-errors", "Threshold in percentage for receive errors to trigger channel reselection in DARRP monitor stage (0 - 100, default = 50).", 0, 100, 50),
    enable("include-weather-channel", "Enable/disable use of weather channel in DARRP channel selection phase 1 (default = disable).", true),
    enable("include-dfs-channel", "Enable/disable use of DFS channel in DARRP channel selection phase 1 (default = disable).", true),
    enable("override-darrp-optimize", "Enable to override setting darrp-optimize and darrp-optimize-schedules (default = disable)."),
  ],
};

export const WIRELESS_CONTROLLER_BLE_PROFILE: FortiTableSpec = {
  path: ["wireless-controller", "ble-profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.34,
  help: "wireless-controller ble-profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    multiChoice("advertising", "Advertising type.", [["ibeacon", "iBeacon advertising."],["eddystone-uid", "Eddystone UID advertising."],["eddystone-url", "Eddystone URL advertising."]], []),
    { ...text("ibeacon-uuid", "Universally Unique Identifier (UUID; automatically assigned but can be manually reset)."), quoted: true, defaultValue: ["005ea414-cbd1-11e5-9956-625662870761"] },
    count("major-id", "Major ID.", 0, 65535, 1000),
    count("minor-id", "Minor ID.", 0, 65535, 2000),
    { ...text("eddystone-namespace", "Eddystone namespace ID."), quoted: true, defaultValue: ["0102030405"] },
    { ...text("eddystone-instance", "Eddystone instance ID."), quoted: true, defaultValue: ["abcdef"] },
    { ...text("eddystone-url", "Eddystone URL."), quoted: true, defaultValue: ["http://www.fortinet.com"] },
    choice("txpower", "Transmit power level (default = 0).", [{ keyword: "0", description: "Transmit power level 0 (-21 dBm)" },{ keyword: "1", description: "Transmit power level 1 (-18 dBm)" },{ keyword: "2", description: "Transmit power level 2 (-15 dBm)" },{ keyword: "3", description: "Transmit power level 3 (-12 dBm)" },{ keyword: "4", description: "Transmit power level 4 (-9 dBm)" },{ keyword: "5", description: "Transmit power level 5 (-6 dBm)" },{ keyword: "6", description: "Transmit power level 6 (-3 dBm)" },{ keyword: "7", description: "Transmit power level 7 (0 dBm)" },{ keyword: "8", description: "Transmit power level 8 (1 dBm)" },{ keyword: "9", description: "Transmit power level 9 (2 dBm)" },{ keyword: "10", description: "Transmit power level 10 (3 dBm)" },{ keyword: "11", description: "Transmit power level 11 (4 dBm)" },{ keyword: "12", description: "Transmit power level 12 (5 dBm)" }], "0"),
    count("beacon-interval", "Beacon interval (default = 100 msec).", 40, 3500, 100),
    enable("ble-scanning", "Enable/disable Bluetooth Low Energy (BLE) scanning."),
    choice("scan-type", "Scan Type (default = active).", [{ keyword: "active", description: "Active BLE scanning." },{ keyword: "passive", description: "Passive BLE scanning." }], "active"),
    { ...text("scan-threshold", "Minimum signal level/threshold in dBm required for the AP to report detected BLE device (-95 to -20, default = -90)."), quoted: true, defaultValue: ["-90"] },
  ],
};

export const WIRELESS_CONTROLLER_BONJOUR_PROFILE: FortiTableSpec = {
  path: ["wireless-controller", "bonjour-profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.35,
  help: "wireless-controller bonjour-profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    enable("micro-location", "Enable/disable Micro location for Bonjour profile (default = disable)."),
  ],
};

export const WIRELESS_CONTROLLER_GLOBAL: FortiTableSpec = {
  path: ["wireless-controller", "global"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.36,
  help: "wireless-controller global",
  attributes: [
    { ...text("name", "Name of the wireless controller."), quoted: true },
    { ...text("location", "Description of the location of the wireless controller."), quoted: true },
    { ...text("acd-process-count", "Configure the number cw_acd daemons for multi-core CPU support (default = 0)."), quoted: true, defaultValue: ["0"] },
    { ...text("wpad-process-count", "Wpad daemon process count for multi-core CPU support."), quoted: true, defaultValue: ["0"] },
    enable("image-download", "Enable/disable WTP image download at join time.", true),
    enable("rolling-wtp-upgrade", "Enable/disable rolling WTP upgrade (default = disable)."),
    { ...text("rolling-wtp-upgrade-threshold", "Minimum signal level/threshold in dBm required for the managed WTP to be included in rolling WTP upgrade (-95 to -20, default = -80)."), quoted: true, defaultValue: ["-80"] },
    count("max-retransmit", "Maximum number of tunnel packet retransmissions (0 - 64, default = 3).", 0, 64, 3),
    multiChoice("control-message-offload", "Configure CAPWAP control message data channel offload.", [["ebp-frame", "Ekahau blink protocol (EBP) frames."],["aeroscout-tag", "AeroScout tag."],["ap-list", "Rogue AP list."],["sta-list", "Rogue STA list."],["sta-cap-list", "STA capability list."],["stats", "WTP, radio, VAP, and STA statistics."],["aeroscout-mu", "AeroScout Mobile Unit (MU) report."],["sta-health", "STA health log."],["spectral-analysis", "Spectral analysis report."]], ["ebp-frame", "aeroscout-tag", "ap-list", "sta-list", "sta-cap-list", "stats", "aeroscout-mu", "sta-health", "spectral-analysis"]),
    enable("data-ethernet-II", "Configure the wireless controller to use Ethernet II or 802.3 frames with 802.3 data tunnel mode (default = enable).", true),
    enable("link-aggregation", "Enable/disable calculating the CAPWAP transmit hash to load balance sessions to link aggregation nodes (default = disable)."),
    count("mesh-eth-type", "Mesh Ethernet identifier included in backhaul packets (0 - 65535, default = 8755).", 0, 65535, 8755),
    count("fiapp-eth-type", "Ethernet type for Fortinet Inter-Access Point Protocol (IAPP), or IEEE 802.11f, packets (0 - 65535, default = 5252).", 0, 65535, 5252),
    { ...text("discovery-mc-addr", "Multicast IP address for AP discovery (default = 244.0.1.140)."), quoted: true, defaultValue: ["224.0.1.140"] },
    count("max-clients", "Maximum number of clients that can connect simultaneously (default = 0, meaning no limitation).", 0, 4294967295, 0),
    count("rogue-scan-mac-adjacency", "Maximum numerical difference between an AP's Ethernet and wireless MAC values to match for rogue detection (0 - 31, default = 7).", 0, 31, 7),
    { ...text("ipsec-base-ip", "Base IP address for IPsec VPN tunnels between the access points and the wireless controller (default = 169.254.0.1)."), quoted: true, defaultValue: ["169.254.0.1"] },
    enable("wtp-share", "Enable/disable sharing of WTPs between VDOMs."),
    choice("tunnel-mode", "Compatible/strict tunnel mode.", [{ keyword: "compatible", description: "Allow for backward compatible ciphers(3DES+SHA1+Strong list)." },{ keyword: "strict", description: "Follow system level strong-crypto ciphers." }], "compatible"),
    count("nac-interval", "Interval in seconds between two WiFi network access control (NAC) checks (10 - 600, default = 120).", 10, 600, 120),
    enable("ap-log-server", "Enable/disable configuring FortiGate to redirect wireless event log messages or FortiAPs to send UTM log messages to a syslog server (default = disable)."),
    count("max-sta-cap", "Maximum number of station cap stored on the controller (default = 0).", 0, 4294967295, 0),
    count("max-sta-cap-wtp", "Maximum number of station cap's wtp info stored on the controller (1 - 16, default = 8).", 1, 8, 8),
    count("max-rogue-ap", "Maximum number of rogue APs stored on the controller (default = 0).", 0, 4294967295, 0),
    count("max-rogue-ap-wtp", "Maximum number of rogue AP's wtp info stored on the controller (1 - 16, default = 16).", 1, 16, 16),
    count("max-rogue-sta", "Maximum number of rogue stations stored on the controller (default = 0).", 0, 4294967295, 0),
    count("max-wids-entry", "Maximum number of wids entries stored on the controller (default = 0).", 0, 4294967295, 0),
    count("max-ble-device", "Maximum number of BLE devices stored on the controller (default = 0).", 0, 4294967295, 0),
  ],
};

export const WIRELESS_CONTROLLER_INTER_CONTROLLER: FortiTableSpec = {
  path: ["wireless-controller", "inter-controller"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.37,
  help: "wireless-controller inter-controller",
  attributes: [
    choice("inter-controller-mode", "Configure inter-controller mode (disable, l2-roaming, 1+1, default = disable).", [{ keyword: "disable", description: "Disable inter-controller mode." },{ keyword: "l2-roaming", description: "Enable layer 2 roaming support between inter-controllers." },{ keyword: "1+1", description: "Enable 1+1 fast failover mode." }], "disable"),
    enable("l3-roaming", "Enable/disable layer 3 roaming (default = disable)."),
    { ...text("inter-controller-key", "Secret key for inter-controller communications."), quoted: true, defaultValue: ["ENC ZmlsZZn2w3be/mZLqfwOHw5UwBLtk9b92nHMkmAPjff0gGTc6T2ZAx9Gd9/+/op/MDAvixueGH6caXt2KS1RTyiLbp9GNitEQA9v1AQ4vlOjFSm96zLRti3u7yqpOlWoUmIHUOMDYg3ykU7CZQOplihrTha45OpKE9+hpFYkXhrxYMilhOCRJNwdu1qQ3bj/ARVp1FlmMjY3dkVA"] },
    choice("inter-controller-pri", "Configure inter-controller's priority (primary or secondary, default = primary).", [{ keyword: "primary", description: "Primary fast failover mode." },{ keyword: "secondary", description: "Secondary fast failover mode." }], "primary"),
    count("fast-failover-max", "Maximum number of retransmissions for fast failover HA messages between peer wireless controllers (3 - 64, default = 10).", 3, 64, 10),
    count("fast-failover-wait", "Minimum wait time before an AP transitions from secondary controller to primary controller (10 - 86400 sec, default = 10).", 10, 86400, 10),
  ],
};

export const WIRELESS_CONTROLLER_LOG: FortiTableSpec = {
  path: ["wireless-controller", "log"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.38,
  help: "wireless-controller log",
  attributes: [
    enable("status", "Enable/disable wireless event logging.", true),
    choice("addrgrp-log", "Lowest severity level to log address group message.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "notification"),
    choice("ble-log", "Lowest severity level to log BLE detection message.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "notification"),
    choice("clb-log", "Lowest severity level to log client load balancing message.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "notification"),
    choice("dhcp-starv-log", "Lowest severity level to log DHCP starvation event message.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "notification"),
    choice("led-sched-log", "Lowest severity level to log LED schedule event message.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "notification"),
    choice("radio-event-log", "Lowest severity level to log radio event message.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "notification"),
    choice("rogue-event-log", "Lowest severity level to log rogue AP event message.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "notification"),
    choice("sta-event-log", "Lowest severity level to log station event message.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "notification"),
    choice("sta-locate-log", "Lowest severity level to log station locate message.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "notification"),
    choice("wids-log", "Lowest severity level to log WIDS message.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "notification"),
    choice("wtp-event-log", "Lowest severity level to log WTP event message.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "notification"),
    choice("wtp-fips-event-log", "Lowest severity level to log FAP fips event message.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "notification"),
  ],
};

export const WIRELESS_CONTROLLER_MPSK_PROFILE: FortiTableSpec = {
  path: ["wireless-controller", "mpsk-profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.39,
  help: "wireless-controller mpsk-profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    count("mpsk-concurrent-clients", "Maximum number of concurrent clients that connect using the same passphrase in multiple PSK authentication (0 - 65535, default = 0, meaning no limitation).", 0, 65535, 0),
    enable("mpsk-external-server-auth", "Enable/Disable MPSK external server authentication (default = disable)."),
    choice("mpsk-type", "Select the security type of keys for this profile.", [{ keyword: "wpa2-personal", description: "WPA2 personal." },{ keyword: "wpa3-sae", description: "WPA3 SAE." },{ keyword: "wpa3-sae-transition", description: "WPA3 SAE transition." }], "wpa2-personal"),
  ],
  onCommit(object) {
    if (object.effective('mpsk-group').length === 0) return 'At least one MPSK group should be configured.\nobject set operator error, -651 discard the setting\n@end -651';
    return undefined;
  },
};

export const WIRELESS_CONTROLLER_NAC_PROFILE: FortiTableSpec = {
  path: ["wireless-controller", "nac-profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.40,
  help: "wireless-controller nac-profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    { ...text("onboarding-vlan", "VLAN interface name."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective('onboarding-vlan')[0] ?? '') === '') return 'onboarding-vlan must be configured.\nobject set operator error, -651 discard the setting\n@end -651';
    return undefined;
  },
};

export const WIRELESS_CONTROLLER_QOS_PROFILE: FortiTableSpec = {
  path: ["wireless-controller", "qos-profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.41,
  help: "wireless-controller qos-profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    count("uplink", "Maximum uplink bandwidth for Virtual Access Points (VAPs) (0 - 2097152 Kbps, default = 0, 0 means no limit).", 0, 2097152, 0),
    count("downlink", "Maximum downlink bandwidth for Virtual Access Points (VAPs) (0 - 2097152 Kbps, default = 0, 0 means no limit).", 0, 2097152, 0),
    count("uplink-sta", "Maximum uplink bandwidth for clients (0 - 2097152 Kbps, default = 0, 0 means no limit).", 0, 2097152, 0),
    count("downlink-sta", "Maximum downlink bandwidth for clients (0 - 2097152 Kbps, default = 0, 0 means no limit).", 0, 2097152, 0),
    enable("burst", "Enable/disable client rate burst."),
    enable("wmm", "Enable/disable WiFi multi-media (WMM) control.", true),
    enable("wmm-uapsd", "Enable/disable WMM Unscheduled Automatic Power Save Delivery (U-APSD) power save mode.", true),
    enable("call-admission-control", "Enable/disable WMM call admission control."),
    enable("dscp-wmm-mapping", "Enable/disable Differentiated Services Code Point (DSCP) mapping."),
    enable("wmm-dscp-marking", "Enable/disable WMM Differentiated Services Code Point (DSCP) marking."),
  ],
};

export const WIRELESS_CONTROLLER_REGION: FortiTableSpec = {
  path: ["wireless-controller", "region"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.42,
  help: "wireless-controller region",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comments", "Comments."), quoted: true },
    enable("grayscale", "Region image grayscale."),
    count("opacity", "Region image opacity (0 - 100).", 0, 100, 100),
  ],
};

export const WIRELESS_CONTROLLER_SETTING: FortiTableSpec = {
  path: ["wireless-controller", "setting"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.43,
  help: "wireless-controller setting",
  attributes: [
    { ...text("account-id", "FortiCloud customer account ID."), quoted: true },
    choice("country", "Country or region in which the FortiGate is located. The country determines the 802.11 bands and channels that are available.", [{ keyword: "AF", description: "AFGHANISTAN" },{ keyword: "AL", description: "ALBANIA" },{ keyword: "DZ", description: "ALGERIA" },{ keyword: "AS", description: "AMERICAN SAMOA" },{ keyword: "AO", description: "ANGOLA" },{ keyword: "AR", description: "ARGENTINA" },{ keyword: "AM", description: "ARMENIA" },{ keyword: "AU", description: "AUSTRALIA" },{ keyword: "AT", description: "AUSTRIA" },{ keyword: "AZ", description: "AZERBAIJAN" },{ keyword: "BS", description: "BAHAMAS" },{ keyword: "BH", description: "BAHRAIN" },{ keyword: "BD", description: "BANGLADESH" },{ keyword: "BB", description: "BARBADOS" },{ keyword: "BY", description: "BELARUS" },{ keyword: "BE", description: "BELGIUM" },{ keyword: "BZ", description: "BELIZE" },{ keyword: "BJ", description: "BENIN" },{ keyword: "BM", description: "BERMUDA" },{ keyword: "BT", description: "BHUTAN" },{ keyword: "BO", description: "BOLIVIA" },{ keyword: "BA", description: "BOSNIA AND HERZEGOVINA" },{ keyword: "BW", description: "BOTSWANA" },{ keyword: "BR", description: "BRAZIL" },{ keyword: "BN", description: "BRUNEI DARUSSALAM" },{ keyword: "BG", description: "BULGARIA" },{ keyword: "BF", description: "BURKINA-FASO" },{ keyword: "KH", description: "CAMBODIA" },{ keyword: "CM", description: "CAMEROON" },{ keyword: "KY", description: "CAYMAN ISLANDS" },{ keyword: "CF", description: "CENTRAL AFRICA REPUBLIC" },{ keyword: "TD", description: "CHAD  " },{ keyword: "CL", description: "CHILE" },{ keyword: "CN", description: "CHINA" },{ keyword: "CX", description: "CHRISTMAS ISLAND" },{ keyword: "CO", description: "COLOMBIA" },{ keyword: "CG", description: "CONGO REPUBLIC" },{ keyword: "CD", description: "DEMOCRATIC REPUBLIC OF CONGO" },{ keyword: "CR", description: "COSTA RICA" },{ keyword: "HR", description: "CROATIA" },{ keyword: "CY", description: "CYPRUS" },{ keyword: "CZ", description: "CZECH REPUBLIC" },{ keyword: "DK", description: "DENMARK" },{ keyword: "DJ", description: "DJIBOUTI" },{ keyword: "DM", description: "DOMINICA" },{ keyword: "DO", description: "DOMINICAN REPUBLIC" },{ keyword: "EC", description: "ECUADOR" },{ keyword: "EG", description: "EGYPT" },{ keyword: "SV", description: "EL SALVADOR" },{ keyword: "ET", description: "ETHIOPIA" },{ keyword: "EE", description: "ESTONIA" },{ keyword: "GF", description: "FRENCH GUIANA" },{ keyword: "PF", description: "FRENCH POLYNESIA" },{ keyword: "FO", description: "FAEROE ISLANDS" },{ keyword: "FJ", description: "FIJI" },{ keyword: "FI", description: "FINLAND" },{ keyword: "FR", description: "FRANCE" },{ keyword: "GA", description: "GABON" },{ keyword: "GE", description: "GEORGIA" },{ keyword: "GM", description: "GAMBIA" },{ keyword: "DE", description: "GERMANY" },{ keyword: "GH", description: "GHANA" },{ keyword: "GI", description: "GIBRALTAR" },{ keyword: "GR", description: "GREECE" },{ keyword: "GL", description: "GREENLAND" },{ keyword: "GD", description: "GRENADA" },{ keyword: "GP", description: "GUADELOUPE" },{ keyword: "GU", description: "GUAM" },{ keyword: "GT", description: "GUATEMALA" },{ keyword: "GY", description: "GUYANA" },{ keyword: "HT", description: "HAITI" },{ keyword: "HN", description: "HONDURAS" },{ keyword: "HK", description: "HONG KONG" },{ keyword: "HU", description: "HUNGARY" },{ keyword: "IS", description: "ICELAND" },{ keyword: "IN", description: "INDIA" },{ keyword: "ID", description: "INDONESIA" },{ keyword: "IQ", description: "IRAQ" },{ keyword: "IE", description: "IRELAND" },{ keyword: "IM", description: "ISLE OF MAN" },{ keyword: "IL", description: "ISRAEL" },{ keyword: "IT", description: "ITALY" },{ keyword: "CI", description: "COTE_D_IVOIRE" },{ keyword: "JM", description: "JAMAICA" },{ keyword: "JO", description: "JORDAN" },{ keyword: "KZ", description: "KAZAKHSTAN" },{ keyword: "KE", description: "KENYA" },{ keyword: "KR", description: "KOREA REPUBLIC" },{ keyword: "KW", description: "KUWAIT" },{ keyword: "LA", description: "LAOS" },{ keyword: "LV", description: "LATVIA" },{ keyword: "LB", description: "LEBANON" },{ keyword: "LS", description: "LESOTHO" },{ keyword: "LR", description: "LIBERIA" },{ keyword: "LY", description: "LIBYA" },{ keyword: "LI", description: "LIECHTENSTEIN" },{ keyword: "LT", description: "LITHUANIA" },{ keyword: "LU", description: "LUXEMBOURG" },{ keyword: "MO", description: "MACAU SAR" },{ keyword: "MK", description: "MACEDONIA, FYRO" },{ keyword: "MG", description: "MADAGASCAR" },{ keyword: "MW", description: "MALAWI" },{ keyword: "MY", description: "MALAYSIA" },{ keyword: "MV", description: "MALDIVES" },{ keyword: "ML", description: "MALI" },{ keyword: "MT", description: "MALTA" },{ keyword: "MH", description: "MARSHALL ISLANDS" },{ keyword: "MQ", description: "MARTINIQUE" },{ keyword: "MR", description: "MAURITANIA" },{ keyword: "MU", description: "MAURITIUS" },{ keyword: "YT", description: "MAYOTTE" },{ keyword: "MX", description: "MEXICO" },{ keyword: "FM", description: "MICRONESIA" },{ keyword: "MD", description: "REPUBLIC OF MOLDOVA" },{ keyword: "MC", description: "MONACO" },{ keyword: "MN", description: "MONGOLIA" },{ keyword: "MA", description: "MOROCCO" },{ keyword: "MZ", description: "MOZAMBIQUE" },{ keyword: "MM", description: "MYANMAR" },{ keyword: "NA", description: "NAMIBIA" },{ keyword: "NP", description: "NEPAL" },{ keyword: "NL", description: "NETHERLANDS" },{ keyword: "AN", description: "NETHERLANDS ANTILLES" },{ keyword: "AW", description: "ARUBA" },{ keyword: "NZ", description: "NEW ZEALAND" },{ keyword: "NI", description: "NICARAGUA" },{ keyword: "NE", description: "NIGER" },{ keyword: "NG", description: "NIGERIA" },{ keyword: "NO", description: "NORWAY" },{ keyword: "MP", description: "NORTHERN MARIANA ISLANDS" },{ keyword: "OM", description: "OMAN" },{ keyword: "PK", description: "PAKISTAN" },{ keyword: "PW", description: "PALAU" },{ keyword: "PA", description: "PANAMA" },{ keyword: "PG", description: "PAPUA NEW GUINEA" },{ keyword: "PY", description: "PARAGUAY" },{ keyword: "PE", description: "PERU" },{ keyword: "PH", description: "PHILIPPINES" },{ keyword: "PL", description: "POLAND" },{ keyword: "PT", description: "PORTUGAL" },{ keyword: "PR", description: "PUERTO RICO" },{ keyword: "QA", description: "QATAR" },{ keyword: "RE", description: "REUNION" },{ keyword: "RO", description: "ROMANIA" },{ keyword: "RU", description: "RUSSIA" },{ keyword: "RW", description: "RWANDA" },{ keyword: "BL", description: "SAINT BARTHELEMY" },{ keyword: "KN", description: "SAINT KITTS AND NEVIS" },{ keyword: "LC", description: "SAINT LUCIA" },{ keyword: "MF", description: "SAINT MARTIN" },{ keyword: "PM", description: "SAINT PIERRE AND MIQUELON" },{ keyword: "VC", description: "SAINT VINCENT AND GRENADIENS" },{ keyword: "SA", description: "SAUDI ARABIA" },{ keyword: "SN", description: "SENEGAL" },{ keyword: "RS", description: "REPUBLIC OF SERBIA" },{ keyword: "ME", description: "MONTENEGRO" },{ keyword: "SL", description: "SIERRA LEONE" },{ keyword: "SG", description: "SINGAPORE" },{ keyword: "SK", description: "SLOVAKIA" },{ keyword: "SI", description: "SLOVENIA" },{ keyword: "SO", description: "SOMALIA" },{ keyword: "ZA", description: "SOUTH AFRICA" },{ keyword: "ES", description: "SPAIN" },{ keyword: "LK", description: "SRI LANKA" },{ keyword: "SR", description: "SURINAME" },{ keyword: "SZ", description: "SWAZILAND" },{ keyword: "SE", description: "SWEDEN" },{ keyword: "CH", description: "SWITZERLAND" },{ keyword: "TW", description: "TAIWAN" },{ keyword: "TZ", description: "TANZANIA" },{ keyword: "TH", description: "THAILAND" },{ keyword: "TG", description: "TOGO" },{ keyword: "TT", description: "TRINIDAD AND TOBAGO" },{ keyword: "TN", description: "TUNISIA" },{ keyword: "TR", description: "TURKEY" },{ keyword: "TM", description: "TURKMENISTAN" },{ keyword: "AE", description: "UNITED ARAB EMIRATES" },{ keyword: "TC", description: "TURKS AND CAICOS" },{ keyword: "UG", description: "UGANDA" },{ keyword: "UA", description: "UKRAINE" },{ keyword: "GB", description: "UNITED KINGDOM" },{ keyword: "US", description: "UNITED STATES2" },{ keyword: "PS", description: "UNITED STATES (PUBLIC SAFETY)" },{ keyword: "UY", description: "URUGUAY" },{ keyword: "UZ", description: "UZBEKISTAN" },{ keyword: "VU", description: "VANUATU" },{ keyword: "VE", description: "VENEZUELA" },{ keyword: "VN", description: "VIET NAM" },{ keyword: "VI", description: "VIRGIN ISLANDS" },{ keyword: "WF", description: "WALLIS AND FUTUNA" },{ keyword: "YE", description: "YEMEN" },{ keyword: "ZM", description: "ZAMBIA" },{ keyword: "ZW", description: "ZIMBABWE" },{ keyword: "JP", description: "JAPAN14" },{ keyword: "CA", description: "CANADA2" }], "US"),
    enable("duplicate-ssid", "Enable/disable allowing Virtual Access Points (VAPs) to use the same SSID name in the same VDOM."),
    enable("fapc-compatibility", "Enable/disable FAP-C series compatibility."),
    enable("wfa-compatibility", "Enable/disable WFA compatibility."),
    enable("phishing-ssid-detect", "Enable/disable phishing SSID detection.", true),
    choice("fake-ssid-action", "Actions taken for detected fake SSID.", [{ keyword: "log", description: "Write logs for detected fake SSID." },{ keyword: "suppress", description: "Suppress detected fake SSID." }], "log"),
    count("device-weight", "Upper limit of confidence of device for identification (0 - 255, default = 1, 0 = disable).", 0, 255, 1),
    count("device-holdoff", "Lower limit of creation time of device for identification in minutes (0 - 60, default = 5).", 0, 60, 5),
    count("device-idle", "Upper limit of idle time of device for identification in minutes (0 - 14400, default = 1440).", 0, 14400, 1440),
    enable("firmware-provision-on-authorization", "Enable/disable automatic provisioning of latest firmware on authorization."),
    enable("rolling-wtp-upgrade", "Enable/disable rolling WTP upgrade (default = disable)."),
    count("darrp-optimize", "Time for running Distributed Automatic Radio Resource Provisioning (DARRP) optimizations (0 - 86400 sec, default = 86400, 0 = disable).", 0, 86400, 86400),
    { ...text("darrp-optimize-schedules", "Firewall schedules for DARRP running time. DARRP will run periodically based on darrp-optimize within the schedules. Separate multiple schedule names with a space."), quoted: true, multiValue: true, defaultValue: [] },
  ],
};

export const WIRELESS_CONTROLLER_SNMP: FortiTableSpec = {
  path: ["wireless-controller", "snmp"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.44,
  help: "wireless-controller snmp",
  attributes: [
    { ...text("engine-id", "AC SNMP engineID string (maximum 24 characters)."), quoted: true },
    { ...text("contact-info", "Contact Information."), quoted: true },
    count("trap-high-cpu-threshold", "CPU usage when trap is sent.", 10, 100, 80),
    count("trap-high-mem-threshold", "Memory usage when trap is sent.", 10, 100, 80),
  ],
};

export const WIRELESS_CONTROLLER_SSID_POLICY: FortiTableSpec = {
  path: ["wireless-controller", "ssid-policy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.45,
  help: "wireless-controller ssid-policy",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("description", "Description."), quoted: true },
    { ...text("vlan", "VLAN interface name."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective('vlan')[0] ?? '') === '') return 'vlan must be configured.\nobject set operator error, -651 discard the setting\n@end -651';
    return undefined;
  },
};

export const WIRELESS_CONTROLLER_SYSLOG_PROFILE: FortiTableSpec = {
  path: ["wireless-controller", "syslog-profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.46,
  help: "wireless-controller syslog-profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    enable("server-status", "Enable/disable FortiAP units to send log messages to a syslog server (default = enable).", true),
    choice("server-addr-type", "Syslog server address type (default = ip).", [{ keyword: "fqdn", description: "Fully Qualified Domain Name address." },{ keyword: "ip", description: "IPv4 address." }], "ip"),
    { ...text("server-ip", "IP address of syslog server that FortiAP units send log messages to."), quoted: true, defaultValue: ["0.0.0.0"] },
    count("server-port", "Port number of syslog server that FortiAP units send log messages to (default = 514).", 0, 65535, 514),
    choice("server-type", "Configure syslog server type (default = standard).", [{ keyword: "standard", description: "Standard syslog server hosted on an server endpoint." },{ keyword: "fortianalyzer", description: "Syslog server hosted on a FortiAnalyzer device." }], "standard"),
    choice("log-level", "Lowest level of log messages that FortiAP units send to this server (default = information).", [{ keyword: "emergency", description: "Level 0" },{ keyword: "alert", description: "Level 1" },{ keyword: "critical", description: "Level 2" },{ keyword: "error", description: "Level 3" },{ keyword: "warning", description: "Level 4" },{ keyword: "notification", description: "Level 5" },{ keyword: "information", description: "Level 6" },{ keyword: "debugging", description: "Level 7" }], "information"),
  ],
};

export const WIRELESS_CONTROLLER_TIMERS: FortiTableSpec = {
  path: ["wireless-controller", "timers"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.47,
  help: "wireless-controller timers",
  attributes: [
    count("echo-interval", "Time between echo requests sent by the managed WTP, AP, or FortiAP (1 - 255 sec, default = 30).", 1, 255, 30),
    count("nat-session-keep-alive", "Maximal time in seconds between control requests sent by the managed WTP, AP, or FortiAP (0 - 255 sec, default = 0).", 0, 255, 0),
    count("discovery-interval", "Time between discovery requests (2 - 180 sec, default = 5).", 2, 180, 5),
    count("client-idle-timeout", "Time after which a client is considered idle and times out (20 - 3600 sec, default = 300, 0 for no timeout).", 20, 3600, 300),
    count("client-idle-rehome-timeout", "Time after which a client is considered idle and disconnected from the home controller (2 - 3600 sec, default = 20, 0 for no timeout).", 2, 3600, 20),
    count("auth-timeout", "Time after which a client is considered failed in RADIUS authentication and times out (5 - 30 sec, default = 5).", 5, 30, 5),
    count("rogue-ap-log", "Time between logging rogue AP messages if periodic rogue AP logging is configured (0 - 1440 min, default = 0).", 0, 1440, 0),
    count("fake-ap-log", "Time between recording logs about fake APs if periodic fake AP logging is configured (0 - 1440 min, default = 1).", 1, 1440, 1),
    count("sta-cap-cleanup", "Time period in minutes to keep station capability data after it is gone (default = 0).", 0, 4294967295, 0),
    count("rogue-ap-cleanup", "Time period in minutes to keep rogue AP after it is gone (default = 0).", 0, 4294967295, 0),
    count("rogue-sta-cleanup", "Time period in minutes to keep rogue station after it is gone (default = 0).", 0, 4294967295, 0),
    count("wids-entry-cleanup", "Time period in minutes to keep wids entry after it is gone (default = 0).", 0, 4294967295, 0),
    count("ble-device-cleanup", "Time period in minutes to keep BLE device after it is gone (default = 60).", 0, 4294967295, 60),
    count("sta-stats-interval", "Time between running client (station) reports (1 - 255 sec, default = 10).", 1, 255, 10),
    count("vap-stats-interval", "Time between running Virtual Access Point (VAP) reports (1 - 255 sec, default = 15).", 1, 255, 15),
    count("radio-stats-interval", "Time between running radio reports (1 - 255 sec, default = 15).", 1, 255, 15),
    count("sta-capability-interval", "Time between running station capability reports (1 - 255 sec, default = 30).", 1, 255, 30),
    count("sta-locate-timer", "Time between running client presence flushes to remove clients that are listed but no longer present (0 - 86400 sec, default = 1800).", 0, 86400, 1800),
    count("ipsec-intf-cleanup", "Time period to keep IPsec VPN interfaces up after WTP sessions are disconnected (30 - 3600 sec, default = 120).", 30, 3600, 120),
    count("ble-scan-report-intv", "Time between running Bluetooth Low Energy (BLE) reports (10 - 3600 sec, default = 30).", 10, 3600, 30),
    count("drma-interval", "Dynamic radio mode assignment (DRMA) schedule interval in minutes (10 - 1440, default = 60).", 1, 1440, 60),
    count("ap-reboot-wait-interval1", "Time in minutes to wait before AP reboots when there is no controller detected (5 - 65535, default = 0, 0 for no reboot).", 5, 65535, 0),
    { ...text("ap-reboot-wait-time", "Time to reboot the AP when there is no controller detected and standalone SSIDs are pushed to the AP in the previous session, format hh:mm."), quoted: true },
    count("ap-reboot-wait-interval2", "Time in minutes to wait before AP reboots when there is no controller detected and standalone SSIDs are pushed to the AP in the previous session (5 - 65535, default = 0, 0 for no reboot).", 5, 65535, 0),
  ],
};

export const WIRELESS_CONTROLLER_VAP: FortiTableSpec = {
  path: ["wireless-controller", "vap"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.48,
  help: "wireless-controller vap",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    enable("pre-auth", "Enable/disable pre-authentication, where supported by clients (default = enable).", true),
    enable("external-pre-auth", "Enable/disable pre-authentication with external APs not managed by the FortiGate (default = disable)."),
    enable("mesh-backhaul", "Enable/disable using this VAP as a WiFi mesh backhaul (default = disable). This entry is only available when security is set to a WPA type or open."),
    count("atf-weight", "Airtime weight in percentage (default = 20).", 0, 100, 20),
    count("max-clients", "Maximum number of clients that can connect simultaneously to the VAP (default = 0, meaning no limitation).", 0, 4294967295, 0),
    { ...text("ssid", "IEEE 802.11 service set identifier (SSID) for the wireless interface. Users who wish to use the wireless network must configure their computers to access this SSID name."), quoted: true, defaultValue: ["fortinet"] },
    enable("broadcast-ssid", "Enable/disable broadcasting the SSID (default = enable).", true),
    choice("security", "Security mode for the wireless interface (default = wpa2-only-personal).", [{ keyword: "open", description: "Open." },{ keyword: "wpa-personal", description: "WPA/WPA2 personal." },{ keyword: "wpa-enterprise", description: "WPA/WPA2 enterprise." },{ keyword: "wpa2-only-personal", description: "WPA2 personal." },{ keyword: "wpa2-only-enterprise", description: "WPA2 enterprise." },{ keyword: "wpa3-enterprise", description: "WPA3 enterprise with 192-bit encryption and PMF mandatory." },{ keyword: "wpa3-only-enterprise", description: "WPA3 enterprise with PMF mandatory." },{ keyword: "wpa3-enterprise-transition", description: "WPA3 enterprise with PMF optional." },{ keyword: "wpa3-sae", description: "WPA3 SAE." },{ keyword: "wpa3-sae-transition", description: "WPA3 SAE transition." },{ keyword: "owe", description: "Opportunistic wireless encryption." },{ keyword: "osen", description: "OSEN." }], "wpa2-only-personal"),
    choice("pmf", "Protected Management Frames (PMF) support (default = disable).", [{ keyword: "disable", description: "Disable PMF completely." },{ keyword: "enable", description: "Enable PMF but deny clients without PMF." },{ keyword: "optional", description: "Enable PMF and allow clients without PMF." }], "disable"),
    enable("mbo", "Enable/disable Multiband Operation (default = disable)."),
    enable("80211k", "Enable/disable 802.11k assisted roaming (default = enable).", true),
    enable("80211v", "Enable/disable 802.11v assisted roaming (default = enable).", true),
    enable("neighbor-report-dual-band", "Enable/disable dual-band neighbor report (default = disable)."),
    enable("fast-bss-transition", "Enable/disable 802.11r Fast BSS Transition (FT) (default = disable)."),
    enable("eapol-key-retries", "Enable/disable retransmission of EAPOL-Key frames (message 3/4 and group message 1/2) (default = enable).", true),
    choice("mac-username-delimiter", "MAC authentication username delimiter (default = hyphen).", [{ keyword: "hyphen", description: "Use hyphen as delimiter for MAC auth username." },{ keyword: "single-hyphen", description: "Use single hyphen as delimiter for MAC auth username." },{ keyword: "colon", description: "Use colon as delimiter for MAC auth username." },{ keyword: "none", description: "No delimiter for MAC auth username." }], "hyphen"),
    choice("mac-password-delimiter", "MAC authentication password delimiter (default = hyphen).", [{ keyword: "hyphen", description: "Use hyphen as delimiter for MAC auth password." },{ keyword: "single-hyphen", description: "Use single hyphen as delimiter for MAC auth password." },{ keyword: "colon", description: "Use colon as delimiter for MAC auth password." },{ keyword: "none", description: "No delimiter for MAC auth password." }], "hyphen"),
    choice("mac-calling-station-delimiter", "MAC calling station delimiter (default = hyphen).", [{ keyword: "hyphen", description: "Use hyphen as delimiter for calling station." },{ keyword: "single-hyphen", description: "Use single hyphen as delimiter for calling station." },{ keyword: "colon", description: "Use colon as delimiter for calling station." },{ keyword: "none", description: "No delimiter for calling station." }], "hyphen"),
    choice("mac-called-station-delimiter", "MAC called station delimiter (default = hyphen).", [{ keyword: "hyphen", description: "Use hyphen as delimiter for called station." },{ keyword: "single-hyphen", description: "Use single hyphen as delimiter for called station." },{ keyword: "colon", description: "Use colon as delimiter for called station." },{ keyword: "none", description: "No delimiter for called station." }], "hyphen"),
    choice("mac-case", "MAC case (default = uppercase).", [{ keyword: "uppercase", description: "Use uppercase MAC." },{ keyword: "lowercase", description: "Use lowercase MAC." }], "uppercase"),
    choice("called-station-id-type", "The format type of RADIUS attribute Called-Station-Id (default = mac).", [{ keyword: "mac", description: "Use MAC:SSID format." },{ keyword: "ip", description: "Use IP:SSID format." },{ keyword: "apname", description: "Use APName:SSID format." }], "mac"),
    enable("radius-mac-auth", "Enable/disable RADIUS-based MAC authentication of clients (default = disable)."),
    choice("encrypt", "Encryption protocol to use (only available when security is set to a WPA type).", [{ keyword: "TKIP", description: "Use TKIP encryption." },{ keyword: "AES", description: "Use AES encryption." },{ keyword: "TKIP-AES", description: "Use TKIP and AES encryption." }], "AES"),
    { ...text("passphrase", "WPA pre-shared key (PSK) to be used to authenticate WiFi users."), quoted: true, defaultValue: ["ENC u+J3+6YntDT5ySTT0Gx+COHXnKvLk1/kS4+03LFG1on5vDImGtNrbti1vdaqs5TQLBO6HZa+ZckcJirA3nabuVjajM5Ty0kcliOyj8B64tnzmiG362+GYshoi407LdtgcIY0df4EBMKfxNcC/wjcPaMXkAoncctnpDu9/ppZRD8igPSgtuHIW1/LgjFlgupNRU5Z5llmMjY3dkVA"] },
    enable("nas-filter-rule", "Enable/disable NAS filter rule support (default = disable)."),
    enable("local-standalone", "Enable/disable AP local standalone (default = disable)."),
    enable("local-bridging", "Enable/disable bridging of wireless and Ethernet interfaces on the FortiAP (default = disable)."),
    enable("captive-portal", "Enable/disable captive portal."),
    enable("intra-vap-privacy", "Enable/disable blocking communication between clients on the same SSID (called intra-SSID privacy) (default = disable)."),
    { ...text("schedule", "Firewall schedules for enabling this VAP on the FortiAP. This VAP will be enabled when at least one of the schedules is valid. Separate multiple schedule names with a space."), quoted: true, multiValue: true, defaultValue: [] },
    choice("ldpc", "VAP low-density parity-check (LDPC) coding configuration.", [{ keyword: "disable", description: "Disable LDPC." },{ keyword: "rx", description: "Enable LDPC when receiving traffic." },{ keyword: "tx", description: "Enable LDPC when transmitting traffic." },{ keyword: "rxtx", description: "Enable LDPC when both receiving and transmitting traffic." }], "rxtx"),
    enable("high-efficiency", "Enable/disable 802.11ax high efficiency (default = enable).", true),
    enable("target-wake-time", "Enable/disable 802.11ax target wake time (default = enable).", true),
    choice("port-macauth", "Enable/disable LAN port MAC authentication (default = disable).", [{ keyword: "disable", description: "Disable LAN port MAC authentication." },{ keyword: "radius", description: "Enable LAN port RADIUS-based MAC authentication." },{ keyword: "address-group", description: "Enable LAN port address-group based MAC authentication." }], "disable"),
    enable("bss-color-partial", "Enable/disable 802.11ax partial BSS color (default = enable).", true),
    { ...text("mpsk-profile", "MPSK profile name."), quoted: true },
    enable("split-tunneling", "Enable/disable split tunneling (default = disable)."),
    enable("nac", "Enable/disable network access control."),
    count("vlanid", "Optional VLAN ID.", 0, 4094, 0),
    choice("multicast-rate", "Multicast rate (0, 6000, 12000, or 24000 kbps, default = 0).", [{ keyword: "0", description: "Use the default multicast rate." },{ keyword: "6000", description: "6 Mbps." },{ keyword: "12000", description: "12 Mbps." },{ keyword: "24000", description: "24 Mbps." }], "0"),
    enable("multicast-enhance", "Enable/disable converting multicast to unicast to improve performance (default = disable)."),
    enable("igmp-snooping", "Enable/disable IGMP snooping."),
    enable("dhcp-address-enforcement", "Enable/disable DHCP address enforcement (default = disable)."),
    multiChoice("broadcast-suppression", "Optional suppression of broadcast messages. For example, you can keep DHCP messages, ARP broadcasts, and so on off of the wireless network.", [["dhcp-up", "Suppress broadcast uplink DHCP messages."],["dhcp-down", "Suppress broadcast downlink DHCP messages."],["dhcp-starvation", "Suppress broadcast DHCP starvation req messages."],["dhcp-ucast", "Convert downlink broadcast DHCP messages to unicast messages."],["arp-known", "Suppress broadcast ARP for known wireless clients."],["arp-unknown", "Suppress broadcast ARP for unknown wireless clients."],["arp-reply", "Suppress broadcast ARP reply from wireless clients."],["arp-poison", "Suppress ARP poison messages from wireless clients."],["arp-proxy", "Reply ARP requests for wireless clients as a proxy."],["netbios-ns", "Suppress NetBIOS name services packets with UDP port 137."],["netbios-ds", "Suppress NetBIOS datagram services packets with UDP port 138."],["ipv6", "Suppress IPv6 packets."],["all-other-mc", "Suppress all other multicast messages."],["all-other-bc", "Suppress all other broadcast messages."]], ["dhcp-up", "dhcp-ucast", "arp-known"]),
    multiChoice("ipv6-rules", "Optional rules of IPv6 packets. For example, you can keep RA, RS and so on off of the wireless network.", [["drop-icmp6ra", "Drop ICMP6 Router Advertisement (RA) packets that originate from wireless clients."],["drop-icmp6rs", "Drop ICMP6 Router Solicitation (RS) packets to be sent to wireless clients."],["drop-llmnr6", "Drop Link-Local Multicast Name Resolution (LLMNR) packets"],["drop-icmp6mld2", "Drop ICMP6 Multicast Listener Report V2 (MLD2) packets"],["drop-dhcp6s", "Drop DHCP6 server generated packets that originate from wireless clients."],["drop-dhcp6c", "Drop DHCP6 client generated packets to be sent to wireless clients."],["ndp-proxy", "Enable IPv6 ndp proxy - send back na on behalf of the client and drop the ns."],["drop-ns-dad", "Drop ICMP6 NS-DAD when target address is not found in ndp proxy cache."],["drop-ns-nondad", "Drop ICMP6 NS-NonDAD when target address is not found in ndp proxy cache."]], ["drop-icmp6ra", "drop-icmp6rs", "drop-llmnr6", "drop-icmp6mld2", "drop-dhcp6s", "drop-dhcp6c", "ndp-proxy", "drop-ns-dad"]),
    count("me-disable-thresh", "Disable multicast enhancement when this many clients are receiving multicast traffic.", 2, 256, 32),
    enable("mu-mimo", "Enable/disable Multi-user MIMO (default = enable).", true),
    enable("probe-resp-suppression", "Enable/disable probe response suppression (to ignore weak signals) (default = disable)."),
    enable("radio-sensitivity", "Enable/disable software radio sensitivity (to ignore weak signals) (default = disable)."),
    enable("quarantine", "Enable/disable station quarantine (default = enable).", true),
    choice("vlan-pooling", "Enable/disable VLAN pooling, to allow grouping of multiple wireless controller VLANs into VLAN pools (default = disable). When set to wtp-group, VLAN pooling occurs with VLAN assignment by wtp-group.", [{ keyword: "wtp-group", description: "Enable VLAN pooling with VLAN assignment by wtp-group." },{ keyword: "round-robin", description: "Enable VLAN pooling with round-robin VLAN assignment." },{ keyword: "hash", description: "Enable VLAN pooling with hash-based VLAN assignment." },{ keyword: "disable", description: "Disable VLAN pooling." }], "disable"),
    enable("dhcp-option43-insertion", "Enable/disable insertion of DHCP option 43 (default = enable).", true),
    enable("dhcp-option82-insertion", "Enable/disable DHCP option 82 insert (default = disable)."),
    enable("gtk-rekey", "Enable/disable GTK rekey for WPA security."),
    { ...text("qos-profile", "Quality of service profile name."), quoted: true },
    { ...text("access-control-list", "Profile name for access-control-list."), quoted: true },
    multiChoice("rates-11a", "Allowed data rates for 802.11a.", [["6", "6 Mbps supported rate."],["6-basic", "6 Mbps BSS basic rate."],["9", "9 Mbps supported rate."],["9-basic", "9 Mbps BSS basic rate."],["12", "12 Mbps supported rate."],["12-basic", "12 Mbps BSS basic rate."],["18", "18 Mbps supported rate."],["18-basic", "18 Mbps BSS basic rate."],["24", "24 Mbps supported rate."],["24-basic", "24 Mbps BSS basic rate."],["36", "36 Mbps supported rate."],["36-basic", "36 Mbps BSS basic rate."],["48", "48 Mbps supported rate."],["48-basic", "48 Mbps BSS basic rate."],["54", "54 Mbps supported rate."],["54-basic", "54 Mbps BSS basic rate."]], []),
    multiChoice("rates-11bg", "Allowed data rates for 802.11b/g.", [["1", "1 Mbps supported rate."],["1-basic", "1 Mbps BSS basic rate."],["2", "2 Mbps supported rate."],["2-basic", "2 Mbps BSS basic rate."],["5.5", "5.5 Mbps supported rate."],["5.5-basic", "5.5 Mbps BSS basic rate."],["11", "11 Mbps supported rate."],["11-basic", "11 Mbps BSS basic rate."],["6", "6 Mbps supported rate."],["6-basic", "6 Mbps BSS basic rate."],["9", "9 Mbps supported rate."],["9-basic", "9 Mbps BSS basic rate."],["12", "12 Mbps supported rate."],["12-basic", "12 Mbps BSS basic rate."],["18", "18 Mbps supported rate."],["18-basic", "18 Mbps BSS basic rate."],["24", "24 Mbps supported rate."],["24-basic", "24 Mbps BSS basic rate."],["36", "36 Mbps supported rate."],["36-basic", "36 Mbps BSS basic rate."],["48", "48 Mbps supported rate."],["48-basic", "48 Mbps BSS basic rate."],["54", "54 Mbps supported rate."],["54-basic", "54 Mbps BSS basic rate."]], []),
    multiChoice("rates-11n-ss12", "Allowed data rates for 802.11n with 1 or 2 spatial streams.", [["mcs0/1", "Data rate for MCS index 0 with 1 spatial stream."],["mcs1/1", "Data rate for MCS index 1 with 1 spatial stream."],["mcs2/1", "Data rate for MCS index 2 with 1 spatial stream."],["mcs3/1", "Data rate for MCS index 3 with 1 spatial stream."],["mcs4/1", "Data rate for MCS index 4 with 1 spatial stream."],["mcs5/1", "Data rate for MCS index 5 with 1 spatial stream."],["mcs6/1", "Data rate for MCS index 6 with 1 spatial stream."],["mcs7/1", "Data rate for MCS index 7 with 1 spatial stream."],["mcs8/2", "Data rate for MCS index 8 with 2 spatial streams."],["mcs9/2", "Data rate for MCS index 9 with 2 spatial streams."],["mcs10/2", "Data rate for MCS index 10 with 2 spatial streams."],["mcs11/2", "Data rate for MCS index 11 with 2 spatial streams."],["mcs12/2", "Data rate for MCS index 12 with 2 spatial streams."],["mcs13/2", "Data rate for MCS index 13 with 2 spatial streams."],["mcs14/2", "Data rate for MCS index 14 with 2 spatial streams."],["mcs15/2", "Data rate for MCS index 15 with 2 spatial streams."]], []),
    multiChoice("rates-11n-ss34", "Allowed data rates for 802.11n with 3 or 4 spatial streams.", [["mcs16/3", "Data rate for MCS index 16 with 3 spatial streams."],["mcs17/3", "Data rate for MCS index 17 with 3 spatial streams."],["mcs18/3", "Data rate for MCS index 18 with 3 spatial streams."],["mcs19/3", "Data rate for MCS index 19 with 3 spatial streams."],["mcs20/3", "Data rate for MCS index 20 with 3 spatial streams."],["mcs21/3", "Data rate for MCS index 21 with 3 spatial streams."],["mcs22/3", "Data rate for MCS index 22 with 3 spatial streams."],["mcs23/3", "Data rate for MCS index 23 with 3 spatial streams."],["mcs24/4", "Data rate for MCS index 24 with 4 spatial streams."],["mcs25/4", "Data rate for MCS index 25 with 4 spatial streams."],["mcs26/4", "Data rate for MCS index 26 with 4 spatial streams."],["mcs27/4", "Data rate for MCS index 27 with 4 spatial streams."],["mcs28/4", "Data rate for MCS index 28 with 4 spatial streams."],["mcs29/4", "Data rate for MCS index 29 with 4 spatial streams."],["mcs30/4", "Data rate for MCS index 30 with 4 spatial streams."],["mcs31/4", "Data rate for MCS index 31 with 4 spatial streams."]], []),
    choice("rates-11ac-mcs-map", "Comma separated list of max supported VHT MCS for spatial streams 1 through 8.", [{ keyword: "Comma", description: "separated list of max supported VHT MCS for spatial streams 1 through 8, max supported mcs option:" },{ keyword: "-", description: "spatial streams not supported." },{ keyword: "7", description: "support for VHT-MCS 0-7 for n spatial streams." },{ keyword: "8", description: "support for VHT-MCS 0-8 for n spatial streams." },{ keyword: "9", description: "support for VHT-MCS 0-9 for n spatial streams." },{ keyword: "11", description: "support for VHT-MCS 0-11 for n spatial streams." }], "Comma"),
    choice("rates-11ax-mcs-map", "Comma separated list of max supported HE MCS for spatial streams 1 through 8.", [{ keyword: "Comma", description: "separated list of max supported HE MCS for spatial streams 1 through 8, max supported mcs option:" },{ keyword: "-", description: "spatial streams not supported." },{ keyword: "7", description: "support for HE-MCS 0-7 for n spatial streams." },{ keyword: "9", description: "support for HE-MCS 0-9 for n spatial streams." },{ keyword: "11", description: "support for HE-MCS 0-11 for n spatial streams." }], "Comma"),
    { ...text("rates-11be-mcs-map", "Comma separated list of max nss that supports EHT-MCS 0-9, 10-11, 12-13 for 20MHz/40MHz/80MHz bandwidth."), quoted: true },
    { ...text("rates-11be-mcs-map-160", "Comma separated list of max nss that supports EHT-MCS 0-9, 10-11, 12-13 for 160MHz bandwidth."), quoted: true },
    { ...text("rates-11be-mcs-map-320", "Comma separated list of max nss that supports EHT-MCS 0-9, 10-11, 12-13 for 320MHz bandwidth."), quoted: true },
    choice("address-group-policy", "Configure MAC address filtering policy for MAC addresses that are in the address-group.", [{ keyword: "disable", description: "Disable MAC address filtering policy for MAC addresses that are in the address-group" },{ keyword: "allow", description: "Allow clients with MAC addresses that are in the address-group." },{ keyword: "deny", description: "Block clients with MAC addresses that are in the address-group." }], "disable"),
    enable("sticky-client-remove", "Enable/disable sticky client remove to maintain good signal level clients in SSID (default = disable)."),
    count("bstm-rssi-disassoc-timer", "Time interval for client to voluntarily leave AP before forcing a disassociation due to low RSSI (0 to 2000, default = 200).", 1, 2000, 200),
    count("bstm-load-balancing-disassoc-timer", "Time interval for client to voluntarily leave AP before forcing a disassociation due to AP load-balancing (0 to 30, default = 10).", 1, 30, 10),
    enable("bstm-disassociation-imminent", "Enable/disable forcing of disassociation after the BSTM request timer has been reached (default = enable).", true),
    multiChoice("beacon-advertising", "Fortinet beacon advertising IE data   (default = empty).", [["name", "AP name."],["model", "AP model abbreviation."],["serial-number", "AP serial number."]], []),
    enable("application-detection-engine", "Enable/disable application detection engine (default = disable)."),
    enable("l3-roaming", "Enable/disable layer 3 roaming (default = disable)."),
  ],
  onCommit(object) {
    if (String(object.effective('security')[0] ?? '').includes('personal') && !/^(.{8,63}|[0-9A-Fa-f]{64})$/.test(object.effective('passphrase')[0] ?? '')) return 'Current passphrase is invalid. Must be 8 to 63 characters long or 64 hex digits.\nobject set operator error, -651 discard the setting\n@end -651';
    return undefined;
  },
};

export const WIRELESS_CONTROLLER_VAP_GROUP: FortiTableSpec = {
  path: ["wireless-controller", "vap-group"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.49,
  help: "wireless-controller vap-group",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    { ...text("vaps", "List of SSIDs to be included in the VAP group."), quoted: true, multiValue: true, defaultValue: [] },
  ],
};

export const WIRELESS_CONTROLLER_WAG_PROFILE: FortiTableSpec = {
  path: ["wireless-controller", "wag-profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.50,
  help: "wireless-controller wag-profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    choice("tunnel-type", "Tunnel type.", [{ keyword: "l2tpv3", description: "L2TPV3 Ethernet Pseudowire." },{ keyword: "gre", description: "GRE Ethernet tunnel." }], "l2tpv3"),
    { ...text("wag-ip", "IP Address of the wireless access gateway."), quoted: true, defaultValue: ["0.0.0.0"] },
    count("wag-port", "UDP port of the wireless access gateway.", 0, 65535, 1701),
    count("ping-interval", "Interval between two tunnel monitoring echo packets (1 - 65535 sec, default = 1).", 1, 65535, 1),
    count("ping-number", "Number of the tunnel monitoring echo packets (1 - 65535, default = 5).", 1, 65535, 5),
    count("return-packet-timeout", "Window of time for the return packets from the tunnel's remote end (1 - 65535 sec, default = 160).", 1, 65535, 160),
    { ...text("dhcp-ip-addr", "IP address of the monitoring DHCP request packet sent through the tunnel."), quoted: true, defaultValue: ["0.0.0.0"] },
  ],
};

export const WIRELESS_CONTROLLER_WIDS_PROFILE: FortiTableSpec = {
  path: ["wireless-controller", "wids-profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 480.51,
  help: "wireless-controller wids-profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    choice("sensor-mode", "Scan nearby WiFi stations (default = disable).", [{ keyword: "disable", description: "Disable the scan." },{ keyword: "foreign", description: "Enable the scan and monitor foreign channels. Foreign channels are all other available channels than the current operating channel." },{ keyword: "both", description: "Enable the scan and monitor both foreign and home channels. Select this option to monitor all WiFi channels." }], "disable"),
    enable("ap-scan", "Enable/disable rogue AP detection."),
    enable("wireless-bridge", "Enable/disable wireless bridge detection (default = disable)."),
    enable("deauth-broadcast", "Enable/disable broadcasting de-authentication detection (default = disable)."),
    enable("null-ssid-probe-resp", "Enable/disable null SSID probe response detection (default = disable)."),
    enable("long-duration-attack", "Enable/disable long duration attack detection based on user configured threshold (default = disable)."),
    count("long-duration-thresh", "Threshold value for long duration attack detection (1000 - 32767 usec, default = 8200).", 1000, 32767, 8200),
    enable("invalid-mac-oui", "Enable/disable invalid MAC OUI detection."),
    enable("weak-wep-iv", "Enable/disable weak WEP IV (Initialization Vector) detection (default = disable)."),
    enable("auth-frame-flood", "Enable/disable authentication frame flooding detection (default = disable)."),
    enable("assoc-frame-flood", "Enable/disable association frame flooding detection (default = disable)."),
    enable("reassoc-flood", "Enable/disable reassociation flood detection (default = disable)."),
    enable("probe-flood", "Enable/disable probe flood detection (default = disable)."),
    enable("bcn-flood", "Enable/disable bcn flood detection (default = disable)."),
    enable("rts-flood", "Enable/disable rts flood detection (default = disable)."),
    enable("cts-flood", "Enable/disable cts flood detection (default = disable)."),
    enable("client-flood", "Enable/disable client flood detection (default = disable)."),
    enable("block_ack-flood", "Enable/disable block_ack flood detection (default = disable)."),
    enable("pspoll-flood", "Enable/disable pspoll flood detection (default = disable)."),
    enable("netstumbler", "Enable/disable netstumbler detection (default = disable)."),
    enable("wellenreiter", "Enable/disable wellenreiter detection (default = disable)."),
    enable("spoofed-deauth", "Enable/disable spoofed de-authentication attack detection (default = disable)."),
    enable("asleap-attack", "Enable/disable asleap attack detection (default = disable)."),
    enable("eapol-start-flood", "Enable/disable EAPOL-Start flooding (to AP) detection (default = disable)."),
    enable("eapol-logoff-flood", "Enable/disable EAPOL-Logoff flooding (to AP) detection (default = disable)."),
    enable("eapol-succ-flood", "Enable/disable EAPOL-Success flooding (to AP) detection (default = disable)."),
    enable("eapol-fail-flood", "Enable/disable EAPOL-Failure flooding (to AP) detection (default = disable)."),
    enable("eapol-pre-succ-flood", "Enable/disable premature EAPOL-Success flooding (to STA) detection (default = disable)."),
    enable("eapol-pre-fail-flood", "Enable/disable premature EAPOL-Failure flooding (to STA) detection (default = disable)."),
    count("deauth-unknown-src-thresh", "Threshold value per second to deauth unknown src for DoS attack (0: no limit).", 0, 65535, 10),
    enable("windows-bridge", "Enable/disable windows bridge detection (default = disable)."),
    enable("disassoc-broadcast", "Enable/disable broadcast dis-association detection (default = disable)."),
    enable("ap-spoofing", "Enable/disable AP spoofing detection (default = disable)."),
    enable("chan-based-mitm", "Enable/disable channel based mitm detection (default = disable)."),
    enable("adhoc-valid-ssid", "Enable/disable adhoc using valid SSID detection (default = disable)."),
    enable("adhoc-network", "Enable/disable adhoc network detection (default = disable)."),
    enable("eapol-key-overflow", "Enable/disable overflow EAPOL key detection (default = disable)."),
    enable("ap-impersonation", "Enable/disable AP impersonation detection (default = disable)."),
    enable("invalid-addr-combination", "Enable/disable invalid address combination detection (default = disable)."),
    enable("beacon-wrong-channel", "Enable/disable beacon wrong channel detection (default = disable)."),
    enable("ht-greenfield", "Enable/disable HT greenfield detection (default = disable)."),
    enable("overflow-ie", "Enable/disable overflow IE detection (default = disable)."),
    enable("malformed-ht-ie", "Enable/disable malformed HT IE detection (default = disable)."),
    enable("malformed-auth", "Enable/disable malformed auth frame detection (default = disable)."),
    enable("malformed-association", "Enable/disable malformed association request detection (default = disable)."),
    enable("ht-40mhz-intolerance", "Enable/disable HT 40 MHz intolerance detection (default = disable)."),
    enable("valid-ssid-misuse", "Enable/disable valid SSID misuse detection (default = disable)."),
    enable("valid-client-misassociation", "Enable/disable valid client misassociation detection (default = disable)."),
    enable("hotspotter-attack", "Enable/disable hotspotter attack detection (default = disable)."),
    enable("pwsave-dos-attack", "Enable/disable power save DOS attack detection (default = disable)."),
    enable("omerta-attack", "Enable/disable omerta attack detection (default = disable)."),
    enable("disconnect-station", "Enable/disable disconnect station detection (default = disable)."),
    enable("unencrypted-valid", "Enable/disable unencrypted valid detection (default = disable)."),
    enable("fata-jack", "Enable/disable FATA-Jack detection (default = disable)."),
    enable("risky-encryption", "Enable/disable Risky Encryption detection (default = disable)."),
    enable("fuzzed-beacon", "Enable/disable fuzzed beacon detection (default = disable)."),
    enable("fuzzed-probe-request", "Enable/disable fuzzed probe request detection (default = disable)."),
    enable("fuzzed-probe-response", "Enable/disable fuzzed probe response detection (default = disable)."),
    enable("air-jack", "Enable/disable AirJack detection (default = disable)."),
    enable("wpa-ft-attack", "Enable/disable WPA FT attack detection (default = disable)."),
  ],
};

export const ABSENT_FABRIC_SPECS: readonly FortiTableSpec[] = [DIAMETER_FILTER_PROFILE, EXTENSION_CONTROLLER_DATAPLAN, EXTENSION_CONTROLLER_EXTENDER_VAP, EXTENSION_CONTROLLER_FORTIGATE, VIRTUAL_PATCH_PROFILE, SWITCH_CONTROLLER_CUSTOM_COMMAND, SWITCH_CONTROLLER_DYNAMIC_PORT_POLICY, SWITCH_CONTROLLER_FLOW_TRACKING, SWITCH_CONTROLLER_GLOBAL, SWITCH_CONTROLLER_IGMP_SNOOPING, SWITCH_CONTROLLER_LLDP_SETTINGS, SWITCH_CONTROLLER_MAC_POLICY, SWITCH_CONTROLLER_NETWORK_MONITOR_SETTINGS, SWITCH_CONTROLLER_SFLOW, SWITCH_CONTROLLER_SNMP_COMMUNITY, SWITCH_CONTROLLER_SNMP_SYSINFO, SWITCH_CONTROLLER_SNMP_TRAP_THRESHOLD, SWITCH_CONTROLLER_SNMP_USER, SWITCH_CONTROLLER_STORM_CONTROL, SWITCH_CONTROLLER_STORM_CONTROL_POLICY, SWITCH_CONTROLLER_STP_INSTANCE, SWITCH_CONTROLLER_STP_SETTINGS, SWITCH_CONTROLLER_SWITCH_GROUP, SWITCH_CONTROLLER_SWITCH_LOG, SWITCH_CONTROLLER_SWITCH_PROFILE, SWITCH_CONTROLLER_SYSTEM, SWITCH_CONTROLLER_TRAFFIC_POLICY, SWITCH_CONTROLLER_TRAFFIC_SNIFFER, SWITCH_CONTROLLER_VIRTUAL_PORT_POOL, WIRELESS_CONTROLLER_ACCESS_CONTROL_LIST, WIRELESS_CONTROLLER_AP_STATUS, WIRELESS_CONTROLLER_APCFG_PROFILE, WIRELESS_CONTROLLER_ARRP_PROFILE, WIRELESS_CONTROLLER_BLE_PROFILE, WIRELESS_CONTROLLER_BONJOUR_PROFILE, WIRELESS_CONTROLLER_GLOBAL, WIRELESS_CONTROLLER_INTER_CONTROLLER, WIRELESS_CONTROLLER_LOG, WIRELESS_CONTROLLER_MPSK_PROFILE, WIRELESS_CONTROLLER_NAC_PROFILE, WIRELESS_CONTROLLER_QOS_PROFILE, WIRELESS_CONTROLLER_REGION, WIRELESS_CONTROLLER_SETTING, WIRELESS_CONTROLLER_SNMP, WIRELESS_CONTROLLER_SSID_POLICY, WIRELESS_CONTROLLER_SYSLOG_PROFILE, WIRELESS_CONTROLLER_TIMERS, WIRELESS_CONTROLLER_VAP, WIRELESS_CONTROLLER_VAP_GROUP, WIRELESS_CONTROLLER_WAG_PROFILE, WIRELESS_CONTROLLER_WIDS_PROFILE];
