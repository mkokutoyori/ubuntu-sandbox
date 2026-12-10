import { isValidIPv4 } from '../../../../../core/ip';
import { address, addressMask, choice, count, enable, refList, reference, text, word, type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec } from './types';
import { sourceAddressOnInterface, interfaceWithoutAddress, invalidEmailAddress, invalidHexByte, invalidBase64Data, invalidAddr6Prefix, invalidIpv6Address, unsupportedMacAddress, nodeCheckedAddress, invalidGatewayAddress, invalidIpMaskPair, invalidIpv6Prefix, invalidSignatureHoldTime, signatureHoldHours, invalidUuid, invalidVlanFilter, nonMulticastGroup } from './rejections';
import { PREDEFINED_ENTRY_SETTINGS } from './predefinedValues';

function multiChoice(
  name: string, help: string, values: readonly (readonly [string, string])[], defaults: readonly string[] = [],
): FortiAttributeSpec {
  return {
    name, help, quoted: false, multiValue: true,
    parts: [{ name, type: 'ENUM', description: help, values: values.map(([keyword, description]) => ({ keyword, description })) }],
    defaultValue: [...defaults],
  };
}

export const SYSTEM_ACME_GEN: FortiTableSpec = {
  path: ["system", "acme"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.001,
  help: "system acme",
  attributes: [
    { ...text("interface", "Interface(s) on which the ACME client will listen for challenges."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("source-ip", "Source IPv4 address used to connect to the ACME server."), quoted: true, defaultValue: ["0.0.0.0"] },
    { ...text("source-ip6", "Source IPv6 address used to connect to the ACME server."), quoted: true, defaultValue: ["::"] },
  ],
};

export const SYSTEM_ALIAS_GEN: FortiTableSpec = {
  path: ["system", "alias"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.002,
  help: "system alias",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("command", "Command list to execute."), quoted: true },
  ],
};

export const SYSTEM_AUTO_SCRIPT_GEN: FortiTableSpec = {
  path: ["system", "auto-script"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.003,
  help: "system auto-script",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    count("interval", "Repeat interval in seconds.", 0, 31557600, 0),
    count("repeat", "Number of times to repeat this script (0 = infinite).", 0, 65535, 1),
    choice("start", "Script starting mode.", [{ keyword: "manual", description: "Starting manually." },{ keyword: "auto", description: "Starting automatically." }], "manual"),
    { ...text("script", "List of FortiOS CLI commands to repeat."), quoted: true },
    count("output-size", "Number of megabytes to limit script output to (10 - 1024, default = 10).", 10, 1024, 10),
    count("timeout", "Maximum running time for this script in seconds (0 = no timeout).", 0, 300, 0),
  ],
  onCommit(object) {
    if ((object.effective("script")[0] ?? '') === '') return "Script can not be empty.\nobject check operator error, -56, discard the setting";
    return undefined;
  },
};

const statusIsEnabled = (object: FortiObjectView): boolean => object.effective('status')[0] === 'enable';

export const SYSTEM_CSF_GEN: FortiTableSpec = {
  path: ["system", "csf"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.004,
  help: "system csf",
  attributes: [
    enable("status", "Enable/disable Security Fabric."),
    { ...text("uid", "Unique ID of the current CSF node"), quoted: true, defaultValue: [""], availableWhen: statusIsEnabled },
    { ...text("upstream", "IP/FQDN of the FortiGate upstream from this FortiGate in the Security Fabric."), quoted: true, defaultValue: [""], availableWhen: statusIsEnabled },
    { ...address("source-ip", "Source IP address for communication with the upstream FortiGate.", "0.0.0.0"), rejects: nodeCheckedAddress("source-ip"), availableWhen: statusIsEnabled },
    { ...choice('upstream-interface-select-method', 'Specify how to select outgoing interface to reach server.', [{ keyword: 'auto', description: 'auto' }, { keyword: 'sdwan', description: 'sdwan' }, { keyword: 'specify', description: 'specify' }], 'auto'), availableWhen: statusIsEnabled },
    { ...count("upstream-port", "The port number to use to communicate with the FortiGate upstream from this FortiGate in the Security Fabric (1 - 65535, default = 8013).", 1, 65535, 8013), availableWhen: statusIsEnabled },
    { ...text("group-name", "Security Fabric group name. All FortiGates in a Security Fabric must have the same group name."), quoted: true, defaultValue: [""], availableWhen: statusIsEnabled },
    { ...enable("accept-auth-by-cert", "Accept connections with unknown certificates and ask admin for approval.", true), availableWhen: statusIsEnabled },
    { ...enable("log-unification", "Enable/disable broadcast of discovery messages for log unification.", true), availableWhen: statusIsEnabled },
    { ...choice('authorization-request-type', 'Authorization request type.', [{ keyword: 'serial', description: 'serial' }, { keyword: 'certificate', description: 'certificate' }], 'serial'), availableWhen: statusIsEnabled },
    { ...count("fabric-workers", "Number of worker processes for Security Fabric daemon (1 - 4, default = 2).", 1, 4, 2), availableWhen: statusIsEnabled },
    { ...enable("downstream-access", "Enable/disable downstream device access to this device's configuration and data."), availableWhen: statusIsEnabled },
    { ...enable("legacy-authentication", "Enable/disable legacy authentication."), availableWhen: statusIsEnabled },
    { ...choice('fabric-object-unification', 'Fabric CMDB Object Unification.', [{ keyword: 'default', description: 'default' }, { keyword: 'local', description: 'local' }], 'default'), availableWhen: statusIsEnabled },
    enable("forticloud-account-enforcement", "Fabric FortiCloud account unification.", true),
    { ...enable("file-mgmt", "Enable/disable Security Fabric daemon file management.", true), availableWhen: statusIsEnabled },
    { ...count("file-quota", "Maximum amount of memory that can be used by the daemon files (in bytes).", 0, 4294967295, 0), availableWhen: statusIsEnabled },
    { ...count("file-quota-warning", "Warn when the set percentage of quota has been used (1 - 99, default = 90).", 1, 99, 90), availableWhen: statusIsEnabled },
  ],
  onCommit(object) {
    if ((object.effective("status")[0] ?? '') === '') return "Attribute 'status' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_DEVICE_UPGRADE_GEN: FortiTableSpec = {
  path: ["system", "device-upgrade"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.005,
  help: "system device-upgrade",
  attributes: [
    { ...word("serial", 'Key.'), readOnly: true },
    { ...reference("vdom", "Limit upgrade to this virtual domain (VDOM).", ["system vdom"]), datasourceReference: true },
    choice("status", "Current status of the upgrade.", [{ keyword: "disabled", description: "No federated upgrade has been configured." },{ keyword: "initialized", description: "The upgrade has been configured." },{ keyword: "downloading", description: "The image is downloading in preparation for the upgrade." },{ keyword: "device-disconnected", description: "The image downloads are complete, but one or more devices have disconnected." },{ keyword: "ready", description: "The image download finished and the upgrade is pending." },{ keyword: "coordinating", description: "The upgrade is coordinating with other running upgrades." },{ keyword: "staging", description: "The upgrade is confirmed and images are being staged." },{ keyword: "final-check", description: "The upgrade is ready and final checks are in progress." },{ keyword: "upgrade-devices", description: "The upgrade is ready and devices are being rebooted." },{ keyword: "cancelled", description: "The upgrade was cancelled due to the tree not being ready." },{ keyword: "confirmed", description: "The upgrade was confirmed and reboots are running." },{ keyword: "done", description: "The upgrade completed successfully." },{ keyword: "failed", description: "The upgrade failed due to a local issue." }], "disabled"),
    count("next-path-index", "The index of the next image to upgrade to.", 0, 10, 0),
    { ...text("initial-version", "Firmware version when the upgrade was set up."), quoted: true, defaultValue: ["0-0-0-0"] },
    { ...text("starter-admin", "Admin that started the upgrade."), quoted: true },
    choice("timing", "Run immediately or at a scheduled time.", [{ keyword: "immediate", description: "Begin the upgrade immediately." },{ keyword: "scheduled", description: "Begin the upgrade at a configured time." }], "immediate"),
    count("maximum-minutes", "Maximum number of minutes to allow for immediate upgrade preparation.", 5, 10080, 15),
    { ...text("setup-time", "Upgrade preparation start time in UTC (hh:mm yyyy/mm/dd UTC)."), quoted: true, defaultValue: ["00:00 1900/01/01 UTC"] },
    { ...text("upgrade-path", "Fortinet OS image versions to upgrade through in major-minor-patch format, such as 7-0-4."), quoted: true },
    choice("device-type", "Fortinet device type.", [{ keyword: "fortigate", description: "This device is a FortiGate." },{ keyword: "fortiswitch", description: "This device is a FortiSwitch." },{ keyword: "fortiap", description: "This device is a FortiAP." },{ keyword: "fortiextender", description: "This device is a FortiExtender." }], "fortigate"),
  ],
  onCommit(object) {
    if ((object.effective("status")[0] ?? '') === '') return "Attribute 'status' MUST be set."; if ((object.effective("next-path-index")[0] ?? '') === '') return "Attribute 'next-path-index' MUST be set."; if ((object.effective("timing")[0] ?? '') === '') return "Attribute 'timing' MUST be set."; if ((object.effective("maximum-minutes")[0] ?? '') === '') return "Attribute 'maximum-minutes' MUST be set."; if ((object.effective("setup-time")[0] ?? '') === '') return "Attribute 'setup-time' MUST be set."; if ((object.effective("upgrade-path")[0] ?? '') === '') return "Attribute 'upgrade-path' MUST be set."; if ((object.effective("device-type")[0] ?? '') === '') return "Attribute 'device-type' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_EVPN_GEN: FortiTableSpec = {
  path: ["system", "evpn"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.006,
  help: "system evpn",
  attributes: [
    { name: "id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("rd", "Route Distinguisher: AA:NN|A.B.C.D:NN."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("import-rt", "List of import route targets."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("export-rt", "List of export route targets."), quoted: true, multiValue: true, defaultValue: [] },
    enable("ip-local-learning", "Enable/disable IP address local learning."),
    enable("arp-suppression", "Enable/disable ARP suppression."),
  ],
};

export const SYSTEM_FEDERATED_UPGRADE_GEN: FortiTableSpec = {
  path: ["system", "federated-upgrade"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.007,
  help: "system federated-upgrade",
  attributes: [
    choice("status", "Current status of the upgrade.", [{ keyword: "disabled", description: "No federated upgrade has been configured." },{ keyword: "initialized", description: "The upgrade has been configured." },{ keyword: "downloading", description: "The image is downloading in preparation for the upgrade." },{ keyword: "device-disconnected", description: "The image downloads are complete, but one or more devices have disconnected." },{ keyword: "ready", description: "The image download finished and the upgrade is pending." },{ keyword: "coordinating", description: "The upgrade is coordinating with other running upgrades." },{ keyword: "staging", description: "The upgrade is confirmed and images are being staged." },{ keyword: "final-check", description: "The upgrade is ready and final checks are in progress." },{ keyword: "upgrade-devices", description: "The upgrade is ready and devices are being rebooted." },{ keyword: "cancelled", description: "The upgrade was cancelled due to the tree not being ready." },{ keyword: "confirmed", description: "The upgrade was confirmed and reboots are running." },{ keyword: "done", description: "The upgrade completed successfully." },{ keyword: "failed", description: "The upgrade failed due to a local issue." }], "disabled"),
    count("upgrade-id", "Unique identifier for this upgrade.", 0, 4294967295, 0),
    count("next-path-index", "The index of the next image to upgrade to.", 0, 10, 0),
    enable("ignore-signing-errors", "Allow/reject use of FortiGate firmware images that are unsigned."),
    { ...text("initial-version", "Firmware version when the upgrade was set up."), quoted: true, defaultValue: ["0-0-0-0"] },
    { ...text("starter-admin", "Admin that started the upgrade."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("status")[0] ?? '') === '') return "Attribute 'status' MUST be set."; if ((object.effective("next-path-index")[0] ?? '') === '') return "Attribute 'next-path-index' MUST be set.";
    return undefined;
  },
};

const sandboxOn = (object: FortiObjectView): boolean => object.effective('status')[0] === 'enable';

export const SYSTEM_FORTISANDBOX_GEN: FortiTableSpec = {
  path: ["system", "fortisandbox"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.008,
  help: "system fortisandbox",
  attributes: [
    enable("status", "Enable/disable FortiSandbox."),
    { ...enable("forticloud", "Enable/disable FortiSandbox Cloud."), availableWhen: sandboxOn },
    { ...enable("inline-scan", "Enable/disable FortiSandbox inline scan."), availableWhen: sandboxOn },
    { ...text("server", "Server address of FortiSandbox."), quoted: false , availableWhen: sandboxOn },
    { ...text("source-ip", "Source IP address for communications to FortiSandbox."), quoted: false, rejects: sourceAddressOnInterface() , availableWhen: sandboxOn },
    { ...choice("interface-select-method", "Specify how to select outgoing interface to reach server.", [{ keyword: "auto", description: "Set outgoing interface automatically." },{ keyword: "sdwan", description: "Set outgoing interface by SD-WAN or policy routing rules." },{ keyword: "specify", description: "Set outgoing interface manually." }], "auto"), availableWhen: sandboxOn },
    { ...count("vrf-select", "VRF ID used for connection to server.", 0, 511, 0), availableWhen: sandboxOn },
    { ...choice("enc-algorithm", "Configure the level of SSL protection for secure communication with FortiSandbox.", [{ keyword: "default", description: "SSL communication with high and medium encryption algorithms." },{ keyword: "low", description: "SSL communication with low encryption algorithms." }], "low"), availableWhen: sandboxOn },
    { ...choice("ssl-min-proto-version", "Minimum supported protocol version for SSL/TLS connections (default is to follow system global setting).", [{ keyword: "default", description: "Follow system global setting." },{ keyword: "SSLv3", description: "SSLv3." },{ keyword: "TLSv1", description: "TLSv1." },{ keyword: "TLSv1-1", description: "TLSv1.1." },{ keyword: "TLSv1-2", description: "TLSv1.2." },{ keyword: "TLSv1-3", description: "TLSv1.3." }], "default"), availableWhen: sandboxOn },
    { ...text("email", "Notifier email address."), quoted: true, rejects: invalidEmailAddress },
    { ...reference("ca", "The CA that signs the FortiSandbox certificate.", ["vpn certificate ca"]), datasourceReference: true, availableWhen: sandboxOn },
    { ...text("cn", "The CN of the FortiSandbox certificate."), availableWhen: sandboxOn },
  ],
};

export const SYSTEM_GENEVE_GEN: FortiTableSpec = {
  path: ["system", "geneve"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.009,
  help: "system geneve",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...reference("interface", "Outgoing interface for GENEVE encapsulated traffic.", ["system interface"]), datasourceReference: true },
    count("vni", "GENEVE network ID.", 0, 16777215, 0),
    choice("type", "GENEVE type.", [{ keyword: "ethernet", description: "Internal packet includes Ethernet header." },{ keyword: "ppp", description: "Internal packet does not include Ethernet header." }], "ethernet"),
    choice("ip-version", "IP version to use for the GENEVE interface and so for communication over the GENEVE. IPv4 or IPv6 unicast.", [{ keyword: "ipv4-unicast", description: "Use IPv4 unicast addressing over the GENEVE." },{ keyword: "ipv6-unicast", description: "Use IPv6 unicast addressing over the GENEVE." }], "ipv4-unicast"),
    { ...text("remote-ip", "IPv4 address of the GENEVE interface on the device at the remote end of the GENEVE."), quoted: true, defaultValue: ["0.0.0.0"] },
    count("dstport", "GENEVE destination port (1 - 65535, default = 6081).", 1, 65535, 6081),
  ],
  onCommit(object) {
    if ((object.effective("interface")[0] ?? '') === '') return "Attribute 'interface' MUST be set."; if ((object.effective("vni")[0] ?? '') === '') return "Attribute 'vni' MUST be set."; if ((object.effective("type")[0] ?? '') === '') return "Attribute 'type' MUST be set."; if ((object.effective("ip-version")[0] ?? '') === '') return "Attribute 'ip-version' MUST be set."; if ((object.effective("remote-ip")[0] ?? '') === '') return "Attribute 'remote-ip' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_IPS_GEN: FortiTableSpec = {
  path: ["system", "ips"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.010,
  help: "system ips",
  attributes: [
    { ...text("signature-hold-time", "Time to hold and monitor IPS signatures. Format <#d##h> (day range: 0 - 7, hour range: 0 - 23, max hold time: 7d0h, default hold time: 0d0h)."), quoted: false, defaultValue: ["0h"], rejects: invalidSignatureHoldTime },
    { ...enable("override-signature-hold-by-id", "Enable/disable override of hold time for specific signatures by ID."), availableWhen: object => signatureHoldHours(object.effective("signature-hold-time")[0] ?? "0h") > 0 },
  ],
};

export const SYSTEM_IPSEC_AGGREGATE_GEN: FortiTableSpec = {
  path: ["system", "ipsec-aggregate"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.011,
  help: "system ipsec-aggregate",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("member", "Member tunnels of the aggregate."), quoted: true, multiValue: true, defaultValue: [] },
    choice("algorithm", "Frame distribution algorithm.", [{ keyword: "L3", description: "Use layer 3 address for distribution." },{ keyword: "L4", description: "Use layer 4 information for distribution." },{ keyword: "round-robin", description: "Per-packet round-robin distribution." },{ keyword: "redundant", description: "Use first tunnel that is up for all traffic." },{ keyword: "weighted-round-robin", description: "Weighted round-robin distribution." }], "round-robin"),
  ],
  onCommit(object) {
    if ((object.effective("member")[0] ?? '') === '') return "Attribute 'member' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_MOBILE_TUNNEL_GEN: FortiTableSpec = {
  path: ["system", "mobile-tunnel"],
  fullShowsEmpty: true,
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.012,
  help: "system mobile-tunnel",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    enable("status", "Enable/disable this mobile tunnel.", true),
    { ...reference("roaming-interface", "Select the associated interface name from available options.", ["system interface"]), datasourceReference: true },
    { ...address("home-agent", "IPv4 address of the NEMO HA (Format: xxx.xxx.xxx.xxx).", "0.0.0.0"), rejects: value => (isValidIPv4(value) ? null : { lines: ["invalid home agent address!", `node_check_object fail! for home-agent ${value}`], code: -61 }) },
    address("home-address", "Home IP address (Format: xxx.xxx.xxx.xxx).", "0.0.0.0"),
    count("renew-interval", "Time before lifetime expiration to send NMMO HA re-registration (5 - 60, default = 60).", 5, 60, 60),
    count("lifetime", "NMMO HA registration request lifetime (180 - 65535 sec, default = 65535).", 180, 65535, 65535),
    count("reg-interval", "NMMO HA registration interval (5 - 300, default = 5).", 5, 300, 5),
    count("reg-retry", "Maximum number of NMMO HA registration retries (1 to 30, default = 3).", 1, 30, 3),
    count("n-mhae-spi", "NEMO authentication SPI (default: 256).", 0, 4294967295, 256),
    choice("n-mhae-key-type", "NEMO authentication key type (ASCII or base64).", [{ keyword: "ascii", description: "Type the key as a ASCII string." },{ keyword: "base64", description: "Type the key encoded in base64." }], "ascii"),
    { ...text("n-mhae-key", "NEMO authentication key."), quoted: false, secret: true },
    choice("hash-algorithm", "Hash Algorithm (Keyed MD5).", [{ keyword: "hmac-md5", description: "Keyed MD5." }], "hmac-md5"),
    choice("tunnel-mode", "NEMO tunnel mode (GRE tunnel).", [{ keyword: "gre", description: "GRE tunnel." }], "gre"),
  ],
  onCommit(object) {
    if ((object.effective("roaming-interface")[0] ?? '') === '') return "Attribute 'roaming-interface' MUST be set."; if ((object.effective("home-agent")[0] ?? '') === '') return "Attribute 'home-agent' MUST be set."; if ((object.effective("renew-interval")[0] ?? '') === '') return "Attribute 'renew-interval' MUST be set."; if ((object.effective("lifetime")[0] ?? '') === '') return "Attribute 'lifetime' MUST be set."; if ((object.effective("reg-interval")[0] ?? '') === '') return "Attribute 'reg-interval' MUST be set."; if ((object.effective("reg-retry")[0] ?? '') === '') return "Attribute 'reg-retry' MUST be set."; if ((object.effective("n-mhae-spi")[0] ?? '') === '') return "Attribute 'n-mhae-spi' MUST be set."; if ((object.effective("n-mhae-key-type")[0] ?? '') === '') return "Attribute 'n-mhae-key-type' MUST be set."; if ((object.effective("hash-algorithm")[0] ?? '') === '') return "Attribute 'hash-algorithm' MUST be set."; if ((object.effective("tunnel-mode")[0] ?? '') === '') return "Attribute 'tunnel-mode' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_OBJECT_TAGGING_GEN: FortiTableSpec = {
  path: ["system", "object-tagging"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.013,
  help: "system object-tagging",
  attributes: [
    { ...word("category", 'Key.'), readOnly: true },
    choice("address", "Address.", [{ keyword: "disable", description: "Disable." },{ keyword: "mandatory", description: "Mandatory." },{ keyword: "optional", description: "Optional." }], "optional"),
    choice("device", "Device.", [{ keyword: "disable", description: "Disable." },{ keyword: "mandatory", description: "Mandatory." },{ keyword: "optional", description: "Optional." }], "optional"),
    choice("interface", "Interface.", [{ keyword: "disable", description: "Disable." },{ keyword: "mandatory", description: "Mandatory." },{ keyword: "optional", description: "Optional." }], "optional"),
    enable("multiple", "Allow multiple tag selection.", true),
    count("color", "Color of icon on the GUI.", 0, 32, 0),
    { ...text("tags", "Tags."), quoted: true, multiValue: true, defaultValue: [] },
  ],
};

export const SYSTEM_PPPOE_INTERFACE_GEN: FortiTableSpec = {
  path: ["system", "pppoe-interface"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.014,
  help: "system pppoe-interface",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    enable("dial-on-demand", "Enable/disable dial on demand to dial the PPPoE interface when packets are routed to the PPPoE interface."),
    enable("ipv6", "Enable/disable IPv6 Control Protocol (IPv6CP)."),
    { ...reference("device", "Name for the physical interface.", ["system interface"]), datasourceReference: true },
    { ...text("username", "User name."), quoted: true },
    { ...text("password", "Enter the password."), quoted: true, defaultValue: ["ENC pZe9VBOoz++yRA1JIbAQEofCRPl4s1nd+/yz5BYvVavYyupDGdkyv2kiXP9qoHEh61W08kBihwcO9DlSGuNz2QPs7i3kgJjoqVF6vRI/xdsQX0Xw2Yq8Zymt0qOH9quGxQb4FzCwX7fwdLve4cnQHidU4LpcyJMG2YSyY7dLEDBcow+n4tgTyC9RVB4RrQrv4wEhHFlmMjY3dkVA"] },
    choice("pppoe-egress-cos", "CoS in VLAN tag for outgoing PPPoE/PPP packets.", [{ keyword: "cos0", description: "CoS 0." },{ keyword: "cos1", description: "CoS 1." },{ keyword: "cos2", description: "CoS 2." },{ keyword: "cos3", description: "CoS 3." },{ keyword: "cos4", description: "CoS 4." },{ keyword: "cos5", description: "CoS 5." },{ keyword: "cos6", description: "CoS 6." },{ keyword: "cos7", description: "CoS 7." }], "cos0"),
    choice("auth-type", "PPP authentication type to use.", [{ keyword: "auto", description: "Automatically choose the authentication method." },{ keyword: "pap", description: "PAP authentication." },{ keyword: "chap", description: "CHAP authentication." },{ keyword: "mschapv1", description: "MS-CHAPv1 authentication." },{ keyword: "mschapv2", description: "MS-CHAPv2 authentication." }], "auto"),
    { ...text("ipunnumbered", "PPPoE unnumbered IP."), quoted: true, defaultValue: ["0.0.0.0"] },
    count("disc-retry-timeout", "PPPoE discovery init timeout value in (0-4294967295 sec).", 0, 4294967295, 1),
    count("padt-retry-timeout", "PPPoE terminate timeout value in (0-4294967295 sec).", 0, 4294967295, 1),
    { ...text("service-name", "PPPoE service name."), quoted: true },
    { ...text("ac-name", "PPPoE AC name."), quoted: true },
    count("lcp-echo-interval", "Time in seconds between PPPoE Link Control Protocol (LCP) echo requests.", 0, 32767, 5),
    count("lcp-max-echo-fails", "Maximum missed LCP echo messages before disconnect.", 0, 32767, 3),
  ],
  onCommit(object) {
    if ((object.effective("device")[0] ?? '') === '') return "Attribute 'device' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_RESOURCE_LIMITS_GEN: FortiTableSpec = {
  path: ["system", "resource-limits"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.015,
  help: "system resource-limits",
  attributes: [
    { ...text("session", "Maximum number of sessions."), quoted: true, defaultValue: ["0"] },
    { ...text("ipsec-phase1", "Maximum number of VPN IPsec phase1 tunnels."), quoted: true, defaultValue: ["200"] },
    { ...text("ipsec-phase2", "Maximum number of VPN IPsec phase2 tunnels."), quoted: true, defaultValue: ["200"] },
    { ...text("ipsec-phase1-interface", "Maximum number of VPN IPsec phase1 interface tunnels."), quoted: true, defaultValue: ["0"] },
    { ...text("ipsec-phase2-interface", "Maximum number of VPN IPsec phase2 interface tunnels."), quoted: true, defaultValue: ["0"] },
    { ...text("dialup-tunnel", "Maximum number of dial-up tunnels."), quoted: true, defaultValue: ["0"] },
    { ...text("firewall-policy", "Maximum number of firewall policies (policy, DoS-policy4, DoS-policy6, multicast)."), quoted: true, defaultValue: ["1032"] },
    { ...text("firewall-address", "Maximum number of firewall addresses (IPv4, IPv6, multicast)."), quoted: true, defaultValue: ["11024"] },
    { ...text("firewall-addrgrp", "Maximum number of firewall address groups (IPv4, IPv6)."), quoted: true, defaultValue: ["5000"] },
    { ...text("custom-service", "Maximum number of firewall custom services."), quoted: true, defaultValue: ["0"] },
    { ...text("service-group", "Maximum number of firewall service groups."), quoted: true, defaultValue: ["0"] },
    { ...text("onetime-schedule", "Maximum number of firewall one-time schedules."), quoted: true, defaultValue: ["0"] },
    { ...text("recurring-schedule", "Maximum number of firewall recurring schedules."), quoted: true, defaultValue: ["0"] },
    { ...text("user", "Maximum number of local users."), quoted: true, defaultValue: ["0"] },
    { ...text("user-group", "Maximum number of user groups."), quoted: true, defaultValue: ["0"] },
    { ...text("sslvpn", "Maximum number of SSL-VPN."), quoted: true, defaultValue: ["0"] },
    { ...text("proxy", "Maximum number of concurrent proxy users."), quoted: true, defaultValue: ["128000"] },
    { ...text("log-disk-quota", "Log disk quota in megabytes (MB)."), quoted: true, defaultValue: ["22581"] },
  ],
};

export const SYSTEM_SDN_PROXY_GEN: FortiTableSpec = {
  path: ["system", "sdn-proxy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.016,
  help: "system sdn-proxy",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    choice("type", "Type of SDN proxy.", [{ keyword: "general", description: "General HTTP proxy." },{ keyword: "fortimanager", description: "FortiManager SDN proxy." }], "general"),
    { ...text("server", "Server address of the SDN proxy."), quoted: true },
    count("server-port", "Port number of the SDN proxy.", 0, 65535, 0),
    { ...text("username", "SDN proxy username."), quoted: true },
    { ...text("password", "SDN proxy password."), quoted: true, defaultValue: ["ENC -1ZIH/Urjk2V6ZkbI9EQe1ogk9e5E="] },
  ],
  onCommit(object) {
    if ((object.effective("type")[0] ?? '') === '') return "Attribute 'type' MUST be set."; if ((object.effective("server")[0] ?? '') === '') return "Attribute 'server' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_SMS_SERVER_GEN: FortiTableSpec = {
  path: ["system", "sms-server"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.017,
  help: "system sms-server",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("mail-server", "Email-to-SMS server domain name."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("mail-server")[0] ?? '') === '') return "Attribute 'mail-server' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_SSO_ADMIN_GEN: FortiTableSpec = {
  path: ["system", "sso-admin"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.018,
  help: "system sso-admin",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...reference("accprofile", "SSO admin user access profile.", ["system accprofile"]), datasourceReference: true },
    { ...text("vdom", "Virtual domain(s) that the administrator can access."), quoted: true, multiValue: true, defaultValue: [] },
  ],
  onCommit(object) {
    if ((object.effective("accprofile")[0] ?? '') === '') return "Attribute 'accprofile' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_STANDALONE_CLUSTER_GEN: FortiTableSpec = {
  path: ["system", "standalone-cluster"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.019,
  help: "system standalone-cluster",
  attributes: [
    count("standalone-group-id", "Cluster group ID (0 - 255). Must be the same for all members.", 0, 255, 0),
    count("group-member-id", "Cluster member ID (0 - 15).", 0, 15, 0),
    choice("layer2-connection", "Indicate whether layer 2 connections are present among FGSP members.", [{ keyword: "available", description: "There exist layer 2 connections among FGSP members." },{ keyword: "unavailable", description: "There does not exist layer 2 connection among FGSP members." }], "unavailable"),
    { ...text("session-sync-dev", "Offload session-sync process to kernel and sync sessions using connected interface(s) directly."), quoted: true },
    enable("encryption", "Enable/disable encryption when synchronizing sessions."),
    choice("asymmetric-traffic-control", "Asymmetric traffic control mode.", [{ keyword: "cps-preferred", description: "Connection per second (CPS) preferred." },{ keyword: "strict-anti-replay", description: "Strict anti-replay check." }], "cps-preferred"),
    { ...text("monitor-interface", "Configure a list of interfaces on which to monitor itself. Monitoring is performed on the status of the interface."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("pingsvr-monitor-interface", "List of pingsvr monitor interface to check for remote IP monitoring."), quoted: true, multiValue: true, defaultValue: [] },
  ],
};

export const SYSTEM_VDOM_EXCEPTION_GEN: FortiTableSpec = {
  path: ["system", "vdom-exception"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.020,
  help: "system vdom-exception",
  attributes: [
    { name: "id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    multiChoice("object", "Name of the configuration object that can be configured independently for all VDOMs.", [["log.fortianalyzer.setting", "log.fortianalyzer.setting"],["log.fortianalyzer.override-setting", "log.fortianalyzer.override-setting"],["log.fortianalyzer2.setting", "log.fortianalyzer2.setting"],["log.fortianalyzer2.override-setting", "log.fortianalyzer2.override-setting"],["log.fortianalyzer3.setting", "log.fortianalyzer3.setting"],["log.fortianalyzer3.override-setting", "log.fortianalyzer3.override-setting"],["log.fortianalyzer-cloud.setting", "log.fortianalyzer-cloud.setting"],["log.fortianalyzer-cloud.override-setting", "log.fortianalyzer-cloud.override-setting"],["log.syslogd.setting", "log.syslogd.setting"],["log.syslogd.override-setting", "log.syslogd.override-setting"],["log.syslogd2.setting", "log.syslogd2.setting"],["log.syslogd2.override-setting", "log.syslogd2.override-setting"],["log.syslogd3.setting", "log.syslogd3.setting"],["log.syslogd3.override-setting", "log.syslogd3.override-setting"],["log.syslogd4.setting", "log.syslogd4.setting"],["log.syslogd4.override-setting", "log.syslogd4.override-setting"],["system.gre-tunnel", "system.gre-tunnel"],["system.central-management", "system.central-management"],["system.csf", "system.csf"],["user.radius", "user.radius"],["system.standalone-cluster", "system.standalone-cluster"],["system.interface", "system.interface"],["vpn.ipsec.phase1-interface", "vpn.ipsec.phase1-interface"],["vpn.ipsec.phase2-interface", "vpn.ipsec.phase2-interface"],["router.bgp", "router.bgp"],["router.route-map", "router.route-map"],["router.prefix-list", "router.prefix-list"],["firewall.ippool", "firewall.ippool"],["firewall.ippool6", "firewall.ippool6"],["router.static", "router.static"],["router.static6", "router.static6"],["firewall.vip", "firewall.vip"],["firewall.vip6", "firewall.vip6"],["system.sdwan", "system.sdwan"],["system.saml", "system.saml"],["router.policy", "router.policy"],["router.policy6", "router.policy6"],["log.syslogd.setting", "log.syslogd.setting"],["log.syslogd.override-setting", "log.syslogd.override-setting"],["firewall.address", "firewall.address"]], []),
  ],
  onCommit(object) {
    if ((object.effective("object")[0] ?? '') === '') return "Attribute 'object' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_WCCP_GEN: FortiTableSpec = {
  path: ["system", "wccp"],
  kind: 'table',
  keyType: 'integer',
  quotedKey: true,
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.021,
  help: "system wccp",
  attributes: [
    { name: "service-id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "service-id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    address("router-id", "IP address known to all cache engines. If all cache engines connect to the same FortiGate interface, use the default 0.0.0.0.", "0.0.0.0"),
    { ...address("group-address", "IP multicast address used by the cache routers. For the FortiGate to ignore multicast WCCP traffic, use the default 0.0.0.0.", "0.0.0.0"), rejects: value => (value === "0.0.0.0" ? null : nonMulticastGroup(value)) },
    { ...addressMask("server-list", "IP addresses and netmasks for up to four cache servers."), unsetWhenEmpty: true, rejects: invalidIpMaskPair },
    choice("server-type", "Cache server type.", [{ keyword: "forward", description: "Forward server." },{ keyword: "proxy", description: "Proxy server." }], "forward"),
    enable("authentication", "Enable/disable MD5 authentication."),
    choice("forward-method", "Method used to forward traffic to the cache servers.", [{ keyword: "GRE", description: "GRE encapsulation." },{ keyword: "L2", description: "L2 rewrite." },{ keyword: "any", description: "GRE or L2." }], "GRE"),
    choice("return-method", "Method used to decline a redirected packet and return it to the FortiGate unit.", [{ keyword: "GRE", description: "GRE encapsulation." },{ keyword: "L2", description: "L2 rewrite." },{ keyword: "any", description: "GRE or L2." }], "GRE"),
    choice("assignment-method", "Hash key assignment preference.", [{ keyword: "HASH", description: "HASH assignment method." },{ keyword: "MASK", description: "MASK assignment method." },{ keyword: "any", description: "HASH or MASK." }], "HASH"),
    { ...text("password", "Password for this WCCP service group."), quoted: true, secret: true, availableWhen: object => object.effective("authentication")[0] === 'enable' },
  ],
};

export const ROUTER_BFD6_GEN: FortiTableSpec = {
  path: ["router", "bfd6"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 49.9,
  help: "router bfd6",
  attributes: [],
};

export const ROUTER_MULTICAST6_GEN: FortiTableSpec = {
  path: ["router", "multicast6"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 498.022,
  help: "router multicast6",
  attributes: [
    enable("multicast-routing", "Enable/disable IPv6 multicast routing."),
  ],
};

export const ROUTER_RIPNG_GEN: FortiTableSpec = {
  path: ["router", "ripng"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 498.023,
  help: "router ripng",
  attributes: [
    enable("default-information-originate", "Enable/disable generation of default route."),
    count("default-metric", "Default metric.", 1, 16, 1),
    count("max-out-metric", "Maximum metric allowed to output(0 means 'not set').", 0, 15, 0),
    { ...text("passive-interface", "Passive interface configuration."), quoted: true, multiValue: true, defaultValue: [] },
    count("update-timer", "Update timer.", 5, 2147483647, 30),
    count("timeout-timer", "Timeout timer.", 5, 2147483647, 180),
    count("garbage-timer", "Garbage timer.", 5, 2147483647, 120),
  ],
};

export const FIREWALL_ACCESS_PROXY6_GEN: FortiTableSpec = {
  path: ["firewall", "access-proxy6"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.024,
  help: "firewall access-proxy6",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("vip", "Virtual IP name."), quoted: true },
    enable("auth-portal", "Enable/disable authentication portal."),
    enable("log-blocked-traffic", "Enable/disable logging of blocked traffic.", true),
    enable("add-vhost-domain-to-dnsdb", "Enable/disable adding vhost/domain to dnsdb for ztna dox tunnel."),
    enable("svr-pool-multiplex", "Enable/disable server pool multiplexing. Share connected server in HTTP, HTTPS, and web-portal api-gateway.", true),
    count("svr-pool-ttl", "Time-to-live in the server pool for idle connections to servers.", 0, 2147483647, 15),
    count("svr-pool-server-max-request", "Maximum number of requests that servers in server pool handle before disconnecting (default = unlimited).", 0, 2147483647, 0),
    count("svr-pool-server-max-concurrent-request", "Maximum number of concurrent requests that servers in server pool could handle (default = unlimited).", 0, 2147483647, 0),
  ],
  onCommit(object) {
    if ((object.effective("vip")[0] ?? '') === '') return "Attribute 'vip' MUST be set.";
    return undefined;
  },
};

export const FIREWALL_DNSTRANSLATION_GEN: FortiTableSpec = {
  path: ["firewall", "dnstranslation"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.025,
  help: "firewall dnstranslation",
  attributes: [
    { name: "id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("src", "IPv4 address or subnet on the internal network to compare with the resolved address in DNS query replies. If the resolved address matches, the resolved address is substituted with dst."), quoted: true, defaultValue: ["0.0.0.0"] },
    { ...text("dst", "IPv4 address or subnet on the external network to substitute for the resolved address in DNS query replies. Can be single IP address or subnet on the external network, but number of addresses must equal number of mapped IP addresses in src."), quoted: true, defaultValue: ["0.0.0.0"] },
    { ...text("netmask", "If src and dst are subnets rather than single IP addresses, enter the netmask for both src and dst."), quoted: true, defaultValue: ["255.255.255.255"] },
  ],
};

export const FIREWALL_INTERFACE_POLICY6_GEN: FortiTableSpec = {
  path: ["firewall", "interface-policy6"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.026,
  help: "firewall interface-policy6",
  attributes: [
    { name: "policyid", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "policyid", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("uuid", "Universally Unique Identifier (UUID; automatically assigned but can be manually reset)."), quoted: true, defaultValue: ["cde0ca2c-f35f-51f1-36c6-750473220e4c"] },
    enable("status", "Enable/disable this policy.", true),
    { ...text("comments", "Comments."), quoted: true },
    choice("logtraffic", "Logging type to be used in this policy (Options: all | utm | disable, Default: utm).", [{ keyword: "all", description: "Log all sessions accepted or denied by this policy." },{ keyword: "utm", description: "Log traffic that has a security profile applied to it." },{ keyword: "disable", description: "Disable all logging for this policy." }], "utm"),
    { ...reference("interface", "Monitored interface name from available interfaces.", ["system interface"]), datasourceReference: true },
    { ...text("srcaddr6", "IPv6 address object to limit traffic monitoring to network traffic sent from the specified address or range."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("dstaddr6", "IPv6 address object to limit traffic monitoring to network traffic sent to the specified address or range."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("service6", "Service name."), quoted: true, multiValue: true, defaultValue: [] },
    enable("application-list-status", "Enable/disable application control."),
    enable("ips-sensor-status", "Enable/disable IPS."),
    enable("dsri", "Enable/disable DSRI."),
    enable("av-profile-status", "Enable/disable antivirus."),
    enable("webfilter-profile-status", "Enable/disable web filtering."),
    enable("casb-profile-status", "Enable/disable CASB."),
    enable("emailfilter-profile-status", "Enable/disable email filter."),
    enable("dlp-profile-status", "Enable/disable DLP."),
  ],
  onCommit(object) {
    if ((object.effective("interface")[0] ?? '') === '') return "Attribute 'interface' MUST be set."; if ((object.effective("srcaddr6")[0] ?? '') === '') return "Attribute 'srcaddr6' MUST be set."; if ((object.effective("dstaddr6")[0] ?? '') === '') return "Attribute 'dstaddr6' MUST be set.";
    return undefined;
  },
};

export const FIREWALL_INTERNET_SERVICE_CUSTOM_GROUP_GEN: FortiTableSpec = {
  path: ["firewall", "internet-service-custom-group"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.027,
  help: "firewall internet-service-custom-group",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    { ...text("member", "Custom Internet Service group members."), quoted: true, multiValue: true, defaultValue: [] },
  ],
};

export const FIREWALL_MULTICAST_ADDRESS6_GEN: FortiTableSpec = {
  path: ["firewall", "multicast-address6"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.028,
  help: "firewall multicast-address6",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("ip6", "IPv6 address prefix (format: xxxx:xxxx:xxxx:xxxx:xxxx:xxxx:xxxx:xxxx/xxx)."), quoted: true, defaultValue: ["::/0"] },
    { ...text("comment", "Comment."), quoted: true },
    count("color", "Color of icon on the GUI.", 0, 32, 0),
  ],
  onCommit(object) {
    if ((object.effective("ip6")[0] ?? '') === '') return "Attribute 'ip6' MUST be set.";
    return undefined;
  },
};

export const FIREWALL_ON_DEMAND_SNIFFER_GEN: FortiTableSpec = {
  path: ["firewall", "on-demand-sniffer"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.029,
  help: "firewall on-demand-sniffer",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("interface", "Interface name that on-demand packet sniffer will take place."), quoted: true },
    count("max-packet-count", "Maximum number of packets to capture per on-demand packet sniffer.", 1, 20000, 0),
    { ...text("hosts", "IPv4 or IPv6 hosts to filter in this traffic sniffer."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("ports", "Ports to filter for in this traffic sniffer."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("protocols", "Protocols to filter in this traffic sniffer."), quoted: true, multiValue: true, defaultValue: [] },
    enable("non-ip-packet", "Include non-IP packets."),
    { ...text("advanced-filter", "Advanced freeform filter that will be used over existing filter settings if set. Can only be used by super admin."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("interface")[0] ?? '') === '') return "Attribute 'interface' MUST be set."; if ((object.effective("max-packet-count")[0] ?? '') === '') return "Attribute 'max-packet-count' MUST be set.";
    return undefined;
  },
};

export const FIREWALL_SSL_SERVER_GEN: FortiTableSpec = {
  path: ["firewall", "ssl-server"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.030,
  help: "firewall ssl-server",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { name: "ip", help: "IPv4 address of the SSL server.", quoted: false, parts: [{ name: "ip", type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'] },
    count("port", "Server service port (1 - 65535, default = 443).", 1, 65535, 443),
    choice("ssl-mode", "SSL/TLS mode for encryption and decryption of traffic.", [{ keyword: "half", description: "Client to FortiGate SSL." },{ keyword: "full", description: "Client to FortiGate and FortiGate to Server SSL." }], "full"),
    choice("ssl-cert", "List of certificate names to use for SSL connections to this server. (default = \"Fortinet_SSL\").", [{ keyword: "name", description: "Certificate list." }], "name"),
    choice("ssl-dh-bits", "Bit-size of Diffie-Hellman (DH) prime used in DHE-RSA negotiation (default = 2048).", [{ keyword: "768", description: "768-bit Diffie-Hellman prime." },{ keyword: "1024", description: "1024-bit Diffie-Hellman prime." },{ keyword: "1536", description: "1536-bit Diffie-Hellman prime." },{ keyword: "2048", description: "2048-bit Diffie-Hellman prime." }], "2048"),
    choice("ssl-algorithm", "Relative strength of encryption algorithms accepted in negotiation.", [{ keyword: "high", description: "High encryption. Allow only AES and ChaCha" },{ keyword: "medium", description: "Medium encryption. Allow AES, ChaCha, 3DES, and RC4." },{ keyword: "low", description: "Low encryption. Allow AES, ChaCha, 3DES, RC4, and DES." }], "high"),
    choice("ssl-client-renegotiation", "Allow or block client renegotiation by server.", [{ keyword: "allow", description: "Allow a SSL client to renegotiate." },{ keyword: "deny", description: "Abort any SSL connection that attempts to renegotiate." },{ keyword: "secure", description: "Reject any SSL connection that does not offer a RFC 5746 Secure Renegotiation Indication." }], "allow"),
    enable("ssl-send-empty-frags", "Enable/disable sending empty fragments to avoid attack on CBC IV.", true),
  ],
  onCommit(object) {
    if ((object.effective("ip")[0] ?? '') === '') return "Attribute 'ip' MUST be set."; if ((object.effective("port")[0] ?? '') === '') return "Attribute 'port' MUST be set.";
    return undefined;
  },
};

export const LOG_GUI_DISPLAY_GEN: FortiTableSpec = {
  path: ["log", "gui-display"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 498.031,
  help: "log gui-display",
  attributes: [
    enable("resolve-hosts", "Enable/disable resolving IP addresses to hostname in log messages on the GUI using reverse DNS lookup.", true),
    enable("resolve-apps", "Resolve unknown applications on the GUI using Fortinet's remote application database.", true),
    enable("fortiview-unscanned-apps", "Enable/disable showing unscanned traffic in FortiView application charts."),
  ],
};

export const USER_EXCHANGE_GEN: FortiTableSpec = {
  path: ["user", "exchange"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'authgrp',
  renderOrder: 498.032,
  help: "user exchange",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("server-name", "MS Exchange server hostname."), quoted: true },
    { ...text("domain-name", "MS Exchange server fully qualified domain name."), quoted: true },
    { ...text("username", "User name used to sign in to the server. Must have proper permissions for service."), quoted: true },
    { ...text("password", "Password for the specified username."), quoted: true, defaultValue: ["ENC us0d5zEITIxsicAnUzLTCPUJty3FgHU3to5Z5ViwEBEBWV3Han5SPidVWc1f2fDlkdASDzW/rTEzaJa97vE8I6/SX7NbUFjfLFrDA+XlGCXwLOqoD4ZHpdnEprMVN1OUXNWMWhZ/ePl7FpY1I5418JbHzrO/TgFSfLhXVP+qNkKOI+jV1nXGwWqVYe5PNGn1JzfQ+1lmMjY3dkVA"] },
    { name: "ip", help: "Server IPv4 address.", quoted: false, parts: [{ name: "ip", type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'] },
    choice("connect-protocol", "Connection protocol used to connect to MS Exchange service.", [{ keyword: "rpc-over-tcp", description: "Connect using RPC-over-TCP. Use for MS Exchange 2010 and earlier versions. Supported in MS Exchange 2013." },{ keyword: "rpc-over-http", description: "Connect using RPC-over-HTTP. Use for MS Exchange 2016 and later versions. Supported in MS Exchange 2013." },{ keyword: "rpc-over-https", description: "Connect using RPC-over-HTTPS. Use for MS Exchange 2016 and later versions. Supported in MS Exchange 2013." }], "rpc-over-https"),
    choice("auth-type", "Authentication security type used for the RPC protocol layer.", [{ keyword: "spnego", description: "Negotiate authentication." },{ keyword: "ntlm", description: "NTLM authentication." },{ keyword: "kerberos", description: "Kerberos authentication." }], "kerberos"),
    choice("auth-level", "Authentication security level used for the RPC protocol layer.", [{ keyword: "connect", description: "RPC authentication level 'connect'." },{ keyword: "packet", description: "RPC authentication level 'packet'." },{ keyword: "integrity", description: "RPC authentication level 'integrity'." },{ keyword: "privacy", description: "RPC authentication level 'privacy'." }], "privacy"),
    choice("http-auth-type", "Authentication security type used for the HTTP transport.", [{ keyword: "basic", description: "Basic HTTP authentication." },{ keyword: "ntlm", description: "NTLM HTTP authentication." }], "ntlm"),
    choice("ssl-min-proto-version", "Minimum SSL/TLS protocol version for HTTPS transport (default is to follow system global setting).", [{ keyword: "default", description: "Follow system global setting." },{ keyword: "SSLv3", description: "SSLv3." },{ keyword: "TLSv1", description: "TLSv1." }], "default"),
    enable("auto-discover-kdc", "Enable/disable automatic discovery of KDC IP addresses.", true),
  ],
  onCommit(object) {
    if ((object.effective("server-name")[0] ?? '') === '') return "Attribute 'server-name' MUST be set."; if ((object.effective("domain-name")[0] ?? '') === '') return "Attribute 'domain-name' MUST be set."; if ((object.effective("username")[0] ?? '') === '') return "Attribute 'username' MUST be set."; if ((object.effective("password")[0] ?? '') === '') return "Attribute 'password' MUST be set.";
    return undefined;
  },
};

export const USER_KRB_KEYTAB_GEN: FortiTableSpec = {
  path: ["user", "krb-keytab"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'authgrp',
  renderOrder: 498.033,
  help: "user krb-keytab",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    enable("pac-data", "Enable/disable parsing PAC data in the ticket.", true),
    { ...text("principal", "Kerberos service principal. For example, HTTP/myfgt.example.com@example.com."), quoted: true },
    { ...text("ldap-server", "LDAP server name(s)."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("keytab", "Base64 coded keytab file containing a pre-shared key."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("principal")[0] ?? '') === '') return "Attribute 'principal' MUST be set."; if ((object.effective("keytab")[0] ?? '') === '') return "Attribute 'keytab' MUST be set.";
    return undefined;
  },
};

export const USER_QUARANTINE_GEN: FortiTableSpec = {
  path: ["user", "quarantine"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'authgrp',
  renderOrder: 498.034,
  help: "user quarantine",
  attributes: [
    enable("quarantine", "Enable/disable quarantine.", true),
    { ...text("traffic-policy", "Traffic policy for quarantined MACs."), quoted: true },
    { ...reference("firewall-groups", "Firewall address group which includes all quarantine MAC address.", ["firewall addrgrp"]), datasourceReference: true },
  ],
};

export const VPN_KMIP_SERVER_GEN: FortiTableSpec = {
  path: ["vpn", "kmip-server"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'vpngrp',
  renderOrder: 498.035,
  help: "vpn kmip-server",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("username", "User name to use for connectivity to the KMIP server."), quoted: true },
    { ...text("password", "Password to use for connectivity to the KMIP server."), quoted: true, defaultValue: ["ENC LXNoYfl8UU0JzOzGIGa8ba8nSPi2P9w+iabjWmwaLb5TpNA9BbmRsEaE6ozSEUT38EaXN/CkAOJUmj4kN1G+14IA14BMU/h0VFWwF2Xu8ocAIhDOBdtkfYPbrwVRg+RspfoXYbK47eH2pugHsduhOBZHwtu5GnooebWwdI46jC+PaHapx+ILiVvFUgxQce6swHnJ/FlmMjY3dkVA"] },
    choice("ssl-min-proto-version", "Minimum supported protocol version for SSL/TLS connections (default is to follow system global setting).", [{ keyword: "default", description: "Follow system global setting." },{ keyword: "SSLv3", description: "SSLv3." },{ keyword: "TLSv1", description: "TLSv1." }], "default"),
    enable("server-identity-check", "Enable/disable KMIP server identity check (verify server FQDN/IP address against the server certificate)."),
    choice("interface-select-method", "Specify how to select outgoing interface to reach server.", [{ keyword: "auto", description: "Set outgoing interface automatically." },{ keyword: "sdwan", description: "Set outgoing interface by SD-WAN or policy routing rules." },{ keyword: "specify", description: "Set outgoing interface manually." }], "auto"),
    count("vrf-select", "VRF ID used for connection to server.", 0, 511, 0),
    { ...text("source-ip", "FortiGate IP address to be used for communication with the KMIP server."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("username")[0] ?? '') === '') return "Attribute 'username' MUST be set."; if ((object.effective("password")[0] ?? '') === '') return "Attribute 'password' MUST be set.";
    return undefined;
  },
};

export const VPN_QKD_GEN: FortiTableSpec = {
  path: ["vpn", "qkd"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'vpngrp',
  renderOrder: 498.036,
  help: "vpn qkd",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("server", "IPv4, IPv6 or DNS address of the KME."), quoted: true },
    count("port", "Port to connect to on the KME.", 1, 65535, 0),
    { ...text("id", "Quantum Key Distribution ID assigned by the KME."), quoted: true },
    { ...text("peer", "Authenticate Quantum Key Device's certificate with the peer/peergrp."), quoted: true },
    { ...text("certificate", "Names of up to 4 certificates to offer to the KME."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("comment", "Comment."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("server")[0] ?? '') === '') return "Attribute 'server' MUST be set."; if ((object.effective("port")[0] ?? '') === '') return "Attribute 'port' MUST be set."; if ((object.effective("id")[0] ?? '') === '') return "Attribute 'id' MUST be set."; if ((object.effective("peer")[0] ?? '') === '') return "Attribute 'peer' MUST be set.";
    return undefined;
  },
};

export const WEBFILTER_FORTIGUARD_GEN: FortiTableSpec = {
  path: ["webfilter", "fortiguard"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.037,
  help: "webfilter fortiguard",
  attributes: [
    choice("cache-mode", "Cache entry expiration mode.", [{ keyword: "ttl", description: "Expire cache items by time-to-live." },{ keyword: "db-ver", description: "Expire cache items when the server DB version changes." }], "ttl"),
    enable("cache-prefix-match", "Enable/disable prefix matching in the cache.", true),
    count("cache-mem-permille", "Maximum permille of available memory allocated to caching (1 - 150).", 1, 150, 1),
    count("ovrd-auth-port-http", "Port to use for FortiGuard Web Filter HTTP override authentication.", 0, 65535, 8008),
    count("ovrd-auth-port-https", "Port to use for FortiGuard Web Filter HTTPS override authentication in proxy mode.", 0, 65535, 8010),
    count("ovrd-auth-port-https-flow", "Port to use for FortiGuard Web Filter HTTPS override authentication in flow mode.", 0, 65535, 8015),
    count("ovrd-auth-port-warning", "Port to use for FortiGuard Web Filter Warning override authentication.", 0, 65535, 8020),
    enable("ovrd-auth-https", "Enable/disable use of HTTPS for override authentication.", true),
    enable("warn-auth-https", "Enable/disable use of HTTPS for warning and authentication.", true),
    enable("close-ports", "Close ports used for HTTP/HTTPS override authentication and disable user overrides."),
    count("request-packet-size-limit", "Limit size of URL request packets sent to FortiGuard server (0 for default).", 576, 10000, 0),
    enable("embed-image", "Enable/disable embedding images into replacement messages (default = enable).", true),
  ],
};

export const WEBFILTER_FTGD_LOCAL_RISK_GEN: FortiTableSpec = {
  path: ["webfilter", "ftgd-local-risk"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.038,
  help: "webfilter ftgd-local-risk",
  attributes: [
    { ...word("url", 'Key.'), readOnly: true },
    enable("status", "Enable/disable local risk score.", true),
    { ...text("comment", "Comment."), quoted: true },
    count("risk-score", "Local risk score.", 0, 100, 0),
  ],
  onCommit(object) {
    if ((object.effective("risk-score")[0] ?? '') === '') return "Attribute 'risk-score' MUST be set.";
    return undefined;
  },
};

export const WEBFILTER_IPS_URLFILTER_SETTING_GEN: FortiTableSpec = {
  path: ["webfilter", "ips-urlfilter-setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.039,
  help: "webfilter ips-urlfilter-setting",
  attributes: [
    { ...reference("device", "Interface for this route.", ["system interface"]), datasourceReference: true },
    count("distance", "Administrative distance (1 - 255) for this route.", 1, 255, 1),
    { ...text("gateway", "Gateway IP address for this route."), quoted: true, defaultValue: ["0.0.0.0"] },
    { ...text("geo-filter", "Filter based on geographical location. Route will NOT be installed if the resolved IP address belongs to the country in the filter."), quoted: true },
  ],
};

export const ANTIVIRUS_QUARANTINE_GEN: FortiTableSpec = {
  path: ["antivirus", "quarantine"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.040,
  help: "antivirus quarantine",
  attributes: [
    { ...count("agelimit", "Age limit for quarantined files (0 - 479 hours, 0 means forever).", 0, 479, 0), getDisplay: (value: string) => (value === '0' ? 'forever' : value) },
    { ...count("maxfilesize", "Maximum file size to quarantine (0 - 500 Mbytes, 0 means unlimited).", 0, 500, 0), getDisplay: (value: string) => (value === '0' ? 'unlimited' : value) },
    { ...text("quarantine-quota", "The amount of disk space to reserve for quarantining files (0 - 4294967295 Mbytes, 0 means unlimited and depends on disk space)."), quoted: true, defaultValue: ["0"] },
    multiChoice("drop-infected", "Do not quarantine infected files found in sessions using the selected protocols. Dropped files are deleted instead of being quarantined.", [["imap", "IMAP."],["smtp", "SMTP."],["pop3", "POP3."],["http", "HTTP."],["ftp", "FTP."],["nntp", "NNTP."],["imaps", "IMAPS."],["smtps", "SMTPS."],["pop3s", "POP3S."],["https", "HTTPS."],["ftps", "FTPS."],["mapi", "MAPI."],["cifs", "CIFS."],["ssh", "SSH."]], []),
    multiChoice("store-infected", "Quarantine infected files found in sessions using the selected protocols.", [["imap", "IMAP."],["smtp", "SMTP."],["pop3", "POP3."],["http", "HTTP."],["ftp", "FTP."],["nntp", "NNTP."],["imaps", "IMAPS."],["smtps", "SMTPS."],["pop3s", "POP3S."],["https", "HTTPS."],["ftps", "FTPS."],["mapi", "MAPI."],["cifs", "CIFS."],["ssh", "SSH."]], ["imap", "smtp", "pop3", "http", "ftp", "nntp", "imaps", "smtps", "pop3s", "https", "ftps", "mapi", "cifs", "ssh"]),
    multiChoice("drop-machine-learning", "Do not quarantine files detected by machine learning found in sessions using the selected protocols. Dropped files are deleted instead of being quarantined.", [["imap", "IMAP."],["smtp", "SMTP."],["pop3", "POP3."],["http", "HTTP."],["ftp", "FTP."],["nntp", "NNTP."],["imaps", "IMAPS."],["smtps", "SMTPS."],["pop3s", "POP3S."],["https", "HTTPS."],["ftps", "FTPS."],["mapi", "MAPI."],["cifs", "CIFS."],["ssh", "SSH."]], []),
    multiChoice("store-machine-learning", "Quarantine files detected by machine learning found in sessions using the selected protocols.", [["imap", "IMAP."],["smtp", "SMTP."],["pop3", "POP3."],["http", "HTTP."],["ftp", "FTP."],["nntp", "NNTP."],["imaps", "IMAPS."],["smtps", "SMTPS."],["pop3s", "POP3S."],["https", "HTTPS."],["ftps", "FTPS."],["mapi", "MAPI."],["cifs", "CIFS."],["ssh", "SSH."]], ["imap", "smtp", "pop3", "http", "ftp", "nntp", "imaps", "smtps", "pop3s", "https", "ftps", "mapi", "cifs", "ssh"]),
    { ...choice("lowspace", "Select the method for handling additional files when running low on disk space.", [{ keyword: "drop-new", description: "Drop (delete) the most recently quarantined files." },{ keyword: "ovrw-old", description: "Overwrite the oldest quarantined files. That is, the files that are closest to being deleted from the quarantine." }], "ovrw-old"), getDisplay: (value: string) => (value === 'ovrw-old' ? 'overwrite old file' : value === 'drop-new' ? 'drop new quarantine files' : value) },
    choice("destination", "Choose whether to quarantine files to the FortiGate disk or to FortiAnalyzer or to delete them instead of quarantining them.", [{ keyword: "NULL", description: "Files that would be quarantined are deleted." },{ keyword: "disk", description: "Quarantine files to the FortiGate hard disk." },{ keyword: "FortiAnalyzer", description: "FortiAnalyzer" }], "disk"),
  ],
};

function customSignatureList(name: string, help: string, values: readonly (readonly [string, string])[]): FortiAttributeSpec {
  const accepted = new Set(['all', ...values.flatMap(([id, label]) => [id.toLowerCase(), label.toLowerCase()])]);
  return {
    name, help, quoted: false, multiValue: true, defaultValue: [], unsetWhenEmpty: true,
    parts: [{ name, type: 'WORD', description: help }],
    rejects: value => (accepted.has(value.toLowerCase()) ? null
      : { lines: [`user define attr ${name} parse operator return error ${value}`, '', 'internal error in the end'], code: -160, bare: true }),
  };
}

export const APPLICATION_CUSTOM_GEN: FortiTableSpec = {
  path: ["application", "custom"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.042,
  help: "application custom",
  attributes: [
    { ...word("tag", 'Key.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    { ...text("signature", "The text that makes up the actual custom application signature."), quoted: true },
    count("category", "Custom application category ID (use ? to view available options).", 0, 4294967295, 0),
    customSignatureList("protocol", "Custom application signature protocol.", [["ID", "Select ID"],["All", "All"],["0", "Other"],["1", "TCP"],["2", "UDP"],["3", "ICMP"],["5", "TFN"],["6", "P2P"],["7", "IM"],["8", "BO"],["9", "HTTP"],["12", "TELNET"],["13", "FTP"],["14", "DNS"],["15", "SMTP"],["16", "POP3"],["17", "IMAP"],["18", "SNMP"],["19", "RADIUS"],["20", "LDAP"],["21", "MSSQL"],["22", "RPC"],["11", "SIP"],["23", "H323"],["24", "NBSS"],["25", "DCERPC"],["10", "SSH"],["26", "SSL"],["27", "NNTP"],["28", "RTSP"],["29", "DHCP"],["30", "DNP3"],["31", "SCCP"],["32", "RTP"],["33", "RDT"],["34", "RTCP"],["37", "IEC104"],["38", "MODBUS"],["39", "CAPWAP"],["40", "RAWTCP"],["41", "MISC"],["42", "FTGD"],["43", "HTTPS"],["44", "SMTPS"],["45", "POP3S"],["46", "IMAPS"],["47", "FTPS"]]),
    customSignatureList("technology", "Custom application signature technology.", [["ID", "Select ID"],["All", "All"],["0", "Network-Protocol"],["1", "Browser-Based"],["2", "Client-Server"],["4", "Peer-to-Peer"]]),
    customSignatureList("behavior", "Custom application signature behavior.", [["ID", "Select ID"],["All", "All"],["2", "Botnet"],["3", "Evasive"],["5", "Excessive-Bandwidth"],["6", "Tunneling"]]),
    customSignatureList("vendor", "Custom application signature vendor.", [["ID", "Select ID"],["All", "All"],["0", "Other"],["1", "Microsoft"],["2", "Google"],["3", "Facebook"],["4", "Yahoo"],["5", "Tencent"],["6", "AOL"],["7", "Apple"],["8", "RealNetworks"],["9", "Netease"],["10", "Sina"],["11", "Zoho"],["12", "Adobe"],["13", "Shanda"],["14", "Sohu"],["15", "Alibaba"],["16", "Cisco"],["17", "IBM"],["18", "Symantec"],["19", "MySpace"],["20", "Baidu"],["21", "EBay"],["22", "Sun"],["23", "Citrix"],["24", "LogMeIn"]]),
  ],
  onCommit(object) {
    return /^F-SBID\(.*\)$/s.test(object.effective("signature")[0] ?? '') ? undefined : 'object set operator error, -714 discard the setting';
  },
};

export const SYSTEM_AFFINITY_INTERRUPT_GEN: FortiTableSpec = {
  path: ["system", "affinity-interrupt"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.043,
  help: "system affinity-interrupt",
  attributes: [
    { name: "id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("interrupt", "Interrupt name."), quoted: true },
    { ...text("affinity-cpumask", "Affinity setting (64-bit hexadecimal value in the format of 0xxxxxxxxxxxxxxxxx)."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("interrupt")[0] ?? '') === '') return "Attribute 'interrupt' MUST be set."; if ((object.effective("affinity-cpumask")[0] ?? '') === '') return "Attribute 'affinity-cpumask' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_AUTO_INSTALL_GEN: FortiTableSpec = {
  path: ["system", "auto-install"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.044,
  help: "system auto-install",
  attributes: [
    enable("auto-install-config", "Enable/disable auto install the config in USB disk.", true),
    enable("auto-install-image", "Enable/disable auto install the image in USB disk.", true),
    { ...text("default-config-file", "Default config file name in USB disk."), quoted: true, defaultValue: ["fgt_system.conf"] },
    { ...text("default-image-file", "Default image file name in USB disk."), quoted: true, defaultValue: ["image.out"] },
  ],
};

export const SYSTEM_AUTOMATION_CONDITION_GEN: FortiTableSpec = {
  path: ["system", "automation-condition"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.045,
  help: "system automation-condition",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("description", "Description."), quoted: true },
    choice("condition-type", "Condition type.", [{ keyword: "cpu", description: "CPU usage condition," },{ keyword: "memory", description: "Memory usage condition," },{ keyword: "vpn", description: "VPN state condition." }], "cpu"),
    count("cpu-usage-percent", "CPU usage reaches specified percentage.", 0, 100, 0),
  ],
  onCommit(object) {
    if ((object.effective("cpu-usage-percent")[0] ?? '') === '') return "Attribute 'cpu-usage-percent' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_CUSTOM_LANGUAGE_GEN: FortiTableSpec = {
  path: ["system", "custom-language"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.046,
  help: "system custom-language",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("filename", "Custom language file path."), quoted: true },
    { ...text("comments", "Comment."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("filename")[0] ?? '') === '') return "Attribute 'filename' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_DNS64_GEN: FortiTableSpec = {
  path: ["system", "dns64"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.047,
  help: "system dns64",
  attributes: [
    enable("status", "Enable/disable DNS64 (default = disable)."),
    { ...text("dns64-prefix", "DNS64 prefix must be ::/96 (default = 64:ff9b::/96)."), quoted: true, defaultValue: ["64:ff9b::/96"] },
    enable("always-synthesize-aaaa-record", "Enable/disable AAAA record synthesis (default = enable).", true),
  ],
  onCommit(object) {
    if ((object.effective("dns64-prefix")[0] ?? '') === '') return "Attribute 'dns64-prefix' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_EXTERNAL_RESOURCE_GEN: FortiTableSpec = {
  path: ["system", "external-resource"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.048,
  help: "system external-resource",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("uuid", "Universally Unique Identifier (UUID; automatically assigned but can be manually reset)."), quoted: true, defaultValue: ["759a3ccc-f35f-51f1-0ce2-5b759f2c6090"] },
    enable("status", "Enable/disable user resource.", true),
    choice("type", "User resource type.", [{ keyword: "category", description: "FortiGuard category." },{ keyword: "domain", description: "Domain Name." },{ keyword: "malware", description: "Malware hash." },{ keyword: "address", description: "Firewall IP address." },{ keyword: "mac-address", description: "Firewall MAC address." },{ keyword: "data", description: "Data file." },{ keyword: "generic-address", description: "Generic addresses." }], "category"),
    choice("update-method", "External resource update method.", [{ keyword: "feed", description: "FortiGate unit will pull update from the external resource." },{ keyword: "push", description: "External Resource update is pushed to the FortiGate unit through the FortiGate unit's RESTAPI/CLI." }], "feed"),
    count("category", "User resource category.", 192, 221, 0),
    { ...text("username", "HTTP basic authentication user name."), quoted: true },
    { ...text("password", "HTTP basic authentication password."), quoted: true, defaultValue: ["ENC 8jmJgFmcr16C1+lBAlFjeF3MABMcP1HmNKh8Wyz/krRgIXB8DHK5SazUL5jDCzIswwpV+BelChf7GP+1XZe3dq11VdJvnwyXIIcDozOVRqRpx85ehQy/ldur7l5ZfvjYLV+i1Liayn3lww+mAswOK6CNsPhK9uGz0oXfS64J0+XUhJ+8MPXGUO1KMrp2BO/h9r3gvllmMjY3dkVA"] },
    enable("client-cert-auth", "Enable/disable using client certificate for TLS authentication."),
    { ...text("comments", "Comment."), quoted: true },
    { ...text("resource", "URL of external resource."), quoted: true },
    { ...text("user-agent", "HTTP User-Agent header (default = 'curl/7.58.0')."), quoted: true },
    choice("server-identity-check", "Certificate verification option.", [{ keyword: "none", description: "No certificate verification." },{ keyword: "basic", description: "Check server certifcate only." },{ keyword: "full", description: "Check server certificate and verify the domain matches in the server certificate." }], "none"),
    count("refresh-rate", "Time interval to refresh external resource (1 - 43200 min, default = 5 min).", 1, 43200, 5),
    { ...text("source-ip", "Source IPv4 address used to communicate with server."), quoted: true, defaultValue: ["0.0.0.0"] },
    choice("interface-select-method", "Specify how to select outgoing interface to reach server.", [{ keyword: "auto", description: "Set outgoing interface automatically." },{ keyword: "sdwan", description: "Set outgoing interface by SD-WAN or policy routing rules." },{ keyword: "specify", description: "Set outgoing interface manually." }], "auto"),
    count("vrf-select", "VRF ID used for connection to server.", 0, 511, 0),
  ],
  onCommit(object) {
    if ((object.effective("resource")[0] ?? '') === '') return "Attribute 'resource' MUST be set."; if ((object.effective("refresh-rate")[0] ?? '') === '') return "Attribute 'refresh-rate' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_FSSO_POLLING_GEN: FortiTableSpec = {
  path: ["system", "fsso-polling"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.049,
  help: "system fsso-polling",
  attributes: [
    enable("status", "Enable/disable FSSO Polling Mode.", true),
    count("listening-port", "Listening port to accept clients (1 - 65535).", 1, 65535, 8000),
    enable("authentication", "Enable/disable FSSO Agent Authentication."),
  ],
};

export const SYSTEM_IPAM_GEN: FortiTableSpec = {
  path: ["system", "ipam"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.050,
  help: "system ipam",
  attributes: [
    enable("status", "Enable/disable IP address management services."),
    choice("server-type", "Configure the type of IPAM server to use.", [{ keyword: "fabric-root", description: "Use the IPAM server running on the Security Fabric root." }], "fabric-root"),
    enable("automatic-conflict-resolution", "Enable/disable automatic conflict resolution."),
    enable("require-subnet-size-match", "Enable/disable reassignment of subnets to make requested and actual sizes match.", true),
    enable("manage-lan-addresses", "Enable/disable default management of LAN interface addresses.", true),
    enable("manage-lan-extension-addresses", "Enable/disable default management of FortiExtender LAN extension interface addresses.", true),
    enable("manage-ssid-addresses", "Enable/disable default management of FortiAP SSID addresses.", true),
  ],
};

export const SYSTEM_IPV6_TUNNEL_GEN: FortiTableSpec = {
  path: ["system", "ipv6-tunnel"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.051,
  help: "system ipv6-tunnel",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("source", "Local IPv6 address of the tunnel."), quoted: true, defaultValue: ["::"] },
    { ...text("destination", "Remote IPv6 address of the tunnel."), quoted: true, defaultValue: ["::"] },
    { ...reference("interface", "Interface name.", ["system interface"]), datasourceReference: true },
    enable("use-sdwan", "Enable/disable use of SD-WAN to reach remote gateway."),
    enable("auto-asic-offload", "Enable/disable tunnel ASIC offloading.", true),
  ],
  onCommit(object) {
    if ((object.effective("destination")[0] ?? '') === '') return "Attribute 'destination' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_ND_PROXY_GEN: FortiTableSpec = {
  path: ["system", "nd-proxy"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.052,
  help: "system nd-proxy",
  attributes: [
    enable("status", "Enable/disable neighbor discovery proxy."),
    { ...text("member", "Interfaces using the neighbor discovery proxy."), quoted: true, multiValue: true, defaultValue: [] },
  ],
};

export const SYSTEM_PASSWORD_POLICY_GUEST_ADMIN_GEN: FortiTableSpec = {
  path: ["system", "password-policy-guest-admin"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.053,
  help: "system password-policy-guest-admin",
  attributes: [
    enable("status", "Enable/disable setting a password policy for locally defined administrator passwords and IPsec VPN pre-shared keys."),
  ],
};

export const SYSTEM_PROBE_RESPONSE_GEN: FortiTableSpec = {
  path: ["system", "probe-response"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.054,
  help: "system probe-response",
  attributes: [
    choice("mode", "SLA response mode.", [{ keyword: "none", description: "Disable probe." },{ keyword: "http-probe", description: "HTTP probe." },{ keyword: "twamp", description: "Two way active measurement protocol." }], "none"),
  ],
};

export const SYSTEM_SAML_GEN: FortiTableSpec = {
  path: ["system", "saml"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.055,
  help: "system saml",
  attributes: [
    enable("status", "Enable/disable SAML authentication (default = disable)."),
  ],
};

export const SYSTEM_SDN_VPN_GEN: FortiTableSpec = {
  path: ["system", "sdn-vpn"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.056,
  help: "system sdn-vpn",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("sdn", "SDN connector name."), quoted: true },
    choice("remote-type", "Type of remote device.", [{ keyword: "vgw", description: "Virtual private gateway." },{ keyword: "tgw", description: "Transit gateway." }], "vgw"),
    choice("routing-type", "Type of routing.", [{ keyword: "static", description: "Static routing." },{ keyword: "dynamic", description: "Dynamic routing." }], "dynamic"),
    { ...text("vgw-id", "Virtual private gateway id."), quoted: true },
    count("bgp-as", "BGP Router AS number.", 1, 4294967295, 65000),
    { name: "cgw-gateway", help: "Public IP address of the customer gateway.", quoted: false, parts: [{ name: "cgw-gateway", type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'] },
    enable("nat-traversal", "Enable/disable use for NAT traversal. Please enable if your FortiGate device is behind a NAT/PAT device.", true),
    { ...reference("tunnel-interface", "Tunnel interface with public IP.", ["system interface"]), datasourceReference: true },
    { ...reference("internal-interface", "Internal interface with local subnet.", ["system interface"]), datasourceReference: true },
    { ...text("local-cidr", "Local subnet address and subnet mask."), quoted: true, defaultValue: ["0.0.0.0 0.0.0.0"] },
    { ...text("remote-cidr", "Remote subnet address and subnet mask."), quoted: true, defaultValue: ["0.0.0.0 0.0.0.0"] },
    { ...text("cgw-name", "AWS customer gateway name to be created."), quoted: true },
    { ...text("psksecret", "Pre-shared secret for PSK authentication. Auto-generated if not specified"), quoted: true, defaultValue: ["ENC PUzGhS8GRxjxbddIWyWnyIW7vxniVx7W7Q/pETJCnnR2dZ521LRzQ4bos1OsuEmRq3VcT+0ZU9uyYtSsbC6RLZzHgPuTBmUiwDKw7RSa932zjHOxh4grINkzOJjK9DL+ppye9SP1DKJo8A+m+X9+lsNSQUnjKYjyyLdjcZ+6xVRYTvZrz7T9+yL8j+mCQUOb628pKVlmMjY3dkVA"] },
  ],
  onCommit(object) {
    if ((object.effective("sdn")[0] ?? '') === '') return "Attribute 'sdn' MUST be set."; if ((object.effective("remote-type")[0] ?? '') === '') return "Attribute 'remote-type' MUST be set."; if ((object.effective("routing-type")[0] ?? '') === '') return "Attribute 'routing-type' MUST be set."; if ((object.effective("vgw-id")[0] ?? '') === '') return "Attribute 'vgw-id' MUST be set."; if ((object.effective("bgp-as")[0] ?? '') === '') return "Attribute 'bgp-as' MUST be set."; if ((object.effective("cgw-gateway")[0] ?? '') === '') return "Attribute 'cgw-gateway' MUST be set."; if ((object.effective("tunnel-interface")[0] ?? '') === '') return "Attribute 'tunnel-interface' MUST be set."; if ((object.effective("internal-interface")[0] ?? '') === '') return "Attribute 'internal-interface' MUST be set."; if ((object.effective("local-cidr")[0] ?? '') === '') return "Attribute 'local-cidr' MUST be set."; if ((object.effective("remote-cidr")[0] ?? '') === '') return "Attribute 'remote-cidr' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_SSO_FORTICLOUD_ADMIN_GEN: FortiTableSpec = {
  path: ["system", "sso-forticloud-admin"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.057,
  help: "system sso-forticloud-admin",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...reference("accprofile", "FortiCloud SSO admin user access profile.", ["system accprofile"]), datasourceReference: true },
    { ...text("vdom", "Virtual domain(s) that the administrator can access."), quoted: true, multiValue: true, defaultValue: [] },
  ],
};

export const SYSTEM_STORAGE_GEN: FortiTableSpec = {
  path: ["system", "storage"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.058,
  help: "system storage",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    enable("status", "Enable/disable storage.", true),
    choice("usage", "Use hard disk for logging or WAN Optimization (default = log).", [{ keyword: "log", description: "Use hard disk for logging." }], "log"),
  ],
};

export const SYSTEM_VIRTUAL_WIRE_PAIR_GEN: FortiTableSpec = {
  path: ["system", "virtual-wire-pair"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.059,
  help: "system virtual-wire-pair",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...refList("member", "Interfaces belong to the virtual-wire-pair.", ["system interface"]), datasourceReference: true, rejects: interfaceWithoutAddress },
    enable("wildcard-vlan", "Enable/disable wildcard VLAN."),
    { ...word("vlan-filter", "Set VLAN filters."), quoted: false, rejects: invalidVlanFilter("vlan-filter"), availableWhen: object => object.effective("wildcard-vlan")[0] === 'enable' },
  ],
  onCommit(object) {
    if ((object.effective("member")[0] ?? '') === '') return "Attribute 'member' MUST be set.";
    return undefined;
  },
};

export const ROUTER_ACCESS_LIST6_GEN: FortiTableSpec = {
  path: ["router", "access-list6"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 498.060,
  help: "router access-list6",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("comments", "Comment."), quoted: true },
  ],
};

export const ROUTER_EXTCOMMUNITY_LIST_GEN: FortiTableSpec = {
  path: ["router", "extcommunity-list"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 498.061,
  help: "router extcommunity-list",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    choice("type", "Extended community list type (standard or expanded).", [{ keyword: "standard", description: "Standard extended community list type." },{ keyword: "expanded", description: "Expanded extended community list type." }], "standard"),
  ],
  onCommit(object) {
    if ((object.effective("type")[0] ?? '') === '') return "Attribute 'type' MUST be set.";
    return undefined;
  },
};

export const ROUTER_POLICY6_GEN: FortiTableSpec = {
  path: ["router", "policy6"],
  fullShowsEmpty: true,
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 498.062,
  help: "router policy6",
  attributes: [
    { name: "seq-num", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "seq-num", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...refList("input-device", "Incoming interface name.", ["system interface"]), datasourceReference: true, omittedWhenEmpty: true },
    enable("input-device-negate", "Enable/disable negation of input device match."),
    { ...text("src", "Source IPv6 prefix."), quoted: true, multiValue: true, defaultValue: [], rejects: invalidAddr6Prefix, omittedWhenEmpty: true },
    { ...text("srcaddr", "Source address name."), quoted: true, multiValue: true, defaultValue: [], omittedWhenEmpty: true },
    enable("src-negate", "Enable/disable negating source address match."),
    { ...text("dst", "Destination IPv6 prefix."), quoted: true, multiValue: true, defaultValue: [], rejects: invalidAddr6Prefix, omittedWhenEmpty: true },
    { ...text("dstaddr", "Destination address name."), quoted: true, multiValue: true, defaultValue: [], omittedWhenEmpty: true },
    enable("dst-negate", "Enable/disable negating destination address match."),
    choice("action", "Action of the policy route.", [{ keyword: "deny", description: "Do not search policy route table." },{ keyword: "permit", description: "Use this policy route for forwarding." }], "permit"),
    count("protocol", "Protocol number (0 - 255).", 0, 255, 0),
    { ...text("gateway", "IPv6 address of the gateway."), quoted: false, defaultValue: ["::"], rejects: invalidIpv6Address },
    { ...reference("output-device", "Outgoing interface name.", ["system interface"]), datasourceReference: true },
    { ...text("tos", "Type of service bit pattern."), quoted: false, defaultValue: ["0x00"], rejects: invalidHexByte("tos") },
    { ...text("tos-mask", "Type of service evaluated bits."), quoted: false, defaultValue: ["0x00"], rejects: invalidHexByte("tos-mask") },
    enable("status", "Enable/disable this policy route.", true),
    { ...text("comments", "Optional comments."), quoted: true },
    { ...text("internet-service-id", "Destination Internet Service ID."), quoted: true, multiValue: true, defaultValue: [], omittedWhenEmpty: true },
    { ...text("internet-service-custom", "Custom Destination Internet Service name."), quoted: true, multiValue: true, defaultValue: [], omittedWhenEmpty: true },
  ],
};

export const ROUTER_SETTING_GEN: FortiTableSpec = {
  path: ["router", "setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 498.063,
  help: "router setting",
  attributes: [
    { ...text("show-filter", "Prefix-list as filter for showing routes."), quoted: true },
    { ...text("hostname", "Hostname for this virtual domain router."), quoted: true },
    count("kernel-route-distance", "Administrative distance for routes learned from kernel (0 - 255).", 0, 255, 255),
  ],
};

export const FIREWALL_ADDRESS6_TEMPLATE_GEN: FortiTableSpec = {
  path: ["firewall", "address6-template"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.064,
  help: "firewall address6-template",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("uuid", "Universally Unique Identifier (UUID; automatically assigned but can be manually reset)."), quoted: true, defaultValue: ["c7681df8-f35f-51f1-8daf-20ada3dc4a11"] },
    { ...text("ip6", "IPv6 address prefix."), quoted: true, defaultValue: ["::/0"] },
    count("subnet-segment-count", "Number of IPv6 subnet segments.", 1, 6, 0),
    enable("fabric-object", "Security Fabric global object setting."),
  ],
  onCommit(object) {
    if ((object.effective("ip6")[0] ?? '') === '') return "Attribute 'ip6' MUST be set."; if ((object.effective("subnet-segment-count")[0] ?? '') === '') return "Attribute 'subnet-segment-count' MUST be set.";
    return undefined;
  },
};

export const FIREWALL_GLOBAL_GEN: FortiTableSpec = {
  path: ["firewall", "global"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.065,
  help: "firewall global",
  attributes: [
    choice("banned-ip-persistency", "Persistency of banned IPs across power cycling.", [{ keyword: "disabled", description: "No entries are kept across power cycling." },{ keyword: "permanent-only", description: "Only permanent IP bans are kept across power cycling." },{ keyword: "all", description: "All IP bans are kept across power cycling." }], "disabled"),
  ],
};

export const FIREWALL_MULTICAST_POLICY6_GEN: FortiTableSpec = {
  path: ["firewall", "multicast-policy6"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.066,
  help: "firewall multicast-policy6",
  attributes: [
    { name: "id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("uuid", "Universally Unique Identifier (UUID; automatically assigned but can be manually reset)."), quoted: true, defaultValue: ["0a657cea-f360-51f1-5edb-a76e6868aacd"] },
    enable("status", "Enable/disable this policy.", true),
    { ...text("name", "Policy name."), quoted: true },
    { ...reference("srcintf", "IPv6 source interface name.", ["system interface"]), datasourceReference: true },
    { ...reference("dstintf", "IPv6 destination interface name.", ["system interface"]), datasourceReference: true },
    { ...text("srcaddr", "IPv6 source address name."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("dstaddr", "IPv6 destination address name."), quoted: true, multiValue: true, defaultValue: [] },
    choice("action", "Accept or deny traffic matching the policy.", [{ keyword: "accept", description: "Accept." },{ keyword: "deny", description: "Deny." }], "accept"),
    { ...text("protocol", "Integer value for the protocol type as defined by IANA (0 - 255, default = 0)."), quoted: true, defaultValue: ["0"] },
    enable("utm-status", "Enable to add an IPS security profile to the policy."),
    choice("logtraffic", "Enable or disable logging. Log all sessions or security profile sessions.", [{ keyword: "all", description: "Enable logging traffic accepted by this policy." },{ keyword: "utm", description: "Log traffic that has a security profile applied to it." },{ keyword: "disable", description: "Disable all logging for this policy." }], "utm"),
    enable("auto-asic-offload", "Enable/disable offloading policy traffic for hardware acceleration.", true),
    { ...text("comments", "Comment."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("srcintf")[0] ?? '') === '') return "Attribute 'srcintf' MUST be set."; if ((object.effective("dstintf")[0] ?? '') === '') return "Attribute 'dstintf' MUST be set."; if ((object.effective("srcaddr")[0] ?? '') === '') return "Attribute 'srcaddr' MUST be set."; if ((object.effective("dstaddr")[0] ?? '') === '') return "Attribute 'dstaddr' MUST be set.";
    return undefined;
  },
};

export const FIREWALL_PROFILE_GROUP_GEN: FortiTableSpec = {
  path: ["firewall", "profile-group"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.067,
  help: "firewall profile-group",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("profile-protocol-options", "Name of an existing Protocol options profile."), quoted: true, defaultValue: ["default"] },
    { ...text("ssl-ssh-profile", "Name of an existing SSL SSH profile."), quoted: true, defaultValue: ["certificate-inspection"] },
    { ...text("av-profile", "Name of an existing Antivirus profile."), quoted: true },
    { ...text("webfilter-profile", "Name of an existing Web filter profile."), quoted: true },
    { ...text("dnsfilter-profile", "Name of an existing DNS filter profile."), quoted: true },
    { ...text("emailfilter-profile", "Name of an existing email filter profile."), quoted: true },
    { ...text("dlp-profile", "Name of an existing DLP profile."), quoted: true },
    { ...text("file-filter-profile", "Name of an existing file-filter profile."), quoted: true },
    { ...text("ips-sensor", "Name of an existing IPS sensor."), quoted: true },
    { ...text("application-list", "Name of an existing Application list."), quoted: true },
    { ...text("voip-profile", "Name of an existing VoIP (voipd) profile."), quoted: true },
    { ...text("ips-voip-filter", "Name of an existing VoIP (ips) profile."), quoted: true },
    { ...text("sctp-filter-profile", "Name of an existing SCTP filter profile."), quoted: true },
    { ...text("diameter-filter-profile", "Name of an existing Diameter filter profile."), quoted: true },
    { ...text("virtual-patch-profile", "Name of an existing virtual-patch profile."), quoted: true },
    { ...text("icap-profile", "Name of an existing ICAP profile."), quoted: true },
    { ...text("videofilter-profile", "Name of an existing VideoFilter profile."), quoted: true },
    { ...text("waf-profile", "Name of an existing Web application firewall profile."), quoted: true },
    { ...text("ssh-filter-profile", "Name of an existing SSH filter profile."), quoted: true },
    { ...text("casb-profile", "Name of an existing CASB profile."), quoted: true },
  ],
};

export const FIREWALL_PROXY_ADDRGRP_GEN: FortiTableSpec = {
  path: ["firewall", "proxy-addrgrp"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.068,
  help: "firewall proxy-addrgrp",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    choice("type", "Source or destination address group type.", [{ keyword: "src", description: "Source group." },{ keyword: "dst", description: "Destination group." }], "src"),
    { ...text("uuid", "Universally Unique Identifier (UUID; automatically assigned but can be manually reset)."), quoted: true, defaultValue: ["0b329766-f360-51f1-aef8-400a8b317e0d"] },
    { ...text("member", "Members of address group."), quoted: true, multiValue: true, defaultValue: [] },
    count("color", "Integer value to determine the color of the icon in the GUI (1 - 32, default = 0, which sets value to 1).", 0, 32, 0),
    { ...text("comment", "Optional comments."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("member")[0] ?? '') === '') return "Attribute 'member' MUST be set.";
    return undefined;
  },
};

export const FIREWALL_VIPGRP6_GEN: FortiTableSpec = {
  path: ["firewall", "vipgrp6"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.069,
  help: "firewall vipgrp6",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { name: "uuid", help: "Universally Unique Identifier (UUID; automatically assigned but can be manually reset).", quoted: false, parts: [{ name: "uuid", type: 'WORD', description: "UUID." }], rejects: invalidUuid },
    count("color", "Integer value to determine the color of the icon in the GUI (range 1 to 32, default = 0, which sets the value to 1).", 0, 32, 0),
    { ...text("comments", "Comment."), quoted: true },
    { ...refList("member", "Member VIP objects of the group (Separate multiple objects with a space).", ["firewall vip6"]), datasourceReference: true },
  ],
  onCommit(object) {
    if ((object.effective("member")[0] ?? '') === '') return "Attribute 'member' MUST be set.";
    return undefined;
  },
};

export const USER_CERTIFICATE_GEN: FortiTableSpec = {
  path: ["user", "certificate"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'authgrp',
  renderOrder: 498.070,
  help: "user certificate",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    enable("status", "Enable/disable allowing the certificate user to authenticate with the FortiGate unit.", true),
    choice("type", "Type of certificate authentication method.", [{ keyword: "single-certificate", description: "Single certificate." },{ keyword: "trusted-issuer", description: "Trusted CA issuer." }], "single-certificate"),
    { ...text("common-name", "Certificate common name."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("status")[0] ?? '') === '') return "Attribute 'status' MUST be set."; if ((object.effective("type")[0] ?? '') === '') return "Attribute 'type' MUST be set."; if ((object.effective("common-name")[0] ?? '') === '') return "Attribute 'common-name' MUST be set.";
    return undefined;
  },
};

export const USER_EXTERNAL_IDENTITY_PROVIDER_GEN: FortiTableSpec = {
  path: ["user", "external-identity-provider"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'authgrp',
  renderOrder: 498.071,
  help: "user external-identity-provider",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    multiChoice("type", "External identity provider type.", [["ms-graph", "Microsoft Graph server."]], []),
    { ...text("version", "External identity API version."), quoted: true },
    count("port", "External identity provider service port number (0 to use default).", 0, 65535, 0),
    { ...text("source-ip", "Use this IPv4/v6 address to connect to the external identity provider."), quoted: true },
    choice("interface-select-method", "Specify how to select outgoing interface to reach server.", [{ keyword: "auto", description: "Set outgoing interface automatically." },{ keyword: "sdwan", description: "Set outgoing interface by SD-WAN or policy routing rules." },{ keyword: "specify", description: "Set outgoing interface manually." }], "auto"),
    count("vrf-select", "VRF ID used for connection to server.", 0, 511, 0),
    count("timeout", "Connection timeout value in seconds (default=5).", 1, 60, 5),
  ],
  onCommit(object) {
    if ((object.effective("type")[0] ?? '') === '') return "Attribute 'type' MUST be set.";
    return undefined;
  },
};

export const USER_NAC_POLICY_GEN: FortiTableSpec = {
  path: ["user", "nac-policy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'authgrp',
  renderOrder: 498.072,
  help: "user nac-policy",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("description", "Description for the NAC policy matching pattern."), quoted: true },
    choice("category", "Category of NAC policy.", [{ keyword: "device", description: "Device category." },{ keyword: "firewall-user", description: "Firewall user category." },{ keyword: "ems-tag", description: "EMS Tag category." },{ keyword: "fortivoice-tag", description: "FortiVoice Tag category." },{ keyword: "vulnerability", description: "Vulnerability category." }], "device"),
    enable("status", "Enable/disable NAC policy.", true),
    choice("match-type", "Match and retain the devices based on the type.", [{ keyword: "dynamic", description: "Matched devices will be removed on dynamic events like link-down,device-inactivity,switch-offline." },{ keyword: "override", description: "Matched devices will be retained until the match-period." }], "dynamic"),
    { ...text("mac", "NAC policy matching MAC address."), quoted: true, rejects: unsupportedMacAddress },
    { ...text("hw-vendor", "NAC policy matching hardware vendor."), quoted: true },
    { ...text("type", "NAC policy matching type."), quoted: true },
    { ...text("family", "NAC policy matching family."), quoted: true },
    { ...text("os", "NAC policy matching operating system."), quoted: true },
    { ...text("hw-version", "NAC policy matching hardware version."), quoted: true },
    { ...text("sw-version", "NAC policy matching software version."), quoted: true },
    { ...text("host", "NAC policy matching host."), quoted: true },
    { ...text("user", "NAC policy matching user."), quoted: true },
    { ...text("src", "NAC policy matching source."), quoted: true },
    { ...reference("switch-fortilink", "FortiLink interface for which this NAC policy belongs to.", ["system interface"]), datasourceReference: true },
    { ...text("switch-group", "List of managed FortiSwitch groups on which NAC policy can be applied."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("switch-mac-policy", "Switch MAC policy action to be applied on the matched NAC policy."), quoted: true },
    { ...text("firewall-address", "Dynamic firewall address to associate MAC which match this policy."), quoted: true },
    { ...text("ssid-policy", "SSID policy to be applied on the matched NAC policy."), quoted: true },
  ],
};

export const USER_SCIM_GEN: FortiTableSpec = {
  path: ["user", "scim"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'authgrp',
  renderOrder: 498.073,
  help: "user scim",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    enable("status", "Enable/disable System for Cross-domain Identity Management (SCIM)."),
    { ...text("base-url", "Server URL to receive SCIM create, read, update, delete (CRUD) requests."), quoted: true },
    choice("auth-method", "TLS client authentication methods (default = bearer token).", [{ keyword: "token", description: "Bearer token." },{ keyword: "base", description: "Base." }], "token"),
    { ...text("token-certificate", "Certificate for token verification."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("secret", "Secret for token verification or base authentication."), quoted: true, defaultValue: ["ENC YRaXjNal/D2JBtwU09rNOoJYEAsoIbnCddHp4HeFC2WXW08VY6r8yBM1PlryzNVRw2Z7Hro35XVZVmhGLK5tC5/lRbXhB/Y8+gXquBXjCKNGcdMmIbZiT+ghfnkauYzVweWFF5mku9WLflP8d4AJRxjkVWFZzCn8mdXQSh7Km7CodClJHmwH25mQs23WV31zljN8jFlmMjY3dkVA"] },
    { ...text("certificate", "Certificate for client verification during TLS handshake."), quoted: true, multiValue: true, defaultValue: [] },
    enable("client-identity-check", "Enable/disable client identity check.", true),
  ],
  onCommit(object) {
    if ((object.effective("status")[0] ?? '') === '') return "Attribute 'status' MUST be set.";
    return undefined;
  },
};

export const VPN_L2TP_GEN: FortiTableSpec = {
  path: ["vpn", "l2tp"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'vpngrp',
  renderOrder: 498.074,
  help: "vpn l2tp",
  attributes: [
    enable("status", "Enable/disable FortiGate as a L2TP gateway."),
    { ...address("eip", "End IP.", "0.0.0.0"), availableWhen: statusIsEnabled },
    { ...address("sip", "Start IP.", "0.0.0.0"), availableWhen: statusIsEnabled },
    { ...enable("enforce-ipsec", "Enable/disable IPsec enforcement."), availableWhen: statusIsEnabled },
    { ...count("lcp-echo-interval", "Time in seconds between PPPoE Link Control Protocol (LCP) echo requests.", 0, 32767, 5), availableWhen: statusIsEnabled },
    count("lcp-max-echo-fails", "Maximum number of missed LCP echo messages before disconnect.", 0, 32767, 3),
    count("hello-interval", "L2TP hello message interval in seconds (0 - 3600 sec, default = 60).", 0, 3600, 60),
    { ...enable("compress", "Enable/disable data compression."), availableWhen: statusIsEnabled },
    { ...reference("usrgrp", "User group.", ["user group"]), datasourceReference: true, availableWhen: statusIsEnabled },
  ],
  onCommit(object) {
    if ((object.effective("status")[0] ?? '') === '') return "Attribute 'status' MUST be set.";
    return undefined;
  },
};

export const WEBFILTER_CONTENT_GEN: FortiTableSpec = {
  path: ["webfilter", "content"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.075,
  help: "webfilter content",
  attributes: [
    { name: "id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("name", "Name of table."), quoted: true },
    { ...text("comment", "Optional comments."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("name")[0] ?? '') === '') return "Attribute 'name' MUST be set.";
    return undefined;
  },
};

export const WEBFILTER_FTGD_LOCAL_CAT_GEN: FortiTableSpec = {
  path: ["webfilter", "ftgd-local-cat"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.076,
  help: "webfilter ftgd-local-cat",
  attributes: [
    { ...word("desc", 'Key.'), readOnly: true },
    enable("status", "Enable/disable the local category.", true),
    count("id", "Local category ID.", 140, 191, 142),
  ],
};

export const WEBFILTER_FTGD_RISK_LEVEL_GEN: FortiTableSpec = {
  path: ["webfilter", "ftgd-risk-level"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.077,
  help: "webfilter ftgd-risk-level",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    count("high", "Risk level high.", 0, 100, 0),
    count("low", "Risk level low.", 0, 100, 0),
  ],
  onCommit(object) {
    if ((object.effective("high")[0] ?? '') === '') return "Attribute 'high' MUST be set."; if ((object.effective("low")[0] ?? '') === '') return "Attribute 'low' MUST be set.";
    return undefined;
  },
};

export const WEBFILTER_IPS_URLFILTER_SETTING6_GEN: FortiTableSpec = {
  path: ["webfilter", "ips-urlfilter-setting6"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.078,
  help: "webfilter ips-urlfilter-setting6",
  attributes: [
    { ...reference("device", "Interface for this route.", ["system interface"]), datasourceReference: true },
    count("distance", "Administrative distance (1 - 255) for this route.", 1, 255, 1),
    { ...text("gateway6", "Gateway IPv6 address for this route."), quoted: true, defaultValue: ["::"] },
    { ...text("geo-filter", "Filter based on geographical location. Route will NOT be installed if the resolved IPv6 address belongs to the country in the filter."), quoted: true },
  ],
};

export const ANTIVIRUS_SETTINGS_GEN: FortiTableSpec = {
  path: ["antivirus", "settings"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.079,
  help: "antivirus settings",
  attributes: [
    choice("machine-learning-detection", "Use machine learning based malware detection.", [{ keyword: "enable", description: "Enable machine learning based malware detection." },{ keyword: "monitor", description: "Enable machine learning based malware detection for monitoring only." },{ keyword: "disable", description: "Disable machine learning based malware detection." }], "enable"),
    enable("use-extreme-db", "Enable/disable the use of Extreme AVDB."),
    enable("grayware", "Enable/disable grayware detection when an AntiVirus profile is applied to traffic.", true),
    count("override-timeout", "Override the large file scan timeout value in seconds (30 - 3600). Zero is the default value and is used to disable this command. When disabled, the daemon adjusts the large file scan timeout based on the file size.", 30, 3600, 0),
    enable("cache-infected-result", "Enable/disable cache of infected scan results (default = enable).", true),
  ],
};

export const IPS_SETTINGS_GEN: FortiTableSpec = {
  path: ["ips", "settings"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.080,
  help: "ips settings",
  attributes: [
    count("packet-log-history", "Number of packets to capture before and including the one in which the IPS signature is detected (1 - 255).", 1, 255, 1),
    count("packet-log-post-attack", "Number of packets to log after the IPS signature is detected (0 - 255).", 0, 255, 0),
    count("ips-packet-quota", "Maximum amount of disk space in MB for logged packets when logging to disk. Range depends on disk size.", 0, 4294967295, 0),
    enable("proxy-inline-ips", "Enable/disable proxy-mode policy inline IPS support.", true),
    choice("ha-session-pickup", "IPS HA failover session pickup preference.", [{ keyword: "connectivity", description: "Prefer session continuity." },{ keyword: "security", description: "Prefer session complete security." }], "connectivity"),
  ],
};

export const APPLICATION_GROUP_GEN: FortiTableSpec = {
  path: ["application", "group"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.081,
  help: "application group",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("comment", "Comments."), quoted: true },
    choice("type", "Application group type.", [{ keyword: "application", description: "Application ID." },{ keyword: "filter", description: "Application filter." }], "application"),
    choice("application", "Application ID list.", [{ keyword: "ID", description: "Select Application ID" },{ keyword: "38614", description: "1kxun" },{ keyword: "29025", description: "1und1.Mail" },{ keyword: "36322", description: "2Safe" },{ keyword: "36324", description: "2Safe_File.Download" },{ keyword: "36323", description: "2Safe_File.Upload" },{ keyword: "17534", description: "2ch" },{ keyword: "17535", description: "2ch_Post" },{ keyword: "31236", description: "2shared_File.Download" },{ keyword: "31237", description: "2shared_File.Upload" },{ keyword: "16284", description: "3PC" },{ keyword: "35703", description: "4Sync" },{ keyword: "35740", description: "4Sync_File.Upload" },{ keyword: "16616", description: "4shared" },{ keyword: "35760", description: "4shared_File.Download" },{ keyword: "34742", description: "4shared_File.Upload" },{ keyword: "35096", description: "6cn_Search.Music" },{ keyword: "38923", description: "8tracks" },{ keyword: "17045", description: "9PFS" },{ keyword: "39431", description: "9gag" },{ keyword: "26378", description: "24im" },{ keyword: "28325", description: "51.Com_BBS" },{ keyword: "28426", description: "51.Com_Games" },{ keyword: "28323", description: "51.Com_Mail" },{ keyword: "28387", description: "51.Com_Music" },{ keyword: "28378", description: "51.Com_Posting" },{ keyword: "28374", description: "51.Com_Webdisk" },{ keyword: "36373", description: "115Disk_File.Download" },{ keyword: "36374", description: "115Disk_File.Upload" },{ keyword: "16554", description: "126.Mail" },{ keyword: "35963", description: "360.Yunpan" },{ keyword: "35967", description: "360.Yunpan_File.Download" },{ keyword: "35966", description: "360.Yunpan_File.Upload" },{ keyword: "23345", description: "360safeguard.Update" },{ keyword: "16413", description: "A.N" },{ keyword: "31529", description: "ABC" },{ keyword: "30220", description: "ABC.Com" },{ keyword: "31438", description: "ABC.Player" },{ keyword: "16636", description: "ABC.Streaming" },{ keyword: "25379", description: "ADFS" },{ keyword: "31030", description: "ADrive" },{ keyword: "25939", description: "AFP" },{ keyword: "36983", description: "AFS" },{ keyword: "16313", description: "AH" },{ keyword: "1", description: "AIM" },{ keyword: "16519", description: "AIM.Express" },{ keyword: "33866", description: "AIM.Express_File.Share" },{ keyword: "16205", description: "AIM.Express_Login" },{ keyword: "16136", description: "AIM.Game" },{ keyword: "15819", description: "AIM.Webmail" },{ keyword: "24256", description: "AIM.Webmail_Attachment" },{ keyword: "30203", description: "AIM_Communication" },{ keyword: "31372", description: "AIM_File.Transfer" },{ keyword: "32166", description: "AIM_Video.Chat" },{ keyword: "28887", description: "ALTools.Update" },{ keyword: "17168", description: "ALYac.Update" },{ keyword: "31374", description: "AMQP" },{ keyword: "16078", description: "ANts.P2P" },{ keyword: "24756", description: "AOL.Radio" },{ keyword: "34647", description: "AOL.Search" },{ keyword: "17273", description: "AOL.Search_Member" },{ keyword: "16688", description: "AOL.Toolbar" },{ keyword: "35679", description: "AOL.Web.Text" },{ keyword: "30063", description: "AP.Newspaper.View" },{ keyword: "16620", description: "APC.Powerchute" },{ keyword: "16240", description: "ARGUS" },{ keyword: "16410", description: "ARIS" },{ keyword: "16692", description: "ASProxy" },{ keyword: "36666", description: "AT&T.Synaptic" },{ keyword: "16273", description: "AURP" },{ keyword: "17038", description: "AVG.Update" },{ keyword: "30059", description: "AVI.Media.Player" },{ keyword: "16398", description: "AX.25" },{ keyword: "31563", description: "Absolute.Manage" },{ keyword: "37499", description: "Accellion" },{ keyword: "37493", description: "Access.Remote.PC" },{ keyword: "31402", description: "AccessGrid" },{ keyword: "38993", description: "Acrobat.Cloud" },{ keyword: "38995", description: "Acrobat.Cloud_Download" },{ keyword: "38994", description: "Acrobat.Cloud_Upload" },{ keyword: "23217", description: "Acronis.Snap.Deploy" },{ keyword: "25959", description: "Active.Directory" },{ keyword: "36481", description: "ActiveCampaign" },{ keyword: "36482", description: "ActiveCampaign_File.Upload" },{ keyword: "26886", description: "Activesync" },{ keyword: "30156", description: "Addicting.Games" },{ keyword: "27754", description: "Adobe.Connect" },{ keyword: "36931", description: "Adobe.Connect_Meeting.Chat" },{ keyword: "32257", description: "Adobe.Connect_Meeting.Remote.Control" },{ keyword: "36975", description: "Adobe.Connect_Meeting.Share.Document.Upload" },{ keyword: "36953", description: "Adobe.Connect_Meeting.Share.My.Screen" },{ keyword: "36960", description: "Adobe.Connect_Meeting.Share.Whiteboard" },{ keyword: "31532", description: "Adobe.Connectnow" },{ keyword: "35982", description: "Adobe.Creative.Cloud" },{ keyword: "35983", description: "Adobe.Creative.Cloud_File.Download" },{ keyword: "35984", description: "Adobe.Creative.Cloud_File.Upload" },{ keyword: "16683", description: "Adobe.Media.Player" },{ keyword: "34205", description: "Adobe.Online.Office" },{ keyword: "26806", description: "Adobe.Sendnow" },{ keyword: "15951", description: "Adobe.Update" },{ keyword: "30061", description: "Adobe.View" },{ keyword: "30055", description: "Adobe.Website.Download" },{ keyword: "36168", description: "AffinityLive" },{ keyword: "36170", description: "AffinityLive_New.Project" },{ keyword: "25461", description: "Ahsay.Acbee" },{ keyword: "31252", description: "Aion" },{ keyword: "25238", description: "Air.Video" },{ keyword: "39107", description: "AirWatch.MDM.Agent" },{ keyword: "38100", description: "Airdroid" },{ keyword: "32165", description: "Airport.Utility.mDNS" },{ keyword: "33238", description: "Airtime" },{ keyword: "23662", description: "Akamai.NetSessionInterface" },{ keyword: "16789", description: "Alexa.Toolbar" },{ keyword: "16491", description: "Alibaba" },{ keyword: "17601", description: "Alibaba.TradeManager" },{ keyword: "16783", description: "Alitalk" },{ keyword: "24734", description: "All.Slots.Casino" },{ keyword: "30169", description: "AllMusic" },{ keyword: "32343", description: "Alpemix" },{ keyword: "16492", description: "Amazon" },{ keyword: "27210", description: "Amazon.AWS" },{ keyword: "37172", description: "Amazon.AWS.Console" },{ keyword: "36740", description: "Amazon.AWS_EC2" },{ keyword: "35944", description: "Amazon.AWS_S3" },{ keyword: "26875", description: "Amazon.Cloud.Drive" },{ keyword: "35598", description: "Amazon.Cloud.Drive_File.Download" },{ keyword: "26873", description: "Amazon.Cloud.Drive_File.Upload" },{ keyword: "28046", description: "Amazon.Instant.Video" },{ keyword: "38075", description: "Amazon.Mobile" },{ keyword: "28049", description: "Amazon.Unbox" },{ keyword: "38540", description: "Amazon_Login" },{ keyword: "24424", description: "Ameba.Now" },{ keyword: "17840", description: "Ammyy.Admin" },{ keyword: "31605", description: "Android" },{ keyword: "29843", description: "Android.Market" },{ keyword: "38266", description: "Any.Do" },{ keyword: "39164", description: "AnyDesk" },{ keyword: "40123", description: "AnyMeeting" },{ keyword: "37518", description: "Anyplace.Control" },{ keyword: "30032", description: "Ap.Archive" },{ keyword: "38981", description: "Apache.Cassandra" },{ keyword: "30093", description: "Apollon" },{ keyword: "38997", description: "AppGuru" },{ keyword: "24305", description: "Applane.CRM" },{ keyword: "37591", description: "Apple.Daily" },{ keyword: "37934", description: "Apple.Daily_Video" },{ keyword: "38109", description: "Apple.Game.Center" },{ keyword: "25953", description: "Apple.Ipad" },{ keyword: "25903", description: "Apple.Iphone" },{ keyword: "35151", description: "Apple.Maps" },{ keyword: "41680", description: "Apple.News" },{ keyword: "37619", description: "Apple.Remote.Desktop" },{ keyword: "16171", description: "Apple.Software.Update" },{ keyword: "38900", description: "Apple.Store" },{ keyword: "39243", description: "Apple.iOS.Push.Notification" },{ keyword: "31498", description: "Applicability.Statement.2" },{ keyword: "36718", description: "Appscale" },{ keyword: "27508", description: "Apt-Get" },{ keyword: "30074", description: "Arctic.Torrent" },{ keyword: "12183", description: "Ares" },{ keyword: "11768", description: "Ares_Chat.Join" },{ keyword: "31251", description: "Armagetron" },{ keyword: "30340", description: "Armor.Games" },{ keyword: "26563", description: "Aruba.PAPI" },{ keyword: "36933", description: "Arvixe" },{ keyword: "36468", description: "Ask.Fm" },{ keyword: "16791", description: "Ask.Search.Safe.Search.Off" },{ keyword: "20922", description: "Aspera" },{ keyword: "26583", description: "Astrill" },{ keyword: "27507", description: "Asus.Webstorage" },{ keyword: "36891", description: "Atlassian.Confluence" },{ keyword: "36596", description: "Atlassian.JIRA" },{ keyword: "16425", description: "Atom.Publishing.Protocol" },{ keyword: "26617", description: "Att.Connect" },{ keyword: "39171", description: "Authentic8.Silo" },{ keyword: "39546", description: "AutoDesk.360" },{ keyword: "39547", description: "AutoDesk.360_Upload" },{ keyword: "35202", description: "AutoHideIP" },{ keyword: "16423", description: "Autobahn.Accelerator" },{ keyword: "39591", description: "Autodesk.Buzzsaw" },{ keyword: "31989", description: "Avast.Update" },{ keyword: "26470", description: "Avaya.Webalive" },{ keyword: "24265", description: "Avira.Update" },{ keyword: "36205", description: "AzureWatch" },{ keyword: "16080", description: "Azureus" },{ keyword: "16062", description: "BBC.IPlayer" },{ keyword: "30076", description: "BBC.IPlayer_TV.Channel" },{ keyword: "30238", description: "BBC.Online" },{ keyword: "34244", description: "BBCP" },{ keyword: "16237", description: "BBN.RCC.MON" },{ keyword: "25172", description: "BBbroadcast" },{ keyword: "35928", description: "BFD" },{ keyword: "16701", description: "BGP" },{ keyword: "28622", description: "BICC" },{ keyword: "16311", description: "BNA" },{ keyword: "16665", description: "BOINC" },{ keyword: "16250", description: "BOOTP" },{ keyword: "16377", description: "BR.SAT.MON" },{ keyword: "30086", description: "BTJunki" },{ keyword: "16116", description: "Babelgum" },{ keyword: "24735", description: "Babylon" },{ keyword: "16189", description: "Back.Orifice" },{ keyword: "24924", description: "Backblaze" },{ keyword: "35798", description: "Backblaze_Backup" },{ keyword: "35800", description: "Backblaze_File.Download" },{ keyword: "16142", description: "Backpack" },{ keyword: "17153", description: "Backup.Exec" },{ keyword: "35941", description: "Backup.Genie_Download" },{ keyword: "35940", description: "Backup.Genie_File.Upload" },{ keyword: "35942", description: "Backup.Genie_Share" },{ keyword: "38990", description: "Bacula" },{ keyword: "38991", description: "Bacula_Backup" },{ keyword: "38992", description: "Bacula_Restore" },{ keyword: "23117", description: "Badongo" },{ keyword: "26193", description: "Badoo" },{ keyword: "16784", description: "Baidu.Hi" },{ keyword: "33881", description: "Baidu.Hi_Audio.Video" },{ keyword: "31079", description: "Baidu.Hi_File.Transfer" },{ keyword: "24889", description: "Baidu.Hi_Games" },{ keyword: "24817", description: "Baidu.Hi_Web" },{ keyword: "37722", description: "Baidu.IME" },{ keyword: "31279", description: "Baidu.Image" },{ keyword: "39395", description: "Baidu.P2P" },{ keyword: "35972", description: "Baidu.Pan" },{ keyword: "35981", description: "Baidu.Pan_File.Download" },{ keyword: "35977", description: "Baidu.Pan_File.Upload" },{ keyword: "39062", description: "Baidu.PcFaster" },{ keyword: "34927", description: "Baidu.Player" },{ keyword: "38005", description: "Baidu.Search" },{ keyword: "16086", description: "Baidu.Tieba" },{ keyword: "31281", description: "Baidu.Video" },{ keyword: "16780", description: "Baidu.Xiaba" },{ keyword: "39484", description: "Baidu.bot" },{ keyword: "36576", description: "BambooHR" },{ keyword: "36577", description: "BambooHR_File.Download" },{ keyword: "36578", description: "BambooHR_File.Upload" },{ keyword: "36296", description: "Banckle" },{ keyword: "36298", description: "Banckle_Chat" },{ keyword: "17521", description: "Baofeng" },{ keyword: "26394", description: "Barablu" },{ keyword: "35968", description: "Barracuda" },{ keyword: "35969", description: "Barracuda_Backup" },{ keyword: "35971", description: "Barracuda_Download" },{ keyword: "35970", description: "Barracuda_Restore" },{ keyword: "35973", description: "Barracuda_Share" },{ keyword: "39071", description: "Base.CRM" },{ keyword: "36421", description: "Basecamp" },{ keyword: "36423", description: "Basecamp_Add.Todolist" },{ keyword: "36508", description: "Batchbook" },{ keyword: "28885", description: "Battle.Net" },{ keyword: "30068", description: "Battlefield.Game" },{ keyword: "39194", description: "BeAnywhere.Support.Express" },{ keyword: "26286", description: "Beamyourscreen" },{ keyword: "16785", description: "Bearshare" },{ keyword: "39550", description: "Beats.Music" },{ keyword: "16653", description: "Big.Brother" },{ keyword: "31208", description: "Bigtent" },{ keyword: "36193", description: "Bimeapp" },{ keyword: "16664", description: "Bing.Maps" },{ keyword: "31913", description: "Bing.Maps_Directions" },{ keyword: "32357", description: "Bing.Search" },{ keyword: "31910", description: "Bing.Search_Image" },{ keyword: "17177", description: "Bing.Search_MSN" },{ keyword: "17482", description: "Bing.Search_Safe.Search.Off" },{ keyword: "28889", description: "Bing.Toolbar" },{ keyword: "41601", description: "Bing_Search.Phrase" },{ keyword: "38732", description: "Bit.ly" },{ keyword: "36326", description: "BitDefender.Safebox" },{ keyword: "36327", description: "BitDefender.Safebox_Folder.Sync" },{ keyword: "36328", description: "BitDefender.Safebox_Sharing" },{ keyword: "17042", description: "BitDefender.Update" },{ keyword: "6", description: "BitTorrent" },{ keyword: "35348", description: "BitTorrent.Sync" },{ keyword: "31531", description: "BitTyrant" },{ keyword: "35736", description: "Bitbucket_File.Download" },{ keyword: "35723", description: "Bitbucket_File.Upload" },{ keyword: "35729", description: "Bitbucket_Import" },{ keyword: "35739", description: "Bitcasa_File.Upload" },{ keyword: "36557", description: "Bitcoin" },{ keyword: "25649", description: "Bitcomet.HTTP.Seed" },{ keyword: "39074", description: "Bittorrent.Bleep" },{ keyword: "29307", description: "BlackBerry.Enterprise" },{ keyword: "32342", description: "Blackberry.Appworld" },{ keyword: "31104", description: "Blackboard_Web.Conferencing" },{ keyword: "36139", description: "Blinksale" },{ keyword: "16796", description: "Blinkx.Video.Search" },{ keyword: "30073", description: "Blogger" },{ keyword: "30079", description: "Bloomberg" },{ keyword: "31277", description: "Bloomberg.Bna" },{ keyword: "31306", description: "Bloomberg.Business" },{ keyword: "36217", description: "Bloomfire" },{ keyword: "36219", description: "Bloomfire_Invite" },{ keyword: "36218", description: "Bloomfire_Post" },{ keyword: "38063", description: "Bluejeans" },{ keyword: "16131", description: "BnB" },{ keyword: "16484", description: "Bnbpopo" },{ keyword: "16500", description: "BomberClone" },{ keyword: "17731", description: "Bomgar.Jump.Client" },{ keyword: "35584", description: "Box" },{ keyword: "35586", description: "Box_File.Download" },{ keyword: "35585", description: "Box_File.Upload" },{ keyword: "38654", description: "Box_Login" },{ keyword: "30250", description: "Boxcar" },{ keyword: "30244", description: "Boxcar_Add.Services" },{ keyword: "30253", description: "Boxcar_View.Messages" },{ keyword: "24474", description: "Boxnet.Edit" },{ keyword: "27238", description: "Brightcove" },{ keyword: "36134", description: "Brightpearl" },{ keyword: "38952", description: "Browsec" },{ keyword: "34816", description: "Bubbly" },{ keyword: "17573", description: "Bugzilla" },{ keyword: "17033", description: "Bypass" },{ keyword: "16725", description: "CA.MQ.Backup" },{ keyword: "16772", description: "CBS.Stream" },{ keyword: "38042", description: "CBS.Video" },{ keyword: "16234", description: "CBT" },{ keyword: "16365", description: "CFTP" },{ keyword: "25471", description: "CGI.IRC" },{ keyword: "16675", description: "CGIProxy" },{ keyword: "17048", description: "CMP" },{ keyword: "38350", description: "CNLive.com" },{ keyword: "39380", description: "CNN.Video" },{ keyword: "18090", description: "CNTV" },{ keyword: "17049", description: "COPS" },{ keyword: "16663", description: "CORBA" },{ keyword: "16374", description: "CPHB" },{ keyword: "16373", description: "CPNX" },{ keyword: "38247", description: "CPUminer" },{ keyword: "16451", description: "CRTP" },{ keyword: "16452", description: "CRUDP" },{ keyword: "30175", description: "CTorrent" },{ keyword: "16075", description: "CVS" },{ keyword: "35788", description: "CX" },{ keyword: "35790", description: "CX_Download" },{ keyword: "35789", description: "CX_Upload" },{ keyword: "16955", description: "Cabos" },{ keyword: "39350", description: "Cacaoweb" },{ keyword: "24977", description: "Caihong" },{ keyword: "16153", description: "Camfrog" },{ keyword: "36816", description: "Campaign.Monitor" },{ keyword: "16148", description: "Campfire" },{ keyword: "25833", description: "Capwap" },{ keyword: "35642", description: "Carbonite_File.Download" },{ keyword: "34301", description: "Care2" },{ keyword: "31895", description: "Cellufun" },{ keyword: "37706", description: "Censhare" },{ keyword: "16666", description: "Centric.CRM" },{ keyword: "36410", description: "ChannelsManager" },{ keyword: "39053", description: "Chanvanvan" },{ keyword: "16243", description: "Chaos.Protocol" },{ keyword: "16613", description: "Chargen" },{ keyword: "38520", description: "ChatON" },{ keyword: "38561", description: "ChatON_File.Transfer" },{ keyword: "37536", description: "Chatango" },{ keyword: "14904", description: "Chikka" },{ keyword: "16220", description: "Chinagames" },{ keyword: "29255", description: "Chinaren.Class_Apps" },{ keyword: "29525", description: "Chinaren.Class_Chat" },{ keyword: "29432", description: "Chinaren.Class_Mail" },{ keyword: "29526", description: "Chinaren.Class_Posting" },{ keyword: "29610", description: "Chrome.Remote.Desktop" },{ keyword: "16985", description: "Chrome.Update" },{ keyword: "33000", description: "Chrome.Webstore" },{ keyword: "29867", description: "Cienradios" },{ keyword: "34339", description: "Circleofmoms" },{ keyword: "27948", description: "Cisco.VPN" },{ keyword: "38274", description: "Cisco.VPN.Client" },{ keyword: "21114", description: "Citrix.ICA" },{ keyword: "37721", description: "Citrix.ICA_FileTransfer" },{ keyword: "37695", description: "Citrix.ICA_Print" },{ keyword: "33178", description: "Citrix.Receiver" },{ keyword: "31290", description: "Clarin.Video" },{ keyword: "34736", description: "Clash.Of.Clans" },{ keyword: "39676", description: "ClearSlide" },{ keyword: "16646", description: "Clearspace" },{ keyword: "39651", description: "ClickMeeting" },{ keyword: "26185", description: "Clickview" },{ keyword: "25282", description: "Clip2net" },{ keyword: "37762", description: "Clock2go" },{ keyword: "39684", description: "CloudForge" },{ keyword: "30274", description: "CloudMe" },{ keyword: "34558", description: "CloudOn" },{ keyword: "36299", description: "CloudSafe" },{ keyword: "25952", description: "Cloudmark.Desktop" },{ keyword: "36301", description: "Cloudsafe_File.Download" },{ keyword: "36300", description: "Cloudsafe_File.Upload" },{ keyword: "26628", description: "Club.Cooee" },{ keyword: "37915", description: "Code.Spaces" },{ keyword: "32259", description: "CombatArms" },{ keyword: "15962", description: "Comcast.Webmail" },{ keyword: "30165", description: "Comedy" },{ keyword: "33709", description: "Comm" },{ keyword: "16416", description: "Compaq.Peer" },{ keyword: "26821", description: "Computrace" },{ keyword: "37166", description: "Conduit.Search.Protect" },{ keyword: "16481", description: "Conquer" },{ keyword: "33661", description: "Constant.Contact" },{ keyword: "35698", description: "Constant.Contact_Create.Event" },{ keyword: "31635", description: "ContactAtOnce" },{ keyword: "36195", description: "Contactology" },{ keyword: "36196", description: "Contactology_File.Upload" },{ keyword: "36814", description: "CoolHandle" },{ keyword: "18181", description: "Copilot" },{ keyword: "36027", description: "Copy" },{ keyword: "36031", description: "Copy_File.Download" },{ keyword: "36029", description: "Copy_File.Upload" },{ keyword: "34575", description: "Corkscrew" },{ keyword: "27414", description: "CounterStrike" },{ keyword: "15970", description: "Cox.Webmail" },{ keyword: "39102", description: "Cproxy" },{ keyword: "30090", description: "Craigslist" },{ keyword: "20923", description: "Crashplan" },{ keyword: "35814", description: "Crashplan_File.Download" },{ keyword: "35812", description: "Crashplan_File.Upload" },{ keyword: "36460", description: "CrazyRemote" },{ keyword: "16050", description: "CrossLoop" },{ keyword: "32641", description: "Cubby" },{ keyword: "37084", description: "Cubrid" },{ keyword: "16610", description: "Cups" },{ keyword: "25907", description: "Cvsup" },{ keyword: "28588", description: "CyberGhost.VPN" },{ keyword: "16338", description: "Cyworld" },{ keyword: "17149", description: "DB2" },{ keyword: "30134", description: "DC++" },{ keyword: "37585", description: "DC.Universe.Online" },{ keyword: "16282", description: "DCCP" },{ keyword: "16254", description: "DCN.MEAS" },{ keyword: "16287", description: "DDP" },{ keyword: "16436", description: "DDX" },{ keyword: "16387", description: "DGP" },{ keyword: "16214", description: "DHCP" },{ keyword: "28198", description: "DHCPv6" },{ keyword: "16992", description: "DLS" },{ keyword: "16993", description: "DLS.RPN" },{ keyword: "16994", description: "DLS.WPN" },{ keyword: "16195", description: "DNS" },{ keyword: "39624", description: "DNS.TXT.Records.Tunneling" },{ keyword: "17763", description: "DNS_DNS2TCP" },{ keyword: "31496", description: "DNS_DNSCrypt" },{ keyword: "12634", description: "DNS_Dynamic.Update" },{ keyword: "33704", description: "DNS_Request.ANY.Record" },{ keyword: "10357", description: "DNS_Zone.Transfer" },{ keyword: "16515", description: "DRDA" },{ keyword: "16310", description: "DSR" },{ keyword: "37050", description: "DTLS" },{ keyword: "16072", description: "Dailymotion" },{ keyword: "26035", description: "Dameware.Remote" },{ keyword: "16814", description: "Dark.Age.Of.Camelot" },{ keyword: "25241", description: "Daum.Blog" },{ keyword: "25242", description: "Daum.Cafe" },{ keyword: "33309", description: "Daum.Cloud" },{ keyword: "39029", description: "Daum.Cloud_AutoSync" },{ keyword: "36114", description: "Daum.Cloud_Download" },{ keyword: "36115", description: "Daum.Cloud_Upload" },{ keyword: "28125", description: "Daum.Mail" },{ keyword: "36136", description: "Daum.Mail_Attachment" },{ keyword: "33112", description: "Daum.MyPeople" },{ keyword: "38966", description: "Daum.Shopping" },{ keyword: "33312", description: "Daum.Tvpot" },{ keyword: "16625", description: "Daytime" },{ keyword: "16450", description: "Dazhihui" },{ keyword: "36244", description: "Dbank" },{ keyword: "27147", description: "Dcc.Antispam" },{ keyword: "25441", description: "Dcinside" },{ keyword: "16349", description: "Dealio.Toolbar" },{ keyword: "16040", description: "Deezer" },{ keyword: "31160", description: "Dell.Kace" },{ keyword: "30796", description: "Dell.Update" },{ keyword: "35825", description: "Desk.Com" },{ keyword: "18119", description: "Deskshare" },{ keyword: "30098", description: "DeviantART" },{ keyword: "16483", description: "Dhxy" },{ keyword: "28843", description: "Diameter" },{ keyword: "34616", description: "Dicom" },{ keyword: "34517", description: "Dicom_C.Echo.Request" },{ keyword: "34516", description: "Dicom_C.Find.Request" },{ keyword: "34515", description: "Dicom_C.Get.Request" },{ keyword: "34514", description: "Dicom_C.Move.Request" },{ keyword: "34512", description: "Dicom_C.Store.Request" },{ keyword: "34507", description: "Dicom_N.Action.Request" },{ keyword: "34506", description: "Dicom_N.Create.Request" },{ keyword: "34505", description: "Dicom_N.Get.Request" },{ keyword: "34503", description: "Dicom_N.Set.Request" },{ keyword: "20942", description: "Digidelivery" },{ keyword: "17419", description: "Digsby" },{ keyword: "17538", description: "Diino" },{ keyword: "109051910", description: "Direct.Connect" },{ keyword: "16638", description: "Discard" },{ keyword: "35824", description: "Disqus" },{ keyword: "16858", description: "Distcc" },{ keyword: "30159", description: "Dlisted" },{ keyword: "41612", description: "Dnscat2" },{ keyword: "36189", description: "Docebo_File.Upload" },{ keyword: "38976", description: "Doceri" },{ keyword: "31983", description: "Docstoc" },{ keyword: "24923", description: "Dofus" },{ keyword: "16968", description: "Doshow" },{ keyword: "24922", description: "Doshow.IM" },{ keyword: "39541", description: "DotVPN" },{ keyword: "11933", description: "Download.Accelerator.Plus" },{ keyword: "31667", description: "Draw.Free" },{ keyword: "26320", description: "DriveHQ" },{ keyword: "38768", description: "Driver.Booster.Update" },{ keyword: "35163", description: "DroidVPN" },{ keyword: "17459", description: "Dropbox" },{ keyword: "36313", description: "Dropbox.Lan.Sync.Discovery.Protocol" },{ keyword: "29604", description: "Dropbox_Client.Sync" },{ keyword: "35421", description: "Dropbox_File.Download" },{ keyword: "35420", description: "Dropbox_File.Upload" },{ keyword: "38542", description: "Dropbox_Login" },{ keyword: "38959", description: "Droplr" },{ keyword: "38960", description: "Droplr_Download" },{ keyword: "38975", description: "Droplr_Link" },{ keyword: "38974", description: "Droplr_Preview" },{ keyword: "38958", description: "Droplr_Upload" },{ keyword: "37659", description: "Dropsend" },{ keyword: "37676", description: "Dropsend_File.Upload" },{ keyword: "30127", description: "Drupal" },{ keyword: "38778", description: "Druva.InSync" },{ keyword: "16825", description: "DuDu.Download.Accelerator" },{ keyword: "17039", description: "Duba.Update" },{ keyword: "38351", description: "Dudu" },{ keyword: "38337", description: "Duolingo" },{ keyword: "31019", description: "EA.FIFA" },{ keyword: "16507", description: "EBay.Desktop" },{ keyword: "16690", description: "EBay.Toolbar" },{ keyword: "16235", description: "EGP" },{ keyword: "16389", description: "EIGRP" },{ keyword: "38038", description: "EMCO.Remote.Console" },{ keyword: "16241", description: "EMCON" },{ keyword: "16404", description: "ENCAP" },{ keyword: "39101", description: "ESET.RemoteAdministrator" },{ keyword: "16312", description: "ESP.IP" },{ keyword: "25886", description: "ESP.UDP" },{ keyword: "16403", description: "ETHERIP" },{ keyword: "40269", description: "Easy.Proxy" },{ keyword: "36185", description: "Easyprojects" },{ keyword: "36186", description: "Easyprojects_File.Upload" },{ keyword: "26340", description: "Easyshare" },{ keyword: "16614", description: "Echo" },{ keyword: "36615", description: "EchoSign" },{ keyword: "26281", description: "Echoware" },{ keyword: "7", description: "Edonkey" },{ keyword: "33764", description: "Egnyte" },{ keyword: "35764", description: "Egnyte_File.Download" },{ keyword: "35763", description: "Egnyte_File.Upload" },{ keyword: "33308", description: "Ehard" },{ keyword: "16630", description: "Eiq.Sec.Analyzer" },{ keyword: "17165", description: "Eklogin" },{ keyword: "37197", description: "ElasticSearch" },{ keyword: "36302", description: "Elephant.Drive" },{ keyword: "27314", description: "EndNote" },{ keyword: "30123", description: "Engadge" },{ keyword: "36790", description: "EngineYard.Cloud" },{ keyword: "39017", description: "Ericom.AccessNow" },{ keyword: "16184", description: "Eroom.Net" },{ keyword: "26283", description: "Esignal" },{ keyword: "26380", description: "Estos.Procall" },{ keyword: "36664", description: "Eucalyptus" },{ keyword: "35936", description: "Evault_Backup" },{ keyword: "35939", description: "Evault_Restore" },{ keyword: "35937", description: "Evault_Synchronize" },{ keyword: "26848", description: "Eve.Online" },{ keyword: "36484", description: "Eventbrite" },{ keyword: "36002", description: "Everbox" },{ keyword: "39212", description: "Evernote_File.Download" },{ keyword: "39211", description: "Evernote_File.Upload" },{ keyword: "39210", description: "Evernote_Login" },{ keyword: "25453", description: "Evony" },{ keyword: "24703", description: "Exchange.Server" },{ keyword: "39492", description: "Excite.bot" },{ keyword: "30147", description: "ExtraTorrent" },{ keyword: "16546", description: "Eyejot" },{ keyword: "17172", description: "EzPeer" },{ keyword: "16458", description: "FC" },{ keyword: "16447", description: "FIRE" },{ keyword: "28389", description: "FIX.Protocol" },{ keyword: "38344", description: "FOX.Television.Shows" },{ keyword: "23638", description: "FSAE" },{ keyword: "15896", description: "FTP" },{ keyword: "152305673", description: "FTP_Command" },{ keyword: "16427", description: "FTP_Data" },{ keyword: "24426", description: "FaceTime" },{ keyword: "15832", description: "Facebook" },{ keyword: "17735", description: "Facebook.App" },{ keyword: "32927", description: "Facebook.App_AngryBirds" },{ keyword: "33918", description: "Facebook.App_AvengersAlliance" },{ keyword: "35615", description: "Facebook.App_Bubble.Fairyland" },{ keyword: "33917", description: "Facebook.App_BubbleSafari" },{ keyword: "35133", description: "Facebook.App_CandyCrushSaga" },{ keyword: "31985", description: "Facebook.App_CastleVille" },{ keyword: "31986", description: "Facebook.App_CityVille" },{ keyword: "35079", description: "Facebook.App_Criminalcase" },{ keyword: "33919", description: "Facebook.App_EmpiresAndAllies" },{ keyword: "36720", description: "Facebook.App_Happyland" },{ keyword: "35136", description: "Facebook.App_IAmPlayr" },{ keyword: "30120", description: "Facebook.App_Kongregate" },{ keyword: "30366", description: "Facebook.App_MafiaWars" },{ keyword: "32822", description: "Facebook.App_Miscrits" },{ keyword: "30370", description: "Facebook.App_My.Tribe" },{ keyword: "23813", description: "Facebook.App_Name" },{ keyword: "30373", description: "Facebook.App_Ninja.Saga" },{ keyword: "35137", description: "Facebook.App_PetRescueSaga" },{ keyword: "34880", description: "Facebook.App_Playhappyfarm" },{ keyword: "34291", description: "Facebook.App_RestaurantCity" },{ keyword: "35534", description: "Facebook.App_SocialRSS" },{ keyword: "33758", description: "Facebook.App_SongPop" },{ keyword: "32239", description: "Facebook.App_Sorority.Life" },{ keyword: "35135", description: "Facebook.App_TopEleven" },{ keyword: "32285", description: "Facebook.App_Typing.Maniac" },{ keyword: "32311", description: "Facebook.App_Wild.Ones" },{ keyword: "31984", description: "Facebook.App_WordsWithFriends" },{ keyword: "32313", description: "Facebook.App_Yoville" },{ keyword: "40934", description: "Facebook.Messenger.Image.Transfer" },{ keyword: "40935", description: "Facebook.Messenger.Video.Transfer" },{ keyword: "40933", description: "Facebook.Messenger.VoIP.Call" },{ keyword: "39381", description: "Facebook.Messenger.Voice.Message" },{ keyword: "15722", description: "Facebook_Chat" },{ keyword: "38517", description: "Facebook_File.Download" },{ keyword: "24318", description: "Facebook_File.Upload" },{ keyword: "29210", description: "Facebook_Like.Button" },{ keyword: "38468", description: "Facebook_Login" },{ keyword: "22922", description: "Facebook_Plugins" },{ keyword: "23260", description: "Facebook_Post" },{ keyword: "35523", description: "Facebook_Search" },{ keyword: "17399", description: "Facebook_Video.Play" },{ keyword: "24468", description: "FarmVille" },{ keyword: "18025", description: "Fast.Tudou" },{ keyword: "16808", description: "FastTV" },{ keyword: "16049", description: "FastViewer" },{ keyword: "16018", description: "Fastmail.FM" },{ keyword: "38223", description: "Fc2" },{ keyword: "30164", description: "Feeddler" },{ keyword: "16709", description: "Feedreader" },{ keyword: "16607", description: "Fenxijia" },{ keyword: "16761", description: "Fetion" },{ keyword: "35172", description: "Fetion_AddBuddy" },{ keyword: "25147", description: "Fetion_File.Transfer" },{ keyword: "35170", description: "Fetion_Login" },{ keyword: "35175", description: "Fetion_SendMessage" },{ keyword: "18123", description: "File.Upload.HTTP" },{ keyword: "36823", description: "FileApp" },{ keyword: "17182", description: "FileGuri" },{ keyword: "36354", description: "Filecloud.io_File.Download" },{ keyword: "36353", description: "Filecloud.io_File.Upload" },{ keyword: "16802", description: "Filemaker" },{ keyword: "16803", description: "Filemaker_Web.Publishing" },{ keyword: "24891", description: "Filer.Cx" },{ keyword: "38107", description: "Filesanywhere" },{ keyword: "38908", description: "Finch" },{ keyword: "16264", description: "Finger" },{ keyword: "39340", description: "FireChat" },{ keyword: "38073", description: "Firedrive.Login" },{ keyword: "16983", description: "Firefox.Update" },{ keyword: "24912", description: "First.Class" },{ keyword: "16007", description: "Flash.Proxy.Auto.Discovery" },{ keyword: "30709", description: "Flash.SocketPolicy.Server" },{ keyword: "15890", description: "FlashGet" },{ keyword: "40768", description: "FlashVPN" },{ keyword: "27459", description: "Flexnet.Connect" },{ keyword: "16041", description: "Flickr" },{ keyword: "30953", description: "Flickr_File.Upload" },{ keyword: "38685", description: "Flickr_Login" },{ keyword: "36293", description: "Flipdrive" },{ keyword: "36295", description: "Flipdrive_File.Download" },{ keyword: "38910", description: "Flipp" },{ keyword: "34256", description: "Flowplayer" },{ keyword: "16490", description: "Fluxiom" },{ keyword: "25561", description: "Fogbugz" },{ keyword: "36236", description: "Foliocloud_Access.File" },{ keyword: "35787", description: "Formstack_File.Upload" },{ keyword: "17678", description: "FortiClient" },{ keyword: "27946", description: "Fortiguard.Search" },{ keyword: "37364", description: "Forward" },{ keyword: "25195", description: "Fotki" },{ keyword: "26631", description: "Foursquare" },{ keyword: "40319", description: "Foursquare_File.Upload" },{ keyword: "39283", description: "Foursquare_Login" },{ keyword: "41692", description: "Foursquare_Post" },{ keyword: "39190", description: "Fqrouter" },{ keyword: "34305", description: "Free.Download.Manager" },{ keyword: "16811", description: "Freedb.Search" },{ keyword: "39109", description: "Freedome" },{ keyword: "16771", description: "Freegate.Searching" },{ keyword: "37085", description: "Freepp" },{ keyword: "37053", description: "FreshBooks" },{ keyword: "36150", description: "Freshdesk_Reply.Ticket" },{ keyword: "16556", description: "Friendfeed" },{ keyword: "25089", description: "Fring" },{ keyword: "34455", description: "Fronter" },{ keyword: "30213", description: "FrostWire" },{ keyword: "26345", description: "Frozenway" },{ keyword: "17160", description: "Fsjoy" },{ keyword: "16723", description: "Funshion" },{ keyword: "36531", description: "Fusebill" },{ keyword: "18075", description: "Fuyoo" },{ keyword: "29309", description: "Fuze.Meeting" },{ keyword: "32280", description: "Fuze.Meeting_File.Transfer" },{ keyword: "32282", description: "Fuze.Meeting_Remote.Control" },{ keyword: "31554", description: "G3.Torrent" },{ keyword: "16514", description: "GDS.DB" },{ keyword: "16210", description: "GGP" },{ keyword: "16405", description: "GMTP" },{ keyword: "15851", description: "GMX.Webmail" },{ keyword: "18288", description: "GNU.HTTPTunnel" },{ keyword: "16329", description: "GNUnet" },{ keyword: "17004", description: "GOM.Player" },{ keyword: "16999", description: "GOM.TV" },{ keyword: "40642", description: "GOM.VPN" },{ keyword: "30136", description: "GQ" },{ keyword: "16309", description: "GRE" },{ keyword: "38387", description: "GREE" },{ keyword: "26487", description: "GTP" },{ keyword: "17540", description: "GTunnel" },{ keyword: "32355", description: "GTunnel_In.GTalk" },{ keyword: "16799", description: "Gadu.Gadu" },{ keyword: "18175", description: "Garena" },{ keyword: "33133", description: "Garena_Plus" },{ keyword: "30728", description: "Gatherplace" },{ keyword: "30731", description: "Gatherplace_Desktop.Sharing" },{ keyword: "37952", description: "Gawker" },{ keyword: "36506", description: "Geckoboard" },{ keyword: "25174", description: "Genesys" },{ keyword: "40424", description: "Genie" },{ keyword: "39233", description: "GetPrivate" },{ keyword: "36817", description: "GetResponse" },{ keyword: "38879", description: "GifBoom" },{ keyword: "36574", description: "GigaSpaces.Cloudify" },{ keyword: "38382", description: "GigaTribe" },{ keyword: "25936", description: "Git" },{ keyword: "35767", description: "Github_File.Download" },{ keyword: "30124", description: "Gizmodo" },{ keyword: "16557", description: "Gkrellm" },{ keyword: "16013", description: "Glype" },{ keyword: "15817", description: "Gmail" },{ keyword: "16170", description: "Gmail_Attachment" },{ keyword: "38726", description: "Gmail_Attachment.Download" },{ keyword: "38725", description: "Gmail_Attachment.Upload" },{ keyword: "41703", description: "Gmail_Chat" },{ keyword: "24479", description: "Gmail_Drive" },{ keyword: "41694", description: "Gmail_Send.Message" },{ keyword: "8", description: "Gnutella" },{ keyword: "23973", description: "Go.Global" },{ keyword: "16354", description: "GoToMeeting" },{ keyword: "16395", description: "GoToMyPC" },{ keyword: "32258", description: "Goagent" },{ keyword: "17199", description: "Goboogy" },{ keyword: "36660", description: "Godaddy" },{ keyword: "28595", description: "GogoClient" },{ keyword: "17779", description: "Gogobox" },{ keyword: "26346", description: "Gomeetnow" },{ keyword: "17352", description: "Goo.Webmail" },{ keyword: "39491", description: "Goo.bot" },{ keyword: "38953", description: "GoodSync" },{ keyword: "38131", description: "Google.Accounts" },{ keyword: "16035", description: "Google.Analytics" },{ keyword: "24467", description: "Google.App.Engine" },{ keyword: "35733", description: "Google.Bookmark_Add" },{ keyword: "35730", description: "Google.Bookmark_Edit" },{ keyword: "24307", description: "Google.Business.Apps" },{ keyword: "24410", description: "Google.Business.Apps_Calendar" },{ keyword: "24412", description: "Google.Business.Apps_Docs" },{ keyword: "24409", description: "Google.Business.Apps_Email" },{ keyword: "24411", description: "Google.Business.Apps_Sites" },{ keyword: "16053", description: "Google.Calendar" },{ keyword: "35459", description: "Google.Chrome.Bookmark.Sync" },{ keyword: "38324", description: "Google.Chrome.Microphone" },{ keyword: "33048", description: "Google.Cloud.Print" },{ keyword: "16526", description: "Google.Desktop" },{ keyword: "16541", description: "Google.Docs" },{ keyword: "40489", description: "Google.Docs_File.Access" },{ keyword: "38653", description: "Google.Docs_File.Download" },{ keyword: "23756", description: "Google.Docs_File.Upload" },{ keyword: "32121", description: "Google.Drive" },{ keyword: "38822", description: "Google.Drive.Client.Upload" },{ keyword: "32123", description: "Google.Drive_Edit" },{ keyword: "35434", description: "Google.Drive_File.Download" },{ keyword: "32417", description: "Google.Drive_File.Sharing" },{ keyword: "32122", description: "Google.Drive_File.Upload" },{ keyword: "16593", description: "Google.Earth" },{ keyword: "30269", description: "Google.FeedBurner" },{ keyword: "16698", description: "Google.Finance" },{ keyword: "17154", description: "Google.Groups" },{ keyword: "24471", description: "Google.Hangouts" },{ keyword: "37403", description: "Google.Hangouts_Picture.Transfer" },{ keyword: "37402", description: "Google.Hangouts_Video.Call" },{ keyword: "36249", description: "Google.Keep" },{ keyword: "25677", description: "Google.Location" },{ keyword: "24818", description: "Google.Maps" },{ keyword: "40494", description: "Google.Maps.API" },{ keyword: "36853", description: "Google.Maps_Street.View" },{ keyword: "28386", description: "Google.Music" },{ keyword: "17012", description: "Google.Picasa" },{ keyword: "16631", description: "Google.Picasa_File.Upload" },{ keyword: "33053", description: "Google.Play" },{ keyword: "28428", description: "Google.Plus" },{ keyword: "38766", description: "Google.Plus_File.Upload" },{ keyword: "29355", description: "Google.Plus_Post" },{ keyword: "23094", description: "Google.Search" },{ keyword: "31073", description: "Google.Search_Always.Instant.Show" },{ keyword: "32003", description: "Google.Search_Image" },{ keyword: "36963", description: "Google.Search_Mobile.Voice" },{ keyword: "31074", description: "Google.Search_Never.Instant.Show" },{ keyword: "13586", description: "Google.Search_Safe.Off" },{ keyword: "41600", description: "Google.Search_Search.Phrase" },{ keyword: "16804", description: "Google.Search_Video" },{ keyword: "11203", description: "Google.Talk" },{ keyword: "16351", description: "Google.Talk_File.Transfer" },{ keyword: "13128", description: "Google.Talk_Gmail.Chat" },{ keyword: "15930", description: "Google.Talk_Voice" },{ keyword: "15849", description: "Google.Toolbar" },{ keyword: "24473", description: "Google.Translate" },{ keyword: "31183", description: "Google.Translate_Auto" },{ keyword: "31184", description: "Google.Translate_Manual" },{ keyword: "29765", description: "Google.Update" },{ keyword: "34552", description: "Google.bot" },{ keyword: "38467", description: "Google_Login" },{ keyword: "16260", description: "Gopher" },{ keyword: "38366", description: "Gossup" },{ keyword: "31380", description: "Gotoassist" },{ keyword: "37454", description: "Goverlan" },{ keyword: "17727", description: "Graboid.Video" },{ keyword: "36818", description: "GravityForms" },{ keyword: "36203", description: "Grepsr" },{ keyword: "36204", description: "Grepsr_File.Upload" },{ keyword: "27218", description: "Gridftp" },{ keyword: "39449", description: "Grindr" },{ keyword: "30094", description: "Grooveshark" },{ keyword: "24804", description: "Grooveshark_Music.Listening" },{ keyword: "25906", description: "GroupWise" },{ keyword: "17901", description: "Guildwars" },{ keyword: "16579", description: "Guotaijunan.Dazhihui" },{ keyword: "16649", description: "H.225.0.Call.Setup" },{ keyword: "25875", description: "H.225.0.RAS" },{ keyword: "16647", description: "H.245" },{ keyword: "28697", description: "H.248" },{ keyword: "37644", description: "HDFS" },{ keyword: "36628", description: "HFS.File.Server" },{ keyword: "16465", description: "HIP" },{ keyword: "39945", description: "HKTV.Video" },{ keyword: "34500", description: "HL7" },{ keyword: "16255", description: "HMP" },{ keyword: "39393", description: "HP.DataProtector" },{ keyword: "17193", description: "HP.Storage.Mirroring" },{ keyword: "36504", description: "HP.ePrint" },{ keyword: "17372", description: "HSRP" },{ keyword: "33487", description: "HTS" },{ keyword: "15879", description: "HTTP.Audio" },{ keyword: "15893", description: "HTTP.BROWSER" },{ keyword: "40469", description: "HTTP.BROWSER.Edge" },{ keyword: "34039", description: "HTTP.BROWSER_Chrome" },{ keyword: "34050", description: "HTTP.BROWSER_Firefox" },{ keyword: "34038", description: "HTTP.BROWSER_IE" },{ keyword: "34041", description: "HTTP.BROWSER_Opera" },{ keyword: "41392", description: "HTTP.BROWSER_Opera.Mini" },{ keyword: "34040", description: "HTTP.BROWSER_Safari" },{ keyword: "33224", description: "HTTP.Download.Accelerator" },{ keyword: "152305668", description: "HTTP.Method" },{ keyword: "17136", description: "HTTP.Segmented.Download" },{ keyword: "36467", description: "HTTP.Torrent" },{ keyword: "16695", description: "HTTP.Tunnel" },{ keyword: "15880", description: "HTTP.Video" },{ keyword: "40568", description: "HTTPS.BROWSER" },{ keyword: "17850", description: "Haiwangxing" },{ keyword: "32559", description: "Halo.Combat.Evolved" },{ keyword: "15887", description: "Hamachi" },{ keyword: "39119", description: "Hamicloud" },{ keyword: "28283", description: "Hangame" },{ keyword: "16219", description: "Haofang" },{ keyword: "36190", description: "Hasoffers" },{ keyword: "30341", description: "Hattrick" },{ keyword: "38336", description: "HayDay" },{ keyword: "26566", description: "Heatfountain" },{ keyword: "15924", description: "Helix.Community" },{ keyword: "36209", description: "HelpOnClick" },{ keyword: "16470", description: "Hexungudao" },{ keyword: "39396", description: "Hi.Player" },{ keyword: "16356", description: "Hi5" },{ keyword: "36347", description: "HiDrive_File.Download" },{ keyword: "36346", description: "HiDrive_File.Upload" },{ keyword: "38509", description: "Hide.All.IP" },{ keyword: "37958", description: "Hideman.VPN" },{ keyword: "31608", description: "Highrise" },{ keyword: "37212", description: "Hightail" },{ keyword: "39284", description: "Hike.Messenger" },{ keyword: "32844", description: "Hipchat" },{ keyword: "16787", description: "Hobowars" },{ keyword: "36774", description: "Hola.Unblocker" },{ keyword: "38016", description: "Honeywell.TotalConnect" },{ keyword: "30192", description: "HootSuite" },{ keyword: "16624", description: "Hopopt" },{ keyword: "16694", description: "Hopster" },{ keyword: "16167", description: "Horde.Webmail" },{ keyword: "26789", description: "Hosproxy" },{ keyword: "25380", description: "Host" },{ keyword: "36807", description: "Hostway" },{ keyword: "16488", description: "Hotline" },{ keyword: "16706", description: "Hotspot.Shield" },{ keyword: "38782", description: "Httrack" },{ keyword: "37846", description: "Hubic" },{ keyword: "35746", description: "Hubpages_Publish" },{ keyword: "36999", description: "Hubspot" },{ keyword: "36072", description: "Huddle" },{ keyword: "36079", description: "Huddle_File.Download" },{ keyword: "36077", description: "Huddle_File.Upload" },{ keyword: "37985", description: "Huffington.Post" },{ keyword: "16097", description: "Hulu" },{ keyword: "38474", description: "Hulu_Login" },{ keyword: "38483", description: "Hulu_Video.Access" },{ keyword: "18082", description: "Huntmine" },{ keyword: "16478", description: "Hushmail" },{ keyword: "36387", description: "HyperOffice" },{ keyword: "24739", description: "Hyvesgames" },{ keyword: "16314", description: "I.NLSP" },{ keyword: "38249", description: "I2P" },{ keyword: "16437", description: "IATP" },{ keyword: "16841", description: "IAX2" },{ keyword: "27947", description: "IBM.Domino.Admin" },{ keyword: "16941", description: "IBM.Lotus.Notes" },{ keyword: "17917", description: "IBM.Sametime" },{ keyword: "30719", description: "IBM.SmartCloud" },{ keyword: "30712", description: "IBM.SmartCloud.Notes" },{ keyword: "31933", description: "IBM.SmartCloud_File.Sharing" },{ keyword: "31929", description: "IBM.SmartCloud_Meeting" },{ keyword: "31935", description: "IBM.SmartCloud_Meeting.Send.File" },{ keyword: "31936", description: "IBM.SmartCloud_Meeting.Share.Apps" },{ keyword: "24218", description: "IBM.Websphere.MQ" },{ keyword: "16206", description: "ICMP" },{ keyword: "2", description: "ICQ" },{ keyword: "16640", description: "ICQ2go" },{ keyword: "30256", description: "ICQ_File.Transfer" },{ keyword: "27728", description: "ICQ_Web" },{ keyword: "26582", description: "ICUII" },{ keyword: "11414", description: "ICY.Protocol" },{ keyword: "26399", description: "ICall" },{ keyword: "16285", description: "IDPR" },{ keyword: "16288", description: "IDPR.CMTP" },{ keyword: "16307", description: "IDRP" },{ keyword: "16406", description: "IFMP" },{ keyword: "35641", description: "IFTTT" },{ keyword: "16209", description: "IGMP" },{ keyword: "16236", description: "IGP" },{ keyword: "24755", description: "IHeartRadio" },{ keyword: "25434", description: "IKE" },{ keyword: "16290", description: "IL" },{ keyword: "25798", description: "IM.Plus" },{ keyword: "16103", description: "IMAP" },{ keyword: "27783", description: "IMAPS" },{ keyword: "152305671", description: "IMAP_Command" },{ keyword: "30138", description: "IMDB" },{ keyword: "39592", description: "IMDB.Trailer" },{ keyword: "16362", description: "IMesh" },{ keyword: "16211", description: "IP.In.IP" },{ keyword: "25459", description: "IP.Messenger" },{ keyword: "32609", description: "IP.Multicast" },{ keyword: "33907", description: "IP.Shield" },{ keyword: "16399", description: "IP.Within.IP" },{ keyword: "16372", description: "IPCV" },{ keyword: "16414", description: "IPComp" },{ keyword: "32075", description: "IPFix" },{ keyword: "16454", description: "IPLT" },{ keyword: "28632", description: "IPMI" },{ keyword: "16297", description: "IPP" },{ keyword: "16369", description: "IPPC" },{ keyword: "16417", description: "IPX.In.IP" },{ keyword: "16295", description: "IPv6.Frag" },{ keyword: "16321", description: "IPv6.ICMP" },{ keyword: "16291", description: "IPv6.In.IP" },{ keyword: "16363", description: "IPv6.NoNxt" },{ keyword: "16364", description: "IPv6.Opts" },{ keyword: "16294", description: "IPv6.Route" },{ keyword: "28938", description: "IRC" },{ keyword: "28936", description: "IRC_Chat" },{ keyword: "27810", description: "IRC_DCC.Chat" },{ keyword: "27811", description: "IRC_DCC.File.Transfer" },{ keyword: "27843", description: "IRC_DCC.Whiteboard" },{ keyword: "28940", description: "IRC_Join.Channel" },{ keyword: "16277", description: "IRTP" },{ keyword: "16996", description: "ISAKMP" },{ keyword: "17057", description: "ISCSI" },{ keyword: "16445", description: "ISIS.Over.IPv4" },{ keyword: "17603", description: "ISL.Light" },{ keyword: "16381", description: "ISO.IP" },{ keyword: "16278", description: "ISO.TP4" },{ keyword: "17334", description: "ITVPlayer" },{ keyword: "39344", description: "ITmages" },{ keyword: "26182", description: "Icap" },{ keyword: "16827", description: "Identd" },{ keyword: "16528", description: "Ilohamail" },{ keyword: "16608", description: "Iloveim" },{ keyword: "31161", description: "Imeet" },{ keyword: "38693", description: "Imgur_File.Upload" },{ keyword: "25198", description: "Imo" },{ keyword: "16055", description: "Imvu" },{ keyword: "28845", description: "Informix" },{ keyword: "30004", description: "Infront" },{ keyword: "35793", description: "Insightly" },{ keyword: "35797", description: "Insightly_File.Download" },{ keyword: "35796", description: "Insightly_File.Upload" },{ keyword: "30273", description: "InstaCalc" },{ keyword: "34527", description: "Instagram" },{ keyword: "39188", description: "Instagram_File.Upload" },{ keyword: "39187", description: "Instagram_Login" },{ keyword: "41698", description: "Instagram_Post" },{ keyword: "16643", description: "InstallAnywhere.Update" },{ keyword: "25945", description: "Instant.Housecall" },{ keyword: "35656", description: "Insync" },{ keyword: "35678", description: "Insync_File.Download" },{ keyword: "38885", description: "InterSystems.Cache" },{ keyword: "31201", description: "Invalidmob.CS" },{ keyword: "33826", description: "Iodine" },{ keyword: "26043", description: "Iperf" },{ keyword: "34435", description: "Irods" },{ keyword: "32650", description: "Issuu_File.Upload" },{ keyword: "36028", description: "JDI.Backup" },{ keyword: "16031", description: "Jabber" },{ keyword: "24429", description: "Jango" },{ keyword: "23971", description: "Java.Update" },{ keyword: "35820", description: "JavaForge" },{ keyword: "35821", description: "JavaForge_File.Download" },{ keyword: "35822", description: "JavaForge_File.Upload" },{ keyword: "16926", description: "JavaRMI" },{ keyword: "16928", description: "JavaRMI_Call" },{ keyword: "16932", description: "JavaRMI_Stream" },{ keyword: "38855", description: "Jenkins" },{ keyword: "16523", description: "Jianghaizhengquan" },{ keyword: "36050", description: "Jianguoyun" },{ keyword: "36052", description: "Jianguoyun_Download" },{ keyword: "36051", description: "Jianguoyun_Upload" },{ keyword: "36533", description: "Jobber" },{ keyword: "36535", description: "Jobber_Create.Quote" },{ keyword: "36534", description: "Jobber_New.Client" },{ keyword: "39696", description: "Jobvite" },{ keyword: "27082", description: "Join.Me" },{ keyword: "21668", description: "JonDo" },{ keyword: "16421", description: "Joost" },{ keyword: "36463", description: "Jotform" },{ keyword: "17188", description: "JuRen" },{ keyword: "37763", description: "Jumbomail" },{ keyword: "26061", description: "JumpDesktop" },{ keyword: "16775", description: "JumpTV" },{ keyword: "36792", description: "Jumpline" },{ keyword: "17567", description: "Just.VoIP" },{ keyword: "36351", description: "JustCloud_File.Download" },{ keyword: "25878", description: "Jxta" },{ keyword: "36237", description: "KBS.Mail" },{ keyword: "36240", description: "KBS.Mail_Attachment" },{ keyword: "17196", description: "KKBox" },{ keyword: "16367", description: "KRYPTOLAN" },{ keyword: "37056", description: "KT.Ucloud" },{ keyword: "38903", description: "KT.Ucloud_Download" },{ keyword: "38902", description: "KT.Ucloud_Upload" },{ keyword: "17145", description: "Kadmin" },{ keyword: "17148", description: "Kaillera" },{ keyword: "26377", description: "Kaixin001_Chat" },{ keyword: "24478", description: "Kaixin001_Mail" },{ keyword: "33494", description: "KakaoTalk" },{ keyword: "38512", description: "KakaoTalk_File.Transfer" },{ keyword: "35976", description: "KanBox_Download" },{ keyword: "35975", description: "KanBox_Upload" },{ keyword: "38064", description: "Kanban.Tool" },{ keyword: "38419", description: "Kaseya" },{ keyword: "16648", description: "Kaspersky.Update" },{ keyword: "17147", description: "Kawaks" },{ keyword: "9", description: "Kazaa" },{ keyword: "38861", description: "Kboing.music" },{ keyword: "34938", description: "Keek" },{ keyword: "16265", description: "Kerberos" },{ keyword: "24484", description: "KeyholeTV" },{ keyword: "39072", description: "KhanAcademy" },{ keyword: "35894", description: "Kik.Messenger" },{ keyword: "30139", description: "Kindle" },{ keyword: "36035", description: "Kingsoft.Kuaipan_Download" },{ keyword: "36034", description: "Kingsoft.Kuaipan_Upload" },{ keyword: "38380", description: "Kit.Systems" },{ keyword: "31614", description: "Kiwoom.Hero" },{ keyword: "17163", description: "Klogind" },{ keyword: "16517", description: "KnightOnline" },{ keyword: "30531", description: "Kontiki" },{ keyword: "25048", description: "Korea.Webmail" },{ keyword: "17146", description: "Kpasswd" },{ keyword: "16604", description: "Kproxy" },{ keyword: "17164", description: "Kshd" },{ keyword: "16537", description: "Ku6" },{ keyword: "16590", description: "Kugou" },{ keyword: "27104", description: "Kwmusic" },{ keyword: "16435", description: "L2TP" },{ keyword: "16392", description: "LARP" },{ keyword: "16173", description: "LDAP" },{ keyword: "16300", description: "LDP" },{ keyword: "31755", description: "LLMNR" },{ keyword: "16302", description: "LMP" },{ keyword: "16612", description: "LPD" },{ keyword: "16292", description: "LPR" },{ keyword: "39244", description: "LabTech.RMM" },{ keyword: "31943", description: "Lafango" },{ keyword: "38942", description: "Laiwang" },{ keyword: "38943", description: "Laiwang_FileTransfer" },{ keyword: "25388", description: "Lan" },{ keyword: "28100", description: "Laposte.Webmail" },{ keyword: "16778", description: "Last.FM" },{ keyword: "32752", description: "LastPass" },{ keyword: "16945", description: "Lava.Lava" },{ keyword: "39467", description: "LeBonCoin" },{ keyword: "16261", description: "Leaf.1" },{ keyword: "16262", description: "Leaf.2" },{ keyword: "31037", description: "League.Of.Legends" },{ keyword: "24897", description: "Leapfile" },{ keyword: "35614", description: "Letty" },{ keyword: "31486", description: "Letv" },{ keyword: "36342", description: "Lgecloud" },{ keyword: "36344", description: "Lgecloud_File.Download" },{ keyword: "36343", description: "Lgecloud_File.Upload" },{ keyword: "38905", description: "Lifesize" },{ keyword: "38163", description: "Lightshot" },{ keyword: "23689", description: "Lineage" },{ keyword: "16331", description: "LinkedIn" },{ keyword: "31485", description: "LinkedIn_Apps" },{ keyword: "40318", description: "LinkedIn_File.Download" },{ keyword: "40317", description: "LinkedIn_File.Upload" },{ keyword: "38645", description: "LinkedIn_Login" },{ keyword: "23257", description: "LinkedIn_Mail" },{ keyword: "25196", description: "LinkedIn_Post" },{ keyword: "16549", description: "LittleFighter" },{ keyword: "16426", description: "Live.Station" },{ keyword: "15856", description: "Live365" },{ keyword: "24006", description: "LiveTV.Toolbar" },{ keyword: "31021", description: "Livecare" },{ keyword: "17354", description: "Livedoor.Webmail" },{ keyword: "16355", description: "Livejournal" },{ keyword: "36462", description: "LoadImpact" },{ keyword: "38964", description: "Localtunnel" },{ keyword: "15891", description: "LogMeIn" },{ keyword: "31988", description: "LogMeIn_Rescue" },{ keyword: "27977", description: "Loglogic.MX.Virtual" },{ keyword: "36614", description: "LongJump" },{ keyword: "30167", description: "Lphant" },{ keyword: "36442", description: "LucidChart" },{ keyword: "36443", description: "LucidChart_File.Download" },{ keyword: "31857", description: "Lun" },{ keyword: "29350", description: "Lync_Apps.Sharing" },{ keyword: "28587", description: "Lync_Audio" },{ keyword: "28605", description: "Lync_File.Transfer" },{ keyword: "28597", description: "Lync_Video" },{ keyword: "16464", description: "MANET" },{ keyword: "16281", description: "MERIT.INP" },{ keyword: "16280", description: "MFE.NSP" },{ keyword: "16670", description: "MGCP" },{ keyword: "16401", description: "MICP" },{ keyword: "17094", description: "MIR2.ChuanQi" },{ keyword: "26525", description: "MIRC" },{ keyword: "38332", description: "MLB.com" },{ keyword: "16633", description: "MMS" },{ keyword: "32836", description: "MMSH" },{ keyword: "16317", description: "MOBILE" },{ keyword: "36572", description: "MPEG.TS" },{ keyword: "16463", description: "MPLS.In.IP" },{ keyword: "37200", description: "MQTT" },{ keyword: "24623", description: "MS.DFSR" },{ keyword: "16807", description: "MS.DTC" },{ keyword: "36194", description: "MS.Dynamics.CRM" },{ keyword: "36202", description: "MS.Dynamics.NAV" },{ keyword: "16767", description: "MS.FRSAPI.Map" },{ keyword: "27304", description: "MS.IsaFW.Client" },{ keyword: "39482", description: "MS.MSN.Bing.bot" },{ keyword: "25960", description: "MS.Netlogon" },{ keyword: "17953", description: "MS.Office.Communicator" },{ keyword: "17954", description: "MS.Office.Communicator_Audio" },{ keyword: "17957", description: "MS.Office.Communicator_File.Transfer" },{ keyword: "17956", description: "MS.Office.Communicator_Video" },{ keyword: "40304", description: "MS.Powershell" },{ keyword: "15897", description: "MS.RPC" },{ keyword: "152305667", description: "MS.RPC.UUID" },{ keyword: "34964", description: "MS.SSTP" },{ keyword: "16936", description: "MS.Scheduler" },{ keyword: "25305", description: "MS.Virtual.Server" },{ keyword: "33759", description: "MS.Windows.Activation" },{ keyword: "16009", description: "MS.Windows.Update" },{ keyword: "16299", description: "MSDP" },{ keyword: "16135", description: "MSN.Game" },{ keyword: "16711", description: "MSN.Money" },{ keyword: "38049", description: "MSN.News" },{ keyword: "15853", description: "MSN.Toolbar" },{ keyword: "26723", description: "MSNShell" },{ keyword: "16197", description: "MSSQL" },{ keyword: "16397", description: "MTP" },{ keyword: "16252", description: "MUX" },{ keyword: "32021", description: "Mac.App.Store" },{ keyword: "37485", description: "Madden.NFL.Mobile" },{ keyword: "24469", description: "Mafiawars" },{ keyword: "36483", description: "Magento" },{ keyword: "26914", description: "Magicjack" },{ keyword: "17458", description: "Mail.Ru" },{ keyword: "28492", description: "Mail.Ru.Agent.File.Transfer" },{ keyword: "26352", description: "Mail.Ru_Games" },{ keyword: "27209", description: "Mail.Ru_Mail" },{ keyword: "25670", description: "Mail.Ru_Moimir" },{ keyword: "25704", description: "Mail.Ru_Webagent" },{ keyword: "35799", description: "Mailchimp" },{ keyword: "35801", description: "Mailchimp_File.Upload" },{ keyword: "36171", description: "Mailjet" },{ keyword: "36173", description: "Mailjet_Campaign.Send" },{ keyword: "36172", description: "Mailjet_New.Contact.List" },{ keyword: "38860", description: "Malwarebytes" },{ keyword: "16229", description: "Manolito" },{ keyword: "30161", description: "MapQuest" },{ keyword: "27775", description: "MapleStory" },{ keyword: "36974", description: "Market-Q" },{ keyword: "30207", description: "Marvel" },{ keyword: "35813", description: "Mavenlink" },{ keyword: "35815", description: "Mavenlink_Post" },{ keyword: "15878", description: "MaxDB" },{ keyword: "36511", description: "Maximizer.CRM" },{ keyword: "16958", description: "McAfee.SiteAdvisor" },{ keyword: "16654", description: "McAfee.Update" },{ keyword: "24408", description: "Me2day" },{ keyword: "25452", description: "Media.Monkey" },{ keyword: "16940", description: "Media.Player" },{ keyword: "16793", description: "Mediafire" },{ keyword: "35583", description: "Mediafire_File.Download" },{ keyword: "35517", description: "Mediafire_File.Upload" },{ keyword: "23398", description: "Mediawiki" },{ keyword: "32816", description: "Meebo.Toolbar" },{ keyword: "26683", description: "Meetup" },{ keyword: "38854", description: "Meetup_Email" },{ keyword: "38853", description: "Meetup_Forum.Post" },{ keyword: "35682", description: "Meetup_Join.Group" },{ keyword: "34962", description: "Mega" },{ keyword: "35588", description: "Mega_File.Download" },{ keyword: "35587", description: "Mega_File.Upload" },{ keyword: "38904", description: "Megacubo" },{ keyword: "24710", description: "Megashare" },{ keyword: "16659", description: "Megavideo" },{ keyword: "33313", description: "Melon" },{ keyword: "37253", description: "Memcached" },{ keyword: "30447", description: "Mendeley" },{ keyword: "39621", description: "Meraki.Cloud.Controller" },{ keyword: "24970", description: "Mercurial" },{ keyword: "39505", description: "Mercurial_Upload" },{ keyword: "35541", description: "Messageme" },{ keyword: "36135", description: "MetaTeam" },{ keyword: "16029", description: "Metacafe" },{ keyword: "16792", description: "MeteorNetTV" },{ keyword: "23698", description: "Mibbit" },{ keyword: "37500", description: "Micros" },{ keyword: "41475", description: "Microsoft.Authentication" },{ keyword: "38924", description: "Microsoft.Azure" },{ keyword: "41470", description: "Microsoft.CDN" },{ keyword: "28554", description: "Microsoft.Lync" },{ keyword: "33182", description: "Microsoft.Office.365" },{ keyword: "37209", description: "Microsoft.Office.365.Outlook.Web.App" },{ keyword: "41468", description: "Microsoft.Office.365.Portal" },{ keyword: "16177", description: "Microsoft.Office.Online" },{ keyword: "39458", description: "Microsoft.Office.Update" },{ keyword: "40175", description: "Microsoft.OneNote" },{ keyword: "15816", description: "Microsoft.Outlook.com" },{ keyword: "16162", description: "Microsoft.Outlook.com_Attachment" },{ keyword: "41469", description: "Microsoft.Portal" },{ keyword: "16190", description: "Microsoft.Sharepoint" },{ keyword: "40503", description: "Microsoft.Store" },{ keyword: "41516", description: "Microsoft.Sway" },{ keyword: "41471", description: "Microsoft.Tenant.Namespace" },{ keyword: "38550", description: "Microsoft_Login" },{ keyword: "36935", description: "MidPhase" },{ keyword: "24009", description: "Mikogo" },{ keyword: "35818", description: "Mimedia_File.Download" },{ keyword: "35817", description: "Mimedia_File.Upload" },{ keyword: "35819", description: "Mimedia_Share" },{ keyword: "27922", description: "Minecraft" },{ keyword: "39022", description: "Minus.Web" },{ keyword: "27103", description: "Mipony" },{ keyword: "16175", description: "Miro" },{ keyword: "34060", description: "MissLee" },{ keyword: "17087", description: "MoYu" },{ keyword: "17113", description: "Mobile.IP" },{ keyword: "16461", description: "Mobility.Header" },{ keyword: "38150", description: "Moborobo" },{ keyword: "40858", description: "Modern.Combat.Blackout" },{ keyword: "33002", description: "Mongodb" },{ keyword: "35770", description: "Moo_File.Upload" },{ keyword: "27821", description: "Moodle" },{ keyword: "33900", description: "Motorola.Timbuktu" },{ keyword: "16830", description: "Mount" },{ keyword: "16676", description: "Mozy" },{ keyword: "17011", description: "Multicast.DNS" },{ keyword: "28846", description: "Multimedia.Message" },{ keyword: "16348", description: "Mute" },{ keyword: "30212", description: "Mutella" },{ keyword: "37481", description: "MyGreenPC" },{ keyword: "36287", description: "MyNetDisk_Download" },{ keyword: "36286", description: "MyNetDisk_Upload" },{ keyword: "36033", description: "MyPCBackup_Sync" },{ keyword: "15886", description: "MySQL" },{ keyword: "35366", description: "MySQL_Alter" },{ keyword: "35361", description: "MySQL_Create" },{ keyword: "35367", description: "MySQL_Drop" },{ keyword: "16304", description: "MySpace" },{ keyword: "14481", description: "MySpace_IM" },{ keyword: "23763", description: "MySpace_Post" },{ keyword: "26327", description: "Mydownloader" },{ keyword: "36290", description: "Mydrive_File.Download" },{ keyword: "36289", description: "Mydrive_File.Upload" },{ keyword: "28391", description: "N-Central" },{ keyword: "16316", description: "NARP" },{ keyword: "38670", description: "NBA.Video" },{ keyword: "38037", description: "NBC.Video" },{ keyword: "16208", description: "NBSS" },{ keyword: "16912", description: "NDMP" },{ keyword: "16279", description: "NETBLT" },{ keyword: "16303", description: "NFS" },{ keyword: "16213", description: "NNTP" },{ keyword: "16795", description: "NNTP.SSL" },{ keyword: "152305672", description: "NNTP_Command" },{ keyword: "17041", description: "NOD32.Update" },{ keyword: "15864", description: "NPR.Radio" },{ keyword: "16386", description: "NSFNET.IGP" },{ keyword: "17613", description: "NTLM.HTTP" },{ keyword: "16270", description: "NTP" },{ keyword: "33728", description: "NTR.Cloud" },{ keyword: "18215", description: "NTR.Support" },{ keyword: "16238", description: "NVP.II" },{ keyword: "37718", description: "NZBVortex" },{ keyword: "16089", description: "Nagios" },{ keyword: "25957", description: "Nakido.Flag" },{ keyword: "17212", description: "Namipan.Upload" },{ keyword: "17208", description: "Namipan_NamiRobot.Download" },{ keyword: "24731", description: "Napster" },{ keyword: "28247", description: "Nate.Mail" },{ keyword: "38690", description: "Nate.Mail_Attachment.Download" },{ keyword: "36055", description: "Nate.Mail_Attachment.Upload" },{ keyword: "24937", description: "Nate.Video" },{ keyword: "17144", description: "NateOn" },{ keyword: "34164", description: "NateOn_File.Transfer" },{ keyword: "36390", description: "NateOn_Remote.Control" },{ keyword: "39057", description: "NateOn_Web" },{ keyword: "25069", description: "Naver.Blog" },{ keyword: "31908", description: "Naver.Line" },{ keyword: "37306", description: "Naver.Line_Call" },{ keyword: "39021", description: "Naver.Livestream" },{ keyword: "25076", description: "Naver.Mail" },{ keyword: "36222", description: "Naver.Mail_Attachment" },{ keyword: "41660", description: "Naver.Mail_Send" },{ keyword: "38003", description: "Naver.Map" },{ keyword: "39018", description: "Naver.Memo.Download" },{ keyword: "39020", description: "Naver.Memo.Pictureupload" },{ keyword: "39019", description: "Naver.Memo.Writeupload" },{ keyword: "25077", description: "Naver.Ndrive" },{ keyword: "36232", description: "Naver.Ndrive_Download" },{ keyword: "36233", description: "Naver.Ndrive_Upload" },{ keyword: "37994", description: "Naver.Search" },{ keyword: "39485", description: "Naver.bot" },{ keyword: "25877", description: "Ncp" },{ keyword: "30069", description: "Ncp.Co.Uk" },{ keyword: "30121", description: "Necromanthus" },{ keyword: "31158", description: "Nefsis" },{ keyword: "35712", description: "Nello.TV" },{ keyword: "16856", description: "Net2Phone" },{ keyword: "16855", description: "Net2Phone_Command" },{ keyword: "16847", description: "Net2Phone_Voice" },{ keyword: "24483", description: "NetBIOS.DGM" },{ keyword: "17017", description: "NetBIOS.Name.Service" },{ keyword: "16071", description: "NetEase.POPO" },{ keyword: "15837", description: "NetEase.Webmail" },{ keyword: "27839", description: "NetFlow" },{ keyword: "30141", description: "NetIQ" },{ keyword: "26013", description: "NetVault.Backup" },{ keyword: "18155", description: "Netflix" },{ keyword: "38500", description: "Netflix_Login" },{ keyword: "35444", description: "Netflix_Search" },{ keyword: "30184", description: "Netflix_Video.Access" },{ keyword: "28844", description: "Netflix_Video.Play" },{ keyword: "16333", description: "Netlog" },{ keyword: "16700", description: "Netmeeting" },{ keyword: "25456", description: "Netop.On.Demand" },{ keyword: "25457", description: "Netop.Remote.Control" },{ keyword: "24744", description: "Netsuite" },{ keyword: "38044", description: "Netsupport.Manager" },{ keyword: "35757", description: "Netvibes" },{ keyword: "35758", description: "Netvibes_Add.Content" },{ keyword: "16067", description: "Netviewer" },{ keyword: "36371", description: "Never.Winter" },{ keyword: "38108", description: "Nextmedia.Video" },{ keyword: "37401", description: "Ngrok" },{ keyword: "17333", description: "Niconico" },{ keyword: "36593", description: "Nimble" },{ keyword: "16056", description: "Nimbuzz" },{ keyword: "30295", description: "Ning" },{ keyword: "31858", description: "Ning_Invite" },{ keyword: "31870", description: "Ning_Photo.Upload" },{ keyword: "27808", description: "Nintendo.WFC" },{ keyword: "32295", description: "Nk.Pl" },{ keyword: "17409", description: "Nokia.PC.Suite.Update" },{ keyword: "16151", description: "Nomadesk" },{ keyword: "16681", description: "Norton.AV.Broadcast" },{ keyword: "36382", description: "NortonZone" },{ keyword: "17195", description: "Ntalk" },{ keyword: "36629", description: "Nutshell.CRM" },{ keyword: "34426", description: "Nymgo" },{ keyword: "25562", description: "OCN.Mail" },{ keyword: "25843", description: "OCSP" },{ keyword: "16390", description: "OSPFIGP" },{ keyword: "28851", description: "OUCH41" },{ keyword: "28638", description: "OWAMP" },{ keyword: "28754", description: "OWAMP.TWAMP.Test" },{ keyword: "25950", description: "Octoshape" },{ keyword: "25447", description: "Odnoklassniki" },{ keyword: "38929", description: "OkCupid" },{ keyword: "40389", description: "Ollehmusic" },{ keyword: "32843", description: "Omegle" },{ keyword: "36109", description: "OnSync" },{ keyword: "38346", description: "Onavo.Protect" },{ keyword: "23382", description: "OneDrive" },{ keyword: "35419", description: "OneDrive_File.Download" },{ keyword: "35418", description: "OneDrive_File.Upload" },{ keyword: "37305", description: "Onehub_uploading" },{ keyword: "26936", description: "OnlineFileFolder" },{ keyword: "32479", description: "Ontv" },{ keyword: "15963", description: "Oovoo" },{ keyword: "16003", description: "Ooyala" },{ keyword: "24727", description: "Open.WebMail" },{ keyword: "37186", description: "OpenDoor" },{ keyword: "35657", description: "OpenDrive" },{ keyword: "35659", description: "OpenDrive_File.Download" },{ keyword: "35658", description: "OpenDrive_File.Upload" },{ keyword: "17244", description: "OpenVPN" },{ keyword: "38849", description: "Openmeetings_JoinMeetingRoom" },{ keyword: "38848", description: "Openmeetings_Login" },{ keyword: "22933", description: "Opera.Turbo" },{ keyword: "16986", description: "Opera.Update" },{ keyword: "36713", description: "Opsource" },{ keyword: "27751", description: "Oracle.CRM.Ondemand" },{ keyword: "15888", description: "Oracle.TNS" },{ keyword: "32442", description: "Orange.Webmail" },{ keyword: "16163", description: "Orb" },{ keyword: "30955", description: "Origin" },{ keyword: "16102", description: "Orkut" },{ keyword: "26951", description: "Ossec" },{ keyword: "36613", description: "OutSystems" },{ keyword: "39280", description: "Outlook.Anywhere" },{ keyword: "24747", description: "Outlook.Web.App" },{ keyword: "38709", description: "Outlook_Attachment.Download" },{ keyword: "38708", description: "Outlook_Attachment.Upload" },{ keyword: "41702", description: "Outlook_Read.Message" },{ keyword: "41701", description: "Outlook_Send.Message" },{ keyword: "30185", description: "PBS.Video" },{ keyword: "37737", description: "PC.Monitor" },{ keyword: "15867", description: "PCAnywhere" },{ keyword: "32817", description: "PCAnywhere_File.Transfer" },{ keyword: "32818", description: "PCAnywhere_Remote.Control" },{ keyword: "35033", description: "PCoIP" },{ keyword: "16434", description: "PGM" },{ keyword: "16408", description: "PIM" },{ keyword: "16456", description: "PIPE" },{ keyword: "16407", description: "PNNI" },{ keyword: "16104", description: "POP3" },{ keyword: "27561", description: "POP3S" },{ keyword: "152305670", description: "POP3_Command" },{ keyword: "16800", description: "PPMate" },{ keyword: "15843", description: "PPStream" },{ keyword: "16714", description: "PPTP" },{ keyword: "16174", description: "PPTV" },{ keyword: "25887", description: "PPlive.Accelerator" },{ keyword: "16256", description: "PRM" },{ keyword: "16444", description: "PTP" },{ keyword: "16239", description: "PUP" },{ keyword: "16376", description: "PVP" },{ keyword: "36509", description: "PacketTrap" },{ keyword: "11726", description: "PacketiX" },{ keyword: "35759", description: "Pagerduty" },{ keyword: "25143", description: "Palringo" },{ keyword: "17197", description: "Paltalk" },{ keyword: "29858", description: "Paltalk_Express" },{ keyword: "29845", description: "Paltalk_File.Transfer" },{ keyword: "30966", description: "Paltalk_Superim" },{ keyword: "25566", description: "Panda.Cloud.Antivirus" },{ keyword: "25958", description: "Panda.Update" },{ keyword: "25437", description: "Paradise.Paintball" },{ keyword: "38258", description: "Paros.Tool" },{ keyword: "16831", description: "Party.Poker" },{ keyword: "33292", description: "Pastebin_Posting" },{ keyword: "37535", description: "PathView.Cloud" },{ keyword: "36384", description: "Paymo" },{ keyword: "29081", description: "Paypal" },{ keyword: "25470", description: "Pcvisit" },{ keyword: "34757", description: "Pd.Proxy" },{ keyword: "29143", description: "Peer2me" },{ keyword: "25529", description: "Peerguardian" },{ keyword: "37606", description: "Pentaho" },{ keyword: "38343", description: "Pepperplate" },{ keyword: "39309", description: "Perch" },{ keyword: "36370", description: "Perfect.World" },{ keyword: "16686", description: "Perforce.Software" },{ keyword: "40661", description: "Periscope" },{ keyword: "30217", description: "Phex" },{ keyword: "31291", description: "PhoneMyPc" },{ keyword: "35791", description: "Photobucket_File.Upload" },{ keyword: "35792", description: "Photobucket_Share" },{ keyword: "25378", description: "Phpwiki" },{ keyword: "24741", description: "Phweet" },{ keyword: "38291", description: "Pic.Collage" },{ keyword: "16424", description: "Pichat" },{ keyword: "24466", description: "Ping" },{ keyword: "23184", description: "Ping_Tunnel" },{ keyword: "37299", description: "Pinger" },{ keyword: "36536", description: "Pinpointe" },{ keyword: "31349", description: "Pinterest" },{ keyword: "35705", description: "Pinterest_Create.BoardResource" },{ keyword: "35707", description: "Pinterest_File.Upload" },{ keyword: "38759", description: "Pinterest_Login" },{ keyword: "35702", description: "Pinterest_PinLike.Resource" },{ keyword: "41683", description: "Pinterest_Post" },{ keyword: "35699", description: "Pinterest_Repin.Resource" },{ keyword: "18033", description: "Pipi.Player" },{ keyword: "34998", description: "Pirate.Bay.Torrent" },{ keyword: "36206", description: "Pivotal.Tracker" },{ keyword: "36208", description: "Pivotal.Tracker_File.Download" },{ keyword: "36207", description: "Pivotal.Tracker_File.Upload" },{ keyword: "38321", description: "Pixlr" },{ keyword: "17599", description: "Playstation.Network" },{ keyword: "38797", description: "Plex.TV" },{ keyword: "23765", description: "Plugoo.Widget" },{ keyword: "31229", description: "Plurk" },{ keyword: "35003", description: "Pocket.Controller" },{ keyword: "34859", description: "Podio" },{ keyword: "36998", description: "Pof" },{ keyword: "31990", description: "PogoPlug" },{ keyword: "35298", description: "Pokec.Chat" },{ keyword: "30376", description: "Poker.Palace" },{ keyword: "16132", description: "PopKart" },{ keyword: "16269", description: "Popogame" },{ keyword: "16267", description: "Portmap" },{ keyword: "16513", description: "Postgres" },{ keyword: "36448", description: "PowerNoodle" },{ keyword: "36449", description: "PowerNoodle_Meeting" },{ keyword: "31753", description: "Prezi" },{ keyword: "35728", description: "Prezi_Create.Presentation" },{ keyword: "35737", description: "Prezi_File.Download" },{ keyword: "25426", description: "Private.Encryption" },{ keyword: "35325", description: "Private.Tunnel" },{ keyword: "35938", description: "Progress.OpenEdge" },{ keyword: "40012", description: "Project.Squared" },{ keyword: "26728", description: "Projectplace" },{ keyword: "26966", description: "Propalms.Tse" },{ keyword: "36098", description: "Proxpn" },{ keyword: "107347980", description: "Proxy.HTTP" },{ keyword: "32384", description: "Proxy.Websites" },{ keyword: "39002", description: "ProxyLocal" },{ keyword: "38846", description: "ProxyRental" },{ keyword: "25853", description: "Psexec" },{ keyword: "32642", description: "Psiphon3" },{ keyword: "36191", description: "Publitrac" },{ keyword: "20806", description: "Puff" },{ keyword: "33561", description: "Puffin" },{ keyword: "25078", description: "Pullbbang.Video" },{ keyword: "39100", description: "Pulseway" },{ keyword: "36830", description: "Python.Easy.Install" },{ keyword: "40842", description: "QNAP_Web.Portal.Login" },{ keyword: "16412", description: "QNX" },{ keyword: "108855300", description: "QQ" },{ keyword: "16114", description: "QQ.BBS" },{ keyword: "16178", description: "QQ.Download" },{ keyword: "16133", description: "QQ.Games" },{ keyword: "15969", description: "QQ.Mail" },{ keyword: "25192", description: "QQ.Music" },{ keyword: "32317", description: "QQ.Qzone" },{ keyword: "16342", description: "QQ.Speed" },{ keyword: "16538", description: "QQ.Video" },{ keyword: "16129", description: "QQLive" },{ keyword: "37464", description: "QQ_Audio.Chat" },{ keyword: "36854", description: "QQ_Business.Email" },{ keyword: "18095", description: "QQ_File.Transfer" },{ keyword: "38845", description: "QQ_Login" },{ keyword: "40702", description: "QQ_Picture.Transfer" },{ keyword: "34114", description: "QQ_Remote.Control" },{ keyword: "35244", description: "QQ_Software.Manager" },{ keyword: "18096", description: "QQ_Video.Chat" },{ keyword: "17869", description: "QQ_Web" },{ keyword: "40169", description: "QUIC" },{ keyword: "16832", description: "QVoD" },{ keyword: "16431", description: "Qianlong" },{ keyword: "28189", description: "Qik" },{ keyword: "16305", description: "Quake" },{ keyword: "36635", description: "QuickBooks" },{ keyword: "35297", description: "QuickHeal.Update" },{ keyword: "15859", description: "QuickTime" },{ keyword: "35826", description: "Quickbase" },{ keyword: "28631", description: "Quote.Of.The.Day" },{ keyword: "16068", description: "R.Services" },{ keyword: "16172", description: "RADIUS" },{ keyword: "16245", description: "RAP" },{ keyword: "17020", description: "RC5DES" },{ keyword: "25622", description: "RDM.Plus" },{ keyword: "15511", description: "RDP" },{ keyword: "41536", description: "RDP.over.HTTPS" },{ keyword: "16652", description: "RDT" },{ keyword: "37382", description: "RHUB" },{ keyword: "16296", description: "RIP" },{ keyword: "16626", description: "RIPng" },{ keyword: "16246", description: "RLP" },{ keyword: "35961", description: "RMCP" },{ keyword: "25439", description: "RMI.IIOP" },{ keyword: "29902", description: "RPC.Over.HTTP" },{ keyword: "16899", description: "RSH" },{ keyword: "16308", description: "RSVP" },{ keyword: "16460", description: "RSVP.E2E.IGNORE" },{ keyword: "38734", description: "RT.Noticias" },{ keyword: "16939", description: "RTCP" },{ keyword: "16677", description: "RTMP" },{ keyword: "25376", description: "RTMPE" },{ keyword: "16027", description: "RTMPT" },{ keyword: "16667", description: "RTP" },{ keyword: "15894", description: "RTSP" },{ keyword: "152305678", description: "RTSP_Method" },{ keyword: "16368", description: "RVD" },{ keyword: "31594", description: "RabbitMQ" },{ keyword: "17109", description: "Radio.Netscape" },{ keyword: "16051", description: "Radmin" },{ keyword: "31364", description: "RaidCall" },{ keyword: "17896", description: "Rakuten.Toolbar" },{ keyword: "39172", description: "Rally" },{ keyword: "32242", description: "Rambler.Webmail" },{ keyword: "15892", description: "Rapidshare" },{ keyword: "35738", description: "Rapidshare_File.Download" },{ keyword: "35708", description: "Rapidshare_File.Upload" },{ keyword: "36381", description: "Rapportive" },{ keyword: "34973", description: "Raykiel" },{ keyword: "16838", description: "Raysource" },{ keyword: "16596", description: "Razor" },{ keyword: "34405", description: "Rdio" },{ keyword: "16960", description: "ReadonTV" },{ keyword: "15861", description: "Real.Player" },{ keyword: "17006", description: "Real.Update" },{ keyword: "17206", description: "RealLink" },{ keyword: "32246", description: "Realtor.Com" },{ keyword: "36319", description: "Redbooth_File.Download" },{ keyword: "36318", description: "Redbooth_File.Upload" },{ keyword: "34554", description: "Reddit" },{ keyword: "39637", description: "Reddit_Posting" },{ keyword: "10854", description: "Rediff.Messenger" },{ keyword: "25644", description: "Rediff.Messenger_File.Transfer" },{ keyword: "30264", description: "Rediff.Messenger_SMS" },{ keyword: "38386", description: "RediffMail" },{ keyword: "17588", description: "Reduh" },{ keyword: "16276", description: "Reliable.Data.Protocol" },{ keyword: "25458", description: "Remobo" },{ keyword: "37455", description: "RemotePC" },{ keyword: "16942", description: "RemotelyAnywhere" },{ keyword: "36110", description: "Remotia.Helpdesk" },{ keyword: "36111", description: "Remotia.Helpdesk_Add.Ticket" },{ keyword: "36112", description: "Remotia.Ifile" },{ keyword: "36113", description: "Remotia.Ifile_File.Upload" },{ keyword: "27510", description: "Renren" },{ keyword: "27509", description: "Renren_Apps" },{ keyword: "28469", description: "Renren_Chat" },{ keyword: "24810", description: "Renren_IM" },{ keyword: "27505", description: "Renren_Mail" },{ keyword: "27776", description: "Renren_Music" },{ keyword: "27506", description: "Renren_Posting" },{ keyword: "38340", description: "RetailMeNot" },{ keyword: "16915", description: "Rexec" },{ keyword: "16684", description: "Rhapsody" },{ keyword: "31013", description: "Rift" },{ keyword: "17040", description: "Rising.Update" },{ keyword: "16275", description: "Rlogin" },{ keyword: "39549", description: "Roblox" },{ keyword: "32842", description: "Roboform" },{ keyword: "41474", description: "Root.Certificate.URL" },{ keyword: "17209", description: "Roundcube.Webmail" },{ keyword: "16595", description: "Rss" },{ keyword: "16657", description: "Rstatd.Information" },{ keyword: "18218", description: "Rsupport.RemoteCall" },{ keyword: "30958", description: "Rsupport.RemoteView" },{ keyword: "16719", description: "Rsync" },{ keyword: "30222", description: "Rufus" },{ keyword: "36356", description: "RunMyProcess_File.Upload" },{ keyword: "16777", description: "RuneScape" },{ keyword: "30191", description: "Runes.Of.Magic" },{ keyword: "16680", description: "Rusers" },{ keyword: "16442", description: "Rutube" },{ keyword: "16594", description: "Rwho" },{ keyword: "17159", description: "Rxjh" },{ keyword: "32318", description: "Ryze" },{ keyword: "32443", description: "S1AP" },{ keyword: "40776", description: "SAP.Diagnostic" },{ keyword: "40791", description: "SAP.Message.Server" },{ keyword: "25039", description: "SAP.Router" },{ keyword: "24968", description: "SAP.Web.Dispatcher" },{ keyword: "16366", description: "SAT.EXPAK" },{ keyword: "16370", description: "SAT.MON" },{ keyword: "38051", description: "SBS.Gorealra" },{ keyword: "16402", description: "SCC.SP" },{ keyword: "16411", description: "SCPS" },{ keyword: "16457", description: "SCTP" },{ keyword: "16293", description: "SDRP" },{ keyword: "16383", description: "SECURE.VMTP" },{ keyword: "34640", description: "SIP" },{ keyword: "152305677", description: "SIP.Method" },{ keyword: "26180", description: "SIP_Media.Type.Application" },{ keyword: "26179", description: "SIP_Message" },{ keyword: "30251", description: "SIP_Voice" },{ keyword: "16320", description: "SKIP" },{ keyword: "16274", description: "SLP" },{ keyword: "16443", description: "SM" },{ keyword: "16441", description: "SMP" },{ keyword: "28608", description: "SMPP" },{ keyword: "16074", description: "SMTP" },{ keyword: "27559", description: "SMTPS" },{ keyword: "152305669", description: "SMTP_Command" },{ keyword: "28992", description: "SMTP_Encrypted.Email" },{ keyword: "29265", description: "SMTP_Executable.Attachment" },{ keyword: "28991", description: "SMTP_Signed.Email" },{ keyword: "16906", description: "SNMP" },{ keyword: "34797", description: "SNMP_GetBulkRequest" },{ keyword: "34795", description: "SNMP_GetNextRequest" },{ keyword: "34789", description: "SNMP_GetRequest" },{ keyword: "34793", description: "SNMP_SetRequest" },{ keyword: "16642", description: "SNMP_Trap" },{ keyword: "16196", description: "SNMP_V1" },{ keyword: "31613", description: "SNMP_V2" },{ keyword: "31618", description: "SNMP_V3" },{ keyword: "16415", description: "SNP" },{ keyword: "37272", description: "SNPP" },{ keyword: "16730", description: "SOAP" },{ keyword: "17428", description: "SOCKS4" },{ keyword: "17429", description: "SOCKS5" },{ keyword: "38944", description: "SPAMfighter.Update" },{ keyword: "16455", description: "SPS" },{ keyword: "37206", description: "SQL.Navigator" },{ keyword: "16439", description: "SRP" },{ keyword: "16453", description: "SSCOPMCE" },{ keyword: "16060", description: "SSH" },{ keyword: "39079", description: "SSH.Over.HTTP" },{ keyword: "15895", description: "SSL" },{ keyword: "17000", description: "SSL.Shell" },{ keyword: "40417", description: "SSL_SSLv2" },{ keyword: "41543", description: "SSL_SSLv3" },{ keyword: "41542", description: "SSL_TLSv1.0" },{ keyword: "41541", description: "SSL_TLSv1.1" },{ keyword: "41540", description: "SSL_TLSv1.2" },{ keyword: "16212", description: "ST" },{ keyword: "16438", description: "STP" },{ keyword: "16573", description: "STUN" },{ keyword: "16378", description: "SUN.ND" },{ keyword: "16201", description: "SUN.RPC" },{ keyword: "152305666", description: "SUN.RPC.Program.Number" },{ keyword: "16315", description: "SWIPE" },{ keyword: "16283", description: "SYSLOG" },{ keyword: "16232", description: "SYSTAT" },{ keyword: "27348", description: "Saba.Centra.Meeting" },{ keyword: "36656", description: "Sage.One" },{ keyword: "16806", description: "SageTV.Locator" },{ keyword: "16805", description: "SageTV.Placeshifter" },{ keyword: "27081", description: "Sakai.CLE" },{ keyword: "16920", description: "Salesforce" },{ keyword: "35269", description: "Salesforce_Chat.Messenger" },{ keyword: "38575", description: "Salesforce_File.Download" },{ keyword: "35704", description: "Salesforce_File.Upload" },{ keyword: "38574", description: "Salesforce_Login" },{ keyword: "35263", description: "Salesforce_Post" },{ keyword: "39004", description: "Saltstack" },{ keyword: "38314", description: "Samsung.Kies" },{ keyword: "37332", description: "Sapafaria" },{ keyword: "29600", description: "School.Communicator" },{ keyword: "16393", description: "Schwab" },{ keyword: "16394", description: "Scottrade" },{ keyword: "38269", description: "Scotty" },{ keyword: "17019", description: "Scour.Search" },{ keyword: "38570", description: "ScreenConnect" },{ keyword: "35246", description: "ScreenHero" },{ keyword: "35768", description: "Screencast_File.Upload" },{ keyword: "30707", description: "Scribd" },{ keyword: "30708", description: "Scribd_File.Upload" },{ keyword: "16837", description: "Second.Life" },{ keyword: "39026", description: "Secret.ly" },{ keyword: "37543", description: "Secunia.PSI" },{ keyword: "16919", description: "Secureserver.Mail" },{ keyword: "31379", description: "SecurityKiss" },{ keyword: "28129", description: "Seesmic" },{ keyword: "35540", description: "Sendspace_File.Download" },{ keyword: "35539", description: "Sendspace_File.Upload" },{ keyword: "31263", description: "Sendspace_Share.File" },{ keyword: "36575", description: "ServiceDesk.Plus" },{ keyword: "28695", description: "Session.Announcement.Protocol" },{ keyword: "16345", description: "Shanda.Gametea" },{ keyword: "17338", description: "Share" },{ keyword: "16766", description: "Shareaza" },{ keyword: "34165", description: "Sharefile" },{ keyword: "35014", description: "Sharefile_File.Download" },{ keyword: "35013", description: "Sharefile_File.Upload" },{ keyword: "18216", description: "Sharepoint_Admin" },{ keyword: "16100", description: "Sharepoint_Blog" },{ keyword: "16191", description: "Sharepoint_Calendar" },{ keyword: "16192", description: "Sharepoint_Documents" },{ keyword: "16095", description: "Sharepoint_Wiki" },{ keyword: "30254", description: "Shazam" },{ keyword: "36591", description: "Shopify" },{ keyword: "24800", description: "Shoutcast" },{ keyword: "18167", description: "ShowMyPC" },{ keyword: "39083", description: "Showtime.Anytime" },{ keyword: "24882", description: "Shutterfly" },{ keyword: "37054", description: "Signnow" },{ keyword: "39073", description: "SilentCircle" },{ keyword: "15999", description: "Silverlight" },{ keyword: "31844", description: "Simfy" },{ keyword: "38883", description: "Simple.Chat2" },{ keyword: "24628", description: "Simple.IM" },{ keyword: "34970", description: "Simplenote" },{ keyword: "23352", description: "Simurgh.e-Sabz" },{ keyword: "16108", description: "Sina.BBS" },{ keyword: "16134", description: "Sina.Game" },{ keyword: "16164", description: "Sina.TV" },{ keyword: "16073", description: "Sina.UC" },{ keyword: "25559", description: "Sina.UC_File.Transfer" },{ keyword: "24809", description: "Sina.UC_Remote.Control" },{ keyword: "25467", description: "Sina.UC_Video.Chat" },{ keyword: "24648", description: "Sina.UC_Web" },{ keyword: "24748", description: "Sina.UC_WebDisk" },{ keyword: "35978", description: "Sina.Vdisk" },{ keyword: "35980", description: "Sina.Vdisk_File.Download" },{ keyword: "35979", description: "Sina.Vdisk_File.Upload" },{ keyword: "16535", description: "Sina.Video" },{ keyword: "15815", description: "Sina.Webmail" },{ keyword: "24530", description: "Sina.Weibo" },{ keyword: "24531", description: "Sina.Weibo_Post" },{ keyword: "23757", description: "Sisen" },{ keyword: "23759", description: "Skinny" },{ keyword: "30144", description: "SkyGrid" },{ keyword: "17945", description: "Skyfire" },{ keyword: "10", description: "Skype" },{ keyword: "25056", description: "Skyplayer" },{ keyword: "40248", description: "Slack_File.Upload" },{ keyword: "30734", description: "Slacker" },{ keyword: "34951", description: "Slideshare" },{ keyword: "34950", description: "Slideshare_File.Download" },{ keyword: "35762", description: "Slideshare_File.Upload" },{ keyword: "16679", description: "Sling" },{ keyword: "30200", description: "Slingbox" },{ keyword: "37000", description: "Smart.Birdgit" },{ keyword: "23947", description: "SmartFoxServer" },{ keyword: "28875", description: "Smilebox" },{ keyword: "35771", description: "SmugMug_File.Upload" },{ keyword: "36352", description: "SnapSync" },{ keyword: "34560", description: "Snapchat" },{ keyword: "16702", description: "Socialtext" },{ keyword: "24624", description: "Socks2HTTP" },{ keyword: "12290", description: "SoftEther" },{ keyword: "24626", description: "Softros.Messenger" },{ keyword: "24627", description: "Softros.Messenger_File.Transfer" },{ keyword: "27937", description: "Sogou.IME.Update" },{ keyword: "35563", description: "Sohu" },{ keyword: "16539", description: "Sohu.TV" },{ keyword: "35119", description: "Sohu.Weibo_Post.Comment" },{ keyword: "35116", description: "Sohu.Weibo_Upload.Image" },{ keyword: "35106", description: "Sohu_Login" },{ keyword: "35112", description: "Sohu_Logout" },{ keyword: "36485", description: "Solve360" },{ keyword: "34391", description: "Songr" },{ keyword: "35710", description: "Songza" },{ keyword: "31255", description: "Sonico" },{ keyword: "16150", description: "Sopcast" },{ keyword: "16637", description: "Sophos.Update" },{ keyword: "16152", description: "Soribada" },{ keyword: "16691", description: "Sosbackup" },{ keyword: "11421", description: "Soulseek" },{ keyword: "35284", description: "SoundCloud" },{ keyword: "28944", description: "SoupTCP" },{ keyword: "35748", description: "SourceForge" },{ keyword: "35741", description: "SourceForge_File.Upload" },{ keyword: "16641", description: "Spark" },{ keyword: "24532", description: "Spark.IM" },{ keyword: "39108", description: "SpeedVPN" },{ keyword: "29248", description: "SpiderOak" },{ keyword: "25239", description: "Splashtop.Remote" },{ keyword: "30097", description: "Sploder" },{ keyword: "33940", description: "Spotflux" },{ keyword: "17405", description: "Spotify" },{ keyword: "16391", description: "Sprite.RPC" },{ keyword: "36192", description: "Sproutsocial" },{ keyword: "17740", description: "Spy.Agent" },{ keyword: "16025", description: "SquirrelMail" },{ keyword: "24284", description: "SquirrelMail_Attachment" },{ keyword: "39005", description: "Srvdir" },{ keyword: "33684", description: "StarCraftII.Wings.of.Liberty" },{ keyword: "16967", description: "Starcraft.Broodwar" },{ keyword: "25636", description: "Stealth.Net" },{ keyword: "16518", description: "Steam" },{ keyword: "38338", description: "Stitcher" },{ keyword: "29810", description: "Stockstar" },{ keyword: "25058", description: "Storage.To" },{ keyword: "11767", description: "Stream.Media" },{ keyword: "25565", description: "Streambox" },{ keyword: "16862", description: "Streamworks.Audio" },{ keyword: "16497", description: "Street.Basketball" },{ keyword: "30224", description: "StrongDC" },{ keyword: "36297", description: "StudioPass" },{ keyword: "36316", description: "StudioPass_File.Download" },{ keyword: "36315", description: "StudioPass_File.Upload" },{ keyword: "16092", description: "Stumbleupon.Toolbar" },{ keyword: "16571", description: "SubSpace" },{ keyword: "16687", description: "Subversion" },{ keyword: "16907", description: "Sugar.CRM" },{ keyword: "24534", description: "SugarSync" },{ keyword: "36053", description: "SugarSync_File.Download" },{ keyword: "36054", description: "SugarSync_File.Upload" },{ keyword: "38174", description: "SuperLivePro" },{ keyword: "40194", description: "SuperVPN.Android" },{ keyword: "31645", description: "Supremo" },{ keyword: "36023", description: "SurDoc" },{ keyword: "36025", description: "SurDoc_File.Download" },{ keyword: "36024", description: "SurDoc_File.Upload" },{ keyword: "31487", description: "Suresome" },{ keyword: "38999", description: "Surf.Anonymous.Free" },{ keyword: "37845", description: "SurfEasy.VPN" },{ keyword: "24887", description: "Svtplay" },{ keyword: "27410", description: "Swyxware.CDS" },{ keyword: "17141", description: "Sybase" },{ keyword: "16763", description: "Symantec.AV.Update" },{ keyword: "38130", description: "Symantec.NetBackup" },{ keyword: "16655", description: "Symantec.Syst.Center" },{ keyword: "36489", description: "Symform" },{ keyword: "35835", description: "Syncplicity_File.Download" },{ keyword: "35836", description: "Syncplicity_File.Upload" },{ keyword: "25654", description: "Synergy" },{ keyword: "39506", description: "Synology.DSM" },{ keyword: "27302", description: "Sysorb" },{ keyword: "24888", description: "T-Online.Mail" },{ keyword: "16550", description: "T.38" },{ keyword: "16216", description: "TACACS" },{ keyword: "16217", description: "TACACS+" },{ keyword: "16388", description: "TCF" },{ keyword: "34641", description: "TCP.Over.DNS" },{ keyword: "36005", description: "TCloud" },{ keyword: "36081", description: "TCloud_Download" },{ keyword: "36080", description: "TCloud_Upload" },{ keyword: "38327", description: "TED" },{ keyword: "16186", description: "TFN" },{ keyword: "16253", description: "TFTP" },{ keyword: "16319", description: "TLSP" },{ keyword: "16289", description: "TP++" },{ keyword: "28696", description: "TR.069" },{ keyword: "37064", description: "TSP" },{ keyword: "16385", description: "TTP" },{ keyword: "23432", description: "TTPlayer" },{ keyword: "31617", description: "TVB.Fun" },{ keyword: "31615", description: "TVB.MyTV" },{ keyword: "38259", description: "TVB.Programme" },{ keyword: "30795", description: "TVB.Video" },{ keyword: "28752", description: "TWAMP" },{ keyword: "38878", description: "Tableau" },{ keyword: "31942", description: "Tagged" },{ keyword: "17498", description: "Tagoo" },{ keyword: "34004", description: "Talesrunner" },{ keyword: "33988", description: "Talkbox" },{ keyword: "39454", description: "Talktatone" },{ keyword: "32640", description: "Tango" },{ keyword: "16946", description: "Taobao.Aliww" },{ keyword: "27025", description: "Taobao.Aliww_Audio.Video" },{ keyword: "27048", description: "Taobao.Aliww_File.Transfer" },{ keyword: "27009", description: "Taobao.Aliww_Remote.Control" },{ keyword: "32171", description: "Tapatalk.HD" },{ keyword: "26733", description: "Tapeware.Backup" },{ keyword: "38281", description: "Taptu" },{ keyword: "31205", description: "Taringa" },{ keyword: "16400", description: "Tdameritrade" },{ keyword: "40823", description: "TeamDrive_uploading" },{ keyword: "35149", description: "TeamFortress" },{ keyword: "36049", description: "Teamdrive" },{ keyword: "15987", description: "Teamsound" },{ keyword: "15985", description: "Teamspeak" },{ keyword: "15921", description: "Teamviewer" },{ keyword: "39632", description: "Teamviewer_CallReceive" },{ keyword: "39630", description: "Teamviewer_CallRequest" },{ keyword: "17550", description: "Techinline" },{ keyword: "38098", description: "Telegram" },{ keyword: "24767", description: "Telenet.Mail" },{ keyword: "30746", description: "Telex" },{ keyword: "36510", description: "Tellagami" },{ keyword: "16091", description: "Telnet" },{ keyword: "16966", description: "Teltel" },{ keyword: "36056", description: "Tencent.Guanjia.Update" },{ keyword: "35305", description: "Tencent.Weibo" },{ keyword: "35191", description: "Tencent.Weibo_Login" },{ keyword: "35197", description: "Tencent.Weibo_Logout" },{ keyword: "35196", description: "Tencent.Weibo_Publish.Message" },{ keyword: "16632", description: "Teredo" },{ keyword: "38798", description: "Terrafox.AVHS" },{ keyword: "37095", description: "Terraria" },{ keyword: "38862", description: "TeslaModelS.CarApp" },{ keyword: "38834", description: "TgCom24" },{ keyword: "39590", description: "Threema" },{ keyword: "14797", description: "Thunder" },{ keyword: "17031", description: "TianLongBaBu" },{ keyword: "16107", description: "Tianya.BBS" },{ keyword: "37055", description: "Tibbr" },{ keyword: "16786", description: "Tibia" },{ keyword: "35742", description: "Tigris_File.Download" },{ keyword: "16627", description: "Time.Protocol" },{ keyword: "35692", description: "Time.Warner.Cable" },{ keyword: "38104", description: "Tinder" },{ keyword: "20910", description: "TinyProxy" },{ keyword: "26519", description: "TinyVPN" },{ keyword: "36459", description: "TitanFile_File.Download" },{ keyword: "36458", description: "TitanFile_File.Upload" },{ keyword: "28493", description: "Tivoli.Endpoint.Manager" },{ keyword: "16727", description: "Tivoli.Storage.Manager" },{ keyword: "33136", description: "Tlen.Pl" },{ keyword: "36167", description: "Toad" },{ keyword: "16094", description: "Tokbox" },{ keyword: "16474", description: "Tongdaxin" },{ keyword: "16446", description: "Tonghuashun" },{ keyword: "15565", description: "Tor" },{ keyword: "30452", description: "Tor2web" },{ keyword: "30233", description: "TorrentSpy" },{ keyword: "38683", description: "Torrentz" },{ keyword: "17236", description: "TortoiseSVN.Check.Update" },{ keyword: "33912", description: "Totodisk" },{ keyword: "17186", description: "Totorasa" },{ keyword: "41678", description: "TouchDown" },{ keyword: "32304", description: "Trace.Route" },{ keyword: "34067", description: "Tracetcp" },{ keyword: "27750", description: "Track.It" },{ keyword: "34051", description: "TradeStation" },{ keyword: "36722", description: "Trello" },{ keyword: "41718", description: "Trello_File.Download" },{ keyword: "41717", description: "Trello_File.Upload" },{ keyword: "41716", description: "Trello_Login" },{ keyword: "34111", description: "TrendMicro.Earthagent" },{ keyword: "34201", description: "TrendMicro.OfficeScan" },{ keyword: "34112", description: "TrendMicro.SafeSync" },{ keyword: "16669", description: "TrendMicro.Update" },{ keyword: "31295", description: "TrendMicro.WFBS" },{ keyword: "31832", description: "Trillian" },{ keyword: "16927", description: "Trin00" },{ keyword: "34425", description: "Trippy" },{ keyword: "39213", description: "Truecaller" },{ keyword: "16258", description: "Trunk.1" },{ keyword: "16259", description: "Trunk.2" },{ keyword: "27312", description: "Tsunami" },{ keyword: "16533", description: "Tudou" },{ keyword: "26282", description: "Tudou.Speedup" },{ keyword: "24750", description: "Tuenti" },{ keyword: "28570", description: "Tumblr" },{ keyword: "39203", description: "Tumblr_File.Upload" },{ keyword: "39201", description: "Tumblr_Login" },{ keyword: "28572", description: "Tumblr_Post" },{ keyword: "34860", description: "TuneIn" },{ keyword: "28571", description: "TunnelBear" },{ keyword: "33607", description: "Tunnelier" },{ keyword: "16759", description: "Tuotu" },{ keyword: "24740", description: "Turboupload" },{ keyword: "16485", description: "Twig.Mail" },{ keyword: "36723", description: "Twilio" },{ keyword: "39771", description: "Twitch" },{ keyword: "25363", description: "Twitpic" },{ keyword: "35913", description: "Twitpic_File.Upload" },{ keyword: "16001", description: "Twitter" },{ keyword: "38466", description: "Twitter_Login" },{ keyword: "23919", description: "Twitter_Post" },{ keyword: "24730", description: "Twtkr" },{ keyword: "35916", description: "Typekit_Create.Kit" },{ keyword: "36431", description: "U-Sync" },{ keyword: "38996", description: "UCBrowser.Mini" },{ keyword: "16462", description: "UDPLite" },{ keyword: "36445", description: "UEFA" },{ keyword: "36446", description: "UEFA_Video.Play" },{ keyword: "34257", description: "UNIStim" },{ keyword: "33311", description: "UPlusBox" },{ keyword: "16083", description: "UPnP" },{ keyword: "16440", description: "UTI" },{ keyword: "16268", description: "UUCP" },{ keyword: "16105", description: "UUSee" },{ keyword: "40565", description: "Ubuntu.Update" },{ keyword: "36420", description: "UdpTunnel" },{ keyword: "41614", description: "Ulozto" },{ keyword: "38965", description: "UltraHook" },{ keyword: "109051912", description: "Ultrasurf" },{ keyword: "18007", description: "Ultrasurf_9.6+" },{ keyword: "26181", description: "Union.Procedure.Call" },{ keyword: "38857", description: "Univision.Deportes" },{ keyword: "40766", description: "Unlimited.Free.VPN.betternet" },{ keyword: "26376", description: "Unreal" },{ keyword: "18139", description: "Usejump" },{ keyword: "32014", description: "Usenet.Net" },{ keyword: "30267", description: "Usenext.Com" },{ keyword: "36486", description: "UserVoice" },{ keyword: "36488", description: "UserVoice_File.Download" },{ keyword: "36487", description: "UserVoice_File.Upload" },{ keyword: "16487", description: "Usermin.Mail" },{ keyword: "15973", description: "Ustream" },{ keyword: "31458", description: "VAIO.Update" },{ keyword: "16384", description: "VINES" },{ keyword: "16371", description: "VISA" },{ keyword: "25455", description: "VLC" },{ keyword: "33284", description: "VLC_Update" },{ keyword: "16382", description: "VMTP" },{ keyword: "17174", description: "VMware.Check.Update" },{ keyword: "15510", description: "VNC" },{ keyword: "39207", description: "VNC.Over.HTTP" },{ keyword: "27700", description: "VNC_Clipboard" },{ keyword: "27528", description: "VNC_File.Transfer" },{ keyword: "27581", description: "VNC_Print" },{ keyword: "17324", description: "VNN" },{ keyword: "40793", description: "VPN.Master" },{ keyword: "37276", description: "VPNium" },{ keyword: "16418", description: "VRRP" },{ keyword: "16829", description: "VSA" },{ keyword: "16774", description: "Valve.Games" },{ keyword: "23399", description: "Vbulletin" },{ keyword: "16908", description: "Ventrilo" },{ keyword: "16909", description: "Veoh.Player" },{ keyword: "16588", description: "VeryCD" },{ keyword: "37057", description: "Via3" },{ keyword: "16660", description: "Viadeo" },{ keyword: "26178", description: "Viber" },{ keyword: "34858", description: "Viddy" },{ keyword: "35047", description: "VidyoDesktop" },{ keyword: "25360", description: "Vimeo" },{ keyword: "36418", description: "Vimeo_HD.Streaming" },{ keyword: "38471", description: "Vimeo_Login" },{ keyword: "38472", description: "Vimeo_Video.Access" },{ keyword: "38473", description: "Vimeo_Video.Play" },{ keyword: "37537", description: "Vimeo_Video.Upload" },{ keyword: "35141", description: "Vine" },{ keyword: "16896", description: "Virtual.Tunnel" },{ keyword: "36654", description: "VisualWebGui" },{ keyword: "24630", description: "Vkontakte" },{ keyword: "25627", description: "Vkontakte_Chat" },{ keyword: "28511", description: "Vkontakte_Mail" },{ keyword: "30028", description: "Vmware.Esx" },{ keyword: "16553", description: "Vmware.Server" },{ keyword: "28850", description: "Vmware.Vmotion" },{ keyword: "24387", description: "Voddler" },{ keyword: "17204", description: "Vsee" },{ keyword: "34815", description: "Vudu" },{ keyword: "16204", description: "Vyew" },{ keyword: "23829", description: "VzoChat" },{ keyword: "16997", description: "WAP" },{ keyword: "37602", description: "WAR2Glory" },{ keyword: "16380", description: "WB.EXPAK" },{ keyword: "16379", description: "WB.MON" },{ keyword: "16923", description: "WCCP.V1" },{ keyword: "17247", description: "WCCP.V2" },{ keyword: "16247", description: "WHOIS" },{ keyword: "36375", description: "WORKetc" },{ keyword: "36376", description: "WORKetc_File.Upload" },{ keyword: "16375", description: "WSN" },{ keyword: "16187", description: "Warcraft" },{ keyword: "36900", description: "Waselpro" },{ keyword: "31078", description: "Watchdox" },{ keyword: "19796", description: "Way2SMS" },{ keyword: "31944", description: "Wayn" },{ keyword: "35169", description: "Waze" },{ keyword: "33760", description: "WeChat" },{ keyword: "36743", description: "WeChat_Location.Share" },{ keyword: "36730", description: "WeChat_Picture.Transfer" },{ keyword: "36741", description: "WeChat_Video.Transfer" },{ keyword: "36742", description: "WeChat_Voice.Chat" },{ keyword: "36648", description: "WeChat_Voip.Call" },{ keyword: "39523", description: "WeChat_Web" },{ keyword: "34922", description: "WeHeartIt" },{ keyword: "30209", description: "WeatherBug" },{ keyword: "34397", description: "Web.De.Webmail" },{ keyword: "15862", description: "WebDAV" },{ keyword: "16350", description: "WebEx" },{ keyword: "31489", description: "WebEx.Connect" },{ keyword: "32734", description: "WebEx.PCNow" },{ keyword: "16202", description: "WebEx.Weboffice" },{ keyword: "31848", description: "WebEx_Chat" },{ keyword: "31845", description: "WebEx_Desktop.Sharing" },{ keyword: "39113", description: "WebEx_File.Download" },{ keyword: "31846", description: "WebEx_File.Sharing" },{ keyword: "39112", description: "WebEx_File.Upload" },{ keyword: "39111", description: "WebEx_Login" },{ keyword: "32948", description: "WebEx_Remote.Control" },{ keyword: "31847", description: "WebEx_WhiteBoard" },{ keyword: "34081", description: "WebFreer" },{ keyword: "34421", description: "WebRDP" },{ keyword: "36968", description: "WebSocket" },{ keyword: "27084", description: "Webconnect" },{ keyword: "26363", description: "Webhard" },{ keyword: "16662", description: "Webshots" },{ keyword: "35962", description: "Weiyun" },{ keyword: "35965", description: "Weiyun_File.Download" },{ keyword: "35964", description: "Weiyun_File.Upload" },{ keyword: "29410", description: "Wetransfer" },{ keyword: "35432", description: "Wetransfer_File.Download" },{ keyword: "35433", description: "Wetransfer_File.Upload" },{ keyword: "38783", description: "Wget.Like" },{ keyword: "37371", description: "WhatsApp.File_Transfer" },{ keyword: "40698", description: "WhatsApp_VoIP.Call" },{ keyword: "28057", description: "Whatsapp" },{ keyword: "39999", description: "Whatsapp_Web" },{ keyword: "35360", description: "Whisper" },{ keyword: "27538", description: "Wi.Free" },{ keyword: "36869", description: "WiMP" },{ keyword: "39174", description: "Wickr" },{ keyword: "16911", description: "Wikidot" },{ keyword: "17179", description: "Wikipedia" },{ keyword: "16661", description: "Wikipedia_Edit" },{ keyword: "16503", description: "Wikispaces" },{ keyword: "36151", description: "Wildfire" },{ keyword: "16852", description: "WinMedia" },{ keyword: "16973", description: "WinPcap.Rpcapd" },{ keyword: "17143", description: "Winamp" },{ keyword: "15968", description: "Winamp.Remote" },{ keyword: "17162", description: "Windows.CRL.Request" },{ keyword: "27457", description: "Windows.File.Sharing" },{ keyword: "31824", description: "Windows.File.Sharing_Create.Directory" },{ keyword: "32007", description: "Windows.File.Sharing_Create.File" },{ keyword: "31885", description: "Windows.File.Sharing_Delete.Directory" },{ keyword: "31871", description: "Windows.File.Sharing_Delete.File" },{ keyword: "31884", description: "Windows.File.Sharing_Open.Directory" },{ keyword: "31843", description: "Windows.File.Sharing_Print.File" },{ keyword: "24258", description: "Windows.File.Sharing_Read.Executable.File" },{ keyword: "31834", description: "Windows.File.Sharing_Read.File" },{ keyword: "34236", description: "Windows.File.Sharing_Write.Executable.File" },{ keyword: "31833", description: "Windows.File.Sharing_Write.File" },{ keyword: "39537", description: "Windows.Phone.Store" },{ keyword: "11836", description: "Winmx" },{ keyword: "11", description: "Winny" },{ keyword: "16788", description: "Wins" },{ keyword: "31287", description: "Winscp" },{ keyword: "25879", description: "Wlccp" },{ keyword: "16618", description: "Wolfenstein" },{ keyword: "31182", description: "Wordfast.Anywhere" },{ keyword: "32149", description: "Wordfeud" },{ keyword: "37261", description: "WorldOfTanks" },{ keyword: "16530", description: "WorldofWarcraft" },{ keyword: "36721", description: "Wrike" },{ keyword: "26277", description: "Wuala" },{ keyword: "37052", description: "Wufoo" },{ keyword: "26486", description: "X-IM" },{ keyword: "16929", description: "X.Font.Server" },{ keyword: "16198", description: "X11" },{ keyword: "17584", description: "XBBrowser" },{ keyword: "34881", description: "XBMC" },{ keyword: "16215", description: "XDMCP" },{ keyword: "15997", description: "XM.Radio" },{ keyword: "17185", description: "XML.RPC" },{ keyword: "16242", description: "XNET" },{ keyword: "16257", description: "XNS.IDP" },{ keyword: "16286", description: "XTP" },{ keyword: "34492", description: "XWare.xTRM" },{ keyword: "16137", description: "XYQ" },{ keyword: "30036", description: "Xbox" },{ keyword: "34993", description: "Xbox.HTTP" },{ keyword: "37738", description: "XenServer.Update" },{ keyword: "16058", description: "Xfire" },{ keyword: "36117", description: "XiaoMi.IM" },{ keyword: "16704", description: "Xing" },{ keyword: "16935", description: "Xobni" },{ keyword: "16182", description: "Xunlei.Kankan" },{ keyword: "30158", description: "Y8" },{ keyword: "16222", description: "YHGame" },{ keyword: "24939", description: "YY.Voice" },{ keyword: "31175", description: "YY.Voice_File.Transfer" },{ keyword: "24969", description: "YY.Voice_Games" },{ keyword: "16707", description: "Yacy.Search" },{ keyword: "27604", description: "Yahoo.Calendar" },{ keyword: "17476", description: "Yahoo.Douga" },{ keyword: "30210", description: "Yahoo.Finance" },{ keyword: "16779", description: "Yahoo.Games" },{ keyword: "17191", description: "Yahoo.Groups" },{ keyword: "35214", description: "Yahoo.Homes" },{ keyword: "35218", description: "Yahoo.Homes_Search" },{ keyword: "34491", description: "Yahoo.Japan.Blog" },{ keyword: "31197", description: "Yahoo.Japan.Box" },{ keyword: "15839", description: "Yahoo.Mail" },{ keyword: "39077", description: "Yahoo.Mail.Japan" },{ keyword: "16169", description: "Yahoo.Mail_Attachment" },{ keyword: "38522", description: "Yahoo.Mail_Attachment.Download" },{ keyword: "38521", description: "Yahoo.Mail_Attachment.Upload" },{ keyword: "14969", description: "Yahoo.Mail_Messenger" },{ keyword: "41691", description: "Yahoo.Mail_Read.Message" },{ keyword: "41689", description: "Yahoo.Mail_Send.Message" },{ keyword: "31257", description: "Yahoo.Maps" },{ keyword: "4", description: "Yahoo.Messenger" },{ keyword: "30188", description: "Yahoo.Messenger_Chat" },{ keyword: "15964", description: "Yahoo.Messenger_File.Transfer" },{ keyword: "32793", description: "Yahoo.Messenger_SMS" },{ keyword: "30075", description: "Yahoo.Messenger_Video.Call" },{ keyword: "30176", description: "Yahoo.Messenger_Voice.Call" },{ keyword: "14576", description: "Yahoo.Messenger_Web" },{ keyword: "31232", description: "Yahoo.Mobile.Sportacular" },{ keyword: "33571", description: "Yahoo.News" },{ keyword: "27609", description: "Yahoo.Notepad" },{ keyword: "31253", description: "Yahoo.Realestate" },{ keyword: "16429", description: "Yahoo.Screen" },{ keyword: "17194", description: "Yahoo.Search" },{ keyword: "17210", description: "Yahoo.Search_Safe.Moderate.Level" },{ keyword: "13624", description: "Yahoo.Search_Safe.Off" },{ keyword: "39483", description: "Yahoo.Slurpbot" },{ keyword: "16623", description: "Yahoo.Toolbar" },{ keyword: "31256", description: "Yahoo.Travel" },{ keyword: "38463", description: "Yahoo_Login" },{ keyword: "28076", description: "Yammer" },{ keyword: "39159", description: "Yammer_File.Download" },{ keyword: "39158", description: "Yammer_File.Upload" },{ keyword: "39157", description: "Yammer_Login" },{ keyword: "41681", description: "Yammer_Post" },{ keyword: "35031", description: "Yandex.Browser.Turbo.Mode" },{ keyword: "35617", description: "Yandex.Disk" },{ keyword: "28106", description: "Yandex.Mail" },{ keyword: "39712", description: "Yandex.Maps" },{ keyword: "34638", description: "Yandex.Search" },{ keyword: "32261", description: "Yandex.Search_Image" },{ keyword: "32262", description: "Yandex.Search_Video" },{ keyword: "39481", description: "Yandex.bot" },{ keyword: "38394", description: "Yelp" },{ keyword: "35828", description: "Yesware" },{ keyword: "38507", description: "Yik.Yak" },{ keyword: "16180", description: "Yoics" },{ keyword: "24646", description: "Yoono" },{ keyword: "35635", description: "Yosemite.Server.Backup" },{ keyword: "31077", description: "YouTube" },{ keyword: "41598", description: "YouTube_Channel.Access" },{ keyword: "31076", description: "YouTube_Comment.Posting" },{ keyword: "33104", description: "YouTube_HD.Streaming" },{ keyword: "23397", description: "YouTube_Search.Safety.Mode.Off" },{ keyword: "30201", description: "YouTube_Search.Video" },{ keyword: "16420", description: "YouTube_Video.Access" },{ keyword: "17396", description: "YouTube_Video.Embedded" },{ keyword: "38569", description: "YouTube_Video.Play" },{ keyword: "25564", description: "YouTube_Video.Upload" },{ keyword: "39191", description: "Youdao" },{ keyword: "35943", description: "Youdao_Note" },{ keyword: "35960", description: "Youdao_Note.Creating" },{ keyword: "16531", description: "Youku" },{ keyword: "35285", description: "Youku_Video" },{ keyword: "18148", description: "Your.Freedom" },{ keyword: "33321", description: "Youtube.Downloader.YTD" },{ keyword: "16922", description: "Ypserv" },{ keyword: "16322", description: "Yugma" },{ keyword: "16635", description: "Yum.Tool" },{ keyword: "36082", description: "Yunio" },{ keyword: "36084", description: "Yunio_File.Download" },{ keyword: "36083", description: "Yunio_File.Upload" },{ keyword: "23697", description: "YuuGuu" },{ keyword: "16619", description: "ZMAAP" },{ keyword: "26054", description: "Zabbix" },{ keyword: "40796", description: "Zapyo" },{ keyword: "30536", description: "Zattoo" },{ keyword: "34791", description: "ZbigZ" },{ keyword: "40821", description: "Zello" },{ keyword: "17198", description: "Zelune" },{ keyword: "36653", description: "ZenMate" },{ keyword: "28877", description: "Zendesk" },{ keyword: "36006", description: "ZeroPC" },{ keyword: "36007", description: "ZeroPC_File.Download" },{ keyword: "36008", description: "ZeroPC_File.Upload" },{ keyword: "16555", description: "Zhengquanzhixing" },{ keyword: "16499", description: "Zhengtu" },{ keyword: "17070", description: "ZhuXian" },{ keyword: "16486", description: "Zimbra.Mail" },{ keyword: "36075", description: "Zip.Cloud" },{ keyword: "36078", description: "Zip.Cloud_Download" },{ keyword: "17466", description: "Zoho" },{ keyword: "36119", description: "Zoho.Bugtracker" },{ keyword: "24533", description: "Zoho.CRM" },{ keyword: "16469", description: "Zoho.Chat" },{ keyword: "36153", description: "Zoho.Creator_File.Upload" },{ keyword: "17693", description: "Zoho.Mail" },{ keyword: "24559", description: "Zoho.Meeting" },{ keyword: "16477", description: "Zoho.Notebook" },{ keyword: "24561", description: "Zoho.People" },{ keyword: "36238", description: "Zoho.Projects" },{ keyword: "36137", description: "Zoho.Reports" },{ keyword: "16475", description: "Zoho.Show" },{ keyword: "36116", description: "Zoho.Sites" },{ keyword: "36118", description: "Zoho.Sites_File.Upload" },{ keyword: "16467", description: "Zoho.Wiki" },{ keyword: "40471", description: "Zoho_File.Download" },{ keyword: "40470", description: "Zoho_File.Upload" },{ keyword: "38514", description: "Zoho_Login" },{ keyword: "37065", description: "Zoom" },{ keyword: "31200", description: "Zoosk" },{ keyword: "29193", description: "Zumodrive" },{ keyword: "39304", description: "Zune" },{ keyword: "16419", description: "Zwiki" },{ keyword: "36045", description: "Zyncro" },{ keyword: "36048", description: "Zyncro_Share.Attached.File" },{ keyword: "26793", description: "Zynga.Games" },{ keyword: "34646", description: "aTube.Catcher" },{ keyword: "40818", description: "eFolder.Backup" },{ keyword: "37749", description: "eHarmony" },{ keyword: "16225", description: "eMule" },{ keyword: "29880", description: "iCloud" },{ keyword: "41644", description: "iCloud_File.Access" },{ keyword: "35600", description: "iCloud_File.Download" },{ keyword: "35599", description: "iCloud_File.Upload" },{ keyword: "38547", description: "iCloud_Login" },{ keyword: "34499", description: "iCloud_Mail" },{ keyword: "35726", description: "iDrive_File.Download" },{ keyword: "35725", description: "iDrive_File.Upload" },{ keyword: "38164", description: "iMBC.Video" },{ keyword: "35229", description: "iMessage" },{ keyword: "30530", description: "iPad.Truphone" },{ keyword: "26630", description: "iQiyi" },{ keyword: "26633", description: "iQiyi.Video" },{ keyword: "16042", description: "iTunes" },{ keyword: "31167", description: "iTunes_App.Download" },{ keyword: "17007", description: "iTunes_BroadCast" },{ keyword: "14522", description: "iTunes_File.Sharing" },{ keyword: "30415", description: "iTunes_Mobile" },{ keyword: "17008", description: "iTunes_Podcast" },{ keyword: "34613", description: "iTunes_Select.Play" },{ keyword: "17009", description: "iTunes_Store" },{ keyword: "17010", description: "iTunes_Update" },{ keyword: "40316", description: "illico.tv" },{ keyword: "37323", description: "ownCloud" },{ keyword: "27415", description: "sFlow" },{ keyword: "38938", description: "sipviaheader-nat" },{ keyword: "40866", description: "skyZIP" },{ keyword: "39435", description: "theChive" },{ keyword: "37701", description: "webfreer.Proxy" }], "ID"),
  ],
};

export const SYSTEM_AFFINITY_PACKET_REDISTRIBUTION_GEN: FortiTableSpec = {
  path: ["system", "affinity-packet-redistribution"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.082,
  help: "system affinity-packet-redistribution",
  attributes: [
    { name: "id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...reference("interface", "Physical interface name on which to perform packet redistribution.", ["system interface"]), datasourceReference: true },
    count("rxqid", "ID of the receive queue (when the interface has multiple queues) on which to perform packet redistribution (255 = all queues).", 0, 255, 255),
    enable("round-robin", "Enable/disable round-robin redistribution to multiple CPUs.", true),
    { ...text("affinity-cpumask", "Hexadecimal cpumask, empty value means all CPUs."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("interface")[0] ?? '') === '') return "Attribute 'interface' MUST be set."; if ((object.effective("rxqid")[0] ?? '') === '') return "Attribute 'rxqid' MUST be set."; if ((object.effective("round-robin")[0] ?? '') === '') return "Attribute 'round-robin' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_AUTO_SCALE_GEN: FortiTableSpec = {
  path: ["system", "auto-scale"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.083,
  help: "system auto-scale",
  attributes: [
    enable("status", "Auto-Scaling status."),
    { ...text("cloud-mode", "Auto-scaling cloud mode."), quoted: true },
    count("hb-interval", "Time between sending heartbeat packets (5 - 120 seconds). Increase to reduce false positives.", 5, 120, 10),
  ],
};

export const SYSTEM_AUTOMATION_DESTINATION_GEN: FortiTableSpec = {
  path: ["system", "automation-destination"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.084,
  help: "system automation-destination",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    choice("type", "Destination type.", [{ keyword: "fortigate", description: "FortiGate set as destination." },{ keyword: "ha-cluster", description: "HA cluster set as destination." }], "fortigate"),
    { ...text("destination", "Destinations."), quoted: true, multiValue: true, defaultValue: [] },
  ],
};

const ddnsGenericObject = (object: FortiObjectView): boolean => object.effective('ddns-server')[0] === 'genericDDNS';
const ddnsGeneric = ddnsGenericObject;
const ddnsNamed = (object: FortiObjectView): boolean => !ddnsGenericObject(object);

export const SYSTEM_DDNS_GEN: FortiTableSpec = {
  path: ["system", "ddns"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.085,
  help: "system ddns",
  attributes: [
    { name: "ddnsid", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "ddnsid", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    multiChoice("ddns-server", "Select a DDNS service provider.", [["dyndns.org", "members.dyndns.org and dnsalias.com"],["dyns.net", "www.dyns.net"],["tzo.com", "rh.tzo.com"],["vavic.com", "Peanut Hull"],["dipdns.net", "dipdnsserver.dipdns.com"],["now.net.cn", "ip.todayisp.com"],["dhs.org", "members.dhs.org"],["easydns.com", "members.easydns.com"],["genericDDNS", "Generic DDNS based on RFC2136."],["FortiGuardDDNS", "FortiGuard DDNS service."],["noip.com", "dynupdate.no-ip.com"]], []),
    { ...choice("addr-type", "Address type of interface address in DDNS update.", [{ keyword: "ipv4", description: "Use IPv4 address of the interface." }, { keyword: "ipv6", description: "Use IPv6 address of the interface." }], "ipv4"), availableWhen: ddnsGeneric },
    { ...choice("server-type", "Address type of the DDNS server.", [{ keyword: "ipv4", description: "Use IPv4 addressing." }, { keyword: "ipv6", description: "Use IPv6 addressing." }], "ipv4"), availableWhen: ddnsGeneric },
    { ...text("ddns-server-addr", "Generic DDNS server IP/FQDN list."), quoted: true, multiValue: true, defaultValue: [], availableWhen: ddnsGeneric },
    { ...text("ddns-domain", "Your fully qualified domain name. For example, yourname.ddns.com."), quoted: true },
    { ...text("ddns-username", "DDNS user name."), quoted: true, availableWhen: ddnsNamed },
    { ...text("ddns-password", "DDNS password."), quoted: true, availableWhen: ddnsNamed, defaultValue: ["ENC O5bC22LinZgtfEW4GT5t47ViakDTKmO+9sfEhnKqoG+4uxLWkOKd6epcDv9+ttgZR+4RjyprNj6kHQ2uT18YpJaUAaIej36gkXCg7phYobixGRBVDnMqXoxqMRgSGL0wNePFGvmC+BNjQv+C1waSrC8ZBeUwf66YiZU+KAkB/B6ZGo/6LJz3r4FTPWoLTTZ9qOdqQllmMjY3dkVA"] },
    { ...count("update-interval", "DDNS update interval (60 - 2592000 sec, 0 means default).", 0, 2592000, 0), rejects: value => (/^\d+$/.test(value) && (Number(value) === 0 || (Number(value) >= 60 && Number(value) <= 2592000)) ? null : { lines: [`The update-interval value ${value} must be in the range of 60-2592000 or =0.`], code: -61 }) },
    { ...enable("clear-text", "Enable/disable use of clear text connections."), availableWhen: ddnsNamed },
    { ...reference("ssl-certificate", "Name of local certificate for SSL connections.", ["vpn certificate local"]), datasourceReference: true, availableWhen: ddnsNamed, defaultValue: ["Fortinet_Factory"], showDefault: true },
    { ...refList("monitor-interface", "Monitored interface.", ["system interface"]), datasourceReference: true },
    { ...text("ddns-zone", "Zone of your domain name (for example, DDNS.com)."), quoted: true, defaultValue: [""], availableWhen: ddnsGeneric },
    { ...count("ddns-ttl", "Time-to-live for DDNS packets.", 60, 86400, 300), availableWhen: ddnsGeneric },
    { ...choice("ddns-auth", "Enable/disable TSIG authentication for your DDNS server.", [{ keyword: "disable", description: "Disable DDNS authentication." }, { keyword: "tsig", description: "Enable DDNS TSIG authentication." }], "disable"), availableWhen: ddnsGeneric },
  ],
  onCommit(object) {
    if ((object.effective("monitor-interface")[0] ?? '') === '') return "Attribute 'monitor-interface' MUST be set."; if (ddnsGenericObject(object) && (object.effective("ddns-zone")[0] ?? '') === '') return "Please specify ddns-zone.\nobject check operator error, -56, discard the setting";
    return undefined;
  },
};

export const SYSTEM_DSCP_BASED_PRIORITY_GEN: FortiTableSpec = {
  path: ["system", "dscp-based-priority"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.086,
  help: "system dscp-based-priority",
  attributes: [
    { name: "id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    count("ds", "DSCP(DiffServ) DS value (0 - 63).", 0, 63, 0),
    choice("priority", "DSCP based priority level.", [{ keyword: "low", description: "Low priority." },{ keyword: "medium", description: "Medium priority." },{ keyword: "high", description: "High priority." }], "high"),
  ],
};

export const SYSTEM_FABRIC_VPN_GEN: FortiTableSpec = {
  path: ["system", "fabric-vpn"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.087,
  help: "system fabric-vpn",
  attributes: [
    enable("status", "Enable/disable Fabric VPN."),
  ],
  onCommit(object) {
    if ((object.effective("status")[0] ?? '') === '') return "Attribute 'status' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_FORTINDR_GEN: FortiTableSpec = {
  path: ["system", "fortindr"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.088,
  help: "system fortindr",
  attributes: [
    enable("status", "Enable/disable FortiNDR."),
  ],
};

export const SYSTEM_FTM_PUSH_GEN: FortiTableSpec = {
  path: ["system", "ftm-push"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.089,
  help: "system ftm-push",
  attributes: [
    enable("proxy", "Enable/disable communication to the proxy server in FortiGuard configuration.", true),
    count("server-port", "Port to communicate with FortiToken Mobile push services server (1 - 65535, default = 4433).", 1, 65535, 4433),
    { ...text("server-cert", "Name of the server certificate to be used for SSL."), quoted: true, defaultValue: ["Fortinet_GUI_Server"] },
    { ...text("server", "IPv4 address or domain name of FortiToken Mobile push services server."), quoted: true },
    enable("status", "Enable/disable the use of FortiToken Mobile push services."),
  ],
};

export const SYSTEM_HEALTH_CHECK_FORTIGUARD_GEN: FortiTableSpec = {
  path: ["system", "health-check-fortiguard"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.090,
  help: "system health-check-fortiguard",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("server", "Status check or predefined health-check domain name."), quoted: true },
    choice("protocol", "Protocol name.", [{ keyword: "ping", description: "Use PING to test the link with the server." },{ keyword: "tcp-echo", description: "Use TCP echo to test the link with the server." },{ keyword: "udp-echo", description: "Use UDP echo to test the link with the server." },{ keyword: "http", description: "Use HTTP-GET to test the link with the server." },{ keyword: "https", description: "Use HTTPS-GET to test the link with the server." },{ keyword: "twamp", description: "Use TWAMP to test the link with the server." },{ keyword: "dns", description: "Use DNS query to test the link with the server." },{ keyword: "tcp-connect", description: "Use a full TCP connection to test the link with the server." },{ keyword: "ftp", description: "Use FTP to test the link with the server." }], "ping"),
  ],
  onCommit(object) {
    if ((object.effective("server")[0] ?? '') === '') return "Attribute 'server' MUST be set."; if ((object.effective("protocol")[0] ?? '') === '') return "Attribute 'protocol' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_IPIP_TUNNEL_GEN: FortiTableSpec = {
  path: ["system", "ipip-tunnel"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.091,
  help: "system ipip-tunnel",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...reference("interface", "Interface name that is associated with the incoming traffic from available options.", ["system interface"]), datasourceReference: true, defaultValue: [''] },
    { ...text("remote-gw", "IPv4 address for the remote gateway."), quoted: false, defaultValue: ["0.0.0.0"], rejects: invalidGatewayAddress("remote-gw") },
    { name: "local-gw", help: "IPv4 address for the local gateway.", quoted: false, parts: [{ name: "local-gw", type: 'WORD', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'], rejects: invalidGatewayAddress("local-gw") },
    enable("use-sdwan", "Enable/disable use of SD-WAN to reach remote gateway."),
    enable("auto-asic-offload", "Enable/disable tunnel ASIC offloading.", true),
  ],
  onCommit(object) {
    if ((object.effective("interface")[0] ?? '') === '') return "Attribute 'interface' MUST be set."; if ((object.effective("remote-gw")[0] ?? '') === '') return "Attribute 'remote-gw' MUST be set."; if ((object.effective("local-gw")[0] ?? '') === '') return "Attribute 'local-gw' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_NETWORK_VISIBILITY_GEN: FortiTableSpec = {
  path: ["system", "network-visibility"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.092,
  help: "system network-visibility",
  attributes: [
    enable("destination-visibility", "Enable/disable logging of destination visibility.", true),
    enable("source-location", "Enable/disable logging of source geographical location visibility.", true),
    enable("destination-hostname-visibility", "Enable/disable logging of destination hostname visibility.", true),
    enable("destination-location", "Enable/disable logging of destination geographical location visibility.", true),
  ],
};

export const SYSTEM_PCP_SERVER_GEN: FortiTableSpec = {
  path: ["system", "pcp-server"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.093,
  help: "system pcp-server",
  attributes: [
    enable("status", "Enable/disable PCP server."),
  ],
};

export const SYSTEM_REPLACEMSG_IMAGE_GEN: FortiTableSpec = {
  path: ["system", "replacemsg-image"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.094,
  help: "system replacemsg-image",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    choice("image-type", "Image type.", [{ keyword: "gif", description: "GIF image." },{ keyword: "jpg", description: "JPEG image." },{ keyword: "tiff", description: "TIFF image." },{ keyword: "png", description: "PNG image." }], "png"),
    { ...text("image-base64", "Image data."), quoted: true, rejects: invalidBase64Data },
  ],
  onCommit(object) {
    if ((object.effective("image-base64")[0] ?? '') === '' && !(object.key in (PREDEFINED_ENTRY_SETTINGS['system replacemsg-image'] ?? {}))) return "Error: No image data!\nobject set operator error, -56 discard the setting";
    return undefined;
  },
};

export const SYSTEM_SDN_CONNECTOR_GEN: FortiTableSpec = {
  path: ["system", "sdn-connector"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.095,
  help: "system sdn-connector",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    enable("status", "Enable/disable connection to the remote SDN connector.", true),
    choice("type", "Type of SDN connector.", [{ keyword: "aci", description: "Application Centric Infrastructure (ACI)." },{ keyword: "alicloud", description: "AliCloud Service (ACS)." },{ keyword: "aws", description: "Amazon Web Services (AWS)." },{ keyword: "azure", description: "Microsoft Azure." },{ keyword: "gcp", description: "Google Cloud Platform (GCP)." },{ keyword: "nsx", description: "VMware NSX." },{ keyword: "nuage", description: "Nuage VSP." },{ keyword: "oci", description: "Oracle Cloud Infrastructure." },{ keyword: "openstack", description: "OpenStack." },{ keyword: "kubernetes", description: "Kubernetes." },{ keyword: "vmware", description: "VMware vSphere (vCenter & ESXi)." },{ keyword: "sepm", description: "Symantec Endpoint Protection Manager." },{ keyword: "aci-direct", description: "Application Centric Infrastructure (ACI Direct Connection)." },{ keyword: "ibm", description: "IBM Cloud Infrastructure." },{ keyword: "nutanix", description: "Nutanix Prism Central." },{ keyword: "sap", description: "SAP Control." }], "aws"),
    { ...text("proxy", "SDN proxy."), quoted: true },
    count("message-server-port", "HTTP port number of the SAP message server.", 0, 65535, 0),
    { ...text("access-key", "AWS / ACS access key ID."), quoted: true },
    { ...text("secret-key", "AWS / ACS secret access key."), quoted: true, defaultValue: ["ENC fC9FcHrWcGQR3qsHGTggiWAD2wtURagUBeqaDun3dWbdtuHRarmI9eIU/SE2kqSqxlxIQ7SSEaadfrtkysPvn3kM4tZyPRD3G6SDaqRKOcelg78ZVjy+vDrzdxdXBQtS8L9tg60AMrv5xcDXS++GbExbFIyGdfe1gmav1WQA3+f5H+fXQIeGwztY8J/PC9wJB6lofllmMjY3dkVA"] },
    { ...text("region", "AWS / ACS region name."), quoted: true },
    { ...text("vpc-id", "AWS VPC ID."), quoted: true },
    enable("alt-resource-ip", "Enable/disable AWS alternative resource IP."),
    { ...count("update-interval", "Dynamic object update interval (30 - 3600 sec, default = 60, 0 = disabled).", 0, 3600, 60), rejects: value => { const seconds = Number(value); return seconds > 0 && seconds < 30 ? { lines: ["The update interval should be 0 or from 30 to 3600 seconds", `node_check_object fail! for update-interval ${value}`], code: -651 } : null; } },
  ],
  onCommit(object) {
    if ((object.effective("status")[0] ?? '') === '') return "Attribute 'status' MUST be set."; if ((object.effective("type")[0] ?? '') === '') return "Attribute 'type' MUST be set."; if ((object.effective("access-key")[0] ?? '') === '') return "Attribute 'access-key' MUST be set."; if ((object.effective("secret-key")[0] ?? '') === '') return "Attribute 'secret-key' MUST be set."; if ((object.effective("region")[0] ?? '') === '') return "Attribute 'region' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_SIT_TUNNEL_GEN: FortiTableSpec = {
  path: ["system", "sit-tunnel"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.096,
  help: "system sit-tunnel",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("source", "Source IP address of the tunnel."), quoted: true, defaultValue: ["0.0.0.0"], rejects: invalidGatewayAddress("source") },
    { ...text("destination", "Destination IP address of the tunnel."), quoted: true, defaultValue: ["0.0.0.0"], rejects: invalidGatewayAddress("destination") },
    { ...text("ip6", "IPv6 address of the tunnel."), quoted: true, defaultValue: ["::/0"], rejects: invalidIpv6Prefix },
    { ...reference("interface", "Interface name.", ["system interface"]), datasourceReference: true },
    enable("use-sdwan", "Enable/disable use of SD-WAN to reach remote gateway."),
    enable("auto-asic-offload", "Enable/disable tunnel ASIC offloading.", true),
  ],
  onCommit(object) {
    if ((object.effective("destination")[0] ?? '') === '') return "Attribute 'destination' MUST be set.";
    return undefined;
  },
};

export const SYSTEM_SSO_FORTIGATE_CLOUD_ADMIN_GEN: FortiTableSpec = {
  path: ["system", "sso-fortigate-cloud-admin"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.097,
  help: "system sso-fortigate-cloud-admin",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("vdom", "Virtual domain(s) that the administrator can access."), quoted: true, multiValue: true, defaultValue: [] },
  ],
};

export const SYSTEM_TOS_BASED_PRIORITY_GEN: FortiTableSpec = {
  path: ["system", "tos-based-priority"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.098,
  help: "system tos-based-priority",
  attributes: [
    { name: "id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    count("tos", "Value of the ToS byte in the IP datagram header (0-15, 8: minimize delay, 4: maximize throughput, 2: maximize reliability, 1: minimize monetary cost, and 0: default service).", 0, 15, 0),
    choice("priority", "ToS based priority level to low, medium or high (these priorities match firewall traffic shaping priorities) (default = medium).", [{ keyword: "low", description: "Low priority." },{ keyword: "medium", description: "Medium priority." },{ keyword: "high", description: "High priority." }], "high"),
  ],
};

export const SYSTEM_VNE_INTERFACE_GEN: FortiTableSpec = {
  path: ["system", "vne-interface"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 498.099,
  help: "system vne-interface",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...reference("interface", "Interface name.", ["system interface"]), datasourceReference: true },
    { ...reference("ssl-certificate", "Name of local certificate for SSL connections.", ["vpn certificate local"]), datasourceReference: true },
    { ...text("bmr-hostname", "BMR hostname."), quoted: true, defaultValue: ["ENC WqWZBi/PexSC/9hNZcezrEqIwfDTS0l/yF3kh2VrqA23N/Vyw6HKV6KyfqnkVxEJ3UV78XBOcPKEqGfQdZ6x/tRQo+QKIPo4mYFoIQOvx0IrAJSfSG+8dEA3QcV2WB8nuRi5GYrtovy5SM2PXG8QPe10yFdTc59GMsx+IRkWJP6zftggK0CZH55TE/CBBzHnwP3qQ1lmMjY3dkVA"] },
    enable("auto-asic-offload", "Enable/disable tunnel ASIC offloading.", true),
    choice("mode", "VNE tunnel mode.", [{ keyword: "map-e", description: "Map-e mode." },{ keyword: "fixed-ip", description: "Fixed-ip mode." },{ keyword: "ds-lite", description: "DS-Lite mode." }], "map-e"),
  ],
  onCommit(object) {
    if ((object.effective("interface")[0] ?? '') === '') return "Attribute 'interface' MUST be set."; if ((object.effective("ssl-certificate")[0] ?? '') === '') return "Attribute 'ssl-certificate' MUST be set."; if ((object.effective("bmr-hostname")[0] ?? '') === '') return "Attribute 'bmr-hostname' MUST be set."; if ((object.effective("auto-asic-offload")[0] ?? '') === '') return "Attribute 'auto-asic-offload' MUST be set."; if ((object.effective("mode")[0] ?? '') === '') return "Attribute 'mode' MUST be set.";
    return undefined;
  },
};

export const ROUTER_AUTH_PATH_GEN: FortiTableSpec = {
  path: ["router", "auth-path"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 498.100,
  help: "router auth-path",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...reference("device", "Outgoing interface.", ["system interface"]), datasourceReference: true },
    { ...text("gateway", "Gateway IP address."), quoted: true, defaultValue: ["0.0.0.0"] },
  ],
  onCommit(object) {
    if ((object.effective("device")[0] ?? '') === '') return "Attribute 'device' MUST be set.";
    return undefined;
  },
};

export const ROUTER_MULTICAST_FLOW_GEN: FortiTableSpec = {
  path: ["router", "multicast-flow"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 498.101,
  help: "router multicast-flow",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("comments", "Comment."), quoted: true },
  ],
};

export const ROUTER_PREFIX_LIST6_GEN: FortiTableSpec = {
  path: ["router", "prefix-list6"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'netgrp',
  renderOrder: 498.102,
  help: "router prefix-list6",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("comments", "Comment."), quoted: true },
  ],
};

export const FIREWALL_ACCESS_PROXY_SSH_CLIENT_CERT_GEN: FortiTableSpec = {
  path: ["firewall", "access-proxy-ssh-client-cert"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.103,
  help: "firewall access-proxy-ssh-client-cert",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    enable("source-address", "Enable/disable appending source-address certificate critical option. This option ensure certificate only accepted from FortiGate source address."),
    enable("permit-x11-forwarding", "Enable/disable appending permit-x11-forwarding certificate extension.", true),
    enable("permit-agent-forwarding", "Enable/disable appending permit-agent-forwarding certificate extension.", true),
    enable("permit-port-forwarding", "Enable/disable appending permit-port-forwarding certificate extension.", true),
    enable("permit-pty", "Enable/disable appending permit-pty certificate extension.", true),
    enable("permit-user-rc", "Enable/disable appending permit-user-rc certificate extension.", true),
    { ...text("auth-ca", "Name of the SSH server public key authentication CA."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("auth-ca")[0] ?? '') === '') return "Attribute 'auth-ca' MUST be set.";
    return undefined;
  },
};

export const FIREWALL_DECRYPTED_TRAFFIC_MIRROR_GEN: FortiTableSpec = {
  path: ["firewall", "decrypted-traffic-mirror"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.104,
  help: "firewall decrypted-traffic-mirror",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("dstmac", "Set destination MAC address for mirrored traffic."), quoted: true, defaultValue: ["ff:ff:ff:ff:ff:ff"] },
    choice("traffic-type", "Types of decrypted traffic to be mirrored.", [{ keyword: "ssl", description: "Mirror decrypted SSL traffic." },{ keyword: "ssh", description: "Mirror decrypted SSH traffic." }], "ssl"),
    choice("traffic-source", "Source of decrypted traffic to be mirrored.", [{ keyword: "client", description: "Mirror client side decrypted traffic." },{ keyword: "server", description: "Mirror server side decrypted traffic." },{ keyword: "both", description: "Mirror both client and server side decrypted traffic." }], "client"),
    { ...text("interface", "Decrypted traffic mirror interface."), quoted: true, multiValue: true, defaultValue: [] },
  ],
  onCommit(object) {
    if ((object.effective("interface")[0] ?? '') === '') return "Attribute 'interface' MUST be set.";
    return undefined;
  },
};

export const FIREWALL_IDENTITY_BASED_ROUTE_GEN: FortiTableSpec = {
  path: ["firewall", "identity-based-route"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.105,
  help: "firewall identity-based-route",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("comments", "Comments."), quoted: true },
  ],
};

export const FIREWALL_INTERNET_SERVICE_APPEND_GEN: FortiTableSpec = {
  path: ["firewall", "internet-service-append"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.106,
  help: "firewall internet-service-append",
  attributes: [
    choice("addr-mode", "Address mode (IPv4 or IPv6).", [{ keyword: "ipv4", description: "IPv4 mode." },{ keyword: "ipv6", description: "IPv6 mode." },{ keyword: "both", description: "Both IPv4 and IPv6 mode." }], "ipv4"),
    count("match-port", "Matching TCP/UDP/SCTP destination port (0 to 65535, 0 means any port).", 0, 65535, 0),
    count("append-port", "Appending TCP/UDP/SCTP destination port (1 to 65535).", 0, 65535, 0),
  ],
};

export const FIREWALL_INTERNET_SERVICE_GROUP_GEN: FortiTableSpec = {
  path: ["firewall", "internet-service-group"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.107,
  help: "firewall internet-service-group",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    choice("direction", "How this service may be used (source, destination or both).", [{ keyword: "source", description: "As source when applied." },{ keyword: "destination", description: "As destination when applied." },{ keyword: "both", description: "Both directions when applied." }], "both"),
    choice("member", "Internet Service group member.", [{ keyword: "Name", description: "(service,country/area,region,city) Select available name." },{ keyword: "Google-Other", description: "(65536,0,0,0)" },{ keyword: "Google-Google.Cloud", description: "(65641,0,0,0)" },{ keyword: "Google-Gmail", description: "(65646,0,0,0)" },{ keyword: "Facebook-Other", description: "(131072,0,0,0)" },{ keyword: "Apple-Other", description: "(196608,0,0,0)" },{ keyword: "Apple-APNs", description: "(196747,0,0,0)" },{ keyword: "Yahoo-Other", description: "(262144,0,0,0)" },{ keyword: "Microsoft-Other", description: "(327680,0,0,0)" },{ keyword: "Microsoft-Skype_Teams", description: "(327781,0,0,0)" },{ keyword: "Microsoft-Azure", description: "(327786,0,0,0)" },{ keyword: "Microsoft-Outlook", description: "(327791,0,0,0)" },{ keyword: "Microsoft-Dynamics", description: "(327837,0,0,0)" },{ keyword: "Microsoft-WNS", description: "(327839,0,0,0)" },{ keyword: "Microsoft-Office365.Published", description: "(327880,0,0,0)" },{ keyword: "Microsoft-Office365.Published.Optimize", description: "(327902,0,0,0)" },{ keyword: "Microsoft-Office365.Published.Allow", description: "(327903,0,0,0)" },{ keyword: "Microsoft-Office365.Published.USGOV", description: "(327917,0,0,0)" },{ keyword: "Microsoft-Azure.Monitor", description: "(327958,0,0,0)" },{ keyword: "Microsoft-Azure.SQL", description: "(327959,0,0,0)" },{ keyword: "Microsoft-Azure.AD", description: "(327960,0,0,0)" },{ keyword: "Microsoft-Azure.Data.Factory", description: "(327961,0,0,0)" },{ keyword: "Microsoft-Azure.Virtual.Desktop", description: "(327962,0,0,0)" },{ keyword: "Microsoft-Azure.Power.BI", description: "(327963,0,0,0)" },{ keyword: "Amazon-Other", description: "(393216,0,0,0)" },{ keyword: "Amazon-AWS", description: "(393320,0,0,0)" },{ keyword: "Amazon-AWS.GovCloud.US", description: "(393452,0,0,0)" },{ keyword: "Amazon-AWS.EBS", description: "(393470,0,0,0)" },{ keyword: "Amazon-AWS.Cloud9", description: "(393471,0,0,0)" },{ keyword: "Amazon-AWS.DynamoDB", description: "(393472,0,0,0)" },{ keyword: "Amazon-AWS.Route53", description: "(393473,0,0,0)" },{ keyword: "Amazon-AWS.S3", description: "(393474,0,0,0)" },{ keyword: "Amazon-AWS.Kinesis.Video.Streams", description: "(393475,0,0,0)" },{ keyword: "Amazon-AWS.Global.Accelerator", description: "(393476,0,0,0)" },{ keyword: "Amazon-AWS.EC2", description: "(393477,0,0,0)" },{ keyword: "Amazon-AWS.API.Gateway", description: "(393478,0,0,0)" },{ keyword: "Amazon-AWS.Chime.Voice.Connector", description: "(393479,0,0,0)" },{ keyword: "Amazon-AWS.Connect", description: "(393480,0,0,0)" },{ keyword: "Amazon-AWS.CloudFront", description: "(393481,0,0,0)" },{ keyword: "Amazon-AWS.CodeBuild", description: "(393482,0,0,0)" },{ keyword: "Amazon-AWS.Chime.Meetings", description: "(393483,0,0,0)" },{ keyword: "Amazon-AWS.AppFlow", description: "(393484,0,0,0)" },{ keyword: "Amazon-Amazon.SES", description: "(393493,0,0,0)" },{ keyword: "eBay-Other", description: "(458752,0,0,0)" },{ keyword: "PayPal-Other", description: "(524288,0,0,0)" },{ keyword: "Box-Other", description: "(589824,0,0,0)" },{ keyword: "Salesforce-Other", description: "(655360,0,0,0)" },{ keyword: "Dropbox-Other", description: "(720896,0,0,0)" },{ keyword: "Netflix-Other", description: "(786432,0,0,0)" },{ keyword: "LinkedIn-Other", description: "(851968,0,0,0)" },{ keyword: "Adobe-Other", description: "(917504,0,0,0)" },{ keyword: "Adobe-Adobe.Sign", description: "(917776,0,0,0)" },{ keyword: "Oracle-Other", description: "(983040,0,0,0)" },{ keyword: "Oracle-Oracle.Cloud", description: "(983171,0,0,0)" },{ keyword: "Hulu-Other", description: "(1048576,0,0,0)" },{ keyword: "Pinterest-Other", description: "(1114112,0,0,0)" },{ keyword: "LogMeIn-Other", description: "(1179648,0,0,0)" },{ keyword: "Fortinet-Other", description: "(1245184,0,0,0)" },{ keyword: "Kaspersky-Other", description: "(1310720,0,0,0)" },{ keyword: "McAfee-Other", description: "(1376256,0,0,0)" },{ keyword: "Symantec-Other", description: "(1441792,0,0,0)" },{ keyword: "VMware-Other", description: "(1507328,0,0,0)" },{ keyword: "AOL-Other", description: "(1572864,0,0,0)" },{ keyword: "RealNetworks-Other", description: "(1638400,0,0,0)" },{ keyword: "Zoho-Other", description: "(1703936,0,0,0)" },{ keyword: "Zoho-Site24x7.Monitor", description: "(1704153,0,0,0)" },{ keyword: "Mozilla-Other", description: "(1769472,0,0,0)" },{ keyword: "TeamViewer-Other", description: "(1835008,0,0,0)" },{ keyword: "HP-Other", description: "(1900544,0,0,0)" },{ keyword: "Cisco-Other", description: "(1966080,0,0,0)" },{ keyword: "Cisco-Meraki.Cloud", description: "(1966218,0,0,0)" },{ keyword: "Cisco-Secure.Endpoint", description: "(1966324,0,0,0)" },{ keyword: "IBM-Other", description: "(2031616,0,0,0)" },{ keyword: "Citrix-Other", description: "(2097152,0,0,0)" },{ keyword: "Twitter-Other", description: "(2162688,0,0,0)" },{ keyword: "Dell-Other", description: "(2228224,0,0,0)" },{ keyword: "Vimeo-Other", description: "(2293760,0,0,0)" },{ keyword: "Redhat-Other", description: "(2359296,0,0,0)" },{ keyword: "VK-Other", description: "(2424832,0,0,0)" },{ keyword: "TrendMicro-Other", description: "(2490368,0,0,0)" },{ keyword: "Tencent-Other", description: "(2555904,0,0,0)" },{ keyword: "Ask-Other", description: "(2621440,0,0,0)" },{ keyword: "CNN-Other", description: "(2686976,0,0,0)" },{ keyword: "Myspace-Other", description: "(2752512,0,0,0)" },{ keyword: "Tor-Relay.Node", description: "(2818238,0,0,0)" },{ keyword: "Baidu-Other", description: "(2883584,0,0,0)" },{ keyword: "ntp.org-Other", description: "(2949120,0,0,0)" },{ keyword: "Proxy-Proxy.Server", description: "(3014850,0,0,0)" },{ keyword: "Botnet-C&C.Server", description: "(3080383,0,0,0)" },{ keyword: "Spam-Spamming.Server", description: "(3145920,0,0,0)" },{ keyword: "Phishing-Phishing.Server", description: "(3211457,0,0,0)" },{ keyword: "Zendesk-Other", description: "(3407872,0,0,0)" },{ keyword: "Zendesk-Zendesk.Suite", description: "(3408047,0,0,0)" },{ keyword: "DocuSign-Other", description: "(3473408,0,0,0)" },{ keyword: "ServiceNow-Other", description: "(3538944,0,0,0)" },{ keyword: "GitHub-GitHub", description: "(3604638,0,0,0)" },{ keyword: "Workday-Other", description: "(3670016,0,0,0)" },{ keyword: "HubSpot-Other", description: "(3735552,0,0,0)" },{ keyword: "Twilio-Other", description: "(3801088,0,0,0)" },{ keyword: "Twilio-Elastic.SIP.Trunking", description: "(3801277,0,0,0)" },{ keyword: "Coupa-Other", description: "(3866624,0,0,0)" },{ keyword: "Atlassian-Other", description: "(3932160,0,0,0)" },{ keyword: "Atlassian-Atlassian.Cloud", description: "(3932388,0,0,0)" },{ keyword: "Xero-Other", description: "(3997696,0,0,0)" },{ keyword: "Zuora-Other", description: "(4063232,0,0,0)" },{ keyword: "AdRoll-Other", description: "(4128768,0,0,0)" },{ keyword: "Xactly-Other", description: "(4194304,0,0,0)" },{ keyword: "Intuit-Other", description: "(4259840,0,0,0)" },{ keyword: "Marketo-Other", description: "(4325376,0,0,0)" },{ keyword: "Bill-Other", description: "(4456448,0,0,0)" },{ keyword: "Shopify-Other", description: "(4521984,0,0,0)" },{ keyword: "Shopify-Shopify", description: "(4522162,0,0,0)" },{ keyword: "MuleSoft-Other", description: "(4587520,0,0,0)" },{ keyword: "Cornerstone-Other", description: "(4653056,0,0,0)" },{ keyword: "Eventbrite-Other", description: "(4718592,0,0,0)" },{ keyword: "Paychex-Other", description: "(4784128,0,0,0)" },{ keyword: "NewRelic-Other", description: "(4849664,0,0,0)" },{ keyword: "Splunk-Other", description: "(4915200,0,0,0)" },{ keyword: "Domo-Other", description: "(4980736,0,0,0)" },{ keyword: "FreshBooks-Other", description: "(5046272,0,0,0)" },{ keyword: "Tableau-Other", description: "(5111808,0,0,0)" },{ keyword: "Druva-Other", description: "(5177344,0,0,0)" },{ keyword: "Act-on-Other", description: "(5242880,0,0,0)" },{ keyword: "GoodData-Other", description: "(5308416,0,0,0)" },{ keyword: "SurveyMonkey-Other", description: "(5373952,0,0,0)" },{ keyword: "Cvent-Other", description: "(5439488,0,0,0)" },{ keyword: "Blackbaud-Other", description: "(5505024,0,0,0)" },{ keyword: "InsideSales-Other", description: "(5570560,0,0,0)" },{ keyword: "ServiceMax-Other", description: "(5636096,0,0,0)" },{ keyword: "Apptio-Other", description: "(5701632,0,0,0)" },{ keyword: "Veracode-Other", description: "(5767168,0,0,0)" },{ keyword: "Anaplan-Other", description: "(5832704,0,0,0)" },{ keyword: "Rapid7-Other", description: "(5898240,0,0,0)" },{ keyword: "Slack-Other", description: "(6094848,0,0,0)" },{ keyword: "Slack-Slack", description: "(6095024,0,0,0)" },{ keyword: "ADP-Other", description: "(6160384,0,0,0)" },{ keyword: "Blackboard-Other", description: "(6225920,0,0,0)" },{ keyword: "SAP-Other", description: "(6291456,0,0,0)" },{ keyword: "Sophos-Other", description: "(6488064,0,0,0)" },{ keyword: "Cloudflare-Other", description: "(6553600,0,0,0)" },{ keyword: "Cloudflare-CDN", description: "(6553737,0,0,0)" },{ keyword: "Zscaler-Other", description: "(6684672,0,0,0)" },{ keyword: "Zscaler-Zscaler.Cloud", description: "(6684793,0,0,0)" },{ keyword: "Yandex-Other", description: "(6750208,0,0,0)" },{ keyword: "mail.ru-Other", description: "(6815744,0,0,0)" },{ keyword: "Alibaba-Other", description: "(6881280,0,0,0)" },{ keyword: "Alibaba-Alibaba.Cloud", description: "(6881402,0,0,0)" },{ keyword: "GoDaddy-Other", description: "(6946816,0,0,0)" },{ keyword: "Bluejeans-Other", description: "(7012352,0,0,0)" },{ keyword: "Avast-Other", description: "(7143424,0,0,0)" },{ keyword: "Wetransfer-Other", description: "(7208960,0,0,0)" },{ keyword: "Sendgrid-Sendgrid.Email", description: "(7274623,0,0,0)" },{ keyword: "Okta-Other", description: "(7471104,0,0,0)" },{ keyword: "Okta-Okta", description: "(7471307,0,0,0)" },{ keyword: "Cybozu-Other", description: "(7536640,0,0,0)" },{ keyword: "VNC-Other", description: "(7602176,0,0,0)" },{ keyword: "Aruba.it-Other", description: "(7798784,0,0,0)" },{ keyword: "ISLOnline-Other", description: "(7864320,0,0,0)" },{ keyword: "Akamai-CDN", description: "(7929993,0,0,0)" },{ keyword: "Akamai-Linode.Cloud", description: "(7930148,0,0,0)" },{ keyword: "Bitdefender-Other", description: "(8126464,0,0,0)" },{ keyword: "Pingdom-Other", description: "(8192000,0,0,0)" },{ keyword: "UptimeRobot-Other", description: "(8257536,0,0,0)" },{ keyword: "UptimeRobot-UptimeRobot.Monitor", description: "(8257709,0,0,0)" },{ keyword: "Quovadisglobal-Other", description: "(8323072,0,0,0)" },{ keyword: "Zoox-Other", description: "(8454144,0,0,0)" },{ keyword: "Skyfii-Other", description: "(8519680,0,0,0)" },{ keyword: "CoffeeBean-Other", description: "(8585216,0,0,0)" },{ keyword: "Cloud4Wi-Other", description: "(8650752,0,0,0)" },{ keyword: "Backblaze-Other", description: "(8912896,0,0,0)" },{ keyword: "Aerohive-Aerohive.Cloud", description: "(8978580,0,0,0)" },{ keyword: "XING-Other", description: "(9043968,0,0,0)" },{ keyword: "Cato-Cato.Cloud", description: "(10223785,0,0,0)" },{ keyword: "SolarWinds-SpamExperts", description: "(10289323,0,0,0)" },{ keyword: "SolarWinds-Pingdom.Probe", description: "(10289326,0,0,0)" },{ keyword: "SolarWinds-SolarWinds.RMM", description: "(10289379,0,0,0)" },{ keyword: "8X8-8X8.Cloud", description: "(10354860,0,0,0)" },{ keyword: "Fastly-CDN", description: "(11206793,0,0,0)" },{ keyword: "Malicious-Malicious.Server", description: "(11337935,0,0,0)" },{ keyword: "Jamf-Jamf.Cloud", description: "(11469009,0,0,0)" },{ keyword: "Datadog-Datadog", description: "(11665620,0,0,0)" },{ keyword: "Mimecast-Mimecast", description: "(11731157,0,0,0)" },{ keyword: "MediaFire-Other", description: "(11796480,0,0,0)" },{ keyword: "RedShield-RedShield.Cloud", description: "(12058842,0,0,0)" },{ keyword: "VadeSecure-VadeSecure.Cloud", description: "(12189915,0,0,0)" },{ keyword: "Netskope-Netskope.Cloud", description: "(12255452,0,0,0)" },{ keyword: "Tenable-Tenable.io.Cloud.Scanner", description: "(12386528,0,0,0)" },{ keyword: "DigitalOcean-DigitalOcean.Platform", description: "(12648679,0,0,0)" },{ keyword: "VPN-Anonymizing.VPN.Server", description: "(12779753,0,0,0)" },{ keyword: "Five9-Five9", description: "(13041904,0,0,0)" },{ keyword: "Gigas-Gigas.Cloud", description: "(13107441,0,0,0)" },{ keyword: "Imperva-Imperva.Cloud.WAF", description: "(13172978,0,0,0)" },{ keyword: "INAP-INAP", description: "(13238515,0,0,0)" },{ keyword: "Azion-Azion.Platform", description: "(13304053,0,0,0)" },{ keyword: "Hurricane.Electric-Hurricane.Electric.Internet.Services", description: "(13369590,0,0,0)" },{ keyword: "NodePing-NodePing.Probe", description: "(13435127,0,0,0)" },{ keyword: "Hosting-Bulletproof.Hosting", description: "(13631739,0,0,0)" },{ keyword: "Voximplant-Voximplant.Platform", description: "(13762829,0,0,0)" },{ keyword: "OVHcloud-OVHcloud", description: "(13828367,0,0,0)" },{ keyword: "SentinelOne-SentinelOne.Cloud", description: "(13893905,0,0,0)" },{ keyword: "Kakao-Kakao.Services", description: "(13959442,0,0,0)" },{ keyword: "GTHost-Dedicated.Instant.Servers", description: "(14287132,0,0,0)" },{ keyword: "xMatters-xMatters.Platform", description: "(14549279,0,0,0)" },{ keyword: "CDN77-CDN", description: "(14745737,0,0,0)" },{ keyword: "GCore.Labs-CDN", description: "(14811273,0,0,0)" },{ keyword: "Bunny.net-CDN", description: "(14942345,0,0,0)" },{ keyword: "StackPath-CDN", description: "(15007881,0,0,0)" },{ keyword: "Edgio-CDN", description: "(15073417,0,0,0)" },{ keyword: "CacheFly-CDN", description: "(15138953,0,0,0)" }], "Name"),
  ],
};

export const FIREWALL_IPV6_EH_FILTER_GEN: FortiTableSpec = {
  path: ["firewall", "ipv6-eh-filter"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.108,
  help: "firewall ipv6-eh-filter",
  attributes: [
    enable("hop-opt", "Enable/disable blocking packets with the Hop-by-Hop Options header (default = disable)."),
    enable("dest-opt", "Enable/disable blocking packets with Destination Options headers (default = disable)."),
    { ...text("hdopt-type", "Block specific Hop-by-Hop and/or Destination Option types (max. 7 types, each between 0 and 255)."), quoted: false, multiValue: true, defaultValue: [] },
    enable("routing", "Enable/disable blocking packets with Routing headers (default = enable).", true),
    count("routing-type", "Block specific Routing header types (max. 7 types, each between 0 and 255, default =  0).", 0, 255, 0),
    enable("fragment", "Enable/disable blocking packets with the Fragment header (default = disable)."),
    enable("auth", "Enable/disable blocking packets with the Authentication header (default = disable)."),
    enable("no-next", "Enable/disable blocking packets with the No Next header (default = disable)."),
  ],
};

export const FIREWALL_NETWORK_SERVICE_DYNAMIC_GEN: FortiTableSpec = {
  path: ["firewall", "network-service-dynamic"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.109,
  help: "firewall network-service-dynamic",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("sdn", "SDN connector name."), quoted: true },
    { ...text("comment", "Comment."), quoted: true },
    { ...text("filter", "Match criteria filter."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("sdn")[0] ?? '') === '') return "Attribute 'sdn' MUST be set."; if ((object.effective("filter")[0] ?? '') === '') return "Attribute 'filter' MUST be set.";
    return undefined;
  },
};

export const FIREWALL_SHAPING_PROFILE_GEN: FortiTableSpec = {
  path: ["firewall", "shaping-profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.110,
  help: "firewall shaping-profile",
  attributes: [
    { ...word("profile-name", 'Key.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    choice("type", "Select shaping profile type: policing / queuing.", [{ keyword: "policing", description: "Enable policing mode." },{ keyword: "queuing", description: "Enable queuing mode." }], "policing"),
    enable("npu-offloading", "Enable/disable NPU offloading.", true),
    { ...text("default-class-id", "Default class ID to handle unclassified packets (including all local traffic)."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("default-class-id")[0] ?? '') === '') return "Attribute 'default-class-id' MUST be set.";
    return undefined;
  },
};

export const FIREWALL_TTL_POLICY_GEN: FortiTableSpec = {
  path: ["firewall", "ttl-policy"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'fwgrp',
  renderOrder: 498.111,
  help: "firewall ttl-policy",
  attributes: [
    { name: "id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    enable("status", "Enable/disable this TTL policy.", true),
    choice("action", "Action to be performed on traffic matching this policy (default = deny).", [{ keyword: "accept", description: "Allow traffic matching this policy." },{ keyword: "deny", description: "Deny or block traffic matching this policy." }], "deny"),
    { ...text("srcintf", "Source interface name from available interfaces."), quoted: true },
    { ...text("srcaddr", "Source address object(s) from available options. Separate multiple names with a space."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("service", "Service object(s) from available options. Separate multiple names with a space."), quoted: true, multiValue: true, defaultValue: [] },
    { ...text("schedule", "Schedule object from available options."), quoted: true },
    { ...text("ttl", "Value/range to match against the packet's Time to Live value (format: ttl[ - ttl_high], 1 - 255)."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("srcintf")[0] ?? '') === '') return "Attribute 'srcintf' MUST be set."; if ((object.effective("srcaddr")[0] ?? '') === '') return "Attribute 'srcaddr' MUST be set."; if ((object.effective("service")[0] ?? '') === '') return "Attribute 'service' MUST be set."; if ((object.effective("schedule")[0] ?? '') === '') return "Attribute 'schedule' MUST be set."; if ((object.effective("ttl")[0] ?? '') === '') return "Attribute 'ttl' MUST be set.";
    return undefined;
  },
};

export const LOG_CUSTOM_FIELD_GEN: FortiTableSpec = {
  path: ["log", "custom-field"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'loggrp',
  renderOrder: 498.112,
  help: "log custom-field",
  attributes: [
    { ...word("id", 'Key.'), readOnly: true },
    { ...text("name", "Field name (max: 15 characters)."), quoted: true },
    { ...text("value", "Field value (max: 15 characters)."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("name")[0] ?? '') === '') return "Attribute 'name' MUST be set."; if ((object.effective("value")[0] ?? '') === '') return "Attribute 'value' MUST be set.";
    return undefined;
  },
};

export const USER_DOMAIN_CONTROLLER_GEN: FortiTableSpec = {
  path: ["user", "domain-controller"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'authgrp',
  renderOrder: 498.113,
  help: "user domain-controller",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    choice("ad-mode", "Set Active Directory mode.", [{ keyword: "none", description: "The server is not configured as an Active Directory Domain Server (AD DS)." },{ keyword: "ds", description: "The server is configured as an Active Directory Domain Server (AD DS)." },{ keyword: "lds", description: "The server is an Active Directory Lightweight Domain Server (AD LDS)." }], "none"),
    { ...text("ip-address", "Domain controller IPv4 address."), quoted: true, defaultValue: ["0.0.0.0"] },
    { ...text("ip6", "Domain controller IPv6 address."), quoted: true, defaultValue: ["::"] },
    count("port", "Port to be used for communication with the domain controller (default = 445).", 0, 65535, 445),
    { ...text("source-ip-address", "FortiGate IPv4 address to be used for communication with the domain controller."), quoted: true, defaultValue: ["0.0.0.0"] },
    { ...text("source-ip6", "FortiGate IPv6 address to be used for communication with the domain controller."), quoted: true, defaultValue: ["::"] },
    count("source-port", "Source port to be used for communication with the domain controller.", 0, 65535, 0),
    choice("interface-select-method", "Specify how to select outgoing interface to reach server.", [{ keyword: "auto", description: "Set outgoing interface automatically." },{ keyword: "sdwan", description: "Set outgoing interface by SD-WAN or policy routing rules." },{ keyword: "specify", description: "Set outgoing interface manually." }], "auto"),
    { ...text("domain-name", "Domain DNS name."), quoted: true },
    { ...text("ldap-server", "LDAP server name(s)."), quoted: true, multiValue: true, defaultValue: [] },
  ],
};

export const USER_FSSO_POLLING_GEN: FortiTableSpec = {
  path: ["user", "fsso-polling"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'authgrp',
  renderOrder: 498.114,
  help: "user fsso-polling",
  attributes: [
    { name: "id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    enable("status", "Enable/disable polling for the status of this Active Directory server.", true),
    { ...text("server", "Host name or IP address of the Active Directory server."), quoted: true },
    { ...text("default-domain", "Default domain managed by this Active Directory server."), quoted: true },
    count("port", "Port to communicate with this Active Directory server.", 0, 65535, 0),
    { ...text("user", "User name required to log into this Active Directory server."), quoted: true },
    { ...text("password", "Password required to log into this Active Directory server."), quoted: true, defaultValue: ["ENC S5K16jA0KNxqoDcq96iokIcXoDOu8KRTiuBztOOWczEz9mlc5caqLRu5TRznhgRphw8Be5Caf1q28IQtwpsZTGANdKzNrKyffVnhA1nSC+3yiBSpt9VeKMGtrTIPfJFQQWGeI9toY+XLsJC/qei5tLAHouy1y28lzxjnI9apIUgddtIPxPiE/hCxSDekPhZ8n58tnVlmMjY3dkVA"] },
    { ...text("ldap-server", "LDAP server name used in LDAP connection strings."), quoted: true },
    count("logon-history", "Number of hours of logon history to keep, 0 means keep all history.", 0, 48, 8),
    count("polling-frequency", "Polling frequency (every 1 to 30 seconds).", 1, 30, 10),
    enable("smbv1", "Enable/disable support of SMBv1 for Samba."),
    enable("smb-ntlmv1-auth", "Enable/disable support of NTLMv1 for Samba authentication."),
  ],
  onCommit(object) {
    if ((object.effective("server")[0] ?? '') === '') return "Attribute 'server' MUST be set."; if ((object.effective("user")[0] ?? '') === '') return "Attribute 'user' MUST be set."; if ((object.effective("ldap-server")[0] ?? '') === '') return "Attribute 'ldap-server' MUST be set.";
    return undefined;
  },
};

export const USER_POP3_GEN: FortiTableSpec = {
  path: ["user", "pop3"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'authgrp',
  renderOrder: 498.115,
  help: "user pop3",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("server", "Server domain name or IP address."), quoted: true },
    count("port", "POP3 service port number.", 0, 65535, 0),
    choice("secure", "SSL connection.", [{ keyword: "none", description: "None." },{ keyword: "starttls", description: "Use StartTLS." },{ keyword: "pop3s", description: "Use POP3 over SSL." }], "starttls"),
    choice("ssl-min-proto-version", "Minimum supported protocol version for SSL/TLS connections (default is to follow system global setting).", [{ keyword: "default", description: "Follow system global setting." },{ keyword: "SSLv3", description: "SSLv3." },{ keyword: "TLSv1", description: "TLSv1." }], "default"),
  ],
  onCommit(object) {
    if ((object.effective("server")[0] ?? '') === '') return "Attribute 'server' MUST be set.";
    return undefined;
  },
};

export const USER_SECURITY_EXEMPT_LIST_GEN: FortiTableSpec = {
  path: ["user", "security-exempt-list"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'authgrp',
  renderOrder: 498.116,
  help: "user security-exempt-list",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("description", "Description."), quoted: true },
  ],
};

export const VPN_PPTP_GEN: FortiTableSpec = {
  path: ["vpn", "pptp"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'vpngrp',
  renderOrder: 498.117,
  help: "vpn pptp",
  attributes: [
    enable("status", "Enable/disable FortiGate as a PPTP gateway."),
    { ...choice("ip-mode", "IP assignment mode for PPTP client.", [{ keyword: "range", description: "PPTP client IP from manual config (range from sip to eip)." }, { keyword: "usrgrp", description: "PPTP client IP from user-group defined server." }], "range"), availableWhen: statusIsEnabled },
    { ...address("eip", "End IP.", "0.0.0.0"), availableWhen: statusIsEnabled },
    { ...address("sip", "Start IP.", "0.0.0.0"), availableWhen: statusIsEnabled },
    { ...reference("usrgrp", "User group.", ["user group"]), datasourceReference: true, availableWhen: statusIsEnabled },
  ],
  onCommit(object) {
    if ((object.effective("status")[0] ?? '') === '') return "Attribute 'status' MUST be set.";
    return undefined;
  },
};

export const WEBFILTER_CONTENT_HEADER_GEN: FortiTableSpec = {
  path: ["webfilter", "content-header"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.118,
  help: "webfilter content-header",
  attributes: [
    { name: "id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    { ...text("name", "Name of table."), quoted: true },
    { ...text("comment", "Optional comments."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("name")[0] ?? '') === '') return "Attribute 'name' MUST be set.";
    return undefined;
  },
};

export const WEBFILTER_FTGD_LOCAL_RATING_GEN: FortiTableSpec = {
  path: ["webfilter", "ftgd-local-rating"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.119,
  help: "webfilter ftgd-local-rating",
  attributes: [
    { ...word("url", 'Key.'), readOnly: true },
    enable("status", "Enable/disable local rating.", true),
    { ...text("comment", "Comment."), quoted: true },
    { ...text("rating", "Local rating."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("rating")[0] ?? '') === '') return "Attribute 'rating' MUST be set.";
    return undefined;
  },
};

export const WEBFILTER_IPS_URLFILTER_CACHE_SETTING_GEN: FortiTableSpec = {
  path: ["webfilter", "ips-urlfilter-cache-setting"],
  kind: 'object',
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.120,
  help: "webfilter ips-urlfilter-cache-setting",
  attributes: [
    count("dns-retry-interval", "Retry interval. Refresh DNS faster than TTL to capture multiple IPs for hosts. 0 means use DNS server's TTL only.", 0, 2147483, 0),
    count("extended-ttl", "Extend time to live beyond reported by DNS. Use of 0 means use DNS server's TTL.", 0, 2147483, 0),
  ],
};

export const WEBFILTER_OVERRIDE_GEN: FortiTableSpec = {
  path: ["webfilter", "override"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.121,
  help: "webfilter override",
  attributes: [
    { name: "id", help: 'Key.', quoted: false, readOnly: true, parts: [{ name: "id", type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    enable("status", "Enable/disable override rule."),
    choice("scope", "Override either the specific user, user group, IPv4 address, or IPv6 address.", [{ keyword: "user", description: "Override the specified user." },{ keyword: "user-group", description: "Override the specified user group." },{ keyword: "ip", description: "Override the specified IP address." },{ keyword: "ip6", description: "Override the specified IPv6 address." }], "user"),
    { ...text("user", "Name of the user which the override applies."), quoted: true },
    { ...text("old-profile", "Name of the web filter profile which the override applies."), quoted: true },
    { ...text("new-profile", "Name of the new web filter profile used by the override."), quoted: true },
    { ...text("expires", "Override expiration date and time, from 5 minutes to 365 from now (format: yyyy/mm/dd hh:mm:ss)."), quoted: true, defaultValue: ["2026/12/08 15:50:39"] },
    { ...text("initiator", "Initiating user of override (read-only setting)."), quoted: true, defaultValue: ["admin"] },
  ],
  onCommit(object) {
    if ((object.effective("user")[0] ?? '') === '') return "Attribute 'user' MUST be set."; if ((object.effective("old-profile")[0] ?? '') === '') return "Attribute 'old-profile' MUST be set."; if ((object.effective("new-profile")[0] ?? '') === '') return "Attribute 'new-profile' MUST be set."; if ((object.effective("expires")[0] ?? '') === '') return "Attribute 'expires' MUST be set.";
    return undefined;
  },
};

export const ANTIVIRUS_EXEMPT_LIST_GEN: FortiTableSpec = {
  path: ["antivirus", "exempt-list"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'utmgrp',
  renderOrder: 498.122,
  help: "antivirus exempt-list",
  attributes: [
    { ...word("name", 'Key.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    choice("hash-type", "Hash type.", [{ keyword: "md5", description: "MD5 hash value (32 characters in length)." },{ keyword: "sha1", description: "SHA1 hash value (40 characters in length)." },{ keyword: "sha256", description: "SHA256 hash value (64 characters in length)." }], "sha1"),
    { ...text("hash", "Hash value to be matched."), quoted: true },
    enable("status", "Enable/disable table entry.", true),
  ],
  onCommit(object) {
    if ((object.effective("hash")[0] ?? '') === '') return "Attribute 'hash' MUST be set.";
    return undefined;
  },
};

export const ABSENT_BRANCH_SPECS: readonly FortiTableSpec[] = [SYSTEM_ACME_GEN, SYSTEM_ALIAS_GEN, SYSTEM_AUTO_SCRIPT_GEN, SYSTEM_CSF_GEN, SYSTEM_DEVICE_UPGRADE_GEN, SYSTEM_EVPN_GEN, SYSTEM_FEDERATED_UPGRADE_GEN, SYSTEM_FORTISANDBOX_GEN, SYSTEM_GENEVE_GEN, SYSTEM_IPS_GEN, SYSTEM_IPSEC_AGGREGATE_GEN, SYSTEM_MOBILE_TUNNEL_GEN, SYSTEM_OBJECT_TAGGING_GEN, SYSTEM_PPPOE_INTERFACE_GEN, SYSTEM_RESOURCE_LIMITS_GEN, SYSTEM_SDN_PROXY_GEN, SYSTEM_SMS_SERVER_GEN, SYSTEM_SSO_ADMIN_GEN, SYSTEM_STANDALONE_CLUSTER_GEN, SYSTEM_VDOM_EXCEPTION_GEN, SYSTEM_WCCP_GEN, ROUTER_BFD6_GEN, ROUTER_MULTICAST6_GEN, ROUTER_RIPNG_GEN, FIREWALL_ACCESS_PROXY6_GEN, FIREWALL_DNSTRANSLATION_GEN, FIREWALL_INTERFACE_POLICY6_GEN, FIREWALL_INTERNET_SERVICE_CUSTOM_GROUP_GEN, FIREWALL_MULTICAST_ADDRESS6_GEN, FIREWALL_ON_DEMAND_SNIFFER_GEN, FIREWALL_SSL_SERVER_GEN, LOG_GUI_DISPLAY_GEN, USER_EXCHANGE_GEN, USER_KRB_KEYTAB_GEN, USER_QUARANTINE_GEN, VPN_KMIP_SERVER_GEN, VPN_QKD_GEN, WEBFILTER_FORTIGUARD_GEN, WEBFILTER_FTGD_LOCAL_RISK_GEN, WEBFILTER_IPS_URLFILTER_SETTING_GEN, ANTIVIRUS_QUARANTINE_GEN, APPLICATION_CUSTOM_GEN, SYSTEM_AFFINITY_INTERRUPT_GEN, SYSTEM_AUTO_INSTALL_GEN, SYSTEM_AUTOMATION_CONDITION_GEN, SYSTEM_CUSTOM_LANGUAGE_GEN, SYSTEM_DNS64_GEN, SYSTEM_EXTERNAL_RESOURCE_GEN, SYSTEM_FSSO_POLLING_GEN, SYSTEM_IPAM_GEN, SYSTEM_IPV6_TUNNEL_GEN, SYSTEM_ND_PROXY_GEN, SYSTEM_PASSWORD_POLICY_GUEST_ADMIN_GEN, SYSTEM_PROBE_RESPONSE_GEN, SYSTEM_SAML_GEN, SYSTEM_SDN_VPN_GEN, SYSTEM_SSO_FORTICLOUD_ADMIN_GEN, SYSTEM_STORAGE_GEN, SYSTEM_VIRTUAL_WIRE_PAIR_GEN, ROUTER_ACCESS_LIST6_GEN, ROUTER_EXTCOMMUNITY_LIST_GEN, ROUTER_POLICY6_GEN, ROUTER_SETTING_GEN, FIREWALL_ADDRESS6_TEMPLATE_GEN, FIREWALL_GLOBAL_GEN, FIREWALL_MULTICAST_POLICY6_GEN, FIREWALL_PROFILE_GROUP_GEN, FIREWALL_PROXY_ADDRGRP_GEN, FIREWALL_VIPGRP6_GEN, USER_CERTIFICATE_GEN, USER_EXTERNAL_IDENTITY_PROVIDER_GEN, USER_NAC_POLICY_GEN, USER_SCIM_GEN, VPN_L2TP_GEN, WEBFILTER_CONTENT_GEN, WEBFILTER_FTGD_LOCAL_CAT_GEN, WEBFILTER_FTGD_RISK_LEVEL_GEN, WEBFILTER_IPS_URLFILTER_SETTING6_GEN, ANTIVIRUS_SETTINGS_GEN, IPS_SETTINGS_GEN, APPLICATION_GROUP_GEN, SYSTEM_AFFINITY_PACKET_REDISTRIBUTION_GEN, SYSTEM_AUTO_SCALE_GEN, SYSTEM_AUTOMATION_DESTINATION_GEN, SYSTEM_DDNS_GEN, SYSTEM_DSCP_BASED_PRIORITY_GEN, SYSTEM_FABRIC_VPN_GEN, SYSTEM_FORTINDR_GEN, SYSTEM_FTM_PUSH_GEN, SYSTEM_HEALTH_CHECK_FORTIGUARD_GEN, SYSTEM_IPIP_TUNNEL_GEN, SYSTEM_NETWORK_VISIBILITY_GEN, SYSTEM_PCP_SERVER_GEN, SYSTEM_REPLACEMSG_IMAGE_GEN, SYSTEM_SDN_CONNECTOR_GEN, SYSTEM_SIT_TUNNEL_GEN, SYSTEM_SSO_FORTIGATE_CLOUD_ADMIN_GEN, SYSTEM_TOS_BASED_PRIORITY_GEN, SYSTEM_VNE_INTERFACE_GEN, ROUTER_AUTH_PATH_GEN, ROUTER_MULTICAST_FLOW_GEN, ROUTER_PREFIX_LIST6_GEN, FIREWALL_ACCESS_PROXY_SSH_CLIENT_CERT_GEN, FIREWALL_DECRYPTED_TRAFFIC_MIRROR_GEN, FIREWALL_IDENTITY_BASED_ROUTE_GEN, FIREWALL_INTERNET_SERVICE_APPEND_GEN, FIREWALL_INTERNET_SERVICE_GROUP_GEN, FIREWALL_IPV6_EH_FILTER_GEN, FIREWALL_NETWORK_SERVICE_DYNAMIC_GEN, FIREWALL_SHAPING_PROFILE_GEN, FIREWALL_TTL_POLICY_GEN, LOG_CUSTOM_FIELD_GEN, USER_DOMAIN_CONTROLLER_GEN, USER_FSSO_POLLING_GEN, USER_POP3_GEN, USER_SECURITY_EXEMPT_LIST_GEN, VPN_PPTP_GEN, WEBFILTER_CONTENT_HEADER_GEN, WEBFILTER_FTGD_LOCAL_RATING_GEN, WEBFILTER_IPS_URLFILTER_CACHE_SETTING_GEN, WEBFILTER_OVERRIDE_GEN, ANTIVIRUS_EXEMPT_LIST_GEN];
