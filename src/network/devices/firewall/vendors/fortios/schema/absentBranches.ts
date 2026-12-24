import { base64ToBytes } from '@/crypto/encoding';
import { isValidIPv4, isValidSubnetMask, networkAddress } from '../../../../../core/ip';
import { address, addressMask, choice, count, enable, refList, reference, text, word, type FortiAttributeSpec, type FortiObjectView, type FortiRejection, type FortiTableSpec } from './types';
import { invalidUnsignedInteger, sourceAddressOnInterface, interfaceWithoutAddress, invalidEmailAddress, invalidHexByte, invalidBase64Data, invalidAddr6Prefix, invalidIpv6Address, unsupportedMacAddress, nodeCheckedAddress, invalidGatewayAddress, invalidIpMaskPair, invalidIpv6Prefix, invalidSignatureHoldTime, signatureHoldHours, invalidUuid, invalidVlanFilter, nonMulticastGroup } from './rejections';
import { PREDEFINED_ENTRY_SETTINGS } from './predefinedValues';
import { RIP_REDISTRIBUTE } from './routerDynamic';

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

const sandboxSourceAddress: FortiAttributeSpec['rejects'] = (value, object, environment) => {
  const refusal = sourceAddressOnInterface()(value, object, environment);
  if (refusal === null || (object?.effective('server')[0] ?? '') === '') return refusal;
  const [first, ...others] = refusal.lines;
  return { ...refusal, lines: [first, 'Source IP must be in the same address family (IPv4 or IPv6) as the FortiSandbox (server currently is set to IPv4).', ...others] };
};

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
    { ...text("server", "Server address of FortiSandbox."), quoted: false, namesHost: true , availableWhen: sandboxOn },
    { ...text("source-ip", "Source IP address for communications to FortiSandbox."), quoted: false, rejects: sandboxSourceAddress , availableWhen: sandboxOn },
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
  fullShowsEmpty: true,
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
    count("dstport", "GENEVE destination port (1 - 65535, default = 6081).", 1, 65535, 6081),
    address("remote-ip", "IPv4 address of the GENEVE interface on the device at the remote end of the GENEVE.", "0.0.0.0"),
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
    { ...text("password", "Enter the password."), quoted: true, secret: true, defaultValue: [''] },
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

