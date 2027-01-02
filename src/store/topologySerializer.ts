/**
 * Topology Serializer - JSON export/import for network topologies
 *
 * Captures the real configurable state of every device so that an
 * exported topology round-trips to the same simulator state on
 * import. The set is widened as new state surfaces become important:
 *
 *   - Per-interface: IP/mask, admin up/down, description, secondary IPs
 *   - Per-interface: the NIC's MAC, and the physical layer (MTU, speed,
 *                    duplex, auto-negotiation, bandwidth, delay)
 *   - Per-cable:     admin state, injected loss/corruption/latency
 *   - Per-host:      netfilter rules (via `iptables-save`), the systemd
 *                    units' enable/active state, and the Oracle database
 *                    (accounts + a Data Pump dump)
 *   - Per-host:      default gateway, static routes, static ARP entries,
 *                    every Linux OR Windows file that differs from a
 *                    freshly built machine of the same type, and every
 *                    file it no longer has
 *   - Per-Windows-host: the local SAM, the registry (as a diff against a
 *                    pristine hive of the same edition, deletions
 *                    included), and every service whose configuration or
 *                    state is no longer the factory one
 *   - Per-switch:    VLAN database, switchport mode + VLAN assignment
 *   - Per-router/switch: the full vendor running-config/NVRAM text,
 *                    re-applied on import via a real CLI replay
 *                    (`replayVendorConfig`) — this is what carries
 *                    ACL/NAT/OSPF/BGP/trunk-allowed-lists/port-security/etc.
 *                    across the round-trip, not just the narrow fields above.
 */

import { ETC_RESOLV_CONF } from '@/network/devices/linux/net/ResolvConfPaths';
import { belongsTo } from '@/network/devices/deviceFamilies';
import { ciscoConfigReplayLines } from '@/network/devices/shells/cisco/ciscoConfigReplay';
import { EXT4_EXTENTS_FL } from '@/network/devices/linux/fs/Ext4InodeFlags';
import { MESSAGES } from '@/i18n/messages';
import type { EndHost, Router, Switch, SwitchportMode } from '@/network';
import { Logger } from '@/network/core/Logger';
import {
  IPAddress, IPv6Address, MACAddress, resetWireCounters, SubnetMask, type ConnectionType, type DeviceType, type PortDuplex,
} from '@/network/core/types';
import { isDevicePlatformLoaded } from '@/network/devices/deviceBuilders';
import { factoryUnitsOf, withUnitsLeftToTheRestoredDisk } from '@/network/devices/linux/systemd/RestoredBoot';
import { createDevice, reserveDeviceName, resetDeviceCounters } from '@/network/devices/deviceFactoryCore';
import { hasDevicePlatform, loadDevicePlatforms } from '@/network/devices/platformLoaders';
import type { Equipment } from '@/network/equipment/Equipment';
import { Cable } from '@/network/hardware/Cable';
import { Port } from '@/network/hardware/Port';
import type { NetemSpec } from '@/network/hardware/Netem';
import type { LinuxMachine } from '@/network/devices/LinuxMachine';
import type { WindowsPC } from '@/network/devices/WindowsPC';
import type { WindowsFileSystem } from '@/network/devices/windows/WindowsFileSystem';
import type { VpnPhonebookSnapshot } from '@/network/devices/windows/vpnPhonebook';
import type { ScheduledTaskSnapshot } from '@/network/devices/windows/ScheduledTaskSnapshot';
import type { WindowsUser, WindowsGroup } from '@/network/devices/windows/WindowsUserManager';
import type { RegistrySecurity } from '@/network/devices/windows/RegistryAccess';
import { parseRegistryAddress, type PSRegistryProvider, type RegistryAddress, type RegistryValueType } from '@/network/devices/windows/PSRegistryProvider';
import type { WindowsService } from '@/network/devices/windows/WindowsServiceManager';
import { loadedOraclePlatform, loadOraclePlatform, oraclePlatform } from '@/adapters/oracle/OraclePlatform';
import type { OracleControlFileState, OracleIdentityState, OracleTopologyState } from '@/terminal/commands/database';
import { VirtualFileSystem, type INode } from '@/network/devices/linux/VirtualFileSystem';
import { equalBytes, fileTextByteLength, fileTextToBytes } from '@/crypto/encoding/index';
import { exactJson, inflatedBytes, inflatedText, packedTextIn, unpackedJson, withTextsUnpackedAhead } from './packedJson';
import { afterNextPaint } from '@/lib/afterNextPaint';
import { saveAtOnce, SavingAside, type Save } from './saving';
import type { ContentToSave, SavedContent } from './savedContent';
import { bytesWithoutNulRuns, withNulRuns, withoutNulRuns } from '@/network/core/nulRuns';
import type { SavedShadowCopies } from '@/network/devices/windows/backup/ShadowCopyStore';
import { awaitSavedLogs, captureDeviceLogs, goOnFromSavedLogs, restoreDeviceLogs } from './savedLogs';
import {
  captureHardLinks, captureInodeTable, extendedAttributesOf, factoryTimesOf, restoreExtendedAttributes, restoreHardLinks, restoreInodeTable,
  sameExtendedAttributes, type InodeAt, type SavedExtendedAttributes, type SavedInode,
} from './linuxInodeState';
import { resumeSimulationClockAt, simulationDate, simulationNowMs, withSimulationClockHeldAt } from '@/network/core/SystemClock';
import { isContentDeferred, packedTextOf } from '@/network/core/DeferredContent';
import type { DHCPClientLease } from '@/network/dhcp/types';
import { followSavedAccountNumbers } from './linuxAccountNumbers';
import { bondOptionLines } from '@/network/devices/linux/net/LinuxBonding';
import { USERSPACE_READY_MS } from '@/network/devices/linux/power/BootImage';
import {
  OPENSSH_CAPABILITIES, OPENSSH_SERVER_CAPABILITY, installOpenSsh, openSshInstalled, removeOpenSsh,
} from '@/network/devices/windows/openSshCapabilities';
import { withOpenSshServerInImage } from '@/network/devices/windows/openSshServerImage';
import {
  type NetFirewallRuleEntry, firewallRuleKey,
} from '@/network/devices/windows/netFirewallRule';
import type { NetFirewallProfileRow } from '@/network/devices/windows/netFirewallProfile';
import { buildConnection, type Connection } from './networkStore';
import { rehearseDevice, withFactoryTwin, withUnlistedDevice } from './factoryTwin';
export { rehearseDevice };
import { downloadBlob } from '@/lib/download';
import { diffDirectory, promotionKind, type DirectoryPromotion } from '@/network/devices/windows/server/ad/DirectoryDelta';
import type { DirectoryDelta, DirectorySnapshot } from '@/network/devices/windows/server/ad/DirectoryStore';
import { resetForestRegistry, withIsolatedForestRegistry, type ForestFsmoRoles } from '@/network/devices/windows/server/ad/forest/Forest';
import { captureCiscoPki, pkiStateOf, restoreCiscoKeyPairs, restoreCiscoTrustpoints, restoreKeyPairs, restoreTrustpoints, type CiscoPkiState } from './ciscoPki';
import { captureHuaweiKeyPairs, restoreHuaweiKeyPairs } from './huaweiKeyPairs';
import { captureWindowsCertificates, restoreWindowsCertificates, type WindowsCertificateState } from './windowsCertificates';
import { captureWindowsSecurityPolicy, restoreWindowsSecurityPolicy, type WindowsSecurityPolicyState } from './windowsSecurityPolicy';
import type { EncryptedVolumeState } from '@/network/devices/windows/bitlocker/BitLockerVolumes';
import {
  captureWindowsFileSecurity, restoreWindowsDirectories, restoreWindowsFileSecurity, type WindowsFileSecurityState,
} from './windowsFileSecurity';
import type { WindowsDomainState } from '@/network/devices/windows/domain/DomainTypes';
import type { NtdsOption } from '@/network/devices/windows/WinRepadmin';
import type { ReplicationSignalState } from '@/network/devices/windows/server/ad/replication/observables';
import {
  captureWindowsServerRoles, restoreWindowsServerRoles, type WindowsServerRolesState,
} from './windowsServerRoles';
import type { WindowsServer } from '@/network/devices/WindowsServer';

/** Surfaced by Save/Export UI (rapport 09, item #55) so the user knows
 *  this before it happens, not after. Kept in sync with the capture
 *  list in the header comment above: anything not listed there. */
const UNSET_IPV4 = '0.0.0.0';
const MAX_NESTED_VIEWS = 4;

export const TOPOLOGY_SAVE_CAVEATS = MESSAGES.en['topology.saveCaveats'];

// ── Export schema ──

interface TopologyRouteExport {
  network: string;
  mask: string;
  nextHop: string;
  metric?: number;
}

interface TopologySecondaryIpExport {
  ipAddress: string;
  subnetMask: string;
}

interface TopologyInterfaceExport {
  name: string;
  /**
   * The NIC's burned-in address.
   *
   * Without it every import re-draws MACs from the generator, so a saved
   * static ARP entry, a sticky port-security address or a DHCP
   * reservation ends up naming hardware that no longer exists — the file
   * and the machine it describes disagree the moment they are reloaded.
   */
  mac?: string;
  ipAddress?: string;
  subnetMask?: string;
  isUp?: boolean;
  description?: string;
  alias?: string;
  secondaryIPs?: TopologySecondaryIpExport[];
  // ── Physical layer. Emitted only when it differs from a fresh port, so
  // a plain topology file stays readable. A router recovers some of this
  // through its running-config replay; a Linux or Windows host has no
  // config text at all, so for those this is the only carrier.
  mtu?: number;
  speed?: number;
  duplex?: PortDuplex;
  autoNegotiation?: boolean;
  bandwidthKbps?: number;
  delayUs?: number;
}

interface TopologyStaticArpExport {
  ip: string;
  mac: string;
  iface: string;
}

interface TopologyFileExport extends SavedContent {
  path: string;
  mtime?: number;
  uid?: number;
  gid?: number;
  mode?: number;
  attributes?: number;
  size?: number;
  acl?: SavedExtendedAttributes['acl'];
  defaultAcl?: SavedExtendedAttributes['defaultAcl'];
  capabilities?: SavedExtendedAttributes['capabilities'];
}

interface TopologyDirectoryExport {
  path: string;
  uid: number;
  gid: number;
  mode: number;
  attributes?: number;
  acl?: SavedExtendedAttributes['acl'];
  defaultAcl?: SavedExtendedAttributes['defaultAcl'];
}

interface TopologySymlinkExport {
  path: string;
  target: string;
  uid: number;
  gid: number;
}

interface TopologyVlanExport {
  id: number;
  name: string;
}

interface TopologySwitchportExport {
  name: string;
  mode?: SwitchportMode;
  accessVlan?: number;
  trunkNativeVlan?: number;
}

/**
 * A systemd unit's enablement and activation.
 *
 * Unlike the registry, this is NOT a diff, and the reason is the size of
 * what is being described: a machine has a dozen or so units, so the
 * whole table is readable in the file and needs no baseline to interpret
 * — where a registry dump would have been hundreds of seeded values deep.
 * The restore applies only what actually differs on the reopened machine.
 */
interface TopologyLinuxServiceExport {
  name: string;
  enabled: 'enabled' | 'disabled' | 'static' | 'masked';
  active: boolean;
}

interface TopologyLinuxBondExport {
  name: string;
  options: string[];
  slaves: string[];
}

interface TopologyWindowsTeamExport {
  name: string;
  teamingMode: string;
  loadBalancingAlgorithm: string;
  lacpTimer: string;
  members: { name: string; adminMode: string }[];
  teamNics: { name: string; vlanId: number | null; primary: boolean }[];
}

/**
 * A registry diff.
 *
 * Deletions are carried explicitly, and they are the reason this is a
 * diff rather than a dump of what exists: half of what a lab does to the
 * registry is REMOVE a seeded value or key ("disable this by deleting
 * its policy"), and a capture that only listed what was present would
 * bring every one of them back on the next load — the machine would
 * silently undo the exercise.
 */
interface TopologyRegistryExport {
  /** Keys the operator created, including the ones holding no value. */
  keys?: string[];
  /** Values added or changed, `{ path, name, value }`. */
  values?: { path: string; name: string; value: string | number; type?: RegistryValueType }[];
  security?: ({ path: string } & RegistrySecurity)[];
  users?: Record<string, TopologyRegistryExport>;
  /** Seeded values the operator deleted. */
  removedValues?: { path: string; name: string }[];
  /** Seeded keys the operator deleted (the whole subtree with them). */
  removedKeys?: string[];
}

/**
 * A service that is no longer what the image shipped.
 *
 * `created` is present only for a service `sc create`/`New-Service`
 * added, and carries what those commands themselves require; the other
 * fields are the ones `sc config` can change, each present only when it
 * differs from the factory service of the same name.
 */
interface TopologyFirewallExport {
  rules: NetFirewallRuleEntry[];
  removed: string[];
  profiles?: NetFirewallProfileRow[];
  networkCategories?: Array<[number, string]>;
}

interface TopologyWindowsServiceExport {
  name: string;
  logonSecret?: string;
  created?: {
    binaryPath: string;
    displayName?: string;
    description?: string;
    account?: string;
    dependencies?: string[];
    imageShipped?: boolean;
  };
  binaryPath?: string;
  state?: WindowsService['state'];
  startType?: WindowsService['startType'];
  displayName?: string;
  description?: string;
  account?: string;
  dependencies?: string[];
}

interface TopologyIpv6Export {
  addresses?: { iface: string; address: string; prefixLength: number }[];
  gateway?: string;
  routes?: { prefix: string; prefixLength: number; nextHop?: string; iface: string; metric: number }[];
}

