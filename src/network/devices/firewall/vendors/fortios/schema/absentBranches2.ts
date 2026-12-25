import { isValidIPv4, isValidIPv6 } from '../../../../../core/ip';
import { invalidUuid, sourceAddressOnInterface } from './rejections';
import { address, choice, count, enable, refList, reference, text, word, type FortiAttributeSpec, type FortiObjectView, type FortiRejection, type FortiTableSpec } from './types';

function multiChoice(
  name: string, help: string, values: readonly (readonly [string, string])[], defaults: readonly string[] = [],
): FortiAttributeSpec {
  return {
    name, help, quoted: false, multiValue: true,
    parts: [{ name, type: 'ENUM', description: help, values: values.map(([keyword, description]) => ({ keyword, description })) }],
    defaultValue: [...defaults],
  };
}

function invalidUpdateTime(value: string): FortiRejection | null {
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(value);
  if (match && Number(match[1]) <= 23 && Number(match[2]) <= 60) return null;
  return { lines: [`node_check_object fail! for time ${value}`], code: -651 };
}

export const SYSTEM_AUTOUPDATE_SCHEDULE_GEN2: FortiTableSpec = {
  path: ["system", "autoupdate", "schedule"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 499.001,
  help: "system autoupdate schedule",
  attributes: [
    enable("status", "Enable/disable scheduled updates.", true),
    choice("frequency", "Update frequency.", [{ keyword: "every", description: "Time interval." },{ keyword: "daily", description: "Every day." },{ keyword: "weekly", description: "Every week." },{ keyword: "automatic", description: "Update automatically within every one hour period." }], "automatic"),
    { ...text("time", "Update time (hh:mm)."), quoted: false, defaultValue: ["02:60"], availableWhen: (object) => object.effective("frequency")[0] !== "automatic", rejects: invalidUpdateTime },
    { ...choice("day", "Update day.", ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map(keyword => ({ keyword, description: keyword })), "Monday"), availableWhen: (object) => object.effective("frequency")[0] === "weekly" },
  ],
  onCommit(object) {
    if ((object.effective("status")[0] ?? '') === '') return "Attribute 'status' MUST be set."; if ((object.effective("frequency")[0] ?? '') === '') return "Attribute 'frequency' MUST be set.";
    return undefined;
  },
};

export const FIREWALL_SSH_HOST_KEY_GEN2: FortiTableSpec = {
  path: ["firewall", "ssh", "host-key"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 499.002,
  help: "firewall ssh host-key",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    choice("status", "Set the trust status of the public key.", [{ keyword: "trusted", description: "The public key is trusted." },{ keyword: "revoked", description: "The public key is revoked." }], "trusted"),
    choice("type", "Set the type of the public key.", [{ keyword: "RSA", description: "The type of the public key is RSA." },{ keyword: "DSA", description: "The type of the public key is DSA." },{ keyword: "ECDSA", description: "The type of the public key is ECDSA." },{ keyword: "ED25519", description: "The type of the public key is ED25519." },{ keyword: "RSA-CA", description: "The type of the public key is from RSA CA." },{ keyword: "DSA-CA", description: "The type of the public key is from DSA CA." },{ keyword: "ECDSA-CA", description: "The type of the public key is from ECDSA CA." },{ keyword: "ED25519-CA", description: "The type of the public key is from ED25519 CA." }], "RSA"),
    choice("usage", "Usage for this public key.", [{ keyword: "transparent-proxy", description: "Transparent proxy uses this public key to validate server." },{ keyword: "access-proxy", description: "Access proxy uses this public key to validate server." }], "transparent-proxy"),
    { name: "ip", help: "IP address of the SSH server.", quoted: false, parts: [{ name: "ip", type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'] },
    count("port", "Port of the SSH server.", 0, 4294967295, 22),
    { ...text("hostname", "Hostname of the SSH server to match SSH certificate principals."), quoted: true },
    { ...text("public-key", "SSH public key."), quoted: true },
  ],
};

export const FIREWALL_SSH_SETTING_GEN2: FortiTableSpec = {
  path: ["firewall", "ssh", "setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 499.003,
  help: "firewall ssh setting",
  attributes: [
    { ...text("caname", "CA certificate used by SSH Inspection."), quoted: true, defaultValue: ["Fortinet_SSH_CA"] },
    { ...text("untrusted-caname", "Untrusted CA certificate used by SSH Inspection."), quoted: true, defaultValue: ["Fortinet_SSH_CA_Untrusted"] },
    { ...text("hostkey-rsa2048", "RSA certificate used by SSH proxy."), quoted: true, defaultValue: ["Fortinet_SSH_RSA2048"] },
    { ...text("hostkey-dsa1024", "DSA certificate used by SSH proxy."), quoted: true, defaultValue: ["Fortinet_SSH_DSA1024"] },
    { ...text("hostkey-ecdsa256", "ECDSA nid256 certificate used by SSH proxy."), quoted: true, defaultValue: ["Fortinet_SSH_ECDSA256"] },
    { ...text("hostkey-ecdsa384", "ECDSA nid384 certificate used by SSH proxy."), quoted: true, defaultValue: ["Fortinet_SSH_ECDSA384"] },
    { ...text("hostkey-ecdsa521", "ECDSA nid384 certificate used by SSH proxy."), quoted: true, defaultValue: ["Fortinet_SSH_ECDSA521"] },
    { ...text("hostkey-ed25519", "ED25519 hostkey used by SSH proxy."), quoted: true, defaultValue: ["Fortinet_SSH_ED25519"] },
    enable("host-trusted-checking", "Enable/disable host trusted checking.", true),
  ],
};

export const LOG_FORTIANALYZER3_SETTING_GEN2: FortiTableSpec = {
  path: ["log", "fortianalyzer3", "setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.004,
  help: "log fortianalyzer3 setting",
  attributes: [
    enable("status", "Enable/disable logging to FortiAnalyzer."),
    count("vrf-select", "VRF ID used for connection to server.", 0, 511, 0),
  ],
};

export const LOG_NULL_DEVICE_SETTING_GEN2: FortiTableSpec = {
  path: ["log", "null-device", "setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.005,
  help: "log null-device setting",
  attributes: [
    enable("status", "Enable/disable statistics collection for when no external logging destination, such as FortiAnalyzer, is present (data is not saved)."),
  ],
  onCommit(object) {
    if ((object.effective("status")[0] ?? '') === '') return "Attribute 'status' MUST be set.";
    return undefined;
  },
};

export const LOG_TACACS_ACCOUNTING2_FILTER_GEN2: FortiTableSpec = {
  path: ["log", "tacacs+accounting2", "filter"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.006,
  help: "log tacacs+accounting2 filter",
  attributes: [
    enable("login-audit", "Enable/disable TACACS+ accounting for login events audit.", true),
    enable("config-change-audit", "Enable/disable TACACS+ accounting for configuration change events audit.", true),
    enable("cli-cmd-audit", "Enable/disable TACACS+ accounting for CLI commands audit."),
  ],
};

export const LOG_TACACS_ACCOUNTING3_SETTING_GEN2: FortiTableSpec = {
  path: ["log", "tacacs+accounting3", "setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.007,
  help: "log tacacs+accounting3 setting",
  attributes: [
    enable("status", "Enable/disable TACACS+ accounting."),
    { ...text("source-ip", "Source IP address for communication to TACACS+ server."), quoted: true },
    choice("interface-select-method", "Specify how to select outgoing interface to reach server.", [{ keyword: "auto", description: "Set outgoing interface automatically." },{ keyword: "sdwan", description: "Set outgoing interface by SD-WAN or policy routing rules." },{ keyword: "specify", description: "Set outgoing interface manually." }], "auto"),
    count("vrf-select", "VRF ID used for connection to server.", 0, 511, 0),
  ],
};

export const SYSTEM_AUTOUPDATE_TUNNELING_GEN2: FortiTableSpec = {
  path: ["system", "autoupdate", "tunneling"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 499.008,
  help: "system autoupdate tunneling",
  attributes: [
    enable("status", "Enable/disable web proxy tunneling."),
    { ...text("address", "Web proxy IP address or FQDN."), quoted: true },
    count("port", "Web proxy port.", 0, 65535, 0),
    { ...text("username", "Web proxy username."), quoted: true },
    { ...text("password", "Web proxy password."), quoted: true, secret: true },
  ],
};

export const FIREWALL_SSH_LOCAL_CA_GEN2: FortiTableSpec = {
  path: ["firewall", "ssh", "local-ca"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 499.009,
  help: "firewall ssh local-ca",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("password", "Password for SSH private key."), quoted: true, secret: true, defaultValue: [''] },
    { ...text("private-key", "SSH proxy private key, encrypted with a password."), quoted: true },
    { ...text("public-key", "SSH proxy public key."), quoted: true },
    choice("source", "SSH proxy local CA source type.", [{ keyword: "built-in", description: "Built-in SSH proxy local keys." },{ keyword: "user", description: "User imported SSH proxy local keys." }], "user"),
  ],
  onCommit(object) {
    if ((object.effective("private-key")[0] ?? '') === '') return "Attribute 'private-key' MUST be set."; if ((object.effective("public-key")[0] ?? '') === '') return "Attribute 'public-key' MUST be set.";
    return undefined;
  },
};

export const LOG_FORTIANALYZER_CLOUD_SETTING_GEN2: FortiTableSpec = {
  path: ["log", "fortianalyzer-cloud", "setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.010,
  help: "log fortianalyzer-cloud setting",
  attributes: [
    enable("status", "Enable/disable logging to FortiAnalyzer."),
    count("vrf-select", "VRF ID used for connection to server.", 0, 511, 0),
  ],
};

export const LOG_FORTIGUARD_SETTING_GEN2: FortiTableSpec = {
  path: ["log", "fortiguard", "setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.011,
  help: "log fortiguard setting",
  attributes: [
    enable("status", "Enable/disable logging to FortiCloud."),
    enable("access-config", "Enable/disable FortiCloud access to configuration and data.", true),
    { ...text("source-ip", "Source IP address used to connect FortiCloud."), quoted: true, defaultValue: ["0.0.0.0"] },
    choice("interface-select-method", "Specify how to select outgoing interface to reach server.", [{ keyword: "auto", description: "Set outgoing interface automatically." },{ keyword: "sdwan", description: "Set outgoing interface by SD-WAN or policy routing rules." },{ keyword: "specify", description: "Set outgoing interface manually." }], "auto"),
    count("vrf-select", "VRF ID used for connection to server.", 0, 511, 0),
  ],
};

export const LOG_TACACS_ACCOUNTING_FILTER_GEN2: FortiTableSpec = {
  path: ["log", "tacacs+accounting", "filter"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.012,
  help: "log tacacs+accounting filter",
  attributes: [
    enable("login-audit", "Enable/disable TACACS+ accounting for login events audit.", true),
    enable("config-change-audit", "Enable/disable TACACS+ accounting for configuration change events audit.", true),
    enable("cli-cmd-audit", "Enable/disable TACACS+ accounting for CLI commands audit."),
  ],
};

export const LOG_TACACS_ACCOUNTING2_SETTING_GEN2: FortiTableSpec = {
  path: ["log", "tacacs+accounting2", "setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.013,
  help: "log tacacs+accounting2 setting",
  attributes: [
    enable("status", "Enable/disable TACACS+ accounting."),
    { ...text("source-ip", "Source IP address for communication to TACACS+ server."), quoted: true },
    choice("interface-select-method", "Specify how to select outgoing interface to reach server.", [{ keyword: "auto", description: "Set outgoing interface automatically." },{ keyword: "sdwan", description: "Set outgoing interface by SD-WAN or policy routing rules." },{ keyword: "specify", description: "Set outgoing interface manually." }], "auto"),
    count("vrf-select", "VRF ID used for connection to server.", 0, 511, 0),
  ],
};

export const LOG_WEBTRENDS_FILTER_GEN2: FortiTableSpec = {
  path: ["log", "webtrends", "filter"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.014,
  help: "log webtrends filter",
  attributes: [
    choice("severity", "Lowest severity level to log to WebTrends.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "information"),
    enable("forward-traffic", "Enable/disable forward traffic logging.", true),
    enable("local-traffic", "Enable/disable local in or out traffic logging.", true),
    enable("multicast-traffic", "Enable/disable multicast traffic logging.", true),
    enable("sniffer-traffic", "Enable/disable sniffer traffic logging.", true),
    enable("ztna-traffic", "Enable/disable ztna traffic logging.", true),
    enable("http-transaction", "Enable/disable log HTTP transaction messages.", true),
    enable("anomaly", "Enable/disable anomaly logging.", true),
    enable("voip", "Enable/disable VoIP logging.", true),
    enable("gtp", "Enable/disable GTP messages logging.", true),
    enable("forti-switch", "Enable/disable Forti-Switch logging.", true),
  ],
};

const LLDP_POLICY_APPLICATIONS = ['voice', 'voice-signaling', 'guest', 'guest-voice-signaling', 'softphone', 'video-conferencing', 'streaming-video', 'video-signaling'] as const;

function lldpApplication(name: string, index: number): FortiTableSpec {
  const tagged = (object: { effective(name: string): readonly string[] }, tags: readonly string[]): boolean => tags.includes(object.effective('tag')[0] ?? 'none');
  return {
    path: [name],
    kind: 'object',
    scope: 'both',
    accessGroup: 'sysgrp',
    renderOrder: 499.0151 + index / 1000,
    help: name,
    attributes: [
      enable('status', 'Enable/disable advertising this application.'),
      choice('tag', 'Advertise tagged or untagged traffic.', [{ keyword: 'none', description: 'Advertise untagged traffic.' }, { keyword: 'dot1q', description: 'Advertise IEEE 802.1Q tagged traffic.' }, { keyword: 'dot1p', description: 'Advertise IEEE 802.1P tagged traffic.' }], 'none'),
      { ...count('vlan', 'ID of VLAN to advertise (1 - 4094).', 1, 4094, 0), availableWhen: object => tagged(object, ['dot1q']) },
      { ...count('priority', 'Advertised Layer 2 priority (0 - 7).', 0, 7, 0), availableWhen: object => tagged(object, ['dot1q', 'dot1p']) },
      count('dscp', 'Advertised Differentiated Services Code Point (DSCP) value (0 - 63).', 0, 63, 46),
    ],
  };
}

export const SYSTEM_LLDP_NETWORK_POLICY_GEN2: FortiTableSpec = {
  path: ["system", "lldp", "network-policy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 499.015,
  help: "system lldp network-policy",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
  ],
  children: LLDP_POLICY_APPLICATIONS.map((name, index) => lldpApplication(name, index)),
};

export const FIREWALL_SSH_LOCAL_KEY_GEN2: FortiTableSpec = {
  path: ["firewall", "ssh", "local-key"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 499.016,
  help: "firewall ssh local-key",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("password", "Password for SSH private key."), quoted: true, secret: true, defaultValue: [''] },
    { ...text("private-key", "SSH proxy private key, encrypted with a password."), quoted: true },
    { ...text("public-key", "SSH proxy public key."), quoted: true },
    choice("source", "SSH proxy local key source type.", [{ keyword: "built-in", description: "Built-in SSH proxy local keys." },{ keyword: "user", description: "User imported SSH proxy local keys." }], "user"),
  ],
  onCommit(object) {
    if ((object.effective("private-key")[0] ?? '') === '') return "Attribute 'private-key' MUST be set."; if ((object.effective("public-key")[0] ?? '') === '') return "Attribute 'public-key' MUST be set.";
    return undefined;
  },
};

export const LOG_FORTIANALYZER2_SETTING_GEN2: FortiTableSpec = {
  path: ["log", "fortianalyzer2", "setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.017,
  help: "log fortianalyzer2 setting",
  attributes: [
    enable("status", "Enable/disable logging to FortiAnalyzer."),
    count("vrf-select", "VRF ID used for connection to server.", 0, 511, 0),
  ],
};

export const LOG_NULL_DEVICE_FILTER_GEN2: FortiTableSpec = {
  path: ["log", "null-device", "filter"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.018,
  help: "log null-device filter",
  attributes: [
    choice("severity", "Lowest severity level to log.", [{ keyword: "emergency", description: "Emergency level." },{ keyword: "alert", description: "Alert level." },{ keyword: "critical", description: "Critical level." },{ keyword: "error", description: "Error level." },{ keyword: "warning", description: "Warning level." },{ keyword: "notification", description: "Notification level." },{ keyword: "information", description: "Information level." },{ keyword: "debug", description: "Debug level." }], "information"),
    enable("forward-traffic", "Enable/disable forward traffic logging.", true),
    enable("local-traffic", "Enable/disable local in or out traffic logging.", true),
    enable("multicast-traffic", "Enable/disable multicast traffic logging.", true),
    enable("sniffer-traffic", "Enable/disable sniffer traffic logging.", true),
    enable("ztna-traffic", "Enable/disable ztna traffic logging.", true),
    enable("http-transaction", "Enable/disable log HTTP transaction messages.", true),
    enable("anomaly", "Enable/disable anomaly logging.", true),
    enable("voip", "Enable/disable VoIP logging.", true),
    enable("gtp", "Enable/disable GTP messages logging.", true),
    enable("forti-switch", "Enable/disable Forti-Switch logging.", true),
  ],
};

export const LOG_TACACS_ACCOUNTING_SETTING_GEN2: FortiTableSpec = {
  path: ["log", "tacacs+accounting", "setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.019,
  help: "log tacacs+accounting setting",
  attributes: [
    enable("status", "Enable/disable TACACS+ accounting."),
    { ...text("source-ip", "Source IP address for communication to TACACS+ server."), quoted: true },
    choice("interface-select-method", "Specify how to select outgoing interface to reach server.", [{ keyword: "auto", description: "Set outgoing interface automatically." },{ keyword: "sdwan", description: "Set outgoing interface by SD-WAN or policy routing rules." },{ keyword: "specify", description: "Set outgoing interface manually." }], "auto"),
    count("vrf-select", "VRF ID used for connection to server.", 0, 511, 0),
  ],
};

export const LOG_TACACS_ACCOUNTING3_FILTER_GEN2: FortiTableSpec = {
  path: ["log", "tacacs+accounting3", "filter"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.020,
  help: "log tacacs+accounting3 filter",
  attributes: [
    enable("login-audit", "Enable/disable TACACS+ accounting for login events audit.", true),
    enable("config-change-audit", "Enable/disable TACACS+ accounting for configuration change events audit.", true),
    enable("cli-cmd-audit", "Enable/disable TACACS+ accounting for CLI commands audit."),
  ],
};

export const LOG_WEBTRENDS_SETTING_GEN2: FortiTableSpec = {
  path: ["log", "webtrends", "setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.021,
  help: "log webtrends setting",
  attributes: [
    enable("status", "Enable/disable logging to WebTrends."),
    { ...text("server", "Address of the remote WebTrends server."), quoted: true, availableWhen: (object: FortiObjectView) => object.effective('status')[0] === 'enable' },
  ],
};

const fazOn = (object: FortiObjectView): boolean => object.effective('status')[0] === 'enable';

export const LOG_FORTIANALYZER_SETTING_GEN2: FortiTableSpec = {
  path: ["log", "fortianalyzer", "setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 499.050,
  help: "log fortianalyzer setting",
  attributes: [
    enable("status", "Enable/disable logging to FortiAnalyzer."),
    { ...enable("ips-archive", "Enable/disable IPS packet archive logging.", true), availableWhen: fazOn },
    { ...text("server", "The remote FortiAnalyzer."), namesHost: true, quoted: false, availableWhen: fazOn },
    { ...text("alt-server", "Alternate FortiAnalyzer."), quoted: false, availableWhen: fazOn },
    { ...enable("fallback-to-primary", "Enable/disable this FortiGate unit to fallback to the primary FortiAnalyzer when it is available.", true), availableWhen: fazOn },
    { ...enable("certificate-verification", "Enable/disable identity verification of FortiAnalyzer by use of certificate.", true), availableWhen: fazOn },
    { ...text("serial", "Serial numbers of the FortiAnalyzer."), quoted: true, multiValue: true, defaultValue: [], availableWhen: fazOn },
    { ...reference("server-cert-ca", "Mandatory CA on FortiGate in certificate chain of server.", ["vpn certificate ca"]), datasourceReference: true, availableWhen: fazOn },
    { ...text("preshared-key", "Preshared-key used for auto-authorization on FortiAnalyzer."), quoted: false, secret: true, getDisplayAll: values => (values.every(value => value === '') ? '' : '*'), availableWhen: fazOn },
    { ...enable("access-config", "Enable/disable FortiAnalyzer access to configuration and data.", true), availableWhen: fazOn },
    { ...choice("enc-algorithm", "Configure the level of SSL protection for secure communication with FortiAnalyzer.", [{ keyword: "high-medium", description: "SSL communication with high and medium encryption algorithms." },{ keyword: "high", description: "SSL communication with high encryption algorithms." },{ keyword: "low", description: "SSL communication with low encryption algorithms." }], "low"), availableWhen: fazOn },
    { ...choice("ssl-min-proto-version", "Minimum supported protocol version for SSL/TLS connections (default is to follow system global setting).", [{ keyword: "default", description: "Follow system global setting." },{ keyword: "SSLv3", description: "SSLv3." },{ keyword: "TLSv1", description: "TLSv1." },{ keyword: "TLSv1-1", description: "TLSv1.1." },{ keyword: "TLSv1-2", description: "TLSv1.2." },{ keyword: "TLSv1-3", description: "TLSv1.3." }], "default"), availableWhen: fazOn },
    { ...count("conn-timeout", "FortiAnalyzer connection time-out in seconds (for status and log buffer).", 1, 3600, 10), availableWhen: fazOn },
    { ...count("monitor-keepalive-period", "Time between OFTP keepalives in seconds (for status and log buffer).", 1, 120, 5), availableWhen: fazOn },
    { ...count("monitor-failure-retry-period", "Time between FortiAnalyzer connection retries in seconds (for status and log buffer).", 1, 86400, 5), availableWhen: fazOn },
    { ...reference("certificate", "Certificate used to communicate with FortiAnalyzer.", ["vpn certificate local"]), datasourceReference: true, availableWhen: fazOn },
    { ...text("source-ip", "Source IPv4 or IPv6 address used to communicate with FortiAnalyzer."), quoted: false, rejects: sourceAddressOnInterface(), availableWhen: fazOn },
    { ...choice("interface-select-method", "Specify how to select outgoing interface to reach server.", [{ keyword: "auto", description: "Set outgoing interface automatically." },{ keyword: "sdwan", description: "Set outgoing interface by SD-WAN or policy routing rules." },{ keyword: "specify", description: "Set outgoing interface manually." }], "auto"), availableWhen: fazOn },
    count("vrf-select", "VRF ID used for connection to server.", 0, 511, 0),
    { ...choice("upload-option", "Enable/disable logging to hard disk and then uploading to FortiAnalyzer.", [{ keyword: "store-and-upload", description: "Log to hard disk and then upload to FortiAnalyzer." },{ keyword: "realtime", description: "Log directly to FortiAnalyzer in real time." },{ keyword: "1-minute", description: "Log directly to FortiAnalyzer at least every 1 minute." },{ keyword: "5-minute", description: "Log directly to FortiAnalyzer at least every 5 minutes." }], "realtime"), availableWhen: fazOn },
    { ...enable("reliable", "Enable/disable reliable logging to FortiAnalyzer.", true), availableWhen: fazOn },
    { ...choice("priority", "Set log transmission priority.", [{ keyword: "default", description: "Set FortiAnalyzer log transmission priority to default." },{ keyword: "low", description: "Set FortiAnalyzer log transmission priority to low." }], "default"), availableWhen: fazOn },
    { ...count("max-log-rate", "FortiAnalyzer maximum log rate in MBps (0 = unlimited).", 0, 100000, 0), availableWhen: fazOn },
  ],
};

function urlfilterDnsTable(path: string, ipv6: boolean): FortiTableSpec {
  return {
    path: ['system', path],
    kind: 'table',
    keyType: 'name',
    ordered: false,
    scope: 'both',
    accessGroup: 'utmgrp',
    renderOrder: ipv6 ? 499.9172 : 499.9171,
    help: `system ${path}`,
    keyRejects: key => (ipv6 ? isValidIPv6(key) : isValidIPv4(key)) ? null
      : { lines: [ipv6 ? 'invalid ipv6 address' : 'invalid ip address'], code: -8, bare: true },
    attributes: [
      { ...word('address', 'Key.'), readOnly: true },
      enable('status', ipv6 ? 'Enable/disable this server for IPv6 DNS queries.' : 'Enable/disable using this DNS server for IPS URL filter DNS queries.', true),
      ...(ipv6 ? [] : [enable('ipv6-capability', 'Enable/disable this server for IPv6 queries.')]),
    ],
  };
}

export const SYSTEM_IPS_URLFILTER_DNS_GEN2 = urlfilterDnsTable('ips-urlfilter-dns', false);
export const SYSTEM_IPS_URLFILTER_DNS6_GEN2 = urlfilterDnsTable('ips-urlfilter-dns6', true);

export const FIREWALL_TRAFFIC_CLASS_GEN2: FortiTableSpec = {
  path: ['firewall', 'traffic-class'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 499.9301,
  help: 'firewall traffic-class',
  keyRejects: key => (/^\d+$/.test(key) && Number(key) >= 2 && Number(key) <= 31 ? null
    : { lines: [`The class-id value ${key} must be in the range of 2-31.`], code: -61 }),
  attributes: [
    { name: 'class-id', help: 'Class ID to be used by firewall policies.', quoted: false, readOnly: true, parts: [{ name: 'class-id', type: 'INT', description: 'Class ID.', range: [2, 31] }] },
    { ...text('class-name', 'Define the name for this class-id.'), quoted: true, defaultValue: [''] },
  ],
};

export const SYSTEM_SPEED_TEST_SCHEDULE_GEN2: FortiTableSpec = {
  path: ['system', 'speed-test-schedule'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 499.9302,
  help: 'system speed-test-schedule',
  attributes: [
    { ...reference('interface', 'Interface name.', ['system interface']), readOnly: true, datasourceReference: true },
    enable('status', 'Enable/disable scheduled speed test.', true),
    { ...text('diffserv', 'DSCP used for speed test.'), quoted: false, defaultValue: ['000000'] },
    { ...text('server-name', 'Speed test server name.'), quoted: true, defaultValue: [''] },
    choice('mode', 'Protocol Auto(default), TCP or UDP used for speed test.', [{ keyword: 'UDP', description: 'Use UDP for the speed test.' }, { keyword: 'TCP', description: 'Use TCP for the speed test.' }, { keyword: 'Auto', description: 'Choose protocol automatically.' }], 'Auto'),
    { ...refList('schedules', 'Schedules for the interface.', ['firewall schedule recurring', 'firewall schedule onetime']), hidden: true },
    enable('update-inbandwidth', "Enable/disable bypassing interface's inbound bandwidth setting."),
    enable('update-outbandwidth', "Enable/disable bypassing interface's outbound bandwidth setting."),
    count('update-inbandwidth-maximum', 'Maximum downloading bandwidth (kbps) to be used in a speed test.', 0, 16776000, 0),
    count('update-outbandwidth-maximum', 'Maximum uploading bandwidth (kbps) to be used in a speed test.', 0, 16776000, 0),
  ],
};

function isdbOnlyTable(path: string, order: number): FortiTableSpec {
  return {
    path: ['firewall', path],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'both',
    accessGroup: 'fwgrp',
    renderOrder: order,
    help: `firewall ${path}`,
    keyRejects: () => ({ lines: ['entry not found in datasource'], code: -3 }),
    attributes: [
      { name: 'id', help: 'Internet Service ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'Internet Service ID.', range: [0, 4294967295] }] },
    ],
  };
}

export const FIREWALL_INTERNET_SERVICE_ADDITION_GEN2 = isdbOnlyTable('internet-service-addition', 499.9303);
export const FIREWALL_INTERNET_SERVICE_EXTENSION_GEN2 = isdbOnlyTable('internet-service-extension', 499.9304);

const DLP_DICTIONARY_ENTRY: FortiTableSpec = {
  path: ['entries'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 499.9311,
  help: 'DLP dictionary entries.',
  attributes: [
    { ...word('id', 'ID.'), readOnly: true },
    { ...text('type', 'Pattern type to match.'), quoted: false, defaultValue: [''], rejects: () => ({ lines: ['entry not found in datasource'], code: -3 }) },
    { ...text('pattern', 'Pattern to match.'), quoted: true, defaultValue: [''], rejects: (_value, object) => ((object?.effective('type')[0] ?? '') === '' ? { lines: ['node_check_object fail! for pattern is empty.'], code: -56 } : null) },
    { ...enable('repeat', 'Enable/disable repeat match.'), availableWhen: object => object.parentObject()?.effective('match-around')[0] !== 'enable' },
    enable('status', 'Enable/disable this pattern.', true),
    { ...text('comment', 'Optional comments.'), quoted: true, defaultValue: [''] },
  ],
  onCommit(object) {
    return (object.effective('type')[0] ?? '') === '' ? "Attribute 'type' MUST be set." : undefined;
  },
};

export const DLP_DICTIONARY_GEN2: FortiTableSpec = {
  path: ['dlp', 'dictionary'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 499.931,
  help: 'dlp dictionary',
  attributes: [
    { ...word('name', 'Name of table containing the dictionary.'), readOnly: true },
    { name: 'uuid', help: 'Universally Unique Identifier (UUID; automatically assigned but can be manually reset).', quoted: false, parts: [{ name: 'uuid', type: 'WORD', description: 'UUID.' }], rejects: invalidUuid },
    choice('match-type', 'Logical relation between entries (default = match-any).', [{ keyword: 'match-all', description: 'Match all entries.' }, { keyword: 'match-any', description: 'Match any entries.' }], 'match-any'),
    enable('match-around', 'Enable/disable match-around support.'),
    { ...text('comment', 'Optional comments.'), quoted: true, defaultValue: [''] },
  ],
  children: [DLP_DICTIONARY_ENTRY],
};

const DLP_FILE_TYPES = [
  { keyword: '7z', description: 'Match 7-zip files.' },
  { keyword: 'arj', description: 'Match arj compressed files.' },
  { keyword: 'cab', description: 'Match Windows cab files.' },
  { keyword: 'lzh', description: 'Match lzh compressed files.' },
  { keyword: 'rar', description: 'Match rar archives.' },
  { keyword: 'tar', description: 'Match tar files.' },
  { keyword: 'zip', description: 'Match zip files.' },
  { keyword: 'bzip', description: 'Match bzip files.' },
  { keyword: 'gzip', description: 'Match gzip files.' },
  { keyword: 'bzip2', description: 'Match bzip2 files.' },
  { keyword: 'xz', description: 'Match xz files.' },
  { keyword: 'bat', description: 'Match Windows batch files.' },
  { keyword: 'uue', description: 'Match uue files.' },
  { keyword: 'mime', description: 'Match mime files.' },
  { keyword: 'base64', description: 'Match base64 files.' },
  { keyword: 'binhex', description: 'Match binhex files.' },
  { keyword: 'elf', description: 'Match elf files.' },
  { keyword: 'exe', description: 'Match Windows executable files.' },
  { keyword: 'dll', description: 'Match dll files.' },
  { keyword: 'jnlp', description: 'Match jnlp files.' },
  { keyword: 'hta', description: 'Match hta files.' },
  { keyword: 'html', description: 'Match html files.' },
  { keyword: 'jad', description: 'Match jad files.' },
  { keyword: 'class', description: 'Match class files.' },
  { keyword: 'cod', description: 'Match cod files.' },
  { keyword: 'javascript', description: 'Match javascript files.' },
  { keyword: 'msoffice', description: 'Match legacy MS-Office files. doc, ppt, and xls.' },
  { keyword: 'msofficex', description: 'Match MS-Office XML files. docm, docx, pptm, pptx, xlsm, and xlsx.' },
  { keyword: 'fsg', description: 'Match fsg files.' },
  { keyword: 'upx', description: 'Match upx files.' },
  { keyword: 'petite', description: 'Match petite files.' },
  { keyword: 'aspack', description: 'Match aspack files.' },
  { keyword: 'sis', description: 'Match sis files.' },
  { keyword: 'hlp', description: 'Match Windows help files.' },
  { keyword: 'activemime', description: 'Match activemime files.' },
  { keyword: 'jpeg', description: 'Match jpeg files.' },
  { keyword: 'gif', description: 'Match gif files.' },
  { keyword: 'tiff', description: 'Match tiff files.' },
  { keyword: 'png', description: 'Match png files.' },
  { keyword: 'bmp', description: 'Match bmp files.' },
  { keyword: 'unknown', description: 'Match unknown files.' },
  { keyword: 'mpeg', description: 'Match mpeg files.' },
  { keyword: 'mov', description: 'Match mov files.' },
  { keyword: 'mp3', description: 'Match mp3 files.' },
  { keyword: 'wma', description: 'Match wma files.' },
  { keyword: 'wav', description: 'Match wav files.' },
  { keyword: 'pdf', description: 'Match Acrobat PDF files.' },
  { keyword: 'avi', description: 'Match avi files.' },
  { keyword: 'rm', description: 'Match rm files.' },
  { keyword: 'torrent', description: 'Match torrent files.' },
  { keyword: 'hibun', description: 'Match special-file-23-support files.' },
  { keyword: 'msi', description: 'Match Windows Installer msi files.' },
  { keyword: 'mach-o', description: 'Match Mach object files.' },
  { keyword: 'dmg', description: 'Match Apple disk image files.' },
  { keyword: '.net', description: 'Match .NET files.' },
  { keyword: 'xar', description: 'Match xar archive files.' },
  { keyword: 'chm', description: 'Match Windows compiled HTML help files.' },
  { keyword: 'iso', description: 'Match ISO archive files.' },
  { keyword: 'crx', description: 'Match Chrome extension files.' },
  { keyword: 'flac', description: 'Match flac files.' },
  { keyword: 'registry', description: 'Match registry files.' },
  { keyword: 'hwp', description: 'Match hwp files.' },
  { keyword: 'rpm', description: 'Match rpm files.' },
  { keyword: 'genscript', description: 'Match generic script files.' },
  { keyword: 'python', description: 'Match python files.' },
  { keyword: 'c/cpp', description: 'Match c/cpp files.' },
  { keyword: 'pfile', description: 'Match pfile files.' },
  { keyword: 'lzip', description: 'Match lzip files.' },
  { keyword: 'wasm', description: 'Match WebAssembly files.' },
  { keyword: 'sylk', description: 'Match Microsoft symbolic link files.' },
  { keyword: 'shellscript', description: 'Match shell script files.' },
];

const DLP_FILEPATTERN_ENTRY: FortiTableSpec = {
  path: ['entries'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 499.9321,
  help: 'Configure file patterns used by DLP blocking.',
  attributes: [
    { ...word('pattern', 'Add a file name pattern.'), readOnly: true },
    choice('filter-type', 'Filter by file name pattern or by file type.', [{ keyword: 'pattern', description: 'Filter by file name pattern.' }, { keyword: 'type', description: 'Filter by file type.' }], 'pattern'),
    { ...choice('file-type', 'Select a file type.', DLP_FILE_TYPES, 'unknown'), availableWhen: (object) => object.effective('filter-type')[0] === 'type' },
  ],
};

export const DLP_FILEPATTERN_GEN2: FortiTableSpec = {
  path: ['dlp', 'filepattern'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 499.932,
  help: 'dlp filepattern',
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text('name', 'Name of table containing the file pattern list.'), quoted: true, defaultValue: [''] },
    { ...text('comment', 'Optional comments.'), quoted: true, defaultValue: [''] },
  ],
  children: [DLP_FILEPATTERN_ENTRY],
  onCommit(object) {
    return (object.effective('name')[0] ?? '') === '' ? "Attribute 'name' MUST be set." : undefined;
  },
};

function urlRejection(name: string): (value: string) => FortiRejection | null {
  return (value) => (/^https?:\/\//.test(value) ? null
    : { lines: ['Invalid URL. Should start with http:// or https://', `node_check_object fail! for ${name} ${value}`], code: -651 });
}

const CERTIFICATE_RANGE = [{ keyword: 'global', description: 'Global range.' }, { keyword: 'vdom', description: 'VDOM IP address range.' }];
const CERTIFICATE_SOURCE = [
  { keyword: 'factory', description: 'Factory installed certificate.' },
  { keyword: 'user', description: 'User generated certificate.' },
  { keyword: 'bundle', description: 'Bundle file certificate.' },
];

export const VPN_CERTIFICATE_CRL_GEN2: FortiTableSpec = {
  path: ['vpn', 'certificate', 'crl'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'vpngrp',
  renderOrder: 499.9331,
  help: 'vpn certificate crl',
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text('crl', 'Certificate Revocation List as a PEM file.'), quoted: true, unsetWhenEmpty: true },
    choice('range', 'Either global or VDOM IP address range for the certificate.', CERTIFICATE_RANGE, 'global'),
    choice('source', 'Certificate source type.', CERTIFICATE_SOURCE, 'user'),
    { ...reference('update-vdom', 'VDOM for CRL update.', ['system vdom']), datasourceReference: true, defaultValue: ['root'], showDefault: true },
    { ...text('ldap-server', 'LDAP server name for CRL auto-update.'), quoted: true, defaultValue: [''], rejects: value => ({ lines: ['LDAP server does not exist.', `node_check_object fail! for ldap-server ${value}`], code: -651 }) },
    { ...text('http-url', 'HTTP server URL for CRL auto-update.'), quoted: true, defaultValue: [''], rejects: urlRejection('http-url') },
    { ...text('scep-url', 'SCEP server URL for CRL auto-update.'), quoted: true, defaultValue: [''], rejects: urlRejection('scep-url') },
    { ...reference('scep-cert', 'Local certificate for SCEP communication for CRL auto-update.', ['vpn certificate local']), certificateReference: true, defaultValue: ['Fortinet_CA_SSL'], showDefault: true },
    count('update-interval', 'Time in seconds before the FortiGate checks for an updated CRL. Set to 0 to update only when it expires.', 0, 4294967295, 0),
    { ...address('source-ip', 'Source IP address for communications to a HTTP or SCEP CA server.', '0.0.0.0'), rejects: sourceAddressOnInterface() },
  ],
  onCommit(object, context) {
    context.device.applyCrlSource({
      name: object.key, pem: object.effective('crl')[0] ?? '', httpUrl: object.effective('http-url')[0] ?? '',
      updateIntervalSeconds: Number(object.effective('update-interval')[0] ?? 0),
    });
  },
  onDelete(key, context) {
    context.device.removeCrlSource(key);
  },
};

export const VPN_CERTIFICATE_REMOTE_GEN2: FortiTableSpec = {
  path: ['vpn', 'certificate', 'remote'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'vpngrp',
  renderOrder: 499.9332,
  help: 'vpn certificate remote',
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text('remote', 'Remote certificate.'), quoted: true, unsetWhenEmpty: true },
    choice('range', 'Either the global or VDOM IP address range for the remote certificate.', CERTIFICATE_RANGE, 'global'),
    choice('source', 'Remote certificate source type.', CERTIFICATE_SOURCE, 'user'),
  ],
  onCommit(object) {
    return (object.effective('remote')[0] ?? '') === '' ? 'Certificate cannot be empty.\nobject check operator error, -56, discard the setting' : undefined;
  },
};

export const ABSENT_BRANCH2_SPECS: readonly FortiTableSpec[] = [VPN_CERTIFICATE_CRL_GEN2, VPN_CERTIFICATE_REMOTE_GEN2, DLP_DICTIONARY_GEN2, DLP_FILEPATTERN_GEN2, FIREWALL_TRAFFIC_CLASS_GEN2, SYSTEM_SPEED_TEST_SCHEDULE_GEN2, FIREWALL_INTERNET_SERVICE_ADDITION_GEN2, FIREWALL_INTERNET_SERVICE_EXTENSION_GEN2, SYSTEM_IPS_URLFILTER_DNS_GEN2, SYSTEM_IPS_URLFILTER_DNS6_GEN2, LOG_FORTIANALYZER_SETTING_GEN2, SYSTEM_AUTOUPDATE_SCHEDULE_GEN2, FIREWALL_SSH_HOST_KEY_GEN2, FIREWALL_SSH_SETTING_GEN2, LOG_FORTIANALYZER3_SETTING_GEN2, LOG_NULL_DEVICE_SETTING_GEN2, LOG_TACACS_ACCOUNTING2_FILTER_GEN2, LOG_TACACS_ACCOUNTING3_SETTING_GEN2, SYSTEM_AUTOUPDATE_TUNNELING_GEN2, FIREWALL_SSH_LOCAL_CA_GEN2, LOG_FORTIANALYZER_CLOUD_SETTING_GEN2, LOG_FORTIGUARD_SETTING_GEN2, LOG_TACACS_ACCOUNTING_FILTER_GEN2, LOG_TACACS_ACCOUNTING2_SETTING_GEN2, LOG_WEBTRENDS_FILTER_GEN2, SYSTEM_LLDP_NETWORK_POLICY_GEN2, FIREWALL_SSH_LOCAL_KEY_GEN2, LOG_FORTIANALYZER2_SETTING_GEN2, LOG_NULL_DEVICE_FILTER_GEN2, LOG_TACACS_ACCOUNTING_SETTING_GEN2, LOG_TACACS_ACCOUNTING3_FILTER_GEN2, LOG_WEBTRENDS_SETTING_GEN2];
