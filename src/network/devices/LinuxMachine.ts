/**
 * LinuxMachine - Abstract base class shared by all simulated Linux devices.
 *
 * Rationale (see `linux_gap.md` §6): a server is a Linux machine.
 * `LinuxPC` and `LinuxServer` differ only by a `LinuxProfile`, not by
 * behavior. `LinuxMachine` hosts all the common machinery:
 *
 *   - port creation from the profile
 *   - `LinuxCommandExecutor` instantiation
 *   - `IpNetworkContext` adapter used by the `ip` command
 *   - `LinuxNetKernel` façade used by future `LinuxCommand` implementations
 *   - `LinuxCommandRegistry` wiring + registration of `CORE_LINUX_COMMANDS`
 *   - `firewallFilter` and the conntrack NAT traversal hooks
 *   - editor / session helpers shared with `Terminal.tsx`
 *   - co-located L7 daemons (`DnsService`) and `IpXfrmContext`
 *
 * ──────────────────────────────────────────────────────────────────────
 * PHASE 3 (current) — `LinuxPC` and `LinuxServer` are now thin shells
 * extending this class. All behavior lives here; the subclasses only
 * provide a `LinuxProfile` and (for `LinuxServer`) two Oracle API
 * pass-throughs. See `linux_gap.md` §9, Phase 3.
 * ──────────────────────────────────────────────────────────────────────
 */

import { registerDeviceFamily } from './deviceFamilies';
import '@/shell/linuxShells';
import { ikePayloadLength } from '../ipsec/exchange/IkeWire';
import { copyRlimits, rlimitOf, setRlimit, type ResourceLimits } from './linux/limits/ResourceLimits';
import { DEFAULT_LISTENER } from '@/database/oracle/listener/ListenerConfiguration';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { listenerUnitName } from '@/database/oracle/listener/ListenerUnit';
import { renderInstalledUnit, type SystemdUnitSpec } from './linux/service/InstalledUnit';
import type { ServiceSocketServer } from './linux/ports/ServiceSocketServer';
import { mentionsNetworkPath } from '@/bash/runtime/ShellConnection';
import { ShellNetworkPort } from './linux/ShellNetworkPort';
import type { ClientProcess, ClientProgram } from '../equipment/HostCapabilities';
import { GoogleAuthenticatorEnrolment } from './linux/otp/GoogleAuthenticator';
import { enrolmentHost } from './linux/commands/iam/OneTimePasswords';
import type { TypedLine } from '@/bash/history/TypedCommand';
import type { UnitEditHost } from './linux/systemd/UnitEdit';
import { plainPrompt, styledPrompt } from '@/bash/runtime/PromptString';
import { restoreKernelAudit, saveKernelAudit } from './linux/audit/tools/LinuxAuditctlHost';
import type { ByteRange } from './linux/VirtualFileSystem';
import { runXfreerdpOn } from './linux/commands/net/Xfreerdp';
import type { XfreerdpOutcome } from '@/network/freerdp/Xfreerdp';
import type { FreeRdpTerminal } from '@/network/freerdp/FreeRdpLog';
import type { ClientFiles } from '@/database/oracle/commands/ClientFiles';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import { CRONTAB_BINARY, CRONTAB_GROUP, CRONTABS_DIRECTORY, NEW_CRONTAB_HELP } from './linux/cron/CronSpool';
import { addStatOverride } from './linux/packages/StatOverrideDatabase';
import { ORACLE_CREATED_DIRECTORY_MODE } from '@/database/oracle/storage/OracleFileModes';
import { DPKG_STATUS_PATH, packageRecords } from './linux/packages/PackageState';
import { aptConfirmationPrompt, aptHostOf } from './linux/packages/AptUpgrade';
import { provisionUpdateNotifierState } from './linux/packages/UpdateNotifierState';
import { LinuxSambaService } from './linux/samba/LinuxSambaService';
import { SAMBA_CONF_PATH, SAMBA_DEFAULT_CONF } from './linux/samba/SambaConfig';
import { WireGuardDevice, WIREGUARD_DEFAULT_MTU } from '../wireguard/WireGuardDevice';
import { undecodedPayload, isUndecodedPayload } from '../core/UndecodedPayload';
import { OtelCollectorService } from './linux/otel/OtelCollectorService';
import { EnvoyService } from './linux/envoy/EnvoyService';
import { HttpDaemonService } from './linux/prometheus/HttpDaemonService';
import { nodeExporterHandler } from '../prometheus/NodeExporter';
import { PrometheusServer, PROMETHEUS_CONFIG_PATH, PROMETHEUS_DEFAULT_CONFIG } from '../prometheus/PrometheusServer';
import { Alertmanager } from '../prometheus/Alertmanager';
import { envoyAdminHandler } from '../prometheus/EnvoyAdmin';
import type { NetSnmpHost } from '../snmp/netsnmp/NetSnmpClient';
import { linuxNetSnmpHost } from './linux/commands/net/NetSnmpHost';
import { hostOperandsOf } from './linux/network/HostOperands';
import { iputilsEchoData } from '../icmp/EchoPayload';
import { asStderrResult, refuseUnknownGnuOption } from './linux/GnuOptionGuard';
import type { UnixStreamConnectOutcome, UnixStreamHandlers } from './linux/syslog/LocalDatagramSockets';
import type { AgentPort } from '@/network/protocols/ssh/agent/AgentService';
import { simulationNowMs } from '@/network/core/SystemClock';
import type { Errno } from '@/network/core/Errno';

import type { LinuxPam } from './linux/pam/LinuxPam';
import { PathClock } from '../core/time/PathClock';
import { TimeZone } from '../core/time/TimeZone';
import { readSshdConfig } from '../protocols/ssh/server/SshdConfigText';
import { tracerouteHostOf, type TracerouteHost } from './linux/commands/net/Traceroute';
import { pingHostOf, type PingHost, type PingTiming } from './linux/commands/net/Ping';
import { arpingHostOf, type ArpingHost } from './linux/commands/net/Arping';
import { EndHost, ARP_MCAST_SOLICIT, ARP_RETRANS_TIME_MS, type PingResult, type ARPEntry, type HostRouteEntry, type RouteRemovalFilter, type HostPolicyRule, type TraceProbeMethod, type TraceSocketOptions, type EchoOptions, type Echo6Options, type EchoRoute, type TcpExchangeSocketOptions, type RouterAdvertisementAcceptance, type DnsExchange, type UdpDelivery, type SealedDatagram, type OpenedDatagram } from './EndHost';
import { classifyIpv4Destination } from '@/network/layers/internet/InternetLayer';
import { LacpAgent } from '@/network/lacp/LacpAgent';
import { selectBundleMember } from '@/network/lacp/loadBalance';
import { adOperPortKey, buildActorState } from '@/network/lacp/types';
import { LinuxBond, renderProcNetBonding, slaveViewFrom, xmitHashToLoadBalance } from './linux/net/LinuxBonding';
import { PortNumber } from '../core/ports/PortNumber';
import { tcpFlagBits, type TcpSegment, type TcpWireOutcome } from '../tcp/types';
import { tcpOptionKindNumber } from '../tcp/TcpOptionsCodec';
import { ipv6PacketBytes } from '../layers/internet/Ipv6Ingress';
import type { UserAccountHost, ShellIdentityHost, FileEditorHost } from '../equipment/HostCapabilities';
import type { PathActor } from './linux/VfsPath';
import { findHostByAddress } from './linux/network/HostLookup';
import { getAddrInfo, lookupFailureText } from './linux/nss/HostLookup';
import { GAI_CONF_PATH, parseGaiConf } from './linux/network/GaiConf';
import { GLIBC_POLICY, type DestinationPolicy } from '../layers/internet/DestinationSelection';
import { LinuxNginxService, type NginxHostFs } from './linux/http/nginx/LinuxNginxService';
import { LinuxRsyncDaemon } from './linux/rsync/LinuxRsyncDaemon';
import { accountsOf } from './linux/rsync/LinuxRsyncClient';
import { apacheProcesses, chronydProcesses, nginxProcesses, dhcpdProcesses, postfixProcesses, unattendedUpgradesProcesses, sshdProcesses } from './linux/service/DaemonProcesses';
import { LinuxTftpdService } from './linux/tftp/LinuxTftpdService';
import { LinuxVsftpdService, VSFTPD_DIED, isVsftpdOops, vsftpdSocket } from './linux/ftp/LinuxVsftpdService';
import { LinuxRadvdService, type RadvdPortView, RADVD_CONFIG_PATH } from './linux/radvd/LinuxRadvdService';
import { LinuxNfsService, EXPORTS_PATH, DEBIAN_EXPORTS_FILE } from './linux/nfs/LinuxNfsService';
import { NfsMountedFileSystem } from '@/network/nfs/NfsMountedFileSystem';
import { NfsClient, TcpRpcTransport } from '@/network/nfs/NfsClient';
import { findEquipmentByIp } from '@/shell/hostResolution';
import { IoPageCache } from './linux/process/IoPageCache';
import type { LinuxProcess } from './linux/process/LinuxProcess';
import { ProcessUsage } from './linux/process/ProcessUsage';
import { LinuxRsyslogDaemon, RSYSLOG_BINARY_MODULES, RSYSLOG_MODULE_DIRECTORY, UNCLEAN_CONFIG_ABORT_TEXT, runFailedText } from './linux/syslog/LinuxRsyslogDaemon';
import { LinuxRsyslogHost } from './linux/syslog/LinuxRsyslogHost';
import { ClockTimers } from './linux/syslog/ClockTimers';
import { forwardAddressOf, reverseNameOf } from './linux/network/ReverseName';
import { createDnsLookupAdapter } from '../smtp/DnsLookupAdapter';
import { maildropDirectory } from './linux/mail/MaildropDirectory';
import { PostfixMailSystem } from './linux/mail/PostfixMailSystem';
import { ownerPidOf } from './linux/network/KernelSocketRows';
import type { PacketOwner } from './linux/netfilter/XtOwner';
import { offsetSecondsIn } from './linux/time/TimezoneDatabase';
import { zoneNamedInEnvironment } from './linux/time/ZoneInfoTree';
import { renameInstalledPostfix } from './linux/mail/PostfixFiles';
import { publicHostKeyPaths, renamedHostKeyComment } from '../protocols/ssh/server/SshdHostKeyFiles';
import { PostfixService } from './linux/mail/PostfixService';
import { LinuxSnmptrapdService, SNMPTRAPD_PROCESS_NAME } from './linux/snmp/LinuxSnmptrapdService';
import { seedMacchangerLists } from './linux/net/MacchangerData';
import { seedWireGuardTools } from '../wireguard/WireGuardFiles';
import { LinuxSnmpdService, SNMPD_PROCESS_NAME } from './linux/snmp/LinuxSnmpdService';
import type { ListenDatagram } from '../snmp/ListenAddress';
import { cmdUname } from './linux/system/SystemInfo';
import { kernelHostname } from './linux/KernelHostname';
import { readResolverIP } from './linux/commands/dns/resolverIP';
import { systemdColorsEnabled, systemdPalette } from './linux/systemd/SystemdColors';
import { journalctlHost } from './linux/journal/LinuxJournalctlHost';
import { runJournalctl } from './linux/journal/JournalctlTool';
import { sessionOfScope, sessionScopeOf, sessionScopeText } from './linux/logind/SessionScope';
import { RSYSLOG_SEEDED_FILES, RSYSLOG_ROTATE_PATH, RSYSLOG_ROTATE_UBUNTU } from './linux/syslog/RsyslogFiles';
import { NtpAgent, type NtpHost } from '../ntp/NtpAgent';
import { sendDynamicUpdate } from '../dns/update/DynamicUpdateClient';
import { LinuxChronyService, CHRONY_CONF_PATH } from './linux/time/LinuxChronyService';
import { CHRONY_KEYS_PATH, CHRONY_KEYS_DEBIAN } from './linux/time/ChronyKeys';
import { LinuxApacheService } from './linux/http/apache/LinuxApacheService';
import type { LinuxCommand } from './linux/commands/LinuxCommand';
import {
  APACHE_CONF, APACHE_CONF_PATH, APACHE_PORTS_CONF, APACHE_PORTS_PATH,
  APACHE_SITES_AVAILABLE, APACHE_SITES_ENABLED, APACHE_DEFAULT_SITE,
  APACHE_DEFAULT_PAGE, APACHE_DOCROOT, APACHE_DEFAULT_MODULES, apacheModuleLoadFile,
  APACHE_ENVVARS, APACHE_ENVVARS_PATH, APACHE_MODS_ENABLED, APACHE_DEFAULT_SSL_SITE,
  APACHE_MODS_AVAILABLE, APACHE_AVAILABLE_MODULES, APACHE_SSL_CONF,
} from './linux/http/apache/ApacheFiles';
import { checkNginxCriticalFiles } from './linux/service/CriticalFiles';
import {
  NGINX_ACCESS_LOG, NGINX_CONF, NGINX_CONF_PATH, NGINX_ERROR_LOG, NGINX_DEFAULT_SITE, NGINX_WELCOME_PAGE,
  NGINX_SITES_AVAILABLE, NGINX_SITES_ENABLED, NGINX_DEFAULT_ROOT, NGINX_DEFAULT_INDEX,
} from './linux/http/nginx/NginxFiles';
import { NGINX_MIME_TYPES, NGINX_MIME_TYPES_PATH } from './linux/http/nginx/NginxMimeTypes';
import type { NssHostEntry, NssStatus } from './linux/nss/types';
import type { TcpStack } from '../tcp/TcpStack';
import type { TcpEcnPolicy } from '../tcp/TcpEcn';
import type { TcpOptionPolicy } from '../tcp/TcpStack';
import type { TcpRetryPolicy } from '../tcp/TcpRetryPolicy';
import {
  LinuxIpv4Settings, LinuxCoreSettings, LinuxKernelSettings, LINUX_KERNEL_KNOBS, LinuxVmSettings, LINUX_VM_KNOBS, LinuxFsSettings, LINUX_FS_KNOBS, LINUX_KERNEL_VECTOR_KNOBS, KernelStringStore, LINUX_CORE_STRING_KNOBS, LINUX_IPV4_KNOBS, LINUX_CORE_KNOBS, LINUX_IPV4_VECTOR_KNOBS, KernelVectorStore, type KernelIpFacts,
} from './linux/LinuxIpv4Settings';
import { IPV4_DEVICE_CONF_KNOBS, Ipv4DeviceConf } from './linux/Ipv4DeviceConf';
import { MTU } from '../core/constants';
import { IPV6_DEVICE_CONF_KNOBS, Ipv6DeviceConf } from './linux/Ipv6DeviceConf';
import { IPV6_NEIGHBOR_CONF_KNOBS, Ipv6NeighborConf } from './linux/Ipv6NeighborConf';
import type { TimerHandle } from '@/events/Scheduler';
import type { NeighborParameters } from './host/NeighborCache';
import type { NDPRouterAdvertisement } from '../core/types';
import { simulatedDigest } from '@/network/dns/dnssec/Digest';
import type { RedirectPolicy } from '../layers/internet/IcmpRedirect';
import { LinuxIpv6Settings, LINUX_IPV6_KNOBS } from './linux/LinuxIpv6Settings';
import type { TcpStream } from '../tcp/types';
import type { TcpOpenAttempt, TcpSocket } from '../tcp/TcpStack';
import { SshConnectionThrottler } from './linux/security/SshConnectionThrottler';
import { HostsFile } from './HostsFile';
import { resolvedHostsLookup } from './linux/net/ResolvedEtcHosts';
import { readResolvedConfig } from './linux/net/ResolvedConfig';
import { parseDnsServerWord } from './linux/net/DnsServerWord';
import { RESOLVED_CONF_DEFAULT_TEXT } from './linux/net/ResolvedDefaults';
import { Port } from '../hardware/Port';
import { TCP_IPV6_HEADER_BYTES, TCP_IP_HEADER_BYTES, clampSynMss } from '../ipsec/TcpMssClamper';
import { Cable } from '../hardware/Cable';
import type { TaggedEthernetFrame } from './Switch';
import { RadiusClientAgent } from '../radius/RadiusClientAgent';
import { RadiusAccountingClient } from '../radius/RadiusAccountingClient';
import { CoaClient } from '../radius/CoaClient';

const RADTEST_SOURCE_PORT = 49999;
const RADCLIENT_ACCT_SOURCE_PORT = 49998;
const RADCLIENT_COA_SOURCE_PORT = 49997;
const RADIUS_UTILS_SOCKET = 'freeradius-utils';
import {
  IPAddress,
  IPv6Address,
  SubnetMask,
  MACAddress,
  type DeviceType,
  type IPv4Packet,
  type IPv6Packet,
  type EthernetFrame,
  type ICMPType,
  type ICMPv6Type,
  type ICMPPacket,
  type ICMPv6Packet,
  icmpTypeNumber,
  icmpv6TypeNumber,
} from '../core/types';

// Linux kernel / userspace
import { LinuxCommandExecutor, afterPrompts, type ForegroundResult, type OracleProgramLaunch, type SudoChallenge } from './linux/LinuxCommandExecutor';
import { INIT_PID, SIGNAL_NUMBERS, type ProcessInfo, type Signal } from './linux/LinuxProcessManager';
import { sampleVmstat } from './linux/system/Vmstat';
import { sampleMpstat, mpstatBanner, type MpstatArgs } from './linux/system/Mpstat';
import { sampleIostatCpu, sampleIostatDevices, iostatBanner, type IostatArgs } from './linux/system/Iostat';
import { sampleDstat, type DstatRateState, type PortByteSnapshot } from './linux/system/Dstat';
import {
  sampleCpuRows as samplePidstatCpu,
  sampleMemoryRows as samplePidstatMemory,
  pidstatBanner,
  type PidstatArgs,
} from './linux/system/Pidstat';
import type { HardwareProfile } from './host/hardware';
import { CONSOLE_TERMINAL, NO_TERMINAL } from './linux/tty/TtyDevice';
import { LinuxShellSession, TtyAllocator } from './linux/shell/LinuxShellSession';
import type { SshClientHandle } from './linux/network/SshClientProcess';
import type { SshPortForward } from './linux/network/SshPortForward';
import type { SshSession as WireSshSession } from '../protocols/ssh/session/SshSession';
import type { ForwardOpening } from '../protocols/ssh/ForwardOpening';
import { SessionWorkQueue } from './host/session/SessionWorkQueue';
import { SessionSwapWindow } from './host/session/SessionSwapWindow';
import type { LinuxProfile } from './linux/LinuxProfile';
import type {
  IpNetworkContext,
  IpInterfaceInfo,
  IpRouteEntry,
  IpNeighborEntry,
  IpMonitorObject,
  NetnsExecResult,
} from './linux/LinuxIpCommand';
import {
  formatIpMonitorLink,
  formatIpMonitorAddr,
  formatIpMonitorRoute,
  formatIpMonitorNeigh,
  netnsExecFailure,
  netnsOpenFailure,
} from './linux/LinuxIpCommand';
import { DnsService } from './linux/LinuxDnsService';
import { Bind9Service } from './linux/bind9/Bind9Service';
import { attachOrderedCapture } from '../hardware/PortTap';
import { settleOrderedDeliveries } from '../hardware/FrameLineage';
import { LinuxDhcpdService } from './linux/dhcp/LinuxDhcpdService';
import { DnsmasqDaemon } from './linux/dnsmasq/DnsmasqDaemon';
import { dhclientPidFor } from './linux/dhcp/DhclientProcess';
import type { DHCPClientLease } from '@/network/dhcp/types';
import { deriveLinkStates, type LinkState } from './linux/net/LinkState';
import type { Netdev } from './linux/net/Netdev';
import { publishNetworkdState, retireNetworkdState, type StateFileOwner } from './linux/net/NetworkdStateFiles';
import { LinuxDhcpd6Service } from './linux/dhcp/LinuxDhcpd6Service';
import { DHCPD6_CONF_PATH, DHCPD6_PID_PATH, DHCPD_CONF_PATH, DHCPD_DEFAULTS_PATH, DHCPD_PID_PATH, seedDhcpdFiles } from './linux/dhcp/DhcpdFiles';
import { seedSnmpdFiles } from './linux/snmp/SnmpdFiles';
import { parseDhcpdInterfaces } from './linux/dhcp/DhcpdConfig';

import { bindDnsUdpServer, DNS_PORT } from '../dns/transport/DnsUdpTransport';

import type { WalletHost } from '../oracle-net/WalletTool';
/** Le listener TNS d'Oracle — §P2c de docs/PRD-Sockets-Une-Seule-Verite.md. */
const TNS_PORT = 1521;
const SSHD_FATAL_STATUS = 255;
const STUB_DEVICE = 'lo';
const LEASE_HOLDING_STATES: ReadonlySet<string> = new Set(['BOUND', 'RENEWING', 'REBINDING']);
import { DnsRcode } from '../dns/wire/DnsHeaderFlags';
import type { DnsMessage } from '../dns/wire/DnsMessage';
import { normalizeDnsName } from '../dns/wire/DnsName';
import { buildLegacyResponseMessage, rrTypeFromName, rrTypeName } from '../dns/compat/DnsWireCompat';
import { buildRecursiveResponse } from '../dns/resolver/RecursiveResponse';
import { findOpt, makeOptRecord } from '../dns/wire/EdnsOptRecord';
import type { DnsQueryOptions } from '../dns/compat/DnsWireCompat';
import { bindDnsTcpServer, unbindDnsTcpServer } from '../dns/transport/DnsTcpTransport';
import { bindDnsTlsServer, unbindDnsTlsServer, DOT_PORT } from '../dns/transport/DnsTlsTransport';
import { LlmnrAgent } from '../llmnr/LlmnrAgent';
import { MdnsAgent } from '../mdns/MdnsAgent';
import { discoverDnssdFiles } from './linux/net/DnssdFiles';
import type { ServiceRegistration } from '../dnssd/types';
import { CrossVendorSshHost } from '../protocols/ssh/server/CrossVendorSshHost';
import { SshdServerConfig } from '../protocols/ssh/server/SshdServerConfig';
import { LinuxUserManagerAuthority } from './linux/network/LinuxUserManagerAuthority';
import { parseResolvConf } from './linux/nss/ResolvConf';
import {
  ResolvedService,
  RESOLVED_CONF_PATH,
  STUB_ADDRESS,
  type ResolverEntryKind,
  type ResolverLinkDeclaration,
  type ResolvedQtype,
  type ResolvedQueryOutcome,
  type UpstreamAnswer,
} from './linux/net/ResolvedService';
import { ETC_RESOLV_CONF, RUN_STUB_RESOLV, RUN_UPSTREAM_RESOLV } from './linux/net/ResolvConfPaths';
import { synthesizeAnswer, type HostAddress, type SynthesisHost } from './linux/net/ResolvedSynthesis';
import { RRType } from '../dns/wire/RRType';
import { DnsValidator, type DnssecStatus } from '../dns/dnssec/DnsValidator';
import type { DsRecordData, ResourceRecord, ResourceRecordData } from '../dns/wire/ResourceRecord';
import { decodeDnsMessage, encodeDnsMessage } from '../dns/wire/DnsMessageCodec';
import type { X509Certificate } from '../pki/X509Certificate';
import type { NatHook, NatHookContext, NatResult, PacketFacts, PacketInfo, LinuxIptablesManager } from './linux/LinuxIptablesManager';
import { ufwConfirmation } from './linux/commands/system/Ufw';
import { UFW_CONF, UFW_INIT_PROGRAM } from './linux/netfilter/UfwPackageFiles';
import { NETFILTER_PERSISTENT_PROGRAM } from './linux/netfilter/NetfilterPersistentPackageFiles';
import { SYSLOG_PRIORITY_NAMES, type XtLogInfo } from './linux/netfilter/XtLog';
import { nfLogIpv4Line, nfLogIpv6Line, type NfLogHook } from './linux/netfilter/NfLogSyslog';
import type { ArrivalMacHeader } from '../layers/link/LinkLayer';
import { KernelRatelimit } from './linux/KernelRatelimit';
import { chooseAddressLayout } from './linux/process/AddressSpace';
import { sourceRouteState } from '../layers/internet/Ipv4Options';
import { connectionTupleOf, type ConnectionState, type ConnectionTuple, type NatTranslation } from './linux/ConnectionTracker';
import { Logger } from '../core/Logger';
import { isIPv4Fragment } from '../core/Ipv4Fragmentation';
import { isMulticastIpv4 } from '../core/ip';
import { rewriteIcmpError, rewriteNatAddress } from '../nat/rewrite';

// Façade + command registry
import type { LinuxNetKernel, RawIpOptions, TracerouteHop } from './linux/LinuxNetKernel';
import type { LinuxCommandContext } from './linux/commands/LinuxCommandContext';
import {
  LinuxCommandRegistry,
  CORE_LINUX_COMMANDS,
  readDhcpLeaseFile,
} from './linux/commands';
import {
  defaultLinuxFormatHelpers,
  type LinuxFormatHelpers,
} from './linux/LinuxFormatHelpers';
import { commandManual, renderHelp } from './linux/commands/LinuxCommandHelp';
import { splitRegistryStdin } from './linux/commands/registryStdin';
import { evaluatePrivilegeRequirement, type PrivilegeRequirement } from './linux/iam/policy/CommandPrivilegePolicy';
import { holdsCapability } from './linux/iam/capabilities/LinuxCapabilities';
import { buildIpCtx, defaultQdiscOf } from './linux/commands/net/Ip';
import { GreAgent, type GreHost } from '../gre/GreAgent';
import type { DHCPClient } from '../dhcp/DHCPClient';
import type { DhcpIpEmission } from '../dhcp/types';
import { ISC_DHCP_EMISSION } from '../dhcp/DhcpIpEmission';
import { LinuxSshServerContext } from '../protocols/ssh/server/LinuxSshServerContext';
import { SshServerHandler } from '../protocols/ssh/server/SshServerHandler';
import { TelnetServerHandler } from '../protocols/telnet/TelnetServerHandler';
import {
  LinuxTelnetServerContext, type LinuxTelnetHost,
} from '../protocols/telnet/LinuxTelnetServerContext';
import { probeSshHostKey } from '../protocols/ssh/SshHostKeyProbe';
import type { SshDaemonPort } from '../protocols/ssh/server/SshDaemonPort';
import { diagnoseSshdConfig } from '../protocols/ssh/server/SshdConfigValidator';
import {
  checkSshdCriticalFiles, checkCommandDependencies, canonicalBinPath, STANDARD_BIN_PATHS,
  commandNotFoundMessage,
} from './linux/service/CriticalFiles';
import { SshSessionTable } from './linux/network/SshSessionTable';
import type { SshSession } from './linux/network/SshSession';
import { renderWho } from './linux/network/whoFormatter';
import { renderW } from './linux/network/wFormatter';
import { loginctlSessionId } from './linux/logind/LogindModel';
import type { LoginctlSessionAction } from './linux/logind/LinuxLogindPlatform';
import type { Signal as ProcessSignal } from './linux/LinuxProcessManager';
import { UtmpSync } from './linux/network/UtmpSync';
import { TcpSocketStateProjection } from '@/network/tcp/TcpSocketStateProjection';
import { TcpdumpCaptureProjection } from './linux/network/TcpdumpCaptureProjection';
import { MasqueradeFlowProjection } from './linux/MasqueradeFlowProjection';
import { LogindStateSync } from './linux/network/LogindStateSync';
import { runTcpdump, type TcpdumpDeps } from './linux/network/tcpdump/TcpdumpProgram';
import type { TcpreplayDeps } from './linux/network/tcpreplay/TcpreplayRunner';
import { formatLocalTime } from './linux/system/SystemInfo';
import { shownOnTerminal, withTrailingNewline, type WrittenChunk } from '@/bash/runtime/OutputLog';
import { decodeEthernetBytes } from '@/network/capture/wire/WireDecoder';
import { attachWireImage } from '@/network/core/WireImage';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { nssCaptureNames } from './linux/network/tcpdump/NssCaptureNames';
import { splitShellWords } from '@/bash/runtime/ShellWords';
import { LINUX_ICMP_ERROR_QUOTE, isICMPErrorMessage, isICMPv6ErrorMessage, type IcmpErrorQuote } from '../core/IcmpErrors';
import { decodeEthernetFrame, makeLoopbackIcmpFrame, makeTcpFrame, type CaptureFrame } from './linux/network/tcpdump/CaptureFrame';
import type { PolkitChallenge } from './linux/interaction/PolkitInteraction';
import type { PolkitDecision } from './linux/polkit/Polkit';
import { buildLinuxInteractionPlan } from './linux/interaction/LinuxInteractionPlanner';
import type { PamDialogue } from './linux/pam/PamDialogue';
import type { CommandInteractionPlan, InteractionPlanContext } from '@/shell/interaction/CommandInteraction';
import { SnmpClientSession, type SnmpClientHost } from '@/network/snmp/SnmpClientSession';
import type { SshKeygenTerminal } from '@/network/protocols/ssh/SshKeygenCommand';
import { SSHD_LISTEN_BACKLOG } from './linux/ports/ListenBacklogs';
import { SystemTrustStore } from './linux/pki/SystemTrustStore';
import { Charon, type CharonHost } from './linux/ipsec/Charon';
import { IPSecEngine } from '../ipsec/IPSecEngine';
import { ipsecEngineHostFor } from '../ipsec/IpsecEngineHost';
import type { IpXfrmContext, IpXfrmOptions } from './linux/xfrm/IpXfrmCommand';
import { parseXfrmMonitor, xfrmEventText } from './linux/xfrm/XfrmMonitor';
import { XfrmDatabase } from './linux/xfrm/XfrmDatabase';
import type { XfrmState } from './linux/xfrm/XfrmTypes';
import type { PolicyElement } from './linux/netfilter/XtPolicy';
import { jobFailedMessage } from './linux/systemd/DependencyGraph';
import type { DaemonLogSeverity } from '../ntp/ChronySelection';
import { sudoRunCommand } from './linux/iam/SudoCommandLine';
import { LinuxPortSelection } from '@/network/layers/transport/EphemeralPorts';

/**
 * Minimal sshd-style glob matcher: `*` matches any sequence including
 * the empty string. Anchored on both sides like OpenSSH's `match_pattern`.
 */
function globMatch(pattern: string, candidate: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp('^' + escaped + '$').test(candidate);
}

/** Parses a DNS server literal as IPv4 or IPv6 (RFC 3596) — `nslookup`/`dig` accept either family as `@server`. */
function parseDnsServerLiteral(literal: string): IPAddress | IPv6Address | null {
  try { return new IPAddress(literal); } catch { /* not IPv4 */ }
  try { return new IPv6Address(literal); } catch { /* not IPv6 */ }
  return null;
}

function readUpstreamAnswer(reply: DnsMessage | null): UpstreamAnswer | null {
  if (!reply) return null;
  return {
    answers: reply.answers, authorities: reply.authorities,
    additionals: reply.additionals.filter((rr) => rr.data.type !== RRType.OPT), rcode: reply.flags.rcode,
  };
}

interface LoginFacts {
  readonly user: string;
  readonly uid: number;
  readonly gid: number;
  readonly home: string;
  readonly shell: string;
}

const UPSTREAM_TIMEOUT_MS = 2000;
const STUB_UDP_PAYLOAD_SIZE = 65494;
const STUB_REFUSED_TYPES: ReadonlySet<number> = new Set([RRType.AXFR, RRType.IXFR, RRType.OPT, RRType.TSIG]);

const LOG_DAEMON_INFO = 30;

// ─── Class ─────────────────────────────────────────────────────────────

const sideOf = (translation: NatTranslation): 'src' | 'dst' => translation.side === 'source' ? 'src' : 'dst';

interface NetworkState {
  routingTable: HostRouteEntry[];
  arpTable: Map<string, ARPEntry>;
  defaultGateway: IPAddress | null;
}

const WEB_SERVER_USER = 'www-data';
const SSHD_REEXEC = '/usr/sbin/sshd -D -R';
const NOBODY: PathActor = { uid: 65534, gid: 65534 };

const CRON_WAKES_AFTER_THE_MINUTE_MS = 1_000;

const INTERPRETER_SHELL = 'bash';

const SMTPD_FIRST_PID = 3100;

export abstract class LinuxMachine extends EndHost
  implements UserAccountHost, ShellIdentityHost, FileEditorHost {
  protected override echoPayload(dataSize: number, pattern?: readonly number[]): readonly number[] {
    return iputilsEchoData(dataSize, this.observationMicros(), pattern);
  }

  private readonly ipv4Settings = new LinuxIpv4Settings();
  private readonly ipv4Vectors = new KernelVectorStore(LINUX_IPV4_VECTOR_KNOBS);
  private readonly coreSettings = new LinuxCoreSettings();
  private readonly kernelSettings = new LinuxKernelSettings();
  private readonly vmSettings = new LinuxVmSettings();
  private readonly fsSettings = new LinuxFsSettings();
  private readonly kernelVectors = new KernelVectorStore(LINUX_KERNEL_VECTOR_KNOBS);
  private readonly coreStrings = new KernelStringStore(LINUX_CORE_STRING_KNOBS);
  private readonly ipv6Settings = new LinuxIpv6Settings();
  private deviceConfStore: Ipv4DeviceConf | null = null;
  private get deviceConf(): Ipv4DeviceConf {
    this.deviceConfStore ??= new Ipv4DeviceConf([...this.ports.keys()]);
    return this.deviceConfStore;
  }
  private ipv6ConfStore: Ipv6DeviceConf | null = null;
  private get ipv6Conf(): Ipv6DeviceConf {
    this.ipv6ConfStore ??= new Ipv6DeviceConf([...this.ports.keys()]);
    return this.ipv6ConfStore;
  }
  protected override ipv6ForwardingEnabled(): boolean {
    return this.ipv6Conf.forwards('all');
  }
  protected override routerAdvertisementAcceptance(portName: string): RouterAdvertisementAcceptance {
    const conf = this.ipv6Conf;
    return {
      accepted: conf.acceptsRouterAdvertisements(portName),
      defaultRouter: conf.learnsDefaultRouter(portName),
      prefixInformation: conf.readsPrefixInformation(portName),
      autoconfigure: conf.autoconfigures(portName),
      routerPreference: conf.readsRouterPreference(portName),
      linkMtu: conf.appliesAdvertisedMtu(portName),
      routeInformation: conf.routeInformationBounds(portName),
    };
  }
  override configureIPv6Interface(ifName: string, address: IPv6Address, prefixLength: number): boolean {
    if (this.ports.get(ifName)?.isIPv6Prohibited()) return false;
    return super.configureIPv6Interface(ifName, address, prefixLength);
  }
  private registerIpv6ConfScope(scope: string): void {
    this.executor.vfs.mkdirp(`/proc/sys/net/ipv6/conf/${scope}`, 0o755, 0, 0);
    for (const knob of IPV6_DEVICE_CONF_KNOBS) {
      this.executor.vfs.registerWritableGeneratedFile(`/proc/sys/net/ipv6/conf/${scope}/${knob.name}`,
        () => `${this.ipv6Conf.get(scope, knob.name)}\n`,
        (text) => {
          const written = this.ipv6Conf.write(scope, knob.name, text);
          if (written && knob.name === 'disable_ipv6') this.applyIpv6Prohibitions();
          return written;
        });
    }
    const port = this.ports.get(scope);
    if (port === undefined) return;
    this.executor.vfs.registerWritableGeneratedFile(`/proc/sys/net/ipv6/conf/${scope}/mtu`,
      () => `${port.getIPv6MTU()}\n`,
      (text) => {
        const value = Number(text.trim());
        if (!Number.isInteger(value) || value < MTU.MIN_IPV6 || value > port.getMTU()) return false;
        port.setIPv6MTU(value);
        return true;
      });
  }
  private registerIpv6NeighborScope(scope: string): void {
    this.executor.vfs.mkdirp(`/proc/sys/net/ipv6/neigh/${scope}`, 0o755, 0, 0);
    for (const knob of IPV6_NEIGHBOR_CONF_KNOBS) {
      this.executor.vfs.registerWritableGeneratedFile(`/proc/sys/net/ipv6/neigh/${scope}/${knob.name}`,
        () => `${this.ipv6NeighborConf.get(scope, knob.name)}\n`,
        (text) => Number(text.trim()) > 0 && this.ipv6NeighborConf.write(scope, knob.name, text));
    }
  }
  private applyIpv6Prohibitions(): void {
    for (const [name, port] of this.ports) {
      const prohibited = this.ipv6Conf.disabled(name);
      if (prohibited === port.isIPv6Prohibited()) continue;
      port.setIPv6Prohibited(prohibited);
      if (prohibited) {
        this.flushIPv6Routes(name);
        continue;
      }
      if (port.isLoopback()) port.configureIPv6(new IPv6Address('::1'), 128);
      else if (port.hasCarrier()) port.enableIPv6();
    }
  }
  protected override redirectPolicy(): RedirectPolicy { return this.deviceConf; }
  private readonly netRatelimit = new KernelRatelimit(5_000, 10, () => this.getSystemClockMs());

  protected override kernelWarning(message: string, priority: 'warning' | 'info' = 'warning'): void {
    if (!this.netRatelimit.admit((missed) => this.executor.logMgr.logKernel('kernel', `net_ratelimit: ${missed} callbacks suppressed`))) return;
    this.executor.logMgr.logKernel('kernel', message, priority);
  }

  protected override rejectsBySourceRoute(portName: string, packet: IPv4Packet, arrival?: ArrivalMacHeader): boolean {
    const martian = this.martianOnInput(portName, packet, this.securityPathOf(arrival).length > 0);
    if (martian === 'source') {
      if (this.deviceConf.logsMartians(portName)) this.logMartianSource(portName, packet, arrival);
      return true;
    }
    if (martian === 'destination') {
      if (this.deviceConf.logsMartians(portName)) {
        this.kernelWarning(`IPv4: martian destination ${packet.destinationIP} from ${packet.sourceIP}, dev ${portName}`);
      }
      return true;
    }
    return this.refusesSourceRouteOption(portName, packet);
  }

  private martianOnInput(portName: string, packet: IPv4Packet, secured: boolean): 'source' | 'destination' | null {
    const source = packet.sourceIP;
    const destination = packet.destinationIP;
    const destinationClass = classifyIpv4Destination(destination);
    if (destinationClass === 'multicast' || destinationClass === 'link-local-multicast') return null;
    const sourceClass = classifyIpv4Destination(source);
    if (sourceClass === 'multicast' || sourceClass === 'link-local-multicast' || sourceClass === 'limited-broadcast') return 'source';
    const sourceIsZero = source.getOctets()[0] === 0;
    if (destinationClass === 'limited-broadcast' || (sourceIsZero && destination.toString() === '0.0.0.0')) return null;
    if (sourceIsZero) return 'source';
    if (destination.getOctets()[0] === 0) return 'destination';
    if (destination.isLoopback()) return 'destination';
    if (source.isLoopback()) return 'source';
    return !secured && this.failsReversePath(portName, packet) ? 'source' : null;
  }

  private failsReversePath(portName: string, packet: IPv4Packet): boolean {
    const mode = this.deviceConf.maximum(portName, 'rp_filter');
    const source = packet.sourceIP;
    if (mode === 0 || classifyIpv4Destination(packet.destinationIP) !== 'unicast') return false;
    const mark = this.deviceConf.usesMarkForSource(portName) ? this.wireguardMarkOf(packet) : 0;
    const best = this.routeByRules(source, packet.destinationIP, undefined, mark)?.route ?? null;
    return best === null || (mode === 1 && best.iface !== portName);
  }

  private logMartianSource(portName: string, packet: IPv4Packet, arrival?: ArrivalMacHeader): void {
    this.kernelWarning(`IPv4: martian source ${packet.destinationIP} from ${packet.sourceIP}, on dev ${portName}`);
    if (arrival === undefined) return;
    const header = [...arrival.destination.toString().split(':'), ...arrival.source.toString().split(':'), '08', '00'];
    this.executor.logMgr.logKernel('kernel', `ll header: 00000000: ${header.map((octet) => octet.toLowerCase()).join(' ')}`, 'warning');
  }

  private refusesSourceRouteOption(portName: string, packet: IPv4Packet): boolean {
    const route = sourceRouteState(packet, (address) => this.isLocalAddress(address));
    if (route.kind === 'absent') return false;
    if (!this.deviceConf.acceptsSourceRoute(portName)) {
      if (this.deviceConf.logsMartians(portName)) {
        this.kernelWarning(`IPv4: source route option ${packet.sourceIP} -> ${packet.destinationIP}`, 'info');
      }
      return true;
    }
    return route.kind === 'malformed' || (route.kind === 'pending' && !this.ipForwardEnabled);
  }

  protected override answersArpFor(port: Port, target: IPAddress, sender: IPAddress): boolean {
    const mode = this.deviceConf.maximum(port.getName(), 'arp_ignore');
    if (mode >= 8) return false;
    if (mode === 1) return !target.isLoopback() && port.ownsIPv4(target);
    if (mode === 3 && target.isLoopback()) return false;
    if (mode === 2) {
      if (target.isLoopback() || !port.ownsIPv4(target)) return false;
      const mask = port.getIPAddress()?.equals(target)
        ? port.getSubnetMask()
        : port.getSecondaryIPs().find((entry) => entry.ip.equals(target))?.mask ?? null;
      return mask !== null && target.isInSameSubnet(sender, mask);
    }
    return super.answersArpFor(port, target, sender);
  }
  private registerDeviceConfScope(scope: string): void {
    this.executor.vfs.mkdirp(`/proc/sys/net/ipv4/conf/${scope}`, 0o755, 0, 0);
    for (const knob of IPV4_DEVICE_CONF_KNOBS) {
      this.executor.vfs.registerWritableGeneratedFile(`/proc/sys/net/ipv4/conf/${scope}/${knob.name}`,
        () => `${this.deviceConf.get(scope, knob.name)}\n`,
        (text) => this.deviceConf.write(scope, knob.name, text));
    }
  }
  protected override addPort(port: Port): void {
    super.addPort(port);
    if (this.deviceConfStore?.addInterface(port.getName())) this.registerDeviceConfScope(port.getName());
    if (this.ipv6ConfStore?.addInterface(port.getName())) {
      this.registerIpv6ConfScope(port.getName());
      this.applyIpv6Prohibitions();
    }
    if (this.ipv6NeighborStore?.addInterface(port.getName())) this.registerIpv6NeighborScope(port.getName());
    this.attachAddrconf(port);
  }
  private addrconfDraws = 0;
  private attachAddrconf(port: Port): void {
    const name = port.getName();
    port.setIPv6AddrconfEnv({
      now: () => this.getSystemClockMs(),
      policy: () => this.ipv6Conf.addrconfPolicy(name),
      random: () => parseInt(simulatedDigest(`${this.name}:${name}:addrconf:${this.addrconfDraws++}`).slice(0, 8), 16) / 0x100000000,
      disableTemporaryAddresses: () => { this.ipv6Conf.set(name, 'use_tempaddr', -1); },
    });
  }
  private setIpForwarding(enabled: boolean): void {
    const changed = this.ipForwardEnabled !== enabled;
    this.ipForwardEnabled = enabled;
    if (changed) this.deviceConf.forwardingChanged(enabled);
  }
  protected get defaultTTL(): number { return this.ipv4Settings.defaultTtl; }
  protected override get ipv6FragmentTimeoutMs(): number { return this.ipv6Settings.fragmentTimeoutMs; }
  protected override get ipv6FragmentHighThresholdBytes(): number {
    return this.ipv6Settings.fragmentHighThresholdBytes;
  }
  mayBindAddress(address: IPAddress): boolean { return this.isLocalAddress(address) || this.ipv4Settings.bindsNonlocal; }

  getKernelIpFacts(): KernelIpFacts { return this.ipv4Settings.kernelIpFacts(this.ipForwardEnabled); }
  protected override dhcpIpEmission(): DhcpIpEmission { return ISC_DHCP_EMISSION; }
  protected override get defaultHopLimit(): number { return 64; }
  protected override hopLimitTowards(destination: IPv6Address): number {
    const route = this.resolveIPv6Route(destination);
    return this.ipv6Conf.hopLimit(route === null ? 'default' : route.port.getName());
  }
  protected override adoptAdvertisedLinkParameters(portName: string, advertisement: NDPRouterAdvertisement): void {
    this.ipv6Conf.adoptAdvertisedHopLimit(portName, advertisement.curHopLimit);
    this.ipv6NeighborConf.adoptAdvertised(portName, advertisement.reachableTime, advertisement.retransTimer);
    for (const option of advertisement.options) {
      if (option.optionType === 'rdnss') {
        for (const address of option.addresses) {
          const text = address.isLinkLocal() ? `${address.toString()}%${portName}` : address.toString();
          this.adoptResolverEntry(portName, 'servers', text, option.lifetime);
        }
      } else if (option.optionType === 'dnssl') {
        for (const domain of option.domains) {
          this.adoptResolverEntry(portName, 'domains', domain, option.lifetime);
        }
      }
    }
  }
  private readonly resolverEntryTimers = new Map<string, TimerHandle>();
  private readonly raResolverEntries = new Map<string, Record<ResolverEntryKind, Set<string>>>();
  private adoptResolverEntry(iface: string, kind: ResolverEntryKind, value: string, lifetimeSec: number): void {
    const scheduler = this.getScheduler();
    const key = `${kind}:${iface}:${value}`;
    const armed = this.resolverEntryTimers.get(key);
    if (armed !== undefined) scheduler.clear(armed);
    this.resolverEntryTimers.delete(key);
    if (lifetimeSec === 0) {
      this.withdrawAdvertisedResolverEntry(iface, kind, value);
      return;
    }
    const learned = this.raResolverEntries.get(iface) ?? { servers: new Set(), domains: new Set() };
    learned[kind].add(value);
    this.raResolverEntries.set(iface, learned);
    this.syncResolvedLink(iface);
    if (lifetimeSec === 0xffffffff) return;
    this.resolverEntryTimers.set(key, scheduler.setTimeout(() => {
      this.resolverEntryTimers.delete(key);
      this.withdrawAdvertisedResolverEntry(iface, kind, value);
    }, lifetimeSec * 1000));
  }
  private withdrawAdvertisedResolverEntry(iface: string, kind: ResolverEntryKind, value: string): void {
    if (this.raResolverEntries.get(iface)?.[kind].delete(value)) this.syncResolvedLink(iface);
  }
  protected override neighborParameters(iface: string): NeighborParameters {
    return this.ipv6NeighborConf.parameters(iface);
  }
  private ipv6NeighborStore: Ipv6NeighborConf | null = null;
  private get ipv6NeighborConf(): Ipv6NeighborConf {
    this.ipv6NeighborStore ??= new Ipv6NeighborConf([...this.ports.keys()]);
    return this.ipv6NeighborStore;
  }
  protected override get udpDiscoversPathMtu(): boolean { return true; }
  protected override tcpConnectDestination(remoteIp: string): string {
    return remoteIp === '0.0.0.0' ? '127.0.0.1' : remoteIp === '::' ? '::1' : remoteIp;
  }

  protected override get tcpEcnPolicy(): TcpEcnPolicy { return this.ipv4Settings.ecnPolicy; }
  protected override get tcpEcnFallsBack(): boolean { return this.ipv4Settings.ecnFallsBack; }
  protected override get tcpOptionPolicy(): TcpOptionPolicy { return this.ipv4Settings.optionPolicy; }
  protected override get tcpRestartsAfterIdle(): boolean { return this.ipv4Settings.restartsAfterIdle; }
  protected override get tcpTimeWaitReuse(): number { return this.ipv4Settings.timeWaitReuse; }
  protected override get tcpFinWaitTimeoutMs(): number { return this.ipv4Settings.finWaitTimeoutMs; }
  protected override get tcpRetryPolicy(): TcpRetryPolicy { return this.ipv4Settings.retryPolicy; }
  protected override get tcpListenBacklogLimit(): number { return this.coreSettings.listenBacklogLimit; }

  /** Active profile — describes the "flavor" of this Linux machine. */
  public readonly profile: LinuxProfile;

  /** Kernel services: VFS, users, iptables, services, processes. */
  protected readonly executor: LinuxCommandExecutor;

  runHostCommandSync(line: string): string {
    return this.executor.execute(line);
  }

  hostCommandExitCode(): number {
    return this.executor.lastExitCode;
  }

  /** MaxStartups-style brute-force throttler for inbound SSH. */
  readonly sshThrottler = new SshConnectionThrottler();

  /** Narrow façade over the L2/L3 stack, handed to every command. */
  protected readonly net: LinuxNetKernel;

  /** Format helpers (ping/traceroute/ifconfig). */
  protected readonly fmt: LinuxFormatHelpers = defaultLinuxFormatHelpers;

  protected readonly trustStore: SystemTrustStore;

  addTrustedCertificateAuthority(cert: X509Certificate): void {
    this.trustStore.trust(cert);
  }

  /** Registry of network-aware commands handled before the bash interpreter. */
  protected readonly commands: LinuxCommandRegistry;

  /** XFRM (IPsec) SAD/SPD — consumed by `ip xfrm state/policy`. */
  readonly xfrm = new XfrmDatabase({
    nowMs: () => simulationNowMs(),
    staticEngine: () => this.staticSaEngine(),
  });
  private staticSaEngineInstance: IPSecEngine | null = null;
  private readonly securityPaths = new WeakMap<ArrivalMacHeader, readonly XfrmState[]>();
  protected xfrmCtx: IpXfrmContext = {
    database: this.xfrm,
    names: {
      protocolNumber: (name) => nssCaptureNames(this.executor.nss).protocolNumber(name),
      protocolName: (number) => nssCaptureNames(this.executor.nss).protocolName(number),
    },
    hasDevice: (name) => this.ports.has(name),
    clockText: (epochMs) => this.xfrmClockText(epochMs),
  };

  /** Stable ifindex assignment; seeded lazily, never recomputed from list position. */
  private ifIndexMap: Map<string, number> | null = null;
  private nextIfIndex = 2;

  /** GRE tunnel engine backing `ip tunnel`; inbound decap wired via EndHost.greAgent. */
  private readonly greAgentInstance: GreAgent;

  /** Interfaces created via `ip link add` — deletable, unlike profile-provisioned NICs. */
  private readonly virtualInterfaces: Set<string> = new Set();

  /** 802.1Q sub-interfaces created via `ip link add ... type vlan`: name → {parent, vid}. */

  /** Network namespaces created via `ip netns add` — each holds its own routing/ARP state. */
  private readonly netNamespaces: Map<string, NetworkState> = new Map();

  /** DNS daemon (dnsmasq) — active when the machine runs as a DNS server. */
  public readonly dnsService: DnsService = new DnsService();

  public readonly bind9: Bind9Service;
  public readonly dhcpd: LinuxDhcpdService;
  public readonly dnsmasq: DnsmasqDaemon;
  public readonly dhcpd6: LinuxDhcpd6Service;

  /** Configured DNS resolver IP (from /etc/resolv.conf). */

  protected readonly radiusHost: ReturnType<LinuxMachine['buildRadiusHost']>;
  readonly charon: Charon;
  private charonPid: number | null = null;
  protected readonly radtestClient: RadiusClientAgent;
  protected readonly radacctClient: RadiusAccountingClient;
  protected readonly coaClient: CoaClient;

  constructor(
    type: DeviceType,
    name: string,
    x: number,
    y: number,
    profile: LinuxProfile,
  ) {
    super(type, name, x, y);
    // Defensive copy — LINUX_PC_PROFILE / LINUX_SERVER_PROFILE are
    // module-level singletons; mutating them via setHostname would
    // leak across every device created from the same profile.
    this.profile = { ...profile };

    // 1. Ports
    this.createPortsFromProfile();
    this.nameAdaptersAfterPorts();

    // 2. Kernel / userspace — the executor shares this host's hardware
    //    inventory, lifecycle and system identity so lscpu / free / /proc /
    //    uptime / uname / hostnamectl stay coherent with the device.
    this.executor = new LinuxCommandExecutor(
      profile.isServer, this.hardware, this.lifecycle, this.identity, this.hostname,
    );
    // Wire the socket table before the event bus: the reactive
    // ServicePortProjection created in attachEventBus needs the table.
    this.socketTable.setEphemeralRange(32768, 60999);
    this.tcpv2.setEphemeralRange(32768, 60999);
    this.tcpv2.setPortSelection(new LinuxPortSelection());
    this.enableUdpLite();
    this.executor.setLocalDevice(this);
    this.executor.attachTtyDevices((name) => (name === CONSOLE_TERMINAL && this.executor.defaultTty.name === name ? this.executor.defaultTty : this.tty.device(name)));
    this.sessionTable.shareTerminalsWith((name) => this.tty.device(name) !== undefined);
    this.executor.bindClock({
      monotonic: () => this.getMonotonicClockMs(),
      wall: () => this.getSystemClockMs(),
      step: (deltaMs) => PathClock.wait(deltaMs),
      set: (epochMs) => this._setSystemClock(epochMs),
      detach: () => PathClock.detach(),
    });
    this.executor.bindKernelHostname({
      read: () => this.getHostname(),
      write: (name) => this.setKernelHostname(name),
    });
    this.executor.setSocketTable(this.socketTable);
    // §F9.3 — le plafond de descripteurs s'applique aux sockets, et il est
    // compté sur la même table que celle que `/proc/<pid>/fd` affiche.
    this.socketTable.setDescriptorGuard((pid) =>
      this.executor.processMgr.canOpenDescriptor(pid, this.executor.descriptorSourcesFor(pid)));
    this.executor.vfs.mkdirp('/proc/sys/net/ipv4', 0o755, 0, 0);
    this.executor.vfs.registerWritableGeneratedFile('/proc/sys/net/ipv4/ip_local_port_range',
      () => {
        const { min, max } = this.tcpv2.getEphemeralRange();
        return `${min}\t${max}\n`;
      },
      (text) => this.applyLocalPortRange(text));
    this.executor.vfs.registerWritableGeneratedFile('/proc/sys/net/ipv4/ip_forward',
      () => `${this.ipForwardEnabled ? 1 : 0}\n`,
      (text) => {
        this.setIpForwarding(text.trim() === '1');
        return true;
      });
    for (const scope of this.deviceConf.scopes()) this.registerDeviceConfScope(scope);
    for (const scope of this.ipv6Conf.scopes()) this.registerIpv6ConfScope(scope);
    for (const scope of this.ipv6NeighborConf.scopes()) if (scope !== 'all') this.registerIpv6NeighborScope(scope);
    this.executor.setPortBindingPolicy(this.portBindingPolicy);
    this.executor.vfs.registerWritableGeneratedFile('/proc/sys/net/ipv4/ip_unprivileged_port_start',
      () => `${this.portBindingPolicy.unprivilegedPortStart}\n`,
      (text) => this.executor.applyUnprivilegedPortStart(Number(text.trim())));
    for (const knob of LINUX_IPV4_KNOBS) {
      this.executor.vfs.registerWritableGeneratedFile(`/proc/sys/net/ipv4/${knob.name}`,
        () => `${this.ipv4Settings.get(knob.name)}\n`,
        (text) => this.ipv4Settings.write(knob.name, text));
    }
    for (const knob of LINUX_IPV4_VECTOR_KNOBS) {
      this.executor.vfs.registerWritableGeneratedFile(`/proc/sys/net/ipv4/${knob.name}`,
        () => `${this.ipv4Vectors.text(knob.name)}\n`,
        (text) => this.ipv4Vectors.write(knob.name, text));
    }
    this.executor.vfs.mkdirp('/proc/sys/net/ipv6', 0o755, 0, 0);
    for (const knob of LINUX_IPV6_KNOBS) {
      this.executor.vfs.registerWritableGeneratedFile(`/proc/sys/net/ipv6/${knob.name}`,
        () => `${this.ipv6Settings.get(knob.name)}\n`,
        (text) => this.ipv6Settings.write(knob.name, text));
    }
    this.trustStore = new SystemTrustStore(this.executor.vfs);
    this.trustStore.provision();
    this.executor.vfs.mkdirp('/proc/sys/kernel/yama', 0o555, 0, 0);
    this.executor.vfs.mkdirp('/proc/sys/vm', 0o555, 0, 0);
    this.executor.vfs.mkdirp('/proc/sys/fs', 0o555, 0, 0);
    for (const knob of LINUX_KERNEL_KNOBS) {
      this.executor.vfs.registerWritableGeneratedFile(`/proc/sys/kernel/${knob.name}`,
        () => `${this.kernelSettings.get(knob.name)}\n`,
        (text) => {
          if (!this.kernelSettings.write(knob.name, text)) return false;
          if (knob.name.startsWith('printk_ratelimit')) this.executor.auditRules.limitPrintk(this.kernelSettings.get('printk_ratelimit'), this.kernelSettings.get('printk_ratelimit_burst'));
          return true;
        });
    }
    for (const knob of LINUX_FS_KNOBS) {
      this.executor.vfs.registerWritableGeneratedFile(`/proc/sys/fs/${knob.name}`,
        () => `${this.fsSettings.get(knob.name)}\n`,
        (text) => this.fsSettings.write(knob.name, text));
    }
    for (const knob of LINUX_VM_KNOBS) {
      this.executor.vfs.registerWritableGeneratedFile(`/proc/sys/vm/${knob.name}`,
        () => `${this.vmSettings.get(knob.name)}\n`,
        (text) => this.vmSettings.write(knob.name, text));
    }
    for (const knob of LINUX_KERNEL_VECTOR_KNOBS) {
      this.executor.vfs.registerWritableGeneratedFile(`/proc/sys/kernel/${knob.name}`,
        () => `${this.kernelVectors.text(knob.name)}\n`,
        (text) => this.kernelVectors.write(knob.name, text));
    }
    this.executor.vfs.mkdirp('/proc/sys/net/core', 0o755, 0, 0);
    for (const knob of LINUX_CORE_KNOBS) {
      this.executor.vfs.registerWritableGeneratedFile(`/proc/sys/net/core/${knob.name}`,
        () => `${this.coreSettings.get(knob.name)}\n`,
        (text) => this.coreSettings.write(knob.name, text));
    }
    for (const knob of LINUX_CORE_STRING_KNOBS) {
      this.executor.vfs.registerWritableGeneratedFile(`/proc/sys/net/core/${knob.name}`,
        () => `${this.coreStrings.get(knob.name)}\n`,
        (text) => this.coreStrings.write(knob.name, text));
    }
    this.executor.vfs.registerWritableGeneratedFile('/proc/sys/net/ipv4/icmp_echo_ignore_broadcasts',
      () => `${this.ignoresBroadcastEcho() ? 1 : 0}\n`,
      (text) => {
        this.setIgnoresBroadcastEcho(text.trim() === '1');
        return true;
      });
    this.executor.processMgr.setAddressLayoutChooser(() => chooseAddressLayout(this.kernelSettings.get('randomize_va_space')));
    const booleanKnob = (path: string, read: () => boolean, write: (on: boolean) => void): void => {
      this.executor.vfs.registerWritableGeneratedFile(path, () => `${read() ? 1 : 0}\n`, (text) => {
        const value = text.trim();
        if (value !== '0' && value !== '1') return false;
        write(value === '1');
        return true;
      });
    };
    booleanKnob('/proc/sys/net/ipv4/icmp_echo_ignore_all', () => this.ignoresEveryEcho(), (on) => this.setIgnoresEveryEcho(on));
    booleanKnob('/proc/sys/net/ipv4/icmp_ignore_bogus_error_responses', () => this.ignoresBogusIcmpErrors(), (on) => this.setIgnoresBogusIcmpErrors(on));
    this.executor.setSessionTable(this.sessionTable);
    this.executor.setLoginctlAction(this.buildLoginctlAction());
    this.executor.setSshHostKeyProbe((ip, port, hostKeyAlgorithms) =>
      probeSshHostKey(this.tcpv2.connect(ip, port) as unknown as TcpStream | null, hostKeyAlgorithms));
    // Un montage réseau tient tant que son serveur est là. Aucun protocole
    // NFS n'est implémenté ; ce qui décide, c'est le fait physique que le
    // simulateur connaît vraiment — la machine est-elle encore atteignable
    // à travers les câbles depuis celle-ci (docs/PRD-Pannes.md §F5.7).
    this.executor.mountServerReachable = (host: string) =>
      findHostByAddress(host, this.executor.vfs, this) !== null;
    this.executor.streamConnector = (destination, port) => {
      const socket = this.tcpv2.connect(destination, port);
      const stream = socket as unknown as TcpStream | null;
      return socket === null || socket.state !== 'established' || stream === null ? null : {
        write: (bytes) => stream.write(String.fromCharCode(...bytes)),
        close: () => stream.close(),
      };
    };
    this.executor.datagramSender = (destination, port, payload) => this.sendUdpDatagram({
      destination: new IPAddress(destination),
      destinationPort: port,
      sourcePort: this.allocateEphemeralPort(),
      payload,
      payloadBytes: payload.length,
    });
    this.executor.setEphemeralRangeApplier((min, max) => this.tcpv2.setEphemeralRange(min, max));
    this.executor.setEphemeralPoolFreeChecker(() => this.tcpv2.hasFreeEphemeralPort());
    const utmpSync = new UtmpSync(this.executor.vfs);
    utmpSync.bindKernelRelease(() => this.executor.identity.kernel.release);
    utmpSync.bindUidResolver((user) => this.executor.userMgr.getUser(user)?.uid);
    utmpSync.bootstrap();
    if (this.executor.lifecycle.bootedAt()) {
      utmpSync.appendRebootMark(this.executor.lifecycle.bootedAt()!);
    }
    this.sessionTable.setClock(() => this.executor.simulatedDate());
    this.sessionTable.attachUtmp(utmpSync);
    this.utmpSync = utmpSync;
    this.executor.setUtmpSync(utmpSync);
    // Real Linux establishes the tty1 console login at boot (agetty/login),
    // not lazily on the first `who`/`w`/`last` invocation — materialising
    // it here keeps /var/log/wtmp's entry count stable across the boot
    // sequence instead of growing as a side effect of a monitoring command.
    this.ensureLocalConsoleSession();
    this.executor.attachPowerSupply({ cut: () => this.powerOff(), restore: () => this.powerOn() });
    const logindSync = new LogindStateSync(this.executor.vfs);
    logindSync.bootstrap();
    this.logindSync = logindSync;
    this.executor.setLinkStateSource((name) => {
      const port = this.ports.get(name);
      return port === undefined ? null : { adminUp: port.getIsUp(), carrier: port.hasCarrier() };
    });
    this.executor.attachEventBus(this.getBus(), this.id);
    // Mirror TcpStack state transitions into the kernel-visible socket
    // table so `ss -tan` / `netstat -tan` show ESTABLISHED → FIN-WAIT →
    // TIME-WAIT during a real handshake/close, and feed the per-device
    // packet log so `tcpdump` shows the SYN/SYN-ACK/ACK/FIN bytes the
    // simulated stack actually exchanges.
    this.bindProjections();
    this.syncHostnameFiles(this.hostname);

    // 3. Network façade (closes over protected EndHost members)
    this.net = this.buildNetKernel();
    const greHost: GreHost = {
      id: this.id, name: this.name,
      getHostname: () => this.getHostname(),
      getPort: (n: string) => this.getPort(n),
      getPorts: () => this.getPorts(),
      sendFrame: (p: string, f: EthernetFrame) => { this.sendFrame(p, f); },
      sendIpv4Packet: (request) => this.sendIpv4Packet(request),
    };
    this.greAgentInstance = new GreAgent(greHost, () => this.getBus());
    this.greAgentInstance.start();
    this.greAgent = this.greAgentInstance;
    this.executor.setIpNetworkContext(buildIpCtx(this.net, this.xfrmCtx, this.greAgentInstance,
      undefined, undefined, undefined, () => this.executor.userMgr.currentUid, () => defaultQdiscOf(this.executor.vfs)));
    // NSS `dns` source resolves through real UDP/53 once resolv.conf
    // names a non-loopback server (loopback = systemd-resolved stub,
    // modelled by the legacy fallback).
    this.executor.dnsNss.setWireResolver({
      nameservers: () => {
        const content = this.executor.readFile(ETC_RESOLV_CONF) ?? '';
        return [...content.matchAll(/^\s*nameserver\s+(\S+)/gm)]
          .map(m => m[1])
          // Le stub répond pour de vrai désormais : son adresse passe.
          // Les autres bouclages restent filtrés, faute de service.
          .filter(ip => ip === STUB_ADDRESS || !ip.startsWith('127.'))
          .slice(0, 3);
      },
      searchDomains: () => {
        const content = this.executor.readFile(ETC_RESOLV_CONF) ?? '';
        return parseResolvConf(content).search;
      },
      ndots: () => {
        const content = this.executor.readFile(ETC_RESOLV_CONF) ?? '';
        return parseResolvConf(content).ndots;
      },
      query: (serverIp, name, qtype) => {
        const server = parseDnsServerLiteral(serverIp);
        if (!server) return null;
        return this.queryDnsServerSync(server, name, qtype);
      },
      queryAsync: async (serverIp, name, qtype) => {
        const server = parseDnsServerLiteral(serverIp);
        if (!server) return null;
        return this.queryDnsServer(server, name, qtype);
      },
    });
    // Cabled hosts resolve names over the wire (no registry scan); and
    // background-job liveness rides a real TCP probe, not bus events.
    this.executor.dnsNss.setCabledProbe(
      () => this.getPorts().some((p) => p.getCable() !== null),
    );
    this.executor.setWireProbe((ip, port) => {
      try {
        return ip.includes(':')
          ? this.tcpConnectOutcome6(new IPv6Address(ip), port)
          : this.tcpConnectOutcome(new IPAddress(ip), port);
      } catch { return 'timeout'; }
    });
    this.executor.setTcpConnector((host, port) => this.tcpConnect(host, port));
    this.executor.setShellNetwork(new ShellNetworkPort(this.executor, this.net));

    // 4. Command registry
    this.commands = new LinuxCommandRegistry();
    this.registerCoreCommands();
    this.registerDeviceCommands();

    // Bridge registry commands (named-checkconf, named-checkzone, ...) into
    // bash-script execution — the executor's own switch-based dispatch has
    // no visibility into this registry, so without this a script running
    // `named-checkconf` sees "command not found" even though the same
    // command works fine typed directly at the prompt.
    this.executor._registryCommandHook = (cmd, args, stdin, outputPiped = false, typedAs = cmd) => {
      const registered = this.commands.get(cmd);
      if (!registered || !registered.needsNetworkContext) return null;
      const unavailable = this.registryDependencyFailure(registered, cmd, INTERPRETER_SHELL);
      if (unavailable) return unavailable;
      const { argv, input } = splitRegistryStdin(registered, args, stdin);
      const optionRefusal = refuseUnknownGnuOption(cmd, argv);
      if (optionRefusal) return asStderrResult(optionRefusal);
      if (registered.runWithStatusSync) {
        return registered.runWithStatusSync(this.buildCommandContext(outputPiped, typedAs), argv, input);
      }
      if (registered.opensWireSession === true) return null;
      const result = registered.run(this.buildCommandContext(outputPiped, typedAs), argv, input);
      if (result instanceof Promise) return null;
      return { output: result, exitCode: this.inferRegistryExitCode(cmd, result) };
    };
    this.executor.registryReadsStdin = (name) => {
      const registered = this.commands.get(name);
      return registered?.needsNetworkContext ? registered.readsStdin === true : null;
    };
    this.executor._registryPrivilegeHook = (cmd) => this.commands.get(cmd)?.privilege;
    this.executor.registeredManual = (name) => {
      const command = this.commands.get(name);
      return command?.help ? commandManual(command) : null;
    };
    this.executor.registeredCommandNames = () => this.commands.list()
      .filter(c => this.commandIsInstalled(c)).map(c => c.name);

    // 5. Initialise SSH server config files on first boot:
    //    /etc/ssh/sshd_config + /etc/ssh/ssh_host_ed25519_key(.pub).
    //    Also seed /etc/motd and /etc/issue.net so SSH greeters and the
    //    pre-auth Banner have realistic content.
    this.initSshFiles();
    this.initNginx();
    this.initChrony();
    this.initRadvd();
    this.initSnmptrapd();
    this.initSnmpd();
    this.initTftpd();
    seedMacchangerLists(this.executor.vfs);
    seedWireGuardTools(this.executor.vfs);
    this.executor.serviceMgr.daemonReload();
    this.executor.serviceMgr.retestDeclinedUnits();
    this.initApache();
    this.executor.netConfig.seedDefaults(this.getPortNames().filter(n => n !== 'lo'));
    this.wireNetworkConfigLifecycle();
    const machineTimers = new ClockTimers(() => this.getSystemClockMs(), () => this.getScheduler());
    this.executor.onClockAdvanced(() => machineTimers.pump());
    this.executor.logMgr.attachJournalTimers(machineTimers);
    this.executor.attachProcessTimers(machineTimers);
    this.executor.attachUnitPrograms();
    this.executor.logMgr.attachTerminals({ sessions: () => this.loggedInTerminals().map((terminal) => terminal.tty), write: (tty, text) => this.writeTerminal(tty, text) });
    this.executor.attachTerminalWriter((tty, text) => this.writeTerminal(tty, text));
    this.executor.iptables.setLogCallback((info, pkt, subject, mark) => this.logIptablesLog(info, pkt, subject, mark));
    this.executor.ip6tables.setLogCallback((info, pkt, subject, mark) => this.logIptablesLog(info, pkt, subject, mark));

    this.attachSshTcpListeners();
    this.wireTelnetLifecycle();
    this.attachProcessSocketReaper();

    // 7. Cron daemon ticker — fires due jobs every simulated minute.
    this.startCronTicker();
    this.getSystemClock().onStep(() => this.executor.serviceMgr.rearmTimers());

    // 8. DNS daemon transport: when dnsmasq starts, listen on UDP 53 so
    //    resolution travels through the simulated network (cables, routing,
    //    firewalls) instead of bypassing it via the Equipment registry.
    this.dnsService.onStart(() => this.bindDnsServerPort());
    this.dnsService.onStop(() => {
      this.udpClose(DNS_PORT);
      unbindDnsTcpServer(this, DNS_PORT);
      unbindDnsTlsServer(this);
      this.socketTable.unbind('tcp', '0.0.0.0', DNS_PORT);
      this.socketTable.unbind('tcp', '0.0.0.0', DOT_PORT);
    });
    this.bindResolvedStub();
    // LLMNR est actif par défaut sur Ubuntu, mDNS non — c'est ce que dit
    // `resolved.conf` et ce que `syncLinkLocalResponders` applique.
    this.syncLinkLocalResponders();

    this.bind9 = new Bind9Service(this, {
      read: (path) => this.executor.vfs.readFile(path),
      append: (path, content) => {
        const dir = path.slice(0, path.lastIndexOf('/')) || '/';
        if (!this.executor.vfs.exists(dir)) this.executor.vfs.mkdirp(dir, 0o755, 0, 0);
        this.executor.vfs.writeFile(path, content, 0, 0, 0o022, true);
      },
      write: (path, content) => { this.executor.vfs.writeFile(path, content, 0, 0, 0o022); },
      log: (message) => this.executor.logMgr.logDaemon('named', message, this.executor.serviceMgr.status('named')?.mainPid, 'named'),
      systemAnchors: () => this.trustStore.anchors(),
      processId: () => this.executor.serviceMgr.status('named')?.mainPid,
    });
    this.executor.serviceMgr.registerConfigCheck('named', () => this.bind9.checkConfig());

    this.dhcpClient.setLogSink((iface, line) => this.journalDhclientLine(iface, line));
    seedDhcpdFiles({
      exists: (path) => this.executor.vfs.exists(path),
      mkdirp: (path) => {
        if (!this.executor.vfs.exists(path)) this.executor.vfs.mkdirp(path, 0o755, 0, 0);
      },
      write: (path, content) => { this.executor.vfs.writeFile(path, content, 0, 0, 0o022); },
    });
    this.dhcpd = new LinuxDhcpdService(this, {
      read: (path) => this.executor.vfs.readFile(path),
      write: (path, content) => { this.executor.vfs.writeFile(path, content, 0, 0, 0o022); },
      log: (message, priority, facility) => this.executor.logMgr.logDaemon(
        'dhcpd', message, this.executor.serviceMgr.getPortBinding('isc-dhcp-server')?.mainPid,
        'isc-dhcp-server', priority, facility),
    });
    this.dhcpd.getEngine().setEventBus(this.getBus());
    this.dnsmasq = this.createDnsmasq();
    this.dhcpd6 = new LinuxDhcpd6Service(this, {
      read: (path) => this.executor.vfs.readFile(path),
      write: (path, content) => { this.executor.vfs.writeFile(path, content, 0, 0, 0o022); },
    });
    this.executor.serviceMgr.registerConfigCheck('isc-dhcp-server6', () => {
      const verdict = this.dhcpd6.preflight();
      return verdict.ok ? { ok: true } : { ok: false, error: verdict.output, verbatim: true };
    });
    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'isc-dhcp-server6') return;
      const outcome = event === 'start' ? this.dhcpd6.start()
        : event === 'restart' || event === 'reload' ? this.dhcpd6.restart() : null;
      if (event === 'stop') this.dhcpd6.stop();
      if (outcome && !outcome.ok) {
        this.dhcpd6.stop();
        this.executor.serviceMgr.markFailed('isc-dhcp-server6', outcome.output);
      }
    });
    this.executor.serviceMgr.registerConfigCheck('isc-dhcp-server', () => {
      const verdict = this.dhcpd.preflight();
      return verdict.ok ? { ok: true } : { ok: false, error: verdict.output, verbatim: true };
    });
    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'isc-dhcp-server') return;
      if (event === 'start') this.applyDhcpd(this.dhcpd.start());
      else if (event === 'restart') this.applyDhcpd(this.dhcpd.restart());
      else if (event === 'reload') this.applyDhcpd(this.dhcpd.restart());
      else if (event === 'stop') this.dhcpd.stop();
    });
    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'named') return;
      if (event === 'start') this.applyBind9(this.bind9.start());
      else if (event === 'restart') this.applyBind9(this.bind9.restart());
      else if (event === 'reload') this.applyBind9(this.bind9.reload());
      else if (event === 'stop') this.bind9.stop();
    });

    this.executor.setProgramQueue((task) => this.runDaemonProgramInTurn(task));
    this.executor.setPrivateNetwork(() => this.enterPrivateNetwork());

    // `@reboot` ne partait jamais : `fireReboot()` n'est appelé que par
    // `CronEngine.start()`, et `cronTick` ne rallume le moteur que s'il
    // le trouve éteint — or un `systemctl restart cron` ne le fait pas
    // passer par `stop()`. Le cycle de vie du service le dit ici.
    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'cron') return;
      const engine = this.executor.cronDaemon();
      if (event === 'stop') { engine.stop(); return; }
      // `start` seul, pas `restart` : `restart()` démarre puis annonce le
      // redémarrage, si bien qu'écouter les deux faisait partir les
      // lignes `@reboot` en double.
      if (event === 'start') {
        engine.stop();
        engine.start();
      }
    });

    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'ufw') return;
      if (event === 'stop' || event === 'restart') this.asRoot(`${UFW_INIT_PROGRAM} stop`);
      if (event !== 'start' && event !== 'restart') return;
      if (/^ENABLED="?yes/m.test(this.executor.vfs.readFile(UFW_CONF) ?? '')) this.asRoot(`${UFW_INIT_PROGRAM} start quiet`);
    });

    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name === 'apparmor' && (event === 'start' || event === 'restart' || event === 'reload')) this.executor.loadApparmorPolicy();
    });
    if (this.executor.serviceMgr.isActive('apparmor')) this.executor.loadApparmorPolicy();

    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'netfilter-persistent') return;
      if (event !== 'start' && event !== 'restart') return;
      this.asRoot(`${NETFILTER_PERSISTENT_PROGRAM} start`);
    });

    this.executor.setNetworkCommandRunner((argv, env, viaSudo = null, stdin, outputPiped = false, typedAs) => {
      const cmd = this.commands.get(argv[0]);
      if (!cmd || !cmd.needsNetworkContext) return null;
      const program = typedAs ?? argv[0];
      const unavailable = typedAs === undefined ? this.registryDependencyFailure(cmd, argv[0], INTERPRETER_SHELL) : null;
      if (unavailable) return Promise.resolve(unavailable);
      const split = splitRegistryStdin(cmd, argv.slice(1), stdin);
      const args = split.argv;
      let input = split.input;
      let prompts = '';
      // A `cd` earlier in the same composite line (`cd /mnt && umount /mnt`)
      // only updates the interpreter's own PWD; `LinuxCommandExecutor.cwd`
      // is otherwise not synced until the whole line finishes. Commands
      // whose behavior depends on the *current* directory (`umount`'s
      // busy-mountpoint check) need it synced before they run.
      if (env?.PWD) this.executor.syncCwdFromScript(env.PWD);
      // This runner is what the bash interpreter actually calls for every
      // simple command it evaluates (composite lines, pipelines, scripts,
      // functions) — the declarative privilege gate must apply here too,
      // not just on the single-command fast path in `tryNetworkCommand`.
      // `dispatchMaybeNetwork` retire le `sudo` avant d'arriver ici : sans
      // ce drapeau, une commande réseau privilégiée était refusée dans une
      // ligne composée (`sudo iptables -L; echo $?`) alors qu'elle passait
      // seule, et l'autorisation sudoers n'était jamais consultée.
      let closeSudo = (): void => undefined;
      if (viaSudo) {
        this.executor.noteSudoExec(['sudo', program, ...args]);
        const admission = this.executor.admitSudo(program, args, viaSudo.runas, viaSudo.readsPassword ? stdin ?? null : null, viaSudo);
        if (admission.refusal !== null) return Promise.resolve(admission.refusal);
        closeSudo = admission.close;
        prompts = admission.prompts;
        if (viaSudo.readsPassword && input !== undefined) input = admission.input;
      }
      const userMgr = this.executor.userMgr;
      const saved = viaSudo
        ? { user: userMgr.currentUser, uid: userMgr.currentUid, gid: userMgr.currentGid }
        : null;
      if (saved) {
        const runAs = userMgr.getUser(viaSudo!.runas) ?? userMgr.getUser('root')!;
        userMgr.currentUser = runAs.username;
        userMgr.currentUid = runAs.uid;
        userMgr.currentGid = runAs.gid;
      }
      const shellsBefore = this.executor.openShells;
      const restore = (): void => {
        if (saved) this.executor.returnToCaller(saved, shellsBefore, closeSudo);
        else closeSudo();
      };

      if (cmd.privilege) {
        const actor = {
          uid: userMgr.currentUid,
          user: userMgr.currentUser,
          groups: userMgr.processGroups().map((g) => g.name),
        };
        const denial = evaluatePrivilegeRequirement(cmd.privilege, argv[0], args, actor);
        if (denial) { restore(); return Promise.resolve(denial); }
      }
      const optionRefusal = refuseUnknownGnuOption(argv[0], args);
      if (optionRefusal) { restore(); return Promise.resolve(asStderrResult(optionRefusal)); }
      const ctx = this.buildCommandContext(outputPiped, program);
      const audited = <T,>(start: () => T): T => this.executor.asAuditedProgram([program, ...args], start);
      if (cmd.runWithStatus) return audited(() => cmd.runWithStatus!(ctx, args, input)).then((result) => afterPrompts(prompts, result)).finally(restore);
      if (cmd.runWithStatusSync) {
        try { return Promise.resolve(afterPrompts(prompts, audited(() => cmd.runWithStatusSync!(ctx, args, input)))); } finally { restore(); }
      }

      // Match `_registryCommandHook`'s exit-code inference (used when this
      // same registry command is reached via the synchronous script
      // dispatch default case) so `$?`/`||` chaining behaves identically
      // regardless of which of the two bridges happened to run it.
      return Promise.resolve(audited(() => cmd.run(ctx, args, input))).then((output) => afterPrompts(prompts, {
        output,
        exitCode: this.inferRegistryExitCode(argv[0], output),
      })).finally(restore);
    });
    this.executor.setNetworkCommandNamePredicate((name) => {
      const cmd = this.commands.get(name);
      return (!!cmd && !!cmd.needsNetworkContext) || this.executor.pathScript(name) !== null;
    });
    this.executor.setReplyWaitingPredicate((name) => {
      const cmd = this.commands.get(name);
      return cmd?.needsNetworkContext === true && cmd.runWithStatusSync === undefined;
    });
    this.executor.setForegroundClientPredicate((name) => this.commands.get(name)?.foregroundClient === true);
    this.executor.setScheduler(() => this.getScheduler());

    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (!name.endsWith('.socket')) return;
      if (event === 'start' || event === 'restart') this.openActivationSocket(name);
      else if (event === 'stop') this.closeActivationSocket(name);
    });
    this.radiusHost = this.buildRadiusHost();
    this.radtestClient = new RadiusClientAgent(this.radiusHost, () => this.getBus());
    this.radtestClient.start();
    this.radacctClient = new RadiusAccountingClient(this.radiusHost, () => this.getBus());
    this.radacctClient.start();
    this.coaClient = new CoaClient(this.radiusHost, () => this.getBus());
    this.coaClient.start();
    this.coaClient.setFixedSourcePort(RADCLIENT_COA_SOURCE_PORT);
    // A standalone client agent has no destination port of its own to be
    // dispatched to on this host's socket-table-based UDP model (unlike a
    // router, which inline-checks every packet regardless of port) — pin
    // it to one fixed, udpBind-registered port instead of the varying,
    // identifier-derived ephemeral port `transmit()` otherwise picks.
    this.radtestClient.setFixedSourcePort(RADTEST_SOURCE_PORT);
    this.charon = new Charon(this.charonHost());
    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'strongswan-starter') return;
      if (event === 'stop' || event === 'restart') this.stopCharon();
      if (event === 'start' || event === 'restart') this.startCharon();
      if (event === 'reload') this.charon.reload();
    });
    this.executor.captureBootImage();
    this.executor.recordShippedFiles();
    this.publishNetworkdState();
  }

  private startCharon(): void {
    if (this.charon.running) return;
    const starter = this.executor.serviceMgr.status('strongswan-starter')?.mainPid;
    const child = this.executor.processMgr.spawn({ command: '/usr/lib/ipsec/charon', user: 'root', uid: 0, gid: 0, ppid: starter, serviceName: 'strongswan-starter' });
    this.charonPid = child.pid;
    this.charon.start();
  }

  private stopCharon(): void {
    this.charon.stop();
    if (this.charonPid !== null) this.executor.processMgr.kill(this.charonPid, 'SIGTERM', { silent: true });
    this.charonPid = null;
  }

  private charonHost(): CharonHost {
    const upPorts = (): Port[] => [...this.ports.values()].filter(port => port.getIsUp() && !port.isLoopback());
    return {
      id: this.id,
      name: this.name,
      scheduler: () => this.getScheduler(),
      vfs: this.executor.vfs,
      hostname: () => this.getHostname(),
      bus: () => this.getBus(),
      syslog: (priority, message) => {
        this.executor.logMgr.submitLibcSyslog(priority, 'charon', this.charonPid ?? 0, message, this.getSystemClockMs());
      },
      wallClock: () => this.executor.simulatedDate(),
      kernel: () => this.executor.identity.kernel,
      cpuFlags: () => this.executor.hardware.cpu.flags,
      localAddresses: () => upPorts().flatMap(port => {
        const primary = port.getIPAddress();
        return [...(primary ? [primary] : []), ...port.getSecondaryIPs().map(entry => entry.ip)];
      }),
      egressFor: (destination) => this.getEgressFor(destination),
      resolveHostSync: (name) => this.resolveHostnameSync(name),
      interfaceAddress: (iface) => this.ports.get(iface)?.getIPAddress() ?? null,
      interfaceDown: (iface) => !(this.ports.get(iface)?.getIsUp() ?? false),
      interfaceMtu: (iface) => this.ports.get(iface)?.getMTU(),
      bindUdp: (port, listener) => this.udpBind(port, ({ sourceIP, destinationIP, udp }) => {
        if (sourceIP instanceof IPAddress && destinationIP instanceof IPAddress) listener({ sourceIP, destinationIP, udp });
      }, 'charon', { pid: this.charonPid ?? undefined, uid: 0 }) !== false,
      closeUdp: (port) => this.udpClose(port),
      sendUdp: (destination, port, payload, destinationPort = port) => this.sendUdpDatagram({
        destination, destinationPort, sourcePort: port, payload,
        payloadBytes: ikePayloadLength(payload),
      }),
      addVirtualIp: (iface, address) => { this.addSecondaryInterfaceIP(iface, address, SubnetMask.fromCIDR(32)); },
      removeVirtualIp: (iface, address) => { this.removeSecondaryInterfaceIP(iface, address); },
      addRoute: (table, network, mask, nextHop, source) => {
        this.addStaticRouteToTable(table, network, mask, nextHop, 0, source);
      },
      removeRoute: (table, network, mask) => { this.removeRouteFromTable(table, network, mask); },
      addRule: (priority, table) => {
        if (!this.getPolicyRules().some(rule => rule.priority === priority)) this.addPolicyRule({ priority, table });
      },
      removeRule: (priority) => { this.removePolicyRule(priority); },
      schedule: (delayMs, task) => {
        const scheduler = this.getScheduler();
        const handle = scheduler.setTimeout(task, delayMs);
        return () => scheduler.clear(handle);
      },
      serviceName: (port, protocol) => nssCaptureNames(this.executor.nss).serviceName(port, protocol),
      xfrm: this.xfrm,
    };
  }

  private removeSecondaryInterfaceIP(name: string, ip: IPAddress): void {
    const port = this.ports.get(name);
    if (!port) return;
    const cidr = port.getSecondaryIPs().find(e => e.ip.equals(ip))?.mask.toCIDR() ?? 0;
    port.removeSecondaryIP(ip);
    this.getBus().publish({ topic: 'host.address.changed', payload: { ...this.hostRef(), iface: name, ip: ip.toString(), cidr, added: false } });
  }

  private xfrmClockText(epochMs: number): string {
    const date = new Date(this.executor.simulatedDate().getTime() - simulationNowMs() + epochMs);
    const two = (value: number): string => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} `
      + `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
  }

  private staticSaEngine(): IPSecEngine {
    if (this.staticSaEngineInstance !== null) return this.staticSaEngineInstance;
    const engine = new IPSecEngine(ipsecEngineHostFor({
      id: this.id,
      name: this.name,
      hostname: () => this.getHostname(),
      localAddresses: () => [],
      interfaceAddress: (source) => IPAddress.tryParse(source),
      interfaceDown: () => false,
      interfaceMtu: () => undefined,
      egressInterfaceFor: () => undefined,
      sendUdp: () => false,
    }));
    engine.setEventBus(this.getBus());
    this.staticSaEngineInstance = engine;
    return engine;
  }

  protected override xfrmOutput(packet: IPv4Packet, outPort: string): SealedDatagram | null {
    return this.xfrm.output(packet, outPort);
  }

  protected override xfrmInput(packet: IPv4Packet, arrival?: ArrivalMacHeader): OpenedDatagram | null | undefined {
    const opened = this.xfrm.input(packet);
    if (opened === null || opened === undefined) return opened;
    const header: ArrivalMacHeader = {
      source: arrival?.source ?? MACAddress.broadcast(), destination: arrival?.destination ?? MACAddress.broadcast(),
    };
    this.securityPaths.set(header, [...this.securityPathOf(arrival), opened.state]);
    return { packet: opened.packet, arrival: header };
  }

  private policyPathFacts(packet: IPv4Packet, outPort: string | null, arrival?: ArrivalMacHeader): Pick<PacketFacts, 'policyPath'> {
    if (!this.xfrm.active) return {};
    const elements = (states: readonly XfrmState[]): PolicyElement[] => states.map(({ reqid, spi, mode, source, destination }) =>
      ({ reqid, spi, mode, source, destination }));
    return {
      policyPath: {
        inbound: elements(this.securityPathOf(arrival)),
        outbound: outPort === null ? [] : elements(this.xfrm.bundleFor(packet, outPort)),
      },
    };
  }

  private securityPathOf(arrival: ArrivalMacHeader | undefined): readonly XfrmState[] {
    return arrival === undefined ? [] : this.securityPaths.get(arrival) ?? [];
  }

  protected override espInUdp(packet: IPv4Packet): IPv4Packet | null {
    return this.xfrm.encapsulatedEsp(packet);
  }

  protected override admitsBySecurityPolicy(
    direction: 'in' | 'fwd', packet: IPv4Packet, inPort: string, arrival?: ArrivalMacHeader,
  ): boolean {
    if (inPort === 'lo' || this.xfrm.permits(direction, packet, this.securityPathOf(arrival), inPort)) return true;
    Logger.info(this.id, 'ipv4:xfrm-policy',
      `${this.name}: xfrm ${direction} policy refused ${packet.sourceIP} → ${packet.destinationIP} on ${inPort}`);
    return false;
  }

  private openRadiusUtilsSockets(): () => void {
    const bound = [
      this.udpBind(RADCLIENT_COA_SOURCE_PORT, (dgram) => {
        if (dgram.sourceIP instanceof IPAddress || dgram.sourceIP instanceof IPv6Address) this.coaClient.handleUdp(dgram.inPort, dgram.sourceIP, dgram.udp);
      }, RADIUS_UTILS_SOCKET),
      this.udpBind(RADCLIENT_ACCT_SOURCE_PORT, (dgram) => {
        if (dgram.sourceIP instanceof IPAddress || dgram.sourceIP instanceof IPv6Address) this.radacctClient.handleUdp(dgram.inPort, dgram.sourceIP, dgram.udp);
      }, RADIUS_UTILS_SOCKET),
      this.udpBind(RADTEST_SOURCE_PORT, (dgram) => {
        if (dgram.sourceIP instanceof IPAddress || dgram.sourceIP instanceof IPv6Address) this.radtestClient.handleUdp(dgram.inPort, dgram.sourceIP, dgram.udp);
      }, RADIUS_UTILS_SOCKET),
    ];
    return () => {
      for (const port of bound) if (port !== false) this.udpClose(port);
    };
  }

  hostWallClock(): { nowMs(): number; zoneName(): string } {
    return {
      nowMs: () => this.executor.simulatedDate().getTime(),
      zoneName: () => this.executor.identity.timezone,
    };
  }

  private readonly activationSockets = new Map<string, number>();

  private openActivationSocket(name: string): void {
    if (this.activationSockets.has(name)) return;
    const port = this.executor.serviceMgr.activationPortOf(name);
    if (port === undefined) return;
    try {
      this.getTcpStack().listen(port, {
        onAccept: () => { this.executor.serviceMgr.triggerSocket(name); },
      });
    } catch {
      return;
    }
    this.activationSockets.set(name, port);
  }

  private closeActivationSocket(name: string): void {
    const port = this.activationSockets.get(name);
    if (port === undefined) return;
    this.getTcpStack().closeListener(port);
    this.activationSockets.delete(name);
  }

  private applyDhcpd(result: { ok: boolean; output: string }): void {
    if (result.ok) return;
    this.dhcpd.stop();
    this.executor.serviceMgr.markFailed('isc-dhcp-server', result.output);
  }

  private applyBind9(result: { ok: boolean; error?: string }): void {
    if (!result.ok) {
      this.bind9.stop();
      this.dhcpd.stop();
      this.executor.serviceMgr.markFailed('named', result.error ?? 'failed to start');
    }
  }

  // ─── DNS over the wire (server side) ─────────────────────────────────

  private bindDnsServerPort(): void {
    // Le stub de systemd-resolved tient 127.0.0.53:53 ; un serveur DNS
    // local prend 0.0.0.0:53 à côté, sans conflit — c'est la cohabitation
    // réelle sur Ubuntu.
    try {
      bindDnsUdpServer(this, (query) => this.answerDnsQuery(query), DNS_PORT, 'dnsmasq');
      bindDnsTcpServer(this, (query) => this.answerDnsQuery(query), DNS_PORT);
    } catch { /* port already bound (e.g. service restarted) */ }
    // RFC 7858 : le même contenu servi sur le 853 chiffré. Sans cette
    // écoute, `DNSOverTLS=` n'aurait personne à qui parler et le réglage
    // ne serait qu'un texte de plus dans `resolvectl status`.
    try {
      bindDnsTlsServer(this, (query) => this.answerDnsQuery(query));
    } catch { /* port already bound (e.g. service restarted) */ }
    // Il y avait ici deux `socketTable.bind()` manuels, dont le
    // commentaire disait qu'ils n'existaient que parce que
    // `TcpStack.listen()` n'inscrivait rien. Il inscrit désormais, avec le
    // nom du démon — le premier des cinq contournements du §3 à
    // disparaître (docs/PRD-Sockets-Une-Seule-Verite.md §P2).
  }

  // ─── systemd-resolved ────────────────────────────────────────────────

  private _llmnrAgent: LlmnrAgent | null = null;
  private _mdnsAgent: MdnsAgent | null = null;

  /**
   * Les deux résolveurs de lien de systemd-resolved. Ils ne sont pas de
   * simples réglages : chacun tient un vrai port UDP sur son groupe
   * multicast et répond pour le nom de cet hôte.
   */
  override tcpExchange(
    targetIP: IPAddress | IPv6Address, port: number, payload: string,
    options: TcpExchangeSocketOptions = {},
  ): { outcome: TcpWireOutcome; received: string } {
    const exchange = super.tcpExchange(targetIP, port, payload, options);
    return { ...exchange, outcome: this.failedNeighbourIsHostUnreachable(targetIP, exchange.outcome) };
  }

  override tcpOpen(
    targetIP: IPAddress | IPv6Address, port: number,
    options: TcpExchangeSocketOptions = {},
  ): TcpOpenAttempt {
    const opened = super.tcpOpen(targetIP, port, options);
    const outcome = this.failedNeighbourIsHostUnreachable(targetIP, opened.outcome);
    if (outcome === opened.outcome) return opened;
    opened.halfOpen?.close();
    return { outcome, socket: null };
  }

  private nssHostAddressesSync(name: string, family: 2 | 10): string[] {
    const r = this.executor.nss.lookup<NssHostEntry[]>('hosts', s => s.gethostbyname?.(name, family));
    this.rememberLookup(name, r.status);
    if (r.status !== 'SUCCESS' || !r.entry) return [];
    return r.entry.filter((h) => h.addressFamily === family).map((h) => h.address);
  }

  private failedNeighbourIsHostUnreachable(target: IPAddress | IPv6Address, outcome: TcpWireOutcome): TcpWireOutcome {
    return outcome === 'timeout' && this.neighbourUnresolved(target) ? 'host-unreachable' : outcome;
  }

  protected override answersIcmpTimestamp(): boolean {
    return true;
  }

  protected override echoReplyFlags(): number {
    return 0;
  }

  protected override stampsRecordedOptionsAtEndpoints(): boolean {
    return true;
  }

  protected override echoReplyTos(request: IPv4Packet): number {
    return request.tos;
  }

  protected override echoReplyTrafficClass(request: IPv6Packet): number {
    return request.trafficClass;
  }

  protected override icmpErrorQuote(): IcmpErrorQuote {
    return LINUX_ICMP_ERROR_QUOTE;
  }

  protected override announcesAssignedAddress(): boolean {
    return false;
  }

  protected override acceptsUnsolicitedArp(iface: string, sender: IPAddress, gratuitousOrReply: boolean): boolean {
    if (!gratuitousOrReply) return false;
    const level = this.deviceConf.maximum(iface, 'arp_accept');
    if (level === 1) return true;
    if (level !== 2) return false;
    const port = this.ports.get(iface);
    const address = port?.getIPAddress();
    const mask = port?.getSubnetMask();
    return !!address && !!mask && address.isInSameSubnet(sender, mask);
  }

  protected override lldpSystemDescription(): string {
    const k = this.executor.identity.kernel;
    return `${this.getHostname()} ${k.sysname} ${k.release} ${k.machine}`;
  }

  uidOfUser(name: string): number | null {
    return this.executor.pathActorOf(name)?.uid ?? null;
  }

  pingHost(timing?: PingTiming): PingHost {
    return pingHostOf(this.buildCommandContext(), timing);
  }

  netSnmpToolHost(): NetSnmpHost {
    return linuxNetSnmpHost(this.buildCommandContext(false, 'snmpdelta'));
  }

  arpingHostInSession(session: LinuxShellSession, timing: Pick<PingTiming, 'sleep'>): ArpingHost {
    return this.sessionSwap.withinSync(session, () => arpingHostOf(this.buildCommandContext(), timing), { capture: false });
  }

  pingHostInSession(session: LinuxShellSession, timing: PingTiming): PingHost {
    return this.sessionSwap.withinSync(session, () => this.pingHost(timing), { capture: false });
  }

  tracerouteHost(asUser?: string): TracerouteHost {
    const ctx = this.buildCommandContext();
    if (asUser === undefined) return tracerouteHostOf(ctx);
    const actor = this.executor.pathActorOf(asUser);
    return tracerouteHostOf(ctx, actor !== null && holdsCapability(actor, 'CAP_NET_RAW'), actor?.uid ?? -1);
  }

  getLlmnrAgent(): LlmnrAgent {
    if (!this._llmnrAgent) this._llmnrAgent = new LlmnrAgent(this, (source) => this.getResolvedService().linkLocalEnabled('llmnr', ['yes'], this.linkTowards(source)));
    return this._llmnrAgent;
  }

  getMdnsAgent(): MdnsAgent {
    if (!this._mdnsAgent) {
      this._mdnsAgent = new MdnsAgent(this, (source) => this.getResolvedService().linkLocalEnabled('mdns', ['yes'], this.linkTowards(source)));
      this.loadDnssdServices();
    }
    return this._mdnsAgent;
  }

  /**
   * Relit `/etc/systemd/dnssd/*.dnssd`. C'est ainsi que systemd publie un
   * service — pas par une commande, mais par un fichier d'unité
   * (`systemd.dnssd(5)`), au même format que les `.network` de networkd.
   */
  loadDnssdServices(report = false): void {
    const vfs = this.executor.vfs;
    const readout = discoverDnssdFiles({
      readFile: (path) => vfs.readFile(path),
      listDirectory: (path) => vfs.listDirectory(path),
      hostName: () => this.getHostname(),
    });
    if (report) {
      const pid = this.executor.serviceMgr.status('systemd-resolved')?.mainPid ?? 0;
      for (const diagnostic of readout.diagnostics) this.executor.logMgr.logAt(diagnostic.priority <= 3 ? 'daemon.err' : 'daemon.warning', 'systemd-resolved', diagnostic.message, pid);
    }
    const agent = this._mdnsAgent;
    if (!agent) return;
    const registry = agent.services();

    // Le rechargement est différentiel, pas un `clear()` suivi d'une
    // republication : sans comparer, un service retiré du disque
    // disparaîtrait en silence, et les pairs qui l'ont entendu
    // continueraient de le croire là (RFC 6762 §10.1).
    const before = new Map(registry.list().map((s) => [`${s.instance}|${s.type}`, s]));
    const changed: ServiceRegistration[] = [];
    const seen = new Set<string>();

    for (const file of readout.files) {
      const key = `${file.service.instance}|${file.service.type}`;
      seen.add(key);
      if (registry.publish(file.service)) changed.push(file.service);
    }
    for (const [key, gone] of before) {
      if (seen.has(key)) continue;
      registry.unpublish(gone.instance, gone.type);
      if (agent.nameState() === 'claimed') agent.announceService(gone, true);
    }
    // On n'annonce qu'une fois le nom acquis : annoncer un service porté
    // par un nom encore en sondage serait affirmer les deux à la fois.
    if (agent.nameState() !== 'claimed') return;
    for (const reg of changed) agent.announceService(reg);
  }

  /**
   * Aligne les deux répondeurs sur la configuration : `no` les arrête,
   * toute autre valeur les fait écouter. Rappelé à chaque changement de
   * réglage, sans quoi `resolvectl llmnr eth0 no` n'aurait, une fois de
   * plus, aucun effet.
   */
  syncLinkLocalResponders(): void {
    const svc = this.getResolvedService();
    const { llmnr, mdns } = svc.getGlobal();
    if (llmnr === 'no') this.getLlmnrAgent().stop();
    else if (svc.holdsLinkLocalPort('llmnr')) this.getLlmnrAgent().start();
    if (mdns === 'no') this.getMdnsAgent().stop();
    else if (svc.holdsLinkLocalPort('mdns')) this.getMdnsAgent().start();
  }

  private readonly synthesisHost: SynthesisHost = {
    hostname: () => this.getHostname(),
    addresses: () => this.synthesisAddresses(),
    gateways: () => {
      const gateway = this.getDefaultGateway();
      const link = this.defaultRouteLink();
      return gateway === null || link === null ? [] : [{ address: gateway.toString(), link }];
    },
    outbounds: () => {
      const link = this.defaultRouteLink();
      return this.synthesisAddresses().filter((own) => own.link === link && !own.address.includes(':'));
    },
  };

  private defaultRouteLink(): string | null {
    return this.getRoutingTable().find((route) => route.type === 'default')?.iface ?? null;
  }

  private synthesisAddresses(): HostAddress[] {
    const links = this.nonLoopbackLinks();
    const global = links.flatMap((link) => {
      const port = this.ports.get(link)!;
      const ipv4 = port.getIPAddress();
      return [
        ...(ipv4 ? [{ address: ipv4.toString(), link }] : []),
        ...port.getIPv6Addresses().filter((entry) => !entry.address.isLinkLocal()).map((entry) => ({ address: entry.address.toString(), link })),
      ];
    });
    const local = links.flatMap((link) => this.ports.get(link)!.getIPv6Addresses()
      .filter((entry) => entry.address.isLinkLocal()).map((entry) => ({ address: entry.address.toString(), link })));
    return [...global, ...local];
  }

  private isMulticastRelevant(link: string): boolean {
    const port = this.ports.get(link);
    return port !== undefined && port.getIsUp() && (port.isConnected() || port.isCarrierless())
      && (port.getIPAddress() !== null || port.getIPv6Addresses().length > 0);
  }

  private linkTowards(source: string): string | null {
    return this.nonLoopbackLinks().find((link) => {
      const port = this.ports.get(link)!;
      const own = port.getIPAddress();
      const mask = port.getSubnetMask();
      return !source.includes(':') && own !== null && mask !== null && new IPAddress(source).isInSameSubnet(own, mask);
    }) ?? null;
  }

  private nonLoopbackLinks(): string[] {
    return [...this.ports.keys()].filter((name) => name !== 'lo');
  }

  private _resolvedService: ResolvedService | null = null;
  private readonly pendingUpstream = new Map<string, DnsExchange>();

  private pendingUpstreamKey(server: IPAddress, name: string, qtype: string): string {
    return `${server.toString()}|${name.toLowerCase()}|${qtype.toUpperCase()}`;
  }

  private holdPendingUpstream(server: IPAddress, name: string, qtype: string, exchange: DnsExchange): void {
    const key = this.pendingUpstreamKey(server, name, qtype);
    this.pendingUpstream.get(key)?.close();
    this.pendingUpstream.set(key, exchange);
    this.hostTimers.setTimeout(() => {
      if (this.pendingUpstream.get(key) !== exchange) return;
      this.pendingUpstream.delete(key);
      exchange.close();
    }, UPSTREAM_TIMEOUT_MS);
  }

  private readonly resolvedTransactions = new Map<number, string>();

  private openResolvedExchange(server: IPAddress, name: string, qtype: string): DnsExchange | null {
    let transaction: number | null = null;
    const forget = (): void => { if (transaction !== null) this.resolvedTransactions.delete(transaction); };
    const exchange = this.openDnsExchange(server, name, qtype, {
      onTransaction: (id) => { transaction = id; this.resolvedTransactions.set(id, name); },
    });
    if (exchange === null) {
      forget();
      return null;
    }
    return { ...exchange, close: () => { forget(); exchange.close(); } };
  }

  private isOwnResolvedTransaction(query: DnsMessage): boolean {
    const asked = this.resolvedTransactions.get(query.id);
    return asked !== undefined && query.questions[0] !== undefined && normalizeDnsName(asked) === normalizeDnsName(query.questions[0].qname);
  }

  private takePendingUpstream(server: IPAddress, name: string, qtype: string): DnsExchange | undefined {
    const key = this.pendingUpstreamKey(server, name, qtype);
    const held = this.pendingUpstream.get(key);
    this.pendingUpstream.delete(key);
    return held;
  }

  /**
   * Le service de résolution de l'hôte. `queryUpstream` part réellement
   * sur le câble : le stub ne fabrique aucune réponse, il relaie et met
   * en cache (`docs/PRD-resolvectl.md` §2.2).
   */
  getResolvedService(): ResolvedService {
    if (!this._resolvedService) {
      this._resolvedService = new ResolvedService({
        now: () => this.executor.simulatedDate().getTime(),
        // Le bit DO n'est posé que si l'on compte valider : sans lui le
        // serveur n'a aucune raison de renvoyer les RRSIG. `tls` bascule
        // le transport sur le 853 chiffré (RFC 7858) ; le service décide,
        // celui-ci exécute.
        queryUpstream: async (server, name, qtype, dnssecOk, encrypted) => {
          const word = parseDnsServerWord(server);
          if (word === null) return null;
          let serverIP: IPAddress;
          try { serverIP = new IPAddress(word.address); } catch { return null; }
          const adopted = encrypted || dnssecOk || word.port !== 0 ? undefined : this.takePendingUpstream(serverIP, name, qtype);
          if (adopted !== undefined) {
            const late = await adopted.late(UPSTREAM_TIMEOUT_MS);
            adopted.close();
            return readUpstreamAnswer(late);
          }
          let transaction: number | null = null;
          const reply = await this.queryDnsServer(
            serverIP, name, qtype, UPSTREAM_TIMEOUT_MS, {
              dnssecOk, tls: encrypted,
              onTransaction: (id) => { transaction = id; this.resolvedTransactions.set(id, name); },
              ...(word.port !== 0 ? { port: word.port } : {}),
              ...(word.serverName !== null ? { serverName: word.serverName } : {}),
            });
          if (transaction !== null) this.resolvedTransactions.delete(transaction);
          return readUpstreamAnswer(reply);
        },
        queryUpstreamSync: (server, name, qtype) => {
          const word = parseDnsServerWord(server);
          if (word === null) return null;
          let serverIP: IPAddress;
          try { serverIP = new IPAddress(word.address); } catch { return null; }
          const exchange = this.openResolvedExchange(serverIP, name, qtype);
          if (exchange === null) return null;
          const reply = exchange.immediate();
          if (reply !== null) {
            exchange.close();
            return readUpstreamAnswer(reply);
          }
          this.holdPendingUpstream(serverIP, name, qtype, exchange);
          return null;
        },
        hostsLookup: (name, qtype) => resolvedHostsLookup(HostsFile.parse(this.executor.vfs.readFile('/etc/hosts')), name, qtype === 'AAAA'),
        validate: (records) => this.validateDnssec(records),
        hasTrustAnchors: () => this.dnssecAnchors.length > 0,
        resolveLlmnr: (name, qtype) => this.getLlmnrAgent().lookup(name, qtype),
        resolveMdns: (name) => this.getMdnsAgent().resolve(name),
        queryMdns: (name, qtype) => this.getMdnsAgent().query(name, qtype),
        interfaces: () => this.nonLoopbackLinks(),
        relevantInterfaces: () => this.nonLoopbackLinks().filter((link) => this.isMulticastRelevant(link)),
        synthesize: (name, qtype) => synthesizeAnswer(name, rrTypeFromName(qtype) ?? RRType.A, this.synthesisHost),
      });
      this.loadResolvedConfig();
    }
    return this._resolvedService;
  }

  private _dnsValidator: DnsValidator | null = null;

  /**
   * Valide une réponse en remontant la chaîne de confiance jusqu'à une
   * ancre. Le `ChainLookup` repart sur le fil pour chaque DNSKEY et DS
   * demandés : c'est une vraie remontée, pas une table de vérité.
   *
   * Sans ancre configurée (`/etc/systemd/resolved.conf` `DNSSECAnchors=`
   * n'existe pas ici), la chaîne ne peut aboutir : on rend `insecure`
   * plutôt que de prétendre valider.
   */
  private async validateDnssec(
    records: readonly ResourceRecord<ResourceRecordData>[],
  ): Promise<DnssecStatus> {
    if (this.dnssecAnchors.length === 0) return 'insecure';
    if (!this._dnsValidator) {
      this._dnsValidator = new DnsValidator(
        async (qname, qtype) => {
          const svc = this.getResolvedService();
          const { server, link } = svc.selectServer(qname);
          if (!server) return { status: 'SERVFAIL', records: [] };
          const word = parseDnsServerWord(server);
          let serverIP: IPAddress;
          try { serverIP = new IPAddress(word?.address ?? server); } catch { return { status: 'SERVFAIL', records: [] }; }
          const wire = { ...(word !== null && word.port !== 0 ? { port: word.port } : {}), ...(word?.serverName ? { serverName: word.serverName } : {}) };
          // La remontée de chaîne emprunte le même transport que la
          // requête qu'elle valide : sur un lien en DoT strict, le 53 en
          // clair n'a aucune raison de répondre.
          const tls = svc.dnsOverTlsModeFor(link) !== 'no';
          let reply = await this.queryDnsServer(
            serverIP, qname, rrTypeName(qtype), 2000, { dnssecOk: true, tls, ...wire });
          if (!reply && tls && svc.dnsOverTlsModeFor(link) === 'opportunistic') {
            reply = await this.queryDnsServer(
              serverIP, qname, rrTypeName(qtype), 2000, { dnssecOk: true, ...wire });
          }
          if (!reply) return { status: 'SERVFAIL', records: [] };
          return { status: 'NOERROR', records: reply.answers, authorities: reply.authorities };
        },
        this.dnssecAnchors,
        { now: () => Math.floor(this.executor.simulatedDate().getTime() / 1000) },
      );
    }
    return this._dnsValidator.validateAnswer(records);
  }

  private dnssecAnchors: ResourceRecord<DsRecordData>[] = [];

  /**
   * Ancres de confiance de l'hôte. Le vrai systemd-resolved embarque
   * celle de la racine ; ici il n'y a pas de racine publique, donc c'est
   * à la maquette de dire à quoi elle fait confiance.
   */
  setDnssecTrustAnchors(anchors: readonly ResourceRecord<DsRecordData>[]): void {
    this.dnssecAnchors = [...anchors];
    this._dnsValidator = null;
  }

  /** Relit `resolved.conf` et réécrit les fichiers de `/run`. */
  loadResolvedConfig(report = false): void {
    const svc = this._resolvedService;
    if (!svc) return;
    const vfs = this.executor.vfs;
    if (!vfs.exists(RESOLVED_CONF_PATH)) vfs.writeFile(RESOLVED_CONF_PATH, RESOLVED_CONF_DEFAULT_TEXT, 0, 0, 0o022);
    const readout = readResolvedConfig(vfs, this.executor.logMgr.kernelCommandLine());
    svc.setGlobal(readout.config);
    if (report) {
      const pid = this.executor.serviceMgr.status('systemd-resolved')?.mainPid ?? 0;
      for (const diagnostic of readout.diagnostics) this.executor.logMgr.logAt(diagnostic.priority <= 3 ? 'daemon.err' : 'daemon.warning', 'systemd-resolved', diagnostic.message, pid);
    }
    this.publishResolvedState();
  }

  /** Projette l'état courant dans `/run/systemd/resolve/`. */
  publishResolvedState(): void {
    const svc = this._resolvedService;
    if (!svc) return;
    const vfs = this.executor.vfs;
    if (!vfs.exists('/run/systemd/resolve')) vfs.mkdirp('/run/systemd/resolve', 0o755, 0, 0);
    vfs.writeFile(RUN_STUB_RESOLV, svc.stubResolvConf(), 0, 0, 0o022);
    vfs.writeFile(RUN_UPSTREAM_RESOLV, svc.upstreamResolvConf(), 0, 0, 0o022);
  }

  /**
   * Le vrai écouteur du stub : de vraies requêtes DNS décodées du fil,
   * une vraie réponse encodée. Remplace le `bind()` décoratif qui faisait
   * croire à `ss` qu'un service écoutait (écart #1 du PRD).
   */
  /** Le stub du resolver écoute-t-il pour de bon ? */
  private resolvedStubBound = false;

  private resolvedStubEndpoints: Array<{ address: string; port: number; udp: boolean; tcp: boolean }> = [];

  private closeResolvedStubEndpoints(): void {
    for (const endpoint of this.resolvedStubEndpoints) {
      if (endpoint.udp) this.udpCloseAddress(endpoint.address, endpoint.port);
      if (endpoint.tcp) {
        try { this.getTcpStack().closeListener(endpoint.port, endpoint.address); } catch { /* déjà fermé */ }
      }
    }
    this.resolvedStubEndpoints = [];
  }

  private bindResolvedStub(): void {
    this.closeResolvedStubEndpoints();
    const global = this.getResolvedService().getGlobal();
    const handler = (query: DnsMessage): DnsMessage | null | Promise<DnsMessage | null> => {
      if (this.isOwnResolvedTransaction(query)) return null;
      const immediate = this.answerResolvedQuerySync(query);
      return immediate ?? this.answerResolvedQuery(query);
    };
    const wanted: Array<{ address: string; port: number; udp: boolean; tcp: boolean; device?: string }> = [
      { address: STUB_ADDRESS, port: DNS_PORT, udp: global.dnsStubListener === 'yes' || global.dnsStubListener === 'udp', tcp: global.dnsStubListener === 'yes' || global.dnsStubListener === 'tcp', device: STUB_DEVICE },
      ...global.dnsStubListenerExtra.map((extra) => ({ address: extra.address, port: extra.port, udp: extra.mode === 'yes' || extra.mode === 'udp', tcp: extra.mode === 'yes' || extra.mode === 'tcp' })),
    ];
    this.executor.serviceMgr.registerServiceListener('systemd-resolved', {
      processName: 'systemd-resolved',
      sockets: wanted.flatMap((target) => [
        ...(target.udp ? [{ port: target.port, protocol: 'udp' as const, address: target.address }] : []),
        ...(target.tcp ? [{ port: target.port, protocol: 'tcp' as const, address: target.address }] : []),
      ]),
    });
    this.executor.resyncServicePorts('systemd-resolved');
    this.resolvedStubBound = false;
    for (const target of wanted) {
      const bound = { address: target.address, port: target.port, udp: false, tcp: false };
      try {
        // L'unité systemd-resolved pose une entrée sans gestionnaire dans la
        // table des sockets (SERVICE_LISTENERS) : c'est elle que `ss`
        // montrait. On la reprend pour mettre un vrai service derrière.
        this.socketTable.unbind('udp', target.address, target.port);
        this.socketTable.unbind('tcp', target.address, target.port);
        if (target.udp) {
          bindDnsUdpServer(this, handler, target.port, 'systemd-resolved', target.address, target.device);
          bound.udp = true;
        }
        // Le stub répond aussi en TCP sur une vraie machine — c'est par là
        // que passe une réponse trop grande pour un datagramme (RFC 7766).
        if (target.tcp) {
          bindDnsTcpServer(this, handler, target.port, { address: target.address, processName: 'systemd-resolved', ...(target.device === undefined ? {} : { boundDevice: target.device }) });
          bound.tcp = true;
        }
        if (target.address === STUB_ADDRESS && (bound.udp || bound.tcp)) this.resolvedStubBound = true;
      } catch {
        this.executor.logMgr.logAt('daemon.warning', 'systemd-resolved', `Failed to listen on ${target.address}:${target.port}`, this.executor.serviceMgr.status('systemd-resolved')?.mainPid ?? 0);
      }
      this.resolvedStubEndpoints.push(bound);
    }
    // systemd-resolved est le contre-exemple de docs/PRD-Nginx.md §P0 : son
    // écoute est RÉELLE (`udpBindAddress` ci-dessus), elle est seulement
    // posée hors de la projection. Il déclare donc son serveur — APRÈS
    // l'avoir ouverte — sinon `ss` cacherait un port joignable, l'erreur
    // symétrique de celle que §P0 corrige et tout aussi trompeuse.
    this.executor.registerServiceSocketServer(listenerUnitName(ORACLE_CONFIG.SID, DEFAULT_LISTENER), this.bootTnsSockets);
    this.executor.registerServiceSocketServer('systemd-resolved', {
      open: () => this.resolvedStubBound,
      close: () => { /* le stub appartient au resolver, pas à la projection */ },
    });
  }

  private stubQtype(question: DnsMessage['questions'][number]): ResolvedQtype | null {
    return STUB_REFUSED_TYPES.has(question.qtype) ? null : rrTypeName(question.qtype);
  }

  private answerResolvedQuerySync(query: DnsMessage): DnsMessage | null {
    const question = query.questions[0];
    if (!question) return buildLegacyResponseMessage(query, DnsRcode.FORMERR, []);
    const qtype = this.stubQtype(question);
    if (!qtype) return buildLegacyResponseMessage(query, 'REFUSED', []);
    const outcome = this.getResolvedService().resolveSync(question.qname, qtype);
    return outcome === null ? null : this.renderResolvedAnswer(query, outcome);
  }

  private renderResolvedAnswer(query: DnsMessage, outcome: ResolvedQueryOutcome): DnsMessage {
    const response = buildRecursiveResponse(query, {
      status: outcome.verdict === 'nxdomain' ? 'NXDOMAIN' : outcome.verdict === 'failure' ? 'SERVFAIL' : 'NOERROR',
      answers: outcome.records,
      authorities: outcome.authorities,
      fromCache: outcome.origin === 'cache',
      ...(outcome.dnssec === 'unset' ? {} : { security: outcome.dnssec }),
    });
    const synthetic = outcome.origin === 'hosts';
    const positive = outcome.verdict === 'answer';
    const edns = findOpt(query);
    return {
      ...response,
      flags: synthetic ? { ...response.flags, aa: true, ad: true } : response.flags,
      authorities: positive ? [...outcome.authorities] : response.authorities,
      additionals: [
        ...(positive ? outcome.additionals : []),
        ...(edns === null ? [] : [makeOptRecord(STUB_UDP_PAYLOAD_SIZE, { dnssecOk: edns.data.dnssecOk })]),
      ],
    };
  }

  private async answerResolvedQuery(query: DnsMessage): Promise<DnsMessage> {
    const question = query.questions[0];
    if (!question) return buildLegacyResponseMessage(query, DnsRcode.FORMERR, []);
    const qtype = this.stubQtype(question);
    if (!qtype) return buildLegacyResponseMessage(query, 'REFUSED', []);
    return this.renderResolvedAnswer(query, await this.getResolvedService().resolve(question.qname, qtype));
  }

  private answerDnsQuery(query: DnsMessage): DnsMessage {
    const question = query.questions[0];
    if (!question) return buildLegacyResponseMessage(query, DnsRcode.FORMERR, []);

    const qtype = rrTypeName(question.qtype as number);
    const answers = this.dnsService.query(question.qname, qtype);

    // NXDOMAIN only when the whole domain is unknown; a known domain with
    // no record of the requested type answers NOERROR with zero answers,
    // like a real authoritative server.
    const rcode = answers.length > 0 || this.dnsService.hasDomain(question.qname)
      ? 'NOERROR'
      : 'NXDOMAIN';
    return buildLegacyResponseMessage(query, rcode, answers);
  }

  private cronTimer: symbol | null = null;
  private startCronTicker(): void {
    if (this.cronTimer !== null) return;
    this.armCronWakeUp();
    this.cronTick(this.executor.simulatedDate(), 'align');
  }

  private armCronWakeUp(): void {
    const intoTheMinute = this.executor.simulatedDate().getTime() % 60_000;
    this.cronTimer = this.hostTimers.setTimeout(() => {
      this.armCronWakeUp();
      this.cronTick();
    }, 60_000 - intoTheMinute + CRON_WAKES_AFTER_THE_MINUTE_MS);
  }

  cronTick(at: Date = this.executor.simulatedDate(), tour: 'run' | 'align' = 'run'): void {
    this.executor.cronTick(at, tour);
    this.executor.serviceMgr.timerTick();
    // `atd` a son propre tour, mais il tombe à la même minute que cron.
    // Il ne vivait jusqu'ici que dans `advanceTime()`, si bien qu'une
    // tâche `at` ne partait que si quelqu'un avançait l'horloge à la
    // main — jamais sur le tour autonome de la machine.
    this.executor.fireDueAtJobs(at);
  }

  private asRoot(command: string): ReturnType<LinuxCommandExecutor['executeChild']> {
    return this.executor.runAsUserSync('root', () => this.executor.executeChild(command));
  }

  private runDaemonProgram(argv: readonly string[], uid: number, gid: number, parentPid: number, stdin?: string): { pid: number; exitCode: number; output: string } {
    const um = this.executor.userMgr;
    const prev = { user: um.currentUser, uid: um.currentUid, gid: um.currentGid, cwd: this.executor.getCwd() };
    const user = um.getUserByUid(uid)?.username ?? 'root';
    um.currentUser = user;
    um.currentUid = uid;
    um.currentGid = gid;
    this.executor.setCwd('/');
    const child = this.executor.processMgr.spawn({ command: argv.join(' '), user, uid, gid, ppid: parentPid });
    let exitCode: number;
    let output = '';
    try {
      const quoted = argv.map((argument) => `'${argument.replace(/'/g, `'\\''`)}'`).join(' ');
      const result = this.executor.withProcessIdentity(child.pid, () => this.executor.runNonInteractive(() => this.executor.executeChild(quoted, stdin)));
      exitCode = result.status;
      output = result.output;
    } catch {
      exitCode = 1;
    } finally {
      um.currentUser = prev.user;
      um.currentUid = prev.uid;
      um.currentGid = prev.gid;
      this.executor.setCwd(prev.cwd);
    }
    this.executor.processMgr.exit(child.pid, exitCode);
    this.executor.processMgr.reap(child.pid);
    return { pid: child.pid, exitCode, output };
  }

  /**
   * Re-spec this host's hardware. Overrides {@link EndHost.setHardware} to
   * also propagate the new profile into the command executor, so `lscpu`,
   * `free`, `nproc` and the procfs stay coherent with `getHardware()` — the
   * executor holds its own reference and would otherwise keep the old spec.
   */
  override setEventBus(bus: import('@/events/EventBus').IEventBus | null): void {
    super.setEventBus(bus);
    this.executor.attachEventBus(this.getBus(), this.id);
    this.dhcpd?.getEngine().setEventBus(this.getBus());
    this.bindProjections();
  }

  private tcpSocketProjection: TcpSocketStateProjection | null = null;
  private tcpdumpProjection: TcpdumpCaptureProjection | null = null;
  private masqueradeProjection: MasqueradeFlowProjection | null = null;

  private bindProjections(): void {
    this.tcpSocketProjection?.dispose();
    this.tcpdumpProjection?.dispose();
    this.masqueradeProjection?.dispose();
    this.tcpSocketProjection = new TcpSocketStateProjection(this.getBus(), this.socketTable, this.id);
    this.tcpdumpProjection = new TcpdumpCaptureProjection(this.getBus(), this.executor.captureLog, this.id);
    this.masqueradeProjection = new MasqueradeFlowProjection(this.getBus(), this.executor.iptables.connections, this.id);
  }

  override setHardware(profile: HardwareProfile): void {
    super.setHardware(profile);
    this.executor.setHardware(profile);
  }

  /** Persist SSH server configuration + host key + MOTD on the VFS. */
  /**
   * nginx (docs/PRD-Nginx.md §P1/§P2) — les fichiers que Debian livre, le
   * service qui les lit, et le contrôle de configuration que
   * `systemctl start/restart/reload` consulte.
   *
   * C'est aussi ce qui supprime la contradiction du §P0 : le service ne
   * s'inscrit dans la `SocketTable` — donc dans `ss` — que parce qu'il
   * fournit ici un vrai serveur qui ouvre une vraie écoute.
   */
  private initNginx(): void {
    const vfs = this.executor.vfs;
    for (const dir of ['/etc/nginx', NGINX_SITES_AVAILABLE, NGINX_SITES_ENABLED,
                       '/etc/nginx/conf.d', '/etc/nginx/modules-enabled',
                       NGINX_DEFAULT_ROOT, '/var/log/nginx']) {
      if (!vfs.exists(dir)) vfs.mkdirp(dir, 0o755, 0, 0);
    }
    vfs.chown('/var/log/nginx', 0, this.executor.userMgr.getGroup('adm')?.gid ?? 0);
    const logOwner = this.executor.userMgr.getUser('www-data');
    const logReaders = this.executor.userMgr.getGroup('adm');
    for (const log of [NGINX_ACCESS_LOG, NGINX_ERROR_LOG]) {
      if (vfs.exists(log)) continue;
      vfs.writeFile(log, '', 0, 0, 0o027);
      vfs.chown(log, logOwner?.uid ?? 0, logReaders?.gid ?? 0);
    }
    if (!vfs.exists(NGINX_CONF_PATH)) vfs.writeFile(NGINX_CONF_PATH, NGINX_CONF, 0, 0, 0o022, true);
    if (!vfs.exists(NGINX_MIME_TYPES_PATH)) vfs.writeFile(NGINX_MIME_TYPES_PATH, NGINX_MIME_TYPES, 0, 0, 0o022, true);
    const site = `${NGINX_SITES_AVAILABLE}/default`;
    if (!vfs.exists(site)) vfs.writeFile(site, NGINX_DEFAULT_SITE, 0, 0, 0o022, true);
    if (!vfs.exists(`${NGINX_SITES_ENABLED}/default`)) {
      vfs.createSymlink(`${NGINX_SITES_ENABLED}/default`, '../sites-available/default', 0, 0);
    }
    const welcome = `${NGINX_DEFAULT_ROOT}/${NGINX_DEFAULT_INDEX}`;
    if (!vfs.exists(welcome)) vfs.writeFile(welcome, NGINX_WELCOME_PAGE, 0, 0, 0o022, true);

    this.nginxService = new LinuxNginxService({
      fs: this.webServerFiles(vfs),
      tcpStack: () => this.getTcpStack(),
      portTaken: (port) => this.getTcpStack().listListeners().some((l) => l.localPort === port),
      appendLog: (path, line) => this.executor.logMgr.appendLine(path, line),
      openLog: (path) => { this.executor.logMgr.openNamedLog(path); },
      now: () => this.executor.simulatedDate(),
      hasAccount: (name) => Boolean(this.executor.userMgr.getUser(name)),
      masterPid: () => this.nginxPids()[0] ?? null,
      workerPid: () => this.nginxPids().at(-1) ?? null,
      // §P6 — le mandataire résout par la MACHINE qui l'exécute :
      // `/etc/hosts` et `/etc/resolv.conf` du serveur décident, comme
      // pour le vrai nginx. La variante synchrone est la bonne ici,
      // la réponse devant partir dans le même tour que la requête.
      resolve: (name) => this.resolveHostnameSyncForServices(name),
    });

    if (!vfs.exists(EXPORTS_PATH)) {
      vfs.writeFile(EXPORTS_PATH, DEBIAN_EXPORTS_FILE, 0, 0, 0o022, true);
    }
    this.nfsService = new LinuxNfsService({
      vfs,
      tcpStack: () => this.getTcpStack(),
      hostnameOf: (ip) => findEquipmentByIp(ip)?.getHostname() ?? null,
      now: () => this.executor.simulatedDate(),
    });
    this.executor.registerServiceSocketServer('nfs-server', this.nfsService);
    this.executor.registerServiceSocketServer('rpcbind', this.nfsService);
    this.executor.nfsService = this.nfsService;
    this.executor.nfsMounts = new NfsMountedFileSystem(new NfsClient(
      new TcpRpcTransport(this.getTcpStack()),
      { machineName: this.getHostname(), uid: 0, gid: 0, gids: [] },
    ), () => this.getMonotonicClockMs());
    vfs.setRemoteMountPort(this.executor.nfsMounts);

    this.vsftpdService = new LinuxVsftpdService({
      vfs,
      nowMs: () => this.executor.simulatedDate().getTime(),
      tcpStack: () => this.getTcpStack(),
      account: (username) => {
        const entry = this.executor.userMgr.getUser(username);
        return entry ? { username: entry.username, uid: entry.uid, gid: entry.gid, home: entry.home } : null;
      },
      groupsOf: (username) => this.executor.userMgr.getUserGroups(username).map((g) => g.gid),
      authenticate: (service, username, password) => this.executor.authenticateService(service, username, password, { tty: 'ftp' }).ok,
      localDate: (epochMs) => this.executor.localCtime(epochMs),
      syslog: (line, severe) => { this.executor.logMgr.logAt(severe ? 'ftp.warning' : 'ftp.info', 'vsftpd', line, this.executor.serviceMgr.status('vsftpd')?.mainPid ?? 1); },
    });
    this.executor.registerServiceSocketServer('vsftpd', this.vsftpdService);
    this.executor.rsyncDaemon = new LinuxRsyncDaemon({
      deviceOf: (path) => this.executor.unixFileDevice(path),
      vfs, accounts: accountsOf(this.executor.userMgr), tcpStack: () => this.getTcpStack(),
      groupNamesOf: (user) => this.executor.userMgr.getUserGroups(user).map((group) => group.name),
      hostNameOf: (address) => reverseNameOf(this.executor.nss, address),
      nowSeconds: () => Math.floor(this.executor.simulatedDate().getTime() / 1000),
      timestamp: (seconds) => this.executor.rsyncTimestamp(seconds),
      mainPid: () => this.executor.serviceMgr.status('rsync')?.mainPid ?? 1,
      syslog: (facility, tag, line) => { this.executor.logMgr.logAt(`${facility}.info`, tag, line, this.executor.serviceMgr.status('rsync')?.mainPid ?? 1); },
      runHook: (command, environment) => this.executor.runInnerCommandSync(['env', ...Object.entries(environment).map(([name, value]) => `${name}=${value}`), 'sh', '-c', command]).exitCode,
    });
    this.executor.registerServiceSocketServer('rsync', this.executor.rsyncDaemon);
    this.executor.registerServiceSocketServer('smbd', new LinuxSambaService({
      vfs,
      tcpStack: () => this.getTcpStack(),
      account: (username) => {
        const entry = this.executor.userMgr.getUser(username);
        return entry ? { username: entry.username, uid: entry.uid, gid: entry.gid, home: entry.home } : null;
      },
      groupsOf: (username) => this.executor.userMgr.getUserGroups(username).map((g) => g.gid),
      groupNamesOf: (username) => this.executor.userMgr.getUserGroups(username).map((g) => g.name),
      authenticate: (username, password) => this.executor.authenticateService('samba', username, password, { tty: 'smb' }).ok,
      hostname: () => this.getHostname(),
    }));
    if (vfs.readFile(SAMBA_CONF_PATH) === null) vfs.writeFile(SAMBA_CONF_PATH, SAMBA_DEFAULT_CONF, 0, 0, 0o022);
    this.executor.serviceMgr.registerConfigCheck('vsftpd', () => {
      const loaded = this.vsftpdService?.loadSettings();
      if (loaded && loaded.ok === false) return isVsftpdOops(loaded.error) ? { ok: false, mainExit: VSFTPD_DIED } : { ok: false, error: loaded.error, verbatim: true };
      if (loaded?.ok === true) this.executor.serviceMgr.registerServiceListener('vsftpd', { processName: 'vsftpd', sockets: [vsftpdSocket(loaded.settings)] });
      return { ok: true };
    });
    this.executor.registerServiceSocketServer('nginx', this.nginxService);
    this.installPrometheusStack(vfs);
    this.executor.nginxService = this.nginxService;
    this.installerRsyslog(vfs);
    this.executor.duringImageBuild(() => this.configureCronPackage(vfs));

    this.publishNginxPorts();

    this.executor.serviceMgr.registerConfigCheck('nginx', (job) => {
      const service = this.nginxService;
      if (!service) return { ok: true };
      // L'ordre est celui de nginx : le fichier d'abord (c'est lui qui
      // nomme les ports), le port ensuite. Un `nginx.conf` absent est un
      // `open()` qui échoue, un `nginx.conf` vide une configuration sans
      // section `events` — deux pannes, deux messages.
      const missing = checkNginxCriticalFiles({
        exists: (p) => this.executor.vfs.exists(p),
        readFile: (p) => this.executor.vfs.readFile(p),
      });
      const error = missing.ok ? service.loadConfig() : (missing.error ?? null);
      // The certificates are read here for the same reason `nginx -t`
      // reads them: a reload that would fail on one must be REFUSED
      // rather than tear the running server down first.
      const tls = error ? null : service.tlsProblem();
      const conflict = error ?? tls ? null : service.portConflict();
      const failure = error ?? tls ?? conflict;
      if (failure) {
        service.reportStartupFailure(failure);
        const output = job === 'reload' ? [failure] : [failure, `nginx: configuration file ${NGINX_CONF_PATH} test failed`];
        return { ok: false, error: failure, controlExit: { tag: 'nginx', exitCode: 1, output } };
      }
      return { ok: true };
    });
    this.executor.serviceMgr.describeDaemon('nginx', () => nginxProcesses(
      this.nginxService?.workerUser() ?? WEB_SERVER_USER,
      this.nginxService?.workerCount(this.executor.hardware.cpu.logicalCpus) ?? 1,
    ));
    const dhcpdInterfaces = (family: 'v4' | 'v6'): string[] => parseDhcpdInterfaces(this.executor.vfs.readFile(DHCPD_DEFAULTS_PATH) ?? '', family);
    this.executor.serviceMgr.describeDaemon('isc-dhcp-server', () => dhcpdProcesses('4', { pid: DHCPD_PID_PATH, conf: DHCPD_CONF_PATH }, dhcpdInterfaces('v4')));
    this.executor.serviceMgr.describeDaemon('isc-dhcp-server6', () => dhcpdProcesses('6', { pid: DHCPD6_PID_PATH, conf: DHCPD6_CONF_PATH }, dhcpdInterfaces('v6')));
    this.executor.serviceMgr.describeDaemon('postfix', postfixProcesses);
    const mailSystem = this.createMailSystem();
    this.mailSystem = mailSystem;
    this.executor.mailSubmission = mailSystem.service;
    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'postfix') return;
      if (event === 'stop') mailSystem.stop();
      else mailSystem.start();
    });
    this.executor.serviceMgr.describeDaemon('unattended-upgrades', unattendedUpgradesProcesses);
    this.executor.serviceMgr.describeDaemon('chrony', chronydProcesses);
    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'nginx') return;
      if (event === 'start') this.trapDaemonSignals('nginx', { reload: ['SIGHUP'], quit: ['SIGTERM', 'SIGINT', 'SIGQUIT'] });
      if (event === 'stop') { this.nginxService?.stopAll(); return; }
      if (event === 'reload') this.nginxService?.reload();
      // La configuration décide des ports, donc `ss` doit suivre la
      // configuration et non la table statique de `SERVICE_LISTENERS` :
      // sans cela, un `listen 8888` laisserait `:80` affiché pour une
      // écoute qui n'existe plus.
      this.publishNginxPorts();
      this.executor.resyncServicePorts('nginx');
    });
  }

  private mailSystem!: PostfixMailSystem;

  private createMailSystem(): PostfixMailSystem {
    const { executor } = this;
    let pid = SMTPD_FIRST_PID;
    const service = new PostfixService({
      files: executor.vfs,
      bus: this.getBus(),
      hostname: () => this.getHostname(),
      zone: () => executor.identity.timezone,
      nowMs: () => executor.simulatedDate().getTime(),
      account: (name) => executor.userMgr.getUser(name),
      reverseNameOf: (address) => reverseNameOf(executor.nss, address),
      log: (program, message, processId) => { executor.logMgr.logAt('mail.info', program, message, processId); },
      nextPid: () => pid++,
      tcp: () => this.getTcpStack(),
      scheduler: () => this.getScheduler(),
      ownsAddress: (address) => IPAddress.tryParse(address)?.isLoopback() === true || address === '::1'
        || this.getInterfaces().some((port) => port.getIPAddress()?.toString() === address),
      maildrop: maildropDirectory(executor.vfs),
      localAddress: () => this.getInterfaces().find((port) => port.getIPAddress() !== null)?.getIPAddress()?.toString(),
      dns: () => {
        const server = /^\s*nameserver\s+(\S+)/m.exec(executor.readFile('/etc/resolv.conf') ?? '')?.[1];
        const address = server === undefined ? null : IPAddress.tryParse(server);
        return address === null ? undefined : createDnsLookupAdapter(this, address);
      },
    });
    return new PostfixMailSystem({
      bus: this.getBus(),
      hostname: () => this.getHostname(),
      tcp: () => this.getTcpStack(),
      readFile: (path) => executor.vfs.readFile(path),
      servicePort: (name) => executor.resolveServicePort(name, 'tcp'),
      masterPid: () => executor.serviceMgr.status('postfix')?.mainPid,
    }, service);
  }

  rsyslogDaemon: LinuxRsyslogDaemon | null = null;
  private rsyslogHost: LinuxRsyslogHost | null = null;
  private rsyslogTimers: ClockTimers | null = null;
  private rsyslogSignalTrap: (() => void) | null = null;

  private configureRsyslogPackage(): void {
    const accounts = this.executor.userMgr;
    this.executor.handleAdduser(['--system', '--group', '--no-create-home', '--quiet', 'syslog']);
    if (!accounts.getUserGroups('syslog').some((group) => group.name === 'adm')) this.executor.handleAdduser(['syslog', 'adm']);
    this.executor.execute('systemd-tmpfiles --create 00rsyslog.conf');
  }

  private configureCronPackage(vfs: typeof this.executor.vfs): void {
    const accounts = this.executor.userMgr;
    if (accounts.getGroup(CRONTAB_GROUP) === undefined) this.executor.handleAdduser(['--system', '--quiet', CRONTAB_GROUP], true);
    const crontab = accounts.getGroup(CRONTAB_GROUP);
    if (crontab === undefined) return;
    if (vfs.exists(CRONTAB_BINARY)) {
      vfs.chown(CRONTAB_BINARY, 0, crontab.gid);
      vfs.chmod(CRONTAB_BINARY, 0o2755);
      addStatOverride(vfs, { owner: 'root', group: CRONTAB_GROUP, mode: 0o2755, path: CRONTAB_BINARY });
    }
    const spool = vfs.resolveInode(CRONTABS_DIRECTORY);
    if (spool === null || spool.type !== 'directory') return;
    vfs.chown(CRONTABS_DIRECTORY, 0, crontab.gid);
    vfs.chmod(CRONTABS_DIRECTORY, 0o1730);
    for (const entry of vfs.listDirectory(CRONTABS_DIRECTORY) ?? []) {
      if (entry.name === '.' || entry.name === '..') continue;
      const path = `${CRONTABS_DIRECTORY}/${entry.name}`;
      const tab = vfs.resolveInode(path, false);
      const owner = tab === null ? undefined : accounts.getUserByUid(tab.uid);
      if (tab === null || tab.type !== 'file' || tab.linkCount !== 1 || owner?.username !== entry.name) continue;
      vfs.chown(path, tab.uid, crontab.gid);
      vfs.chmod(path, 0o600);
    }
  }

  private installerRsyslog(vfs: typeof this.executor.vfs): void {
    for (const [path, content] of RSYSLOG_SEEDED_FILES) {
      if (!vfs.exists(path)) vfs.writeFile(path, content, 0, 0, 0o022, true);
    }
    if (!vfs.exists(RSYSLOG_ROTATE_PATH)) {
      vfs.writeFile(RSYSLOG_ROTATE_PATH, RSYSLOG_ROTATE_UBUNTU, 0, 0, 0o022, true);
      vfs.chmod(RSYSLOG_ROTATE_PATH, 0o755);
    }
    this.executor.duringImageBuild(() => this.configureRsyslogPackage());
    for (const module of RSYSLOG_BINARY_MODULES) {
      const path = `${RSYSLOG_MODULE_DIRECTORY}/${module}.so`;
      if (!vfs.exists(path)) vfs.writeFile(path, '', 0, 0, 0o022, true);
    }
    const executor = this.executor;
    const timers = new ClockTimers(() => this.getSystemClockMs(), () => this.getScheduler());
    this.rsyslogTimers = timers;
    executor.onClockAdvanced(() => timers.pump());
    const mainPid = (): number => executor.serviceMgr.status('rsyslog')?.mainPid ?? 0;
    const pageCache = new IoPageCache();
    const processUsage = new ProcessUsage(pageCache, () => timers.now());
    vfs.onChange((change) => {
      if (change.kind !== 'modified' && change.kind !== 'created') return;
      const inode = vfs.resolveInode(change.path);
      if (inode !== null && inode.type === 'file') pageCache.warm(inode.id, inode.size);
    });
    const host = new LinuxRsyslogHost({
      vfs,
      vfsReader: { read: (path) => vfs.readFile(path) },
      timers,
      journal: executor.logMgr.syslogSocket,
      localSockets: executor.localDatagramSockets,
      udp: this,
      tcp: () => this.getTcpStack(),
      http: { net: this.net, trustAnchors: () => this.trustStore.anchors() },
      holdFile: (path, creation) => executor.logMgr.holdFile(path, creation),
      usage: processUsage,
      resourceUsage: () => {
        const pid = mainPid();
        const record = executor.processMgr.get(pid);
        if (record === undefined) return {};
        return processUsage.snapshot(record.rss, record.cpuTime * 1000, executor.descriptorCountOf(pid));
      },
      descriptorLimitReached: () => {
        const pid = mainPid();
        return pid !== 0 && !executor.processMgr.canOpenDescriptor(pid, executor.descriptorSourcesFor(pid));
      },
      userNameOfUid: (uid) => executor.userMgr.getUserByUid(uid)?.username ?? null,
      supplementaryGidsOf: (userName) => executor.userMgr.getUserGroups(userName).map((group) => group.gid),
      applyCredentials: (uid, gid) => {
        const record = executor.processMgr.get(mainPid());
        if (record === undefined) return;
        record.uid = record.euid = record.suid = record.fsuid = uid;
        record.gid = record.egid = record.sgid = record.fsgid = gid;
        record.user = executor.userMgr.uidToName(uid);
      },
      setOpenFilesLimit: (limit) => {
        const record = executor.processMgr.get(mainPid());
        if (record === undefined) return null;
        const { hard } = rlimitOf(record.rlimits, 'nofile');
        const errno = setRlimit(record.rlimits, 'nofile', { soft: limit, hard: limit }, record.uid === 0);
        return errno === null ? null : { errno, hardLimit: hard };
      },
      runProgram: (argv, uid, gid, parentPid, stdin) => this.runDaemonProgram(argv, uid, gid, parentPid, stdin),
      wallMs: () => this.getSystemClockMs(),
      monotonicMs: () => this.getMonotonicClockMs(),
      bootTimeMs: () => executor.lifecycle.bootedAt()?.getTime() ?? this.getSystemClockMs(),
      hostname: () => this.getHostname(),
      domainName: () => null,
      timezone: () => executor.identity.timezone,
      environment: () => undefined,
      localAddresses: () => this.localAddressTexts(),
      addressesOfDevice: (device) => this.addressTextsOf(device),
      uidOf: (name) => (/^\d+$/.test(name) ? Number(name) : executor.userMgr.getUser(name)?.uid ?? null),
      gidOf: (name) => (/^\d+$/.test(name) ? Number(name) : executor.userMgr.getGroup(name)?.gid ?? null),
      userExists: (name) => executor.userMgr.getUser(name) !== undefined,
      terminals: () => this.loggedInTerminals(),
      writeTerminal: (tty, text) => this.writeTerminal(tty, text),
      resolveAddresses: (name) => executor.resolveHostAddresses(name),
      reverseName: (address) => reverseNameOf(executor.nss, address),
      servicePort: (name, protocol) => executor.resolveServicePort(name, protocol),
      querySrv: (name) => {
        const resolver = readResolverIP(executor);
        const server = resolver === '' ? null : parseDnsServerLiteral(resolver);
        return server === null ? null : this.queryDnsServerSync(server, name, 'SRV');
      },
      processDetails: (pid) => {
        const process = executor.processMgr.get(pid);
        return process === undefined ? null : { comm: process.comm, exe: executor.procExeLinkText(pid) ?? '', cmdline: process.command };
      },
      isAlive: (pid) => executor.processMgr.get(pid) !== undefined,
      daemonPid: mainPid,
      ipv6Enabled: () => true,
      submitLibcSyslog: (priority, message) => { executor.logMgr.submitLibcSyslog(priority, 'rsyslogd', mainPid(), message, timers.now()); },
      setConsoleLogLevel: (level) => { executor.logMgr.consoleLogLevel = level; return null; },
      restoreConsoleLogLevel: () => { executor.logMgr.consoleLogLevel = 4; },
      openKernelLog: (onData) => executor.logMgr.openKmsg(onData),
    });
    this.rsyslogHost = host;
    const daemon = new LinuxRsyslogDaemon(host, mainPid, (path) => vfs.exists(path));
    this.rsyslogDaemon = daemon;
    executor.rsyslogDaemon = daemon;
    executor.registerServiceSocketServer('rsyslog', daemon);

    executor.serviceMgr.registerConfigCheck('rsyslog', () => {
      if (daemon.isRunning) return { ok: true };
      const verification = daemon.verify();
      if (verification.fatalCode !== null) {
        return { ok: false, error: [...verification.lines, runFailedText(verification.fatalCode)].join('\n'), verbatim: true };
      }
      if (verification.abortOnUncleanConfig && verification.hadErrors) {
        return { ok: false, error: [...verification.lines, UNCLEAN_CONFIG_ABORT_TEXT].join('\n'), verbatim: true };
      }
      return { ok: true };
    });

    let runningPid = 0;
    const startDaemon = (): void => {
      if (daemon.isRunning) return;
      processUsage.reset();
      const outcome = daemon.start();
      if ('lines' in outcome) {
        for (const line of outcome.runFailed ? [...outcome.lines, runFailedText(outcome.fatalCode)] : outcome.lines) {
          executor.logMgr.submitLibcSyslog(LOG_DAEMON_INFO, 'rsyslogd', mainPid(), line.replace(/^rsyslogd: /, ''), timers.now());
        }
        executor.serviceMgr.markFailed('rsyslog', 'exit-code');
        return;
      }
      runningPid = mainPid();
      this.rsyslogSignalTrap?.();
      const releaseHup = executor.processMgr.trapSignal(mainPid(), 'SIGHUP', () => daemon.hup());
      const interrupt = (signal: 'SIGINT' | 'SIGQUIT', number: number): (() => void) => executor.processMgr.trapSignal(mainPid(), signal, () => {
        if (!daemon.permitsCtlC()) return;
        daemon.stop(number);
        executor.processMgr.exit(mainPid(), 0);
      });
      const releaseInterrupt = interrupt('SIGINT', 2);
      const releaseQuit = interrupt('SIGQUIT', 3);
      this.rsyslogSignalTrap = () => { releaseHup(); releaseInterrupt(); releaseQuit(); };
      this.publishRsyslogPorts();
    };
    const stopDaemon = (killed = false): void => {
      this.rsyslogSignalTrap?.();
      this.rsyslogSignalTrap = null;
      if (killed) daemon.vanish();
      else {
        host.execution.resume();
        daemon.stop();
      }
      host.dispose();
      executor.resyncServicePorts('rsyslog');
    };
    this.getBus().subscribe('linux.process.exited', (event) => {
      const { pid, signal } = event.payload as { pid: number; signal?: string };
      if (daemon.isRunning && pid === runningPid) stopDaemon(signal === 'SIGKILL');
    });
    this.getBus().subscribe('linux.process.state-changed', (event) => {
      const { pid, to } = event.payload as { pid: number; to: string };
      if (!daemon.isRunning || pid !== runningPid) return;
      if (to === 'T') host.execution.suspend();
      else host.execution.resume();
    });
    executor.serviceMgr.onLifecycle((event, name) => {
      if (name === 'lldpd') {
        this.setLldpEmission(event !== 'stop');
        return;
      }
      if (name !== 'rsyslog') return;
      if (event === 'stop') { stopDaemon(); return; }
      if (event === 'reload') { daemon.hup(); return; }
      startDaemon();
      executor.resyncServicePorts('rsyslog');
    });
    if (executor.serviceMgr.status('rsyslog')?.state === 'active') startDaemon();
    this.publishRsyslogPorts();
  }

  private publishRsyslogPorts(): void {
    const daemon = this.rsyslogDaemon;
    if (daemon === null) return;
    this.executor.serviceMgr.registerServiceListener('rsyslog', {
      processName: 'rsyslogd',
      sockets: daemon.listeningSockets(),
    });
  }

  private localAddressTexts(): string[] {
    const addresses = ['127.0.0.1', '::1'];
    for (const port of this.getPorts()) {
      const v4 = port.getIPAddress();
      if (v4 !== null) addresses.push(v4.toString());
      for (const entry of port.getIPv6Addresses()) addresses.push(entry.address.toString());
    }
    return addresses;
  }

  private addressTextsOf(device: string): string[] | null {
    const port = this.getPort(device);
    if (port === undefined) return null;
    const v4 = port.getIPAddress();
    return [...(v4 === null ? [] : [v4.toString()]), ...port.getIPv6Addresses().map((entry) => entry.address.toString())];
  }

  /** Le serveur nginx de cette machine — `null` avant l'amorçage. */
  nginxService: LinuxNginxService | null = null;
  nfsService: LinuxNfsService | null = null;
  vsftpdService: LinuxVsftpdService | null = null;

  getPam(): LinuxPam {
    return this.executor.pam;
  }

  /** L'agent NTP de cette machine — le MÊME moteur que Cisco et Huawei. */
  private _ntpAgent: NtpAgent | null = null;
  getNtpAgent(): NtpAgent {
    if (!this._ntpAgent) {
      this._ntpAgent = new NtpAgent(this as unknown as NtpHost, () => this.getBus(), () => this.getScheduler());
    }
    return this._ntpAgent;
  }

  /** Le démon chrony — `null` avant l'amorçage. */
  chronyService: LinuxChronyService | null = null;

  private static readonly INTERFACE_CONFIGURING_UNIT = 'systemd-networkd';

  hasPackageDatabase(): boolean {
    return this.executor.vfs.exists(DPKG_STATUS_PATH);
  }

  openPackageDatabase(): void {
    packageRecords(aptHostOf(this.executor));
  }

  bootFromRestoredDisk(restoreLogs?: () => void): void {
    this.executor.netConfig.declareConfiguredResolvers(this.net);
    this.executor.bootFromRestoredDisk(new Set([LinuxMachine.INTERFACE_CONFIGURING_UNIT]), restoreLogs);
    if (restoreLogs === undefined) return;
    this.ensureLocalConsoleSession();
    for (const session of this.shellSessions.values()) this.logInAgain(session);
  }

  savedKernelAudit(): string | undefined {
    return this.executor.serviceMgr.status('auditd') === null ? undefined : saveKernelAudit(this.executor);
  }

  resumeKernelAudit(saved: string): void {
    restoreKernelAudit(this.executor, saved);
  }

  reachItsPeersAgain(): void {
    this.askUnansweredNeighboursAgain();
    this.rsyslogDaemon?.retrySuspendedActions();
  }

  mountFstabFileSystems(): void {
    this.executor.mountFstabFileSystems();
  }

  private ntpPortsBound = new Set<number>();
  private readonly ntpClientSockets = new Map<number, import('./EndHost').ConnectedUdpSocket>();

  /**
   * chrony (`docs/PRD-NTP-Tutoriel.md` §4) — le paquet était déclaré
   * installé et RIEN n'existait : ni binaire, ni unité, ni fichier de
   * configuration. Une machine annonçait un logiciel qu'elle n'avait
   * pas, tandis que `timedatectl` affirmait sur la même machine
   * `System clock synchronized: yes` et `NTP service: active`.
   *
   * Le démon n'apporte pas un second moteur NTP : il pilote celui que
   * les routeurs utilisent déjà. Ce qu'il apporte est ce que chronyd
   * apporte vraiment — la lecture de son fichier de configuration.
   */
  private radvdPortViews(): RadvdPortView[] {
    return [...this.ports.values()].filter((port) => port.getName() !== 'lo').map((port) => ({
      name: port.getName(),
      isUp: !port.isAdminDown(),
      isRunning: port.isOperationallyUp(),
      mtu: port.getIPv6MTU(),
      mac: port.getMAC(),
      linkLocal: port.getLinkLocalIPv6(),
      addresses: port.getIPv6Addresses().map((entry) => entry.address),
      globalPrefixes: port.getIPv6Addresses()
        .filter((entry) => !entry.address.isLinkLocal() && !entry.address.isLoopback())
        .map((entry) => ({ prefix: entry.address.getNetworkPrefix(entry.prefixLength), length: entry.prefixLength })),
    }));
  }

  private initRadvd(): void {
    const executor = this.executor;
    let controlPid = 0;
    const pid = (): number => executor.serviceMgr.getPortBinding('radvd')?.mainPid ?? (controlPid ||= 20000 + (this.radvdDraws++ % 1000));
    const priority: Record<string, number> = { crit: 2, err: 3, warning: 4, info: 6, debug: 7 };
    const service = new LinuxRadvdService({
      readConfig: (path) => executor.readFile(path),
      ports: () => this.radvdPortViews(),
      forwardingAll: () => this.ipv6Conf.forwards('all'),
      forwardingOn: (name) => this.ipv6Conf.forwards(name),
      joinAllRouters: (name) => { this.joinIPv6Group(name, 'ff02::2'); },
      leaveAllRouters: (name) => { this.leaveIPv6Group(name, 'ff02::2'); },
      send: (name, source, destination, message) => this.sendIcmpv6Message(name, source, destination, message, 16),
      nowMs: () => this.simulatedNowMs(),
      schedule: (callback, delayMs) => this.scheduleCancellableTimer(callback, delayMs),
      random: () => parseInt(simulatedDigest(`${this.name}:radvd:${this.radvdDraws++}`).slice(0, 8), 16) / 0x100000000,
      log: (level, message) => {
        if (level === 'debug') return;
        executor.logMgr.logService('radvd', 'radvd', message, pid(), priority[level]);
      },
    });
    this.radvdService = service;
    executor.radvdService = service;
    executor.serviceMgr.registerConfigCheck('radvd', () => {
      if (executor.readFile(RADVD_CONFIG_PATH) === null && !service.isRunning()) {
        return { ok: false, error: jobFailedMessage('radvd', 'resources'), verbatim: true };
      }
      const started = service.start();
      if (started.ok) return { ok: true };
      return { ok: false, verbatim: true, error: jobFailedMessage('radvd', 'exit-code') };
    }, { checksOnReload: false });
    executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'radvd') return;
      if (event === 'stop') service.stop();
      else if (event === 'reload') service.reload();
      else if (event === 'restart') service.stop();
    });
    this.onRouterDiscovery(({ portName, packet, message }) => {
      if (message.icmpType === 'router-solicitation') {
        const ndp = message.ndp;
        const options = ndp?.ndpType === 'router-solicitation' ? ndp.options : [];
        service.receiveSolicitation(portName, packet.sourceIP.withScopeId(null), options.some((o) => o.optionType === 'source-link-layer'), packet.hopLimit);
      } else if (message.ndp?.ndpType === 'router-advertisement' && !this.isLocalAddress6(packet.sourceIP)) {
        const ra = message.ndp;
        service.receiveAdvertisement(portName, packet.sourceIP.withScopeId(null), {
          curHopLimit: ra.curHopLimit, managed: ra.managedFlag, other: ra.otherConfigFlag,
          reachableTime: ra.reachableTime, retransTimer: ra.retransTimer, options: ra.options,
        });
      }
    });
    const bus = this.getBus();
    bus.subscribeWhere('host.link.state-changed', (p) => p.deviceId === this.id, (event) => service.linkChanged(event.payload.iface));
    bus.subscribeWhere('host.address.changed', (p) => p.deviceId === this.id, (event) => service.linkChanged(event.payload.iface));
  }

  tftpdService: LinuxTftpdService | null = null;

  private initTftpd(): void {
    const executor = this.executor;
    const service = new LinuxTftpdService({
      vfs: executor.vfs,
      endpoint: this,
      readFile: (path) => executor.readFile(path),
      account: (username) => {
        const entry = executor.userMgr.getUser(username);
        return entry ? { uid: entry.uid, gid: entry.gid, home: entry.home } : null;
      },
      groupsOf: (username) => executor.userMgr.getUserGroups(username).map((g) => g.gid),
    });
    this.tftpdService = service;
    executor.serviceMgr.registerConfigCheck('tftpd-hpa', () => ({ ok: true }), { checksOnReload: false });
    executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'tftpd-hpa') return;
      if (event === 'start' || event === 'restart') {
        service.stop();
        const started = service.start();
        if (!started.ok) executor.serviceMgr.markFailed('tftpd-hpa', started.error ?? 'in.tftpd failed to start');
      } else if (event === 'stop') service.stop();
    });
  }

  snmpdService: LinuxSnmpdService | null = null;

  private initSnmpd(): void {
    const executor = this.executor;
    seedSnmpdFiles(executor.vfs);
    const pid = (): number => executor.serviceMgr.status('snmpd')?.mainPid ?? 1;
    const priorityNames: Record<number, string> = { 3: 'err', 4: 'warning', 6: 'info' };
    const service = new LinuxSnmpdService({
      readFile: (path) => executor.readFile(path),
      filesIn: (directory) => executor.vfs.listDirectory(directory)?.map(({ name }) => name) ?? null,
      writeFile: (path, text) => { executor.vfs.writeFile(path, text, 0, 0, 0o022); },
      appendFile: (path, text) => executor.vfs.writeFile(path, text, 0, 0, 0o022, true),
      udpBind: (address, port, listener) => this.bindDaemonUdp(address, port, listener, SNMPD_PROCESS_NAME, pid()),
      udpClose: (address, port) => {
        if (address === '0.0.0.0') this.udpClose(port, undefined, pid());
        else this.udpCloseAddress(address, port);
      },
      isLocalAddress: (address) => (address instanceof IPv6Address ? this.isLocalAddress6(address) : this.isLocalAddress(address)),
      resolveHost: (name) => {
        const found = forwardAddressOf(executor.nss, name);
        return found === null ? null : IPAddress.tryParse(found);
      },
      logSyslog: (priority, facility, text) => {
        executor.logMgr.logAt(`${facility}.${priorityNames[priority] ?? 'info'}`, SNMPD_PROCESS_NAME, text.replace(/\n$/, ''), pid());
      },
      terminal: () => undefined,
      host: () => ({
        id: this.id,
        name: this.name,
        getHostname: () => this.getHostname(),
        getPort: (name) => this.getPort(name),
        getPorts: () => Array.from(this.getPorts().values()),
        sendFrame: (portName, frame) => { this.sendFrame(portName, frame); },
        getSysDescr: () => cmdUname(['-snrvm'], kernelHostname(executor.vfs), executor.identity.kernel),
        getSysObjectId: () => '1.3.6.1.4.1.8072.3.2.10',
        sendUdpDatagram: (request) => this.sendUdpDatagram(request),
        ipCounters: () => ({ inReceives: this.getProtocolCounters().ipInReceives, outRequests: this.getProtocolCounters().ipOutRequests }),
      }),
      bus: () => this.getBus(),
      scheduler: () => this.getScheduler(),
      home: () => executor.userMgr.getUser(executor.userMgr.currentUser)?.home ?? '/root',
      pid,
      trapReload: (handler) => executor.processMgr.trapSignal(pid(), 'SIGHUP', handler),
    });
    this.snmpdService = service;
    executor.snmpdService = service;
    executor.serviceMgr.registerConfigCheck('snmpd', () => ({ ok: true }), { checksOnReload: false });
    executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'snmpd') return;
      if (event === 'start' || event === 'restart') {
        service.stop();
        const started = service.startPending();
        if (!started.ok) executor.serviceMgr.markFailed('snmpd', started.error ?? 'snmpd failed to start');
      } else if (event === 'stop') service.stop();
      else if (event === 'reload') service.reload();
    });
  }

  snmptrapdService: LinuxSnmptrapdService | null = null;

  private bindDaemonUdp(address: string, port: number, listener: (datagram: ListenDatagram) => void, processName: string, pid: number): boolean {
    const deliver = ({ inPort, sourceIP, destinationIP, udp }: UdpDelivery): void => {
      if (!(sourceIP instanceof IPAddress) || !(destinationIP instanceof IPAddress)) return;
      listener({ inPort, udp, sourceIP, sourcePort: udp.sourcePort, destinationIP, payload: udp.payload });
    };
    if (address === '0.0.0.0') return this.udpBind(port, deliver, processName, { pid, uid: 0 }) !== false;
    try {
      this.udpBindAddress(address, port, deliver, processName, undefined, { pid, uid: 0 });
      return true;
    } catch {
      return false;
    }
  }

  private snmpClientHost(): SnmpClientHost {
    return {
      udpBind: (port, listener, name) => this.udpBind(port, listener, name),
      udpClose: (port) => this.udpClose(port),
      sendUdpDatagram: (request) => this.sendUdpDatagram(request),
      getScheduler: () => this.getScheduler(),
    };
  }

  private initSnmptrapd(): void {
    const executor = this.executor;
    if (!executor.vfs.exists('/etc/snmp')) executor.vfs.mkdirp('/etc/snmp', 0o755, 0, 0);
    const pid = (): number => executor.serviceMgr.status('snmptrapd')?.mainPid ?? 1;
    const priorityNames: Record<number, string> = { 3: 'err', 4: 'warning', 6: 'info' };
    const service = new LinuxSnmptrapdService({
      readFile: (path) => executor.readFile(path),
      writeFile: (path, text) => { executor.vfs.writeFile(path, text, 0, 0, 0o022); },
      appendFile: (path, text) => executor.vfs.writeFile(path, text, 0, 0, 0o022, true),
      udpBind: (address, port, listener) => this.bindDaemonUdp(address, port, listener, SNMPTRAPD_PROCESS_NAME, pid()),
      udpClose: (address, port) => {
        if (address === '0.0.0.0') this.udpClose(port, undefined, pid());
        else this.udpCloseAddress(address, port);
      },
      isLocalAddress: (address) => (address instanceof IPv6Address ? this.isLocalAddress6(address) : this.isLocalAddress(address)),
      forward: (destination, destinationPort, payload) => {
        const session = SnmpClientSession.open(this.snmpClientHost(), SNMPTRAPD_PROCESS_NAME);
        if (session === null) return false;
        try {
          return session.notify(destination, PortNumber.of(destinationPort), payload);
        } finally {
          session.close();
        }
      },
      send: (destination, destinationPort, source, sourcePort, payload) => this.sendUdpDatagram({
        destination, destinationPort, source, sourcePort, payload, payloadBytes: 48 + payload.varBindings.length * 16,
      }),
      logSyslog: (priority, facility, text) => {
        executor.logMgr.logAt(`${facility}.${priorityNames[priority] ?? 'info'}`, SNMPTRAPD_PROCESS_NAME, text.replace(/\n$/, ''), pid());
      },
      runCommand: (command, input) => executor.runDaemonCommand(pid(), command, input),
      reverseName: (address) => reverseNameOf(executor.nss, address.toString()),
      resolveHost: (name) => {
        const found = forwardAddressOf(executor.nss, name);
        return found === null ? null : IPAddress.tryParse(found);
      },
      nowMs: () => executor.simulatedDate().getTime(),
      zone: () => executor.identity.getTimeZone(),
      home: () => executor.userMgr.getUser(executor.userMgr.currentUser)?.home ?? '/root',
      pid,
      trapReload: (handler) => executor.processMgr.trapSignal(pid(), 'SIGHUP', handler),
      terminal: () => undefined,
    });
    this.snmptrapdService = service;
    executor.snmptrapdService = service;
    executor.serviceMgr.registerConfigCheck('snmptrapd', () => ({ ok: true }), { checksOnReload: false });
    executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'snmptrapd') return;
      if (event === 'start' || event === 'restart') {
        service.stop();
        const started = service.startPending();
        if (!started.ok) executor.serviceMgr.markFailed('snmptrapd', started.error ?? 'snmptrapd failed to start');
      } else if (event === 'stop') service.stop();
      else if (event === 'reload') service.reload();
    });
  }

  private openNtpClientSocket(processName: string, server: IPAddress, port: number, localPort: number | null, pid?: number): number | null {
    const socket = this.udpConnect(server, port, {
      processName, pid, ...(localPort === null ? {} : { localPort }),
      onDatagram: ({ inPort, sourceIP, udp }) => this.getNtpAgent().handleUdp(inPort, sourceIP as IPAddress, udp),
    });
    if (typeof socket === 'string') return null;
    this.ntpClientSockets.set(socket.localPort, socket);
    return socket.localPort;
  }

  private closeNtpClientSocket(localPort: number): void {
    this.ntpClientSockets.get(localPort)?.close();
    this.ntpClientSockets.delete(localPort);
  }

  radvdService: LinuxRadvdService | null = null;
  private radvdDraws = 0;

  private initChrony(): void {
    const vfs = this.executor.vfs;
    for (const dir of ['/etc/chrony', '/var/lib/chrony', '/var/log/chrony']) {
      if (!vfs.exists(dir)) vfs.mkdirp(dir, 0o755, 0, 0);
    }
    if (!vfs.exists(CHRONY_CONF_PATH)) {
      vfs.writeFile(CHRONY_CONF_PATH, LinuxChronyService.confParDefaut(), 0, 0, 0o022, true);
    }
    // Le paquet Debian dépose aussi le fichier de clés, VIDE de clés et
    // plein de commentaires — c'est ce que `keyfile` du fichier de
    // configuration désigne. Le mode 0640 root:root n'est pas décoratif :
    // un fichier de clés lisible par tous est le défaut que la
    // documentation de chrony signale en premier.
    if (!vfs.exists(CHRONY_KEYS_PATH)) {
      vfs.writeFile(CHRONY_KEYS_PATH, CHRONY_KEYS_DEBIAN, 0, 0, 0o137);
    }
    this.chronyService = new LinuxChronyService({
      readFile: (p) => vfs.readFile(p),
      ntp: () => this.getNtpAgent(),
      bindNtpPort: (port) => {
        if (this.ntpPortsBound.has(port)) return true;
        const bound = this.udpBind(port, ({ inPort, sourceIP, udp }) => {
          this.getNtpAgent().handleUdp(inPort, sourceIP as IPAddress, udp);
        }, 'chronyd') !== false;
        if (bound) this.ntpPortsBound.add(port);
        return bound;
      },
      releaseNtpPort: (port) => {
        if (!this.ntpPortsBound.delete(port)) return;
        this.udpClose(port);
      },
      openClientSocket: (server, port, localPort) => this.openNtpClientSocket('chronyd', server, port, localPort, this.executor.serviceMgr.status('chrony')?.mainPid),
      closeClientSocket: (localPort) => this.closeNtpClientSocket(localPort),
      daemonExited: (reason) => this.executor.serviceMgr.markFailed('chrony', reason),
      zoneOffsetSeconds: (zone, atMs) => offsetSecondsIn(zoneNamedInEnvironment(vfs, zone), atMs),
      resolver: {
        addressInfo: (name) => getAddrInfo(this.executor.nss, name, { port: this.destinationSelectionPort(), policy: this.destinationPolicy() }),
        schedule: (callback, delayMs) => {
          const scheduler = this.getScheduler();
          const handle = scheduler.setTimeout(callback, delayMs);
          return () => scheduler.clear(handle);
        },
      },
      bindCommandAddress: (address, port, listener) => {
        if (address === '0.0.0.0') return this.udpBind(port, listener, 'chronyd') !== false;
        this.udpBindAddress(address, port, listener, 'chronyd');
        return true;
      },
      releaseCommandAddress: (address, port) => {
        if (address === '0.0.0.0') this.udpClose(port);
        else this.udpCloseAddress(address, port);
      },
      sendUdpDatagram: (request) => this.sendUdpDatagram(request),
      listDirectory: (path) => this.executor.vfs.listDirectory(path)?.map((entry) => entry.name) ?? null,
      writeFile: (path, content, mode) => this.executor.vfs.writeFile(path, content, 0, 0, 0o777 & ~mode),
      tcpStack: () => this.getTcpStack(),
      trustAnchors: () => this.trustStore.anchors(),
      identity: () => ({
        processName: 'chronyd', service: 'chrony',
        pid: this.executor.serviceMgr.status('chrony')?.mainPid,
      }),
      log: (message, severity) => this.logChronyd(message, severity),
    });
    this.executor.chronyService = this.chronyService;
    this.getNtpAgent().setControlSockets({
      open: (server, port) => this.openNtpClientSocket('ntpq', server, port, null),
      close: (localPort) => this.closeNtpClientSocket(localPort),
    });
    this.executor.ntpAgent = () => this.getNtpAgent();
    this.executor.dnsUpdateSender = () => (server, request, key) =>
      sendDynamicUpdate(this, server, request, 2000, key);

    // Le fichier absent EMPÊCHE le démarrage, le fichier vide non :
    // c'est la distinction que `CriticalFiles.ts` tient déjà pour sshd,
    // et elle vaut pour chronyd.
    this.executor.serviceMgr.registerConfigCheck('chrony', () => {
      this.chronydStartupLines = [];
      const r = this.chronyService?.start();
      if (r && r.ok === false) {
        this.flushChronydStartupLines(undefined);
        return { ok: false, error: jobFailedMessage('chrony', 'exit-code'), verbatim: true };
      }
      const mainPid = this.executor.serviceMgr.status('chrony')?.mainPid;
      if (mainPid !== undefined) this.flushChronydStartupLines(mainPid);
      return { ok: true };
    });
    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'chrony') return;
      if (event === 'start') { this.flushChronydStartupLines(this.executor.serviceMgr.status('chrony')?.mainPid); return; }
      if (event === 'stop') { this.chronyService?.stop(); return; }
      if (event === 'reload') this.chronyService?.reload();
    });
  }

  private chronydStartupLines: { message: string; severity?: DaemonLogSeverity }[] | null = null;
  private chronydPid: number | undefined;

  private logChronyd(message: string, severity?: DaemonLogSeverity): void {
    const mainPid = this.executor.serviceMgr.status('chrony')?.mainPid;
    if (this.chronydStartupLines !== null) {
      if (mainPid === undefined) {
        this.chronydStartupLines.push({ message, severity });
        return;
      }
      this.flushChronydStartupLines(mainPid);
    }
    if (mainPid !== undefined) this.chronydPid = mainPid;
    this.executor.logMgr.logDaemon('chronyd', message, this.chronydPid, 'chrony', severity);
  }

  private flushChronydStartupLines(pid: number | undefined): void {
    const lines = this.chronydStartupLines ?? [];
    this.chronydStartupLines = null;
    this.chronydPid = pid ?? this.executor.logMgr.allocatePid();
    for (const line of lines) this.executor.logMgr.logDaemon('chronyd', line.message, this.chronydPid, 'chrony', line.severity);
  }

  /** Déclare à systemd les ports que la configuration de nginx demande. */

  /**
   * docs/PRD-Manquements.md §M4a — apache2 really listens.
   *
   * Same wiring as nginx, deliberately: the two units have to behave the
   * same way under `systemctl`, otherwise the "compare the two servers"
   * lab also compares the simulator's own defects. They share port 80 and
   * therefore its conflict, in both directions.
   */
  private initApache(): void {
    const vfs = this.executor.vfs;
    for (const dir of ['/etc/apache2', APACHE_SITES_AVAILABLE, APACHE_SITES_ENABLED,
                       APACHE_MODS_ENABLED, APACHE_MODS_AVAILABLE, '/etc/apache2/conf-enabled',
                       APACHE_DOCROOT, '/var/log/apache2']) {
      if (!vfs.exists(dir)) vfs.mkdirp(dir, 0o755, 0, 0);
    }
    if (!vfs.exists(APACHE_CONF_PATH)) vfs.writeFile(APACHE_CONF_PATH, APACHE_CONF, 0, 0, 0o022, true);
    if (!vfs.exists(APACHE_PORTS_PATH)) vfs.writeFile(APACHE_PORTS_PATH, APACHE_PORTS_CONF, 0, 0, 0o022, true);
    // `envvars` is what makes `${APACHE_LOG_DIR}` mean something. Without
    // it the shipped `CustomLog ${APACHE_LOG_DIR}/access.log` names a
    // directory literally called `${APACHE_LOG_DIR}`, and no request is
    // ever logged where an operator looks for it.
    if (!vfs.exists(APACHE_ENVVARS_PATH)) {
      vfs.writeFile(APACHE_ENVVARS_PATH, APACHE_ENVVARS, 0, 0, 0o022, true);
    }
    const site = `${APACHE_SITES_AVAILABLE}/000-default.conf`;
    if (!vfs.exists(site)) vfs.writeFile(site, APACHE_DEFAULT_SITE, 0, 0, 0o022, true);
    // Available and NOT enabled, exactly as Debian ships it: `a2ensite
    // default-ssl` is the learner's own step, and so is producing the
    // certificate it names.
    const sslSite = `${APACHE_SITES_AVAILABLE}/default-ssl.conf`;
    if (!vfs.exists(sslSite)) vfs.writeFile(sslSite, APACHE_DEFAULT_SSL_SITE, 0, 0, 0o022, true);
    // `a2ensite` is only an `ln -s`: the link is what a learner removes
    // with `a2dissite`, so `rm` has to be enough too.
    if (!vfs.exists(`${APACHE_SITES_ENABLED}/000-default.conf`)) {
      vfs.createSymlink(`${APACHE_SITES_ENABLED}/000-default.conf`,
        '../sites-available/000-default.conf', 0, 0);
    }
    // The modules Debian enables at install time. `apachectl -M` READS
    // them rather than reciting them: an `ln -s` made by hand under
    // `mods-enabled` has to show up there and an `rm` has to remove it,
    // since that is all `a2enmod`/`a2dismod` do.
    // `mods-available` d'abord : c'est là que vivent les fichiers, et
    // `mods-enabled` n'en contient que des liens. Sans ce répertoire,
    // `a2enmod ssl` n'aurait rien à lier — et c'est la distinction
    // disponible/activé qui porte toute la leçon.
    const sslConfFile = `${APACHE_MODS_AVAILABLE}/ssl.conf`;
    if (!vfs.exists(sslConfFile)) vfs.writeFile(sslConfFile, APACHE_SSL_CONF, 0, 0, 0o022, true);
    for (const module of APACHE_AVAILABLE_MODULES) {
      const loadFile = `${APACHE_MODS_AVAILABLE}/${module}.load`;
      if (!vfs.exists(loadFile)) {
        vfs.writeFile(loadFile, apacheModuleLoadFile(module), 0, 0, 0o022, true);
      }
    }
    for (const module of APACHE_DEFAULT_MODULES) {
      const loadFile = `${APACHE_MODS_ENABLED}/${module}.load`;
      if (!vfs.exists(loadFile)) {
        vfs.createSymlink(loadFile, `../mods-available/${module}.load`, 0, 0);
      }
    }
    // Ubuntu's default page is only laid down if nginx has not already
    // written its own: both serve `/var/www/html`, and on a real machine
    // the last one installed does not overwrite the first either.
    const welcome = `${APACHE_DOCROOT}/index.html`;
    if (!vfs.exists(welcome)) vfs.writeFile(welcome, APACHE_DEFAULT_PAGE, 0, 0, 0o022, true);

    this.apacheService = new LinuxApacheService({
      fs: this.webServerFiles(vfs),
      tcpStack: () => this.getTcpStack(),
      portTaken: (port) => this.getTcpStack().listListeners().some((l) => l.localPort === port),
      appendLog: (path, line) => this.executor.logMgr.appendLine(path, line),
      openLog: (path) => { this.executor.logMgr.openNamedLog(path); },
      workerPid: () => this.executor.serviceMgr.processesOf('apache2').at(-1)?.pid ?? null,
      now: () => this.executor.simulatedDate(),
    });

    this.executor.registerServiceSocketServer('apache2', this.apacheService);
    this.executor.apacheService = this.apacheService;
    this.publishApachePorts();

    this.executor.serviceMgr.registerConfigCheck('apache2', (job) => {
      const service = this.apacheService;
      if (!service) return { ok: true };
      const error = service.loadConfig();
      const tls = error ? null : service.tlsProblem();
      const conflict = error ?? tls ? null : service.portConflict();
      const failure = error ?? tls ?? conflict;
      if (failure) {
        service.reportStartupFailure(failure);
        const output = [failure, `Action '${job === 'reload' ? 'graceful' : 'start'}' failed.`, 'The Apache error log may have more information.'];
        return { ok: false, error: failure, controlExit: { tag: 'apachectl', exitCode: 1, output } };
      }
      return { ok: true };
    });
    this.executor.serviceMgr.describeDaemon('apache2', () => apacheProcesses(this.apacheService?.runUser() ?? WEB_SERVER_USER));
    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'apache2') return;
      if (event === 'start') this.trapDaemonSignals('apache2', { reload: ['SIGHUP', 'SIGUSR1'], quit: ['SIGTERM'] });
      if (event === 'stop') { this.apacheService?.stopAll(); return; }
      if (event === 'reload') this.apacheService?.reload();
      this.publishApachePorts();
      this.executor.resyncServicePorts('apache2');
    });
  }

  private publishApachePorts(): void {
    const service = this.apacheService;
    if (!service) return;
    if (service.loadConfig() !== null) return;
    const ports = service.configuredPorts();
    if (ports.length === 0) return;
    this.executor.serviceMgr.registerServiceListener('apache2', {
      processName: 'apache2',
      sockets: ports.map((port) => ({ port, protocol: 'tcp' as const })),
    });
  }

  /** This machine's apache2 server — `null` before boot. */
  private apacheService: LinuxApacheService | null = null;

  private publishNginxPorts(): void {
    const service = this.nginxService;
    if (!service) return;
    if (service.loadConfig() !== null) return;
    const ports = service.configuredPorts();
    if (ports.length === 0) return;
    this.executor.serviceMgr.registerServiceListener('nginx', {
      processName: 'nginx',
      sockets: ports.map((port) => ({ port, protocol: 'tcp' as const })),
    });
  }

  private initSshFiles(): void {
    this.getSshServerContext();
    const vfs = this.executor.vfs;
    const id = this.executor.identity;
    provisionUpdateNotifierState(aptHostOf(this.executor));
    if (!vfs.exists('/etc/issue')) {
      vfs.writeFile('/etc/issue', id.toIssue(), 0, 0, 0o022);
    }
    if (!vfs.exists('/etc/issue.net')) {
      vfs.writeFile('/etc/issue.net', id.toIssueNet(), 0, 0, 0o022);
    }
  }

  private wireNetworkConfigLifecycle(): void {
    this.executor.serviceMgr.onScopeStop = (scope) => {
      const id = sessionOfScope(scope);
      const session = id === null ? undefined : this.sessionTable.list().find((candidate) => String(candidate.auditId) === id);
      return session !== undefined && this.endSshSession(session, 'admin', 'SIGTERM');
    };
    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (event === 'start' && name === 'systemd-tmpfiles-setup') this.sessionTable.relistInUtmp();
      if (event === 'start' && name === 'systemd-user-sessions') this.ensureLocalConsoleSession();
      if (event === 'stop' && name === LinuxMachine.INTERFACE_CONFIGURING_UNIT) retireNetworkdState(this.executor.vfs, this.networkdAccount());
      if (event !== 'start' && event !== 'restart' && event !== 'reload') return;
      if (name === 'systemd-journald' && event !== 'restart') {
        this.executor.logMgr.reloadJournaldConfig(this.executor.processMgr.pidof('systemd-journald')[0] ?? 0);
        this.executor.openAuditSocketOfJournald();
      }
      if (name === LinuxMachine.INTERFACE_CONFIGURING_UNIT) {
        if (event === 'start') this.executor.netConfig.forgetLinkProgress();
        if (event !== 'restart') this.applyNetworkConfiguration();
        this.publishNetworkdState();
      }
      // `resolved.conf` n'était lu qu'à la toute première instanciation du
      // service : écrire `DNSOverTLS=` ou `DNSSEC=` puis redémarrer le
      // démon ne changeait rien, et le réglage global restait lettre morte.
      if (name === 'systemd-resolved') {
        this.loadResolvedConfig(event !== 'restart');
        this.loadDnssdServices(event !== 'restart');
        if (event === 'start') this.bindResolvedStub();
        this.syncLinkLocalResponders();
      }
    });
  }

  /**
   * Ce que fait le démon quand il démarre ou relit : les fichiers natifs
   * d'abord, netplan ensuite pour ce qu'ils ne gouvernent pas. Avant, le
   * démon ne rejouait que netplan et un `.network` écrit à la main
   * n'avait aucun effet (`docs/PRD-networkd.md` §1.3, écart #1).
   */
  applyNetworkConfiguration(): { applied: string[]; warnings: string[] } {
    const existing = new Set(this.ports.keys());
    this.executor.netConfig.applyNetdevs(this.buildCommandContext().linkOps, existing);
    const native = this.executor.netConfig.applyNetworkd(this.net);
    const netplan = this.executor.netConfig.applyNetplan(this.net, native.governed);
    return {
      applied: [...native.applied, ...netplan.applied],
      warnings: netplan.warnings,
    };
  }

  private networkdLeaseOf(iface: string): DHCPClientLease | null {
    const { lease, state } = this.dhcpClient.getState(iface);
    if (lease === null || !LEASE_HOLDING_STATES.has(state)) return null;
    return dhclientPidFor(this.executor.processMgr, iface) === undefined ? lease : null;
  }

  private networkdLinks(): LinkState[] {
    const { netConfig } = this.executor;
    const leaseOf = (iface: string): DHCPClientLease | null => {
      const plan = netConfig.networkFor(this.net, iface);
      return plan === null || plan.dhcp === 'no' || plan.dhcp === 'ipv6' ? null : this.networkdLeaseOf(iface);
    };
    return deriveLinkStates({
      net: this.net, leaseOf, networkFor: (iface) => netConfig.networkFor(this.net, iface), setupStateOf: (iface) => netConfig.setupStateOf(this.net, iface, leaseOf(iface)),
    });
  }

  private networkdAccount(): StateFileOwner {
    const account = this.executor.userMgr.getUser('systemd-network');
    return { uid: account?.uid ?? 0, gid: account?.gid ?? 0 };
  }

  private publishNetworkdState(): void {
    if (this.isNetworkdActive()) publishNetworkdState(this.executor.vfs, this.networkdAccount(), this.getResolvedService(), () => this.networkdLinks());
  }

  /** True tant que systemd-networkd tourne — personne ne configure sinon. */
  isNetworkdActive(): boolean {
    return this.executor.serviceMgr.isActive('systemd-networkd');
  }

  private readonly _sshdActivePorts = new Set<number>();

  private sshdPortsFromConfig(): number[] {
    const raw = readSshdConfig(this.executor.vfs);
    const ports = Array.from(raw.matchAll(/^\s*Port\s+(\d+)/gim))
      .map((m) => Number(m[1]))
      .filter((n) => Number.isFinite(n) && n > 0 && n < 65536);
    return ports.length ? ports : [22];
  }

  /**
   * sshd, sur les deux familles d'adresses
   * (docs/PRD-Sockets-Une-Seule-Verite.md §P2b).
   *
   * Deux `socketTable.bind()` manuels posaient ces lignes à côté, avec le
   * pid et la bannière ; l'identité voyage maintenant avec l'écoute. Le
   * point délicat est l'écoute `::` : l'entrée `:::22` figurait dans `ss`
   * sans écoute propre, `findListener` rabattant une connexion v6 sur le
   * générique v4. Retirer le doublon sans ouvrir cette écoute aurait donc
   * créé en IPv6 l'erreur même que ce chantier corrige.
   */
  private static readonly SSHD_PID = 985;
  private static readonly SSHD_ADDRESSES = ['0.0.0.0', '::'] as const;

  /**
   * Le pid du demon sshd, lu dans la TABLE DES PROCESSUS. L'ecoute en
   * portait une copie ecrite en dur, si bien que `ss -tlnp` annoncait
   * un pid que ni `ps` ni `systemctl status ssh` ne connaissaient.
   */
  sshdPid(): number {
    return this.executor.serviceMgr.status('ssh')?.mainPid ?? this.executor.processMgr.list({ comm: 'sshd' })[0]?.pid ?? LinuxMachine.SSHD_PID;
  }

  private reexecSshd(): void {
    this._sshContext = this._sshContext?.reloadConfig() ?? null;
    this.detachSshTcpListeners();
    this.attachSshTcpListeners();
  }

  private trapSshdHangup(): void {
    const { serviceMgr, processMgr, logMgr, vfs } = this.executor;
    const pid = serviceMgr.status('ssh')?.mainPid;
    if (pid === undefined) return;
    processMgr.trapSignal(pid, 'SIGHUP', () => {
      const verdict = diagnoseSshdConfig(vfs, '/etc/ssh/sshd_config', '/etc/ssh');
      if (!verdict.fatal) {
        this.reexecSshd();
        return;
      }
      for (const line of verdict.lines) logMgr.logDaemon('sshd', line, pid, 'ssh.service');
      this.detachSshTcpListeners();
      processMgr.exit(pid, SSHD_FATAL_STATUS);
    });
  }

  private sshDaemonPort(): SshDaemonPort {
    const wildcards = new Set(['0.0.0.0', '::']);
    const familyOf = (address: string): 'v4' | 'v6' => (address.includes(':') ? 'v6' : 'v4');
    return {
      portTaken: (address, port) => this.getTcpStack().listListeners().some((listener) => (
        listener.localPort === port && familyOf(listener.localIp) === familyOf(address)
        && (listener.localIp === address || wildcards.has(listener.localIp) || wildcards.has(address))
      )),
      start: (request) => {
        const process = this.executor.processMgr.spawn({
          command: request.commandLine, user: 'root', uid: 0, gid: 0, comm: 'sshd',
        });
        const stack = this.getTcpStack();
        const opened: Array<{ port: number; address: string }> = [];
        for (const port of request.ports) {
          for (const address of request.listenAddresses) {
            try {
              stack.listen(port, {
                backlog: SSHD_LISTEN_BACKLOG,
                identity: { pid: process.pid, processName: 'sshd' },
                onAccept: (socket) => {
                  this.noteSshWirePeer(socket);
                  this.openSshConnectionProcess(socket.remoteIp, socket.remotePort);
                  this.getSshServerHandler().register(socket as unknown as TcpStream, socket.remoteIp);
                },
              }, address);
              opened.push({ port, address });
            } catch { /* adresse déjà prise */ }
          }
        }
        const off = this.onProcessExit(process.pid, () => {
          for (const entry of opened) stack.closeListener(entry.port, entry.address);
          off();
        });
        return process.pid;
      },
      logDaemon: (level, message) => {
        this.executor.logMgr.logAuth('sshd', `${level}: ${message}`, this.sshdPid());
      },
    };
  }

  private attachSshTcpListeners(): void {
    const stack = this.getTcpStack();
    const pid = this.sshdPid();
    const desired = new Set(this.sshdPortsFromConfig());
    for (const port of this._sshdActivePorts) {
      if (!desired.has(port)) {
        for (const addr of LinuxMachine.SSHD_ADDRESSES) stack.closeListener(port, addr);
        this._sshdActivePorts.delete(port);
      }
    }
    for (const port of desired) {
      if (this._sshdActivePorts.has(port)) continue;
      for (const addr of LinuxMachine.SSHD_ADDRESSES) {
        try {
          stack.listen(port, {
            backlog: SSHD_LISTEN_BACKLOG,
            identity: { pid, processName: 'sshd' },
            onAccept: (socket) => {
              this.noteSshWirePeer(socket);
              this.openSshConnectionProcess(socket.remoteIp, socket.remotePort);
              this.getSshServerHandler().register(socket as unknown as TcpStream, socket.remoteIp);
            },
          }, addr);
        } catch { /* déjà ouverte sur cette adresse */ }
      }
      this._sshdActivePorts.add(port);
    }
  }

  private readonly _telnetActivePorts = new Set<number>();
  private _telnetContext: LinuxTelnetServerContext | null = null;

  private telnetdPid(): number {
    return this.executor.processMgr.list({ comm: 'in.telnetd' })[0]?.pid ?? 1;
  }

  isTelnetActive(): boolean { return this.isServiceActive('telnet'); }

  getTelnetServerContext(): LinuxTelnetServerContext {
    if (!this._telnetContext) {
      this._telnetContext = new LinuxTelnetServerContext(this.telnetHost());
    }
    return this._telnetContext;
  }

  private readonly telnetPamSessions = new Map<string, ReturnType<LinuxCommandExecutor['openServiceSession']>>();

  private telnetHost(): LinuxTelnetHost {
    return {
      hostname: () => this.hostname,
      readFile: (path) => this.executor.vfs.readFile(path),
      telnetActive: () => this.isTelnetActive(),
      account: (user) => {
        const entry = this.executor.userMgr.getUser(user) as
          { uid?: number; home?: string; shell?: string } | undefined;
        if (!entry) return null;
        return {
          uid: entry.uid ?? 1000,
          home: entry.home ?? `/home/${user}`,
          shell: entry.shell ?? '/bin/bash',
        };
      },
      authenticate: (user, password, fromIp) => this.executor.authenticateService('login', user, password, {
        rhost: fromIp, tty: `/dev/${this.sessionTable.nextTty()}`, pid: this.telnetdPid(),
      }).ok,
      openShell: (user) => {
        const [terminalName, pam] = [...this.telnetPamSessions].reverse().find(([, opened]) => opened.user === user) ?? [];
        const session = this.openShellSession({ user, parentPid: this.telnetdPid(), limits: pam?.limits, terminalName });
        return {
          greeting: session.greeting,
          run: (line) => this.executeCommandInSession(line, session),
          planFor: (line) => this.interactionPlanInSession(line, session),
          prompt: () => this.shellPromptOf(session),
          ended: () => session.exitStatus !== null,
          close: () => this.closeShellSession(session),
        };
      },
      openSession: (user, fromIp, peerPort) => {
        void peerPort;
        const entry = this.executor.userMgr.getUser(user) as { uid?: number } | undefined;
        const session = this.sessionTable.open({
          user, uid: entry?.uid ?? 1000, sshdPid: this.telnetdPid(),
          fromIp, fromHost: fromIp,
        });
        const pam = this.executor.openServiceSession('login', user, {
          rhost: fromIp, tty: `/dev/${session.tty}`, pid: this.telnetdPid(),
        }, 'LOGIN');
        this.telnetPamSessions.set(session.tty, pam);
        return { id: session.tty, line: session.tty, greeting: pam.greeting };
      },
      closeSession: (id, reason) => {
        this.telnetPamSessions.get(id)?.close();
        this.telnetPamSessions.delete(id);
        this.sessionTable.close(id, reason);
      },
      recordLogin: (user, fromIp, tty, uid) => {
        this.executor.logMgr.logAuth('login', uid === 0
          ? `ROOT LOGIN ON ${tty} FROM ${fromIp}`
          : `LOGIN ON ${tty} BY ${user} FROM ${fromIp}`, this.telnetdPid());
      },
      recordAuthFailure: (user, fromIp, attempt, reason) => {
        this.executor.logMgr.logAuth('login',
          `FAILED LOGIN ${attempt} FROM ${fromIp} FOR ${user ?? '(unknown)'}, ${reason}`,
          this.telnetdPid());
        this.recordFailedSshLogin(user ?? '(unknown)', fromIp);
      },
    };
  }

  private attachTelnetTcpListeners(): void {
    const stack = this.getTcpStack();
    const pid = this.telnetdPid();
    for (const addr of LinuxMachine.SSHD_ADDRESSES) {
      const bound = stack.listListeners()
        .some((l) => l.localPort === LinuxMachine.TELNET_PORT && l.localIp === addr);
      if (bound) continue;
      stack.listen(LinuxMachine.TELNET_PORT, {
        identity: { pid, processName: 'in.telnetd' },
        onAccept: (socket) => {
          new TelnetServerHandler(this.getTelnetServerContext())
            .register(socket as unknown as TcpStream, socket.remoteIp);
        },
      }, addr);
    }
    this._telnetActivePorts.add(LinuxMachine.TELNET_PORT);
  }

  private detachTelnetTcpListeners(): void {
    const stack = this.getTcpStack();
    for (const port of this._telnetActivePorts) {
      for (const addr of LinuxMachine.SSHD_ADDRESSES) stack.closeListener(port, addr);
    }
    this._telnetActivePorts.clear();
    this._telnetContext = null;
  }

  private static readonly TELNET_PORT = 23;

  private wireTelnetLifecycle(): void {
    const bus = this.getBus();
    const isTelnet = (p: { deviceId?: string; name?: string }) =>
      p.deviceId === this.id && (p.name === 'telnet' || p.name === 'telnetd');
    bus.subscribeWhere('linux.service.started', isTelnet, () => this.attachTelnetTcpListeners());
    bus.subscribeWhere('linux.service.restarted', isTelnet, () => this.attachTelnetTcpListeners());
    bus.subscribeWhere('linux.service.stopped', isTelnet, () => this.detachTelnetTcpListeners());
  }

  private detachSshTcpListeners(): void {
    const stack = this.getTcpStack();
    for (const port of this._sshdActivePorts) {
      for (const addr of LinuxMachine.SSHD_ADDRESSES) stack.closeListener(port, addr);
    }
    this._sshdActivePorts.clear();
  }

  private createDnsmasq(): DnsmasqDaemon {
    const processes = this.executor.processMgr;
    return new DnsmasqDaemon(this, this.dnsService, {
      read: (path) => this.executor.vfs.readFile(path),
      write: (path, content) => {
        const directory = path.slice(0, path.lastIndexOf('/')) || '/';
        if (!this.executor.vfs.exists(directory)) this.executor.vfs.mkdirp(directory, 0o755, 0, 0);
        this.executor.vfs.writeFile(path, content, 0, 0, 0o022);
      },
      log: (tag, message, pid, priority) => this.executor.logMgr.logDaemon(tag, message, pid, 'dnsmasq', priority),
      spawn: (command) => {
        const account = this.executor.userMgr.getUser('dnsmasq');
        return processes.spawn({ command, comm: 'dnsmasq', user: 'dnsmasq', uid: account?.uid ?? 0, gid: account?.gid ?? 0, ppid: 1 }).pid;
      },
      isAlive: (pid) => processes.get(pid) !== undefined,
    });
  }

  private attachProcessSocketReaper(): void {
    const bus = this.getBus();
    bus.subscribe('linux.process.exited', (e) => {
      const payload = e.payload as { pid: number; comm: string };
      const { pid, comm } = payload;
      this.dnsmasq.exited(pid);
      const heldSession = this.sshSessionsByPid.get(pid);
      if (heldSession !== undefined) this.endSshSession(heldSession, 'killed');
      this.executor.releaseSshClient(pid);
      this.executor.localDatagramSockets.releaseHolder(pid);
      for (const port of this.reapProcessSockets(pid, comm, 'tcp_close')) this._sshdActivePorts.delete(port);
    });
  }

  // ─── Reactive surface for cross-device commands (ssh, scp, sftp) ─────

  /**
   * Whether the named systemd unit is currently active. The unit must
   * both be in 'active' state AND have a live process backing it — a
   * `kill -9 <mainPid>` outside the supervisor leaves the unit's state
   * stale, so we double-check the process table here.
   */
  isServiceActive(name: string): boolean {
    if (!this.executor.serviceMgr.isActive(name)) return false;
    // For canonical daemons, require the named process to be alive too.
    const knownDaemons: Record<string, string> = {
      ssh: 'sshd', sshd: 'sshd',
      cron: 'cron', rsyslog: 'rsyslogd',
      'systemd-journald': 'systemd-journald',
    };
    const comm = knownDaemons[name];
    if (!comm) return true;
    return this.executor.processMgr.list({ comm }).length > 0;
  }

  /**
   * Login policy check — honours the full sshd_config surface:
   *   - PermitRootLogin no / prohibit-password / yes / forced-commands-only
   *   - DenyUsers patterns (glob *)
   *   - AllowUsers patterns (glob *) — when present, user must match one
   *   - DenyUsers takes precedence over AllowUsers
   */
  sshdAcceptsLogin(
    user: string, ctx?: {
      address?: string; host?: string; method?: 'publickey' | 'password' | 'pending'; keyForcesCommand?: boolean;
    },
  ): { ok: boolean; reason?: string } {
    // Use the live sshd-context-cached snapshot, NOT a fresh re-parse.
    // Real sshd holds its config in memory until SIGHUP / `systemctl
    // reload ssh`; editing /etc/ssh/sshd_config without reloading does
    // not change the policy. The simulator follows the same rule via
    // getSshServerContext() (which is replaced on reload).
    const config = this.getSshServerContext().effectiveSshdServerConfig();

    const policy = config.permitRootLogin;
    const method = ctx?.method;
    const rootAdmitted = policy === 'yes'
      || ((policy === 'prohibit-password' || policy === 'forced-commands-only') && method === 'pending')
      || (policy === 'prohibit-password' && method === 'publickey')
      || (policy === 'forced-commands-only' && method === 'publickey' && ctx?.keyForcesCommand === true);
    if (user === 'root' && !rootAdmitted) {
      return { ok: false, reason: `PermitRootLogin ${policy}` };
    }
    const userGroups = (this.executor.userMgr.getUserGroups?.(user) ?? []).map((g: { name: string }) => g.name);
    if (!config.isUserAllowed(user, userGroups, ctx)) {
      const denied = config.denyUsers.some(p => globMatch(p, user));
      return { ok: false, reason: denied ? 'DenyUsers match' : 'not in AllowUsers' };
    }

    const userEntry = this.executor.userMgr.getUser(user) as
      | { locked?: boolean; expireDate?: number; password?: string }
      | undefined;
    if (!userEntry) return { ok: false, reason: 'no such user' };

    if (!config.usePam) {
      if (userEntry.locked) return { ok: false, reason: 'account locked' };
      if (userEntry.password === '!') return { ok: false, reason: 'account locked' };
      const shadow = this.executor.vfs.readFile('/etc/shadow') ?? '';
      const shadowLine = shadow.split('\n').find(l => l.startsWith(`${user}:`));
      if (shadowLine && /^!/.test(shadowLine.split(':')[1] ?? '')) {
        return { ok: false, reason: 'account locked' };
      }
    }
    // Account/password expiry (chage -E / -M) is a PAM *account*-phase
    // concern, checked after credentials verify — see
    // accountLifecycleGate() and its call site further down this file —
    // not here, which only gates policy that must refuse before any
    // auth method is even attempted (locked, DenyUsers, ...).
    return { ok: true };
  }

  private readonly sshPeerPorts: Map<string, number> = new Map();
  private readonly sshWirePeers = new Map<string, { readonly address: string; readonly port: number }>();
  private sshNextClientPort = 0;

  private noteSshWirePeer(socket: Pick<TcpSocket, 'remoteIp' | 'remotePort' | 'localIp' | 'localPort'>): void {
    this.sshPeerPorts.set(socket.remoteIp, socket.remotePort);
    this.sshWirePeers.set(socket.remoteIp, { address: socket.localIp, port: socket.localPort });
  }

  sshServerEndpoint(fromIp: string): { readonly address: string; readonly port: number } | null {
    return this.sshWirePeers.get(fromIp) ?? null;
  }

  private readonly sshConnectionPids = new Map<string, number>();

  private sshConnectionKey(ip: string, port: number): string {
    return `${ip}:${port}`;
  }

  private openSshConnectionProcess(ip: string, port: number): void {
    const master = this.sshdMasterProcess();
    const process = this.executor.processMgr.spawn({
      command: SSHD_REEXEC, comm: 'sshd', exe: master?.exe, user: 'root', uid: 0, gid: 0, ppid: master?.pid ?? 1, tty: '?',
    });
    this.titleSshProcess(process, '[accepted]');
    this.sshConnectionPids.set(this.sshConnectionKey(ip, port), process.pid);
  }

  private titleSshProcess(process: { readonly pid: number }, title: string): void {
    this.executor.processMgr.setTitle(process.pid, `sshd: ${title}`, SSHD_REEXEC.split(' '));
  }

  private sshdMasterProcess(): LinuxProcess | undefined {
    return this.executor.processMgr.list({ comm: 'sshd' }).find((p) => p.ppid === 1);
  }

  sshConnectionPid(ip: string, port: number | undefined): number | undefined {
    return port === undefined ? undefined : this.sshConnectionPids.get(this.sshConnectionKey(ip, port));
  }

  sshConnectionAuthenticated(ip: string, port: number | undefined, user: string): void {
    const pid = this.sshConnectionPid(ip, port);
    const process = pid === undefined ? undefined : this.executor.processMgr.get(pid);
    if (process !== undefined) this.titleSshProcess(process, `${user} [priv]`);
  }

  endSshConnectionProcess(ip: string, port: number | undefined): void {
    const pid = this.sshConnectionPid(ip, port);
    if (pid === undefined || port === undefined) return;
    this.sshConnectionPids.delete(this.sshConnectionKey(ip, port));
    if (!this.sshSessionsByPid.has(pid)) this.executor.processMgr.exit(pid, 0);
  }

  sshArrivedOverWire(fromIp: string): boolean {
    return this.sshWirePeers.has(fromIp);
  }

  sshClientPort(fromIp: string): number {
    const known = this.sshPeerPorts.get(fromIp);
    if (known !== undefined) return known;
    const { min, max } = this.getTcpStack().getEphemeralRange();
    if (this.sshNextClientPort === 0) this.sshNextClientPort = min;
    const port = this.sshNextClientPort;
    this.sshNextClientPort = port >= max ? min : port + 1;
    this.sshPeerPorts.set(fromIp, port);
    return port;
  }

  sshForgetPeerPort(fromIp: string): void {
    this.sshPeerPorts.delete(fromIp);
    this.sshWirePeers.delete(fromIp);
  }

  /**
   * Append a syslog-style line to /var/log/auth.log on this machine.
   * Used by inbound SSH (this device) to log a login from a remote.
   */
  recordSshLogin(
    user: string,
    fromIp: string,
    fromHost: string,
    accepted: boolean,
    authMethod: 'password' | 'publickey' = 'password',
    failureReason = 'authentication failure',
  ): void {
    const events = this.getSshServerContext().events;
    const port = this.sshClientPort(fromIp);
    if (accepted) {
      events.emit({ kind: 'auth_success', user, method: authMethod, ip: fromIp, fromHost, port });
    } else {
      const validUser = this.executor.userMgr.getUser(user) !== undefined;
      if (!validUser) {
        events.emit({ kind: 'auth_invalid_user', user, ip: fromIp, port });
      }
      events.emit({
        kind: 'auth_failure', user, method: authMethod, ip: fromIp, fromHost,
        port, reason: failureReason, validUser,
      });
      this.recordFailedSshLogin(user, fromIp);
    }
    if (accepted) {
      this.getSshServerContext().openPamSession(user, fromIp);
      this.openSshSessionRecord(user, fromIp, fromHost);
    }
  }

  recordFailedSshLogin(user: string, fromIp: string): void {
    this.sessionTable.recordFailedLogin(user, fromIp);
  }

  private claimAcceptedSshSocket(fromIp: string): TcpSocket | undefined {
    const claimed = new Set(this.sessionTable.list()
      .filter((session) => session.fromIp === fromIp)
      .map((session) => session.fromPort));
    return this.getTcpStack().listSockets().find((socket) => socket.passive
      && socket.state === 'established'
      && socket.remoteIp === fromIp
      && this._sshdActivePorts.has(socket.localPort)
      && !claimed.has(socket.remotePort));
  }

  private trapDaemonSignals(unit: string, signals: { readonly reload: readonly Signal[]; readonly quit: readonly Signal[] }): void {
    const { serviceMgr, processMgr } = this.executor;
    const pid = serviceMgr.status(unit)?.mainPid;
    if (pid === undefined) return;
    for (const signal of signals.reload) processMgr.trapSignal(pid, signal, () => { serviceMgr.reloadDaemon(unit); });
    for (const signal of signals.quit) processMgr.trapSignal(pid, signal, () => { processMgr.exit(pid, 0); });
  }

  private webServerFiles(vfs: typeof this.executor.vfs): NginxHostFs {
    const actorOf = (user: string): PathActor => {
      const entry = this.executor.userMgr.getUser(user);
      return entry ? { uid: entry.uid, gid: entry.gid, gids: this.executor.userMgr.getUserGroups(user).map((group) => group.gid) } : NOBODY;
    };
    return {
      read: (path) => vfs.readFile(path),
      list: (dir) => vfs.listDirectory(dir)?.map((entry) => entry.name) ?? null,
      exists: (path) => vfs.exists(path),
      isDirectory: (path) => vfs.listDirectory(path) !== null,
      readableBy: (path, user) => vfs.path(path, '/', actorOf(user)).openRefusal() === null,
      unsearchableParentOf: (path, user) => !vfs.path(path, '/', actorOf(user)).isReachable(),
      stat: (path) => {
        const inode = vfs.resolveInode(path);
        return inode ? { mtimeMs: inode.mtime, size: inode.size } : null;
      },
    };
  }

  private nginxPids(): number[] {
    return this.executor.processMgr.list({ comm: 'nginx' }).map((process) => process.pid).sort((a, b) => a - b);
  }

  attachSshTerminal(user: string, fromIp: string, fromPort: number | undefined): void {
    const session = this.sessionTable.list().find((open) => open.user === user && open.fromIp === fromIp
      && !open.onTerminal && (fromPort === undefined || open.fromPort === fromPort));
    if (session === undefined) return;
    this.sessionTable.attachTerminal(session);
    const account = this.executor.userMgr.getUser(user);
    this.materializePtsNode(session.tty, session.uid, account?.gid ?? session.uid);
    if (session.shellPid !== undefined) this.persistLogindSession(session, session.shellPid, fromIp);
    const shell = session.shellPid === undefined ? undefined : this.executor.processMgr.get(session.shellPid);
    if (shell !== undefined) {
      Object.assign(shell, { command: '-bash', comm: 'bash', tty: session.tty });
      this.executor.processMgr.execute(shell, STANDARD_BIN_PATHS.bash);
    }
    this.recordTerminalLogin(session);
  }

  private recordTerminalLogin(session: SshSession): void {
    this.executor.lastlog.record(session.user, session.fromIp, session.tty);
    this.executor.recordAuditLogin(session.sshdPid, {
      name: null, id: session.uid, tty: `/dev/${session.tty}`, success: true, hostname: session.fromIp, addr: session.fromIp,
    });
  }

  openSshSessionRecord(user: string, fromIp: string, fromHost: string, onTerminal = true): number {
    const events = this.getSshServerContext().events;
    const accepted = this.claimAcceptedSshSocket(fromIp);
    const peerPort = accepted?.remotePort ?? this.sshClientPort(fromIp);
    {
      const userEntry = this.executor.userMgr.getUser(user);
      const uid = userEntry?.uid ?? 1000;
      const gid = userEntry?.gid ?? uid;
      const session = this.sessionTable.open({
        user, uid, sshdPid: 0,
        fromIp, fromPort: peerPort, fromHost, onTerminal,
      });
      if (onTerminal) this.materializePtsNode(session.tty, uid, gid);
      const sshdMaster = this.sshdMasterProcess();
      const adoptedPid = this.sshConnectionPid(fromIp, peerPort);
      const adopted = adoptedPid === undefined ? undefined : this.executor.processMgr.get(adoptedPid);
      const sshdChild = adopted ?? this.executor.processMgr.spawn({
        command: SSHD_REEXEC, comm: 'sshd', exe: sshdMaster?.exe,
        user: 'root', uid: 0, gid: 0,
        ppid: sshdMaster?.pid ?? 1,
        tty: '?',
      });
      const home = userEntry?.home ?? `/home/${user}`;
      const channelTitle = `${user}@${onTerminal ? session.tty : 'notty'}`;
      const channel = uid === 0 ? sshdChild : this.executor.processMgr.spawn({
        command: SSHD_REEXEC, comm: 'sshd', exe: sshdMaster?.exe, user, uid, gid, ppid: sshdChild.pid, tty: '?', cwd: home,
      });
      if (channel !== sshdChild) this.titleSshProcess(sshdChild, `${user} [priv]`);
      this.titleSshProcess(channel, channelTitle);
      const shell = onTerminal
        ? this.executor.processMgr.spawn({ command: '-bash', exe: STANDARD_BIN_PATHS.bash, user, uid, gid, ppid: channel.pid, tty: session.tty, cwd: home })
        : channel;
      session.channelPid = channel.pid;
      this.sshSessionsByPid.set(channel.pid, session);
      session.sshdPid = sshdChild.pid;
      session.shellPid = shell.pid;
      this.sshSessionsByPid.set(sshdChild.pid, session);
      this.sshSessionsByPid.set(shell.pid, session);
      if (onTerminal) this.utmpSync?.updateSessionPids(session.tty, shell.pid, sshdChild.pid);
      this.persistLogindSession(session, shell.pid, fromIp);
      events.emit({ kind: 'channel_opened', user, channelType: 'shell' });
      if (onTerminal) this.recordTerminalLogin(session);
      this.emitSessionOpenedLog(user, uid, String(session.auditId));
      const myIp = this.getPorts()
        .map((p) => p.getIPAddress()?.toString())
        .find((ip): ip is string => !!ip) ?? '0.0.0.0';
      try {
        this.socketTable.upsertConnection({
          protocol: 'tcp',
          localAddress: myIp, localPort: 22,
          remoteAddress: fromIp, remotePort: peerPort,
          state: 'ESTABLISHED',
          pid: sshdChild.pid, processName: 'sshd',
        });
        if (accepted) this.getTcpStack().setSocketOwner(accepted, sshdChild.pid);
      } catch { /* socket accounting is best-effort */ }
      if (!this.sshArrivedOverWire(fromIp)) {
        this.executor.captureLog.captureTcpHandshake(
          { ip: fromIp, port: peerPort },
          { ip: myIp, port: 22 },
        );
      }
    }
    return peerPort;
  }

  takeSessionHold(): number {
    const held = this.executor.sessionHoldSeconds;
    this.executor.sessionHoldSeconds = 0;
    return held;
  }

  openSshSessionPort(user: string, fromIp: string): number | undefined {
    return this.sessionTable.list().filter((s) => s.user === user && s.fromIp === fromIp && !s.closed).at(-1)?.fromPort;
  }

  private readonly heldSshRecords = new Map<string, number>();

  private sshRecordKey(user: string, fromIp: string, fromPort: number | undefined): string {
    return `${user}@${fromIp}:${fromPort ?? '*'}`;
  }

  scheduleSshLogout(
    user: string, fromIp: string, holdSeconds: number, wireOwned = false, fromPort?: number,
  ): void {
    if (!wireOwned) {
      if (holdSeconds <= 0) { this.recordSshLogout(user, fromIp, fromPort); return; }
      this.getScheduler().setTimeout(() => this.recordSshLogout(user, fromIp, fromPort), holdSeconds * 1000);
      return;
    }
    if (holdSeconds <= 0) return;
    const key = this.sshRecordKey(user, fromIp, fromPort);
    this.heldSshRecords.set(key, (this.heldSshRecords.get(key) ?? 0) + 1);
    this.getScheduler().setTimeout(() => {
      const left = (this.heldSshRecords.get(key) ?? 1) - 1;
      if (left > 0) this.heldSshRecords.set(key, left); else this.heldSshRecords.delete(key);
      if (left === 0) this.closeSshSessionRecord(user, fromIp, fromPort);
    }, holdSeconds * 1000);
  }

  sshWireConnectionClosed(user: string, fromIp: string, fromPort?: number): void {
    if (this.heldSshRecords.has(this.sshRecordKey(user, fromIp, fromPort))) return;
    this.closeSshSessionRecord(user, fromIp, fromPort);
  }

  private closeSshSessionRecord(user: string, fromIp: string, fromPort?: number): boolean {
    const session = this.sessionTable.list().find((s) => s.user === user && s.fromIp === fromIp
      && this.sshSessionsByPid.get(s.sshdPid) === s
      && (fromPort === undefined || s.fromPort === fromPort));
    return session !== undefined && this.endSshSession(session, 'normal');
  }

  private readonly sshSessionsByPid = new Map<number, SshSession>();

  private endSshSession(session: SshSession, reason: string, signal?: ProcessSignal): boolean {
    if (session.closed) return false;
    const sid = loginctlSessionId(session, this.sessionTable.list().indexOf(session));
    const processes = new Set([session.shellPid, session.channelPid, session.sshdPid]);
    for (const pid of processes) {
      if (pid !== undefined) this.sshSessionsByPid.delete(pid);
    }
    this.sessionTable.close(session.tty, reason);
    this.removePtsNode(session.tty);
    this.dropLogindSession(sid, session.uid);
    this.emitSessionClosedLog(session.user, session.sshdPid ?? 0, sid);
    if (session.fromPort !== undefined) {
      this.socketTable.removeConnection({
        protocol: 'tcp', localPort: 22, remoteAddress: session.fromIp, remotePort: session.fromPort,
      });
    }
    for (const pid of processes) {
      if (pid === undefined || pid === 0) continue;
      if (signal === undefined) this.executor.processMgr.exit(pid, 0);
      else this.executor.processMgr.kill(pid, signal);
    }
    return true;
  }

  recordSshLogout(user: string, fromIp: string, fromPort?: number): void {
    const port = fromPort ?? this.sshClientPort(fromIp);
    const closed = this.closeSshSessionRecord(user, fromIp, fromPort);
    this.getSshServerContext().events.emit({
      kind: 'client_disconnected', user, ip: fromIp, port,
      authenticated: closed, reason: 'client_disconnect',
    });
    this.getSshServerContext().closePamSession(fromIp);
    this.sshForgetPeerPort(fromIp);
  }

  openSshClientProcess(
    args: readonly string[], session: WireSshSession, shell: LinuxShellSession,
  ): SshClientHandle {
    return this.executor.openTerminalSshClient(args, session, {
      ppid: shell.shellPid, tty: shell.tty, user: shell.user, uid: shell.uid, gid: shell.gid, cwd: shell.cwd,
    });
  }

  openSshLocalForward(
    forward: SshPortForward, session: WireSshSession, clientPid: number, ownerUid: number,
    onTunnelRefused?: (line: string) => void,
  ): ForwardOpening {
    return this.executor.forwardingTable?.openLocal(forward, session, clientPid, ownerUid, onTunnelRefused)
      ?? 'permission-denied';
  }

  openSshRemoteForward(forward: SshPortForward, session: WireSshSession): number | null {
    return this.executor.forwardingTable?.openRemote(
      forward, session, this, (name) => this.executor.resolveHostIpv4(name)) ?? null;
  }

  isSshActive(): boolean { return this.isServiceActive('ssh'); }

  private _sshHost: CrossVendorSshHost | null = null;
  private _sshAuthority: LinuxUserManagerAuthority | null = null;

  getSshHost(): CrossVendorSshHost {
    if (!this._sshAuthority) {
      this._sshAuthority = new LinuxUserManagerAuthority({
        executor: this.executor,
        deviceId: this.id,
        hostname: this.hostname,
        recordSshLogin: (u, fromIp, fromHost, accepted, method) =>
          this.recordSshLogin(u, fromIp, fromHost, accepted, method as 'password' | 'publickey'),
      });
    }
    const config = SshdServerConfig.parse(readSshdConfig(this.executor.vfs));
    if (!this._sshHost) {
      this._sshHost = new CrossVendorSshHost({
        deviceId: this.id,
        hostname: this.hostname,
        vendor: 'linux',
        bus: this.getBus(),
        authority: this._sshAuthority,
        config,
        active: this.isSshActive(),
        motd: this.executor.vfs.readFile('/etc/motd') ?? '',
        banner: this.executor.vfs.readFile('/etc/issue.net') ?? '',
        now: () => this.executor.simulatedDate().getTime(),
      });
    } else {
      this._sshHost.applyConfig(config);
      this._sshHost.setSshActive(this.isSshActive());
      this._sshHost.setHostname(this.hostname);
      this._sshHost.setMotd(this.executor.vfs.readFile('/etc/motd') ?? '');
      this._sshHost.setBanner(this.executor.vfs.readFile('/etc/issue.net') ?? '');
    }
    return this._sshHost;
  }

  sshBanner(): string {
    const issue = this.executor.vfs.readFile('/etc/issue.net') ?? '';
    return issue.replace(/\n*$/, '') || this.executor.identity.welcomeBanner();
  }

  async runSshCommand(
    user: string,
    command: string,
  ): Promise<{ output: string; exitCode: number }> {
    const result = this.runSshCommandSync(user, command);
    return result ?? { output: '', exitCode: 0 };
  }


  getSshHostname(): string { return this.hostname; }

  getSshBanner(): string {
    return this.executor.vfs.readFile('/etc/issue.net') ?? '';
  }

  getSshMotd(): string {
    return this.executor.vfs.readFile('/etc/motd') ?? '';
  }

  getSshPolicy(): {
    readonly active: boolean;
    readonly ports: readonly number[];
    readonly permitRootLogin: boolean;
    readonly passwordAuthentication: boolean;
    readonly pubkeyAuthentication: boolean;
    readonly maxAuthTries: number;
    readonly permitEmptyPasswords: boolean;
  } {
    const raw = readSshdConfig(this.executor.vfs);
    const directive = (n: string): string | null => {
      const m = new RegExp(`^\\s*${n}\\s+(\\S+)`, 'im').exec(raw);
      return m ? m[1].toLowerCase() : null;
    };
    const ports = Array.from(raw.matchAll(/^\s*Port\s+(\d+)/gim))
      .map(m => Number(m[1]))
      .filter(n => Number.isFinite(n) && n > 0 && n < 65536);
    return Object.freeze({
      active: this.isSshActive(),
      ports: ports.length ? Object.freeze(ports) : Object.freeze([22]),
      permitRootLogin: directive('PermitRootLogin') !== 'no',
      passwordAuthentication: directive('PasswordAuthentication') !== 'no',
      pubkeyAuthentication: directive('PubkeyAuthentication') !== 'no',
      maxAuthTries: Number(directive('MaxAuthTries') ?? 6),
      permitEmptyPasswords: directive('PermitEmptyPasswords') === 'yes',
    });
  }

  getSshHostKey(): {
    readonly type: 'ssh-rsa' | 'ssh-ed25519' | 'ecdsa-sha2-nistp256';
    readonly fingerprintSha256: string;
    readonly publicKey: string;
  } {
    return Object.freeze({
      type: 'ssh-ed25519' as const,
      fingerprintSha256: `SHA256:linux-${this.id}`,
      publicKey: `ssh-ed25519 AAAA-linux-${this.id}`,
    });
  }

  runSshCommandSync(
    user: string,
    command: string,
  ): { output: string; exitCode: number } | null {
    const um = this.executor.userMgr;
    const previousUser = um.currentUser;
    const previousUid = um.currentUid;
    const previousGid = um.currentGid;
    const previousCwd = this.executor.getCwd();
    const userEntry = um.getUser(user);
    if (userEntry) {
      um.currentUser = user;
      um.currentUid = userEntry.uid;
      um.currentGid = userEntry.gid;
      this.executor.setCwd(userEntry.home ?? `/home/${user}`);
    }
    try {
      const output = this.executor.runNonInteractive(() => this.executor.execute(command));
      const normalised = output && !output.endsWith('\n') ? `${output}\n` : output;
      return { output: normalised, exitCode: this.executor.lastExitCode ?? 0 };
    } finally {
      um.currentUser = previousUser;
      um.currentUid = previousUid;
      um.currentGid = previousGid;
      this.executor.setCwd(previousCwd);
    }
  }

  /** Per-machine SSH session table — backs `w`, `who`, `last`. */
  private utmpSync: UtmpSync | null = null;
  private logindSync: LogindStateSync | null = null;

  getUtmpSync(): UtmpSync | null { return this.utmpSync; }
  getLogindSync(): LogindStateSync | null { return this.logindSync; }

  public readonly sessionTable = (() => {
    const t = new SshSessionTable();
    // Seed the local console session so `who`/`w`/`last` show the
    // currently logged-in user even before any SSH connect happens.
    return t;
  })();

  getLastSshLoginFor(user: string): { at: Date; from: string } | null {
    const entry = this.executor.lastlog.getCurrent(user);
    return entry ? { at: new Date(entry.when), from: entry.sourceHost } : null;
  }

  private loggedInTerminals(): Array<{ user: string; tty: string }> {
    this.ensureLocalConsoleSession();
    return this.sessionTable.list().map((session) => ({ user: session.user, tty: session.tty }));
  }

  private writeTerminal(tty: string, text: string): void {
    const vfs = this.executor.vfs;
    const path = `/dev/${tty}`;
    const node = vfs.resolveInode(path);
    if (node === null) vfs.createFileAt(path, '', 0o620, 0, 5);
    if (node === null || node.type === 'file') vfs.writeFile(path, text, 0, 0, 0o022, true);
    this.getBus().publish({ topic: 'linux.tty.written', payload: { deviceId: this.id, tty, text } });
  }

  /** Ensure a tty=tty1 console session exists for the local user. */
  private ensureLocalConsoleSession(): void {
    const user = this.executor.userMgr.currentUser;
    const uid = this.executor.userMgr.getUser(user)?.uid ?? 0;
    const existed = this.sessionTable.list().some((s) => s.tty === CONSOLE_TERMINAL);
    this.sessionTable.ensureConsoleSession(user, uid);
    if (!existed) this.executor.lastlog.record(user, '', CONSOLE_TERMINAL);
  }

  /**
   * Match standalone `w` / `who` / `last` invocations and render them
   * from the live session table. Returns null when the command isn't
   * one of them (so the normal pipeline handles it — including compound
   * commands, which the executor renders from the same table).
   */
  private renderSessionView(command: string): string | null {
    const argv = command.split(/\s+/);
    const cmd = argv[0];
    if (cmd === 'w' || cmd === 'who' || cmd === 'last') {
      this.ensureLocalConsoleSession();
    }
    if (cmd === 'w') {
      return renderW({
        table: this.sessionTable,
        utmp: this.utmpSync,
        uptimeSeconds: this.executor.lifecycle.uptimeSeconds(),
        now: this.executor.simulatedDate(),
        zone: this.executor.localZone(),
      }, argv.slice(1));
    }
    if (cmd === 'who') {
      return renderWho({
        table: this.sessionTable,
        utmp: this.utmpSync,
        currentUser: this.executor.userMgr.currentUser,
        currentTty: this.executor.terminalName() ?? '',
        bootDate: this.executor.lifecycle.bootedAt(),
        now: this.executor.simulatedDate(),
        zone: this.executor.localZone(),
      }, argv.slice(1));
    }
    if (cmd === 'last') {
      return this.executor.handleLast(argv.slice(1), 'last').interleaved;
    }
    return null;
  }

  /** Materialise `/dev/pts/N` for a newly opened pty session — `ls
   *  /dev/pts/` (excluding ptmx) is real Linux's own way of counting
   *  active pseudo-terminals, and `who`/`w` must agree with it. */
  private materializePtsNode(tty: string, uid: number, gid: number): void {
    if (!tty.startsWith('pts/')) return;
    // The devpts filesystem, not the logging-in user, creates the slave
    // node — real Linux never requires write access to /dev/pts itself
    // to get a pty. Create as root, then hand ownership to the session.
    const inode = this.executor.vfs.createFileAt(`/dev/${tty}`, '', 0o620, 0, 0);
    if (inode) this.executor.vfs.chown(`/dev/${tty}`, uid, gid);
  }

  private removePtsNode(tty: string): void {
    if (!tty.startsWith('pts/')) return;
    this.executor.vfs.deleteFile(`/dev/${tty}`);
  }

  private buildLoginctlAction(): LoginctlSessionAction {
    const sessionNamed = (sessionId: string) => this.sessionTable.list()
      .find((candidate, index) => loginctlSessionId(candidate, index) === sessionId);
    const harmless: readonly ProcessSignal[] = ['SIGCONT', 'SIGCHLD'];
    return {
      terminate: (sessionId) => {
        const session = sessionNamed(sessionId);
        if (session !== undefined) this.endSshSession(session, 'admin', 'SIGTERM');
      },
      kill: (sessionId, who, signal) => {
        const session = sessionNamed(sessionId);
        if (session === undefined || signal === null) return;
        if (harmless.includes(signal)) {
          const pids = who === 'leader' ? [session.shellPid] : [session.shellPid, session.sshdPid];
          for (const pid of pids) if (pid !== undefined && pid > 0) this.executor.processMgr.kill(pid, signal);
          return;
        }
        this.endSshSession(session, 'admin', signal);
      },
    };
  }

  private persistLogindSession(session: SshSession, leader: number, fromIp: string): void {
    if (!this.logindSync) return;
    const { uid, user } = session;
    const tty = session.onTerminal ? session.tty : '';
    const sid = String(session.auditId);
    const sessions = this.sessionTable.list();
    const sidsForUser = sessions
      .filter((s) => s.uid === uid)
      .map((s) => String(s.auditId))
      .filter((s) => s !== '0');
    if (!sidsForUser.includes(sid)) sidsForUser.push(sid);
    this.logindSync.writeSession({
      sid, uid, user, tty,
      leader,
      service: 'sshd',
      remote: fromIp !== '' && fromIp !== ':0',
      remoteHost: fromIp,
      scope: sessionScopeOf(sid),
      classOf: 'user',
      type: 'tty',
      realtimeMicros: simulationNowMs() * 1000,
      monotonicMicros: this.executor.lifecycle.uptimeSeconds() * 1_000_000,
    }, sidsForUser);
  }

  private dropLogindSession(sid: string, uid: number): void {
    if (!this.logindSync) return;
    const remaining = this.sessionTable.list()
      .filter((s) => s.uid === uid)
      .map((s) => String(s.auditId))
      .filter((s) => s !== '0' && s !== sid);
    this.logindSync.removeSession(sid, uid, remaining);
  }

  private logindPid(): number {
    return this.executor.processMgr.list({ comm: 'systemd-logind' })[0]?.pid ?? 9;
  }

  private emitSessionOpenedLog(user: string, uid: number, sid: string): void {
    this.executor.logMgr.logAuth(
      'systemd-logind',
      `New session ${sid} of user ${user}.`,
      this.logindPid(),
      'systemd-logind',
    );
    this.executor.serviceMgr.startScope(sessionScopeOf(sid), sessionScopeText({ id: sid, user, uid, home: this.executor.userMgr.getUser(user)?.home ?? '' }));
  }

  private emitSessionClosedLog(user: string, sshdPid: number, sid: string): void {
    void sshdPid;
    this.executor.logMgr.logAuth(
      'systemd-logind',
      `Session ${sid} logged out. Waiting for processes to exit.`,
      this.logindPid(),
      'systemd-logind',
    );
    this.executor.serviceMgr.endScope(sessionScopeOf(sid));
    this.executor.logMgr.logAuth(
      'systemd-logind',
      `Removed session ${sid}.`,
      this.logindPid(),
      'systemd-logind',
    );
  }

  // ─── Hostname sync ───────────────────────────────────────────────────

  /**
   * Set this machine's hostname after construction. Updates `/etc/hostname`
   * and `/etc/hosts` so subsequent `hostnamectl`, `uname -n`, ssh banner
   * lines, and auth.log entries all reflect the new value.
   */
  setHostname(hostname: string): void {
    // Keep the Equipment-level field in sync too — getHostname() reads
    // it, and DNS / NSS resolution walks the registry by hostname.
    const former = this.getHostname();
    super.setHostname(hostname);
    this.syncHostnameFiles(hostname, former);
    if (former === hostname) return;
    const { vfs, serviceMgr } = this.executor;
    for (const path of publicHostKeyPaths('/etc/ssh', '/')) vfs.rewriteAsInstalled(path, (line) => renamedHostKeyComment(line, former, hostname));
    if (renameInstalledPostfix(vfs, former, hostname) && serviceMgr.isActive('postfix')) this.mailSystem.start();
  }

  setKernelHostname(hostname: string): void {
    super.setHostname(hostname);
  }

  private applyLocalPortRange(text: string): boolean {
    const parts = text.split(/\s+/).filter(Boolean);
    const min = Number(parts[0]);
    const max = Number(parts[1] ?? parts[0]);
    if (!this.executor.acceptsEphemeralRange(min, max)) return false;
    this.executor.applyEphemeralRange(min, max);
    return true;
  }

  override powerOn(): void {
    const wasOn = this.getIsPoweredOn();
    super.powerOn();
    if (wasOn) return;
    this.executor.boot();
    this.ensureLocalConsoleSession();
    for (const session of this.shellSessions.values()) this.logInAgain(session);
  }

  override powerOff(): void {
    const wasOn = this.getIsPoweredOn();
    super.powerOff();
    if (!wasOn) return;
    this.rsyslogDaemon?.vanish();
    for (const socket of this.tcpv2.listSockets()) socket.abort();
    for (const session of [...this.shellSessions.values()]) if (!session.local) this.closeShellSession(session);
    this.sessionTable.loseEverySession();
    this.sshSessionsByPid.clear();
    this.heldSshRecords.clear();
    this.sshPeerPorts.clear();
    this.telnetPamSessions.clear();
    this.executor.loseMemory();
  }

  private logInAgain(session: LinuxShellSession): void {
    const login = this.loginFactsOf(session.loginUser);
    const process = this.consoleShellFor(login, session.tty) ?? this.spawnUserShell(login, INIT_PID, session.tty, login.home, session.inWindow);
    session.loginAgain({ ...login, shellPid: process.pid, shellPpid: process.ppid, cwd: login.home, env: this.loginEnvironment(login, session.env.has('DISPLAY')) });
    session.greeting = this.sessionSwap.withinSync(session, () => this.executor.startLoginShell(login.shell) + this.executor.runPromptCommands());
  }

  private loginFactsOf(user: string): LoginFacts {
    const entry = this.executor.userMgr.getUser(user);
    const uid = entry?.uid ?? (user === 'root' ? 0 : 1000);
    return { user, uid, gid: entry?.gid ?? uid, home: entry?.home ?? (user === 'root' ? '/root' : `/home/${user}`), shell: entry?.shell ?? '/bin/bash' };
  }

  private loginEnvironment(login: LoginFacts, onDesktop: boolean): Map<string, string> {
    const env = new Map<string, string>();
    const path = this.executor['env'].get('PATH');
    if (path !== undefined) env.set('PATH', path);
    env.set('HOME', login.home);
    env.set('USER', login.user);
    env.set('LOGNAME', login.user);
    env.set('SHELL', '/bin/bash');
    env.set('LANG', this.executor.identity.locale);
    const display = onDesktop ? this.executor['env'].get('DISPLAY') : undefined;
    if (display !== undefined) env.set('DISPLAY', display);
    return env;
  }

  private terminalForNewShell(login: LoginFacts, local: boolean, init?: { terminal?: boolean; terminalName?: string }): string {
    if (init?.terminal === false) return NO_TERMINAL;
    const consoleTaken = [...this.shellSessions.values()].some((session) => session.tty === CONSOLE_TERMINAL);
    if (local && !consoleTaken && this.consoleShellFor(login, CONSOLE_TERMINAL) !== undefined) return CONSOLE_TERMINAL;
    return this.tty.allocate(init?.terminalName, (name) => this.sessionTable.holds(name));
  }

  private consoleShellFor(login: LoginFacts, tty: string): LinuxProcess | undefined {
    const shell = tty === CONSOLE_TERMINAL ? this.executor.consoleShell : undefined;
    return shell?.uid === login.uid ? shell : undefined;
  }

  sshTerminalOf(user: string, fromIp: string, fromPort: number | undefined): string | undefined {
    return this.sessionTable.list().filter((session) => session.user === user && session.fromIp === fromIp && !session.closed
      && (fromPort === undefined || session.fromPort === fromPort)).at(-1)?.tty;
  }

  private spawnUserShell(login: LoginFacts, ppid: number, tty: string, cwd: string, inWindow: boolean): LinuxProcess {
    return this.executor.processMgr.spawn({
      command: inWindow ? 'bash' : '-bash', exe: STANDARD_BIN_PATHS.bash, user: login.user, uid: login.uid, gid: login.gid, ppid, tty, cwd,
    });
  }

  private readonly dhcpResolverEntries = new Map<string, { servers: readonly string[]; domain: string | null }>();
  private readonly dhcpv6ResolverEntries = new Map<string, { servers: readonly string[]; domain: string | null }>();
  private readonly declaredResolverLinks = new Map<string, ResolverLinkDeclaration>();

  declareResolverLink(iface: string, declaration: ResolverLinkDeclaration): void {
    this.declaredResolverLinks.set(iface, declaration);
    this.syncResolvedLink(iface);
  }

  revertResolverLink(iface: string): void {
    this.getResolvedService().revertLink(iface);
    if (this.declaredResolverLinks.has(iface) || this.dhcpResolverEntries.has(iface) || this.dhcpv6ResolverEntries.has(iface) || this.raResolverEntries.has(iface)) this.syncResolvedLink(iface);
  }

  private syncResolvedLink(iface: string): void {
    const declared = this.declaredResolverLinks.get(iface);
    const learned = declared?.useDns === false
      ? []
      : [this.dhcpResolverEntries.get(iface), this.dhcpv6ResolverEntries.get(iface)].flatMap((entry) => (entry === undefined ? [] : [entry]));
    const link = this.getResolvedService().linkConfig(iface);
    const advertised = declared?.useDns === false ? undefined : this.raResolverEntries.get(iface);
    link.dnsServers = [...new Set([...(declared?.servers ?? []), ...learned.flatMap((entry) => entry.servers), ...(advertised?.servers ?? [])])];
    link.domains = [...new Set([...(declared?.domains ?? []), ...learned.flatMap((entry) => (entry.domain === null ? [] : [entry.domain])), ...(advertised?.domains ?? [])])];
    link.fromNetworkd = true;
    this.publishResolvedState();
  }

  private journalDhclientLine(iface: string, line: string): void {
    const pid = dhclientPidFor(this.executor.processMgr, iface);
    if (pid !== undefined) this.executor.logMgr.logDaemon('dhclient', line, pid);
  }

  protected override onDhcpLeaseConfigured(iface: string): void {
    const lease = this.dhcpClient.getState(iface)?.lease;
    if (lease && dhclientPidFor(this.executor.processMgr, iface) === undefined) {
      this.executor.announceNetworkdDhcpv4Address(iface, lease.ipAddress, new SubnetMask(lease.subnetMask).toCIDR(), lease.defaultGateway);
    }
    this.publishDhcpTimeSources(iface, lease?.ntpServers ?? []);
    this.publishNetworkdState();
    const dns = lease?.dnsServers ?? [];
    if (dns.length === 0) return;
    const domain = lease?.domainName || null;
    this.dhcpResolverEntries.set(iface, { servers: [...dns], domain });
    this.syncResolvedLink(iface);
  }

  protected override onDhcpv6LeaseConfigured(
    iface: string, dnsServers: readonly string[], domainName: string | null,
  ): void {
    if (dnsServers.length === 0) return;
    this.dhcpv6ResolverEntries.set(iface, { servers: [...dnsServers], domain: domainName });
    this.syncResolvedLink(iface);
  }

  private publishDhcpTimeSources(iface: string, servers: readonly string[]): void {
    const path = `/run/chrony-dhcp/${iface}.sources`;
    const vfs = this.executor.vfs;
    if (servers.length === 0) {
      if (vfs.exists(path)) vfs.deleteFile?.(path);
    } else {
      vfs.writeFile(path, servers.map((ip) => `server ${ip} iburst`).join('\n') + '\n', 0, 0, 0o022);
    }
    this.chronyService?.reloadSources();
  }

  protected override onDhcpLeaseReleased(iface: string): void {
    if (dhclientPidFor(this.executor.processMgr, iface) === undefined) this.executor.announceNetworkdDhcpLeaseLost(iface);
    this.publishDhcpTimeSources(iface, []);
    this.publishNetworkdState();
    if (this.dhcpResolverEntries.delete(iface)) this.syncResolvedLink(iface);
  }

  override destinationPolicy(): DestinationPolicy {
    const text = this.executor.vfs.readFile(GAI_CONF_PATH);
    return typeof text === 'string' ? parseGaiConf(text) : GLIBC_POLICY;
  }

  private syncHostnameFiles(hostname: string, former?: string): void {
    const vfs = this.executor.vfs;
    vfs.writeFile('/etc/hostname', hostname + '\n', 0, 0, 0o022);
    const hosts = former === undefined ? null : vfs.readFile('/etc/hosts');
    vfs.writeFile(
      '/etc/hosts',
      hosts === null || hosts === HostsFile.defaultLinux(former ?? hostname).serialize()
        ? HostsFile.defaultLinux(hostname).serialize()
        : hosts.replace(/^127\.0\.1\.1\s.*$/m, (line) => line.split(/(\s+)/).map((word) => (word === former ? hostname : word)).join('')),
      0, 0, 0o022,
    );
  }

  /**
   * Le listener TNS, réellement à l'écoute dès l'amorçage
   * (docs/PRD-Sockets-Une-Seule-Verite.md §P2c).
   *
   * Ces deux ports étaient la dernière entrée décorative : `ss` les
   * montrait, `lsnrctl status` annonçait le listener démarré, `ps`
   * affichait un vrai `tnslsnr` — et une connexion venue d'une autre
   * machine était refusée. Elle ne réussissait qu'APRÈS qu'une commande
   * Oracle ait été tapée sur la console du serveur, parce que c'est
   * `getOracleDatabase()` qui matérialisait la base et attachait
   * `OracleListenerNetworkBinding`. Un client distant dépendait donc de
   * ce que l'opérateur avait tapé en local : même défaut de
   * matérialisation paresseuse que les rôles Windows corrigés par
   * `docs/PRD-Curl.md` §P2.
   *
   * L'écoute posée ici est celle que `dbstart`/systemd auraient ouverte
   * au démarrage — ce que le commentaire de `startListener()` affirmait
   * déjà. Elle ne parle pas TNS : elle accepte, puis referme, ce que
   * fait aussi `OracleListenerNetworkBinding` pour une sonde. Quand la
   * base se matérialise, ce binding reprend le port (il ferme l'écoute
   * en place avant d'ouvrir la sienne), et `lsnrctl stop` le ferme pour
   * de bon.
   */
  protected acceptTnsConnection(socket: { close(): void }): void {
    socket.close();
  }

  tnslsnrPid(): number | undefined {
    return this.executor.processMgr.list({ comm: 'tnslsnr' })[0]?.pid;
  }

  private readonly bootTnsSockets: ServiceSocketServer = {
    open: (spec, identity) => {
      if (this.getTcpStack().listListeners().some(({ localPort }) => localPort === spec.port)) return true;
      for (const address of ['0.0.0.0', '::']) {
        this.getTcpStack().listen(spec.port, { onAccept: (socket) => this.acceptTnsConnection(socket), identity }, address);
      }
      return true;
    },
    close: (spec) => {
      for (const address of ['0.0.0.0', '::']) this.getTcpStack().closeListener(spec.port, address);
    },
  };

  // ─── Ports ───────────────────────────────────────────────────────────

  /**
   * `lo`, l'interface de bouclage — un VRAI port, non plus une fiction.
   *
   * Elle était synthétisée dans le rendu (`getInterfaceInfo` fabriquait
   * un objet quand on lui demandait `lo`) sans qu'aucun port n'existe
   * derrière, si bien que `ip link show lo` la décrivait pendant que
   * `ip addr add 10.0.0.1/32 dev lo` — le laboratoire entier de la
   * partie Linux du sujet — répondait `Cannot find device "lo"` sur la
   * même machine au même instant. Une adresse ajoutée sur la boucle
   * n'avait nulle part où être rangée.
   *
   * Le noyau la crée au démarrage et elle ne peut pas être supprimée :
   * elle est donc posée ici, avant les ports physiques, avec les
   * propriétés que Linux lui donne — MTU 65536 (aucune contrainte
   * matérielle), MAC nulle, 127.0.0.1/8 et ::1/128, toujours UP.
   */
  private createLoopbackPort(): void {
    const lo = new Port('lo', 'ethernet', new MACAddress('00:00:00:00:00:00'),
      { loopback: true });
    lo.setMTU(65536);
    lo.setUp(true);
    lo.configureIP(new IPAddress('127.0.0.1'), SubnetMask.fromCIDR(8));
    lo.configureIPv6(new IPv6Address('::1'), 128);
    this.addPort(lo);
  }

  private nameAdaptersAfterPorts(): void {
    for (const adapter of this.hardware.adapters) adapter.macAddress = this.ports.get(adapter.name)?.getMAC().toString() ?? adapter.macAddress;
  }

  private createPortsFromProfile(): void {
    const { portCount, portPrefix } = this.profile;
    for (let i = 0; i < portCount; i++) {
      const port = new Port(`${portPrefix}${i}`, 'ethernet');
      port.onLinkChange((state) => {
        if (state === 'up' && !port.isIPv6Enabled()) port.enableIPv6();
        if (state !== 'up' || !this.isNetworkdActive()) return;
        this.executor.netConfig.gainedCarrier(this.net, port.getName());
        this.executor.netConfig.setupStateOf(this.net, port.getName(), this.networkdLeaseOf(port.getName()));
      });
      this.addPort(port);
    }
    // `lo` est ajoutee APRES les cartes physiques, et c'est deliberé :
    // beaucoup de code designe « la premiere carte » par le premier port
    // (cablage, laboratoires), et la boucle n'est la premiere carte de
    // rien. L'ordre d'AFFICHAGE ne s'en trouve pas change : `ip` la
    // place en tete explicitement, comme le vrai.
    this.createLoopbackPort();
  }

  // ─── Command registry hooks ──────────────────────────────────────────


  /**
   * Can a REGISTRY command run at all? (docs/PRD-Pannes.md §F7.7)
   *
   * `dispatch()` already asked this at the top of its switch, but a
   * command served by the registry never goes through it: it arrives via
   * `tryNetworkCommand` or via bash's runner. Measured, with `curl` as the
   * control: `rm /usr/bin/curl` then `curl` still worked — and likewise
   * for `xxd`, `bc`, `nmap`, `nginx`, `ss`, `nc`, `openssl`. An `rm` that
   * does nothing teaches that the command comes from no file at all.
   *
   * Two sources, in this order: the shared table first (it also carries
   * the critical data files), then the `binaryPath` the command declares
   * itself — that is why the field exists, and it covers the ones the
   * table does not name.
   */
  private registryDependencyFailure(
    cmd: LinuxCommand, name: string, shell: string,
  ): { output: string; exitCode: number } | null {
    const missing = checkCommandDependencies(this.executor.vfs, name, shell, cmd.criticalFiles);
    if (missing) return { output: missing.message, exitCode: missing.exitCode };
    if (cmd.binaryPath && !this.executor.vfs.exists(canonicalBinPath(cmd.binaryPath))) {
      return {
        output: commandNotFoundMessage(shell, name),
        exitCode: 127,
      };
    }
    return null;
  }

  commandInstalled(name: string): boolean {
    const command = this.commands.get(name);
    return command !== undefined && this.commandIsInstalled(command);
  }

  hasProgramFile(path: string): boolean {
    return this.executor.vfs.exists(path);
  }

  private commandIsInstalled(cmd: LinuxCommand): boolean {
    if (cmd.binaryPath === undefined || STANDARD_BIN_PATHS[cmd.name] !== undefined) return true;
    return this.executor.vfs.exists(canonicalBinPath(cmd.binaryPath));
  }

  /** Register core commands (ping, traceroute, dhclient, …). */
  private registerCoreCommands(): void {
    this.commands.registerAll(CORE_LINUX_COMMANDS);
  }

  /**
   * Hook for subclasses to register additional commands. Default: no-op.
   * Subclasses override this when they have device-specific commands
   * (none at the moment — Phase 2 will likely keep this empty).
   */
  protected registerDeviceCommands(): void {
    /* no-op by default */
  }

  /**
   * Exit code for a registry command run from inside a bash script (used
   * by `$?`/`||` chaining, which the top-level per-command dispatch never
   * needed). Matches the real tools' own conventions: `named-checkconf`
   * prints nothing on success; `named-checkzone` ends its success output
   * with a literal "OK" line. Anything else defaults to success — these
   * commands were unreachable from scripts before this bridge existed, so
   * there's no established failure convention yet to regress against.
   */
  private inferRegistryExitCode(cmd: string, output: string): number {
    if (cmd === 'named-checkconf') return output === '' ? 0 : 1;
    if (cmd === 'named-checkzone') return output === '' || output.endsWith('OK') ? 0 : 1;
    return 0;
  }

  /** Build the context object passed to every `LinuxCommand.run()` call. */
  private onProcessExit(pid: number, listener: (signal: Signal | null) => void): () => void {
    this.executor.markSignalAware(pid);
    return this.getBus().subscribeWhere('linux.process.exited',
      (p) => p.deviceId === this.id && p.pid === pid,
      ({ payload }) => listener(payload.signal !== undefined && payload.signal in SIGNAL_NUMBERS ? payload.signal as Signal : null));
  }

  protected buildRadiusHost() {
    return {
      id: this.id, name: this.name,
      getHostname: () => this.getHostname(),
      getPort: (n: string) => this.getPort(n),
      getPorts: () => this.getPorts(),
      sendFrame: (p: string, f: EthernetFrame) => { this.sendFrame(p, f); },
      resolveRoute: (ip: string) => {
        const addr = IPAddress.tryParse(ip);
        if (!addr) return null;
        const r = this.resolveRoute(addr);
        return r ? { iface: r.port.getName(), nextHopIp: r.nextHopIP.toString() } : null;
      },
      sendIpv4FrameArpAware: (outPortName: string, ipPkt: IPv4Packet, nextHopIP: IPAddress) =>
        this.sendIpv4FrameArpAware(outPortName, ipPkt, nextHopIP),
      sendUdpDatagram: (request: import('../layers/transport/UdpEgress').UdpSendRequest) =>
        this.sendUdpDatagram(request),
      sendUdpDatagramTo: (destination: IPAddress | IPv6Address, destinationPort: number, sourcePort: number, payload: unknown, payloadBytes?: number) =>
        this.sendUdpDatagramTo(destination, destinationPort, sourcePort, payload, payloadBytes),
      sourceAddress6For: (destination: IPv6Address) => this.sourceAddress6For(destination),
      sendUdpDatagramFrom: (source: IPv6Address, destination: IPv6Address, destinationPort: number, sourcePort: number, payload: unknown, payloadBytes?: number) =>
        this.sendUdpDatagram6(destination, destinationPort, sourcePort, payload, payloadBytes, { sourceIp: source }),
      sourceAddressFor: (destination: IPAddress) => this.sourceAddressFor(destination),
    };
  }

  protected buildCommandContext(outputPiped = false, invokedAs?: string): LinuxCommandContext {
    const pid = this.executor.currentPid();
    return {
      outputPiped,
      ...(invokedAs === undefined ? {} : { invokedAs }),
      sshDaemon: this.sshDaemonPort(),
      whenKilled: (listener) => {
        this.executor.markSignalAware(pid);
        return this.executor.processMgr.whenKilled(pid, listener);
      },
      supervised: this.executor.isSupervised(pid),
      executor: this.executor.forCommands(),
      radtestClient: this.radtestClient,
      radacctClient: this.radacctClient,
      coaClient: this.coaClient,
      openRadiusSockets: () => this.openRadiusUtilsSockets(),
      charon: this.charon,
      net: this.net,
      netConfig: this.executor.netConfig,
      tlsTrustAnchors: this.trustStore.anchors(),
      updateTrustStore: (options) => this.trustStore.update(options),
      dnsService: this.dnsService,
      bind9: this.bind9,
      dhcpd: this.dhcpd,
      dnsmasq: this.dnsmasq,
      dhcpd6: this.dhcpd6,
      xfrm: this.xfrmCtx,
      profile: this.profile,
      fmt: this.fmt,
      greAgent: this.greAgentInstance,
      wireguard: {
        names: () => [...this.wireguardDevices.keys()],
        device: (name) => this.wireguardDevices.get(name),
        setListenPort: (name, port) => this.setWireguardListenPort(name, port),
        resolve: (host) => this.resolveHostnameSyncForServices(host),
        nowMs: () => this.executor.simulatedDate().getTime(),
      },
      linkOps: {
        addDummy: (name: string) => this.addDummyInterface(name),
      addBond: (name: string) => this.addBondInterface(name),
        enslave: (bond: string, iface: string) => this.enslaveIdleDevice(bond, iface),
        release: (iface: string) => {
          const b = this.bondOwning(iface);
          return b ? this.releaseFromBond(b, iface) : '';
        },
        bondOption: (bond: string, key: string, value: string) =>
          this.setBondOption(bond, key, value),
        addVeth: (name: string, peerName: string) => this.addVethPair(name, peerName),
        addVlan: (name: string, parent: string, vid: number, mvrp?: boolean) => this.addVlanSubInterface(name, parent, vid, mvrp),
        addWireguard: (name: string) => this.addWireguardInterface(name),
        deleteLink: (name: string) => this.deleteVirtualInterface(name),
        kindOf: (name: string) => this.netdevOf(name)?.kind ?? null,
      },
      netns: {
        add: (name: string) => this.addNetNamespace(name),
        remove: (name: string) => this.deleteNetNamespace(name),
        list: () => this.listNetNamespaces(),
        exec: (name: string, command: readonly string[], stdin?: string) => this.execInNamespace(name, command, stdin),
        execSync: (name: string, command: readonly string[], stdin?: string) => this.execInNamespaceSync(name, command, stdin),
      },
      maddr: {
        join: (ifName: string, group: string) => this.joinMulticastGroup(ifName, group),
        leave: (ifName: string, group: string) => this.leaveMulticastGroup(ifName, group),
        list: (ifName?: string) => this.listMulticastGroups(ifName),
      },
      sshServerConfig: () => this.getSshServerContext().effectiveSshdServerConfig(),
    };
  }

  /** Real GRE engine backing `ip tunnel`; exposed for direct tunnel-traffic testing. */
  getGreAgent(): GreAgent { return this.greAgentInstance; }

  // ─── ip link add/delete (veth, vlan, dummy) ──────────────────────

  private addDummyInterface(name: string): string {
    if (this.ports.has(name)) return 'RTNETLINK answers: File exists';
    // Une interface `dummy` n'a pas de porteuse : rien n'est branché au
    // bout et rien ne peut l'être. Sans cela, elle sortait
    // `<NO-CARRIER,BROADCAST,UP,MULTICAST> … state DOWN` alors que le
    // vrai Linux écrit `<BROADCAST,NOARP,UP,LOWER_UP> … state UNKNOWN`,
    // et `ip link set … up` ne changeait rien à ce qu'on lisait.
    // Le noyau charge le module a la demande : `ip link add … type
    // dummy` fonctionne sans `modprobe dummy` prealable sur une vraie
    // machine, et `lsmod` montre le module APRES coup. Passer par la
    // meme table que `modprobe` est ce qui rend les deux vues d'accord.
    this.executor.kernelModules.load('dummy');
    const port = new Port(name, 'ethernet', undefined, { carrierless: true });
    port.setUp(true);
    this.addPort(port);
    this.virtualInterfaces.add(name);
    return '';
  }

  private readonly bonds = new Map<string, LinuxBond>();
  private lacpAgentInstance: LacpAgent | null = null;

  getBonds(): ReadonlyMap<string, LinuxBond> { return this.bonds; }

  restoreBond(name: string, options: readonly string[], slaves: readonly string[]): void {
    if (!this.bonds.has(name)) this.addBondInterface(name);
    for (const ligne of options) {
      const espace = ligne.indexOf(' ');
      if (espace > 0) this.setBondOption(name, ligne.slice(0, espace), ligne.slice(espace + 1));
    }
    for (const esclave of slaves) this.enslaveToBond(name, esclave);
  }

  getLacpAgent(): LacpAgent {
    if (!this.lacpAgentInstance) {
      this.lacpAgentInstance = new LacpAgent(
        {
          id: this.id, name: this.name,
          getHostname: () => this.getHostname(),
          getPort: (n: string) => this.getPort(n),
          getPorts: () => this.getPorts(),
          sendOnLink: (request) => this.getLinkLayer().send(request),
          actorKeyFor: (n, groupId) => this.bondActorKey(n, groupId),
        },
        () => this.getBus(),
        this.getPorts()[0]?.getMAC().toString() ?? '00:00:00:00:00:00',
        () => this.getScheduler(),
      );
      this.lacpAgentInstance.setDefaultPortPriority(255);
      this.lacpAgentInstance.start();
    }
    return this.lacpAgentInstance;
  }

  private addBondInterface(name: string): string {
    if (this.ports.has(name)) return 'RTNETLINK answers: File exists';
    this.executor.kernelModules.load('bonding');
    const port = new Port(name, 'ethernet', undefined, { carrierless: true });
    port.setUp(false);
    this.addPort(port);
    this.virtualInterfaces.add(name);
    this.bonds.set(name, new LinuxBond(name));
    this.executor.logMgr.logKernel('bonding', `${name}: Setting up bond`);
    this.executor.vfs.mkdirp("/proc/net/bonding", 0o755, 0, 0);
    this.executor.vfs.registerGeneratedFile(`/proc/net/bonding/${name}`,
      () => this.renderBond(name));
    return '';
  }

  protected override receiveSlowProtocol(portName: string, frame: EthernetFrame): void {
    if (this.bonds.size === 0) return;
    this.getLacpAgent().handleFrame(portName, frame);
    for (const nom of this.bonds.keys()) this.refreshBondCarrier(nom);
  }

  protected override aggregateMemberFor(
    portName: string, frame: EthernetFrame,
  ): string | null | undefined {
    const bond = this.bonds.get(portName);
    if (!bond) return undefined;
    const vivants = bond.slaves.filter(s => this.ports.get(s)?.isOperationallyUp());
    if (bond.options.mode !== '802.3ad') return vivants[0] ?? null;
    const agent = this.getLacpAgent();
    const groupes = vivants.filter(s => agent.getPortInfo(s)?.bundled);
    return selectBundleMember(groupes, frame, xmitHashToLoadBalance(bond.options.xmitHashPolicy));
  }

  protected override aggregateIngressPort(portName: string): string | undefined {
    return this.bondOwning(portName) ?? undefined;
  }

  private bondActorKey(iface: string, groupId: number): number {
    const nom = this.bondOwning(iface);
    const bond = nom ? this.bonds.get(nom) : undefined;
    if (!bond || bond.options.mode !== '802.3ad') return groupId;
    const port = this.ports.get(iface);
    if (!port || !port.isOperationallyUp()) {
      return adOperPortKey(bond.options.userPortKey, null, null);
    }
    return adOperPortKey(bond.options.userPortKey,
      port.getNegotiatedSpeed(), port.getNegotiatedDuplex());
  }

  private netdevOf(name: string): Netdev | null {
    if (!this.virtualInterfaces.has(name)) return null;
    const bond = this.bonds.get(name);
    if (bond !== undefined) return { kind: 'bond', options: bond.options, slaves: bond.slaves };
    const vlan = this.getVlanSubInterface(name);
    if (vlan !== undefined) return { kind: 'vlan', vlanId: vlan.vid };
    if (this.wireguardDevices.has(name)) return { kind: 'wireguard' };
    return { kind: this.ports.get(name)?.isCarrierless() === true ? 'dummy' : 'veth' };
  }

  bondOwning(iface: string): string | null {
    for (const [nom, b] of this.bonds) if (b.slaves.includes(iface)) return nom;
    return null;
  }

  private enslaveIdleDevice(bondName: string, iface: string): string {
    const bond = this.bonds.get(bondName);
    if (bond !== undefined && !bond.slaves.includes(iface) && this.ports.get(iface)?.getIsUp()) {
      return 'Error: Device can not be enslaved while up.';
    }
    if (bond !== undefined) this.setAdminState(iface, true);
    return this.enslaveToBond(bondName, iface);
  }

  enslaveToBond(bondName: string, iface: string): string {
    const bond = this.bonds.get(bondName);
    if (!bond) return 'RTNETLINK answers: Operation not supported';
    if (!this.ports.has(iface)) return `Cannot find device "${iface}"`;
    if (bond.slaves.includes(iface)) return '';
    const deja = this.bondOwning(iface);
    if (deja) this.releaseFromBond(deja, iface);
    const maitre = this.ports.get(bondName)!;
    const esclave = this.ports.get(iface)!;
    if (bond.slaves.length === 0) maitre.setMAC(esclave.getMAC());
    bond.savedMacs.set(iface, esclave.getMAC().toString());
    esclave.setMAC(maitre.getMAC());
    bond.addSlave(iface);
    this.applyBondMembership(bondName);
    const port = this.ports.get(iface)!;
    port.onLinkChange((state) => {
      this.refreshBondCarrier(bondName);
      if (this.bondOwning(iface) !== bondName) return;
      this.executor.logMgr.logKernel('bonding', state === 'up'
        ? `${bondName}: (slave ${iface}): link status definitely up, `
          + `${port.getNegotiatedSpeed()} Mbps `
          + `${port.getNegotiatedDuplex() === 'full' ? 'full' : 'half'} duplex`
        : `${bondName}: (slave ${iface}): link status definitely down, disabling slave`);
    });
    this.executor.logMgr.logKernel('bonding', `${bondName}: (slave ${iface}): Enslaving as `
      + `${bond.slaves.length === 1 ? 'an active' : 'a backup'} interface with `
      + `${port.isOperationallyUp() ? 'an up' : 'a down'} link`);
    return '';
  }

  releaseFromBond(bondName: string, iface: string): string {
    const bond = this.bonds.get(bondName);
    if (!bond || !bond.removeSlave(iface)) return '';
    const rendue = bond.savedMacs.get(iface);
    if (rendue) {
      this.ports.get(iface)?.setMAC(new MACAddress(rendue));
      bond.savedMacs.delete(iface);
    }
    this.getLacpAgent().removePort(iface);
    this.applyBondMembership(bondName);
    this.executor.logMgr.logKernel('bonding', `${bondName}: (slave ${iface}): Releasing backup interface`);
    return '';
  }

  setBondOption(bondName: string, key: string, value: string): boolean {
    const bond = this.bonds.get(bondName);
    if (!bond || !bond.setOption(key, value)) return false;
    this.applyBondMembership(bondName);
    return true;
  }

  private bondGroupId(bondName: string): number {
    const m = /(\d+)$/.exec(bondName);
    return m ? Number(m[1]) + 1 : 1;
  }

  private applyBondMembership(bondName: string): void {
    const bond = this.bonds.get(bondName);
    if (!bond) return;
    const agent = this.getLacpAgent();
    agent.setFastRate(bond.options.lacpRate === 'fast');
    agent.setSystemPriority(bond.options.systemPriority);
    agent.setSystemId(bond.options.actorSystem === '00:00:00:00:00:00'
      ? (this.ports.get(bondName)?.getMAC().toString()
        ?? this.getPorts()[0]?.getMAC().toString() ?? '00:00:00:00:00:00')
      : bond.options.actorSystem);
    if (bond.options.mode !== '802.3ad') {
      for (const s of bond.slaves) agent.removePort(s);
      this.refreshBondCarrier(bondName);
      return;
    }
    const mode = bond.options.lacpActive ? 'active' : 'passive';
    agent.setGroupLimits(this.bondGroupId(bondName), {
      minLinks: bond.options.minLinks,
      adSelect: bond.options.adSelect,
    });
    for (const s of bond.slaves) {
      agent.addPortToGroup(s, this.bondGroupId(bondName), mode);
    }
    this.refreshBondCarrier(bondName);
  }

  private refreshBondCarrier(bondName: string): void {
    const bond = this.bonds.get(bondName);
    const port = this.ports.get(bondName);
    if (!bond || !port) return;
    const agent = this.getLacpAgent();
    const actifs = bond.slaves.filter((s) => {
      if (!this.ports.get(s)?.isOperationallyUp()) return false;
      return bond.options.mode !== '802.3ad' || agent.getPortInfo(s)?.bundled === true;
    });
    port.setUp(actifs.length > 0 && actifs.length >= bond.options.minLinks);
  }

  private renderBond(bondName: string): string {
    const bond = this.bonds.get(bondName);
    if (!bond) return '';
    const agent = this.getLacpAgent();
    const groupId = this.bondGroupId(bondName);
    const membres = bond.slaves.map((nom) => {
      const port = this.ports.get(nom);
      const info = agent.getPortInfo(nom);
      const bundled = info?.bundled === true;
      return {
        ...slaveViewFrom(port!, port!.getMAC().toString()),
        aggregatorId: bond.options.mode === '802.3ad' && info && info.partner
          ? agent.aggregatorIdOf(info) : null,
        actorChurnState: info?.churnActorState ?? 'none',
        partnerChurnState: info?.churnPartnerState ?? 'none',
        actorChurnedCount: info?.churnActorCount ?? 0,
        partnerChurnedCount: info?.churnPartnerCount ?? 0,
        actorPortNumber: this.getPorts().findIndex(p => p.getName() === nom) + 1,
        actorPortKey: this.bondActorKey(nom, groupId),
        actorPortPriority: info?.portPriority ?? 255,
        actorPortState: info ? buildActorState(info.mode, info, agent.rateOf(info)) : 0,
        partnerSystemPriority: info?.partner?.systemPriority ?? 65535,
        partnerSystem: info?.partner?.systemId ?? '00:00:00:00:00:00',
        partnerKey: info?.partner?.key ?? 0,
        partnerPortPriority: info?.partner?.portPriority ?? 255,
        partnerPortNumber: info?.partner?.portNumber ?? 0,
        partnerPortState: info?.partner?.state ?? 0,
      };
    });
    const groupes = bond.slaves.filter(s => agent.getPortInfo(s)?.bundled);
    const premier = groupes.length > 0 ? agent.getPortInfo(groupes[0]) : null;
    return renderProcNetBonding({
      name: bondName,
      options: bond.options,
      carrier: this.ports.get(bondName)?.isOperationallyUp() ?? false,
      systemMac: agent.getConfig().systemId,
      aggregator: bond.options.mode === '802.3ad' && premier
        ? {
          aggregatorId: agent.aggregatorIdOf(premier),
          ports: groupes.length,
          actorKey: this.bondActorKey(groupes[0], groupId),
          partnerKey: premier.partner?.key ?? 0,
          partnerSystem: premier.partner?.systemId ?? '00:00:00:00:00:00',
        }
        : null,
      slaves: membres,
    }, this.executor.identity.kernel.release);
  }

  private readonly wireguardDevices = new Map<string, WireGuardDevice>();
  private readonly wireguardPorts = new Map<string, number>();

  private wireguardMarkOf(packet: IPv4Packet): number {
    const udp = packet.payload as { type?: string; destinationPort?: number } | undefined;
    if (udp?.type !== 'udp') return 0;
    return [...this.wireguardDevices.values()].find((device) => device.listenPort === udp.destinationPort)?.fwmark ?? 0;
  }

  private addWireguardInterface(name: string): string {
    if (this.ports.has(name)) return 'RTNETLINK answers: File exists';
    this.executor.kernelModules.load('wireguard');
    const port = new Port(name, 'ethernet', undefined, { carrierless: true, socketless: true, pointToPoint: true });
    port.setMTU(WIREGUARD_DEFAULT_MTU);
    port.setUp(false);
    this.addPort(port);
    this.virtualInterfaces.add(name);
    const device = new WireGuardDevice(name, {
      nowMs: () => this.executor.simulatedDate().getTime(),
      sendDatagram: (destination, sourcePort, bytes, wireBytes) => {
        if (device.listenPort === 0) this.setWireguardListenPort(name, 0);
        return this.withEgressMark(device.fwmark, () => this.sendUdpDatagram({
          destination: new IPAddress(destination.ip), destinationPort: destination.port,
          sourcePort: device.listenPort || sourcePort, payload: undecodedPayload(bytes), payloadBytes: wireBytes,
        }));
      },
      deliver: (packet) => { this.receiveFromIpTunnel(name, packet); },
    });
    this.wireguardDevices.set(name, device);
    this.registerIpTunnel(name, (packet) => device.transmit(packet));
    return '';
  }

  private setWireguardListenPort(name: string, requested: number): string | null {
    const device = this.wireguardDevices.get(name);
    if (device === undefined) return 'No such device';
    const held = this.wireguardPorts.get(name);
    if (held !== undefined && held === requested) return null;
    if (held !== undefined) this.udpClose(held);
    const bound = this.udpBind(requested, ({ sourceIP, udp }) => {
      if (!isUndecodedPayload(udp.payload)) return;
      device.receive({ ip: sourceIP.toString(), port: udp.sourcePort }, udp.payload.bytes);
    }, `wg-${name}`, { pid: 0, uid: 0 });
    if (bound === false) {
      this.wireguardPorts.delete(name);
      return 'Address already in use';
    }
    this.wireguardPorts.set(name, bound);
    device.listenPort = bound;
    return null;
  }

  private removeWireguardInterface(name: string): void {
    const held = this.wireguardPorts.get(name);
    if (held !== undefined) this.udpClose(held);
    this.wireguardPorts.delete(name);
    this.wireguardDevices.delete(name);
    this.unregisterIpTunnel(name);
  }

  private addVethPair(name: string, peerName: string): string {
    if (this.ports.has(name) || this.ports.has(peerName)) return 'RTNETLINK answers: File exists';
    const portA = new Port(name, 'ethernet');
    const portB = new Port(peerName, 'ethernet');
    portA.setUp(true);
    portB.setUp(true);
    this.addPort(portA);
    this.addPort(portB);
    new Cable(`veth-${this.id}-${name}-${peerName}`).connect(portA, portB);
    this.virtualInterfaces.add(name);
    this.virtualInterfaces.add(peerName);
    return '';
  }

  private addVlanSubInterface(name: string, parent: string, vid: number, mvrp = false): string {
    if (this.ports.has(name)) return 'RTNETLINK answers: File exists';
    const parentPort = this.ports.get(parent);
    if (!parentPort) return `Cannot find device "${parent}"`;
    const port = new Port(name, 'ethernet', parentPort.getMAC(), { socketless: true });
    port.setUp(true);
    this.addPort(port);
    this.virtualInterfaces.add(name);
    this.registerVlanSubInterface(name, parent, vid);
    if (mvrp) this.declareVlanOverMvrp(parent, vid);
    return '';
  }

  private setAdminState(name: string, enabled: boolean): void {
    const port = this.ports.get(name);
    if (!port) return;
    port.setUp(enabled);
    this.getBus().publish({ topic: 'host.link.state-changed', payload: { ...this.hostRef(), iface: name, up: enabled } });
    if (enabled) this.announceInterfaceAddresses(name);
  }

  private announceInterfaceAddresses(name: string): void {
    const port = this.ports.get(name);
    if (!port || this.deviceConf.maximum(name, 'arp_notify') === 0) return;
    const addresses = [port.getIPAddress(), ...port.getSecondaryIPs().map((entry) => entry.ip)];
    for (const address of addresses) if (address !== null) this.sendGratuitousArp(name, address, 'request');
  }

  private deleteVirtualInterface(name: string): string {
    if (!this.virtualInterfaces.has(name)) {
      return this.ports.has(name)
        ? 'RTNETLINK answers: Operation not supported'
        : `Cannot find device "${name}"`;
    }
    const vlan = this.getVlanSubInterface(name);
    this.forgetRoutesThrough(name);
    if (this.wireguardDevices.has(name)) this.removeWireguardInterface(name);
    if (this.ports.get(name)?.getIsUp()) this.setAdminState(name, false);
    this.ports.delete(name);
    if (this.deviceConf.removeInterface(name)) this.executor.vfs.rmrf(`/proc/sys/net/ipv4/conf/${name}`);
    if (this.ipv6Conf.removeInterface(name)) this.executor.vfs.rmrf(`/proc/sys/net/ipv6/conf/${name}`);
    this.virtualInterfaces.delete(name);
    this.unregisterVlanSubInterface(name);
    if (vlan) this.withdrawVlanFromMvrp(vlan.parent, vlan.vid);
    return '';
  }

  // ─── ip netns ─────────────────────────────────────────────────────

  private addNetNamespace(name: string): string {
    if (this.netNamespaces.has(name)) {
      return `Cannot create namespace file "/run/netns/${name}": File exists`;
    }
    this.netNamespaces.set(name, { routingTable: [], arpTable: new Map(), defaultGateway: null });
    return '';
  }

  private deleteNetNamespace(name: string): string {
    if (!this.netNamespaces.has(name)) {
      return `Cannot remove namespace file "/run/netns/${name}": No such file or directory`;
    }
    this.netNamespaces.delete(name);
    return '';
  }

  private listNetNamespaces(): string[] {
    return [...this.netNamespaces.keys()];
  }

  private enterNamespace(name: string): (() => void) | null {
    const ns = this.netNamespaces.get(name);
    return ns === undefined ? null : this.enterNetworkState(ns);
  }

  private privateNetworks = 0;

  private enterPrivateNetwork(): () => void {
    this.privateNetworks++;
    return () => { this.privateNetworks--; };
  }

  protected override buildFullRoutingTable(): HostRouteEntry[] {
    return this.privateNetworks > 0 ? [] : super.buildFullRoutingTable();
  }

  protected override resolveIPv6Route(target: IPv6Address, iface?: string): { port: Port; nextHopIP: IPv6Address } | null {
    return this.privateNetworks > 0 ? null : super.resolveIPv6Route(target, iface);
  }

  private enterNetworkState(ns: NetworkState): () => void {
    const saved = { routingTable: this.routingTable, arpTable: this.arpTable, defaultGateway: this.defaultGateway };
    this.routingTable = ns.routingTable;
    this.arpTable = ns.arpTable;
    this.defaultGateway = ns.defaultGateway;
    return () => {
      ns.routingTable = this.routingTable;
      ns.arpTable = this.arpTable;
      ns.defaultGateway = this.defaultGateway;
      this.routingTable = saved.routingTable;
      this.arpTable = saved.arpTable;
      this.defaultGateway = saved.defaultGateway;
    };
  }

  private async execInNamespace(name: string, command: readonly string[], stdin?: string): Promise<NetnsExecResult> {
    const leave = this.enterNamespace(name);
    if (leave === null) return netnsOpenFailure(name);
    try {
      const refused = this.executor.execvpErrno(command[0]);
      if (refused !== null) return netnsExecFailure(command[0], refused);
      return await this.executor.runInnerCommand([...command], stdin);
    } finally {
      leave();
    }
  }

  private execInNamespaceSync(name: string, command: readonly string[], stdin?: string): NetnsExecResult {
    const leave = this.enterNamespace(name);
    if (leave === null) return netnsOpenFailure(name);
    try {
      const refused = this.executor.execvpErrno(command[0]);
      if (refused !== null) return netnsExecFailure(command[0], refused);
      return this.executor.runInnerCommandSync([...command], stdin);
    } finally {
      leave();
    }
  }

  /** Cached SSH server context — replaced on `systemctl restart sshd`. */
  private _sshContext: LinuxSshServerContext | null = null;
  /** Unsubscribe hook for the service-manager lifecycle listener. */
  private _sshLifecycleOff: (() => void) | null = null;

  /**
   * Return the cached `LinuxSshServerContext`, creating it on first use.
   * Subscribes to the service manager so that `systemctl restart sshd`
   * (or `reload`) reloads /etc/ssh/sshd_config and refreshes the context.
   *
   * BRD SSH-07-R6.
   */
  getSshServerContext(): LinuxSshServerContext {
    if (this._sshContext) return this._sshContext;
    this._sshContext = new LinuxSshServerContext(
      this.executor.vfs,
      this.executor.userMgr,
      () => this.getHostname(),
      {},
      this.executor,
      // Route incoming SSH exec commands through the full pipeline so
      // `ip`, `arp`, `ping`, `systemctl`, etc. are available.
      (line: string) => this.executeCommand(line),
      { device: this },
    );
    // Reactive: the SSH module subscribes to the events that concern
    // it on the shared bus (instead of the legacy onLifecycle callback).
    // sshd reloads /etc/ssh/sshd_config when its unit is restarted or
    // reloaded — BRD SSH-07-R6.
    this._sshLifecycleOff?.();
    const bus = this.getBus();
    // systemd's ExecReload tests the config (`sshd -t`) before applying it:
    // register that pre-check so a malformed sshd_config aborts the reload.
    this.executor.serviceMgr.describeDaemon('ssh', (execStart) => sshdProcesses(
      execStart, SshdServerConfig.parse(readSshdConfig(this.executor.vfs)).maxStartups,
    ));
    this.executor.serviceMgr.registerConfigCheck('ssh', () => {
      // Existence comes first, and it is NOT the same question as content.
      // Every reader of sshd_config does `?? ''`, so a deleted file used to
      // validate as an empty one — which is legal — and sshd started on
      // defaults as if nothing had happened (docs/PRD-Pannes.md §F7.1).
      const files = checkSshdCriticalFiles(this.executor.vfs);
      if (!files.ok) return files;

      const verdict = diagnoseSshdConfig(this.executor.vfs, '/etc/ssh/sshd_config', '/etc/ssh');
      return verdict.fatal
        ? { ok: false, error: verdict.lines.join('\n'), controlExit: { tag: 'sshd', exitCode: 255, output: verdict.lines } }
        : { ok: true };
    });
    const isSsh = (p: { name: string }): boolean => p.name === 'ssh' || p.name === 'sshd';
    const reload = (): void => {
      this._sshContext = this._sshContext?.reloadConfig() ?? null;
    };
    const isFail2ban = (p: { name: string }): boolean => p.name === 'fail2ban';
    const rereadJail = (): void => { this._sshContext?.rereadFail2banJail(); };
    const offJailRestart = bus.subscribeWhere('linux.service.restarted', isFail2ban, rereadJail);
    const offJailStart = bus.subscribeWhere('linux.service.started', isFail2ban, rereadJail);
    const offJailStop = bus.subscribeWhere('linux.service.stopped', isFail2ban, () => { this._sshContext?.stopFail2banJail(); });
    const offRestart = bus.subscribeWhere('linux.service.restarted', isSsh, reload);
    const offReload = bus.subscribeWhere('linux.service.reloaded', isSsh, () => { this.reexecSshd(); });
    const offStartRead = bus.subscribeWhere('linux.service.started', isSsh, reload);
    // Ouvrir et refermer les écoutes suffit : elles s'inscrivent et se
    // retirent elles-mêmes de la table que lit `ss` (§P2b). Les
    // `bind()`/`unbind()` manuels qui doublaient ce cycle réinscrivaient
    // les mêmes lignes à côté, ce qui rendait le puits muet pour sshd —
    // son `announce` se tait sur un port déjà lié — et l'écoute cessait
    // d'être la seule à décider ce qui s'affiche.
    const rebindPorts = (): void => { this.attachSshTcpListeners(); };
    const offStopped = bus.subscribeWhere('linux.service.stopped', isSsh, () => {
      this.detachSshTcpListeners();
    });
    const offStarted = bus.subscribeWhere('linux.service.started', isSsh, () => {
      rebindPorts();
      this.trapSshdHangup();
    });
    const offRestartPorts = bus.subscribeWhere('linux.service.restarted', isSsh, rebindPorts);
    this.trapSshdHangup();
    this._sshLifecycleOff = () => { offJailRestart(); offJailStart(); offJailStop(); offRestart(); offReload(); offStartRead(); offStopped(); offStarted(); offRestartPorts(); };
    this.executor.fail2banJail = () => this.getSshServerContext()?.fail2ban ?? null;
    return this._sshContext;
  }

  /**
   * Build a SshServerHandler ready to be hooked onto a TcpConnection.
   * The handler captures the current cached context, so config reloads
   * triggered by `systemctl restart sshd` apply to subsequent connections.
   */
  getSshServerHandler(): SshServerHandler {
    return new SshServerHandler(this.getSshServerContext());
  }

  // ─── Terminal entry point ────────────────────────────────────────────

  /**
   * Check whether the input contains any command that needs direct access
   * to EndHost internals (and therefore cannot be delegated entirely to
   * the bash interpreter).
   */
  private containsNetworkCommand(input: string): boolean {
    if (this.commands.hasNetworkCommandIn(input)) return true;
    if (mentionsNetworkPath(input) || this.executor.shellHoldsConnections()) return true;
    if (input.includes('/var/lib/dhcp/')) return true;
    if (LinuxMachine.SSHPASS_TRANSFER_RE.test(input)) return true;
    if (LinuxMachine.TRANSFER_RE.test(input)) return true;
    const words = LinuxCommandRegistry.commandWordsIn(input);
    if (words.includes('sleep') && this.executor.daemonsAwaitReplies()) return true;
    if (words.some(w => w === 'ps' || w === 'sshd')) return true;
    if (LinuxMachine.UNIT_JOB_RE.test(input)
      && (input.includes('/systemd/system/') || input.split(/[\s;|&'"]+/).some((word) => this.executor.serviceMgr.runsOwnPrograms(word)))) return true;
    if (words.some(w => this.executor.pathScript(w) !== null || this.executor.startsRenamedProgram(w))) return true;
    // `bash script.sh` / `./script.sh` / `run-parts DIR` at the top of the
    // line: a network command (`ssh`, `curl`, …) may be hiding inside the
    // script file's content, invisible to the string scan above — treat
    // the whole line as network-possible so it is routed through the
    // async dispatcher instead of silently taking the synchronous path.
    return input.split(/[;|&\n(`'"]+/).some((segment) => LinuxMachine.startsScriptFile(segment));
  }

  private static readonly UNIT_JOB_RE = /\bsystemctl\s[^;|&]*?(\bstart|\bstop|\brestart|\breload|--now)\b/;

  private static readonly LOOP_RE = /(^|[;&|({\s])(for|while|until)\s/;

  /**
   * `sshpass -p <pw> scp|sftp ...`: the only way scp/sftp can offer a
   * real credential (audit 03, MAJEUR §4) — routed through the async
   * network-command path because opening a genuinely authenticated
   * SshSession for the real-wire transfer needs `await`, which the
   * synchronous `execute()` pipeline `runSshTransport` normally runs
   * under cannot provide. Bare `scp`/`sftp` (no sshpass, the overwhelming
   * majority of existing usage) is untouched and stays on the sync path.
   */
  private static readonly SSHPASS_TRANSFER_RE = /^sshpass\s+-p\s+\S+\s+(scp|sftp)\b/;

  /**
   * `scp`/`sftp` en tête de ligne, sans `sshpass`. Un transfert sans mot de
   * passe est le cas ordinaire — et sur une vraie machine, s'il aboutit
   * c'est parce qu'une CLÉ l'authentifie. Ces lignes partaient jusqu'ici
   * sur le chemin synchrone, qui ne peut pas `await` l'ouverture d'une
   * vraie session : le transfert copiait donc d'un VFS à l'autre sans
   * qu'aucun octet ne traverse un câble (Phase 4 de la refonte SSH).
   * Elles passent maintenant par le dispatcher async, qui tente la vraie
   * session par clé publique avant de retomber, si elle échoue, sur le
   * comportement inchangé.
   */
  private static readonly TRANSFER_RE = /^\s*(?:sudo\s+)?(scp|sftp)\s+\S/;

  /**
   * A `bash`/`sh` file invocation (no `-c`), a direct
   * `./script`/`/path/script` execution, or `run-parts DIR` — the three
   * forms where {@link containsNetworkCommand}'s literal-token scan cannot
   * see whether a network command is hiding inside the invoked file.
   */
  private static startsScriptFile(segment: string): boolean {
    const typed = segment.trim().split(/\s+/);
    const [head = '', operand = ''] = typed[0] === 'sudo' ? sudoRunCommand(typed.slice(1)) : typed;
    if (/^\.?\//.test(head) && head !== '/') return true;
    if (['bash', 'sh', 'dash'].includes(head)) return operand !== '' && !/^-[a-zA-Z]*c$/.test(operand);
    return ['run-parts', 'source', '.'].includes(head) && operand !== '';
  }

  private hasShellConstructs(input: string): boolean {
    if (/(^|\s|;|\||&)(for|while|until|if|case|select)\s/.test(input)) return true;
    if (/(^|\s|;|\|)(do|done|then|fi|esac)(\s|$|;)/.test(input)) return true;
    if (/\{[^{}]*\.\.[^{}]*\}/.test(input)) return true;
    if (/\$\{[A-Za-z_]/.test(input)) return true;
    if (/\$[A-Za-z_]\w*/.test(input)) return true;
    if (/\$\(/.test(input)) return true;
    if (/\n/.test(input.trim())) return true;
    if (/(^|\s)wait(\s|;|$)/.test(input)) return true;
    if (/(^|\s|;|\||&)(bash|sh)(\s+-[a-zA-Z]*c\b|\s+-[a-zA-Z]*c$)/.test(input)) return true;
    if (/^\s*(timeout|env|nohup|setsid|nice)\s/.test(input)) return true;
    if (/^\s*su\s+([^\s]+\s+)?-[a-zA-Z]*c\b/.test(input)) return true;
    if (LinuxMachine.startsScriptFile(input)) return true;
    return false;
  }

  /** Advance the simulated clock — completes due background jobs/at-jobs/cron ticks. */
  advanceTime(ms: number): void {
    this.executor.advanceTime(ms);
  }

  /**
   * Execute a command string. The dispatch order mirrors the original
   * `LinuxPC.executeCommand()`:
   *
   *   1. If the line contains no network-context command, hand the whole
   *      line to the bash interpreter inside `LinuxCommandExecutor`.
   *   2. Otherwise, split on `;`, handle pipes, strip `sudo`, and
   *      dispatch the head token through the registry or the built-in
   *      network command handlers (iptables, ps, cat/rm of DHCP leases).
   */
  private daemonProgramsAtWork: Promise<unknown> | null = null;

  private runDaemonProgramInTurn<T>(task: () => Promise<T>): Promise<T> {
    const turn = this.sessionQueue.run(async () => {
      this.daemonProgramHoldsTheQueue = true;
      try {
        return await task();
      } finally {
        this.daemonProgramHoldsTheQueue = false;
      }
    });
    const settled: Promise<unknown> = turn.catch(() => undefined).then(() => {
      if (this.daemonProgramsAtWork === settled) this.daemonProgramsAtWork = null;
    });
    this.daemonProgramsAtWork = settled;
    return turn;
  }

  async executeCommand(command: string, stdin?: string): Promise<string> {
    if (this.foregroundSession === null && !this.daemonProgramHoldsTheQueue && this.daemonProgramsAtWork !== null) await this.daemonProgramsAtWork;
    if (!this.isPoweredOn) return 'Device is powered off';
    const programs = this.executor.programsWantedByLine(stdin === undefined ? command : `${command}\n${stdin}`);
    if (programs !== null) await programs;
    const names = [...LinuxMachine.hostOperandsInLine(command), ...this.executor.revocationHostsIn(command)];
    try {
      if (names.length === 0) return await this.executeCommandLine(command, stdin);
      return await this.executor.withResolvedNames(names, () => this.executeCommandLine(command, stdin));
    } finally {
      if (this.foregroundSession === null) this.executor.settlePowerChange();
    }
  }

  private static hostOperandsInLine(line: string): string[] {
    const names = new Set<string>();
    for (const segment of line.split(/\|\||&&|[|;&\n]/)) {
      let words = segment.trim().split(/\s+/).filter((word) => word !== '');
      if (words[0] === 'sudo') words = sudoRunCommand(words.slice(1));
      if (words.length === 0) continue;
      for (const name of hostOperandsOf(words[0], words.slice(1).map((word) => word.replace(/^['"]|['"]$/g, '')))) {
        if (name !== '' && IPAddress.tryParse(name) === null) names.add(name);
      }
    }
    return [...names];
  }

  private async executeCommandLine(command: string, stdin?: string): Promise<string> {
    settleOrderedDeliveries();
    this.executor._scenarioStdin = stdin;

    const trimmed = command.trim();
    if (!trimmed) return '';

    // Session-table views (`w`, `who`, `last`) override the legacy
    // user-manager output because the session table is the live truth —
    // but only for a bare invocation. `who | wc -l` etc. must still go
    // through the bash interpreter's real pipe/redirect machinery, or
    // the pipe/flag tokens after `who` get fed to who's own arg parser.
    if (this.executor.shellOutputRedirected) return this.executor.executeAsync(trimmed);

    if (!LinuxMachine.hasCompositeSyntax(trimmed) && !this.hasShellConstructs(trimmed)) {
      const sessionView = this.renderSessionView(trimmed);
      if (sessionView !== null) return sessionView;
    }

    if (!this.containsNetworkCommand(trimmed) && !LinuxMachine.LOOP_RE.test(trimmed)) {
      return this.executor.execute(trimmed);
    }

    if (LinuxMachine.hasCompositeSyntax(trimmed) || this.hasShellConstructs(trimmed)) {
      return this.executor.executeAsync(trimmed);
    }

    // Single command: strip sudo, try network dispatch.
    if (this.streamsAreSeparate) return this.executor.executeAsync(trimmed);
    const networkResult = await this.executor.runSingleCommandLine(() => this.tryNetworkCommand(trimmed));
    if (networkResult !== null) return networkResult;

    // Otherwise, fall through to the bash interpreter (async: the line
    // may still reference a network command in argument position).
    return this.executor.executeAsync(trimmed);
  }

  /**
   * True when the line uses shell composition — pipes, sequencing,
   * logicals, redirections, substitution — that must run through the
   * interpreter (with the async network bridge) rather than the
   * single-command network fast path. Quote-aware: separators inside
   * single/double quotes don't count; `$(` and backticks stay active
   * inside double quotes, exactly like bash.
   */
  private static hasCompositeSyntax(input: string): boolean {
    let quote: '"' | "'" | null = null;
    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (quote === "'") {
        if (ch === "'") quote = null;
        continue;
      }
      if (ch === '`') return true;
      if (ch === '$' && input[i + 1] === '(') return true;
      if (quote === '"') {
        if (ch === '"') quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '|' || ch === ';' || ch === '&' || ch === '<' || ch === '>' || ch === '\n') {
        return true;
      }
    }
    return false;
  }

  /**
   * Try to handle a command as a network-aware command. Returns null if
   * the command should be delegated to the bash interpreter.
   */
  /**
   * Split a command line on a top-level separator, ignoring occurrences
   * inside single or double quotes so that `sh -c "a; b | c"` is treated
   * as one command rather than being torn apart by the shell router.
   */
  private static splitLogical(input: string): Array<{ cmd: string; op: 'first' | '&&' | '||' }> {
    const segments: Array<{ cmd: string; op: 'first' | '&&' | '||' }> = [];
    let buf = '';
    let quote: '"' | "'" | null = null;
    let currentOp: 'first' | '&&' | '||' = 'first';
    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (quote) {
        if (ch === quote) quote = null;
        buf += ch;
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; buf += ch; continue; }
      if (ch === '&' && input[i + 1] === '&') {
        segments.push({ cmd: buf, op: currentOp });
        currentOp = '&&'; buf = ''; i++; continue;
      }
      if (ch === '|' && input[i + 1] === '|') {
        segments.push({ cmd: buf, op: currentOp });
        currentOp = '||'; buf = ''; i++; continue;
      }
      buf += ch;
    }
    segments.push({ cmd: buf, op: currentOp });
    return segments;
  }

  private isFailureOutput(output: string, cmd: string): boolean {
    if (!output) return false;
    const head = cmd.split(/\s+/)[0];
    if (head === 'ping' || head === 'ping6') {
      if (/100% packet loss/.test(output)) return true;
      if (/Name or service not known|Temporary failure in name resolution|unknown host|Permission denied|invalid argument/i.test(output)) return true;
      return false;
    }
    if (head === 'traceroute' || head === 'traceroute6') {
      if (/unknown host|invalid argument|Permission denied/i.test(output)) return true;
      return false;
    }
    return false;
  }

  /**
   * Shared `sudo` elevation + declarative privilege gate used by every
   * dispatch path in `tryNetworkCommand` that bypasses
   * `LinuxCommandExecutor.dispatch()` (whose own privilege check at
   * `commandPrivileges.check()` only runs for commands that fall through
   * to the bash interpreter).
   */
  sudoRefusalInSession(argv: readonly string[], session: LinuxShellSession): string | null {
    return this.sessionSwap.withinSync(
      session, () => {
        const admission = this.executor.admitSudo(argv[0], argv.slice(1), 'root', null);
        admission.close();
        return admission.refusal?.stderr.replace(/\n$/, '') ?? null;
      }, { capture: false });
  }

  tcpdumpDepsInSession(session: LinuxShellSession, asRoot: boolean): TcpdumpDeps {
    return this.sessionSwap.withinSync(
      session, () => this.buildTcpdumpDeps(asRoot ? 'root' : undefined), { capture: false });
  }

  tracerouteHostInSession(session: LinuxShellSession, asRoot: boolean): TracerouteHost {
    return this.sessionSwap.withinSync(
      session, () => this.tracerouteHost(asRoot ? 'root' : session.user), { capture: false });
  }

  private async withSudoAndPrivilegeGate(
    firstCmd: string,
    args: string[],
    isSudo: boolean,
    privilege: PrivilegeRequirement | undefined,
    run: () => Promise<string> | string,
  ): Promise<string> {
    const userMgr = this.executor.userMgr;
    let closeSudo = (): void => undefined;
    if (isSudo) {
      const admission = this.executor.admitSudo(firstCmd, args, 'root', null);
      if (admission.refusal !== null) return admission.refusal.stderr.replace(/\n$/, '');
      closeSudo = admission.close;
    }
    const shellsBefore = this.executor.openShells;
    const savedUser = isSudo
      ? { user: userMgr.currentUser, uid: userMgr.currentUid, gid: userMgr.currentGid }
      : null;
    if (savedUser) {
      userMgr.currentUser = 'root';
      userMgr.currentUid = 0;
      userMgr.currentGid = 0;
    }
    try {
      const actor = {
        uid: userMgr.currentUid,
        user: userMgr.currentUser,
        groups: userMgr.processGroups().map((g) => g.name),
      };
      const denial = privilege
        ? evaluatePrivilegeRequirement(privilege, firstCmd, args, actor)
        : this.executor.commandPrivileges.check(firstCmd, args, actor);
      if (denial) return denial.output;
      return await run();
    } finally {
      if (savedUser) this.executor.returnToCaller(savedUser, shellsBefore, closeSudo);
      else closeSudo();
    }
  }

  private async tryNetworkCommand(input: string): Promise<string | null> {
    const isSudo = input.startsWith('sudo ');
    const noSudo = isSudo ? input.slice(5).trim() : input;
    const firstCmd = noSudo.split(/[\s|;&]/)[0];
    if (firstCmd) this.executor.setCommandHead(firstCmd);

    // 1. Commands registered in the LinuxCommandRegistry
    const cmd = this.executor.pathScript(firstCmd) === null ? this.commands.get(firstCmd) : undefined;
    if (cmd && cmd.needsNetworkContext) {
      const tokenized = LinuxMachine.tokenizeArgsDetailed(noSudo);
      if (tokenized.unterminatedQuote) {
        return `${this.executor.shellName()}: syntax error: unexpected end of file (unterminated quote)`;
      }
      const cmdArgs = tokenized.tokens.slice(1);
      // --help flag: return auto-generated help instead of running.
      if (!cmd.ownsHelpOption && cmdArgs.includes('--help')) {
        return renderHelp(cmd);
      }

      // A registry command bypasses LinuxCommandExecutor's dispatch(), so
      // the declarative privilege gate (and `sudo` elevation) that gate
      // applies there must be re-applied here explicitly. Likewise `$?`:
      // dispatch() would have set it from the command's real exit code,
      // so a status-aware command sets it here too instead of leaving
      // whatever the previous command left behind (bare run() commands
      // have no exit code to report and implicitly succeed, as before).
      // A plain terminal view shows stdout and stderr together (no
      // redirect has separated them here), matching what `run()` alone
      // already did for commands — like tcpdump — whose stderr carries
      // real content (its capture summary) that `runWithStatus`'s status
      // field otherwise leaves stranded off `output`.
      // The third path a registry command can leave by — the
      // single-command one. All three ask the same question, otherwise
      // `rm /usr/bin/curl` would only affect some ways of typing it.
      const vanished = this.executor.launchFromShell(isSudo ? 'sudo' : firstCmd);
      if (vanished !== null) {
        this.executor.lastExitCode = 127;
        return vanished;
      }
      const unavailable = this.registryDependencyFailure(cmd, firstCmd, this.executor.shellName());
      if (unavailable) {
        this.executor.lastExitCode = unavailable.exitCode;
        return unavailable.output;
      }
      const settle = async (start: () => Promise<ForegroundResult>): Promise<string> => {
        const result = cmd.foregroundClient === true
          ? await this.executor.runForegroundCommand([firstCmd, ...cmdArgs], start)
          : await start();
        this.executor.lastExitCode = result.exitCode;
        const text = shownOnTerminal(result);
        return cmd.runWithStatusSync === undefined ? text.replace(/\n$/, '') : text;
      };
      return this.withSudoAndPrivilegeGate(
        firstCmd, cmdArgs, isSudo, cmd.privilege,
        async () => {
          const optionRefusal = refuseUnknownGnuOption(firstCmd, cmdArgs);
          if (optionRefusal) {
            this.executor.lastExitCode = optionRefusal.exitCode;
            return optionRefusal.output;
          }
          const audited = <T,>(start: () => T): T => this.executor.asAuditedProgram([firstCmd, ...cmdArgs], start);
          if (cmd.runWithStatus) return settle(() => audited(() => cmd.runWithStatus!(this.buildCommandContext(false, firstCmd), cmdArgs)));
          if (cmd.runWithStatusSync) return settle(async () => audited(() => cmd.runWithStatusSync!(this.buildCommandContext(false, firstCmd), cmdArgs)));
          return settle(async () => ({ output: await audited(() => cmd.run(this.buildCommandContext(false, firstCmd), cmdArgs)), exitCode: 0 }));
        },
      );
    }

    // 2. Commands that need special handling outside the registry
    switch (firstCmd) {
      case 'cat': {
        const parts = noSudo.split(/\s+/);
        const path = parts[1];
        if (!path) return null;
        const lease = readDhcpLeaseFile(this.net, path);
        if (lease !== null) return lease;
        return null;
      }
      case 'rm': {
        if (noSudo.includes('/var/lib/dhcp/dhclient')) return '';
        return null;
      }
      case 'sshpass': {
        const match = LinuxMachine.SSHPASS_TRANSFER_RE.exec(noSudo);
        if (!match) return null;
        const tokenized = LinuxMachine.tokenizeArgsDetailed(noSudo);
        if (tokenized.unterminatedQuote) {
          return `${this.executor.shellName()}: syntax error: unexpected end of file (unterminated quote)`;
        }
        // tokens: sshpass -p <pw> scp|sftp <...args>
        const password = tokenized.tokens[2];
        const wrappedCmd = match[1] as 'scp' | 'sftp';
        const wrappedArgs = tokenized.tokens.slice(4);
        const result = await this.executor.runSshTransportAsync(wrappedCmd, wrappedArgs, password);
        this.executor.lastExitCode = result.exitCode;
        return result.output;
      }
      case 'scp':
      case 'sftp': {
        // Sans mot de passe offert : `runSshTransportAsync` tente la vraie
        // session par clé, puis retombe sur la résolution directe si elle
        // n'aboutit pas — c'est ce repli qui garde intacts les scénarios
        // qui n'ont jamais posé de clé.
        const tokenized = LinuxMachine.tokenizeArgsDetailed(noSudo);
        if (tokenized.unterminatedQuote) {
          return `${this.executor.shellName()}: syntax error: unexpected end of file (unterminated quote)`;
        }
        const result = await this.executor.runSshTransportAsync(
          firstCmd as 'scp' | 'sftp', tokenized.tokens.slice(1), '');
        this.executor.lastExitCode = result.exitCode;
        return result.output;
      }
      default: return null;
    }
  }

  /**
   * Run the first segment of a pipeline through the network dispatcher,
   * then hand the remaining segments to the bash interpreter via a
   * synthetic `printf <stdin> | <rest>` pipeline.
   */
  private async executePipedCommand(line: string): Promise<string> {
    const firstPipe = line.search(/\|(?!\|)/);
    const head = line.slice(0, firstPipe).trim();
    const tail = line.slice(firstPipe + 1).trim();

    const headResult = await this.tryNetworkCommand(head);
    if (headResult === null) {
      return this.executor.execute(line);
    }

    const escaped = headResult.replace(/'/g, "'\\''");
    return this.executor.execute(`printf '%s' '${escaped}' | ${tail}`);
  }

  /**
   * Quote-aware argument tokenizer. Handles double and single quotes so
   * that e.g. `--comment "Allow SSH"` stays as a single token, and an
   * explicit empty quote (`""`) still yields an empty-string argument
   * rather than being dropped.
   */
  private static tokenizeArgs(input: string): string[] {
    return LinuxMachine.tokenizeArgsDetailed(input).tokens;
  }

  /** Same as {@link tokenizeArgs}, plus whether a quote was left unclosed. */
  private static tokenizeArgsDetailed(input: string): { tokens: string[]; unterminatedQuote: boolean } {
    const split = splitShellWords(input);
    return { tokens: split.words, unterminatedQuote: split.unterminatedQuote };
  }

  // ─── Hostname resolution (shared between buildNetKernel & commands) ─

  /**
   * La résolution synchrone dont un service a besoin pour répondre dans
   * le même tour que la requête (§P6 : le mandataire de nginx).
   *
   * Elle passe par le NSS de la machine — donc `/etc/hosts` puis le
   * résolveur — plutôt que par une table à part : un service qui ne
   * résoudrait pas comme `ping` sur la même machine serait un piège.
   */
  private resolveHostnameSyncForServices(name: string): string | null {
    try { return new IPAddress(name).toString(); } catch { /* pas une adresse littérale */ }
    const r = this.executor.nss.lookup<NssHostEntry[]>('hosts', s => s.gethostbyname?.(name, 2));
    if (r.status === 'SUCCESS' && r.entry) {
      for (const h of r.entry) {
        if (h.addressFamily !== 2) continue;
        try { return new IPAddress(h.address).toString(); } catch { continue; }
      }
    }
    return null;
  }

  sshAgentPort(): AgentPort {
    return this.executor.agentPort();
  }

  bindForwardedAgent(user: string, agent: AgentPort): { readonly path: string; release(): void } {
    return this.executor.bindForwardedAgent(user, agent);
  }

  private readonly temporaryLookupFailures = new Set<string>();

  private rememberLookup(name: string, status: NssStatus): void {
    if (status === 'TRYAGAIN' && name !== '') this.temporaryLookupFailures.add(name);
    else this.temporaryLookupFailures.delete(name);
  }

  lookupFailure(name: string): string {
    return lookupFailureText(this.temporaryLookupFailures.has(name) ? 'TRYAGAIN' : 'NOTFOUND');
  }

  resolveHostname(name: string): Promise<IPAddress | null> {
    return this.resolveHostnameOverWire(name);
  }

  hostNameOfAddress(address: string): string | null {
    return reverseNameOf(this.executor.nss, address);
  }

  resolveHostnameSync(name: string): IPAddress | null {
    try { return new IPAddress(name); } catch { /* not a literal address */ }
    const resolved = this.executor.resolvedHost(name);
    if (resolved !== null) return new IPAddress(resolved);
    for (const address of this.nssHostAddressesSync(name, 2)) {
      try { return new IPAddress(address); } catch { continue; }
    }
    return null;
  }

  private async resolveHostnameOverWire(name: string): Promise<IPAddress | null> {
    try { return new IPAddress(name); } catch { void 0; }

    const r = await this.executor.nss.lookupAsync<NssHostEntry[]>(
      'hosts', s => s.gethostbynameAsync?.(name, 2) ?? s.gethostbyname?.(name, 2),
    );
    this.rememberLookup(name, r.status);
    if (r.status === 'SUCCESS' && r.entry) {
      for (const h of r.entry) {
        if (h.addressFamily !== 2) continue;
        try { return new IPAddress(h.address); } catch { void 0; }
      }
    }
    return null;
  }

  /** IPv6 counterpart of `resolveHostnameOverWire` — `ping6`/`ping -6`
   *  previously only accepted literal addresses, so `/etc/hosts` entries
   *  like `::1 localhost ip6-localhost` never resolved. */
  private async resolveHostname6OverWire(name: string): Promise<IPv6Address | null> {
    try { return new IPv6Address(name); } catch { void 0; }

    const r = await this.executor.nss.lookupAsync<NssHostEntry[]>(
      'hosts', s => s.gethostbynameAsync?.(name, 10) ?? s.gethostbyname?.(name, 10),
    );
    this.rememberLookup(name, r.status);
    if (r.status === 'SUCCESS' && r.entry) {
      for (const h of r.entry) {
        if (h.addressFamily !== 10) continue;
        try { return new IPv6Address(h.address); } catch { void 0; }
      }
    }
    return null;
  }

  protected override async resolveHost6ForCommand(targetStr: string): Promise<IPv6Address | null> {
    return this.resolveHostname6OverWire(targetStr);
  }

  // ─── LinuxNetKernel façade (closes over EndHost protected members) ──

  private getIfIndex(name: string): number {
    // `lo` porte l'index 1 sur toute machine Linux, et n'occupe donc pas
    // un rang dans la numerotation des autres : sans l'exclure, `eth0`
    // aurait recu l'index 3 la ou un vrai systeme lui donne 2.
    if (name === 'lo') return 1;
    if (!this.ifIndexMap) {
      this.ifIndexMap = new Map();
      for (const portName of this.ports.keys()) {
        if (portName === 'lo') continue;
        this.ifIndexMap.set(portName, this.nextIfIndex++);
      }
    }
    let idx = this.ifIndexMap.get(name);
    if (idx === undefined) {
      idx = this.nextIfIndex++;
      this.ifIndexMap.set(name, idx);
    }
    return idx;
  }

  private buildNetKernel(): LinuxNetKernel {
    return {
      getPorts: (): ReadonlyMap<string, Port> => {
        return this.ports;
      },
      getIfIndex: (name: string): number => {
        return this.getIfIndex(name);
      },
      buildTcpdumpDeps: (): TcpdumpDeps => {
        return this.buildTcpdumpDeps();
      },
      buildTcpreplayDeps: (stdin?: string): TcpreplayDeps => {
        return this.buildTcpreplayDeps(stdin);
      },
      configureInterface: (name: string, ip: IPAddress, mask: SubnetMask): boolean => {
        return this.configureInterface(name, ip, mask);
      },
      configureIPv6Interface: (name: string, address: IPv6Address, prefixLength: number): boolean => {
        return this.configureIPv6Interface(name, address, prefixLength);
      },
      removeIPv6Interface: (name: string, address: IPv6Address): boolean => {
        return this.removeIPv6Interface(name, address);
      },
      setDefaultGateway6: (gateway: IPv6Address): void => {
        this.setDefaultGateway6(gateway);
      },
      addIPv6StaticRoute: (
        prefix: IPv6Address, prefixLength: number,
        nextHop: IPv6Address | null, iface: string, metric?: number,
      ): void => {
        this.addIPv6StaticRoute(prefix, prefixLength, nextHop, iface, metric);
      },
      removeIPv6StaticRoute: (
        prefix: IPv6Address, prefixLength: number, nextHop?: IPv6Address | null,
      ): boolean => this.removeIPv6StaticRoute(prefix, prefixLength, nextHop),
      clearInterfaceIP: (name: string): void => {
        const port = this.ports.get(name);
        if (!port) return;
        const ip = port.getIPAddress();
        const cidr = port.getSubnetMask()?.toCIDR() ?? 0;
        port.clearIP();
        if (ip) this.getBus().publish({ topic: 'host.address.changed', payload: { ...this.hostRef(), iface: name, ip: ip.toString(), cidr, added: false } });
      },
      addSecondaryInterfaceIP: (name: string, ip: IPAddress, mask: SubnetMask): void => {
        this.addSecondaryInterfaceIP(name, ip, mask);
      },
      removeSecondaryInterfaceIP: (name: string, ip: IPAddress): void => {
        this.removeSecondaryInterfaceIP(name, ip);
      },
      setInterfaceAdmin: (name: string, enabled: boolean): void => this.setAdminState(name, enabled),
      announceInterfaceAddresses: (name: string): void => this.announceInterfaceAddresses(name),
      isDHCPConfigured: (name: string): boolean => {
        return this.isDHCPConfigured(name);
      },
      dhcpLeaseRemainingSec: (name: string): number | null => this.dhcpLeaseRemainingSec(name),
      getRoutingTable: (): HostRouteEntry[] => {
        return this.getRoutingTable();
      },
      getIPv6RoutingTable: () => {
        return this.getIPv6RoutingTable();
      },
      addStaticRoute: (network: IPAddress, mask: SubnetMask, gw: IPAddress, metric?: number): boolean => {
        return this.addStaticRoute(network, mask, gw, metric ?? 100);
      },
      addDeviceRoute: (network: IPAddress, mask: SubnetMask, iface: string, metric?: number): boolean => {
        return this.addDeviceRoute(network, mask, iface, metric ?? 0);
      },
      removeRoute: (
        network: IPAddress,
        mask: SubnetMask,
        filter?: RouteRemovalFilter,
      ): boolean => {
        return this.removeRoute(network, mask, filter);
      },
      gatewayReachable: (gw: IPAddress, iface?: string): boolean => this.gatewayReachable(gw, iface),
      setDefaultGateway: (gw: IPAddress): void => {
        this.setDefaultGateway(gw);
      },
      getDefaultGateway: (): IPAddress | null => {
        return this.getDefaultGateway();
      },
      clearDefaultGateway: (): void => {
        this.clearDefaultGateway();
      },
      addDefaultRouteEntry: (gw: IPAddress, metric: number, mode: 'add' | 'append' | 'replace'): boolean =>
        this.addDefaultRouteEntry(gw, metric, mode),
      removeDefaultRouteEntry: (filter: RouteRemovalFilter): boolean =>
        this.removeDefaultRouteEntry(filter),
      getRoutingTableFor: (tableId: number): HostRouteEntry[] => {
        return this.getRoutingTableFor(tableId);
      },
      addStaticRouteToTable: (tableId: number, network: IPAddress, mask: SubnetMask, gw: IPAddress, metric?: number): boolean => {
        return this.addStaticRouteToTable(tableId, network, mask, gw, metric ?? 100);
      },
      stampRoute: (tableId, network, mask, attributes) => { this.stampRoute(tableId, network, mask, attributes); },
      addDeviceRouteToTable: (tableId: number, network: IPAddress, mask: SubnetMask, iface: string, metric?: number): boolean => {
        return this.addDeviceRouteToTable(tableId, network, mask, iface, metric ?? 0);
      },
      removeRouteFromTable: (
        tableId: number,
        network: IPAddress,
        mask: SubnetMask,
        filter?: RouteRemovalFilter,
      ): boolean => {
        return this.removeRouteFromTable(tableId, network, mask, filter);
      },
      addPolicyRule: (rule): void => {
        this.addPolicyRule(rule);
      },
      removePolicyRule: (priority: number): boolean => {
        return this.removePolicyRule(priority);
      },
      getPolicyRules: (): HostPolicyRule[] => {
        return this.getPolicyRules();
      },
      resolveRouteFromTable: (
        targetIP: IPAddress, fromIP: IPAddress | null,
      ): { iface: string; nextHopIP: IPAddress; table: number } | null => {
        return this.resolveRouteFromTable(targetIP, fromIP);
      },
      getArpTable: (): ReadonlyMap<string, ARPEntry> => {
        return this.arpTable;
      },
      getNeighborCache: () => this.getNeighborCache(),
      addStaticARP: (ip: IPAddress, mac: MACAddress, iface: string): void => {
        this.addStaticARP(ip, mac, iface);
      },
      deleteARP: (ip: IPAddress): boolean => {
        return this.deleteARP(ip);
      },
      clearARPTable: (): void => {
        this.clearARPTable();
      },
      openArpSocket: (iface, receive) => this.openArpSocket(iface, receive),
      hasRoute: (target: IPAddress): boolean => {
        return this.hasRouteOrLocal(target);
      },
      getScheduler: () => this.getScheduler(),
      pingSequence: (
        target: IPAddress,
        count: number,
        timeoutMs = 2000,
        ttl?: number,
        opts?: EchoOptions,
      ): Promise<PingResult[]> => {
        return this.executePingSequence(target, count, timeoutMs, ttl, opts);
      },
      echoRouteFor: (target: IPAddress, socket: TraceSocketOptions): EchoRoute | null =>
        this.echoRouteFor(target, socket),
      allocateEchoIdent: (): number => this.allocateEchoIdent(),
      isBroadcastDestination: (target: IPAddress): boolean => this.isBroadcastDestination(target),
      canReach6: (target: IPv6Address): boolean => this.canReach6(target),
      destinationSelectionPort: () => this.destinationSelectionPort(),
      destinationPolicy: () => this.destinationPolicy(),
      tcpProbe: (target: string, port: number): boolean => {
        if (target.includes(':')) return this.tcpProbeSyncIPv6(target, port);
        return this.tcpProbeSync(new IPAddress(target), port);
      },
      grabServiceBanner: (target: string, port: number): string | null =>
        this.getTcpStack().grabGreeting(target, port),
      probeService: (target: string, port: number, payload: string): string | null =>
        this.getTcpStack().probeService(target, port, payload),
      tcpConnectOutcome: (
        target: string, port: number, sourcePort?: PortNumber, sourceIP?: IPAddress,
      ): TcpWireOutcome => {
        if (target.includes(':')) return this.tcpConnectOutcome6(new IPv6Address(target), port, sourcePort);
        return this.tcpConnectOutcome(new IPAddress(target), port, sourcePort, sourceIP);
      },
      udpConnect: (target, port, options) => this.udpConnect(target, port, options),
      routeException: (target) => this.routeException(target),
      udpErrorProbe: (target, options) => this.udpErrorProbe(target, options),
      udpErrorProbe6: (target, options) => this.udpErrorProbe6(target, options),
      flushRouteExceptions: () => this.flushRouteExceptions(),
      udpListen: (port, processName, owner, onDatagram, address) => this.udpListen(port, processName, owner, onDatagram, address),
      tcpExchange: (target, port, payload, options) => this.tcpExchange(target, port, payload, options),
      tcpOpen: (target, port, options) => this.tcpOpen(target, port, options),
      ping6Sequence: (
        target: IPv6Address,
        count: number,
        timeoutMs = 2000,
        opts?: Echo6Options,
      ): Promise<PingResult[]> => {
        return this.executePing6Sequence(target, count, timeoutMs, opts);
      },
      traceroute: async (
        target: IPAddress, maxHops?: number, probesPerHop?: number, firstTtl?: number,
        timeoutMs?: number, method?: TraceProbeMethod, socket?: TraceSocketOptions,
        hooks?: { onHop?: (hop: TracerouteHop) => void; shouldStop?: () => boolean; compressedWaitMs?: number },
      ): Promise<TracerouteHop[]> => {
        const hops = await this.executeTraceroute(
          target, maxHops, timeoutMs ?? 2000, probesPerHop, firstTtl, hooks, method, socket);
        return hops as TracerouteHop[];
      },
      traceroute6: async (
        target: IPv6Address, maxHops?: number, probesPerHop?: number, firstTtl?: number,
        timeoutMs?: number, method?: TraceProbeMethod, socket?: TraceSocketOptions,
        hooks?: { onHop?: (hop: TracerouteHop) => void; shouldStop?: () => boolean; compressedWaitMs?: number },
      ): Promise<TracerouteHop[]> => {
        const hops = await this.executeTraceroute6(
          target, maxHops, timeoutMs ?? 2000, probesPerHop, firstTtl, hooks, method, socket);
        return hops as TracerouteHop[];
      },
      canTraceTo: (target: IPAddress, socket: TraceSocketOptions): boolean => this.canTraceTo(target, socket),
      canTraceTo6: (target: IPv6Address, socket: TraceSocketOptions): boolean => this.canTraceTo6(target, socket),
      isLocalAddress: (ip: IPAddress): boolean => this.isLocalAddress(ip),
      mayBindAddress: (ip: IPAddress): boolean => this.mayBindAddress(ip),
      isLocalAddress6: (ip: IPv6Address): boolean => this.isLocalAddress6(ip),
      sendUdpProbe: (
        target: IPAddress, destinationPort: number, sourcePort: number,
        options: {
          ttl?: number; badChecksum?: boolean; sourceIp?: IPAddress; payload?: Uint8Array;
        } = {},
      ): boolean => {
        const { payload, ...emission } = options;
        return this.sendUdpDatagram(
          target, destinationPort, sourcePort, payload ?? null,
          payload?.length ?? 0, emission);
      },
      sendCraftedIcmpEcho: (
        target: IPAddress,
        options?: { sourceIp?: IPAddress; ttl?: number; dataSize?: number },
      ): boolean => this.sendCraftedIcmpEcho(target, options ?? {}),
      sendCraftedIcmpTimestamp: (
        target: IPAddress,
        options?: { sourceIp?: IPAddress; ttl?: number },
      ): boolean => this.sendCraftedIcmpTimestamp(target, options ?? {}),
      sendRawIpPacket: (
        target: IPAddress, protocol: number,
        options: RawIpOptions = {},
      ): boolean => {
        const bytes = Math.max(0, options.dataSize ?? 0);
        const echo = options.icmpEcho;
        return this.sendIpv4Packet({
          destination: target,
          protocol,
          payload: echo === undefined || (options.fragmentOffset ?? 0) !== 0
            ? (bytes > 0 ? new Uint8Array(bytes) : null)
            : { type: 'icmp', icmpType: 'echo-request', code: 0, id: echo.id, sequence: echo.sequence, dataSize: bytes },
          payloadBytes: echo === undefined || (options.fragmentOffset ?? 0) !== 0 ? bytes : 8 + bytes,
          ...(options.identification === undefined ? {} : { identification: options.identification }),
          ...(options.flags === undefined ? {} : { flags: options.flags }),
          ...(options.fragmentOffset === undefined ? {} : { fragmentOffset: options.fragmentOffset }),
          ...(options.sourceIp === undefined ? {} : { source: options.sourceIp }),
          ...(options.ttl === undefined ? {} : { ttl: options.ttl }),
        });
      },
      openSnmpSession: (processName: string): SnmpClientSession | null => SnmpClientSession.open(this.snmpClientHost(), processName),
      getResolvedService: () => this.getResolvedService(),
      publishResolvedState: () => this.publishResolvedState(),
      declareResolverLink: (iface, declaration) => this.declareResolverLink(iface, declaration),
      revertResolverLink: (iface) => this.revertResolverLink(iface),
      syncLinkLocalResponders: () => this.syncLinkLocalResponders(),
      networkdLinks: () => this.networkdLinks(),
      publishNetworkdState: () => this.publishNetworkdState(),
      netdevOf: (name) => this.netdevOf(name),
      masterOf: (name) => this.bondOwning(name),
      getMdnsAgent: () => this.getMdnsAgent(),
      getLldpNeighbors: (iface?: string) => this.getLldpNeighbors(iface),
      getLldpAgent: () => this.getLldpAgent(),
      getDhcpClient: (): DHCPClient => {
        return this.dhcpClient;
      },
      autoDiscoverDHCPServers: (): void => {
        this.autoDiscoverDHCPServers();
      },
      requestDhcpv6Lease: (iface: string, verbose?: boolean): string => {
        return this.requestDhcpv6Lease(iface, verbose);
      },
      requestDhcpv6Information: (iface: string, verbose?: boolean): string => {
        return this.requestDhcpv6Information(iface, verbose);
      },
      setIpForward: (enabled: boolean): void => {
        this.setIpForwarding(enabled);
      },
      isIpForwardEnabled: (): boolean => {
        return this.ipForwardEnabled;
      },
      extractPorts: (pkt: IPv4Packet): { srcPort?: number; dstPort?: number } => {
        return this.extractPorts(pkt);
      },
      resolveHostname: (name: string): Promise<IPAddress | null> => {
        return this.resolveHostnameOverWire(name);
      },
      resolveHostname6: (name: string): Promise<IPv6Address | null> => {
        return this.resolveHostname6OverWire(name);
      },
      // Repli synchrone : ne voit ni DNSSEC ni DoT, faute de pouvoir
      // attendre. Les appelants qui peuvent attendre prennent
      // `resolveHostname`.
      lookupFailure: (name: string): string => this.lookupFailure(name),
      resolveHostnameSync: (name: string): IPAddress | null => this.resolveHostnameSync(name),
      resolveHostname6Sync: (name: string): IPv6Address | null => {
        for (const address of this.nssHostAddressesSync(name, 10)) {
          try { return new IPv6Address(address); } catch { continue; }
        }
        return null;
      },
      getTcpStack: (): TcpStack => {
        return this.getTcpStack();
      },
      queryDns: async (
        serverIP: string, name: string, qtype: string,
        timeoutMs?: number, options?: DnsQueryOptions,
      ) => {
        const server = parseDnsServerLiteral(serverIP);
        if (!server) return null;
        return this.queryDnsServer(server, name, qtype, timeoutMs, options);
      },
      readFile: (path: string): string | null => {
        return this.executor.readFile(path);
      },
    };
  }

  // ─── Firewall / NAT overrides (single source of truth via iptables) ─

  protected override neighbourProbing(): boolean {
    return true;
  }

  protected override arpSolicitPolicy(): { readonly attempts: number; readonly spacingMs: number } {
    return { attempts: ARP_MCAST_SOLICIT, spacingMs: ARP_RETRANS_TIME_MS };
  }

  protected override firewallFilter(
    portName: string,
    ipPkt: IPv4Packet,
    direction: 'in' | 'out' | 'forward',
    outPortName?: string,
    arrival?: ArrivalMacHeader,
  ): 'accept' | 'drop' | 'reject' {
    return this.runFilterTable(this.executor.iptables, {
      direction, iface: portName, outIface: outPortName, ...this.packetFacts(ipPkt), mark: this.egressMark,
      ...(direction === 'out' ? this.socketOwnerFacts(ipPkt.payload) : {}),
      ...this.policyPathFacts(ipPkt, direction === 'in' ? null : outPortName ?? portName, arrival),
      ...(arrival === undefined ? {} : { macAddress: arrival.source.toString(), destinationMac: arrival.destination.toString() }),
    }, ipPkt);
  }

  protected override firewallFilter6(
    portName: string,
    ipv6Pkt: import('../core/types').IPv6Packet,
    direction: 'in' | 'out' | 'forward',
    outPortName?: string,
    arrival?: ArrivalMacHeader,
  ): 'accept' | 'drop' | 'reject' {
    return this.runFilterTable(this.executor.ip6tables, {
      direction, iface: portName, outIface: outPortName, ...this.packetFacts6(ipv6Pkt),
      ...(direction === 'out' ? this.socketOwnerFacts(ipv6Pkt.payload) : {}),
      ...(arrival === undefined ? {} : { macAddress: arrival.source.toString(), destinationMac: arrival.destination.toString() }),
    }, ipv6Pkt);
  }

  private socketOwnerFacts(payload: unknown): Pick<PacketFacts, 'socketOwner'> {
    return { socketOwner: () => this.senderOf(payload) };
  }

  private senderOf(payload: unknown): PacketOwner | null {
    const sent = payload as { type?: string; icmpType?: string; sourcePort?: number; flags?: { rst?: boolean } } | undefined;
    if (sent?.type === 'icmp' || sent?.type === 'icmpv6') return sent.icmpType === 'echo-request' ? this.executor.commandCredentials() : null;
    if (sent?.type === 'tcp' && sent.flags?.rst === true) return null;
    const protocol = sent?.type === 'tcp' ? 'tcp' : 'udp';
    const entry = sent?.sourcePort === undefined ? undefined : this.socketTable.findByLocalPort(sent.sourcePort, protocol);
    const pid = entry === undefined ? undefined : ownerPidOf(entry, this.executor.processMgr);
    const process = pid === undefined ? undefined : this.executor.processMgr.get(pid);
    if (process === undefined) return this.executor.commandCredentials();
    return { uid: entry?.uid ?? process.uid, gid: process.gid, supplementaryGids: this.executor.userMgr.getUserGroups(process.user).map((group) => group.gid) };
  }

  private packetFacts(ipPkt: IPv4Packet): PacketFacts {
    const ports = this.extractPorts(ipPkt);
    const icmp = ipPkt.payload as { type?: string; icmpType?: ICMPType; id?: number; code?: number } | undefined;
    return {
      protocol: ipPkt.protocol,
      srcIP: ipPkt.sourceIP.toString(),
      dstIP: ipPkt.destinationIP.toString(),
      srcPort: ports.srcPort,
      dstPort: ports.dstPort,
      icmpType: icmp?.type === 'icmp' && icmp.icmpType !== undefined
        ? icmpTypeNumber(icmp.icmpType) : undefined,
      icmpCode: icmp?.type === 'icmp' ? icmp.code : undefined,
      icmpId: icmp?.type === 'icmp' ? icmp.id : undefined,
      fragmentOffset: ipPkt.fragmentOffset,
      ipPacketBytes: ipPkt.totalLength,
      ttl: ipPkt.ttl,
      tos: ipPkt.tos,
      addressTypeOf: (ip: string) => this.addressType(ip),
      related: this.quotedTuple(ipPkt),
      ...this.tcpFacts(ipPkt.payload),
    };
  }

  private addressType(ip: string): string {
    const octets = ip.split('.').map(Number);
    if (ip === '0.0.0.0') return 'UNSPEC';
    if (octets[0] === 127 || this.getPorts().some((port) => port.getIPAddress()?.toString() === ip)) return 'LOCAL';
    if (ip === '255.255.255.255') return 'BROADCAST';
    if (isMulticastIpv4(ip)) return 'MULTICAST';
    const directed = this.getPorts().some((port) => {
      const address = port.getIPAddress();
      const mask = port.getSubnetMask();
      if (!address || !mask) return false;
      const own = address.toString().split('.').map(Number);
      const bits = mask.toString().split('.').map(Number);
      return octets.every((octet, i) => octet === ((own[i] & bits[i]) | (~bits[i] & 255)));
    });
    return directed ? 'BROADCAST' : 'UNICAST';
  }

  private quotedTuple(ipPkt: IPv4Packet): ConnectionTuple | undefined {
    if (!isICMPErrorMessage(ipPkt)) return undefined;
    const quoted = (ipPkt.payload as ICMPPacket).originalPacket;
    return quoted === undefined ? undefined : connectionTupleOf(this.packetFacts(quoted));
  }

  private quotedTuple6(ipv6Pkt: IPv6Packet): ConnectionTuple | undefined {
    if (!isICMPv6ErrorMessage(ipv6Pkt)) return undefined;
    const quoted = (ipv6Pkt.payload as ICMPv6Packet).invokingPacket;
    return quoted === undefined ? undefined : connectionTupleOf(this.packetFacts6(quoted));
  }

  private packetFacts6(ipv6Pkt: import('../core/types').IPv6Packet): PacketFacts {
    const transport = ipv6Pkt.payload as {
      sourcePort?: number; destinationPort?: number;
      type?: string; icmpType?: ICMPv6Type; id?: number; code?: number;
    } | undefined;
    return {
      protocol: ipv6Pkt.nextHeader,
      srcIP: ipv6Pkt.sourceIP.toString(),
      dstIP: ipv6Pkt.destinationIP.toString(),
      srcPort: transport?.sourcePort ?? 0,
      dstPort: transport?.destinationPort ?? 0,
      icmpType: transport?.type === 'icmpv6' && transport.icmpType !== undefined
        ? icmpv6TypeNumber(transport.icmpType) : undefined,
      icmpCode: transport?.type === 'icmpv6' ? transport.code : undefined,
      icmpId: transport?.type === 'icmpv6' ? transport.id : undefined,
      ipPacketBytes: ipv6PacketBytes(ipv6Pkt),
      ttl: ipv6Pkt.hopLimit,
      tos: ipv6Pkt.trafficClass,
      related: this.quotedTuple6(ipv6Pkt),
      ...this.tcpFacts(ipv6Pkt.payload),
    };
  }

  private tcpFacts(payload: unknown): { tcpFlags?: number; tcpOptions?: number[]; tcpMss?: number } {
    const segment = payload as TcpSegment | TcpSegment | undefined;
    if (segment?.type !== 'tcp') return {};
    const options = 'options' in segment ? segment.options : [];
    const mss = options.find((option) => option.kind === 'mss');
    return {
      tcpFlags: tcpFlagBits(segment.flags),
      tcpOptions: options.map(tcpOptionKindNumber),
      ...(mss !== undefined && 'value' in mss ? { tcpMss: mss.value } : {}),
    };
  }

  protected override mangledByFilter<P extends IPv4Packet | IPv6Packet>(packet: P, egress: Port): P {
    const manager = packet.type === 'ipv6' ? this.executor.ip6tables : this.executor.iptables;
    const demands = manager.demandedMss();
    if (demands.length === 0) return packet;
    const ceiling = Math.min(...demands.map((demand) => (demand === 'path-mtu' ? this.pathMssOf(packet, egress) : demand)));
    const mangled = clampSynMss(packet, ceiling);
    if (mangled !== packet) manager.carry(packet, mangled);
    return mangled;
  }

  private pathMssOf(packet: IPv4Packet | IPv6Packet, egress: Port): number {
    if (packet.type === 'ipv6') {
      const from = this.resolveIPv6Route(packet.sourceIP);
      const mtus = [this.pathMtuTo(packet.destinationIP, egress.getIPv6MTU()), ...(from === null ? [] : [this.pathMtuTo(packet.sourceIP, from.port.getIPv6MTU())])];
      return Math.min(...mtus) - TCP_IPV6_HEADER_BYTES;
    }
    const back = this.resolveRoute(packet.sourceIP);
    const ways = [this.pathMtuTo(packet.destinationIP, egress.getMTU()), this.xfrm.pathMtu(packet, egress.getName())];
    if (back !== null) ways.push(this.pathMtuTo(packet.sourceIP, back.port.getMTU()));
    return Math.min(...ways) - TCP_IP_HEADER_BYTES;
  }

  private runFilterTable(
    manager: LinuxIptablesManager, pkt: PacketInfo, subject: object,
  ): 'accept' | 'drop' | 'reject' {
    if (pkt.direction === 'out' && !this.executor.confinedReach(pkt.dstIP)) return 'drop';
    const verdict = manager.filterPacket(pkt, subject);
    if (verdict === 'reject') this.lastRejectWith = manager.getLastRejectWith();
    if (verdict !== 'accept') {
      this.getBus().publish({
        topic: 'linux.firewall.drop',
        payload: {
          deviceId: this.id, hostname: this.hostname,
          inIface: pkt.iface, outIface: pkt.outIface,
          sourceIp: pkt.srcIP, destinationIp: pkt.dstIP,
          sourcePort: pkt.srcPort, destinationPort: pkt.dstPort,
          protocol: pkt.protocol === 6 ? 'TCP'
                  : pkt.protocol === 17 ? 'UDP'
                  : pkt.protocol === 1 ? 'ICMP' : String(pkt.protocol),
          verdict, chain: pkt.direction === 'in' ? 'INPUT'
                       : pkt.direction === 'out' ? 'OUTPUT' : 'FORWARD',
        },
      });
    }
    return verdict;
  }

  /**
   * Emit a syslog record at an arbitrary `facility.priority` spec — the
   * host-side hook used by the Oracle audit→syslog bridge when
   * AUDIT_SYSLOG_LEVEL is configured, so audit records land in
   * `/var/log/syslog` like a real database with that parameter set.
   * Returns false when the spec is malformed.
   */
  logSyslog(facilityPrioritySpec: string, tag: string, message: string, pid = 0): boolean {
    return this.executor.logMgr.logAt(facilityPrioritySpec, tag, message, pid);
  }

  private logIptablesLog(info: XtLogInfo, pkt: PacketInfo, subject: object | undefined, mark: number): void {
    const priority = SYSLOG_PRIORITY_NAMES[info.level] ?? 'warning';
    const datagram = subject as { readonly type?: string } | undefined;
    if (datagram?.type === 'ipv4' || datagram?.type === 'ipv6') {
      const inbound = pkt.direction !== 'out';
      const hook: NfLogHook = {
        inIface: inbound ? pkt.iface : undefined,
        outIface: pkt.direction === 'out' ? pkt.iface : pkt.outIface,
        ...(inbound ? this.logMacHeader(pkt) : {}),
        mark,
        socketOwner: inbound ? undefined : pkt.socketOwner?.() ?? undefined,
      };
      const line = datagram.type === 'ipv4' ? nfLogIpv4Line(info, hook, datagram as IPv4Packet) : nfLogIpv6Line(info, hook, datagram as unknown as IPv6Packet);
      this.executor.logMgr.logKernel('netfilter', line, priority);
      return;
    }
    const proto = pkt.protocol === 6 ? 'TCP'
                : pkt.protocol === 17 ? 'UDP'
                : pkt.protocol === 1 ? 'ICMP'
                : String(pkt.protocol);
    const portFields = (pkt.srcPort || pkt.dstPort)
      ? ` SPT=${pkt.srcPort ?? 0} DPT=${pkt.dstPort ?? 0}`
      : '';
    this.executor.logMgr.logKernel(
      'netfilter',
      `${info.prefix}IN=${pkt.iface} OUT=${pkt.outIface ?? ''} SRC=${pkt.srcIP} DST=${pkt.dstIP} PROTO=${proto}${portFields}`,
      priority,
    );
  }

  private logMacHeader(pkt: PacketInfo): Pick<NfLogHook, 'sourceMac' | 'destinationMac'> {
    if (pkt.iface === 'lo') {
      const loopback = this.getPort('lo')?.getMAC().toString();
      return loopback === undefined ? {} : { sourceMac: loopback, destinationMac: loopback };
    }
    return pkt.macAddress === undefined || pkt.destinationMac === undefined ? {} : { sourceMac: pkt.macAddress, destinationMac: pkt.destinationMac };
  }

  protected evaluateNat(
    ipPkt: IPv4Packet, inPort: string | undefined, outPort: string, state?: ConnectionState,
  ): NatResult | null {
    return this.executor.iptables.evaluateNat(this.postRoutingFacts(inPort, outPort, ipPkt), 'POSTROUTING', state);
  }

  protected evaluatePreRouting(inPort: string, ipPkt: IPv4Packet, state?: ConnectionState): NatResult | null {
    return this.executor.iptables.evaluateNat(this.arrivalFacts(inPort, ipPkt), 'PREROUTING', state);
  }

  private arrivalFacts(inPort: string, ipPkt: IPv4Packet): PacketInfo {
    return { direction: 'in', iface: inPort, ...this.packetFacts(ipPkt) };
  }

  private postRoutingFacts(inPort: string | undefined, outPort: string, ipPkt: IPv4Packet): PacketInfo {
    const facts = { ...this.packetFacts(ipPkt), ...this.policyPathFacts(ipPkt, outPort) };
    return inPort === undefined
      ? { direction: 'out', iface: outPort, ...facts, ...this.socketOwnerFacts(ipPkt.payload) }
      : { direction: 'forward', iface: inPort, outIface: outPort, ...facts };
  }

  private traverseNat(
    hook: NatHook, ipPkt: IPv4Packet, facts: () => PacketInfo, context: NatHookContext,
    decide: (state: ConnectionState) => NatResult | null,
  ): IPv4Packet | null {
    const manager = this.executor.iptables;
    const outcome = manager.natHook(facts, ipPkt, hook, context, decide);
    if (outcome.kind === 'drop') {
      Logger.info(this.id, 'ipv4:nat-dropped',
        `${this.name}: nat ${hook} drop ${ipPkt.sourceIP} → ${ipPkt.destinationIP}`);
      return null;
    }
    const { translation, error } = outcome;
    if (error !== null) {
      const repaired = rewriteIcmpError(
        ipPkt,
        { target: sideOf(error.inner), ip: error.inner.address, port: error.inner.key ?? undefined },
        { target: sideOf(error.outer), ip: error.outer.address },
      );
      manager.carry(ipPkt, repaired);
      return repaired;
    }
    if (translation === null) return ipPkt;
    const translated = rewriteNatAddress(ipPkt, sideOf(translation), translation.address, translation.key ?? undefined);
    manager.carry(ipPkt, translated);
    return translated;
  }

  protected override defragmentsBeforeRouting(): boolean {
    return this.executor.iptables.needsConnectionTracking();
  }

  protected override natPreRouting(inPort: string, ipPkt: IPv4Packet): IPv4Packet | null {
    if (isIPv4Fragment(ipPkt)) return ipPkt;
    const redirectAddress = this.ports.get(inPort)?.getIPAddress()?.toString() ?? null;
    return this.traverseNat(
      'PREROUTING', ipPkt, () => this.arrivalFacts(inPort, ipPkt), { masqueradeAddress: null, redirectAddress, outInterface: null },
      (state) => this.evaluatePreRouting(inPort, ipPkt, state),
    );
  }

  protected override natLocalIn(inPort: string, ipPkt: IPv4Packet): IPv4Packet | null {
    return this.traverseNat(
      'INPUT', ipPkt, () => this.arrivalFacts(inPort, ipPkt), { masqueradeAddress: null, redirectAddress: null, outInterface: null },
      (state) => this.executor.iptables.evaluateNat(this.arrivalFacts(inPort, ipPkt), 'INPUT', state),
    );
  }

  protected override natPostRouting(
    inPort: string | undefined, outPort: Port, nextHop: IPAddress, received: IPv4Packet, outgoing: IPv4Packet,
  ): IPv4Packet | null {
    this.executor.iptables.carry(received, outgoing);
    const outName = outPort.getName();
    const masqueradeAddress = outPort.addressToward(nextHop)?.toString() ?? null;
    return this.traverseNat(
      'POSTROUTING', outgoing, () => this.postRoutingFacts(inPort, outName, outgoing), { masqueradeAddress, redirectAddress: null, outInterface: outName },
      (state) => this.evaluateNat(outgoing, inPort, outName, state),
    );
  }

  protected override natOutput(outPort: string, ipPkt: IPv4Packet): IPv4Packet | null {
    if (isIPv4Fragment(ipPkt)) return ipPkt;
    const facts = (): PacketInfo => this.postRoutingFacts(undefined, outPort, ipPkt);
    return this.traverseNat(
      'OUTPUT', ipPkt, facts, { masqueradeAddress: null, redirectAddress: null, outInterface: null },
      (state) => this.executor.iptables.evaluateNat(facts(), 'OUTPUT', state),
    );
  }

  protected override natLocalPostRouting(outPort: string, ipPkt: IPv4Packet): IPv4Packet | null {
    if (!this.executor.iptables.isTracked(ipPkt)) return ipPkt;
    const port = this.ports.get(outPort);
    if (port === undefined) return ipPkt;
    const nextHop = this.resolveRoute(ipPkt.destinationIP, outPort)?.nextHopIP ?? ipPkt.destinationIP;
    return this.natPostRouting(undefined, port, nextHop, ipPkt, ipPkt);
  }

  protected override confirmForwarded(ipPkt: IPv4Packet): boolean {
    return this.executor.iptables.confirmForwarded(ipPkt);
  }

  protected override evaluatePreRouting6(
    inPort: string,
    ipv6Pkt: import('../core/types').IPv6Packet,
  ): { action: string; address?: string } | null {
    return this.executor.ip6tables.evaluateNat({
      direction: 'in', iface: inPort, ...this.packetFacts6(ipv6Pkt),
    }, 'PREROUTING');
  }

  // ─── OS Info ─────────────────────────────────────────────────────────

  getOSType(): string { return 'linux'; }

  // ─── Editor / session pass-throughs ─────────────────────────────────

  editorIdentity(session?: LinuxShellSession): { user: string; host: string; pid: number } {
    const uid = session !== undefined && !session.disposed ? session.uid : this.executor.userMgr.currentUid;
    return { user: this.executor.userMgr.uidToName(uid), host: this.getHostname(), pid: this.executor.logMgr.allocatePid() };
  }

  readFileForEditor(path: string): string | null {
    const absPath = this.executor.vfs.normalizePath(path, this.executor.getCwd());
    return this.executor.vfs.readFile(absPath);
  }

  editorPathKind(path: string): 'missing' | 'file' | 'directory' | 'device' | 'fifo' {
    return this.executor.editorPathKind(path);
  }

  editorCanonicalPath(path: string): string | null {
    return this.executor.vfs.realpath(path, this.executor.getCwd(), true);
  }

  editorListDirectory(path: string, session?: LinuxShellSession): string[] | null {
    const vfs = this.executor.vfs;
    const absolute = vfs.normalizePath(path, session?.cwd ?? this.executor.getCwd());
    const inode = vfs.resolveInode(absolute);
    if (inode === null || inode.type !== 'directory') return null;
    if (session !== undefined && !session.disposed && !vfs.checkAccess(inode, 'r', session.uid, session.gid)) return null;
    return (vfs.listDirectory(absolute) ?? []).map((entry) => entry.name);
  }

  editorHomeDirectory(session?: LinuxShellSession): string | null {
    const uid = session !== undefined && !session.disposed ? session.uid : this.executor.userMgr.currentUid;
    return this.executor.userHomeDirectory(uid);
  }

  editorUserNames(): string[] {
    return this.executor.userMgr.getAllUsers().map((user) => user.username);
  }

  editorUserHomeDirectory(name: string): string | null {
    return this.executor.userMgr.getUser(name)?.home ?? null;
  }

  exportedEnvironment(session?: LinuxShellSession): Readonly<Record<string, string>> {
    const read = (): Readonly<Record<string, string>> => ({ ...this.executor.commandEnvironment() });
    return session !== undefined && !session.disposed ? this.sessionSwap.withinSync(session, read, { capture: false }) : read();
  }

  oracleClientEnvironment(session?: LinuxShellSession): Readonly<Record<string, string>> {
    const read = (): Readonly<Record<string, string>> => this.executor.oracleClientEnvironment();
    return session !== undefined && !session.disposed ? this.sessionSwap.withinSync(session, read) : read();
  }

  launchOracleProgram(program: string, assignments: Readonly<Record<string, string>>, session?: LinuxShellSession): OracleProgramLaunch | null {
    const prepare = (): OracleProgramLaunch | null => this.executor.prepareOracleProgram(program, { ...this.executor.commandEnvironment(), ...assignments });
    return session !== undefined && !session.disposed ? this.sessionSwap.withinSync(session, prepare) : prepare();
  }

  oracleWalletHost(): WalletHost {
    return this.executor.oracleWalletHost();
  }

  oracleClientFiles(session?: LinuxShellSession): ClientFiles {
    const within = <T>(use: (host: ClientFiles) => T): T => {
      const run = (): T => use(this.executor.oracleClientFiles());
      return session !== undefined && !session.disposed ? this.sessionSwap.withinSync(session, run, { capture: false }) : run();
    };
    return {
      exists: path => within(host => host.exists(path)),
      read: path => within(host => host.read(path)),
      write: (path, content, umask) => within(host => host.write(path, content, umask)),
    };
  }

  startClientProcess(command: string, user?: string): ClientProcess {
    return this.executor.startClientProcess(command, user);
  }

  clientProgram(): ClientProgram | null {
    return this.executor.clientProgram();
  }

  oracleCaller(program: string, user?: string): OsSecurityContext {
    return this.executor.oracleCaller(program, user);
  }

  editorEnvironmentVariable(name: string, session?: LinuxShellSession): string | null {
    if (session !== undefined && !session.disposed) return session.env.get(name) ?? null;
    return this.executor.commandEnvironment()[name] ?? null;
  }

  editorLinkInfo(path: string, session?: LinuxShellSession): { type: string; permissions: number; target?: string } | null {
    const vfs = this.executor.vfs;
    const inode = vfs.lstat(vfs.normalizePath(path, session?.cwd ?? this.executor.getCwd()));
    if (inode === null) return null;
    return { type: inode.type, permissions: inode.permissions, ...(inode.type === 'symlink' ? { target: inode.target } : {}) };
  }

  private mayChangeEntriesOf(parent: string, session?: LinuxShellSession): boolean {
    const vfs = this.executor.vfs;
    const live = session !== undefined && !session.disposed ? session : undefined;
    const uid = live?.uid ?? this.executor.getCurrentUid();
    if (uid === 0) return true;
    const gid = live?.gid ?? 1000;
    const inode = vfs.resolveInode(parent);
    return inode !== null && vfs.checkAccess(inode, 'w', uid, gid) && vfs.checkAccess(inode, 'x', uid, gid);
  }

  editorRemoveEntry(path: string, kind: 'file' | 'directory' | 'tree', session?: LinuxShellSession): boolean {
    const vfs = this.executor.vfs;
    const absolute = vfs.normalizePath(path, session?.cwd ?? this.executor.getCwd());
    const inode = vfs.lstat(absolute);
    if (inode === null) return false;
    if (!this.mayChangeEntriesOf(absolute.slice(0, absolute.lastIndexOf('/')) || '/', session)) return false;
    if (kind === 'tree') return inode.type === 'directory' ? vfs.rmrf(absolute) : vfs.deleteFile(absolute);
    if (kind === 'directory') return inode.type === 'directory' && vfs.rmdir(absolute);
    return inode.type !== 'directory' && vfs.deleteFile(absolute);
  }

  editorRenameEntry(from: string, to: string, session?: LinuxShellSession): boolean {
    const vfs = this.executor.vfs;
    const cwd = session?.cwd ?? this.executor.getCwd();
    const source = vfs.normalizePath(from, cwd);
    const target = vfs.normalizePath(to, cwd);
    if (vfs.lstat(source) === null) return false;
    if (!this.mayChangeEntriesOf(source.slice(0, source.lastIndexOf('/')) || '/', session)) return false;
    if (!this.mayChangeEntriesOf(target.slice(0, target.lastIndexOf('/')) || '/', session)) return false;
    return vfs.rename(source, target);
  }

  editorExecutableAt(path: string, session?: LinuxShellSession): boolean {
    const vfs = this.executor.vfs;
    const inode = vfs.resolveInode(vfs.normalizePath(path, session?.cwd ?? this.executor.getCwd()));
    if (inode === null || inode.type !== 'file') return false;
    const live = session !== undefined && !session.disposed ? session : undefined;
    return vfs.checkAccess(inode, 'x', live?.uid ?? this.executor.userMgr.currentUid, live?.gid ?? this.executor.userMgr.currentGid);
  }

  editorEnvironmentNames(session?: LinuxShellSession): string[] {
    if (session !== undefined && !session.disposed) return [...session.env.keys()];
    return Object.keys(this.executor.commandEnvironment());
  }

  editorMakeDirectory(path: string, mode: number, session?: LinuxShellSession): string | null {
    const vfs = this.executor.vfs;
    const live = session !== undefined && !session.disposed ? session : undefined;
    const absolute = vfs.normalizePath(path, live?.cwd ?? this.executor.getCwd());
    if (vfs.getType(absolute) !== null) return 'File exists';
    const parent = absolute.slice(0, absolute.lastIndexOf('/')) || '/';
    const parentType = vfs.getType(parent);
    if (parentType === null) return this.firstExistingAncestorIsDirectory(parent) ? 'No such file or directory' : 'Not a directory';
    if (parentType !== 'directory') return 'Not a directory';
    const uid = live?.uid ?? this.executor.getCurrentUid();
    const gid = live?.gid ?? (uid === 0 ? 0 : 1000);
    const parentInode = vfs.resolveInode(parent);
    if (uid !== 0 && (parentInode === null || !vfs.checkAccess(parentInode, 'w', uid, gid) || !vfs.checkAccess(parentInode, 'x', uid, gid))) return 'Permission denied';
    return vfs.mkdir(absolute, mode & ~(live?.umask ?? this.executor.getUmask()), uid, gid) ? null : 'Permission denied';
  }

  editorReadError(path: string, session?: LinuxShellSession): string | null {
    const live = session !== undefined && !session.disposed ? session : undefined;
    const uid = live?.uid ?? this.executor.getCurrentUid();
    const gid = live?.gid ?? (uid === 0 ? 0 : 1000);
    return this.executor.readRefusal(this.executor.vfs.normalizePath(path, live?.cwd ?? this.executor.getCwd()), uid, gid);
  }

  editorChangeMode(path: string, mode: number, session?: LinuxShellSession): boolean {
    const live = session !== undefined && !session.disposed ? session : undefined;
    return this.executor.vfs.chmod(this.executor.vfs.normalizePath(path, live?.cwd ?? this.executor.getCwd()), mode);
  }

  private firstExistingAncestorIsDirectory(path: string): boolean {
    let current = path;
    while (current !== '/' && this.executor.vfs.getType(current) === null) current = current.slice(0, current.lastIndexOf('/')) || '/';
    return this.executor.vfs.getType(current) === 'directory';
  }

  editorModificationStamp(path: string, session?: LinuxShellSession): string | null {
    const vfs = this.executor.vfs;
    const inode = vfs.resolveInode(vfs.normalizePath(path, session?.cwd ?? this.executor.getCwd()));
    return inode === null ? null : `${inode.mtime}:${inode.revision ?? 0}`;
  }

  editorPathIsReadOnly(path: string): boolean {
    const inode = this.executor.vfs.resolveInode(this.executor.vfs.normalizePath(path, this.executor.getCwd()));
    return inode !== null && (inode.permissions & 0o222) === 0;
  }

  /**
   * Synchronous bash-only execution path. Bypasses the network-command
   * dispatcher (so it's safe to call from synchronous contexts like
   * SQL*Plus `HOST`). Returns the command's stdout as a single string.
   */
  executeShellCommandSyncAs(username: string, command: string): string {
    return this.executor.runAsUserSync(username, () => this.executeShellCommandSync(command));
  }

  executeShellCommandSync(command: string): string {
    if (!this.isPoweredOn) return 'Device is powered off';
    const trimmed = command.trim();
    if (!trimmed) return '';

    // Commands living in the LinuxCommandRegistry (route/ifconfig/ss/nc/...)
    // never reach LinuxCommandExecutor's switch anymore. Synchronous ones
    // (run() returning a bare string, not a Promise) still work from this
    // bypass path; genuinely async commands (ping, traceroute, dhclient)
    // cannot — same limitation they already had once migrated.
    //
    // Only take this fast path for a plain, unredirected invocation: a
    // naive whitespace tokenizer has no idea `<`/`>`/`|`/`;`/`&` are shell
    // syntax, so `xxd < /tmp/file` (as produced by a vim `:%!xxd` filter)
    // would otherwise become `xxd` called with the literal argument `<`.
    // Anything with shell metacharacters falls through to the real bash
    // interpreter below, which parses redirection correctly and still
    // reaches registry commands via `_registryCommandHook`.
    const hasShellSyntax = /[<>|;&]/.test(trimmed);
    const head = trimmed.split(/\s+/)[0];
    const cmd = this.commands.get(head);
    if (!hasShellSyntax && cmd && cmd.needsNetworkContext) {
      const args = LinuxMachine.tokenizeArgs(trimmed).slice(1);
      const result = cmd.run(this.buildCommandContext(false, head), args);
      if (typeof result === 'string') return result;
    }

    return this.executor.execute(trimmed);
  }

  private prepareProgramsNamedIn(content: string): void {
    this.executor.programsWantedByLine(content)?.catch(() => undefined);
  }

  writeFileFromEditor(path: string, content: string, declaredSizeBytes?: number): boolean {
    this.prepareProgramsNamedIn(content);
    const absPath = this.executor.vfs.normalizePath(path, this.executor.getCwd());
    const uid = this.executor.getCurrentUid();
    const gid = uid === 0 ? 0 : 1000;
    return this.executor.vfs.writeFile(
      absPath, content, uid, gid, 0o022, false, declaredSizeBytes, false);
  }

  overwrittenFileRanges(path: string): readonly ByteRange[] {
    return this.executor.vfs.hasOverwrittenFiles() ? this.executor.vfs.overwrittenRanges(this.executor.vfs.normalizePath(path, '/')) : [];
  }

  setOverwrittenFileRanges(path: string, ranges: readonly ByteRange[]): void {
    this.executor.vfs.setOverwrittenRanges(this.executor.vfs.normalizePath(path, '/'), ranges);
  }

  freeDiskBytes(path = '/'): number { return this.executor.vfs.freeBytes(path); }

  installSystemFile(
    path: string, content: string, uid = 0, gid = 0, mode?: number,
    options: { declaredSizeBytes?: number; keepsOverwrittenRanges?: boolean; placedByRoot?: boolean } = {},
  ): boolean {
    const absPath = this.executor.vfs.normalizePath(path, this.executor.getCwd());
    const overwritten = options.keepsOverwrittenRanges === true ? this.executor.vfs.overwrittenRanges(absPath) : [];
    const [writerUid, writerGid] = options.placedByRoot === true ? [0, 0] : [uid, gid];
    const written = this.executor.vfs.writeFile(absPath, content, writerUid, writerGid, 0o022, false, options.declaredSizeBytes);
    if (written && options.placedByRoot === true) this.executor.vfs.chown(absPath, uid, gid);
    if (written && overwritten.length > 0) this.executor.vfs.setOverwrittenRanges(absPath, overwritten);
    if (written && mode !== undefined) this.executor.vfs.chmod(absPath, mode);
    return written;
  }

  appendSystemFile(path: string, content: string, uid = 0, gid = 0): boolean {
    const absPath = this.executor.vfs.normalizePath(path, this.executor.getCwd());
    return this.executor.vfs.writeFile(absPath, content, uid, gid, 0o022, true);
  }

  /**
   * Programmatic file deletion. Used by adapters that materialise
   * external state (e.g. Oracle FS sync removing dropped datafiles).
   */
  deleteFileFromEditor(path: string): boolean {
    const absPath = this.executor.vfs.normalizePath(path, this.executor.getCwd());
    return this.executor.vfs.deleteFile(absPath);
  }

  // ─── Oracle server-side file I/O (OS user `oracle`, host DAC) ─────────
  //
  // The Oracle instance reads and writes host files through its server
  // process, which runs as the `oracle` OS user — UTL_FILE, external
  // tables, BFILE, Data Pump and CREATE PFILE/SPFILE all go through these
  // hooks. Unlike the editor pass-throughs above (which run with the
  // interactive shell's identity and skip permission checks), these honour
  // host DAC as the `oracle` user, so a file that user cannot access
  // (e.g. root-owned mode 0600) is denied exactly as on a real server.

  /** PathActor for the provisioned `oracle` OS user (falls back to the
   *  canonical 54321:54321 identity when the account is not yet created). */
  private oracleOsActor(): PathActor {
    const u = this.executor.userMgr.getUser('oracle');
    const groups = this.executor.userMgr.getUserGroups('oracle');
    return {
      uid: u?.uid ?? 54321,
      gid: u?.gid ?? 54321,
      gids: groups.map((g) => g.gid),
      user: 'oracle',
      groupNames: groups.map((g) => g.name),
    };
  }

  runProgramAsOracle(argv: readonly [path: string, ...args: string[]], directory: string, environment: Readonly<Record<string, string>>): ReturnType<LinuxCommandExecutor['runProgramAs']> {
    const { user, uid, gid } = this.oracleOsActor();
    return this.executor.runProgramAs({ name: user ?? 'oracle', uid, gid }, directory, argv, environment);
  }

  fileStatusAsOracle(path: string): { kind: 'absent' | 'regular' | 'other'; size: number } {
    const entry = this.executor.vfs.path(this.executor.vfs.normalizePath(path, this.executor.getCwd()), '/', this.oracleOsActor());
    const node = entry.parent().canExecute() ? entry.lstatNode() : null;
    if (node === null) return { kind: 'absent', size: 0 };
    return node.type === 'file' ? { kind: 'regular', size: node.size } : { kind: 'other', size: node.size };
  }

  /** DAC-checked read as `oracle`; null on absence OR permission denied. */
  readFileAsOracle(path: string): string | null {
    const abs = this.executor.vfs.normalizePath(path, this.executor.getCwd());
    const p = this.executor.vfs.path(abs, '/', this.oracleOsActor());
    if (!p.isFile()) return null;
    // Opening a file needs search (x) on its directory and read (r) on it.
    if (!p.parent().canExecute() || !p.canRead()) return null;
    return this.executor.vfs.readFile(abs);
  }

  /** DAC-checked write as `oracle`; the created file is owned oracle:oinstall. */
  writeFileAsOracle(path: string, content: string, declaredSizeBytes?: number, mode?: number): boolean {
    return this.createFileAsOracle(path, content, { declaredSizeBytes, mode }) === 'written';
  }

  createFileAsOracle(
    path: string, content: string, options: { declaredSizeBytes?: number; mode?: number; exclusive?: boolean } = {},
  ): 'written' | 'refused' | Errno {
    const abs = this.executor.vfs.normalizePath(path, this.executor.getCwd());
    const a = this.oracleOsActor();
    const p = this.executor.vfs.path(abs, '/', a);
    if (options.exclusive && p.lexists()) return 'EEXIST';
    if (p.isFile()) {
      if (!p.canWrite()) return 'EACCES';
    } else if (p.isDirectory()) {
      return 'EISDIR';
    } else if (p.exists()) {
      return 'refused';
    } else {
      const parent = p.parent();
      if (!parent.exists()) return 'ENOENT';
      if (!parent.isDirectory()) return 'ENOTDIR';
      if (!parent.canWrite() || !parent.canExecute()) return 'EACCES';
    }
    const mode = options.mode;
    return this.executor.vfs.writeFile(
      abs, content, a.uid, a.gid, mode === undefined ? 0o022 : 0o666 & ~mode, false, options.declaredSizeBytes, false) ? 'written' : 'refused';
  }

  directoryIsSearchableAsOracle(path: string): boolean {
    const parent = this.executor.vfs.path(this.executor.vfs.normalizePath(path, this.executor.getCwd()), '/', this.oracleOsActor()).parent();
    return !parent.exists() || parent.canExecute();
  }

  makeDirectoryAsOracle(path: string): boolean {
    const abs = this.executor.vfs.normalizePath(path, this.executor.getCwd());
    const a = this.oracleOsActor();
    const missing: string[] = [];
    let cursor = abs;
    while (cursor !== '/' && cursor !== '' && !this.executor.vfs.exists(cursor)) {
      missing.unshift(cursor);
      cursor = cursor.slice(0, cursor.lastIndexOf('/')) || '/';
    }
    const anchor = this.executor.vfs.path(cursor || '/', '/', a);
    if (!anchor.isDirectory()) return false;
    if (missing.length === 0) return this.executor.vfs.path(abs, '/', a).isDirectory();
    if (!anchor.canWrite() || !anchor.canExecute()) return false;
    for (const dir of missing) {
      if (!this.executor.vfs.mkdir(dir, ORACLE_CREATED_DIRECTORY_MODE, a.uid, a.gid)) return false;
    }
    return true;
  }

  /** DAC-checked unlink as `oracle`; needs write+search on the directory. */
  removeFileAsOracle(path: string): boolean {
    const abs = this.executor.vfs.normalizePath(path, this.executor.getCwd());
    const p = this.executor.vfs.path(abs, '/', this.oracleOsActor());
    if (!p.lexists()) return false;
    const parent = p.parent();
    if (!parent.canWrite() || !parent.canExecute()) return false;
    return this.executor.vfs.deleteFile(abs);
  }

  /**
   * Idempotently install a systemd unit file and bring the service to
   * the desired runtime state. The unit file lives under
   * /etc/systemd/system so it takes precedence over vendor units and
   * survives daemon-reload. Used by domain adapters (Oracle, ASM, …)
   * that want to expose themselves to the standard Linux service tooling.
   */
  systemdUnitIsStopped(name: string): boolean {
    return this.executor.serviceMgr.status(name) !== null && !this.executor.serviceMgr.isActive(name);
  }

  systemdUnitMainPid(name: string): number | undefined {
    return this.executor.serviceMgr.status(name)?.mainPid;
  }

  installSystemdUnit(spec: SystemdUnitSpec, desired: 'active' | 'inactive'): void {
    const text = renderInstalledUnit(spec);
    if (this.executor.vfs.readFile(`/lib/systemd/system/${spec.name}.service`) !== text) {
      this.executor.vfs.writeFile(`/etc/systemd/system/${spec.name}.service`, text, 0, 0, 0o022);
    }
    const mgr = this.executor.serviceMgr;
    mgr.mirrorUnit(spec.name);
    // Declare the unit's sockets/daemon BEFORE the reload so the scan
    // stamps them and the port projection binds/unbinds them on
    // start/stop — netstat/ss/ps stay coherent with the service state.
    if (spec.listener) {
      mgr.registerServiceListener(spec.name, spec.listener);
      const ownsBootPort = spec.listener.sockets.some(({ port }) => port === TNS_PORT);
      this.executor.registerServiceSocketServer(spec.name,
        ownsBootPort ? this.bootTnsSockets : { open: () => true, close: () => undefined }, { reconcile: false });
    }
    mgr.daemonReload();
    if (desired === 'active') {
      mgr.enable(spec.name);
      mgr.start(spec.name);
    } else {
      mgr.stop(spec.name);
    }
  }

  otelCollector!: OtelCollectorService;
  envoyService!: EnvoyService;

  private installPrometheusStack(vfs: LinuxCommandExecutor['vfs']): void {
    const tcp = () => this.getTcpStack();
    const nowMs = () => this.executor.simulatedDate().getTime();
    this.executor.registerServiceSocketServer('node_exporter', new HttpDaemonService(tcp, nodeExporterHandler({
      readProc: (path) => vfs.readFile(path),
      uptimeSeconds: () => this.executor.lifecycle.uptimeSeconds(),
      nowSeconds: () => Math.floor(nowMs() / 1000),
      hostname: () => this.getHostname(),
      kernelRelease: () => vfs.readFile('/proc/sys/kernel/osrelease')?.trim() ?? '',
    })));
    this.otelCollector = new OtelCollectorService(tcp);
    this.executor.registerServiceSocketServer('otelcol', this.otelCollector);
    this.envoyService = new EnvoyService({
      tcpStack: tcp,
      readFile: (path) => vfs.readFile(path),
      nowSeconds: () => Math.floor(nowMs() / 1000),
      adminHandler: () => envoyAdminHandler({
        uptimeSeconds: () => this.executor.lifecycle.uptimeSeconds(),
        hostname: () => this.getHostname(),
      }),
    });
    this.executor.registerServiceSocketServer('envoy', this.envoyService);
    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'envoy' || event === 'stop') return;
      this.executor.serviceMgr.registerServiceListener('envoy', {
        processName: 'envoy', sockets: this.envoyService.configuredPorts().map((port) => ({ port, protocol: 'tcp' as const })),
      });
      this.executor.resyncServicePorts('envoy');
    });
    const prometheus = new PrometheusServer({
      readFile: (path) => vfs.readFile(path),
      tcpStack: tcp,
      resolve: (name) => this.resolveHostnameSyncForServices(name),
      nowMs,
    });
    this.executor.registerServiceSocketServer('prometheus', new HttpDaemonService(
      tcp, prometheus.handler(),
      () => {
        if (!vfs.exists(PROMETHEUS_CONFIG_PATH)) {
          vfs.mkdirp('/etc/prometheus', 0o755, 0, 0);
          vfs.writeFile(PROMETHEUS_CONFIG_PATH, PROMETHEUS_DEFAULT_CONFIG, 0, 0, 0o022);
        }
        if (typeof prometheus.loadJobs() === 'string') return false;
        prometheus.reset();
        return true;
      },
    ));
    const alertmanager = new Alertmanager(nowMs);
    this.executor.registerServiceSocketServer('alertmanager', new HttpDaemonService(
      tcp, alertmanager.handler(), () => { alertmanager.reset(); return true; },
    ));
  }

  resolveAbsolutePath(path: string): string {
    return this.executor.vfs.normalizePath(path, this.executor.getCwd());
  }

  getCwd(): string { return this.executor.getCwd(); }

  /**
   * Tab completion. If the line is a registered network command with a
   * `complete()` callback, delegate to it (optionally stripping a leading
   * `sudo`). Otherwise fall back to the bash interpreter's default
   * completion (commands / paths / env vars).
   */
  getCompletions(partial: string): string[] {
    const trimmed = partial.trimStart();
    if (!trimmed) return this.executor.getCompletions(partial);

    // Split into tokens. `'arp -d '.split(/\s+/)` already yields
    // `['arp', '-d', '']`, so the trailing empty token correctly
    // signals "user just typed a space, completing a fresh argument".
    const tokens = trimmed.split(/\s+/);

    // Strip a leading `sudo` for dispatch purposes.
    let head = tokens[0];
    let rest = tokens.slice(1);
    if (head === 'sudo' && rest.length > 0) {
      head = rest[0];
      rest = rest.slice(1);
    }

    // `man <prefix>` completes to registered command names.
    if (head === 'man' && rest.length <= 1) {
      const prefix = rest[0] ?? '';
      return this.commands
        .list()
        .map(c => c.name)
        .filter(n => n.startsWith(prefix))
        .sort();
    }

    if (rest.length >= 1) {
      const cmd = this.commands.get(head);
      const partialArg = rest[rest.length - 1];
      if (cmd && cmd.complete) {
        const candidates = cmd.complete(this.buildCommandContext(), rest);
        if (candidates.length > 0) {
          return candidates.filter(c => c.startsWith(partialArg)).sort();
        }
      } else if (cmd?.options && partialArg.startsWith('-')) {
        const flags = cmd.options.flatMap(o => [o.flag, ...(o.aliases ?? [])]);
        const matching = flags.filter(f => f.startsWith(partialArg));
        if (matching.length > 0) return [...new Set(matching)].sort();
      }
    }

    return this.executor.getCompletions(partial);
  }
  getCurrentUser(): string { return this.executor.getCurrentUser(); }
  homeDirectoryOf(user: string): string { return this.executor.homeDirectoryOf(user); }
  runXfreerdpInteractive(args: readonly string[], terminal: FreeRdpTerminal, session?: LinuxShellSession): Promise<XfreerdpOutcome> {
    return runXfreerdpOn(this.buildCommandContext(), args, terminal, session?.env);
  }

  runSshKeygenInteractive(args: readonly string[], terminal: SshKeygenTerminal): Promise<number> {
    return this.executor.runSshKeygenInteractive(args, terminal);
  }
  getCurrentUid(): number { return this.executor.getCurrentUid(); }
  resetSession(): void { this.executor.resetSession(); }
  checkPassword(username: string, password: string): boolean {
    return this.executor.checkPassword(username, password);
  }
  setUserPassword(username: string, password: string): void {
    this.executor.setUserPassword(username, password);
  }
  userExists(username: string): boolean { return this.executor.userExists(username); }
  setUserGecos(
    username: string,
    fullName: string,
    room: string,
    workPhone: string,
    homePhone: string,
    other: string,
  ): void {
    this.executor.setUserGecos(username, fullName, room, workPhone, homePhone, other);
  }
  canSudo(): boolean { return this.executor.canSudo(); }
  sudoChallengeFor(words: readonly string[]): SudoChallenge | null { return this.executor.sudoChallengeFor(words); }
  polkitChallengeFor(commands: ReadonlyArray<readonly string[]>): PolkitChallenge | null { 
    return this.executor.polkitChallengeFor(commands, (name, args) => {
      this.commands.get(name)?.rehearseForPolkit?.(this.buildCommandContext(false, name), args);
    });
  }
  decidePolkitQuestion(decision: PolkitDecision): void { this.executor.decidePolkitQuestion(decision); }
  authenticateForPolkit(account: string, password: string): boolean { return this.executor.authenticateForPolkit(account, password); }
  sudoChallengeAs(user: string, words: readonly string[]): SudoChallenge | null { return this.executor.sudoChallengeAs(user, words); }
  authenticateSudoAs(user: string, account: string, password: string): boolean { return this.executor.authenticateSudoAs(user, account, password); }
  beginPasswordChange(target: string, invoker: { uid: number; name: string }): PamDialogue {
    return this.executor.beginPasswordChange(target, invoker);
  }
  sudoRemembers(user: string): boolean {
    return this.executor.sudoRemembers(user);
  }

  authenticateSudo(user: string, password: string): boolean {
    return this.executor.authenticateSudo(user, password);
  }
  abandonSudoAuthentication(attempts: number, commandLine: string): void {
    this.executor.abandonSudoAuthentication(attempts, commandLine);
  }

  /**
   * Command-owned interactive flows (IoC): sudo/su/passwd/adduser declare
   * their dialogue here, on the device — the terminal just renders it.
   */
  interactionPlanFor(
    commandLine: string,
    ctx?: InteractionPlanContext,
  ): CommandInteractionPlan | null {
    return buildLinuxInteractionPlan(
      commandLine,
      {
        currentUser: ctx?.currentUser ?? this.getCurrentUser(),
        currentUid: ctx?.currentUid ?? this.getCurrentUid(),
      },
      this,
    );
  }

  readTextFile(path: string): string | null {
    return this.executor.vfs.readFile(this.executor.vfs.normalizePath(path, this.executor.getCwd()));
  }

  shellPromptOf(session: LinuxShellSession): string {
    session.prompt ??= styledPrompt(this.sessionSwap.withinSync(session, () => this.executor.promptString('PS1'), { capture: false }));
    return session.prompt;
  }

  readTypedLine(session: LinuxShellSession, line: string): TypedLine {
    session.linesReadByTerminal = true;
    return this.sessionSwap.withinSync(session, () => this.executor.readTypedLine(line));
  }

  fixCommandInSession(session: LinuxShellSession, words: readonly string[]): string | null {
    return this.sessionSwap.withinSync(session, () => this.executor.fixCommand(words));
  }

  continuationPromptOf(session: LinuxShellSession): string {
    return plainPrompt(this.sessionSwap.withinSync(session, () => this.executor.promptString('PS2'), { capture: false }));
  }

  interactionPlanInSession(commandLine: string, session: LinuxShellSession): CommandInteractionPlan | null {
    return this.scopedInteractionPlan(commandLine, { currentUser: session.user, currentUid: session.uid },
      (work) => this.sessionSwap.withinSync(session, work, { capture: false }));
  }

  private scopedInteractionPlan(
    commandLine: string, ctx: InteractionPlanContext, scope: <T>(work: () => T) => T,
  ): CommandInteractionPlan | null {
    const plan = scope(() => this.interactionPlanFor(commandLine, ctx));
    if (plan === null) return null;
    return {
      steps: plan.steps.map((step) => {
        if (step.kind !== 'text' && step.kind !== 'password' && step.kind !== 'confirmation') return step;
        const validate = step.validate;
        if (validate === undefined) return step;
        const scoped = (value: string, values: ReadonlyMap<string, string>) => scope(() => validate(value, values));
        return Object.create(step, { validate: { value: scoped } }) as typeof step;
      }),
    };
  }

  ufwConfirmation(args: string[]): string | null {
    return this.executor.runAsUserSync('root', () => ufwConfirmation(this.executor, args));
  }

  aptConfirmation(args: string[]): string | null {
    return aptConfirmationPrompt(this.executor, args);
  }

  rmQuestions(args: string[], answers: readonly string[]): { interleaved: string; questions: ReadonlyArray<{ offset: number; text: string }> } {
    const vfs = this.executor.vfs;
    const cwd = this.executor.getCwd();
    const expanded = args.flatMap((word) => {
      if (!/[*?[]/.test(word)) return [word];
      const matches = vfs.globExpand(word, cwd);
      return matches.length === 0 ? [word] : matches;
    });
    return this.executor.rmDryRun(expanded, answers);
  }

  rsyncOnTerminal(args: readonly string[]): ReturnType<LinuxCommandExecutor['rsyncOnTerminal']> { return this.executor.rsyncOnTerminal(args); }

  sshAddOnTerminal(args: readonly string[]): ReturnType<LinuxCommandExecutor['sshAddOnTerminal']> {
    return this.executor.sshAddOnTerminal(args);
  }

  newgrpNeedsPassword(args: readonly string[]): boolean { return this.executor.newgrpNeedsPassword(args); }

  openVipw(...call: Parameters<LinuxCommandExecutor['openVipw']>): ReturnType<LinuxCommandExecutor['openVipw']> { return this.executor.openVipw(...call); }
  closeVipw(...call: Parameters<LinuxCommandExecutor['closeVipw']>): ReturnType<LinuxCommandExecutor['closeVipw']> { return this.executor.closeVipw(...call); }

  updateAlternativesOnTerminal(...call: Parameters<LinuxCommandExecutor['updateAlternativesOnTerminal']>): ReturnType<LinuxCommandExecutor['updateAlternativesOnTerminal']> {
    return this.executor.updateAlternativesOnTerminal(...call);
  }

  screenLineBehindLinks(line: string): string {
    return this.executor.screenLineBehindLinks(line);
  }

  loginOnTerminal(...call: Parameters<LinuxCommandExecutor['loginOnTerminal']>): ReturnType<LinuxCommandExecutor['loginOnTerminal']> {
    return this.executor.loginOnTerminal(...call);
  }

  shadowToolOnTerminal(...call: Parameters<LinuxCommandExecutor['shadowToolOnTerminal']>): ReturnType<LinuxCommandExecutor['shadowToolOnTerminal']> {
    return this.executor.shadowToolOnTerminal(...call);
  }

  beginOtpEnrolment(args: readonly string[]): GoogleAuthenticatorEnrolment {
    return new GoogleAuthenticatorEnrolment(args, enrolmentHost(this.executor, true));
  }

  typeAheadOnTerminal(lines: readonly string[]): void {
    this.executor.typeAheadOnTerminal(lines);
  }

  writeTextFile(path: string, content: string): boolean {
    const vfs = this.executor.vfs;
    return vfs.writeFile(vfs.normalizePath(path, this.executor.getCwd()), content, 0, 0, 0o022);
  }

  // ── Shell sessions (per-terminal isolation, §2 of terminal_gap.md) ─

  /** Per-device pty allocator. Recycles released slots like Linux pty(7). */
  private readonly tty: TtyAllocator = new TtyAllocator();
  /** Live shell sessions keyed by their internal id. */
  private readonly shellSessions: Map<string, LinuxShellSession> = new Map();
  /**
   * Serialises concurrent executeCommandInSession calls so the swap-and-
   * restore around the executor's mutable state is atomic per device. Without
   * this, two terminals issuing commands at the same time would race on
   * `executor.cwd`.
   */
  private readonly sessionQueue = new SessionWorkQueue();

  /** Swap-window over the executor's per-process state (shared protocol). */
  private _sessionSwap:
    | SessionSwapWindow<LinuxShellSession, ReturnType<LinuxCommandExecutor['snapshotState']>>
    | null = null;

  private get sessionSwap(): SessionSwapWindow<LinuxShellSession, ReturnType<LinuxCommandExecutor['snapshotState']>> {
    if (!this._sessionSwap) {
      this._sessionSwap = new SessionSwapWindow({
        snapshot: () => this.executor.snapshotState(),
        swapIn: (s) => this.executor.swapInSession(s),
        captureInto: (s) => {
          this.executor.captureStateInto(s);
          s.prompt = null;
        },
        restore: (b) => this.executor.restoreFromSnapshot(b),
      });
    }
    return this._sessionSwap;
  }

  /**
   * Allocate a fresh shell session — one per terminal window. Spawns a
   * `-bash` process in the device's process table so `ps -ef` reports each
   * open terminal as a distinct interactive shell, exactly like Linux.
   *
   * The initial cwd is the requesting user's `$HOME` (mirrors OpenSSH and a
   * typical login). Caller may override via `init.cwd`.
   */
  openShellSession(init?: {
    user?: string;
    cwd?: string;
    parentPid?: number;
    env?: Map<string, string>;
    readsTerminal?: boolean;
    remoteCommand?: boolean;
    terminal?: boolean;
    terminalName?: string;
    environment?: ReadonlyMap<string, string>;
    onDesktop?: boolean;
    clientIp?: string;
    limits?: ResourceLimits;
  }): LinuxShellSession {
    const login = this.loginFactsOf(init?.user ?? this.executor.getCurrentUser());
    const cwd = init?.cwd ?? login.home;
    const env = init?.env === undefined ? this.loginEnvironment(login, init?.onDesktop === true) : new Map(init.env);
    const local = init?.parentPid === undefined;
    const tty = this.terminalForNewShell(login, local, init);
    const inWindow = init?.onDesktop === true && !this.executor.isServer;
    const proc = this.consoleShellFor(login, tty) ?? this.spawnUserShell(login, init?.parentPid ?? INIT_PID, tty, cwd, inWindow);
    proc.cwd = cwd;
    if (init?.limits !== undefined) proc.rlimits = copyRlimits(init.limits);

    const client = IPAddress.tryParse(init?.clientIp ?? '');
    const session = new LinuxShellSession({
      calledFromThisMachine: client !== null && this.isLocalAddress(client),
      user: login.user,
      uid: login.uid,
      gid: login.gid,
      cwd,
      env,
      tty,
      local,
      ttyDevice: tty === CONSOLE_TERMINAL ? this.executor.defaultTty : this.tty.device(tty),
      shellPid: proc.pid,
      shellPpid: proc.ppid,
      readsTerminal: init?.readsTerminal,
      loginShell: init?.remoteCommand !== true,
      inWindow,
    });
    for (const [name, value] of init?.environment ?? []) session.env.set(name, value);
    this.shellSessions.set(session.id, session);
    session.greeting = this.sessionSwap.withinSync(session, () => (init?.remoteCommand === true
      ? this.executor.runRemoteCommandStartupFiles(login.shell)
      : this.executor.startLoginShell(login.shell) + this.executor.runPromptCommands()));
    return session;
  }

  /**
   * Tear down a shell session and frees its pty slot.
   * @param opts.graceful The `-bash` process exits normally (real exit
   * status, no signal) instead of being hung up with SIGHUP. Default:
   * hang up (matches closing a real terminal window). Pass
   * `{ graceful: true }` for a session that ran to completion on its
   * own — e.g. a one-shot `ssh host cmd` exec, where the shell simply
   * finishes and exits rather than being interrupted.
   */
  closeShellSession(sessionOrId: LinuxShellSession | string, opts?: { graceful?: boolean }): void {
    const id = typeof sessionOrId === 'string' ? sessionOrId : sessionOrId.id;
    const s = this.shellSessions.get(id);
    if (!s) return;
    if (s.interactive && s.exitStatus === null) this.sessionSwap.withinSync(s, () => this.executor.hangUpShells(), { capture: false });
    try {
      if (opts?.graceful || s.exitStatus !== null) this.executor.processMgr.exit(s.shellPid, s.exitStatus ?? 0);
      else this.executor.processMgr.kill(s.shellPid, 'SIGHUP');
    } catch { /* ignore */ }
    s.memory.closeConnections();
    if (s.tty === CONSOLE_TERMINAL) this.executor.logInAtTheConsoleAgain();
    this.tty.release(s.tty);
    s.dispose();
    this.shellSessions.delete(id);
  }

  /** Lookup helper for the terminal layer. */
  getShellSession(id: string): LinuxShellSession | undefined {
    return this.shellSessions.get(id);
  }

  /**
   * Like `executeCommand`, but uses the per-terminal session as the swap-in
   * state holder. Calls are serialised per device so the executor's
   * mutation window is never observed by another concurrent terminal.
   *
   * @param opts.color Whether to colorize output (`ls`, etc.) the way a
   * real pty does. Default true (matches every existing caller — a live
   * terminal window). Pass `{ color: false }` for a non-interactive
   * context (e.g. one-shot `ssh host cmd` exec, which has no pty and so
   * real coreutils auto-detect no-tty and disable color).
   */
  private streamsAreSeparate = false;

  runRemoteCommandInSession(
    command: string, session: LinuxShellSession, stdin?: string,
  ): Promise<{ stdout: string; stderr: string; exitCode: number; chunks?: readonly WrittenChunk[] }> {
    return this.whenItsTurnComes(session, async () => {
      if (!this.isPoweredOn || session.disposed) return { stdout: '', stderr: '', exitCode: 255 };
      const caller = this.foregroundSession;
      this.foregroundSession = session;
      try {
        return await this.sessionSwap.within(session, async () => {
          this.executor.setExecInput(stdin);
          this.streamsAreSeparate = true;
          try {
            const ran = await this.executor.runAsCommandString(() => this.executeCommand(command));
            return ran.stdout === undefined
              ? { stdout: withTrailingNewline(ran.output), stderr: '', exitCode: ran.status }
              : { stdout: ran.stdout, stderr: ran.stderr ?? '', exitCode: ran.status, chunks: ran.chunks };
          } finally {
            this.streamsAreSeparate = false;
            this.executor.setExecInput(undefined);
          }
        });
      } finally {
        this.foregroundSession = caller;
      }
    });
  }

  private daemonProgramHoldsTheQueue = false;

  private whenItsTurnComes<T>(session: LinuxShellSession, task: () => Promise<T>): Promise<T> {
    const callerHoldsTheQueue = session.calledFromThisMachine && (this.foregroundSession !== null || this.daemonProgramHoldsTheQueue);
    return callerHoldsTheQueue ? task() : this.sessionQueue.run(task);
  }

  executeCommandInSession(command: string, session: LinuxShellSession, opts?: { color?: boolean; stdin?: string; typed?: string }): Promise<string> {
    // Chain on the per-device queue: subsequent commands wait their turn.
    return this.whenItsTurnComes(session, async () => {
      if (!this.isPoweredOn) return 'Device is powered off';
      if (session.disposed) return '';
      const caller = this.foregroundSession;
      this.foregroundSession = session;
      try {
        return await this.sessionSwap.within(session, async () => {
          this.executor.displayColor = opts?.color ?? true;
          this.executor.setExecInput(opts?.stdin);
          try {
            const read = session.interactive && !session.linesReadByTerminal
              ? this.executor.readTypedLine(command) : { kind: 'run' as const, line: command, echo: '' };
            const output = read.kind === 'run' ? read.echo + await this.executeCommand(read.line, opts?.typed)
              : read.kind === 'stop' ? read.output.replace(/\n$/, '') : '';
            const prompted = session.interactive && session.exitStatus === null ? this.executor.runPromptCommands() : '';
            return prompted === '' ? output : shownOnTerminal({ output, stderr: prompted.replace(/\n$/, '') });
          } finally {
            this.executor.displayColor = false;
            this.executor.setExecInput(undefined);
          }
        });
      } finally {
        this.foregroundSession = caller;
        if (caller === null) this.executor.settlePowerChange();
      }
    });
  }

  private foregroundSession: LinuxShellSession | null = null;

  interruptForeground(session: LinuxShellSession): boolean {
    if (this.foregroundSession !== session) return false;
    const pid = this.executor.foregroundProcessId();
    const loopInterrupted = this.executor.interruptInterpreter();
    return pid === null ? loopInterrupted : this.executor.processMgr.kill(pid, 'SIGINT');
  }

  /**
   * Open a `tail -f` / `tail -F` follow stream against the given shell
   * session's cwd. The handle's VFS subscriptions persist after the
   * session-state restore — once paths are resolved at attach time, the
   * stream lives on the filesystem listener registry independent of any
   * executor swap-in. Returns `null` when `commandLine` is not a follow
   * tail; the caller should then fall back to the normal command path.
   */
  startTailFollowInSession(
    commandLine: string,
    session: LinuxShellSession,
    sink: import('./linux/coreutils').TailSink,
  ): import('./linux/coreutils').TailFollowHandle | null {
    if (!this.isPoweredOn) return null;
    if (session.disposed) return null;
    return this.sessionSwap.withinSync(
      session,
      () => this.executor.startTailFollow(commandLine, sink),
      { capture: false },
    );
  }

  runChildShellForEditor(commandLine: string, stdin: string | undefined, session?: LinuxShellSession, workingDirectory?: string): { output: string; status: number } {
    if (!this.isPoweredOn || (session !== undefined && session.disposed)) return { output: '', status: 1 };
    const run = (): { output: string; status: number } => {
      const callerDirectory = this.executor.getCwd();
      if (workingDirectory !== undefined) this.executor.setCwd(workingDirectory);
      try {
        return this.executor.executeChild(commandLine, stdin);
      } finally {
        this.executor.setCwd(callerDirectory);
      }
    };
    if (session !== undefined) return this.sessionSwap.withinSync(session, run, { capture: false });
    const baseline = this.executor.snapshotState();
    try {
      return run();
    } finally {
      this.executor.restoreFromSnapshot(baseline);
    }
  }

  runCommandFrameInSession(commandLine: string, session: LinuxShellSession, onTerminal = false): string {
    if (!this.isPoweredOn || session.disposed) return '';
    const shown = this.executor.displayColor;
    this.executor.displayColor = onTerminal;
    try {
      return this.executor.executeInSession(commandLine, session);
    } finally {
      this.executor.displayColor = shown;
    }
  }

  subscribeCapture(listener: (pkt: import('./linux/network/PacketCaptureLog').CapturedPacket) => void): () => void {
    return this.executor.captureLog.subscribe(listener);
  }

  private backgroundTcpdump(pid: number): Pick<TcpdumpDeps, 'stream' | 'onListening'> {
    return {
      stream: { line: (text, fd) => (fd === 1 ? this.executor.emitLateStdout(pid, `${text}\n`) : this.executor.emitLateStderr(pid, `${text}\n`)) },
      onListening: () => this.executor.announceBackgroundRunning(pid),
    };
  }

  buildTcpdumpDeps(asUser?: string): TcpdumpDeps { return this.executor.asEnteredProgram('tcpdump', () => this.tcpdumpDeps(asUser)); }

  private tcpdumpDeps(asUser?: string): TcpdumpDeps {
    const pid = this.executor.currentPid();
    const detached = this.executor.runsDetached();
    const cwd = this.executor.getCwd();
    const actor = this.executor.pathActorOf(asUser ?? this.executor.userMgr.currentUser)
      ?? { uid: this.executor.userMgr.currentUid, gid: this.executor.userMgr.currentGid };
    const umask = this.executor.getUmask();
    const zone = TimeZone.parse(this.executor.localZone()) ?? TimeZone.UTC;
    return {
      capturePermitted: holdsCapability(actor, 'CAP_NET_RAW'),
      zone: () => zone,
      interfaceNames: (): string[] => {
        return ['lo', ...[...this.ports.keys()].filter((name) => name !== 'lo')];
      },
      interfaceCarrier: (name: string): boolean => {
        if (name === 'lo') return true;
        return this.ports.get(name)?.hasCarrier() ?? false;
      },
      interfaceExists: (name: string): boolean => {
        return name === 'lo' || this.ports.has(name);
      },
      interfaceUp: (name: string): boolean => {
        if (name === 'lo') return true;
        return this.ports.get(name)?.getIsUp() ?? false;
      },
      openCapture: (iface: string, sink: (frame: CaptureFrame) => void): () => void => {
        return this.openTcpdumpCapture(iface, sink, !detached && !this.executor.isBackgroundJob(pid));
      },
      now: (): Date => {
        return this.executor.simulatedDate();
      },
      delay: (ms: number): Promise<void> => {
        return new Promise((resolve) => setTimeout(resolve, ms));
      },
      onCancelRequested: (cb: () => void): () => void => this.onProcessExit(pid, () => cb()),
      runsDetached: (): boolean => detached,
      ...(this.executor.isBackgroundJob(pid) ? this.backgroundTcpdump(pid) : {}),
      runsSupervised: (): boolean => this.executor.isSupervised(pid),
      readFile: (path: string): string | null => {
        return this.executor.vfs.readFile(this.executor.vfs.normalizePath(path, cwd));
      },
      userExists: (name: string): boolean => this.executor.pathActorOf(name) !== null,
      writeFile: (path: string, content: string, asUser?: string): boolean => {
        const writer = asUser === undefined ? actor : this.executor.pathActorOf(asUser) ?? actor;
        const abs = this.executor.vfs.normalizePath(path, cwd);
        return this.executor.vfs.writeFile(abs, content, writer.uid, writer.gid, umask);
      },
      writeRefusal: this.executor.appArmor.bound((path: string, asUser?: string): string | null => {
        const writer = asUser === undefined ? actor : this.executor.pathActorOf(asUser) ?? actor;
        const target = this.executor.vfs.path(path, cwd, writer);
        const parent = target.parent();
        if (target.dirname.startsWith('/sys') || target.dirname.startsWith('/proc')) return 'Permission denied';
        if (!parent.exists()) return 'No such file or directory';
        if (!parent.isDirectory()) return 'Not a directory';
        if (target.isDirectory()) return 'Is a directory';
        return (target.exists() ? target.canWrite() : target.acceptsCreation()) ? null : 'Permission denied';
      }),
      interfaceNetwork: (name: string): { address: string; mask: string } | null => {
        const port = this.ports.get(name);
        const address = port?.getIPAddress();
        const mask = port?.getSubnetMask();
        return address && mask ? { address: address.toString(), mask: mask.toString() } : null;
      },
      interfaceMac: (name: string): string | null => {
        return this.ports.get(name)?.getMAC()?.toString() ?? null;
      },
      names: nssCaptureNames(this.executor.nss),
    };
  }

  buildTcpreplayDeps(stdin?: string): TcpreplayDeps {
    const tcpdump = this.buildTcpdumpDeps();
    const pid = this.executor.currentPid();
    const cwd = this.executor.getCwd();
    const actor = this.executor.pathActorOf(this.executor.userMgr.currentUser)
      ?? { uid: this.executor.userMgr.currentUid, gid: this.executor.userMgr.currentGid };
    const vfs = this.executor.vfs;
    const target = (path: string) => vfs.path(path, cwd, actor);
    const horizonFraction = (): number => PathClock.horizon() - Math.floor(PathClock.horizon());
    return {
      userIsRoot: this.executor.userMgr.currentUid === 0,
      capturePermitted: tcpdump.capturePermitted,
      processId: (): number => pid,
      devices: () => tcpdump.interfaceNames().map((name) => ({
        name,
        up: tcpdump.interfaceUp(name),
        carrier: tcpdump.interfaceCarrier?.(name) ?? tcpdump.interfaceUp(name),
      })),
      interfaceFacts: (name: string) => {
        if (name === 'lo') return { up: true, loopback: true };
        const port = this.ports.get(name);
        return port === undefined ? null : { up: port.getIsUp(), loopback: false };
      },
      transmit: (device: string, frame: Uint8Array): number | null => {
        const port = this.ports.get(device);
        if (port === undefined) return null;
        const decoded = decodeEthernetBytes(frame);
        if (decoded === null) return 22;
        const tagged = decoded.dot1q !== undefined ? 4 : 0;
        if (frame.length > port.getMTU() + 14 + tagged) return 90;
        attachWireImage(decoded, frame);
        port.sendFrame(decoded);
        return null;
      },
      nowMicros: (): number => Math.round((this.executor.simulatedDate().getTime() + horizonFraction()) * 1000),
      sleepMicros: (micros: number): void => PathClock.wait(micros / 1000),
      formatTime: (micros: number): string => {
        const wall = formatLocalTime('%Y-%m-%d %H:%M:%S', Math.floor(micros / 1000), this.executor.localZone());
        return `${wall}.${String(micros % 1_000_000).padStart(6, '0')}`;
      },
      stat: (path: string) => {
        const entry = target(path);
        if (!entry.exists()) return { error: 'No such file or directory' };
        if (entry.isDirectory()) return { kind: 'directory' };
        return { kind: entry.isFile() ? 'file' : 'other' };
      },
      readFile: (path: string) => {
        const entry = target(path);
        if (!entry.exists()) return { error: 'No such file or directory' };
        if (!entry.canRead()) return { error: 'Permission denied' };
        const content = vfs.readFile(entry.value);
        return content === null ? { error: 'Is a directory' } : fileTextToBytes(content);
      },
      writeFile: (path: string, content: string): void => {
        vfs.writeFile(vfs.normalizePath(path, cwd), content, actor.uid, actor.gid, this.executor.getUmask());
      },
      savedAtText: (): string => formatLocalTime('%a %b %e %H:%M:%S %Y', this.executor.simulatedDate().getTime(), this.executor.localZone()),
      walk: (directory: string): string[] => {
        const base = directory.endsWith('/') ? directory : `${directory}/`;
        const files: string[] = [];
        const visit = (path: string, absolute: string): void => {
          for (const entry of [...(vfs.listDirectory(absolute) ?? [])].filter((listed) => listed.name !== '.' && listed.name !== '..').sort((a, b) => a.name.localeCompare(b.name))) {
            const child = `${path}${entry.name}`;
            const childPath = target(child);
            if (childPath.isDirectory()) visit(`${child}/`, childPath.value);
            else if (childPath.isFile()) files.push(child);
          }
        };
        visit(base, target(directory).value);
        return files;
      },
      standardInput: () => (stdin === undefined ? null : { bytes: fileTextToBytes(stdin), text: stdin }),
      decode: async (capture: Uint8Array, argv: string[]) => {
        const result = await runTcpdump(argv, {
          ...tcpdump,
          readFile: (path: string): string | null => (path === '-' ? bytesToFileText(capture) : tcpdump.readFile(path)),
        });
        return { stdout: result.stdout, stderr: result.stderr, chunks: result.transcript.map((entry) => ({ fd: entry.fd, text: `${entry.text}\n` })) };
      },
      yieldControl: (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0)),
      onCancelRequested: (listener: () => void): (() => void) => this.onProcessExit(pid, () => listener()),
      runsSupervised: (): boolean => this.executor.isSupervised(pid),
    };
  }

  openTcpdumpCapture(iface: string, sink: (frame: CaptureFrame) => void, replaysRecent = true): () => void {
    const bus = this.getBus();
    const id = this.id;
    const unsubs: Array<() => void> = [];
    const wantPort = iface !== 'lo';
    const wantLoopback = iface === 'lo' || iface === 'any';

    if (wantPort) {
      unsubs.push(attachOrderedCapture(
        this,
        (tapped) => sink(decodeEthernetFrame(tapped.frame, tapped.iface, tapped.direction, tapped.at, tapped.atMicros)),
        iface === 'any' ? undefined : iface));
    }

    if (wantLoopback) {
      const accept = (toIp: string) => iface === 'lo' || toIp.startsWith('127.');
      unsubs.push(bus.subscribeWhere('host.icmp.echo-sent',
        (p) => p.deviceId === id && accept(p.toIp),
        (e) => sink(makeLoopbackIcmpFrame(e.payload.fromIp, e.payload.toIp, e.payload.id, e.payload.seq, e.payload.ttl, 56, 'echo-request', this.observationTime()))));
      unsubs.push(bus.subscribeWhere('host.icmp.echo-reply',
        (p) => p.deviceId === id && accept(p.toIp),
        (e) => sink(makeLoopbackIcmpFrame(e.payload.fromIp, e.payload.toIp, e.payload.id, e.payload.seq, e.payload.ttl, 56, 'echo-reply', this.observationTime()))));
    }

    if (!this.vlanSubInterfaces.has(iface)) {
      const fallbackIface = iface === 'any' ? 'eth0' : iface;
      const shown = (
        pkt: import('./linux/network/PacketCaptureLog').CapturedPacket,
      ): CaptureFrame | null => {
        if (pkt.iface === undefined) return makeTcpFrame(pkt, fallbackIface);
        if (iface !== 'any' && pkt.iface !== iface) return null;
        return makeTcpFrame(pkt, pkt.iface);
      };
      for (const pkt of replaysRecent ? this.executor.captureLog.all() : []) {
        const frame = shown(pkt);
        if (frame) sink(frame);
      }
      unsubs.push(this.subscribeCapture((pkt) => {
        const frame = shown(pkt);
        if (frame) sink(frame);
      }));
    }

    return () => { for (const u of unsubs) u(); };
  }

  /** Vrai quand l'utilisateur a déjà un crontab — `crontab -e` le dit. */
  hasCrontab(user: string): boolean {
    return this.executor.crontabOf(user) !== null;
  }

  crontabEditTemplate(user: string): string {
    return this.executor.crontabOf(user) ?? NEW_CRONTAB_HELP;
  }

  installCrontabContent(content: string, user: string, source: string): void {
    this.executor.installCrontab(content, user, source);
  }

  logCrontab(event: string, user: string): void {
    this.executor.logCrontab(event, user);
  }

  followAuditdForeground(line: (text: string) => void, stopped: () => void): () => void {
    return this.executor.followAuditdForeground(line, stopped);
  }

  connectUnixStream(path: string, handlers: UnixStreamHandlers): UnixStreamConnectOutcome {
    return this.executor.connectUnixStream(path, handlers);
  }

  followJournal(args: string[], sink: (line: string) => void, onTerminal = false): () => void {
    const host = journalctlHost(this.executor, onTerminal, systemdPalette(systemdColorsEnabled(onTerminal, this.executor.environmentOfCommand())));
    return this.executor.logMgr.journald.onRecord((record) => {
      const out = runJournalctl({ ...host, records: () => [record] }, args).stdout;
      for (const line of out.split('\n')) if (line.length > 0) sink(line);
    });
  }

  sampleVmstatSnapshot() {
    return sampleVmstat(this.executor.processMgr, this.getHardware().memory);
  }

  sampleDstatSnapshot(rate: DstatRateState) {
    const ports: PortByteSnapshot[] = [];
    for (const p of this.getPorts()) {
      const c = p.getCounters();
      ports.push({ bytesIn: c.bytesIn, bytesOut: c.bytesOut });
    }
    return sampleDstat({
      pm: this.executor.processMgr,
      memory: this.getHardware().memory,
      ports,
    }, rate);
  }

  sampleMpstatSnapshot(args: MpstatArgs) {
    return sampleMpstat(args, this.executor.processMgr, this.getHardware().cpu);
  }

  localTimeText(format: string): string {
    return this.executor.localTimeText(format);
  }

  machineDate(): Date {
    return this.executor.simulatedDate();
  }

  mpstatBannerLine(): string {
    const now = this.executor.simulatedDate();
    const hostname = this.getHostname();
    return mpstatBanner(this.executor.identity.kernel, hostname, this.getHardware().cpu, now);
  }

  pidstatBannerLine(): string {
    const now = this.executor.simulatedDate();
    const hostname = this.getHostname();
    return pidstatBanner(this.executor.identity.kernel, hostname, this.getHardware().cpu, now);
  }

  samplePidstatCpu(args: PidstatArgs) {
    return samplePidstatCpu(args, this.executor.processMgr, this.getHardware().cpu);
  }

  samplePidstatMemory(args: PidstatArgs) {
    return samplePidstatMemory(args, this.executor.processMgr, this.getHardware().memory);
  }

  iostatBannerLine(): string {
    const now = this.executor.simulatedDate();
    const hostname = this.getHostname();
    return iostatBanner(this.executor.identity.kernel, hostname, this.getHardware().cpu, now);
  }

  sampleIostatCpuSnapshot() {
    return sampleIostatCpu(this.executor.processMgr, this.getHardware().cpu);
  }

  sampleIostatDevicesSnapshot(args: IostatArgs) {
    return sampleIostatDevices(args, this.getHardware().storage);
  }

  followDmesg(
    opts: { raw?: boolean; humanTime?: boolean; colored?: boolean; levelFilter?: readonly string[] },
    listener: (line: string) => void,
  ): () => void {
    return this.executor.logMgr.followDmesg(opts, listener);
  }

  monitorXfrm(
    words: readonly string[], options: IpXfrmOptions, listener: (block: string) => void,
  ): () => void {
    const request = parseXfrmMonitor(words);
    return this.xfrm.subscribe((event) => {
      const block = xfrmEventText(event, request, this.xfrmCtx, options);
      if (block !== null) listener(block);
    });
  }

  monitorNetlink(
    opts: { objects: ReadonlySet<IpMonitorObject>; labelled: boolean },
    listener: (block: string) => void,
  ): () => void {
    const ctx = buildIpCtx(this.net, this.xfrmCtx);
    const bus = this.getBus();
    const id = this.id;
    const labelled = opts.labelled;
    const subs: Array<() => void> = [];

    if (opts.objects.has('link')) {
      subs.push(bus.subscribe('host.link.state-changed', (e) => {
        if (e.payload.deviceId !== id) return;
        const block = formatIpMonitorLink(ctx, { iface: e.payload.iface }, labelled);
        if (block !== null) listener(block);
      }));
    }
    if (opts.objects.has('addr')) {
      subs.push(bus.subscribe('host.address.changed', (e) => {
        if (e.payload.deviceId !== id) return;
        listener(formatIpMonitorAddr(ctx, {
          iface: e.payload.iface, ip: e.payload.ip, cidr: e.payload.cidr, deleted: !e.payload.added,
        }, labelled));
      }));
    }
    if (opts.objects.has('route')) {
      subs.push(bus.subscribe('host.routing.route-added', (e) => {
        if (e.payload.deviceId !== id) return;
        listener(formatIpMonitorRoute({
          destination: e.payload.destination, mask: e.payload.mask, gateway: e.payload.gateway,
          iface: e.payload.iface, metric: e.payload.metric, deleted: false,
        }, labelled));
      }));
      subs.push(bus.subscribe('host.routing.route-removed', (e) => {
        if (e.payload.deviceId !== id) return;
        listener(formatIpMonitorRoute({
          destination: e.payload.destination, mask: e.payload.mask, gateway: null,
          iface: e.payload.iface, metric: 0, deleted: true,
        }, labelled));
      }));
    }
    if (opts.objects.has('neigh')) {
      subs.push(bus.subscribe('host.arp.entry-learned', (e) => {
        if (e.payload.deviceId !== id) return;
        listener(formatIpMonitorNeigh({
          ip: e.payload.ip, mac: e.payload.mac, iface: e.payload.iface, state: 'REACHABLE', deleted: false,
        }, labelled));
      }));
      subs.push(bus.subscribe('host.arp.entry-expired', (e) => {
        if (e.payload.deviceId !== id) return;
        listener(formatIpMonitorNeigh({
          ip: e.payload.ip, mac: e.payload.mac, iface: '', state: 'STALE', deleted: true,
        }, labelled));
      }));
    }

    return () => { for (const unsub of subs) unsub(); };
  }

  protected async resolveHostForCommand(targetStr: string): Promise<IPAddress | null> {
    return this.resolveHostnameOverWire(targetStr);
  }

  /** Tab completion against a specific shell session's cwd/env. */
  getCompletionsForSession(partial: string, session: LinuxShellSession): string[] {
    if (session.disposed || !this.isPoweredOn) return [];
    return this.sessionSwap.withinSync(
      session,
      () => this.getCompletions(partial),
      { capture: false },
    );
  }

  takeCompletionOutput(session: LinuxShellSession): string {
    if (session.disposed) return '';
    return this.executor.takeCompletionOutput();
  }

  /**
   * Resolve an absolute path using the per-terminal session's cwd, so
   * editor opens (`nano file`) and file IO use the *active* shell's
   * working directory, not the device-wide shared one.
   */
  resolveAbsolutePathInSession(path: string, session: LinuxShellSession): string {
    if (session.disposed) return this.resolveAbsolutePath(path);
    return this.executor.vfs.normalizePath(path, session.cwd);
  }

  /** Per-session variant of readFileForEditor. */
  readFileForEditorInSession(path: string, session: LinuxShellSession): string | null {
    if (session.disposed) return this.readFileForEditor(path);
    const absPath = this.executor.vfs.normalizePath(path, session.cwd);
    return this.executor.vfs.readFile(absPath);
  }

  /** Per-session variant of writeFileFromEditor. */
  writeFileFromEditorInSession(path: string, content: string, session: LinuxShellSession): boolean {
    if (session.disposed) return this.writeFileFromEditor(path, content);
    this.prepareProgramsNamedIn(content);
    const absPath = this.executor.vfs.normalizePath(path, session.cwd);
    return this.executor.vfs.writeFile(absPath, content, session.uid, session.gid, session.umask);
  }

  editUnitsInSession<T>(session: LinuxShellSession, action: (host: UnitEditHost) => T): T {
    return this.sessionSwap.withinSync(session, () => action(this.executor.unitEditHost()));
  }

  /** Force a path to root:root 0440 — visudo's own guarantee for every
   *  sudoers-family file it installs, independent of the editing
   *  session's umask. */
  setSudoersFilePermissions(path: string): void {
    this.executor.vfs.chown(path, 0, 0);
    this.executor.vfs.chmod(path, 0o440);
  }

  /** Per-session variant of deleteFileFromEditor (used by editor swap/lock file cleanup). */
  deleteFileFromEditorInSession(path: string, session: LinuxShellSession): boolean {
    if (session.disposed) return this.deleteFileFromEditor(path);
    const absPath = this.executor.vfs.normalizePath(path, session.cwd);
    return this.executor.vfs.deleteFile(absPath);
  }
}

registerDeviceFamily('LinuxMachine', LinuxMachine);