interface TopologyDeviceExport {
  id: string;
  type: DeviceType;
  name: string;
  hostname?: string;
  x: number;
  y: number;
  isPoweredOn: boolean;
  interfaces: TopologyInterfaceExport[];
  defaultGateway?: string;
  staticRoutes?: TopologyRouteExport[];
  ipv6?: TopologyIpv6Export;
  staticArp?: TopologyStaticArpExport[];
  files?: TopologyFileExport[];
  packageDatabase?: true;
  directories?: TopologyDirectoryExport[];
  symlinks?: TopologySymlinkExport[];
  /**
   * `iptables-save` / `ip6tables-save` text.
   *
   * Netfilter rules are kernel state, not files — which is exactly why a
   * real machine persists them with `iptables-save` and reloads them with
   * `iptables-restore`. Capturing the same text and feeding it back
   * through the same commands means the round-trip uses the machine's own
   * parser rather than a second one written here, which would understand
   * a narrower grammar than the one the operator typed.
   */
  iptablesRules?: string;
  ip6tablesRules?: string;
  /**
   * The machine's systemd units.
   *
   * `systemctl enable`/`disable` is symlink-backed and `systemctl
   * start`/`stop` is not, but neither survived on its own: the file
   * capture only records what EXISTS, so a `disable` — which works by
   * REMOVING the `multi-user.target.wants` symlink — left no trace, and a
   * reopened machine re-created the link at boot and started the service
   * again. A lab whose whole point is a stopped daemon came back healthy.
   */
  linuxServices?: TopologyLinuxServiceExport[];
  kernelAudit?: string;
  logs?: string;
  serialNumber?: string;
  linuxBonds?: TopologyLinuxBondExport[];
  windowsTeams?: TopologyWindowsTeamExport[];
  /**
   * The device's Oracle database: its accounts, and a Data Pump dump of
   * everything they own. Absent on a machine that never opened one — the
   * capture peeks at the instance registry rather than asking for a
   * database, which would install Oracle on every host in the topology.
   */
  oracle?: OracleTopologyState;
  oracleInstalled?: true;
  oracleIdentity?: OracleIdentityState;
  oracleControlFile?: OracleControlFileState;
  clockOffsetMs?: number;
  /**
   * A Windows host's local SAM.
   *
   * `C:\\users.txt` is captured with the rest of the filesystem, but it is
   * a RENDERING of the account store, not the store — exactly the trap
   * `/etc/passwd` used to be on the Linux side. Restoring the file alone
   * gave a machine where `type C:\\users.txt` listed an account that
   * `net user` did not have.
   */
  windowsAccounts?: {
    users: WindowsUser[];
    groups: WindowsGroup[];
    removedUsers?: string[];
    removedGroups?: string[];
    passwords?: Record<string, string>;
    nextRid?: number;
  };
  removedPaths?: string[];
  hardLinks?: string[][];
  inodes?: string;
  windowsFileSecurity?: WindowsFileSecurityState;
  windowsFeatures?: { installed: string[]; removed?: string[] };
  windowsCapabilities?: { added: string[]; removed: string[] };
  windowsCertificates?: WindowsCertificateState;
  ciscoPki?: CiscoPkiState;
  windowsDomain?: WindowsDomainState;
  windowsDnsServers?: { interface: string; servers: string[] }[];
  dhcpLeases?: TopologyDhcpLeaseExport[];
  dhcpSnoopingBindings?: readonly import('@/network/dhcp/types').DHCPSnoopingBinding[];
  windowsSecurity?: WindowsSecurityPolicyState;
  activeDirectory?: {
    promotion: DirectoryPromotion; delta?: DirectoryDelta; baselineDeviceId?: string; forestFsmo?: ForestFsmoRoles;
    ntdsOptions?: NtdsOption[]; replication?: ReplicationSignalState;
  };
  windowsRoles?: WindowsServerRolesState;
  windowsBitLocker?: EncryptedVolumeState[];
  /**
   * The machine's registry, as a diff against a pristine hive of the same
   * edition — the same rule the filesystem capture uses, for the same
   * reason: a full dump of the seeded hive in every topology file would
   * bury the one value a lab actually set.
   */
  registry?: TopologyRegistryExport;
  /** Services whose configuration or state is no longer the factory one. */
  windowsServices?: TopologyWindowsServiceExport[];
  windowsEventRecordIds?: Readonly<Record<string, number>>;
  windowsShadowCopies?: string;
  windowsFirewallRules?: TopologyFirewallExport;
  windowsVpnConnections?: readonly VpnPhonebookSnapshot[];
  windowsScheduledTasks?: readonly ScheduledTaskSnapshot[];
  vlans?: TopologyVlanExport[];
  switchports?: TopologySwitchportExport[];
  /** `show running-config`/`display current-configuration` text (Router/Switch). */
  runningConfigText?: string;
  removedAccounts?: string[];
  huaweiKeyPairs?: ReturnType<typeof captureHuaweiKeyPairs>;
  /** Saved NVRAM text (`write memory`/`save`), if any. */
  startupConfigText?: string;
  flashFiles?: Array<{ name: string; content?: string; modifiedMs: number; directory?: boolean }>;
}

interface TopologyConnectionExport {
  sourceDeviceId: string;
  sourceInterfaceId: string;
  targetDeviceId: string;
  targetInterfaceId: string;
  type: ConnectionType;
  /**
   * What was done TO the cable, as opposed to what it connects.
   *
   * A lab built to demonstrate a degraded link (docs/PRD-Pannes.md §F5)
   * used to reload as a perfect one: only the endpoints were saved, so
   * the injected loss, corruption, latency and the admin-down state were
   * all dropped. Omitted when the cable is pristine.
   */
  isUp?: boolean;
  packetLossRate?: number;
  corruptionRate?: number;
  artificialDelayMs?: number;
  sourceNetem?: NetemSpec;
  targetNetem?: NetemSpec;
}

export interface TopologyExport {
  version: 1;
  projectName: string;
  exportedAt: string;
  clock?: string;
  installed?: string;
  timePasses?: true;
  devices: TopologyDeviceExport[];
  connections: TopologyConnectionExport[];
}

// Pseudo-filesystems: content is either device/runtime-generated (procfs,
// sysfs) or backed by simulated hardware nodes (/dev) — neither is
// meaningful to snapshot or safe to write back on import.
const LOG_ROOT = '/var/log';
const INSTALLED_WITNESS = '/usr/bin/ls';
const VFS_NEVER_SAVED = ['/proc', '/sys', '/dev', '/run', '/var/run'];
const VFS_SKIP_PREFIXES = [...VFS_NEVER_SAVED, LOG_ROOT];
const WINDOWS_RUNTIME_PREFIXES = ['C:\\Windows\\System32\\winevt'];

const ORACLE_INSTANCE_ARTEFACT = new RegExp([
  '^/u01/app/oracle/(oradata|admin/[^/]+/adump|diag|fast_recovery_area/[^/]+/flashback|cfgtoollogs)/',
  '^/u01/app/oracle/product/[^/]+/[^/]+/bin/dbstart$',
  '^/etc/systemd/system/(multi-user\\.target\\.wants/)?oracle-(database|listener)-[^/]+\\.service$',
].join('|'));

const ORACLE_INSTANCE_UNIT = /^oracle-(database|listener)-[^/]+$/;

function isCapturableVfsPath(path: string): boolean {
  return !VFS_SKIP_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))
    && !ORACLE_INSTANCE_ARTEFACT.test(path);
}

function isCapturableWindowsPath(path: string): boolean {
  const lower = path.toLowerCase();
  return !WINDOWS_RUNTIME_PREFIXES.some((p) => lower === p.toLowerCase() || lower.startsWith(`${p.toLowerCase()}\\`));
}

/**
 * A freshly-built `Port`'s physical defaults. Anything equal to these is
 * left out of the file: an operator opening a topology should see what
 * was configured, not a full dump of every field's factory value.
 */
const PORT_DEFAULTS = {
  speed: 1000,
  duplex: 'full' as PortDuplex,
  autoNegotiation: true,
} as const;

function captureInterface(port: Port): TopologyInterfaceExport {
  const entry: TopologyInterfaceExport = { name: port.getName() };
  entry.mac = port.getMAC().toString();
  if (port.hasExplicitMtu()) entry.mtu = port.getMTU();
  if (port.getSpeed() !== PORT_DEFAULTS.speed) entry.speed = port.getSpeed();
  if (port.getDuplex() !== PORT_DEFAULTS.duplex) entry.duplex = port.getDuplex();
  if (port.isNegotiationAuto() !== PORT_DEFAULTS.autoNegotiation) {
    entry.autoNegotiation = port.isNegotiationAuto();
  }
  if (port.hasExplicitBandwidth()) {
    entry.bandwidthKbps = port.getBandwidthKbps();
  }
  // Only an operator-set delay: the getter otherwise derives one from the
  // link speed, which is already saved on its own.
  if (port.hasExplicitDelayUs()) entry.delayUs = port.getDelayUs();
  const ip = port.getIPAddress();
  const mask = port.getSubnetMask();
  if (ip && ip.toString() !== UNSET_IPV4 && !port.isDhcpClient()) {
    entry.ipAddress = ip.toString();
    if (mask) entry.subnetMask = mask.toString();
  }
  if (!port.getIsUp()) entry.isUp = false;
  const desc = port.getDescriptionText();
  if (desc) entry.description = desc;
  const alias = port.getAlias();
  if (alias !== null) entry.alias = alias;
  const secondaries = port.getSecondaryIPs();
  if (secondaries.length > 0) {
    entry.secondaryIPs = secondaries.map((s) => ({
      ipAddress: s.ip.toString(),
      subnetMask: s.mask.toString(),
    }));
  }
  return entry;
}

export interface TopologyDhcpLeaseExport {
  interface: string;
  lease: DHCPClientLease;
}

function captureDhcpLeases(device: EndHost): TopologyDhcpLeaseExport[] {
  const client = device.getDHCPClient();
  const leases: TopologyDhcpLeaseExport[] = [];
  for (const port of device.getPorts()) {
    const lease = client.getState(port.getName()).lease;
    if (lease === null || lease.serverIdentifier === '0.0.0.0') continue;
    if (port.getIPAddress()?.toString() !== lease.ipAddress) continue;
    leases.push({ interface: port.getName(), lease: { ...lease } });
  }
  return leases;
}

function withoutLeasedAddresses(entry: TopologyDeviceExport, leases: readonly TopologyDhcpLeaseExport[]): void {
  for (const { interface: name, lease } of leases) {
    const iface = entry.interfaces.find((candidate) => candidate.name === name);
    if (iface === undefined) continue;
    delete iface.ipAddress;
    delete iface.subnetMask;
    if (lease.defaultGateway !== null && entry.defaultGateway === lease.defaultGateway) delete entry.defaultGateway;
  }
}

function captureStaticArp(device: EndHost): TopologyStaticArpExport[] {
  const out: TopologyStaticArpExport[] = [];
  for (const [ip, entry] of device.getARPTableFull()) {
    if (entry.type !== 'static') continue;
    out.push({ ip, mac: entry.mac.toString(), iface: entry.iface });
  }
  return out;
}

/**
 * Capture every regular file whose content differs from a freshly-booted
 * device's — i.e. everything a user actually created or edited, rather
 * than the image the factory provisions. The baseline is the factory twin
 * of the same device (`withFactoryTwin`), not a bare filesystem.
 */