function cacheServerNetworks(values: readonly string[]): readonly string[] | FortiRejection {
  const pairs = values.length > 0 && values.length % 2 === 0 && values.every((value, index) => (index % 2 === 0 ? isValidIPv4(value) : isValidSubnetMask(value)));
  if (!pairs) return { lines: ['must use [ip mask] pairs'], code: 3, bare: true };
  return values.map((value, index) => (index % 2 === 0 ? networkAddress(value, values[index + 1]) : value));
}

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
    { name: "server-list", help: "IP addresses and netmasks for up to four cache servers.", quoted: false, parts: [{ name: "server-list", type: 'IP_ADDR', description: "IPv4 address." }, { name: "server-list-mask", type: 'SUBNET_MASK', description: "Subnet mask." }], unsetWhenEmpty: true, readsValues: cacheServerNetworks },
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
  children: [
    { ...RIP_REDISTRIBUTE, path: ["redistribute"], scope: 'both', renderOrder: 498.0231 },
    {
      path: ["interface"], kind: 'table', keyType: 'name', ordered: false, scope: 'both', accessGroup: 'netgrp', renderOrder: 498.0232,
      help: "RIPng interface configuration.",
      attributes: [{ ...word("name", "Interface name."), readOnly: true }],
    },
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
    { ...text("password", "Password for the specified username."), quoted: true, secret: true, defaultValue: [''] },
    { name: "ip", help: "Server IPv4 address.", quoted: false, parts: [{ name: "ip", type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'] },
    choice("connect-protocol", "Connection protocol used to connect to MS Exchange service.", [{ keyword: "rpc-over-tcp", description: "Connect using RPC-over-TCP. Use for MS Exchange 2010 and earlier versions. Supported in MS Exchange 2013." },{ keyword: "rpc-over-http", description: "Connect using RPC-over-HTTP. Use for MS Exchange 2016 and later versions. Supported in MS Exchange 2013." },{ keyword: "rpc-over-https", description: "Connect using RPC-over-HTTPS. Use for MS Exchange 2016 and later versions. Supported in MS Exchange 2013." }], "rpc-over-https"),
    choice("auth-type", "Authentication security type used for the RPC protocol layer.", [{ keyword: "spnego", description: "Negotiate authentication." },{ keyword: "ntlm", description: "NTLM authentication." },{ keyword: "kerberos", description: "Kerberos authentication." }], "kerberos"),
    choice("auth-level", "Authentication security level used for the RPC protocol layer.", [{ keyword: "connect", description: "RPC authentication level 'connect'." },{ keyword: "packet", description: "RPC authentication level 'packet'." },{ keyword: "integrity", description: "RPC authentication level 'integrity'." },{ keyword: "privacy", description: "RPC authentication level 'privacy'." }], "privacy"),
    choice("http-auth-type", "Authentication security type used for the HTTP transport.", [{ keyword: "basic", description: "Basic HTTP authentication." },{ keyword: "ntlm", description: "NTLM HTTP authentication." }], "ntlm"),
    choice("ssl-min-proto-version", "Minimum SSL/TLS protocol version for HTTPS transport (default is to follow system global setting).", [{ keyword: "default", description: "Follow system global setting." },{ keyword: "SSLv3", description: "SSLv3." },{ keyword: "TLSv1", description: "TLSv1." }], "default"),
    enable("auto-discover-kdc", "Enable/disable automatic discovery of KDC IP addresses.", true),
  ],
  onCommit(object) {
    if ((object.effective("server-name")[0] ?? '') === '') return "Attribute 'server-name' MUST be set."; if ((object.effective("domain-name")[0] ?? '') === '') return "Attribute 'domain-name' MUST be set."; if ((object.effective("username")[0] ?? '') === '') return "Attribute 'username' MUST be set."; 
    return undefined;
  },
};

const KEYTAB_FORMAT_VERSION = 5;

const holdsKeytab = (encoded: string): boolean => {
  try {
    return base64ToBytes(encoded)[0] === KEYTAB_FORMAT_VERSION;
  } catch {
    return false;
  }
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
    { ...refList("ldap-server", "LDAP server name(s).", ['user ldap']), quoted: true, datasourceReference: true },
    { ...text("keytab", "Base64 coded keytab file containing a pre-shared key."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("principal")[0] ?? '') === '') return "Attribute 'principal' MUST be set."; if ((object.effective("keytab")[0] ?? '') === '') return "Attribute 'keytab' MUST be set."; if (!holdsKeytab(object.effective("keytab")[0] ?? '')) return 'object check operator error, -651, discard the setting';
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
    { ...text("password", "Password to use for connectivity to the KMIP server."), quoted: true, secret: true, defaultValue: [''] },
    choice("ssl-min-proto-version", "Minimum supported protocol version for SSL/TLS connections (default is to follow system global setting).", [{ keyword: "default", description: "Follow system global setting." },{ keyword: "SSLv3", description: "SSLv3." },{ keyword: "TLSv1", description: "TLSv1." }], "default"),
    enable("server-identity-check", "Enable/disable KMIP server identity check (verify server FQDN/IP address against the server certificate)."),
    choice("interface-select-method", "Specify how to select outgoing interface to reach server.", [{ keyword: "auto", description: "Set outgoing interface automatically." },{ keyword: "sdwan", description: "Set outgoing interface by SD-WAN or policy routing rules." },{ keyword: "specify", description: "Set outgoing interface manually." }], "auto"),
    count("vrf-select", "VRF ID used for connection to server.", 0, 511, 0),
    { ...text("source-ip", "FortiGate IP address to be used for communication with the KMIP server."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("username")[0] ?? '') === '') return "Attribute 'username' MUST be set."; 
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
  onCommit(object, context) {
    context.device.applyWebFilterOverrides({
      warningPort: Number(object.effective('ovrd-auth-port-warning')[0]),
      httpPort: Number(object.effective('ovrd-auth-port-http')[0]),
      httpsPort: Number(object.effective('ovrd-auth-port-https')[0]),
      secure: object.effective('warn-auth-https')[0] !== 'disable',
      closed: object.effective('close-ports')[0] === 'enable',
    });
  },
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

const LANGUAGE_FILES = ['en', 'fr', 'sp', 'pg', 'x-sjis', 'big5', 'GB2312', 'euc-kr'];

const unknownLanguageFile = (file: string): FortiRejection | null => (LANGUAGE_FILES.includes(file) ? null
  : { lines: ['Invalid file.', `node_check_object fail! for filename ${file}`], code: -651 });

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
    { ...text("filename", "Custom language file path."), quoted: true, rejects: unknownLanguageFile },
    { ...text("comments", "Comment."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("filename")[0] ?? '') === '') return "Invalid file.\nnode_check_object fail! for filename\nAttribute 'filename' MUST be set.";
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
    { ...text("dns64-prefix", "DNS64 prefix must be ::/96 (default = 64:ff9b::/96)."), quoted: false, rejects: invalidIpv6Prefix, defaultValue: ["64:ff9b::/96"] },
    enable("always-synthesize-aaaa-record", "Enable/disable AAAA record synthesis (default = enable).", true),
  ],
  onCommit(object, context) {
    const prefix = object.effective("dns64-prefix")[0] ?? '';
    if (prefix === '') return "Attribute 'dns64-prefix' MUST be set.";
    if (!prefix.endsWith('/96')) return 'DNS64 prefix must be ::/96\nobject set operator error, -89 discard the setting\n@end -89';
    context.device.applyDns64(object.effective('status')[0] !== 'enable' ? undefined
      : { prefix, alwaysSynthesize: object.effective('always-synthesize-aaaa-record')[0] !== 'disable' });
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
    { ...text("password", "HTTP basic authentication password."), quoted: true, secret: true, defaultValue: [''] },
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
    { ...text("source", "Local IPv6 address of the tunnel."), quoted: false, defaultValue: ["::"] },
    { ...text("destination", "Remote IPv6 address of the tunnel."), quoted: false, defaultValue: ["::"] },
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
    { ...text("psksecret", "Pre-shared secret for PSK authentication. Auto-generated if not specified"), quoted: true, secret: true, defaultValue: [''] },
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
  onCommit(object, context) {
    context.device.setBanPersistency(object.effective('banned-ip-persistency')[0] ?? 'disabled');
  },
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
  onCommit(object, context) {
    if ((object.effective("member")[0] ?? '') === '') return "Attribute 'member' MUST be set.";
    context.objects.removeAddressGroup(object.key);
    context.objects.addAddressGroup(object.key, object.effective("member"), object.effective("comments")[0] || undefined);
    return undefined;
  },
  onDelete(key, context) {
    context.objects.removeAddressGroup(key);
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
    { ...reference("switch-fortilink", "FortiLink interface for which this NAC policy belongs to.", ["system interface"], "fortilink"), datasourceReference: true },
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
    { ...text("secret", "Secret for token verification or base authentication."), quoted: true, secret: true, defaultValue: [''] },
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
    { name: "application", help: "Application ID list.", quoted: false, multiValue: true, parts: [{ name: "id", type: "INT", description: "Application IDs.", range: [0, 4294967295] }], defaultValue: [], omittedWhenEmpty: true, rejects: invalidUnsignedInteger },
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
    { ...multiChoice("ddns-server", "Select a DDNS service provider.", [["dyndns.org", "members.dyndns.org and dnsalias.com"],["dyns.net", "www.dyns.net"],["tzo.com", "rh.tzo.com"],["vavic.com", "Peanut Hull"],["dipdns.net", "dipdnsserver.dipdns.com"],["now.net.cn", "ip.todayisp.com"],["dhs.org", "members.dhs.org"],["easydns.com", "members.easydns.com"],["genericDDNS", "Generic DDNS based on RFC2136."],["FortiGuardDDNS", "FortiGuard DDNS service."],["noip.com", "dynupdate.no-ip.com"]], []), unsetWhenEmpty: true },
    { ...choice("addr-type", "Address type of interface address in DDNS update.", [{ keyword: "ipv4", description: "Use IPv4 address of the interface." }, { keyword: "ipv6", description: "Use IPv6 address of the interface." }], "ipv4"), availableWhen: ddnsGeneric },
    { ...choice("server-type", "Address type of the DDNS server.", [{ keyword: "ipv4", description: "Use IPv4 addressing." }, { keyword: "ipv6", description: "Use IPv6 addressing." }], "ipv4"), availableWhen: ddnsGeneric },
    { ...text("ddns-server-addr", "Generic DDNS server IP/FQDN list."), quoted: true, multiValue: true, defaultValue: [], availableWhen: ddnsGeneric },
    { ...text("ddns-domain", "Your fully qualified domain name. For example, yourname.ddns.com."), quoted: true },
    { ...text("ddns-username", "DDNS user name."), quoted: true, availableWhen: ddnsNamed },
    { ...text("ddns-password", "DDNS password."), quoted: true, availableWhen: ddnsNamed, secret: true, defaultValue: [''] },
    { ...count("update-interval", "DDNS update interval (60 - 2592000 sec, 0 means default).", 0, 2592000, 0), rejects: value => (/^\d+$/.test(value) && (Number(value) === 0 || (Number(value) >= 60 && Number(value) <= 2592000)) ? null : { lines: [`The update-interval value ${value} must be in the range of 60-2592000 or =0.`], code: -61 }) },
    { ...enable("clear-text", "Enable/disable use of clear text connections."), availableWhen: ddnsNamed },
    { ...reference("ssl-certificate", "Name of local certificate for SSL connections.", ["vpn certificate local"]), datasourceReference: true, availableWhen: ddnsNamed, defaultValue: ["Fortinet_Factory"] },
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
    { ...text("image-base64", "Image data."), quoted: true, showDefault: true, rejects: invalidBase64Data },
  ],
  onCommit(object) {
    if ((object.effective("image-base64")[0] ?? '') === '' && !(object.key in (PREDEFINED_ENTRY_SETTINGS['system replacemsg-image'] ?? {}))) return "Error: No image data!\nobject set operator error, -56 discard the setting";
    return undefined;
  },
};

const usesAzure = (object: FortiObjectView): boolean => object.effective('type')[0] === 'azure';
const usesAwsKeys = (object: FortiObjectView): boolean => !usesAzure(object);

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
    { ...text("access-key", "AWS / ACS access key ID."), quoted: true, availableWhen: usesAwsKeys },
    { ...text("secret-key", "AWS / ACS secret access key."), quoted: true, secret: true, defaultValue: [''], availableWhen: usesAwsKeys },
    { ...text("region", "AWS / ACS region name."), quoted: true, availableWhen: usesAwsKeys },
    { ...text("vpc-id", "AWS VPC ID."), quoted: true, availableWhen: usesAwsKeys },
    { ...enable("alt-resource-ip", "Enable/disable AWS alternative resource IP."), availableWhen: usesAwsKeys },
    { ...text("tenant-id", "Tenant ID (directory ID)."), quoted: true, availableWhen: usesAzure },
    { ...text("client-id", "Azure client ID (application ID)."), quoted: true, availableWhen: usesAzure },
    { ...text("client-secret", "Azure client secret (application key)."), quoted: true, secret: true, defaultValue: [''], availableWhen: usesAzure },
    { ...text("subscription-id", "Azure subscription ID."), quoted: true, availableWhen: usesAzure },
    { ...text("resource-group", "Azure resource group."), quoted: true, availableWhen: usesAzure },
    { ...choice("azure-region", "Azure server region.", [{ keyword: "global", description: "Global Azure Server." },{ keyword: "china", description: "China Azure Server." },{ keyword: "germany", description: "Germany Azure Server." },{ keyword: "usgov", description: "US Government Azure Server." },{ keyword: "local", description: "Azure Stack Local Server." }], "global"), availableWhen: usesAzure },
    { ...count("update-interval", "Dynamic object update interval (30 - 3600 sec, default = 60, 0 = disabled).", 0, 3600, 60), rejects: value => { const seconds = Number(value); return seconds > 0 && seconds < 30 ? { lines: ["The update interval should be 0 or from 30 to 3600 seconds", `node_check_object fail! for update-interval ${value}`], code: -651 } : null; } },
  ],
  children: [{
    path: ["external-account-list"], getAfter: 'alt-resource-ip', kind: 'table', keyType: 'name', ordered: false, scope: 'both', accessGroup: 'sysgrp', renderOrder: 498.0951,
    availableWhen: object => object.effective("type")[0] === 'aws',
    help: "Configure AWS external account list.",
    attributes: [
      { ...word("role-arn", "AWS role ARN to assume."), readOnly: true },
      { ...text("external-id", "AWS external ID."), quoted: true },
      { ...text("region-list", "AWS region name list."), quoted: true, multiValue: true, defaultValue: [] },
    ],
  }, {
    path: ["nic"], getAfter: 'azure-region', kind: 'table', keyType: 'name', ordered: false, scope: 'both', accessGroup: 'sysgrp', renderOrder: 498.0952,
    availableWhen: usesAzure,
    help: "Configure Azure network interface.",
    attributes: [{ ...word("name", "Network interface name."), readOnly: true }, { ...text("peer-nic", "Peer network interface name."), quoted: true }],
    children: [{
      path: ["ip"], kind: 'table', keyType: 'name', ordered: false, scope: 'both', accessGroup: 'sysgrp', renderOrder: 498.09521,
      help: "Configure IP configuration.",
      attributes: [
        { ...word("name", "IP configuration name."), readOnly: true },
        { ...text("private-ip", "Private IP address."), quoted: true },
        { ...text("public-ip", "Public IP name."), quoted: true },
        { ...text("resource-group", "Resource group of Azure public IP."), quoted: true },
      ],
    }],
  }, {
    path: ["route-table"], getAfter: 'nic', kind: 'table', keyType: 'name', ordered: false, scope: 'both', accessGroup: 'sysgrp', renderOrder: 498.0953,
    availableWhen: usesAzure,
    help: "Configure Azure route table.",
    attributes: [
      { ...word("name", "Route table name."), readOnly: true },
      { ...text("subscription-id", "Subscription ID of Azure route table."), quoted: true },
      { ...text("resource-group", "Resource group of Azure route table."), quoted: true },
    ],
    children: [{
      path: ["route"], kind: 'table', keyType: 'name', ordered: false, scope: 'both', accessGroup: 'sysgrp', renderOrder: 498.09531,
      help: "Configure Azure route.",
      attributes: [{ ...word("name", "Route name."), readOnly: true }, { ...text("next-hop", "Next hop address."), quoted: true }],
    }],
  }],
  onCommit(object) {
    const missing = (name: string): boolean => (object.effective(name)[0] ?? '') === '';
    if (object.effective("type")[0] === 'azure') {
      const absent = ([['tenant-id', 'tenant ID'], ['client-id', 'client ID'], ['client-secret', 'client secret']] as const).filter(([name]) => missing(name));
      if (absent.length > 0) return [...absent.map(([, label]) => `Invalid or missing ${label} in configuration.`), 'object check operator error, -204, discard the setting'].join('\n');
      return undefined;
    }
    return missing('access-key') ? "Attribute 'access-key' MUST be set." : undefined;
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
    { ...text("source", "Source IP address of the tunnel."), quoted: false, defaultValue: ["0.0.0.0"], rejects: invalidGatewayAddress("source") },
    { ...text("destination", "Destination IP address of the tunnel."), quoted: false, defaultValue: ["0.0.0.0"], rejects: invalidGatewayAddress("destination") },
    { ...text("ip6", "IPv6 address of the tunnel."), quoted: false, defaultValue: ["::/0"], rejects: invalidIpv6Prefix },
    { ...reference("interface", "Interface name.", ["system interface"], ""), datasourceReference: true },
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
    { ...text("bmr-hostname", "BMR hostname."), quoted: true, secret: true, defaultValue: [''] },
    enable("auto-asic-offload", "Enable/disable tunnel ASIC offloading.", true),
    choice("mode", "VNE tunnel mode.", [{ keyword: "map-e", description: "Map-e mode." },{ keyword: "fixed-ip", description: "Fixed-ip mode." },{ keyword: "ds-lite", description: "DS-Lite mode." }], "map-e"),
  ],
  onCommit(object) {
    if ((object.effective("interface")[0] ?? '') === '') return "Attribute 'interface' MUST be set."; if ((object.effective("ssl-certificate")[0] ?? '') === '') return "Attribute 'ssl-certificate' MUST be set."; if ((object.effective("auto-asic-offload")[0] ?? '') === '') return "Attribute 'auto-asic-offload' MUST be set."; if ((object.effective("mode")[0] ?? '') === '') return "Attribute 'mode' MUST be set.";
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
    { ...text("password", "Password required to log into this Active Directory server."), quoted: true, secret: true, defaultValue: [''] },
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
