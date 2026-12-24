import { address, addressMask, choice, count, enable, refList, reference, text, word, type FortiAttributeSpec, type FortiTableSpec } from './types';

function multiChoice(
  name: string, help: string, values: readonly (readonly [string, string])[], defaults: readonly string[] = [],
): FortiAttributeSpec {
  return {
    name, help, quoted: false, multiValue: true,
    parts: [{ name, type: 'ENUM', description: help, values: values.map(([keyword, description]) => ({ keyword, description })) }],
    defaultValue: [...defaults],
  };
}

const SYSTEM_ACME_ACCOUNTS_CHILD: FortiTableSpec = {
  path: ["accounts"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 500.001,
  help: "accounts",
  attributes: [
    { ...word("id", "Account id."), readOnly: true },
    { ...text("status", "Account status."), quoted: true },
    { ...text("url", "Account url."), quoted: true },
    { ...text("ca_url", "Account ca_url."), quoted: true },
    { ...text("email", "Account email."), quoted: true },
    { ...text("privatekey", "Account Private Key."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("status")[0] ?? '') === '') return "Attribute 'status' MUST be set."; if ((object.effective("url")[0] ?? '') === '') return "Attribute 'url' MUST be set."; if ((object.effective("ca_url")[0] ?? '') === '') return "Attribute 'ca_url' MUST be set."; if ((object.effective("email")[0] ?? '') === '') return "Attribute 'email' MUST be set."; if ((object.effective("privatekey")[0] ?? '') === '') return "Attribute 'privatekey' MUST be set.";
    return undefined;
  },
};

const SYSTEM_IPAM_RULES_CHILD: FortiTableSpec = {
  path: ["rules"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 500.002,
  help: "rules",
  attributes: [
    { ...word("name", "IPAM rule name."), readOnly: true },
    { ...text("description", "Description."), quoted: true },
    { ...text("device", "Configure serial number or wildcard of FortiGate to match."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("interface", "Configure name or wildcard of interface to match."), quoted: true, multiValue: true, defaultValue: [] },
    choice("role", "Configure role of interface to match.", [{ keyword: "any", description: "Match any interface role." },{ keyword: "lan", description: "Match interface role lan." },{ keyword: "wan", description: "Match interface role wan." },{ keyword: "dmz", description: "Match interface role dmz." },{ keyword: "undefined", description: "Match interface role undefined." }], "any"),
    { ...text("pool", "Configure name of IPAM pool to use."), quoted: true, multiValue: true, defaultValue: [] },
    enable("dhcp", "Enable/disable DHCP server for matching IPAM interfaces."),
  ],
  onCommit(object) {
    if ((object.effective("device")[0] ?? '') === '') return "Attribute 'device' MUST be set."; if ((object.effective("interface")[0] ?? '') === '') return "Attribute 'interface' MUST be set."; if ((object.effective("pool")[0] ?? '') === '') return "Attribute 'pool' MUST be set.";
    return undefined;
  },
};

const SYSTEM_SFLOW_COLLECTORS_CHILD: FortiTableSpec = {
  path: ["collectors"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 500.003,
  help: "collectors",
  attributes: [
    { name: "id", help: "ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    address("collector-ip", "IP addresses of the sFlow collectors that sFlow agents added to interfaces in this VDOM send sFlow datagrams to.", "0.0.0.0"),
    count("collector-port", "UDP port number used for sending sFlow datagrams (configure only if required by your sFlow collector or your network configuration) (0 - 65535, default = 6343).", 0, 65535, 6343),
    address("source-ip", "Source IP address for sFlow agent.", "0.0.0.0"),
    choice("interface-select-method", "Specify how to select outgoing interface to reach server.", [{ keyword: "auto", description: "Set outgoing interface automatically." },{ keyword: "sdwan", description: "Set outgoing interface by SD-WAN or policy routing rules." },{ keyword: "specify", description: "Set outgoing interface manually." }], "auto"),
  ],
  onCommit(object) {
    if ((object.effective("collector-ip")[0] ?? '') === '') return "Attribute 'collector-ip' MUST be set.";
    return undefined;
  },
};

const ROUTER_BFD_MULTIHOP_TEMPLATE_CHILD: FortiTableSpec = {
  path: ["multihop-template"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.004,
  help: "multihop-template",
  attributes: [
    { name: "id", help: "ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("src", "Source prefix."), quoted: true, defaultValue: ["0.0.0.0 0.0.0.0"] },
    { ...text("dst", "Destination prefix."), quoted: true, defaultValue: ["0.0.0.0 0.0.0.0"] },
    count("bfd-desired-min-tx", "BFD desired minimal transmit interval (milliseconds).", 100, 30000, 250),
    count("bfd-required-min-rx", "BFD required minimal receive interval (milliseconds).", 100, 30000, 250),
    count("bfd-detect-mult", "BFD detection multiplier.", 3, 50, 3),
    choice("auth-mode", "Authentication mode.", [{ keyword: "none", description: "None." },{ keyword: "md5", description: "Meticulous MD5 mode." }], "none"),
  ],
  onCommit(object) {
    if ((object.effective("src")[0] ?? '') === '') return "Attribute 'src' MUST be set."; if ((object.effective("dst")[0] ?? '') === '') return "Attribute 'dst' MUST be set.";
    return undefined;
  },
};

const ROUTER_MULTICAST_PIM_SM_GLOBAL_CHILD: FortiTableSpec = {
  path: ["pim-sm-global"],
  getAfter: 'multicast-routing',
  kind: 'object',
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.005,
  help: "pim-sm-global",
  attributes: [
    count("message-interval", "Period of time between sending periodic PIM join/prune messages in seconds (1 - 65535, default = 60).", 1, 65535, 60),
    count("join-prune-holdtime", "Join/prune holdtime (1 - 65535, default = 210).", 1, 65535, 210),
    { ...text("accept-register-list", "Sources allowed to register packets with this Rendezvous Point (RP)."), quoted: true },
    { ...text("accept-source-list", "Sources allowed to send multicast traffic."), quoted: true },
    enable("bsr-candidate", "Enable/disable allowing this router to become a bootstrap router (BSR)."),
    enable("bsr-allow-quick-refresh", "Enable/disable accept BSR quick refresh packets from neighbors."),
    enable("cisco-crp-prefix", "Enable/disable making candidate RP compatible with old Cisco IOS."),
    enable("cisco-register-checksum", "Checksum entire register packet(for old Cisco IOS compatibility)."),
    enable("cisco-ignore-rp-set-priority", "Use only hash for RP selection (compatibility with old Cisco IOS)."),
    enable("register-rp-reachability", "Enable/disable check RP is reachable before registering packets.", true),
    choice("register-source", "Override source address in register packets.", [{ keyword: "disable", description: "Use source address of RPF interface." },{ keyword: "interface", description: "Use primary IP of an interface." },{ keyword: "ip-address", description: "Use a local IP address." }], "disable"),
    count("register-supression", "Period of time to honor register-stop message (1 - 65535 sec, default = 60).", 1, 65535, 60),
    count("null-register-retries", "Maximum retries of null register (1 - 20, default = 1).", 1, 20, 1),
    count("rp-register-keepalive", "Timeout for RP receiving data on (S,G) tree (1 - 65535 sec, default = 185).", 1, 65535, 185),
    enable("spt-threshold", "Enable/disable switching to source specific trees.", true),
    enable("ssm", "Enable/disable source specific multicast."),
    count("register-rate-limit", "Limit of packets/sec per source registered through this RP (0 - 65535, default = 0 which means unlimited).", 0, 65535, 0),
    enable("pim-use-sdwan", "Enable/disable use of SDWAN when checking RPF neighbor and sending of REG packet."),
    { ...text("spt-threshold-group", "Groups allowed to switch to source tree."), quoted: true },
  ],
};

const ROUTER_RIP_DISTRIBUTE_LIST_CHILD: FortiTableSpec = {
  path: ["distribute-list"],
  getAfter: 'distance',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.006,
  help: "distribute-list",
  attributes: [
    { name: "id", help: "Distribute list ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    enable("status", "Status."),
    choice("direction", "Distribute list direction.", [{ keyword: "in", description: "Filter incoming packets." },{ keyword: "out", description: "Filter outgoing packets." }], "out"),
    { ...text("listname", "Distribute access/prefix list name."), quoted: true },
    { ...reference("interface", "Distribute list interface name.", ["system interface"]), datasourceReference: true },
  ],
  onCommit(object) {
    if ((object.effective("direction")[0] ?? '') === '') return "Attribute 'direction' MUST be set."; if ((object.effective("listname")[0] ?? '') === '') return "Attribute 'listname' MUST be set.";
    return undefined;
  },
};

const ROUTER_RIPNG_NEIGHBOR_CHILD: FortiTableSpec = {
  path: ["neighbor"],
  getAfter: 'distribute-list',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.007,
  help: "neighbor",
  attributes: [
    { name: "id", help: "Neighbor entry ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("ip6", "IPv6 link-local address."), quoted: true, defaultValue: ["::"] },
    { ...reference("interface", "Interface name.", ["system interface"]), datasourceReference: true },
  ],
  onCommit(object) {
    if ((object.effective("ip6")[0] ?? '') === '') return "Attribute 'ip6' MUST be set."; if ((object.effective("interface")[0] ?? '') === '') return "Attribute 'interface' MUST be set.";
    return undefined;
  },
};

const ROUTER_RIPNG_OFFSET_LIST_CHILD: FortiTableSpec = {
  path: ["offset-list"],
  getAfter: 'aggregate-address',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.008,
  help: "offset-list",
  attributes: [
    { name: "id", help: "Offset-list ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    enable("status", "Status.", true),
    choice("direction", "Offset list direction.", [{ keyword: "in", description: "Filter incoming packets." },{ keyword: "out", description: "Filter outgoing packets." }], "out"),
    { ...text("access-list6", "IPv6 access list name."), quoted: true },
    count("offset", "Offset.", 1, 16, 0),
    { ...reference("interface", "Interface name.", ["system interface"]), datasourceReference: true },
  ],
  onCommit(object) {
    if ((object.effective("direction")[0] ?? '') === '') return "Attribute 'direction' MUST be set."; if ((object.effective("access-list6")[0] ?? '') === '') return "Attribute 'access-list6' MUST be set."; if ((object.effective("offset")[0] ?? '') === '') return "Attribute 'offset' MUST be set.";
    return undefined;
  },
};

const USER_QUARANTINE_TARGETS_CHILD: FortiTableSpec = {
  path: ["targets"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'authgrp',
  renderOrder: 500.009,
  help: "targets",
  attributes: [
    { ...word("entry", "Quarantine entry name."), readOnly: true },
    { ...text("description", "Description for the quarantine entry."), quoted: true },
  ],
};

const IPS_GLOBAL_TLS_ACTIVE_PROBE_CHILD: FortiTableSpec = {
  path: ["tls-active-probe"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 500.010,
  help: "tls-active-probe",
  attributes: [
    choice("interface-select-method", "Specify how to select outgoing interface to reach server.", [{ keyword: "auto", description: "Set outgoing interface automatically." },{ keyword: "sdwan", description: "Set outgoing interface by SD-WAN or policy routing rules." },{ keyword: "specify", description: "Set outgoing interface manually." }], "auto"),
  ],
};

const SYSTEM_CENTRAL_MANAGEMENT_SERVER_LIST_CHILD: FortiTableSpec = {
  path: ["server-list"],
  getAfter: 'vdom',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 500.011,
  help: "server-list",
  attributes: [
    { name: "id", help: "ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    multiChoice("server-type", "FortiGuard service type.", [["update", "AV, IPS, and AV-query update server."],["rating", "Web filter and anti-spam rating server."],["vpatch-query", "Virtual patch query server."],["iot-collect", "IoT device collection server."]], []),
    choice("addr-type", "Indicate whether the FortiGate communicates with the override server using an IPv4 address, an IPv6 address or a FQDN.", [{ keyword: "ipv4", description: "IPv4 address." },{ keyword: "ipv6", description: "IPv6 address." },{ keyword: "fqdn", description: "FQDN." }], "ipv4"),
    { ...text("server-address", "IPv4 address of override server."), quoted: true, defaultValue: ["0.0.0.0"] },
  ],
  onCommit(object) {
    if ((object.effective("server-type")[0] ?? '') === '') return "Attribute 'server-type' MUST be set."; if ((object.effective("server-address")[0] ?? '') === '') return "Attribute 'server-address' MUST be set.";
    return undefined;
  },
};

const SYSTEM_FEDERATED_UPGRADE_KNOWN_HA_MEMBERS_CHILD: FortiTableSpec = {
  path: ["known-ha-members"],
  getAfter: 'ignore-signing-errors',
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 500.0115,
  help: "known-ha-members",
  attributes: [
    { ...word("serial", "Serial number of HA member"), readOnly: true },
  ],
};

const SYSTEM_FEDERATED_UPGRADE_NODE_LIST_CHILD: FortiTableSpec = {
  path: ["node-list"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 500.012,
  help: "node-list",
  attributes: [
    { ...word("serial", "Serial number of the node to include."), readOnly: true },
    choice("timing", "Run immediately or at a scheduled time.", [{ keyword: "immediate", description: "Begin the upgrade immediately." },{ keyword: "scheduled", description: "Begin the upgrade at a configured time." }], "immediate"),
    count("maximum-minutes", "Maximum number of minutes to allow for immediate upgrade preparation.", 5, 10080, 15),
    { ...text("setup-time", "Upgrade preparation start time in UTC (hh:mm yyyy/mm/dd UTC)."), quoted: true, defaultValue: ["00:00 1900/01/01 UTC"] },
    { ...text("upgrade-path", "Fortinet OS image versions to upgrade through in major-minor-patch format, such as 7-0-4."), quoted: true },
    choice("device-type", "Fortinet device type.", [{ keyword: "fortigate", description: "This device is a FortiGate." },{ keyword: "fortiswitch", description: "This device is a FortiSwitch." },{ keyword: "fortiap", description: "This device is a FortiAP." },{ keyword: "fortiextender", description: "This device is a FortiExtender." }], "fortigate"),
    { ...text("coordinating-fortigate", "Serial number of the FortiGate unit that controls this device."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("timing")[0] ?? '') === '') return "Attribute 'timing' MUST be set."; if ((object.effective("maximum-minutes")[0] ?? '') === '') return "Attribute 'maximum-minutes' MUST be set."; if ((object.effective("setup-time")[0] ?? '') === '') return "Attribute 'setup-time' MUST be set."; if ((object.effective("upgrade-path")[0] ?? '') === '') return "Attribute 'upgrade-path' MUST be set."; if ((object.effective("device-type")[0] ?? '') === '') return "Attribute 'device-type' MUST be set.";
    return undefined;
  },
};

const SYSTEM_NETFLOW_EXCLUSION_FILTERS_CHILD: FortiTableSpec = {
  path: ["exclusion-filters"],
  getAfter: 'template-tx-counter',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 500.013,
  help: "exclusion-filters",
  attributes: [
    { name: "id", help: "Filter ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("source-ip", "Session source address."), quoted: true },
    { ...text("destination-ip", "Session destination address."), quoted: true },
    { ...text("source-port", "Session source port number or range."), quoted: true, defaultValue: ["1-65535"] },
    { ...text("destination-port", "Session destination port number or range."), quoted: true, defaultValue: ["1-65535"] },
    count("protocol", "Session IP protocol (0 - 255, default = 255, meaning any).", 0, 255, 255),
  ],
};

const SYSTEM_STANDALONE_CLUSTER_CLUSTER_PEER_CHILD: FortiTableSpec = {
  path: ["cluster-peer"],
  getAfter: 'asymmetric-traffic-control',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 500.014,
  help: "cluster-peer",
  attributes: [
    { name: "sync-id", help: "Sync ID.", quoted: false, readOnly: true, parts: [{ name: "sync-id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...reference("peervd", "VDOM that contains the session synchronization link interface on the peer unit. Usually both peers would have the same peervd.", ["system vdom"]), datasourceReference: true },
    { ...text("peerip", "IP address of the interface on the peer unit that is used for the session synchronization link."), quoted: true, defaultValue: ["0.0.0.0"] },
    choice("syncvd", "Sessions from these VDOMs are synchronized using this session synchronization configuration.", [{ keyword: "name", description: "VDOM name." }], "name"),
    { ...text("down-intfs-before-sess-sync", "List of interfaces to be turned down before session synchronization is complete."), quoted: true, multiValue: true, defaultValue: [] },
    count("hb-interval", "Heartbeat interval (1 - 20 (100*ms). Increase to reduce false positives.", 1, 20, 2),
    count("hb-lost-threshold", "Lost heartbeat threshold (1 - 60). Increase to reduce false positives.", 1, 60, 10),
    enable("ipsec-tunnel-sync", "Enable/disable IPsec tunnel synchronization.", true),
    enable("secondary-add-ipsec-routes", "Enable/disable IKE route announcement on the backup unit.", true),
  ],
};

const ROUTER_BFD6_NEIGHBOR_CHILD: FortiTableSpec = {
  path: ["neighbor"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.015,
  help: "neighbor",
  attributes: [
    { name: "ip6-address", help: "IPv6 address of the BFD neighbor.", quoted: false, readOnly: true, parts: [{ name: "ip6-address", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("ip", "IP address."), quoted: true, defaultValue: ["0.0.0.0"] },
  ],
  onCommit(object) {
    if ((object.effective("ip")[0] ?? '') === '') return "Attribute 'ip' MUST be set.";
    return undefined;
  },
};

const ROUTER_MULTICAST_PIM_SM_GLOBAL_VRF_CHILD: FortiTableSpec = {
  path: ["pim-sm-global-vrf"],
  getAfter: 'pim-sm-global',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.016,
  help: "pim-sm-global-vrf",
  attributes: [
    { name: "vrf", help: "VRF ID.", quoted: false, readOnly: true, parts: [{ name: "vrf", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    enable("bsr-candidate", "Enable/disable allowing this router to become a bootstrap router (BSR)."),
    enable("bsr-allow-quick-refresh", "Enable/disable accept BSR quick refresh packets from neighbors."),
    enable("cisco-crp-prefix", "Enable/disable making candidate RP compatible with old Cisco IOS."),
  ],
};

const ROUTER_MULTICAST6_PIM_SM_GLOBAL_CHILD: FortiTableSpec = {
  path: ["pim-sm-global"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.017,
  help: "pim-sm-global",
  attributes: [
    enable("pim-use-sdwan", "Enable/disable use of SDWAN when checking RPF neighbor and sending of REG packet."),
  ],
};

const ROUTER_RIPNG_DISTANCE_CHILD: FortiTableSpec = {
  path: ["distance"],
  getAfter: 'max-out-metric',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.018,
  help: "distance",
  attributes: [
    { name: "id", help: "Distance ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    count("distance", "Distance (1 - 255).", 1, 255, 0),
    { ...text("prefix6", "Distance prefix6."), quoted: true, defaultValue: ["::/0"] },
    { ...text("access-list6", "Access list for route destination."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("distance")[0] ?? '') === '') return "Attribute 'distance' MUST be set.";
    return undefined;
  },
};

const ROUTER_RIPNG_NETWORK_CHILD: FortiTableSpec = {
  path: ["network"],
  getAfter: 'neighbor',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.019,
  help: "network",
  attributes: [
    { name: "id", help: "Network entry ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("prefix", "Network IPv6 link-local prefix."), quoted: true, defaultValue: ["::/0"] },
  ],
};

const USER_SETTING_AUTH_PORTS_CHILD: FortiTableSpec = {
  path: ["auth-ports"],
  getAfter: 'per-policy-disclaimer',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'authgrp',
  renderOrder: 500.020,
  help: "auth-ports",
  attributes: [
    { name: "id", help: "ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    choice("type", "Service type.", [{ keyword: "http", description: "HTTP service." },{ keyword: "https", description: "HTTPS service." },{ keyword: "ftp", description: "FTP service." },{ keyword: "telnet", description: "TELNET service." }], "http"),
    count("port", "Non-standard port for firewall user authentication.", 1, 65535, 1024),
  ],
};

const SYSTEM_CSF_TRUSTED_LIST_CHILD: FortiTableSpec = {
  path: ["trusted-list"],
  getAfter: 'fabric-object-unification',
  availableWhen: object => object.effective('status')[0] === 'enable',
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 500.0215,
  help: "Pre-authorized and blocked security fabric nodes.",
  attributes: [
    { ...word("name", "Name."), readOnly: true },
    choice("authorization-type", "Authorization type.", [{ keyword: "serial", description: "Verify downstream by serial number." }, { keyword: "certificate", description: "Verify downstream by certificate." }], "serial"),
    { ...text("serial", "Serial."), quoted: true },
    choice("action", "Security fabric authorization action.", [{ keyword: "accept", description: "Accept authorization request." }, { keyword: "deny", description: "Deny authorization request." }], "accept"),
    enable("downstream-authorization", "Trust authorizations by this node's administrator."),
  ],
};

const SYSTEM_CSF_FABRIC_CONNECTOR_CHILD: FortiTableSpec = {
  path: ["fabric-connector"],
  getAfter: 'status',
  availableWhen: object => object.effective('status')[0] !== 'enable',
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 500.021,
  help: "fabric-connector",
  attributes: [
    { ...word("serial", "Serial."), readOnly: true },
    { ...reference("accprofile", "Override access profile.", ["system accprofile"]), datasourceReference: true },
    enable("configuration-write-access", "Enable/disable downstream device write access to configuration."),
  ],
};

const SYSTEM_IPAM_POOLS_CHILD: FortiTableSpec = {
  path: ["pools"],
  getAfter: 'manage-ssid-addresses',
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 500.022,
  help: "pools",
  attributes: [
    { ...word("name", "IPAM pool name."), readOnly: true },
    { ...text("description", "Description."), quoted: true },
    addressMask("subnet", "Configure IPAM pool subnet, Class A - Class B subnet.", ["0.0.0.0", "0.0.0.0"]),
  ],
  onCommit(object) {
    if ((object.effective("subnet")[0] ?? '') === '') return "Attribute 'subnet' MUST be set.";
    return undefined;
  },
};

const SYSTEM_STANDALONE_CLUSTER_MONITOR_PREFIX_CHILD: FortiTableSpec = {
  path: ["monitor-prefix"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 500.023,
  help: "monitor-prefix",
  attributes: [
    { name: "id", help: "ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...reference("vdom", "VDOM name.", ["system vdom"]), datasourceReference: true },
    count("vrf", "VRF ID.", 0, 511, 0),
    { ...text("prefix", "Prefix."), quoted: true, defaultValue: ["0.0.0.0 0.0.0.0"] },
  ],
  onCommit(object) {
    if ((object.effective("vdom")[0] ?? '') === '') return "Attribute 'vdom' MUST be set.";
    return undefined;
  },
};

const ROUTER_BFD6_MULTIHOP_TEMPLATE_CHILD: FortiTableSpec = {
  path: ["multihop-template"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.024,
  help: "multihop-template",
  attributes: [
    { name: "id", help: "ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("src", "Source prefix."), quoted: true, defaultValue: ["::/0"] },
    { ...text("dst", "Destination prefix."), quoted: true, defaultValue: ["::/0"] },
    count("bfd-desired-min-tx", "BFD desired minimal transmit interval (milliseconds).", 100, 30000, 250),
    count("bfd-required-min-rx", "BFD required minimal receive interval (milliseconds).", 100, 30000, 250),
    count("bfd-detect-mult", "BFD detection multiplier.", 3, 50, 3),
    choice("auth-mode", "Authentication mode.", [{ keyword: "none", description: "None." },{ keyword: "md5", description: "Meticulous MD5 mode." }], "none"),
  ],
  onCommit(object) {
    if ((object.effective("src")[0] ?? '') === '') return "Attribute 'src' MUST be set."; if ((object.effective("dst")[0] ?? '') === '') return "Attribute 'dst' MUST be set.";
    return undefined;
  },
};

const ROUTER_RIP_DISTANCE_CHILD: FortiTableSpec = {
  path: ["distance"],
  getAfter: 'max-out-metric',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.025,
  help: "distance",
  attributes: [
    { name: "id", help: "Distance ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("prefix", "Distance prefix."), quoted: true, defaultValue: ["0.0.0.0 0.0.0.0"] },
    count("distance", "Distance (1 - 255).", 1, 255, 0),
    { ...text("access-list", "Access list for route destination."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("distance")[0] ?? '') === '') return "Attribute 'distance' MUST be set.";
    return undefined;
  },
};

const ROUTER_RIP_OFFSET_LIST_CHILD: FortiTableSpec = {
  path: ["offset-list"],
  getAfter: 'network',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.026,
  help: "offset-list",
  attributes: [
    { name: "id", help: "Offset-list ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    enable("status", "Status.", true),
    choice("direction", "Offset list direction.", [{ keyword: "in", description: "Filter incoming packets." },{ keyword: "out", description: "Filter outgoing packets." }], "out"),
    { ...text("access-list", "Access list name."), quoted: true },
    count("offset", "Offset.", 1, 16, 0),
    { ...reference("interface", "Interface name.", ["system interface"]), datasourceReference: true },
  ],
  onCommit(object) {
    if ((object.effective("direction")[0] ?? '') === '') return "Attribute 'direction' MUST be set."; if ((object.effective("access-list")[0] ?? '') === '') return "Attribute 'access-list' MUST be set."; if ((object.effective("offset")[0] ?? '') === '') return "Attribute 'offset' MUST be set.";
    return undefined;
  },
};

const ROUTER_RIPNG_DISTRIBUTE_LIST_CHILD: FortiTableSpec = {
  path: ["distribute-list"],
  getAfter: 'distance',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.027,
  help: "distribute-list",
  attributes: [
    { name: "id", help: "Distribute list ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    enable("status", "Status."),
    choice("direction", "Distribute list direction.", [{ keyword: "in", description: "Filter incoming packets." },{ keyword: "out", description: "Filter outgoing packets." }], "out"),
    { ...text("listname", "Distribute access/prefix list name."), quoted: true },
    { ...reference("interface", "Distribute list interface name.", ["system interface"]), datasourceReference: true },
  ],
  onCommit(object) {
    if ((object.effective("direction")[0] ?? '') === '') return "Attribute 'direction' MUST be set."; if ((object.effective("listname")[0] ?? '') === '') return "Attribute 'listname' MUST be set.";
    return undefined;
  },
};

const ROUTER_RIPNG_AGGREGATE_ADDRESS_CHILD: FortiTableSpec = {
  path: ["aggregate-address"],
  getAfter: 'network',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.028,
  help: "aggregate-address",
  attributes: [
    { name: "id", help: "Aggregate address entry ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("prefix6", "Aggregate address prefix."), quoted: true, defaultValue: ["::/0"] },
  ],
};

const ROUTER_RIP_NEIGHBOR_CHILD: FortiTableSpec = {
  path: ["neighbor"],
  getAfter: 'distribute-list',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.0075,
  help: "neighbor",
  attributes: [
    { name: "id", help: "Neighbor entry ID.", quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { name: 'ip', help: 'IP address.', quoted: false, parts: [{ name: 'ip', type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'] },
  ],
  onCommit(object) {
    return (object.effective("ip")[0] ?? '') === '' ? "Attribute 'ip' MUST be set." : undefined;
  },
};

const ROUTER_MULTICAST_INTERFACE_CHILD: FortiTableSpec = {
  path: ['interface'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.9101,
  help: 'router multicast interface',
  attributes: [
    { ...reference('name', 'Interface name.', ['system interface']), readOnly: true, datasourceReference: true },
    count('ttl-threshold', 'Minimum TTL of multicast packets that will be forwarded (applied only to new multicast routes) (1 - 255, default = 1).', 1, 255, 1),
    choice('pim-mode', 'PIM operation mode.', [{ keyword: 'sparse-mode', description: 'Sparse mode.' }, { keyword: 'dense-mode', description: 'Dense mode.' }], 'sparse-mode'),
    enable('passive', 'Enable/disable listening to IGMP but not participating in PIM.'),
    enable('bfd', 'Enable/disable Protocol Independent Multicast (PIM) Bidirectional Forwarding Detection (BFD).'),
    { ...text('neighbour-filter', 'Routers acknowledged as neighbor routers.'), quoted: true, defaultValue: [''] },
    count('hello-interval', 'Interval between sending PIM hello messages (0 - 65535 sec, default = 30).', 0, 65535, 30),
    count('hello-holdtime', 'Time before old neighbor information expires (0 - 65535 sec, default = 105).', 0, 65535, 105),
    enable('rp-candidate', 'Enable/disable compete to become RP in elections.'),
    { ...text('multicast-flow', 'Acceptable source for multicast group.'), quoted: true, defaultValue: [''] },
    { ...text('static-group', 'Statically set multicast groups to forward out.'), quoted: true, defaultValue: [''] },
    enable('rpf-nbr-fail-back', 'Enable/disable fail back for RPF neighbor query.'),
    enable('cisco-exclude-genid', 'Exclude GenID from hello packets (compatibility with old Cisco IOS).'),
    count('dr-priority', 'DR election priority.', 1, 4294967295, 1),
  ],
};

const ROUTER_MULTICAST6_INTERFACE_CHILD: FortiTableSpec = {
  path: ['interface'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 500.9102,
  help: 'router multicast6 interface',
  attributes: [
    { ...reference('name', 'Interface name.', ['system interface']), readOnly: true, datasourceReference: true },
    count('hello-interval', 'Interval between sending PIM hello messages in seconds (1 - 65535, default = 30).', 1, 65535, 30),
    count('hello-holdtime', 'Time before old neighbor information expires in seconds (1 - 65535, default = 105).', 1, 65535, 105),
  ],
};

export const ATTACHED_CHILDREN_GENERATED: Readonly<Record<string, readonly FortiTableSpec[]>> = {
  "system acme": [SYSTEM_ACME_ACCOUNTS_CHILD],
  "system ipam": [SYSTEM_IPAM_RULES_CHILD, SYSTEM_IPAM_POOLS_CHILD],
  "system sflow": [SYSTEM_SFLOW_COLLECTORS_CHILD],
  "router bfd": [ROUTER_BFD_MULTIHOP_TEMPLATE_CHILD],
  "router multicast": [ROUTER_MULTICAST_INTERFACE_CHILD, ROUTER_MULTICAST_PIM_SM_GLOBAL_CHILD, ROUTER_MULTICAST_PIM_SM_GLOBAL_VRF_CHILD],
  "router rip": [ROUTER_RIP_NEIGHBOR_CHILD, ROUTER_RIP_DISTRIBUTE_LIST_CHILD, ROUTER_RIP_DISTANCE_CHILD, ROUTER_RIP_OFFSET_LIST_CHILD],
  "router ripng": [ROUTER_RIPNG_NEIGHBOR_CHILD, ROUTER_RIPNG_OFFSET_LIST_CHILD, ROUTER_RIPNG_DISTANCE_CHILD, ROUTER_RIPNG_NETWORK_CHILD, ROUTER_RIPNG_DISTRIBUTE_LIST_CHILD, ROUTER_RIPNG_AGGREGATE_ADDRESS_CHILD],
  "user quarantine": [USER_QUARANTINE_TARGETS_CHILD],
  "ips global": [IPS_GLOBAL_TLS_ACTIVE_PROBE_CHILD],
  "system central-management": [SYSTEM_CENTRAL_MANAGEMENT_SERVER_LIST_CHILD],
  "system federated-upgrade": [SYSTEM_FEDERATED_UPGRADE_KNOWN_HA_MEMBERS_CHILD, SYSTEM_FEDERATED_UPGRADE_NODE_LIST_CHILD],
  "system netflow": [SYSTEM_NETFLOW_EXCLUSION_FILTERS_CHILD],
  "system standalone-cluster": [SYSTEM_STANDALONE_CLUSTER_CLUSTER_PEER_CHILD, SYSTEM_STANDALONE_CLUSTER_MONITOR_PREFIX_CHILD],
  "router bfd6": [ROUTER_BFD6_NEIGHBOR_CHILD, ROUTER_BFD6_MULTIHOP_TEMPLATE_CHILD],
  "router multicast6": [ROUTER_MULTICAST6_INTERFACE_CHILD, ROUTER_MULTICAST6_PIM_SM_GLOBAL_CHILD],
  "user setting": [USER_SETTING_AUTH_PORTS_CHILD],
  "system csf": [SYSTEM_CSF_FABRIC_CONNECTOR_CHILD, SYSTEM_CSF_TRUSTED_LIST_CHILD],
};