function linuxVfs(device: LinuxMachine): VirtualFileSystem {
  return (device as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
}

function nonDefaultAttributes(attributes: number): { attributes?: number } {
  return attributes === EXT4_EXTENTS_FL ? {} : { attributes };
}

function onMemoryFilesystem(device: LinuxMachine): (path: string) => boolean {
  const mounts = (device as unknown as { executor: { mountTable: { resolve(path: string): { fstype: string; target: string } | undefined } } }).executor.mountTable;
  return (path) => {
    const mount = mounts.resolve(path);
    return mount !== undefined && mount.fstype === 'tmpfs' && path !== mount.target;
  };
}

function sameMetadata(baseline: INode | null, inode: INode): boolean {
  return baseline !== null && baseline.uid === inode.uid && baseline.gid === inode.gid && baseline.permissions === inode.permissions
    && sameExtendedAttributes(baseline, inode);
}

const JOURNAL_SUFFIX = '.journal';

function unpackedContent(file: TopologyFileExport): { text: string; bytes: number } {
  if (file.encoding === 'deflate') {
    const inflated = inflatedText(file.content);
    return { text: inflated, bytes: fileTextByteLength(inflated) };
  }
  const written = file.encoding === 'deflated-nul-runs' ? inflatedText(file.content) : file.content;
  return hasNulRuns(file) ? withoutNulRuns(written) : { text: written, bytes: fileTextByteLength(written) };
}

function hasNulRuns({ encoding }: TopologyFileExport): boolean {
  return encoding === 'nul-runs' || encoding === 'deflated-nul-runs';
}

function writeSavedFile(vfs: VirtualFileSystem, file: TopologyFileExport): boolean {
  if (file.size === undefined && hasNulRuns(file)) {
    const written = file.encoding === 'nul-runs' ? fileTextToBytes(file.content) : inflatedBytes(file.content);
    return vfs.writeFileBytes(file.path, bytesWithoutNulRuns(written), 0, 0, 0o022);
  }
  const packed = file.encoding === 'deflate' ? packedTextIn(file.content) : null;
  if (packed !== null) return vfs.writePackedText(file.path, packed, 0, 0, 0o022, file.size);
  const content = unpackedContent(file);
  return vfs.writeFile(file.path, content.text, 0, 0, 0o022, false, file.size ?? content.bytes);
}

function underLogRoot(path: string): boolean {
  return path.startsWith(`${LOG_ROOT}/`);
}

function isJournal(path: string): boolean {
  return underLogRoot(path) && path.endsWith(JOURNAL_SUFFIX);
}

function savedMetadata(vfs: VirtualFileSystem, inode: INode, moment: boolean): Omit<TopologyFileExport, 'path' | 'content'> {
  return {
    uid: inode.uid, gid: inode.gid, mode: inode.permissions, ...(moment ? { mtime: inode.mtime } : {}),
    ...nonDefaultAttributes(vfs.inodeFlags(inode)), ...extendedAttributesOf(inode),
  };
}

interface DiskEntry extends InodeAt {
  readonly configured: boolean;
}

function savableEntries(vfs: VirtualFileSystem, mountsOf: LinuxMachine): DiskEntry[] {
  const volatile = onMemoryFilesystem(mountsOf);
  const entries: DiskEntry[] = [];
  vfs.walkFind('/', { follow: 'none' }, (path, inode) => {
    if (VFS_NEVER_SAVED.includes(path)) return 'prune';
    const configured = isCapturableVfsPath(path);
    if (path !== '/' && (configured || underLogRoot(path)) && !volatile(path)) entries.push({ path, inode, configured });
    return undefined;
  });
  return entries;
}

function captureLinuxFiles(device: LinuxMachine, twin: LinuxMachine, entries: readonly DiskEntry[], { moment, save }: Capture): TopologyFileExport[] {
  const vfs = linuxVfs(device);
  const pristine = linuxVfs(twin);
  const out: TopologyFileExport[] = [];
  for (const { path, inode } of entries) {
    if (inode.type !== 'file' || inode.generator) continue;
    const ofTheMoment = moment && underLogRoot(path);
    if (!ofTheMoment && isContentDeferred(inode) && sameMetadata(pristine.resolveInode(path), inode)) continue;
    const packed = packedTextOf(inode);
    if (packed !== null) {
      out.push({ path, ...(inode.size === packed.bytes ? {} : { size: inode.size }), content: packed.packed, encoding: 'deflate', ...savedMetadata(vfs, inode, moment) });
      continue;
    }
    const inBytes = moment && (path.endsWith(JOURNAL_SUFFIX) || vfs.isHeldInBytes(path));
    const content = inBytes ? vfs.readBytesAt(path, 0, Infinity) : vfs.readFile(path);
    if (content === null) continue;
    const baseline = pristine.resolveInode(path);
    const attributes = vfs.inodeFlags(inode);
    const unchanged = !ofTheMoment && baseline !== null && sameMetadata(baseline, inode)
      && (typeof content === 'string' ? pristine.readFile(path) === content : equalBytes(pristine.readBytesAt(path, 0, Infinity) ?? new Uint8Array(0), content))
      && pristine.inodeFlags(baseline) === attributes;
    if (unchanged) continue; // unmodified from a fresh boot — nothing to persist
    const runs = typeof content === 'string' ? withNulRuns(content) : null;
    const declaredSize = inode.size === (runs?.bytes ?? content.length) ? {} : { size: inode.size };
    const file: TopologyFileExport = { path, ...declaredSize, content: '', ...savedMetadata(vfs, inode, moment) };
    const wanted: ContentToSave = typeof content !== 'string' ? { form: 'bytes', content }
      : moment && runs !== null ? { form: 'nul-runs', content: runs.text } : { form: 'text', content };
    save(wanted, (saved) => Object.assign(file, saved));
    out.push(file);
  }
  return out;
}

function collapseUnderRemoved(paths: string[], separator: string): string[] {
  const removed: string[] = [];
  for (const path of [...paths].sort((a, b) => a.length - b.length)) {
    if (removed.some((r) => path.startsWith(`${r}${separator}`))) continue;
    removed.push(path);
  }
  return removed;
}

function captureLinuxRemovals(device: LinuxMachine, pristine: readonly DiskEntry[], moment: boolean): string[] {
  const vfs = linuxVfs(device);
  const saved = ({ path, inode, configured }: DiskEntry): boolean => configured || inode.type === 'directory' || (moment && !isJournal(path));
  const missing = pristine.filter((entry) => saved(entry) && !vfs.existsNoFollow(entry.path));
  return collapseUnderRemoved(missing.map(({ path }) => path), '/');
}

function captureLinuxDirectories(device: LinuxMachine, twin: LinuxMachine, entries: readonly DiskEntry[]): TopologyDirectoryExport[] {
  const vfs = linuxVfs(device);
  const pristine = linuxVfs(twin);
  const out: TopologyDirectoryExport[] = [];
  for (const { path, inode } of entries) {
    if (inode.type !== 'directory') continue;
    const baseline = pristine.resolveInode(path);
    const attributes = vfs.inodeFlags(inode);
    const unchanged = baseline !== null && baseline.type === 'directory' && sameMetadata(baseline, inode)
      && pristine.inodeFlags(baseline) === attributes;
    if (unchanged) continue;
    out.push({ path, uid: inode.uid, gid: inode.gid, mode: inode.permissions, ...nonDefaultAttributes(attributes), ...extendedAttributesOf(inode) });
  }
  return out;
}

function unpackedInodeTable(packed: string): SavedInode[] {
  return unpackedJson<SavedInode[]>(packed);
}

function captureLinuxSymlinks(twin: LinuxMachine, entries: readonly DiskEntry[]): TopologySymlinkExport[] {
  const pristine = linuxVfs(twin);
  const out: TopologySymlinkExport[] = [];
  for (const { path, inode, configured } of entries) {
    if (!configured || inode.type !== 'symlink' || inode.targetGenerator) continue;
    const baseline = pristine.resolveInode(path, false);
    const unchanged = baseline !== null && baseline.type === 'symlink' && baseline.target === inode.target
      && baseline.uid === inode.uid && baseline.gid === inode.gid;
    if (unchanged) continue;
    out.push({ path, target: inode.target, uid: inode.uid, gid: inode.gid });
  }
  return out;
}

/**
 * The Windows counterpart of {@link captureLinuxFiles}, and it exists for
 * the same reason: everything the user created or edited, and nothing of
 * the image it came with.
 *
 * Windows machines used to be exported with no filesystem at all — the
 * capture was gated on `instanceof LinuxMachine`, so a lab that put a
 * script, a config or a data file on a Windows host lost it silently on
 * the first save. `WindowsFileSystem` is a different class from the Linux
 * VFS with a different API, which is why this is a second walk rather
 * than a shared one; the RULE is the same, only the traversal differs.
 */
function recursiveWindowsListing(device: WindowsPC): ReturnType<ReturnType<WindowsPC['getFileSystem']>['listDirectoryRecursive']> {
  const fs = device.getFileSystem();
  return fs.localDriveLetters().flatMap((letter) => fs.listDirectoryRecursive(`${letter}:\\`));
}

function captureWindowsFiles(device: WindowsPC, twin: WindowsPC, { moment, save }: Capture): TopologyFileExport[] {
  const fs = device.getFileSystem();
  const pristine = twin.getFileSystem();
  const out: TopologyFileExport[] = [];
  for (const dir of recursiveWindowsListing(device)) {
    for (const e of dir.entries) {
      if (e.entry.type !== 'file') continue;
      const path = dir.path.endsWith('\\') ? dir.path + e.name : `${dir.path}\\${e.name}`;
      if (!isCapturableWindowsPath(path)) continue;
      if (isContentDeferred(e.entry)) continue;
      const modified = moment ? { mtime: e.entry.mtime.getTime() } : {};
      const packed = packedTextOf(e.entry);
      if (packed !== null) {
        out.push({ path, content: packed.packed, encoding: 'deflate', ...modified });
        continue;
      }
      const read = fs.withoutInspection(() => fs.readFile(path));
      if (!read.ok || read.content === undefined) continue;
      const base = pristine.readFile(path);
      if (base.ok && base.content === read.content) continue;
      const file: TopologyFileExport = { path, content: '', ...modified };
      save({ form: 'text', content: read.content }, (saved) => Object.assign(file, saved));
      out.push(file);
    }
  }
  return out;
}

function captureWindowsRemovals(device: WindowsPC, twin: WindowsPC): string[] {
  const fs = device.getFileSystem();
  const missing: string[] = [];
  for (const dir of recursiveWindowsListing(twin)) {
    for (const e of dir.entries) {
      const path = dir.path.endsWith('\\') ? dir.path + e.name : `${dir.path}\\${e.name}`;
      if (isCapturableWindowsPath(path) && !fs.exists(path)) missing.push(path);
    }
  }
  return collapseUnderRemoved(missing, '\\');
}

function writeSavedWindowsFile(fs: WindowsFileSystem, file: TopologyFileExport): void {
  const packed = file.encoding === 'deflate' ? packedTextIn(file.content) : null;
  if (packed === null) fs.createFile(file.path, unpackedContent(file).text);
  else fs.createPackedFile(file.path, packed, packed.read().length);
}

function restoreWindowsFiles(
  device: WindowsPC, files: TopologyFileExport[], removedPaths: string[] = [],
): void {
  const fs = device.getFileSystem();
  for (const path of removedPaths) {
    if (fs.rmdirRecursive(path).ok) continue;
    fs.deleteFile(path);
  }
  for (const f of files) {
    const parent = f.path.slice(0, f.path.lastIndexOf('\\'));
    if (parent) fs.mkdirp(parent);
    fs.withoutInspection(() => writeSavedWindowsFile(fs, f));
    if (f.mtime !== undefined) fs.stampModified(f.path, f.mtime);
  }
}

/**
 * Walk a hive through the very same public surface `reg query /s` uses —
 * `listSubkeyNames` + `getItemPropertyValues` — so the capture can only
 * ever see what an operator could have seen.
 */
function walkRegistry(
  reg: PSRegistryProvider,
  path: string,
  visit: (path: string, values: Record<string, string | number>) => void,
): void {
  visit(path, reg.getItemPropertyValues(path) ?? {});
  for (const sub of reg.listSubkeyNames(path)) walkRegistry(reg, `${path}\\${sub}`, visit);
}

function registryAddressOf(path: string): RegistryAddress | null {
  return parseRegistryAddress(path.replace(/^([A-Za-z]+):/, '$1'));
}

function registryValueTypes(reg: PSRegistryProvider, path: string): Map<string, RegistryValueType> {
  const address = registryAddressOf(path);
  const view = address === null ? null : reg.keyView(address);
  return new Map((view?.values ?? []).map((entry) => [entry.name.toLowerCase(), entry.type]));
}

function captureRegistry(device: WindowsPC, twin: WindowsPC): TopologyRegistryExport | undefined {
  const { registry } = device;
  const captured = captureHives(registry, twin.registry, ['HKLM:', 'HKCU:']) ?? {};
  const users = Object.fromEntries(registry.otherUserHiveSids().flatMap((sid) => {
    const hive = registry.asUser(sid, () => captureHives(registry, twin.registry, ['HKCU:']));
    return hive === undefined ? [] : [[sid, hive]];
  }));
  const out = Object.keys(users).length > 0 ? { ...captured, users } : captured;
  return Object.keys(out).length > 0 ? out : undefined;
}

function captureHives(live: PSRegistryProvider, base: PSRegistryProvider, hives: readonly string[]): TopologyRegistryExport | undefined {
  const out: TopologyRegistryExport = {};
  const keys: string[] = [];
  const values: TopologyRegistryExport['values'] = [];

  for (const hive of hives) {
    walkRegistry(live, hive, (path, liveValues) => {
      const security = live.explicitSecurityOf(path);
      if (security !== null) out.security = [...(out.security ?? []), { path, ...security }];
      if (!base.testPath(path)) keys.push(path);
      const baseValues = base.getItemPropertyValues(path) ?? {};
      const types = registryValueTypes(live, path);
      for (const [name, value] of Object.entries(liveValues)) {
        if (baseValues[name] === value) continue;
        const type = types.get(name.toLowerCase());
        const inferred: RegistryValueType = typeof value === 'number' ? 'DWord' : 'String';
        values.push(type === undefined || type === inferred ? { path, name, value } : { path, name, value, type });
      }
    });

    // The other direction: what the pristine hive has and the live one
    // no longer does.
    const removedKeys: string[] = [];
    const removedValues: TopologyRegistryExport['removedValues'] = [];
    walkRegistry(base, hive, (path, baseValues) => {
      if (!live.testPath(path)) {
        // The parent already carries the whole subtree away with it.
        if (!removedKeys.some((k) => path.startsWith(`${k}\\`))) removedKeys.push(path);
        return;
      }
      const liveValues = live.getItemPropertyValues(path) ?? {};
      for (const name of Object.keys(baseValues)) {
        if (name in liveValues) continue;
        removedValues.push({ path, name });
      }
    });
    if (removedKeys.length > 0) out.removedKeys = [...(out.removedKeys ?? []), ...removedKeys];
    if (removedValues.length > 0) {
      out.removedValues = [...(out.removedValues ?? []), ...removedValues];
    }
  }

  // A key that holds a captured value needs no separate entry — writing
  // the value creates it.
  const keysWithValues = new Set(values.map((v) => v.path));
  const bareKeys = keys.filter((k) => !keysWithValues.has(k));
  if (bareKeys.length > 0) out.keys = bareKeys;
  if (values.length > 0) out.values = values;

  return Object.keys(out).length > 0 ? out : undefined;
}

function restoreRegistry(device: WindowsPC, data: TopologyRegistryExport): void {
  restoreHives(device.registry, data);
  for (const [sid, hive] of Object.entries(data.users ?? {})) device.registry.asUser(sid, () => restoreHives(device.registry, hive));
}

function restoreHives(reg: PSRegistryProvider, data: TopologyRegistryExport): void {
  // Deletions first: a key removed wholesale must not take a value the
  // same topology re-created inside it away with it.
  for (const path of data.removedKeys ?? []) reg.removeItem(path, true);
  for (const { path, name } of data.removedValues ?? []) reg.removeItemProperty(path, name);
  for (const path of data.keys ?? []) reg.newItem(path, true);
  for (const { path, name, value, type } of data.values ?? []) {
    // `Set-ItemProperty` refuses a path that does not exist, exactly as
    // the real cmdlet does — so create it the way `reg add` does first.
    reg.newItem(path, true);
    const address = type === undefined ? null : registryAddressOf(path);
    if (type !== undefined && address !== null) reg.setValue(address, name, type, value);
    else reg.setItemProperty(path, name, value);
  }
  for (const { path, ...security } of data.security ?? []) reg.secure(path, security);
}

/**
 * What `sc config`/`sc create` changed about a service, and nothing else.
 *
 * The comparison is against the factory twin's service manager, not
 * against a hardcoded list here — the seeded services are its business,
 * and a second copy of them in this file would drift the first time one
 * is added.
 */
function captureWindowsFirewallRules(device: WindowsPC, twin: WindowsPC): TopologyFirewallExport | null {
  const factory = twin.firewallRules;
  const rules: NetFirewallRuleEntry[] = [];
  for (const rule of device.firewallRules.values()) {
    const base = factory.get(firewallRuleKey(rule.name));
    if (!base || JSON.stringify(base) !== JSON.stringify(rule)) rules.push({ ...rule });
  }
  const removed = [...factory.values()]
    .filter(base => !device.firewallRules.has(firewallRuleKey(base.name)))
    .map(base => base.name);
  const profiles = [...device.firewallProfiles.values()]
    .filter((row) => JSON.stringify(row) !== JSON.stringify(twin.firewallProfiles.get(row.name)))
    .map((row) => ({ ...row }));
  const networkCategories = [...device.networkProfiles];
  if (rules.length + removed.length + profiles.length + networkCategories.length === 0) return null;
  return {
    rules, removed,
    ...(profiles.length === 0 ? {} : { profiles }),
    ...(networkCategories.length === 0 ? {} : { networkCategories }),
  };
}

function restoreWindowsFirewallRules(device: WindowsPC, exported: TopologyFirewallExport): void {
  for (const name of exported.removed) device.firewallRules.delete(firewallRuleKey(name));
  for (const rule of exported.rules) device.firewallRules.set(firewallRuleKey(rule.name), { ...rule });
  for (const profile of exported.profiles ?? []) device.firewallProfiles.set(profile.name, { ...profile });
  for (const [ifIndex, category] of exported.networkCategories ?? []) device.networkProfiles.set(ifIndex, category);
}

function captureWindowsCapabilities(device: WindowsPC, twin: WindowsPC): TopologyDeviceExport['windowsCapabilities'] {
  const present = OPENSSH_CAPABILITIES.filter((capability) => openSshInstalled(device.openSshHost(), capability));
  const factory = OPENSSH_CAPABILITIES.filter((capability) => openSshInstalled(twin.openSshHost(), capability));
  const added = present.filter((capability) => !factory.includes(capability)).map((capability) => capability.name);
  const removed = factory.filter((capability) => !present.includes(capability)).map((capability) => capability.name);
  return added.length + removed.length === 0 ? undefined : { added, removed };
}

function restoreWindowsCapabilities(device: WindowsPC, saved: NonNullable<TopologyDeviceExport['windowsCapabilities']>): void {
  for (const capability of OPENSSH_CAPABILITIES) {
    if (saved.removed.includes(capability.name)) removeOpenSsh(device.openSshHost(), capability);
    if (saved.added.includes(capability.name)) installOpenSsh(device.openSshHost(), capability);
  }
}

function captureWindowsServices(device: WindowsPC, twin: WindowsPC): TopologyWindowsServiceExport[] {
  const base = twin.getServiceManager();
  const out: TopologyWindowsServiceExport[] = [];

  for (const svc of device.getServiceManager().getAllServices()) {
    const factory = base.getService(svc.name);
    const entry: TopologyWindowsServiceExport = { name: svc.name };

    if (!factory) {
      entry.created = {
        binaryPath: svc.binaryPath,
        displayName: svc.displayName,
        description: svc.description,
        account: svc.account,
        dependencies: svc.dependencies,
        ...(svc.imageShipped ? { imageShipped: true } : {}),
      };
    } else {
      if (svc.displayName !== factory.displayName) entry.displayName = svc.displayName;
      if (svc.description !== factory.description) entry.description = svc.description;
      if (svc.account !== factory.account) entry.account = svc.account;
      if (svc.binaryPath !== factory.binaryPath) entry.binaryPath = svc.binaryPath;
      if (svc.dependencies.join('\0') !== factory.dependencies.join('\0')) {
        entry.dependencies = svc.dependencies;
      }
    }
    // Start type and state are compared against the factory service for a
    // built-in and against what `sc create` itself produces for a new one.
    const factoryStartType = factory?.startType ?? 'Manual';
    const factoryState = factory?.state ?? 'Stopped';
    if (svc.startType !== factoryStartType) entry.startType = svc.startType;
    if (svc.state !== factoryState) entry.state = svc.state;

    const secret = device.getServiceManager().logonSecretOf(svc.name);
    if (secret !== null) entry.logonSecret = secret;

    if (Object.keys(entry).length > 1) out.push(entry);
  }
  return out;
}

function restoreWindowsServices(
  device: WindowsPC, services: TopologyWindowsServiceExport[],
): void {
  const mgr = device.getServiceManager();
  // The restore speaks as an administrator because the operator who made
  // these changes had to be one; the current user of the imported machine
  // is nobody's decision yet.
  const ADMIN = true;

  for (const entry of services) {
    if (entry.created && !mgr.getService(entry.name)) {
      mgr.createService(entry.name, {
        binaryPath: entry.created.binaryPath,
        displayName: entry.created.displayName,
        description: entry.created.description,
        account: entry.created.account,
        dependencies: entry.created.dependencies,
        imageShipped: entry.created.imageShipped,
      }, ADMIN);
    }
    const svc = mgr.getService(entry.name);
    if (!svc) continue;

    if (entry.displayName !== undefined) mgr.setDisplayName(entry.name, entry.displayName, ADMIN);
    if (entry.binaryPath !== undefined) mgr.setBinaryPath(entry.name, entry.binaryPath, ADMIN);
    if (entry.description !== undefined) mgr.setDescription(entry.name, entry.description, ADMIN);
    if (entry.account !== undefined) {
      mgr.setAccount(entry.name, entry.account, ADMIN, 'NT AUTHORITY\\SYSTEM');
    }
    if (entry.logonSecret !== undefined) mgr.setLogonSecret(entry.name, entry.logonSecret);
    if (entry.dependencies !== undefined) mgr.setDependencies(entry.name, entry.dependencies, ADMIN);

    // State BEFORE start type, because the SCM refuses to start a
    // disabled service — and a service disabled while it was running is
    // a real, and deliberately reproducible, machine state.
    const target = entry.state ?? (entry.created ? 'Stopped' : svc.state);
    if (target === 'Running' && svc.state !== 'Running') mgr.resumeRestored(entry.name);
    if (target === 'Paused') {
      if (svc.state !== 'Running' && svc.state !== 'Paused') mgr.resumeRestored(entry.name);
      mgr.pauseService(entry.name, ADMIN);
    }
    if (target === 'Stopped' && svc.state !== 'Stopped') {
      mgr.stopServiceCascade(entry.name, ADMIN);
    }
    if (entry.startType !== undefined) mgr.setStartType(entry.name, entry.startType, ADMIN);
  }
}

/**
 * A rule set is worth saving only if it says something. `iptables-save`
 * on an untouched machine still prints its header, the `*filter` table
 * and the three default chains — writing that into every topology would
 * bury the one line a lab actually added.
 */
function meaningfulRuleSet(text: string): boolean {
  return text.split('\n').some((l) => l.startsWith('-A') || l.startsWith('-I'));
}

function captureIptables(device: LinuxMachine): { v4?: string; v6?: string } {
  const exec = (device as unknown as {
    executor: { iptables: { executeSave(): string }; ip6tables: { executeSave(): string } };
  }).executor;
  const out: { v4?: string; v6?: string } = {};
  const v4 = exec.iptables.executeSave();
  if (meaningfulRuleSet(v4)) out.v4 = v4;
  const v6 = exec.ip6tables.executeSave();
  if (meaningfulRuleSet(v6)) out.v6 = v6;
  return out;
}

/** The device's systemd manager, reached the way the shell reaches it. */
function serviceMgrOf(device: LinuxMachine): {
  list(): Array<{ name: string; enabled: string; state: string; type: string; remainAfterExit: boolean }>;
  enable(n: string): unknown; disable(n: string): unknown;
  mask(n: string): unknown; unmask(n: string): unknown;
  start(n: string): unknown; stop(n: string): unknown;
  restart(n: string): unknown;
  runsOnceBooted(n: string): boolean;
  daemonReload(): void;
} {
  return (device as unknown as {
    executor: { serviceMgr: ReturnType<typeof serviceMgrOf> };
  }).executor.serviceMgr;
}

function captureLinuxBonds(device: LinuxMachine): TopologyLinuxBondExport[] {
  return [...device.getBonds().entries()].map(([name, bond]) => ({
    name,
    options: bondOptionLines(bond.options),
    slaves: [...bond.slaves],
  }));
}

function restoreLinuxBonds(device: LinuxMachine, bonds: TopologyLinuxBondExport[]): void {
  for (const bond of bonds) device.restoreBond(bond.name, bond.options, bond.slaves);
}

function captureWindowsTeams(device: WindowsPC): TopologyWindowsTeamExport[] {
  return [...device.getNicTeams().values()].map(team => ({
    name: team.name,
    teamingMode: team.teamingMode,
    loadBalancingAlgorithm: team.loadBalancingAlgorithm,
    lacpTimer: team.lacpTimer,
    members: team.members.map(m => ({ name: m.name, adminMode: m.adminMode })),
    teamNics: team.teamNics.map(n => ({ name: n.name, vlanId: n.vlanId, primary: n.primary })),
  }));
}

function restoreWindowsTeams(device: WindowsPC, teams: TopologyWindowsTeamExport[]): void {
  for (const team of teams) {
    const primaire = team.teamNics.find(n => n.primary) ?? team.teamNics[0];
    device.createNicTeam({
      name: team.name,
      members: team.members.map(m => ({
        name: m.name, adminMode: m.adminMode as 'Active' | 'Standby',
      })),
      teamNics: [{
        name: primaire?.name ?? team.name,
        vlanId: primaire?.vlanId ?? null,
        primary: true,
      }],
      teamingMode: team.teamingMode as 'LACP',
      loadBalancingAlgorithm: team.loadBalancingAlgorithm as 'Dynamic',
      lacpTimer: team.lacpTimer as 'Slow',
    });
    for (const nic of team.teamNics) {
      if (nic.primary || nic.vlanId === null) continue;
      device.addNicTeamNic(team.name, nic.vlanId, nic.name);
    }
  }
}

const endsByItself = (unit: { readonly type: string; readonly remainAfterExit: boolean }): boolean => unit.type === 'oneshot' && !unit.remainAfterExit;

function captureLinuxServices(device: LinuxMachine, twin: LinuxMachine): TopologyLinuxServiceExport[] {
  const factory = new Map(serviceMgrOf(twin).list().map((u) => [u.name, u]));
  return serviceMgrOf(device).list()
    .filter((u) => !ORACLE_INSTANCE_UNIT.test(u.name))
    .filter((u) => {
      const base = factory.get(u.name);
      return base === undefined || base.enabled !== u.enabled || base.state !== u.state;
    })
    .map((u) => ({
      name: u.name,
      enabled: u.enabled as TopologyLinuxServiceExport['enabled'],
      active: u.state === 'active',
    }));
}

function restoreLinuxServices(
  device: LinuxMachine, services: TopologyLinuxServiceExport[],
): void {
  const mgr = serviceMgrOf(device);
  mgr.daemonReload();
  const live = new Map(mgr.list().map((u) => [u.name, u]));

  for (const saved of services) {
    const unit = live.get(saved.name);
    if (!unit) continue; // a unit this build no longer ships — nothing to set

    // Enablement first: it is what the SCM would have consulted at boot,
    // and `mask` also blocks a start.
    if (unit.enabled !== saved.enabled) {
      if (saved.enabled === 'masked') mgr.mask(saved.name);
      else {
        if (unit.enabled === 'masked') mgr.unmask(saved.name);
        // `static` has no [Install] section — there is nothing to link or
        // unlink, so it is reported, never set.
        if (saved.enabled === 'enabled') mgr.enable(saved.name);
        else if (saved.enabled === 'disabled') mgr.disable(saved.name);
      }
    }

    const runs = mgr.runsOnceBooted(saved.name);
    if (saved.active && !runs && !endsByItself(unit)) mgr.start(saved.name);
    if (!saved.active && runs) mgr.stop(saved.name);
  }
}

function restoreIptables(device: LinuxMachine, v4?: string, v6?: string): void {
  const exec = (device as unknown as {
    executor: {
      iptables: { executeRestore(t: string): unknown };
      ip6tables: { executeRestore(t: string): unknown };
    };
  }).executor;
  if (v4) exec.iptables.executeRestore(v4);
  if (v6) exec.ip6tables.executeRestore(v6);
}

/**
 * JSON has no Date, so a round-tripped account carries strings where the
 * model expects `Date` — and `passwordLastSet.getTime()` would throw the
 * first time a policy checked whether the password had expired.
 */
function reviveWindowsUsers(users: readonly WindowsUser[]): WindowsUser[] {
  return users.map((u) => ({
    ...u,
    passwordLastSet: u.passwordLastSet === null ? null : new Date(u.passwordLastSet),
    lastLogon: u.lastLogon === null ? null : new Date(u.lastLogon),
    lockedUntil: u.lockedUntil === null ? null : new Date(u.lockedUntil),
    accountExpires: u.accountExpires == null ? null : new Date(u.accountExpires),
  }));
}

function captureVlans(sw: Switch): TopologyVlanExport[] {
  const out: TopologyVlanExport[] = [];
  for (const v of sw.getVLANs().values()) {
    if (v.id === 1) continue;
    out.push({ id: v.id, name: v.name });
  }
  return out;
}

function captureSwitchports(sw: Switch): TopologySwitchportExport[] {
  const out: TopologySwitchportExport[] = [];
  for (const port of sw.getPorts()) {
    const cfg = sw.getSwitchportConfig(port.getName());
    if (!cfg) continue;
    const entry: TopologySwitchportExport = { name: port.getName() };
    if (cfg.mode !== 'access') entry.mode = cfg.mode;
    if (cfg.accessVlan !== 1) entry.accessVlan = cfg.accessVlan;
    if (cfg.trunkNativeVlan !== 1) entry.trunkNativeVlan = cfg.trunkNativeVlan;
    if (entry.mode === undefined && entry.accessVlan === undefined && entry.trunkNativeVlan === undefined) continue;
    out.push(entry);
  }
  return out;
}

/**
 * The live `Cable` a stored `Connection` describes.
 *
 * The store keeps connections as endpoint ids; the knobs an operator
 * turned (loss, corruption, latency, admin state) live on the Cable
 * object itself, reachable only through one of the two ports.
 */
function cableOf(
  deviceInstances: Map<string, Equipment>,
  c: Connection,
): Cable | null {
  const dev = deviceInstances.get(c.sourceDeviceId);
  return dev?.getPort(c.sourceInterfaceId)?.getCable() ?? null;
}

function netemOfEnd(
  deviceInstances: Map<string, Equipment>, deviceId: string, interfaceId: string, cable: Cable,
): NetemSpec | undefined {
  const port = deviceInstances.get(deviceId)?.getPort(interfaceId);
  return port ? cable.getEgressNetem(port) : undefined;
}

// ── Export ──

const PEM_BLOCK = /-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----|^[A-Za-z0-9+/=]{40,}$/gm;

function sameText(a: string | null | undefined, b: string | null | undefined): boolean {
  const provisioned = (text: string | null | undefined) => (text ?? '').replace(PEM_BLOCK, '<pem>');
  return provisioned(a) === provisioned(b);
}

function userSignature(user: WindowsUser, password: string | null): string {
  const { passwordLastSet: _passwordLastSet, lastLogon: _lastLogon, ...rest } = user;
  return JSON.stringify({ ...rest, secret: password });
}

function groupSignature(group: WindowsGroup): string {
  return JSON.stringify({ ...group, members: [...group.members].sort() });
}

function captureWindowsAccounts(
  device: WindowsPC, twin: WindowsPC,
): TopologyDeviceExport['windowsAccounts'] | undefined {
  const mgr = device.getUserManager();
  const factory = twin.getUserManager();
  const factoryUsers = new Map(factory.getAllUsers().map((u) => [u.name.toLowerCase(), userSignature(u, factory.getPlaintextPassword(u.name))]));
  const factoryGroups = new Map(factory.getAllGroups().map((g) => [g.name.toLowerCase(), groupSignature(g)]));
  const users = mgr.getAllUsers().filter((u) => factoryUsers.get(u.name.toLowerCase()) !== userSignature(u, mgr.getPlaintextPassword(u.name)));
  const groups = mgr.getAllGroups().filter((g) => factoryGroups.get(g.name.toLowerCase()) !== groupSignature(g));
  const liveUsers = new Set(mgr.getAllUsers().map((u) => u.name.toLowerCase()));
  const liveGroups = new Set(mgr.getAllGroups().map((g) => g.name.toLowerCase()));
  const removedUsers = factory.getAllUsers().map((u) => u.name).filter((n) => !liveUsers.has(n.toLowerCase()));
  const removedGroups = factory.getAllGroups().map((g) => g.name).filter((n) => !liveGroups.has(n.toLowerCase()));
  const nextRidMoved = mgr.nextRelativeId !== factory.nextRelativeId;
  if (users.length + groups.length + removedUsers.length + removedGroups.length === 0 && !nextRidMoved) return undefined;
  const out: NonNullable<TopologyDeviceExport['windowsAccounts']> = { users, groups };
  if (nextRidMoved) out.nextRid = mgr.nextRelativeId;
  const passwords = Object.fromEntries(users.flatMap((u) => {
    const secret = mgr.getPlaintextPassword(u.name);
    return secret === null ? [] : [[u.name, secret]];
  }));
  if (Object.keys(passwords).length > 0) out.passwords = passwords;
  if (removedUsers.length > 0) out.removedUsers = removedUsers;
  if (removedGroups.length > 0) out.removedGroups = removedGroups;
  return out;
}

function restoreWindowsAccounts(
  device: WindowsPC, saved: NonNullable<TopologyDeviceExport['windowsAccounts']>,
): void {
  device.getUserManager().restoreAccounts(
    reviveWindowsUsers(saved.users),
    saved.groups,
    { users: saved.removedUsers, groups: saved.removedGroups },
    saved.passwords,
    saved.nextRid,
  );
}

function installedFeatures(device: WindowsServer): string[] {
  return device.getRoleManager().listFeatures().filter((f) => f.installState !== 'Available').map((f) => f.name);
}

function captureWindowsFeatures(device: WindowsServer, twin: WindowsServer): TopologyDeviceExport['windowsFeatures'] | undefined {
  const factory = new Set(installedFeatures(twin));
  const live = installedFeatures(device);
  const installed = live.filter((name) => !factory.has(name));
  const removed = [...factory].filter((name) => !live.includes(name));
  if (installed.length + removed.length === 0) return undefined;
  return removed.length > 0 ? { installed, removed } : { installed };
}

function restoreWindowsFeatures(device: WindowsServer, saved: NonNullable<TopologyDeviceExport['windowsFeatures']>): void {
  const roles = device.getRoleManager();
  for (const name of saved.removed ?? []) roles.uninstall(name, true);
  for (const name of saved.installed) roles.install(name, {}, true);
  roles.completeAtBoot();
}

function directoryBaselineOf(device: WindowsServer, peers: Map<string, Equipment>): { deviceId: string; snapshot: DirectorySnapshot } | null {
  const domain = device.getDirectoryStore()?.dnsName.toLowerCase();
  for (const peer of peers.values()) {
    if (peer === device || !(belongsTo('WindowsServer', peer))) continue;
    const store = peer.getDirectoryStore();
    const promotion = peer.getDirectoryPromotion();
    if (!store || !promotion || promotionKind(promotion) === 'replica') continue;
    if (store.dnsName.toLowerCase() === domain) return { deviceId: peer.getId(), snapshot: store.exportSnapshot() };
  }
  return null;
}

function withMirroredAddresses<T>(device: WindowsServer, twin: WindowsServer, run: () => T): T {
  const mirrored = device.getPorts().flatMap((port) => {
    const address = port.getIPAddress();
    const mask = port.getSubnetMask();
    const counterpart = twin.getPort(port.getName());
    if (!address || !mask || !counterpart) return [];
    counterpart.configureIP(address, mask);
    return [counterpart];
  });
  try {
    return run();
  } finally {
    for (const port of mirrored) port.clearIP();
  }
}

function captureForestFsmo(device: WindowsServer): ForestFsmoRoles | undefined {
  const roles = device.getDirectoryStore()?.forestFsmoRoles();
  const founder = device.getHostname();
  if (!roles || (roles.schemaMaster === founder && roles.domainNamingMaster === founder)) return undefined;
  return { ...roles };
}

function captureActiveDirectory(device: WindowsServer, twin: WindowsServer, peers: Map<string, Equipment>): TopologyDeviceExport['activeDirectory'] | undefined {
  const promotion = device.getDirectoryPromotion();
  const store = device.getDirectoryStore();
  if (!promotion || !store) return undefined;
  const kind = promotionKind(promotion);
  const baseline = kind === 'replica' ? directoryBaselineOf(device, peers) : null;
  const sourceForest = kind === 'childDomain' ? device.getForest() : null;
  const factory = withMirroredAddresses(device, twin, () => withIsolatedForestRegistry(() => {
    if (sourceForest) {
      resetForestRegistry();
      twin.joinStandInForest(sourceForest, store.dnsName);
    }
    twin.replayDirectoryPromotion(promotion, baseline?.snapshot);
    return twin.getDirectoryStore()?.exportSnapshot() ?? null;
  }));
  const delta = factory ? diffDirectory(store.exportSnapshot(), factory, kind === 'forest') : null;
  const forestFsmo = kind === 'forest' ? captureForestFsmo(device) : undefined;
  const ntdsOptions = device.getNtdsOptions();
  const keepsFactoryOptions = [...ntdsOptions].sort().join() === [...twin.getNtdsOptions()].sort().join();
  const replication = device.getReplicationSignals().exportState();
  return {
    promotion,
    ...(keepsFactoryOptions ? {} : { ntdsOptions }),
    ...(replication ? { replication } : {}),
    ...(delta ? { delta } : {}),
    ...(baseline ? { baselineDeviceId: baseline.deviceId } : {}),
    ...(forestFsmo ? { forestFsmo } : {}),
  };
}

function restoreActiveDirectory(
  device: WindowsServer, saved: NonNullable<TopologyDeviceExport['activeDirectory']>, restored: Map<string, Equipment>,
): void {
  const baselineDevice = saved.baselineDeviceId ? restored.get(saved.baselineDeviceId) : undefined;
  const baseline = belongsTo('WindowsServer', baselineDevice) ? baselineDevice.getDirectoryStore()?.exportSnapshot() : undefined;
  const result = device.replayDirectoryPromotion(saved.promotion, baseline);
  if (!result.ok) {
    Logger.warn('ad', 'persistence.restore-failed', result.message);
    return;
  }
  if (saved.delta) device.getDirectoryStore()?.importSnapshot(saved.delta);
  if (saved.ntdsOptions) device.restoreNtdsOptions(saved.ntdsOptions);
  if (saved.replication) device.getReplicationSignals().importState(saved.replication);
  const forest = device.getForest();
  const store = device.getDirectoryStore();
  if (forest && store && saved.forestFsmo) {
    forest.transferFsmoRole('schemaMaster', saved.forestFsmo.schemaMaster);
    forest.transferFsmoRole('domainNamingMaster', saved.forestFsmo.domainNamingMaster);
    const held = store.forestFsmoRoles();
    if (held.schemaMaster !== saved.forestFsmo.schemaMaster) store.transferDomainFsmoRole('SchemaMaster', saved.forestFsmo.schemaMaster);
    if (held.domainNamingMaster !== saved.forestFsmo.domainNamingMaster) store.transferDomainFsmoRole('DomainNamingMaster', saved.forestFsmo.domainNamingMaster);
  }
}

function directoryRestoreOrder(devices: TopologyDeviceExport[]): TopologyDeviceExport[] {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const domainOwner = new Map<string, TopologyDeviceExport>();
  for (const d of devices) {
    const promotion = d.activeDirectory?.promotion;
    if (promotion && promotionKind(promotion) !== 'replica') domainOwner.set(promotion.domainName.toLowerCase(), d);
  }
  const rank = (d: TopologyDeviceExport, visiting: Set<string>): number => {
    const saved = d.activeDirectory;
    if (!saved || visiting.has(d.id)) return 0;
    const promotion = saved.promotion;
    const kind = promotionKind(promotion);
    const dependency = kind === 'childDomain'
      ? domainOwner.get((promotion as { parentDomainName: string }).parentDomainName.toLowerCase())
      : kind === 'replica' && saved.baselineDeviceId ? byId.get(saved.baselineDeviceId) : undefined;
    return dependency ? 1 + rank(dependency, new Set(visiting).add(d.id)) : 0;
  };
  const ranks = new Map(devices.map((d) => [d.id, rank(d, new Set())]));
  return [...devices].sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)!);
}

function captureIpv6(device: EndHost): TopologyIpv6Export | undefined {
  const addresses = device.getPorts().flatMap((port) => port.getIPv6Addresses()
    .filter((entry) => entry.origin === 'static' && !entry.address.isLoopback())
    .map((entry) => ({ iface: port.getName(), address: entry.address.toString(), prefixLength: entry.prefixLength })));
  const table = device.getIPv6RoutingTable();
  const gateway = table.find((route) => route.type === 'default' && route.learnedFrom === undefined)?.nextHop?.toString();
  const routes = table.filter((route) => route.type === 'static').map((route) => ({
    prefix: route.prefix.toString(),
    prefixLength: route.prefixLength,
    ...(route.nextHop === null ? {} : { nextHop: route.nextHop.toString() }),
    iface: route.iface,
    metric: route.metric,
  }));
  if (addresses.length === 0 && gateway === undefined && routes.length === 0) return undefined;
  return {
    ...(addresses.length === 0 ? {} : { addresses }),
    ...(gateway === undefined ? {} : { gateway }),
    ...(routes.length === 0 ? {} : { routes }),
  };
}

function restoreIpv6(device: EndHost, saved: TopologyIpv6Export): void {
  for (const { iface, address, prefixLength } of saved.addresses ?? []) {
    const parsed = IPv6Address.tryParse(address);
    if (parsed !== null && device.getPort(iface)) device.configureIPv6Interface(iface, parsed, prefixLength);
  }
  for (const { prefix, prefixLength, nextHop, iface, metric } of saved.routes ?? []) {
    const network = IPv6Address.tryParse(prefix);
    const gateway = nextHop === undefined ? null : IPv6Address.tryParse(nextHop);
    if (network === null || (nextHop !== undefined && gateway === null)) continue;
    device.addIPv6StaticRoute(network, prefixLength, gateway, iface, metric);
  }
  const router = saved.gateway === undefined ? null : IPv6Address.tryParse(saved.gateway);
  if (router !== null) device.setDefaultGateway6(router);
}

interface Capture {
  readonly peers: Map<string, Equipment>;
  readonly installedAt: number | undefined;
  readonly moment: boolean;
  readonly save: Save;
}

function captureDevice(device: Equipment, twin: Equipment, capture: Capture): TopologyDeviceExport {
  const { peers, installedAt, moment, save } = capture;
  const pos = device.getPosition();
  const entry: TopologyDeviceExport = {
    id: device.getId(),
    type: device.getType(),
    name: device.getName(),
    x: pos.x,
    y: pos.y,
    isPoweredOn: device.getIsPoweredOn(),
    interfaces: device.getPorts().map(captureInterface),
  };
  if (device.getHostname() !== device.getName()) entry.hostname = device.getHostname();

  if (belongsTo('EndHost', device)) {
    const gw = device.getDefaultGateway();
    if (gw) entry.defaultGateway = gw.toString();
    const ipv6 = captureIpv6(device);
    if (ipv6 !== undefined) entry.ipv6 = ipv6;
    const arp = captureStaticArp(device);
    if (arp.length > 0) entry.staticArp = arp;
    const leases = captureDhcpLeases(device);
    if (leases.length > 0) {
      entry.dhcpLeases = leases;
      withoutLeasedAddresses(entry, leases);
    }
  }
  if (belongsTo('EndHost', device) || belongsTo('Router', device)) {
    const statics = device.getRoutingTable()
      .filter((r) => r.type === 'static' && r.nextHop && !('injectedByIpsec' in r));
    if (statics.length > 0) {
      entry.staticRoutes = statics.map((r) => ({
        network: r.network.toString(),
        mask: r.mask.toString(),
        nextHop: r.nextHop!.toString(),
        metric: r.metric,
      }));
    }
  }
  if (belongsTo('LinuxMachine', device) && belongsTo('LinuxMachine', twin)) {
    if (device.hasPackageDatabase()) {
      twin.openPackageDatabase();
      entry.packageDatabase = true;
    }
    const disk = linuxVfs(device).onLocalDisk(() => {
      const present = savableEntries(linuxVfs(device), device);
      const shipped = savableEntries(linuxVfs(twin), device);
      const kept = moment ? present : present.filter(({ configured }) => configured);
      return {
        files: captureLinuxFiles(device, twin, kept, capture),
        directories: captureLinuxDirectories(device, twin, kept),
        symlinks: captureLinuxSymlinks(twin, kept),
        removed: captureLinuxRemovals(device, shipped, moment),
        hardLinks: captureHardLinks(kept, shipped),
        inodes: installedAt === undefined ? undefined : captureInodeTable(kept, installedAt),
      };
    });
    if (disk.files.length > 0) entry.files = disk.files;
    if (disk.directories.length > 0) entry.directories = disk.directories;
    if (disk.symlinks.length > 0) entry.symlinks = disk.symlinks;
    if (disk.removed.length > 0) entry.removedPaths = disk.removed;
    if (disk.hardLinks.length > 0) entry.hardLinks = disk.hardLinks;
    if (disk.inodes !== undefined) save({ form: 'json', content: JSON.stringify(disk.inodes) }, ({ content }) => { entry.inodes = content; });
    const { v4, v6 } = captureIptables(device);
    if (v4) entry.iptablesRules = v4;
    if (v6) entry.ip6tablesRules = v6;
    const bonds = captureLinuxBonds(device);
    if (bonds.length > 0) entry.linuxBonds = bonds;
    const services = captureLinuxServices(device, twin);
    if (services.length > 0) entry.linuxServices = services;
    const kernelAudit = moment ? device.savedKernelAudit() : undefined;
    if (kernelAudit !== undefined) entry.kernelAudit = kernelAudit;
  }
  const oraclePlatformInUse = loadedOraclePlatform();
  const oracle = oraclePlatformInUse?.captureOracleState(device.getId());
  if (oracle) entry.oracle = oracle;
  else if (oraclePlatformInUse?.getRegisteredOracleDatabase(device.getId())) entry.oracleInstalled = true;
  const oracleIdentity = oraclePlatformInUse?.captureOracleIdentity(device.getId());
  if (oracleIdentity) entry.oracleIdentity = oracleIdentity;
  if (device.getSystemClock().isSetManually()) entry.clockOffsetMs = device.getSystemClock().offsetFromSource();
  if (belongsTo('WindowsPC', device) && belongsTo('WindowsPC', twin)) {
    if (belongsTo('WindowsServer', device) && belongsTo('WindowsServer', twin)) {
      const features = captureWindowsFeatures(device, twin);
      if (features) {
        entry.windowsFeatures = features;
        restoreWindowsFeatures(twin, features);
      }
      const directory = captureActiveDirectory(device, twin, peers);
      if (directory) entry.activeDirectory = directory;
      const roles = captureWindowsServerRoles(device, twin);
      if (roles) entry.windowsRoles = roles;
    }
    const openedDisk = <T>(work: () => T): T => device.getFileSystem().withoutInspection(work);
    const files = openedDisk(() => captureWindowsFiles(device, twin, capture));
    if (files.length > 0) entry.files = files;
    const removed = openedDisk(() => captureWindowsRemovals(device, twin));
    if (removed.length > 0) entry.removedPaths = removed;
    const fileSecurity = openedDisk(() => captureWindowsFileSecurity(device, twin, isCapturableWindowsPath, files.map((file) => file.path)));
    const bitLocker = device.bitLocker.export();
    if (bitLocker.length > 0) entry.windowsBitLocker = bitLocker;
    if (fileSecurity) entry.windowsFileSecurity = fileSecurity;
    const shadowCopies = openedDisk(() => device.shadowCopies.saved());
    if (shadowCopies !== undefined) save({ form: 'json', content: exactJson(shadowCopies) }, ({ content }) => { entry.windowsShadowCopies = content; });
    const accounts = captureWindowsAccounts(device, twin);
    if (accounts) entry.windowsAccounts = accounts;
    const certificates = captureWindowsCertificates(device, twin);
    if (certificates) entry.windowsCertificates = certificates;
    const security = captureWindowsSecurityPolicy(device, twin);
    if (security) entry.windowsSecurity = security;
    const domain = device.captureDomainState();
    if (domain) {
      entry.windowsDomain = domain;
      twin.restoreDomainState(domain);
    }
    const dnsServers = device.staticDnsServers();
    if (dnsServers.length > 0) entry.windowsDnsServers = dnsServers;
    const registry = captureRegistry(device, twin);
    if (registry) entry.registry = registry;
    const teams = captureWindowsTeams(device);
    if (teams.length > 0) entry.windowsTeams = teams;
    const capabilities = captureWindowsCapabilities(device, twin);
    if (capabilities) entry.windowsCapabilities = capabilities;
    const services = captureWindowsServices(device, twin);
    if (services.length > 0) entry.windowsServices = services;
    const factoryNumbering = twin.eventLog.recordNumbering();
    const numbering = Object.entries(device.eventLog.recordNumbering()).filter(([log, next]) => next > (factoryNumbering[log] ?? 0));
    if (numbering.length > 0) entry.windowsEventRecordIds = Object.fromEntries(numbering);
    const firewall = captureWindowsFirewallRules(device, twin);
    if (firewall) entry.windowsFirewallRules = firewall;
    const vpnConnections = device.vpnPhonebook.snapshot();
    if (vpnConnections.length > 0) entry.windowsVpnConnections = vpnConnections;
    const scheduledTasks = device.savedScheduledTasks();
    if (JSON.stringify(scheduledTasks) !== JSON.stringify(twin.savedScheduledTasks())) entry.windowsScheduledTasks = scheduledTasks;
  }
  if (belongsTo('Switch', device)) {
    const vlans = captureVlans(device);
    if (vlans.length > 0) entry.vlans = vlans;
    const sp = captureSwitchports(device);
    if (sp.length > 0) entry.switchports = sp;
    const snoop = device._getSnoopingBindings().filter((b) => b.type !== 'static');
    if (snoop.length > 0) entry.dhcpSnoopingBindings = snoop.map((b) => ({ ...b }));
  }
  if (belongsTo('Firewall', device) && device.serialNumber() !== device.factorySerialOf(entry.name)) entry.serialNumber = device.serialNumber();
  if (belongsTo('Firewall', device) && belongsTo('Firewall', twin)) {
    const text = device.getRunningConfig();
    if (text && !sameText(text, twin.getRunningConfig())) entry.runningConfigText = text;
    const saved = device.savedConfiguration();
    if (saved !== null) entry.startupConfigText = saved;
    const held = device.certificateStore();
    const heldState = held === undefined ? {} : pkiStateOf(held);
    if (Object.keys(heldState).length > 0) entry.ciscoPki = heldState;
    const files = device.flashFiles();
    if (files.some(({ content }) => content !== undefined) || files.length !== twin.flashFiles().length) entry.flashFiles = files.map((file) => ({ ...file }));
  }
  if ((belongsTo('Router', device) && belongsTo('Router', twin)) || (belongsTo('Switch', device) && belongsTo('Switch', twin))) {
    const running = device.getRunningConfig();
    if (running && !sameText(running, twin.getRunningConfig())) entry.runningConfigText = running;
    const huaweiKeyPairs = captureHuaweiKeyPairs(device);
    if (huaweiKeyPairs) entry.huaweiKeyPairs = huaweiKeyPairs;
    const ciscoPki = captureCiscoPki(device);
    if (ciscoPki) entry.ciscoPki = ciscoPki;
    const live = device.getCredentialStore();
    const removed = twin.getCredentialStore().list().map((account) => account.name).filter((name) => !live.has(name));
    if (removed.length > 0) entry.removedAccounts = removed;
    const startup = belongsTo('Router', device)
      ? device.getStartupConfigSnapshot()
      : (device as Switch).getStartupConfig();
    const factoryStartup = belongsTo('Router', twin)
      ? twin.getStartupConfigSnapshot()
      : (twin as Switch).getStartupConfig();
    if (startup && !sameText(startup, factoryStartup)) entry.startupConfigText = startup;
  }
  if (moment) {
    const logs = captureDeviceLogs(device);
    if (logs !== undefined) save({ form: 'json', content: JSON.stringify(logs) }, ({ content }) => { entry.logs = content; });
  }
  return entry;
}

interface ExportOptions {
  readonly moment?: 'frozen' | 'timePasses';
}

export function exportTopology(
  projectName: string, deviceInstances: Map<string, Equipment>, connections: Connection[], options: ExportOptions = {},
): TopologyExport {
  return captureTopology(projectName, deviceInstances, connections, options, saveAtOnce);
}

export async function exportTopologyAside(
  projectName: string, deviceInstances: Map<string, Equipment>, connections: Connection[], options: ExportOptions = {},
): Promise<TopologyExport> {
  const [aside] = await Promise.all([SavingAside.ready(), new Promise<void>(afterNextPaint)]);
  try {
    const topology = captureTopology(projectName, deviceInstances, connections, options, aside.save);
    await aside.settled();
    return topology;
  } finally {
    aside.close();
  }
}

function captureTopology(
  projectName: string, deviceInstances: Map<string, Equipment>, connections: Connection[], options: ExportOptions, save: Save,
): TopologyExport {
  const devices: TopologyDeviceExport[] = [];
  const moment = options.moment !== undefined;
  const installed = moment ? installationInstant(deviceInstances.values()) : undefined;
  const capture: Capture = { peers: deviceInstances, installedAt: savedInstant(installed) ?? undefined, moment, save };

  deviceInstances.forEach((device) => {
    const oracleControlFile = loadedOraclePlatform()?.captureOracleControlFile(device.getId());
    const entry = withFactoryTwin(device, (twin) => captureDevice(device, twin, capture));
    if (oracleControlFile) entry.oracleControlFile = oracleControlFile;
    devices.push(entry);
  });

  const conns: TopologyConnectionExport[] = connections.map((c) => {
    const entry: TopologyConnectionExport = {
      sourceDeviceId: c.sourceDeviceId,
      sourceInterfaceId: c.sourceInterfaceId,
      targetDeviceId: c.targetDeviceId,
      targetInterfaceId: c.targetInterfaceId,
      type: c.type,
    };
    const cable = cableOf(deviceInstances, c);
    if (cable) {
      if (!cable.getIsUp()) entry.isUp = false;
      if (cable.getPacketLossRate() > 0) entry.packetLossRate = cable.getPacketLossRate();
      if (cable.getCorruptionRate() > 0) entry.corruptionRate = cable.getCorruptionRate();
      const delay = cable.getArtificialDelayMs();
      if (delay > 0) entry.artificialDelayMs = delay;
      const sourceNetem = netemOfEnd(deviceInstances, c.sourceDeviceId, c.sourceInterfaceId, cable);
      if (sourceNetem) entry.sourceNetem = sourceNetem;
      const targetNetem = netemOfEnd(deviceInstances, c.targetDeviceId, c.targetInterfaceId, cable);
      if (targetNetem) entry.targetNetem = targetNetem;
    }
    return entry;
  });

  return {
    version: 1,
    projectName,
    exportedAt: new Date().toISOString(),
    ...(moment ? { clock: simulationDate().toISOString(), installed } : {}),
    ...(options.moment === 'timePasses' ? { timePasses: true } : {}),
    devices,
    connections: conns,
  };
}

// ── Import ──

export interface ImportResult {
  projectName: string;
  deviceInstances: Map<string, Equipment>;
  connections: Connection[];
  warnings: string[];
}

function nearestExistingOwner(vfs: VirtualFileSystem, path: string): { uid: number; gid: number } {
  for (let dir = path; dir !== '/' && dir !== ''; dir = dir.slice(0, dir.lastIndexOf('/')) || '/') {
    const inode = vfs.resolveInode(dir);
    if (inode) return { uid: inode.uid, gid: inode.gid };
  }
  return { uid: 0, gid: 0 };
}

function restoreLinuxFiles(
  device: LinuxMachine, files: TopologyFileExport[], directories: TopologyDirectoryExport[] = [],
  removedPaths: string[] = [], symlinks: TopologySymlinkExport[] = [],
): void {
  const vfs = linuxVfs(device);
  followSavedAccountNumbers(vfs, (path) => {
    const saved = files.find((file) => file.path === path);
    return saved === undefined ? null : unpackedContent(saved).text;
  });
  for (const path of removedPaths) vfs.rmrf(path);
  for (const d of [...directories].sort((a, b) => a.path.length - b.path.length)) {
    const owner = nearestExistingOwner(vfs, d.path);
    if (!vfs.exists(d.path)) vfs.mkdirp(d.path, d.mode, owner.uid, owner.gid);
    vfs.chown(d.path, d.uid, d.gid);
    vfs.chmod(d.path, d.mode);
    restoreExtendedAttributes(vfs, d.path, d);
  }
  for (const link of symlinks) {
    const parent = link.path.slice(0, Math.max(1, link.path.lastIndexOf('/')));
    const owner = nearestExistingOwner(vfs, link.path);
    if (!vfs.exists(parent)) vfs.mkdirp(parent, 0o755, owner.uid, owner.gid);
    const current = vfs.resolveInode(link.path, false);
    if (current?.type === 'symlink' && current.target === link.target) continue;
    if (current !== null) vfs.rmrf(link.path);
    vfs.createSymlink(link.path, link.target, link.uid, link.gid);
  }
  restoreFileContents(vfs, files.filter((file) => !holdsFormerResolverState(file) && !vfs.isBackedFile(file.path) && !isJournal(file.path)));
  for (const d of directories) if (d.attributes !== undefined) vfs.setInodeFlags(d.path, d.attributes);
}

const FORMER_RESOLVER_HEADING = '# This file is managed by systemd-networkd.\n';

function holdsFormerResolverState(file: TopologyFileExport): boolean {
  return file.path === ETC_RESOLV_CONF && file.content.startsWith(FORMER_RESOLVER_HEADING);
}

function restoreFileContents(vfs: VirtualFileSystem, files: readonly TopologyFileExport[]): void {
  for (const f of files) {
    const owner = f.uid !== undefined && f.gid !== undefined
      ? { uid: f.uid, gid: f.gid }
      : nearestExistingOwner(vfs, f.path);
    try {
      const parent = f.path.slice(0, f.path.lastIndexOf('/')) || '/';
      if (!vfs.exists(parent)) vfs.mkdirp(parent, 0o755, owner.uid, owner.gid);
      if (vfs.lstat(f.path)?.type === 'symlink') vfs.deleteFile(f.path);
      if (!writeSavedFile(vfs, f)) continue;
      vfs.chown(f.path, owner.uid, owner.gid);
      if (f.mode !== undefined) vfs.chmod(f.path, f.mode);
      if (f.mtime !== undefined) vfs.setTimes(f.path, { mtime: f.mtime });
      restoreExtendedAttributes(vfs, f.path, f);
      if (f.attributes !== undefined) vfs.setInodeFlags(f.path, f.attributes);
    } catch { /* unwritable path — skip */ }
  }
}

function restoreSwitchVlans(sw: Switch, devData: TopologyDeviceExport): void {
  if (devData.vlans) {
    for (const v of devData.vlans) sw.createVLAN(v.id, v.name);
  }
  if (devData.switchports) {
    for (const sp of devData.switchports) {
      if (sp.mode === 'trunk') sw.setSwitchportMode(sp.name, 'trunk');
      if (sp.mode === 'access') sw.setSwitchportMode(sp.name, 'access');
      if (sp.accessVlan !== undefined) sw.setSwitchportAccessVlan(sp.name, sp.accessVlan);
    }
  }
}

/**
 * Re-apply a captured `show running-config`/`display current-configuration`
 * text by feeding it, line by line, through the device's own CLI — the same
 * thing a technician typing a paste-config would do. This is what makes
 * ACL/NAT/OSPF/BGP/VLAN trunk-allowed-lists/port-security/etc. survive a
 * topology export → import round-trip: every directive is parsed by the
 * real, already-comprehensive command trie instead of a bespoke re-parser
 * that would only ever understand a hand-picked subset (see
 * `Router._applyConfigText`, which is deliberately narrow — the CLI itself
 * has no such limit). Safe here specifically because this call is a
 * top-level entry point, not a re-entrant call from inside an in-flight
 * `shell.execute()` — unlike `reload`, there is no shared-shell-state
 * re-entrancy risk.
 */
export async function replayVendorConfig(device: Router | Switch, text: string): Promise<void> {
  const wasOff = !device.getIsPoweredOn();
  if (wasOff) device.powerOn();
  await device.loadStartupConfig(() => (device.getOSType() === 'huawei-vrp'
    ? replayVrpConfig(device, text)
    : replayIosConfig(device, text)));
  if (wasOff) device.powerOff();
}

async function replayIosConfig(device: Router | Switch, text: string): Promise<void> {
  const credentials = device.getCredentialStore();
  for (const { name, factoryDefault } of credentials.list()) {
    if (factoryDefault && !text.includes(`\nusername ${name} `)) credentials.remove(name);
  }
  await device.executeCommand('enable');
  for (const line of ciscoConfigReplayLines(text)) await device.executeCommand(line);
}

async function replayVrpConfig(device: Router | Switch, text: string): Promise<void> {
  await device.executeCommand('system-view');
  let isBase = true;
  let interfaceOpen = false;
  let interfaceShut = false;
  const closeInterface = async (): Promise<void> => {
    if (interfaceOpen && !interfaceShut) await device.executeCommand('undo shutdown');
    interfaceOpen = false;
    interfaceShut = false;
  };
  const toBase = async (): Promise<void> => {
    if (isBase) return;
    await device.executeCommand('return');
    await device.executeCommand('system-view');
    isBase = true;
  };

  const viewAtIndent = new Map<number, string>();
  const leaveNestedViews = async (indent: number): Promise<void> => {
    const expected = viewAtIndent.get(indent);
    if (expected === undefined) { viewAtIndent.set(indent, device.getPrompt()); return; }
    for (let depth = 0; depth < MAX_NESTED_VIEWS && device.getPrompt() !== expected; depth++) await device.executeCommand('quit');
    for (const deeper of [...viewAtIndent.keys()]) if (deeper > indent) viewAtIndent.delete(deeper);
  };

  let wasIndented = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line === '!' || line === '#') {
      await closeInterface();
      await toBase();
      wasIndented = false;
      continue;
    }
    const indented = /^\s/.test(raw);
    if (!indented) {
      await closeInterface();
      if (wasIndented) await toBase();
      viewAtIndent.clear();
    } else {
      await leaveNestedViews(raw.length - raw.trimStart().length);
    }
    await device.executeCommand(line);
    if (!indented) {
      isBase = false;
      interfaceOpen = /^interface\s/.test(line);
    } else if (line === 'shutdown') {
      interfaceShut = true;
    }
    wasIndented = indented;
  }
  await closeInterface();
  await device.executeCommand('return');
}

function savedInstant(text: string | undefined): number | null {
  const instant = text === undefined ? NaN : Date.parse(text);
  return Number.isNaN(instant) ? null : instant;
}

function carriesOracle(saved: TopologyDeviceExport): boolean {
  return Boolean(saved.oracle || saved.oracleInstalled || saved.oracleIdentity || saved.oracleControlFile);
}

function installationInstant(devices: Iterable<Equipment>): string | undefined {
  const births = [...devices].flatMap((device) => (belongsTo('LinuxMachine', device) ? [linuxVfs(device).resolveInode(INSTALLED_WITNESS)?.mtime ?? Infinity] : []));
  const first = Math.min(...births);
  return Number.isFinite(first) ? new Date(first).toISOString() : undefined;
}

function installedDevice(saved: TopologyDeviceExport): Equipment {
  const hasOpenSshServer = !(saved.windowsCapabilities?.removed ?? []).includes(OPENSSH_SERVER_CAPABILITY);
  const running = factoryUnitsOf(saved.type);
  const build = (): Equipment => withOpenSshServerInImage(hasOpenSshServer, () => createDevice(saved.type, saved.x, saved.y, saved.name));
  const device = running === undefined ? build() : withUnitsLeftToTheRestoredDisk(running, build);
  device.setName(saved.name);
  device.setHostname(saved.hostname ?? saved.name);
  if (saved.isPoweredOn) device.powerOn();
  else device.powerOff();
  return device;
}

function packedTextsOf({ files = [], inodes, logs, windowsShadowCopies }: TopologyDeviceExport): string[] {
  const contents = files.flatMap(({ encoding, content }) => (encoding === 'deflate' || encoding === 'deflated-nul-runs' ? [content] : []));
  return [...contents, inodes, logs, windowsShadowCopies].filter((text): text is string => typeof text === 'string');
}

interface ReopeningMoment {
  readonly installed: number | null;
  readonly startsAgain: boolean;
}

function restoreLinuxLogs(device: LinuxMachine, devData: TopologyDeviceExport): void {
  restoreFileContents(linuxVfs(device), (devData.files ?? []).filter((file) => underLogRoot(file.path)));
}

function restoreLinuxMachine(device: LinuxMachine, devData: TopologyDeviceExport, { installed, startsAgain }: ReopeningMoment): () => void {
  if (devData.oracle || devData.oracleInstalled) oraclePlatform().initOracleFilesystem(device);
  const factoryTimes = devData.inodes === undefined ? null : factoryTimesOf(linuxVfs(device));
  if (devData.packageDatabase) device.openPackageDatabase();
  if (devData.removedPaths || devData.files || devData.directories || devData.symlinks) {
    restoreLinuxFiles(device, devData.files ?? [], devData.directories ?? [], devData.removedPaths ?? [], devData.symlinks ?? []);
  }
  if (devData.hardLinks) restoreHardLinks(linuxVfs(device), devData.hardLinks);
  const table = devData.inodes === undefined ? null : unpackedInodeTable(devData.inodes);
  const restoreInodes = (): void => {
    if (table !== null && factoryTimes !== null && installed !== null) restoreInodeTable(linuxVfs(device), factoryTimes, table, installed);
  };
  restoreInodes();
  // After the files, because a unit file the lab wrote has to exist
  // before the manager can be asked to enable or start it.
  if (devData.linuxServices) restoreLinuxServices(device, devData.linuxServices);
  if (devData.linuxBonds) restoreLinuxBonds(device, devData.linuxBonds);
  if (startsAgain) device.bootFromRestoredDisk(() => restoreLinuxLogs(device, devData));
  else device.bootFromRestoredDisk(undefined, [...(devData.files ?? []).map(({ path }) => path), ...(devData.removedPaths ?? [])].filter(underLogRoot));
  restoreIptables(device, devData.iptablesRules, devData.ip6tablesRules);
  return restoreInodes;
}

function restoreWindowsMachine(device: WindowsPC, devData: TopologyDeviceExport, idMap: Map<string, Equipment>): void {
  if (devData.windowsFeatures && belongsTo('WindowsServer', device)) restoreWindowsFeatures(device, devData.windowsFeatures);
  if (devData.windowsCapabilities) restoreWindowsCapabilities(device, devData.windowsCapabilities);
  if (devData.activeDirectory && belongsTo('WindowsServer', device)) restoreActiveDirectory(device, devData.activeDirectory, idMap);
  if (devData.files || devData.removedPaths) {
    restoreWindowsFiles(device, devData.files ?? [], devData.removedPaths ?? []);
  }
  if (devData.windowsFileSecurity) restoreWindowsDirectories(device, devData.windowsFileSecurity);
  if (devData.windowsAccounts) restoreWindowsAccounts(device, devData.windowsAccounts);
  if (devData.windowsFileSecurity) restoreWindowsFileSecurity(device, devData.windowsFileSecurity);
  if (devData.windowsBitLocker) device.bitLocker.restore(devData.windowsBitLocker);
  if (devData.windowsSecurity) restoreWindowsSecurityPolicy(device, devData.windowsSecurity);
  if (devData.windowsDomain) device.restoreDomainState(devData.windowsDomain);
  for (const { interface: ifName, servers } of devData.windowsDnsServers ?? []) device.setDnsServers(ifName, servers);
  if (devData.windowsCertificates) restoreWindowsCertificates(device, devData.windowsCertificates);
  if (devData.windowsRoles && belongsTo('WindowsServer', device)) restoreWindowsServerRoles(device, devData.windowsRoles);
  // Services first, registry second: `HKLM:\SYSTEM\CurrentControlSet\
  // Services\<name>` is a projection of the service table, written by
  // the device itself, so restoring a service rewrites part of the
  // hive. Replaying the captured registry afterwards means the machine
  // ends up showing exactly what was saved, projection included.
  if (devData.windowsServices) restoreWindowsServices(device, devData.windowsServices);
  if (devData.windowsEventRecordIds) device.eventLog.resumeNumbering(devData.windowsEventRecordIds);
  if (devData.windowsFirewallRules) {
    restoreWindowsFirewallRules(device, devData.windowsFirewallRules);
  }
  if (devData.windowsVpnConnections) device.vpnPhonebook.restore(devData.windowsVpnConnections);
  if (devData.registry) {
    restoreRegistry(device, devData.registry);
    device.reapplyTimeConfiguration();
  }
  if (devData.windowsTeams) restoreWindowsTeams(device, devData.windowsTeams);
  if (devData.windowsScheduledTasks) device.restoreScheduledTasks(devData.windowsScheduledTasks);
}

export function rehearseSave(type: DeviceType): TopologyDeviceExport {
  return rehearseDevice(type, (device) => {
    const peers = new Map([[device.getId(), device]]);
    const capture: Capture = { peers, installedAt: simulationNowMs(), moment: true, save: saveAtOnce };
    return withFactoryTwin(device, (twin) => captureDevice(device, twin, capture));
  });
}

export function rehearseReopening(saved: TopologyDeviceExport): void {
  const installed = simulationNowMs();
  withUnlistedDevice(() => withSimulationClockHeldAt(installed, () => installedDevice(saved)), (device) => {
    if (belongsTo('LinuxMachine', device)) {
      restoreLinuxMachine(device, saved, { installed, startsAgain: true });
      device.resumeSavedLogs(() => restoreLinuxLogs(device, saved));
    }
    if (belongsTo('WindowsPC', device)) restoreWindowsMachine(device, saved, new Map([[saved.id, device]]));
    if (saved.logs !== undefined) restoreDeviceLogs(device, saved.logs, true);
  });
}

export async function importTopology(json: TopologyExport, drawAhead?: (json: TopologyExport) => Promise<void>): Promise<ImportResult> {
  if (!json || json.version !== 1) {
    throw new Error('Invalid topology file: unsupported version or format');
  }
  await drawAhead?.(json);
  return withTextsUnpackedAhead(json.devices.flatMap(packedTextsOf), () => rebuiltTopology(json));
}

async function rebuiltTopology(json: TopologyExport): Promise<ImportResult> {
  const absent = json.devices.map(({ type }) => type).filter((type) => hasDevicePlatform(type) && !isDevicePlatformLoaded(type));
  if (absent.length > 0) await loadDevicePlatforms(absent);
  if (loadedOraclePlatform() === null && json.devices.some(carriesOracle)) await loadOraclePlatform();

  const warnings: string[] = [];
  const saved = savedInstant(json.clock);
  const installed = savedInstant(json.installed);
  const startsAgain = saved !== null && json.timePasses === true;
  resumeSimulationClockAt(null);
  const clock = saved === null || !startsAgain ? saved : Math.max(saved + USERSPACE_READY_MS, simulationNowMs());
  resumeSimulationClockAt(clock);
  const comesBackAsItWas = clock !== null && !startsAgain;
  resetDeviceCounters();
  resetWireCounters();
  resetForestRegistry();
  Logger.clear();

  for (const devData of json.devices) {
    reserveDeviceName(devData.name);
    for (const ifConfig of devData.interfaces) {
      if (!ifConfig.mac) continue;
      try { MACAddress.reserve(new MACAddress(ifConfig.mac)); } catch { /* malformed address in file */ }
    }
  }

  const idMap = new Map<string, Equipment>();
  const deviceInstances = new Map<string, Equipment>();

  for (const devData of json.devices) {
    const device = clock !== null && installed !== null && !(startsAgain && devData.inodes === undefined)
      ? withSimulationClockHeldAt(installed, () => installedDevice(devData))
      : installedDevice(devData);
    if (clock !== null) resumeSimulationClockAt(clock);

    // Before anything is cabled: the burned-in addresses. A switch that
    // sees a frame the moment a link comes up would otherwise learn the
    // generator's fresh address rather than the saved one.
    for (const ifConfig of devData.interfaces) {
      if (!ifConfig.mac) continue;
      const port = device.getPort(ifConfig.name);
      if (!port) continue;
      try {
        port.setMAC(new MACAddress(ifConfig.mac));
      } catch { /* malformed address in file — keep the generated one */ }
    }

    if (belongsTo('Switch', device)) {
      restoreSwitchVlans(device, devData);
      if (devData.dhcpSnoopingBindings) device._restoreSnoopingBindings(devData.dhcpSnoopingBindings);
    }

    idMap.set(devData.id, device);
    deviceInstances.set(device.getId(), device);
    if (belongsTo('Router', device) || belongsTo('Switch', device)) device.beginStartup();
    if (comesBackAsItWas) awaitSavedLogs(device);
    if (devData.clockOffsetMs !== undefined) device._resumeSystemClock(device.getSystemClockMs() + devData.clockOffsetMs);
    if (belongsTo('Firewall', device) && devData.serialNumber !== undefined) device.keepSerialNumber(devData.serialNumber);
    if (devData.oracleIdentity) oraclePlatform().expectOracleIdentity(device.getId(), devData.oracleIdentity);
  }

  const connections: Connection[] = [];
  const settledDisks: Array<() => void> = [];

  for (const connData of json.connections) {
    const sourceDevice = idMap.get(connData.sourceDeviceId);
    const targetDevice = idMap.get(connData.targetDeviceId);
    if (!sourceDevice || !targetDevice) {
      warnings.push(`Cable ${connData.sourceDeviceId}:${connData.sourceInterfaceId} - ${connData.targetDeviceId}:${connData.targetInterfaceId}: a device of this cable is not in the file`);
      continue;
    }

    const connection = buildConnection(
      sourceDevice, connData.sourceInterfaceId,
      targetDevice, connData.targetInterfaceId,
      connData.type,
    );
    if (!connection) {
      warnings.push(`Cable ${sourceDevice.getName()}:${connData.sourceInterfaceId} - ${targetDevice.getName()}:${connData.targetInterfaceId} was not restored: a port does not exist on this device model, or is already cabled`);
    }
    if (connection) {
      connections.push(connection);
      const cable = sourceDevice.getPort(connData.sourceInterfaceId)?.getCable();
      if (cable) {
        if (connData.packetLossRate !== undefined) cable.setPacketLossRate(connData.packetLossRate);
        if (connData.corruptionRate !== undefined) cable.setCorruptionRate(connData.corruptionRate);
        if (connData.artificialDelayMs !== undefined) {
          cable.setArtificialDelayMs(connData.artificialDelayMs);
        }
        const sourcePort = sourceDevice.getPort(connData.sourceInterfaceId);
        const targetPort = targetDevice.getPort(connData.targetInterfaceId);
        if (sourcePort && connData.sourceNetem) cable.setEgressNetem(sourcePort, connData.sourceNetem);
        if (targetPort && connData.targetNetem) cable.setEgressNetem(targetPort, connData.targetNetem);
        // Last: pulling the cable down is what the other knobs are read
        // through, and setting it first would fight the link-up the
        // connection just produced.
        if (connData.isUp === false) cable.setUp(false);
      }
    }
  }

  for (const devData of directoryRestoreOrder(json.devices)) {
    const device = idMap.get(devData.id);
    if (!device) continue;

    for (const ifConfig of devData.interfaces) {
      const port = device.getPort(ifConfig.name);
      if (!port) continue;

      if (ifConfig.ipAddress && ifConfig.subnetMask && ifConfig.ipAddress !== UNSET_IPV4) {
        const ip = new IPAddress(ifConfig.ipAddress);
        const mask = new SubnetMask(ifConfig.subnetMask);
        if (belongsTo('EndHost', device) || belongsTo('Router', device)) {
          device.configureInterface(ifConfig.name, ip, mask);
        } else {
          port.configureIP(ip, mask);
        }
      }
      if (ifConfig.description !== undefined) {
        port.setDescriptionText(ifConfig.description);
      }
      if (ifConfig.alias !== undefined) port.setAlias(ifConfig.alias);
      if (ifConfig.secondaryIPs && (belongsTo('Router', device) || belongsTo('EndHost', device))) {
        for (const sec of ifConfig.secondaryIPs) {
          try {
            const ip = new IPAddress(sec.ipAddress);
            const mask = new SubnetMask(sec.subnetMask);
            if (belongsTo('Router', device)) device.configureInterface(ifConfig.name, ip, mask, true);
            else device.addSecondaryInterfaceIP(ifConfig.name, ip, mask);
          } catch { /* malformed secondary — skip */ }
        }
      }
      // Physical layer before the admin state, for the same reason as the
      // cable: `setUp(false)` is the last word on the port.
      if (ifConfig.mtu !== undefined) port.setMTU(ifConfig.mtu);
      if (ifConfig.speed !== undefined) port.setSpeed(ifConfig.speed);
      if (ifConfig.duplex !== undefined) port.setDuplex(ifConfig.duplex);
      if (ifConfig.autoNegotiation !== undefined) {
        port.setNegotiationAuto(ifConfig.autoNegotiation);
        port.setAutoNegotiation(ifConfig.autoNegotiation);
      }
      if (ifConfig.bandwidthKbps !== undefined) port.setBandwidthKbps(ifConfig.bandwidthKbps);
      if (ifConfig.delayUs !== undefined) port.setDelayUs(ifConfig.delayUs);
      if (ifConfig.isUp === false) port.setUp(false);
    }

    if (devData.defaultGateway && belongsTo('EndHost', device)) {
      try {
        device.setDefaultGateway(new IPAddress(devData.defaultGateway));
      } catch { /* malformed address in file — skip */ }
    }
    if (devData.ipv6 && belongsTo('EndHost', device)) restoreIpv6(device, devData.ipv6);
    // Static/default routes are also carried in `runningConfigText` (`ip
    // route`/`ip route-static`) — replaying both would duplicate entries in
    // the routing table, so the CLI replay below owns them for Router when
    // present.
    const routesHandledByReplay = belongsTo('Router', device) && !!devData.runningConfigText;
    if (devData.staticRoutes && (belongsTo('EndHost', device) || belongsTo('Router', device)) && !routesHandledByReplay) {
      for (const route of devData.staticRoutes) {
        try {
          device.addStaticRoute(
            new IPAddress(route.network),
            new SubnetMask(route.mask),
            new IPAddress(route.nextHop),
            route.metric,
          );
        } catch { /* malformed route in file — skip */ }
      }
    }
    if (devData.dhcpLeases && belongsTo('EndHost', device)) {
      for (const { interface: ifName, lease } of devData.dhcpLeases) {
        if (device.getPort(ifName)) device.getDHCPClient().restoreLease(ifName, lease);
      }
    }
    if (devData.staticArp && belongsTo('EndHost', device)) {
      for (const arp of devData.staticArp) {
        try {
          device.addStaticARP(
            new IPAddress(arp.ip),
            new MACAddress(arp.mac),
            arp.iface,
          );
        } catch { /* malformed entry — skip */ }
      }
    }
    if (belongsTo('LinuxMachine', device)) {
      const settleDisk = restoreLinuxMachine(device, devData, { installed, startsAgain });
      if (!startsAgain) settledDisks.push(settleDisk);
    }
    if (devData.oracle) oraclePlatform().restoreOracleState(device.getId(), devData.oracle);
    else if (devData.oracleInstalled) oraclePlatform().getOracleDatabase(device.getId());
    if (devData.oracleControlFile) oraclePlatform().restoreOracleControlFile(device.getId(), devData.oracleControlFile);
    if (belongsTo('WindowsPC', device)) restoreWindowsMachine(device, devData, idMap);
    if (belongsTo('Firewall', device) && devData.startupConfigText) device.keepSavedConfiguration(devData.startupConfigText);
    if (belongsTo('Firewall', device) && devData.flashFiles) device.restoreFlashFiles(devData.flashFiles);
    const heldCertificates = belongsTo('Firewall', device) ? device.certificateStore() : undefined;
    if (heldCertificates !== undefined && devData.ciscoPki) restoreKeyPairs(heldCertificates, devData.ciscoPki);
    if (belongsTo('Firewall', device) && devData.runningConfigText) {
      for (const rejected of await device.replayConfig(devData.runningConfigText)) {
        warnings.push(`${device.getName()}: ${rejected.line} -> ${rejected.reply}`);
      }
    }
    if (heldCertificates !== undefined && devData.ciscoPki) {
      restoreTrustpoints(heldCertificates, devData.ciscoPki);
      heldCertificates.restored();
    }
    if (belongsTo('Router', device) || belongsTo('Switch', device)) {
      for (const name of devData.removedAccounts ?? []) device.getCredentialStore().remove(name);
      if (devData.huaweiKeyPairs) restoreHuaweiKeyPairs(device, devData.huaweiKeyPairs);
      if (devData.ciscoPki) restoreCiscoKeyPairs(device, devData.ciscoPki);
    }
    if ((belongsTo('Router', device) || belongsTo('Switch', device)) && devData.runningConfigText) {
      await replayVendorConfig(device, devData.runningConfigText);
      if (devData.ciscoPki) restoreCiscoTrustpoints(device, devData.ciscoPki);
      if (devData.startupConfigText) device._captureStartupConfig(devData.startupConfigText);
    } else if (belongsTo('Router', device) || belongsTo('Switch', device)) {
      await device.loadStartupConfig();
    }
  }

  for (const device of deviceInstances.values()) {
    if (belongsTo('Router', device)) device.reconvergeRouting();
  }

  for (const device of deviceInstances.values()) {
    if (belongsTo('LinuxMachine', device)) device.mountFstabFileSystems();
  }
  for (const device of deviceInstances.values()) {
    if (belongsTo('LinuxMachine', device)) device.reachItsPeersAgain();
  }

  for (const devData of json.devices) {
    const device = idMap.get(devData.id);
    if (startsAgain || !(belongsTo('LinuxMachine', device))) continue;
    if (devData.kernelAudit !== undefined) device.resumeKernelAudit(devData.kernelAudit);
    device.resumeSavedLogs(() => restoreLinuxLogs(device, devData));
  }
  for (const settle of settledDisks) settle();
  for (const devData of json.devices) {
    const device = idMap.get(devData.id);
    if (belongsTo('WindowsPC', device) && devData.windowsShadowCopies !== undefined) {
      const saved = unpackedJson<SavedShadowCopies>(devData.windowsShadowCopies);
      device.getFileSystem().withoutInspection(() => device.shadowCopies.restore(saved));
    }
    if (device !== undefined && devData.logs !== undefined) restoreDeviceLogs(device, devData.logs, startsAgain && devData.isPoweredOn);
    if (device !== undefined && comesBackAsItWas) goOnFromSavedLogs(device);
  }

  return {
    projectName: json.projectName,
    deviceInstances,
    connections,
    warnings,
  };
}

// ── File helpers ──

export function downloadTopologyJSON(topology: TopologyExport): void {
  const json = JSON.stringify(topology, null, 2);
  downloadBlob(
    new Blob([json], { type: 'application/json' }),
    `${topology.projectName.replace(/[^a-zA-Z0-9_-]/g, '_')}.topology.json`,
  );
}

export function openTopologyFile(onChosen?: () => void): Promise<TopologyExport> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.topology.json';

    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        reject(new Error('No file selected'));
        return;
      }
      onChosen?.();

      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(reader.result as string);
          resolve(data);
        } catch {
          reject(new Error('Invalid JSON file'));
        }
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsText(file);
    };

    input.click();
  });
}
