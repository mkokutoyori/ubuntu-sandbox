/**
 * WindowsPC - Windows workstation with cmd.exe terminal
 *
 * Extends EndHost (which provides the full L2/L3 network stack).
 * Delegates command execution to modular handlers under windows/.
 *
 * Architecture follows linux/LinuxPC.ts pattern:
 *   - WindowsFileSystem (VFS) in windows/WindowsFileSystem.ts
 *   - Network commands in Win*.ts modules (WinIpconfig, WinNetsh, etc.)
 *   - File commands in WinFileCommands.ts + WinDir.ts
 *   - WindowsPC orchestrates both via context objects
 *
 * PowerShell is implemented as a sub-shell (ISubShell) at the terminal
 * session level, not at the device level. This device only handles cmd.exe.
 */

import type { TunInterface } from '@/network/sslvpn/VpnInterface';
import { fileTextOfWireString } from '@/crypto/encoding';
import { GAI_NO_NAME } from './NameResolution';
import { registerDeviceFamily } from './deviceFamilies';
import { ikePayloadLength } from '../ipsec/exchange/IkeWire';
import { launchedImage } from './windows/serviceImage';
import { logonPrograms, startupCommands } from './windows/StartupPrograms';
import { acceptsNtlmV1, lsaRunsProtected, sendsNtlmV1 } from './windows/NtlmPolicy';
import { schannelServerPolicy } from './windows/SchannelProtocols';
import { readRegistryValue } from './windows/registryValue';
import type { NetUtilityRun } from '@/terminal/commands/ListenerControlUtility';
import { DEFENDER_SERVICE, DefenderEngine } from './windows/defender/DefenderEngine';
import { DEFENDER_LOG, DEFENDER_SOURCE } from './windows/defender/DefenderEvents';
import { cmdMpCmdRun } from './windows/defender/WinMpCmdRun';
import type { WindowsDefaultShell } from '@/network/protocols/ssh/server/WindowsSshServerContext';
import { currentBuild, installedUpdates, updateBuildRevision } from './windows/updates/InstalledUpdates';
import { stealthModeHidesClosedPorts } from './windows/firewallStealthMode';
import {
  OPENSSH_REGISTRY_KEY, OPENSSH_SERVER_CAPABILITY, openSshCapabilityNamed, openSshInstalled, removeOpenSsh, type OpenSshHost,
} from './windows/openSshCapabilities';
import { imageShipsOpenSshServer } from './windows/openSshServerImage';
import { stripLocalQualifier } from './windows/LocalAccountName';
import type { SqlPlusRun } from '@/terminal/commands/sqlPlusInvocation';
import { windowsEchoData } from '../icmp/EchoPayload';
import { synProbeSegment, type TcpSegment } from '../tcp/types';
import { INTERNATIONAL_KEY, regionalFormatsFrom } from './windows/WindowsRegionalSettings';
import { ScriptedTerminalIO } from '@/network/protocols/ssh/session/ScriptedTerminalIO';
import type { SshSession } from '@/network/protocols/ssh/session/SshSession';
import type { TcpConnector } from '@/network/tcp/types';
import { execTerminalText } from '@/network/protocols/ssh/channels/ISshChannel';
import { proxyJumpRoute } from '@/network/protocols/ssh/client/ProxyJumpRoute';
import { PROXY_CLOSED, tunnelThrough } from './linux/network/SshProxyJump';
import { WindowsSftpFSAdapter } from '@/network/protocols/ssh/sftp/WindowsSftpFSAdapter';
import { SftpWireSession } from '@/network/protocols/ssh/sftp/SftpWireSession';
import { attachSftpServer } from '@/network/protocols/ssh/sftp/server/LocalSftpServer';
import { sftpProgramOf } from '@/network/protocols/ssh/server/SftpServicePlan';
import { SshUserContext } from '@/network/protocols/ssh/SshUserContext';
import { ADMINISTRATORS_OWNER, accessDenied, accessIdentities, guardedFileSystem, mayChangePermissions, mayReadPermissions, principalOf, type FsPrincipal, type FsRight } from './windows/WindowsFsAccess';
import type { RegistryRight, RegistrySecurity } from './windows/RegistryAccess';
import { fileSddl, ownedFileSddl, registryKeySddl, type SidLookup } from './windows/FileSddl';
import { posixClientFlags, seedWindowsOpenSshFiles } from './windows/WindowsOpenSshFiles';
import { keygenAgentOf } from '@/network/protocols/ssh/keygen/KeygenAgentPort';
import { verboseConnectionOf, verboseTranscript, windowsClient } from '@/network/protocols/ssh/client/ConnectionTranscript';
import { configFileFailure, missingIdentityWarnings, resolveClientInvocation, splitSshCommandLine, windowsClientLayout, type ClientInvocation } from '@/network/protocols/ssh/client/SshClientInvocation';
import { sshClientAlgorithms, sshClientAuthentication } from '@/network/protocols/ssh/SshConnectOptions';
import { strerror } from '@/network/core/Errno';
import { ZonedDate } from '@/network/core/time/ZonedDate';
import { parseDialAddress } from '@/network/tcp/dial';
import type { SocketConnection } from '@/powershell/providers/PSProviders';
import { likeDate } from '@/powershell/runtime/dotnetDateTime';
import { simulationDate, simulationNowMs } from '@/network/core/SystemClock';

import { WINDOWS_DHCP_CLIENT_PERSONALITY } from '../dhcp/DhcpClientPersonality';
import { EndHost, type RouteRemovalFilter } from './EndHost';
import type { TraceHopHooks } from './host/traceHops';
import { LacpAgent } from '@/network/lacp/LacpAgent';
import type { NicTeam, TeamMember, TeamNic } from './windows/WindowsNicTeam';
import {
  lbAlgorithmToLoadBalance, primaryTeamNic, defaultTeamNicName,
} from './windows/WindowsNicTeam';
import { selectBundleMember } from '@/network/lacp/loadBalance';
import type { EthernetFrame } from '../core/types';
import { MACAddress } from '../core/types';
import { NetAdapterRssStore } from './windows/netAdapterRss';
import { toDisplayName, adapterIfIndex, LOOPBACK_IFINDEX } from './windows/WindowsInterfaceNaming';
import { interfaceGuidFor } from './host/hardware/HardwareIdentity';
import type { WindowsAdapterIdentity } from './windows/netAdapter';
import { NetworkAdapter } from './host/hardware';
import {
  MULTIPLEXOR_DRIVER, adapterNameProblem, adapterNameTaken, identityOfPort,
  windowsInterfaceDescription,
} from './windows/netAdapter';
import { NtpAgent, type NtpHost } from '../ntp/NtpAgent';
import { UDP_PORT_NTP } from '../ntp/types';
import { W32TimeService } from './windows/W32TimeService';
import { runW32tm } from './windows/WinW32tm';
import { simulatedWait } from '../core/SimulatedWait';
import { DEFAULT_CACHE_LIMITS, DnsCache, type DnsCacheLimits } from '../dns/resolver/DnsCache';
import { RRType } from '../dns/wire/RRType';
import { WindowsDnsClientSettings } from './windows/dnsClientSettings';
import { parseDohTemplate, type DnsHttpsPlan } from '../dns/transport/DnsHttpsTransport';
import { devolvedSuffixes, nrptRuleFor } from './windows/dnsClient';
import type { DnsMessage } from '../dns/wire/DnsMessage';
import type { ARecordData, AaaaRecordData, PtrRecordData, ResourceRecord } from '../dns/wire/ResourceRecord';
import { ptrQName, resourceRecordToLegacyRecord, rrTypeFromName } from '../dns/compat/DnsWireCompat';
import type { UserAccountHost } from '../equipment/HostCapabilities';
import { Port } from '../hardware/Port';
import { IPAddress, IPv6Address, SubnetMask, DeviceType, type IPv4Packet, type IPv6Packet, type ICMPPacket, type ICMPv6Packet, IP_PROTO_TCP, IP_PROTO_UDP, IP_PROTO_ICMP, IP_PROTO_ICMPV6, createIPv4Packet, icmpTypeNumber, icmpv6TypeNumber } from '../core/types';
import { isICMPv6ErrorMessage } from '../core/IcmpErrors';
import { ipv6PacketBytes } from '../layers/internet/Ipv6Ingress';
import { runSshd, type SshdDaemonRequest } from '../protocols/ssh/server/SshdCommand';
import { WINDOWS_SSHD_PROFILE } from '../protocols/ssh/server/SshdDump';
import { WindowsSshServerContext, windowsPathOf, SSHD_EXECUTABLE, withSshdProcess } from '../protocols/ssh/server/WindowsSshServerContext';
import { SshInteractiveShell } from '../protocols/ssh/server/SshInteractiveShell';
import { SshServerHandler } from '../protocols/ssh/server/SshServerHandler';
import type { TcpStream } from '../tcp/types';
import {
  TelnetClientSession, type TelnetClientTransport,
} from '../protocols/telnet/TelnetClientSession';
import { DUAL_STACK, wildcardAddressOf } from '../tcp/TcpStack';
import type { TcpSocket } from '../tcp/TcpStack';
import type { ListenerIdentity } from '../tcp/ListenerSocketSink';
import { CrossVendorSshHost } from '../protocols/ssh/server/CrossVendorSshHost';
import { WindowsUserManagerAuthority } from './windows/network/WindowsUserManagerAuthority';
import type { WinWireTarget } from './windows/network/WindowsSshClient';
import { connectionClosedLine, remoteTerminalOptions } from '@/terminal/ssh/remoteTerminal';
import {
  openWireSshConnection, silentConnectIo, relayScriptedShell, wireReachOutcomeRetransmitting, resolveSshTarget,
  type DialledSsh,
} from '@/terminal/ssh/wireSshLogin';
import { sshReplyWithoutSession } from '@/network/protocols/ssh/SshClientCommandLine';
import { parseSshArgs } from '@/terminal/sessions/sshArgs';
import { OPENSSH_WINDOWS_8_6 } from '@/network/protocols/ssh/OpenSshRelease';
import { WINDOWS_TELNET, telnetWireFailure } from '@/terminal/subshells/telnetDialect';
import { isOk } from '@/network/protocols/ssh/Result';
import { installDefaultShells } from '@/shell/registerDefaults';
import '@/shell/windowsShells';
import { SshAgent } from '@/network/protocols/ssh/SshAgent';
import { LocalAgentPort, type AgentPort } from '@/network/protocols/ssh/agent/AgentService';
import {
  runSshKeygenCommand, runSshKeygenInteractive, type SshKeygenHost, type SshKeygenTerminal,
} from '@/network/protocols/ssh/SshKeygenCommand';
import {
  runSshAddCommand, runSshAddOnTerminal, runSshAgentCommand, type SshAgentHost,
} from '@/network/protocols/ssh/SshAgentCommands';
import { runSshKeyscanCommand } from '@/network/protocols/ssh/SshKeyscanCommand';
import { probeSshHostKey } from '@/network/protocols/ssh/SshHostKeyProbe';
import { SftpLocalPort } from '@/network/protocols/ssh/sftp/client/SftpLocalPort';
import type { ITerminalIO } from '@/network/protocols/ssh/session/TerminalSshInteractionHandler';
import { runSftpCommand, SftpClientSession, type SftpCommandHost } from '@/network/protocols/ssh/sftp/client/SftpClientCommand';
import type { SftpPacketChannel } from '@/network/protocols/ssh/sftp/client/SftpWireClient';
import { sshPathOfWindowsPath } from '@/network/protocols/ssh/localFs/WindowsSshLocalFs';
import { sshLocalFsFor } from '@/network/protocols/ssh/localFs/sshLocalFsFor';
import { WireSftpFileSystem } from '@/network/protocols/ssh/sftp/WireSftpFileSystem';
import { OPENSSH_SSH, sshWireFailureLine } from '@/terminal/ssh/sshDialect';
import { runScpClient, type ScpClientHost } from '@/network/protocols/ssh/scp/ScpClientCommand';
import { splitCmdArgs, separateCommandWord } from './windows/cmdline';
import { BatchInterpreter } from '@/cmd/interpreter/BatchInterpreter';
import { createWindowsBatchHost } from './windows/WindowsBatchHost';
import { WindowsAccountsPolicy } from './windows/security/WindowsAccountsPolicy';
import { SPECIAL_LOGON_PRIVILEGES, UserRightsAssignment } from './windows/security/UserRights';
import { SYSTEM_LOGON_PRIVILEGES } from './windows/eventlog/BootEvents';
import { ADMINISTRATORS_SID, buildLogonToken, isBuiltinAdministrator, isBuiltinAlias, type AccessToken, type TokenLogon } from './windows/security/AccessToken';
import { UAC_POLICY_KEY, tokenIsFiltered, uacSettingsFrom, type UacSettings } from './windows/security/UacPolicy';
import { askForElevation, elevationDemandOf, type ElevationAnswer, type ElevationPrompt } from './windows/security/ElevationConsent';
import { DoskeyTable } from './windows/cli/DoskeyTable';
import { runPowerShellShim, createShimState, powerShellProcessPolicy, powerShellProcessScript, POWERSHELL_BAD_COMMAND_LINE, type PsShimState } from './windows/PowerShellCmdShim';
import { PSInterpreter, PSRuntimeError, createClientCmdletOverlay } from '@/powershell/interpreter/PSInterpreter';
import { answeredOrStopped, NativeCommandNeedsAsync, PendingHostStep, translateNativeAnswer, nativeNotRecognized, quoteNativeArgument, type ReplayAwait, type StartedWork } from '@/powershell/nativeAsync';
import { createWindowsPSProviders } from '@/powershell/providers/WindowsPSProviders';
import { PROCESS_POLICY_VARIABLE, type ExecutionPolicy } from '@/powershell/executionPolicy';
import { VpnPhonebook, type PhonebookScope } from './windows/vpnPhonebook';
import { RasDialer, type RasHost } from './windows/ras/RasDialer';
import { openConnectOnConsole, OPENCONNECT_DIRECTORY, runOpenConnect, type OpenConnectMachine } from './windows/openconnect/OpenConnectProgram';
import type { VpnClientHandoff } from './linux/InteractiveHandoff';
import { runRasdial } from './windows/ras/rasdialCommand';
import type { WinCommandContext, RouteEntry, TracerouteHop } from './windows/WinCommandExecutor';
import type { CommandInput, WinFileCommandContext } from './windows/WinFileCommands';
import { cmdCopy, cmdMove } from './windows/WinCopy';
import { cmdXcopy } from './windows/WinXcopy';
import { cmdRobocopy } from './windows/WinRobocopy';
import { logonFailureCode } from './windows/LogonFailureCode';
import type { TaskAccounts } from './windows/ScheduledTaskLogon';
import { cmdTakeown, remoteTakeown, type TakeownContext } from './windows/WinTakeown';
import { WindowsFileSystem, type AuditedRight, type FileAccessAuditor, type FileActor, type WinSecurityDescriptor } from './windows/WindowsFileSystem';
import { firstReleaseMs } from './windows/updates/WindowsReleases';
import { HostsFile } from './HostsFile';
import { LlmnrAgent } from '../llmnr/LlmnrAgent';
import { LLMNR_RECORD_TTL } from '../llmnr/types';
import { MdnsAgent } from '../mdns/MdnsAgent';
import { MDNS_RECORD_TTL } from '../mdns/types';
import {
  isLlmnrEnabled, isMdnsEnabled, type DnsClientQueryOptions,
} from './windows/WinDnsClientPolicy';
import {
  isScriptBlockLoggingEnabled, isScriptBlockInvocationLoggingEnabled, SCRIPT_BLOCK_INVOCATION_STARTED, SCRIPT_BLOCK_INVOCATION_COMPLETED,
  isTranscriptionEnabled, isInvocationHeaderEnabled, invocationHeader, minimalTranscriptHeader, transcriptEpilogue, transcriptDirectory,
  transcriptFileName, transcriptHeader, scriptBlockId, type TranscriptHeaderFields,
  POWERSHELL_OPERATIONAL_LOG, POWERSHELL_PROVIDER, SCRIPT_BLOCK_LOGGED, PIPELINE_EXECUTION_DETAIL,
  loggedModuleNames, moduleIsLogged, pipelineExecutionDetailMessage,
} from './windows/WinPowerShellLogging';
import { userConfigPath, type PowerShellPolicySource } from '@/powershell/policySettings';
import { POWERSHELL_PROCESS_ID, POWERSHELL_HOST_APPLICATION } from '@/powershell/runtime/PSEnvironment';
import { moduleOfCommand, positionalParameterNames, pipelineParameterName, pipelinePropertyParameterNames, canonicalCommandName } from './windows/PowerShellModuleExports';
import type { PipelineAuditPort } from './windows/PipelineAuditPort';
import type { TranscriptPort } from './windows/TranscriptPort';
import { WindowsShellSession } from './windows/shell/WindowsShellSession';
import { RIGHT_CHECKED_LOGONS, WindowsUserManager, domainAccountNames, isSystemAccount, SYSTEM_TOKEN_SIDS, WELL_KNOWN_GROUP_SIDS } from './windows/WindowsUserManager';
import { WindowsSecurityAudit } from './windows/WindowsSecurityAudit';
import { cmdNbtstat } from './windows/WinNbtstat';
import type { NetbiosName } from '@/network/netbios/NetbiosNamePacket';
import {
  NETBIOS_NAME_PORT, NetbiosNameService, SUFFIX_DOMAIN_CONTROLLERS, SUFFIX_FILE_SERVER, SUFFIX_WORKSTATION, type NetbiosInterface,
} from '@/network/netbios/NetbiosNameService';
import type { DirectoryStore, FsmoRole } from './windows/server/ad/DirectoryStore';
import { ENDPOINT_MAPPER_PORT, serveEndpointMapper } from '../dcerpc/EndpointMapper';
import { serveRpcInterfaces } from '../dcerpc/RpcServer';
import { LSASS_IMAGE, LSASS_RPC_PORT, systemRpcServers, WindowsRpcServers } from './windows/WindowsRpcServers';
import { AD_WEB_SERVICES_PORT, closeOnUnreadableRequest, greetWithRpcOverHttp, KPASSWD_PORT, RPC_OVER_HTTP_ENDPOINT_MAPPER_PORT } from './windows/server/ad/domainControllerPorts';
import { accountNameOf, principalKeyAmong, type PrincipalKey } from './windows/PrincipalName';
import { createAuditIdentity, SYSTEM_SID, WELL_KNOWN_ACCOUNT_SIDS, type AuditDomainView } from './windows/eventlog/AuditIdentity';
import { NTLM_NETWORK_LOGON, type WindowsLogonDetails, type WindowsLogonEventPayload, type WindowsLogonFailureCause } from './windows/events';
import { WindowsSecurityAuditProjection, type FirewallStartState } from './windows/WindowsSecurityAuditProjection';
import { WindowsEventLogProjection } from './windows/WindowsEventLogProjection';
import { WindowsServicePortProjection, type WindowsEndpointDeclaration } from './windows/WindowsServicePortProjection';
import { TcpSocketStateProjection } from '@/network/tcp/TcpSocketStateProjection';
import { PortProxyTable } from './windows/PortProxyTable';
import { PrefixPolicyStore } from './windows/PrefixPolicyStore';
import type { DestinationPolicy } from '../layers/internet/DestinationSelection';
import { PortProxyEndpoint } from './windows/PortProxyEndpoint';
import { isBuiltinServiceAccount, ServiceControlError, WindowsServiceManager } from './windows/WindowsServiceManager';
import { WindowsAuditPolicy, cmdAuditpol } from './windows/WindowsAuditPolicy';
import { cmdSecedit } from './windows/security/WinSecedit';
import { WindowsWinRmConfig, WINRM_FIREWALL_RULES, WINRM_HTTP_PORT, WINRM_HTTPS_PORT, type WinRmTransport } from './windows/WindowsWinRmConfig';
import { cmdWinrm } from './windows/WinRmCommand';
import { SYSTEM_PID, WindowsProcessManager } from './windows/WindowsProcessManager';
import { defaultHostClockPort, type HostClockPort } from '../core/time/HostClockPort';
import { PathClock } from '../core/time/PathClock';
import { PSRegistryProvider, classicEventSources, parseRegistryAddress, WINDOWS_CLIENT_PRODUCT_IDENTITY, WINDOWS_SERVER_PRODUCT_IDENTITY, type RegistryAddress, type RegistryValue, type RegistryValueChange } from './windows/PSRegistryProvider';
import { PSEventLogProvider } from './windows/PSEventLogProvider';
import { cmdHelp } from './windows/WinHelp';
import { cmdIpconfig } from './windows/WinIpconfig';
import { cmdNetsh } from './windows/WinNetsh';
import { cmdPing, pingExitCode, planWinPingStream } from './windows/WinPing';
import { cmdArp } from './windows/WinArp';
import { cmdGetmac } from './windows/WinGetmac';
import { REMOTE_CAPABLE_COMMANDS, extractRemoteTarget, credentialWithoutComputer, invalidSyntax, type RemoteTarget } from './windows/WinRemoteTarget';
import { findInvalidWindowsArgument, GPRESULT_SWITCHES, invalidArgumentError, SYSTEMINFO_SWITCHES } from './windows/WinSwitchGuard';
import { cmdTracert, tracertHostOf, type TracertHost } from './windows/WinTracert';
import { cmdRoute } from './windows/WinRoute';
import { cmdWevtutil } from './windows/WinWevtutil';
import { cmdVssadmin, type VssadminMachine } from './windows/backup/WinVssadmin';
import { cmdWbadmin, type WbadminMachine } from './windows/backup/WinWbadmin';
import { ShadowCopyStore } from './windows/backup/ShadowCopyStore';
import { WindowsImageBackup } from './windows/backup/WindowsImageBackup';
import { WindowsSystemState } from './windows/backup/SystemState';
import { cmdWhoami } from './windows/WinWhoami';
import { cmdNetHelpmsg, systemError } from './windows/WinNetMessages';
import { cmdNetUser, cmdNetLocalgroup, cmdNetGroup, type NetUserContext } from './windows/WinNetUser';
import { renderTaskDefinition } from './windows/ScheduledTaskDefinition';
import { scheduledTaskOf, snapshotScheduledTask, type ScheduledTaskSnapshot } from './windows/ScheduledTaskSnapshot';
import type { DirectoryAuditPort } from './windows/DirectoryAuditPort';
import { cmdIcacls } from './windows/WinIcacls';
import { cmdTasklist as cmdTasklistDynamic } from './windows/WinTasklist';
import { cmdTaskkill } from './windows/WinTaskkill';
import { cmdSc } from './windows/WinSc';
import { cmdNetStart, cmdNetStop } from './windows/WinNetStart';
import {
  cmdNetUse, establishMapping, nextFreeDrive, observedMappingStatus, plainNetworkError, releaseMapping, restorePersistentMappings, type NetUseEntry,
} from './windows/WinNetUse';
import { NetworkDrive } from './windows/NetworkDrive';
import { RemoteVolumeError, type RemoteVolume } from './windows/RemoteVolume';
import { cmdNetView } from './windows/WinNetView';
import { requestDfsReferral, requestShareEnum } from './windows/server/smb/SmbClient';
import { hostRegistrationRequest } from './windows/domain/DnsHostRegistration';
import { sendDynamicUpdate } from '@/network/dns/update/DynamicUpdateClient';
import { DnsRcode } from '@/network/dns/wire/DnsHeaderFlags';
import { cmdNetShare } from './windows/WinNetShare';
import { SmbShareTable } from './windows/server/smb/SmbShareTable';
import { SmbSessionTable } from './windows/server/smb/SmbSessionTable';
import { SmbServerHandler } from './windows/server/smb/SmbServer';
import { dialSmbShare, type SmbDialResult, type SmbMappingRequirements } from './windows/server/smb/SmbClient';
import { WinRmServerHandler } from './windows/server/winrm/WinRmServer';
import { parseSubscriptionXml, type WecSubscription } from './windows/server/wec/WecSubscription';
import { LdapServerHandler } from './windows/server/ad/ldap/LdapServer';
import { DirectoryWriteAccess } from './windows/server/ad/ldap/DirectoryWriteAccess';
import { DirectoryWriteAudit } from './windows/server/ad/ldap/DirectoryWriteAudit';
import { selfSignedLdapCert } from './windows/server/ad/ldap/ldapStartTls';
import { dialLdap } from './windows/server/ad/ldap/LdapClient';
import { parseFilter as parseLdapFilter } from './windows/server/ad/ldap/LdapFilterString';
import { LDAP_PORT } from '@/network/ldap/openldap/ldapUrl';
import { getForestForDomain } from './windows/server/ad/forest/Forest';
import { rankOfDomainMode, rankOfForestMode } from './windows/server/ad/adFunctionalLevels';
import { operationMasterRoleHolder, performDirectoryOperation } from './windows/server/ad/ldap/directoryOperations';
import { verifyApReq } from '@/network/kerberos/ApReqVerifier';
import { KdcSessionHandler } from '@/network/kerberos/KdcSession';
import { dialKdc, buildApReq } from '@/network/kerberos/KerberosClient';
import { KU_AP_REQ_AUTHENTICATOR } from '@/network/kerberos/crypto';
import { KDC_OPT_FORWARDABLE, KDC_OPT_RENEWABLE, principalName, PrincipalNameType, type PrincipalName } from '@/network/kerberos/types';
import { KerberosTicketCache, type CachedTicket } from '@/network/kerberos/KerberosTicketCache';
import { KerberosSignalStore } from '@/network/kerberos/observables';
import { KerberosSignalRefreshActor } from '@/network/kerberos/actors/KerberosSignalRefreshActor';
import {
  ReplicationServerHandler, DIRECTORY_REPLICATION_INTERFACE, pullReplication, queryRemoteReplicationStatus, triggerRemotePull, setRemoteOption, notifySyncNow,
  type ReplicationPullResult, type ReplicationLogEntry,
} from './windows/server/ad/replication/ReplicationSession';
import { encodeHighWatermarkVector } from './windows/server/ad/replication/HighWatermarkVector';
import { parseDN } from './windows/server/ad/ldap/LdapDN';
import { NTDS_OPTION_NAMES, ntdsOptionBits, type NtdsOption } from './windows/WinRepadmin';
import { ReplicationSignalStore } from './windows/server/ad/replication/observables';
import { ReplicationSignalRefreshActor } from './windows/server/ad/replication/actors/ReplicationSignalRefreshActor';
import { AdcsSignalStore } from './windows/server/adcs/observables';
import { AdcsSignalRefreshActor } from './windows/server/adcs/actors/AdcsSignalRefreshActor';
import { RdpSignalStore } from './windows/server/rdp/observables';
import { RdpSignalRefreshActor } from './windows/server/rdp/actors/RdpSignalRefreshActor';
import { ClusterSignalStore } from './windows/server/cluster/observables';
import { ClusterSignalRefreshActor } from './windows/server/cluster/actors/ClusterSignalRefreshActor';
import { DfsSignalStore } from './windows/server/dfs/observables';
import { DfsSignalRefreshActor } from './windows/server/dfs/actors/DfsSignalRefreshActor';
import { ERROR_ACCESS_DENIED, ERROR_WSMAN_CANNOT_CONNECT, winRmJournal, type WinRmJournal } from './windows/server/winrm/WinRmEvents';
import { pushForwardedEvent, WINRM_ACCESS_DENIED, WINRM_BAD_CREDENTIALS, WINRM_CANNOT_CONNECT, WINRM_ADDRESS_NEEDS_CREDENTIAL, WINRM_NAME_NOT_RESOLVED, WINRM_UNTRUSTED_HOST, type WinRmConnectionRequest, runWinRmRequest, type WinRmRunResult, WinRmRunspace, type WinRmRunspaceOpening} from './windows/server/winrm/WinRmClient';
import { decodeInvocation, encodeItems } from '@/powershell/remoting/RemoteInvocation';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { askToContinue, type ContinueRequest } from '@/powershell/credential/ChoicePrompt';
import { askForCredential, type CredentialRequest } from '@/powershell/credential/CredentialRequest';
import type { RemoteScript, RemoteStreamItem } from '@/powershell/runtime/PSRuntime';
import type { EnteredPSSession } from '@/powershell/remoting/EnteredPSSession';
import type { WinRmIdentity, WinRmCommandResult } from './windows/server/winrm/WinRmServer';
import type { WinRmShellHost } from './windows/server/winrm/WinRmShell';
import { peerLiveness } from '@/network/protocols/ssh/sessionLiveness';
// WEC collector discovery is an explicit non-objective of
// docs/PRD-Frame-Only-Refactor.md §2.2, inherited from docs/PRD-Wecutil.md
// §2.2. Not pending work.
// eslint-disable-next-line no-restricted-imports
import { EquipmentRegistry } from '../equipment/EquipmentRegistry';
import type { EventLogEntry } from './windows/PSEventLogProvider';
import { type DomainMembership, type DomainPrincipal, type DomainPrincipals, type DomainSession, DomainTokenIdentity, type GroupPolicyClientState, type GroupPolicySource, type WindowsDomainState, parseDomainQualifiedUser } from './windows/domain/DomainTypes';
import { joinDomain, type DomainJoinResult } from './windows/domain/DomainJoinClient';
import { DOMAIN_CONTROLLERS, expandTokenIdentity, logonDomainUser, tokenIdentitySids, lookupDomainSession, lookupDomainPrincipal } from './windows/domain/DomainLogonClient';
import { policyAudience, type PolicyAudience } from './windows/server/ad/gpoSecurity';
import { pullGroupPolicy } from './windows/domain/GpoPullClient';
import { renderGroupPolicyResult } from './windows/domain/GroupPolicyResultReport';
import { domainRoleOf, osConfigurationName, type WindowsDomainRole } from './windows/domain/DomainRole';
import { processLapsPolicy } from './windows/laps/LapsClient';
import { isLapsAttribute } from './windows/laps/LapsAttributes';
import { LapsDirectory } from './windows/laps/LapsDirectory';
import { httpCertificateBindings } from './windows/server/iis/HttpCertificateBinding';
import { BitLockerVolumes } from './windows/bitlocker/BitLockerVolumes';
import { BITLOCKER_LOG, BITLOCKER_PROVIDER } from './windows/bitlocker/BitLockerLog';
import { runManageBde } from './windows/bitlocker/ManageBde';
import { LAPS_POLICY_KEY } from './windows/laps/LapsPolicy';
import { LAPS_OPERATIONAL_LOG, LAPS_PROVIDER } from './windows/laps/LapsEvents';
import { GROUP_POLICY_SYSTEM_KEY, backgroundRefreshDisabled, refreshDelayMs } from './windows/domain/GroupPolicyRefresh';
import { resetComputerSecretOverWire, removeComputerAccountOverWire, renameComputerAccountOverWire } from './windows/domain/ComputerSecureChannelClient';
import { randomSecret } from '@/network/kerberos/crypto';
import type { KerberosServiceIdentity } from '@/network/kerberos/ApReqVerifier';
import { parseCurlArgs } from '@/network/http/curl/CurlArgs';
import { certToPem, privateKeyToPem } from '@/network/pki/pem';
import { parseCurlUrl, performCurlRequest } from '@/network/http/curl/CurlTransfer';
import type { WebRequestOptions, WebRequestResult } from '@/network/devices/windows/webRequest';
import { SmtpClientSession } from '@/network/smtp/SmtpClientSession';
import type { GpoSettings } from './windows/server/ad/AdTypes';
import { normalisedPolicyKey } from './windows/server/ad/AdTypes';
import { cmdNltest, cmdDcdiag, cmdKlist } from './windows/WinDomainDiag';
import { discoverDc, readClientSiteName } from './windows/domain/DcHostnameDiscovery';
import { directoryOfController, type DomainDirectory } from './windows/domain/DomainAccountQueries';
import { listDomainControllers, openMemberDirectory, readDomainAccount } from './windows/domain/MemberDirectoryQueries';
import { locateDomainController, type DnsRecordLookup } from './windows/domain/DcLocator';
import { cmdRepadmin, type DirectoryReplicationStatus, type RepadminContext } from './windows/WinRepadmin';
import type { EntryReplMeta } from './windows/server/ad/ldap/DirectoryTree';
import { directoryNamingContexts } from './windows/server/ad/replication/ReplicationNeighbors';
import { cmdDnscmd } from './windows/WinDnscmd';
import { cmdCertreq, type CertReqContext } from './windows/WinCertReq';
import { formatDotNetDate } from '@/powershell/runtime/dotnetDateFormat';
import { certificateThumbprint } from '@/network/pki/thumbprint';
import { cmdCertutil } from './windows/WinCertutil';
import { cmdDsregcmd } from './windows/WinDsregcmd';
import { WindowsCertStore } from './windows/CertStore';
import { tlsServerStream } from '../tls/TlsServerStream';
import { TlsServerSession } from '../tls/TlsServerSession';
import { DFSR_PORT, DfsrServerHandler } from './windows/server/dfs/DfsReplicationGroup';
import { WindowsRdpConfig } from './windows/WindowsRdpConfig';
import { cmdLogoff, cmdQuerySession, cmdQueryUser, cmdTsdiscon, type RdpCommandContext, type RdpCommandResult } from './windows/WinRdpCommands';
import { PWSH_BANNER } from './windows/PSConstants';
import type { RdpCredentials } from './windows/server/rdp/CredSsp';
import { SERVICES_SESSION_ID, CONSOLE_SESSION_ID, type RdpSessionState } from './windows/server/rdp/RdpSession';
import { NETWORK_LOGON, REMOTE_INTERACTIVE_LOGON, RdpServerHandler } from './windows/server/rdp/RdpServer';
import { connectRdp, dialRdp, type RdpConnection, type RdpDialResult } from './windows/server/rdp/RdpClient';
import type { RdpDesktop, RdpDesktopScreen } from './windows/server/rdp/RdpMessages';
import { generateRsaKeyPair, type RsaKeyPair } from '@/crypto/rsa';
import { WindowsPowerControl, type PrivilegeExercise } from './windows/power/WindowsPowerControl';
import { WindowsUpdateAgent } from './windows/updates/WindowsUpdateAgent';
import { WSUS_PORT, WsusServerHandler } from './windows/server/wsus/WsusRole';
import { LPD_PORT, LpdServerHandler } from './windows/server/print/LpdTransport';
import { cmdLpr } from './windows/WinLpr';
import { WindowsLicensingState } from './windows/licensing/LicensingState';
import { cmdSlmgr } from './windows/WinSlmgr';
import { generateSelfSignedCertificate } from '@/network/pki/SelfSignedCertificate';
import { CertificateVerifier } from '@/network/pki/CertificateVerifier';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { resolveCurlName, type CurlHost, type CurlIpFamily } from '@/network/http/curl/CurlHost';
import { runCurl } from '@/network/http/curl/CurlEngine';
import { linkNeighbourOf, type ScanHost } from '@/network/scan/nmap/NmapProbes';
import { runNmap } from '@/network/scan/nmap/NmapRun';
import { cmdPrint } from './windows/WinPrint';
import { runRunasNonInteractive, runAsUser } from './windows/WinRunas';
import type { RunasHost, RunasUserLookup } from './windows/WinRunas';
import { WinNslookup, type WinNslookupEnvironment } from './windows/nslookup/WinNslookup';
import { DnsFailureLedger, type DnsLookupFailure } from './windows/dnsLookupFailure';
import type { NslookupInterpreter } from '../dns/tools/NslookupInterpreter';
import type { DnsQueryFn } from '../dns/compat/DnsWireCompat';
import { SessionWorkQueue } from './host/session/SessionWorkQueue';
import { SessionSwapWindow, type SwapWindowOptions } from './host/session/SessionSwapWindow';
import * as WinSys from './windows/WinSystemCommands';
import { hresultFromWin32 } from './windows/TaskResult';
import { whenReady, type Eventual } from '@/events/Eventual';
import { formatLocalTime } from './linux/system/SystemInfo';
import { windowsZoneNameAt, windowsZoneOf } from '../core/time/WindowsTimeZones';
import { TimeZone } from '../core/time/TimeZone';
import { isDaylightSavingAt, observesDaylightSaving, standardOffsetMinutes } from '../core/time/TimeZoneRegistry';
import { W32TIME_KEY } from './windows/W32TimeRegistry';
import { cmdReg as winCmdReg } from './windows/WinRegCommand';
import { cmdAssoc, cmdFtype } from './windows/WinAssoc';
import { cmdTzutil } from './windows/WinTzutil';
import { cmdEventcreate } from './windows/WinEventcreate';
import { cmdDir } from './windows/WinDir';
import { cmdWhere } from './windows/WinWhere';
import { programStem, shippedImagePath } from './windows/WinPrograms';
import { commandExitCode } from './windows/cmdExitCode';
import { cmdComp } from './windows/WinComp';
import { PATHPING_HELP, parseWinPathpingArgs, runPathping } from './windows/WinPathping';
import { cmdFsutil } from './windows/Fsutil';
import type { WmiHost } from './windows/WmiClasses';
import { scanWords } from '@/terminal/completion/words';
import { CMD_COMPLETION_WORDS, completeWindowsPath, pathLooksLikeAPath } from './windows/PathCompletion';
import { CrossVendorRemoteShell } from '@/shell/CrossVendorRemoteShell';
import type { NetIPAddressEntry } from './windows/netIpAddress';
import type { NetRouteEntry } from './windows/netRoute';
import {
  type FirewallAddress, type FirewallPacketFacts, type NetFirewallDirection, type NetFirewallRuleEntry,
  firewallRuleMatches, profileSpecMatches, addressSetIsEmpty, type FirewallKeywordSets,
  firewallRuleKey,
} from './windows/netFirewallRule';
import {
  FIREWALL_OPERATIONAL_LOG, FIREWALL_PROVIDER, firewallProfileRecord, firewallRuleRecord, NETSH_IMAGE, WMI_PROVIDER_HOST,
  type FirewallLogRecord, type FirewallModifier, type FirewallRuleChange,
} from './windows/firewallOperationalLog';
import { FILE_AND_PRINTER_SHARING_GROUP, firewallRulesDisabledIn, seedBuiltInFirewallRules } from './windows/builtInFirewallRules';
import { appendFirewallLog, isFirewallLogged, type FirewallLogAction } from './windows/firewallLog';
import {
  type FirewallProfileName, type NetFirewallProfileRow,
  defaultActionFor, defaultFirewallProfiles, firewallIsOn, profileForNetworkCategory,
  rulesApplyTo,
} from './windows/netFirewallProfile';
import {
  cmdCd, cmdMkdir, cmdRmdir, cmdType,
  cmdRen, cmdDel, cmdTree, cmdTasklist,
  cmdAttrib, cmdFind, cmdFindstr, cmdMore, cmdFc,
  cmdSort, enterDirectory,
} from './windows/WinFileCommands';
import { directoryOfDrive, driveLetterOf, uncRootOf } from './windows/windowsPath';
import { oracleWantedBy } from '@/adapters/oracle/OraclePlatform';
import { installOracleClientHooks } from './linux/oracleClientHooks';
import { runOrapki } from '../oracle-net/orapki';
import { SmbServerConfiguration } from './windows/SmbServerConfiguration';
import { SmbClientConfiguration } from './windows/SmbClientConfiguration';
import type { SmbParameterStore } from './windows/SmbConfiguration';
import { windowsDialectRevision } from './windows/server/smb/SmbDialect';
import type { HostCapableDevice } from '@/network';
import { ERROR_BAD_NETPATH, ERROR_PATH_NOT_FOUND } from './windows/win32ErrorText';
import { DEFAULT_PROMPT, PROMPT_HELP, renderPrompt } from './windows/WinPrompt';
import { runNetstat, type NetstatMachine } from './windows/WinNetstat';
import { netstatStatistics } from './windows/WinNetstatStatistics';
import { showRoutePrint } from './windows/WinRoute';
import { snmpSnapshot } from '../layers/internet/SnmpSnapshot';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

/**
 * Parse a `findstr` filter from a piped command (`net user | findstr /i Full`).
 * Returns the active flags and the literal patterns. Multi-token patterns
 * separated by spaces are split into individual `OR` patterns to mirror real
 * `findstr` behaviour (use `/C:"..."` to force a single literal substring).
 */
/** Le pas du planificateur de tâches — la minute, comme sous Windows. */
const LANMAN_SERVER_PARAMETERS = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters';
const LANMAN_WORKSTATION_PARAMETERS = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters';
const TASK_TICK_MS = 60_000;
const S4U_LOGON: WindowsLogonDetails = {
  processName: SSHD_EXECUTABLE, logonProcess: 'sshd', authenticationPackage: 'MICROSOFT_AUTHENTICATION_PACKAGE_V1_0',
};
const DNS_CLIENT_SERVICE = 'Dnscache';
const IKE_EXTENSION_SERVICE = 'IKEEXT';

/**
 * `ReferenceId` a la mode Windows : l'adresse en hexadecimal suivie de
 * sa forme pointee — la meme adresse ecrite deux fois, pas deux faits.
 */
function w32ReferenceId(ref: string): string {
  if (!ref || ref === '.INIT.') return '0x00000000 (unspecified)';
  if (/^[A-Za-z0-9]{1,4}$/.test(ref)) {
    const hex = Array.from(ref.padEnd(4, '\0')).map((c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join('');
    return `0x${hex} (source name:  ${ref})`;
  }
  if (IPAddress.tryParse(ref) === null) return `0x00000000 (${ref})`;
  const hex = ref.split('.')
    .map((o) => parseInt(o, 10).toString(16).toUpperCase().padStart(2, '0')).join('');
  return `0x${hex} (source IP:  ${ref})`;
}

const NETBIOS_SESSION_PORT = 139;
const NETBIOS_DISABLED = 2;
const NETBIOS_IP_NOT_ENABLED = 84;
const NETBIOS_ACCESS_DENIED = 91;

function netbiosInterfaceKey(interfaceGuid: string): string {
  return `HKLM:\\SYSTEM\\CurrentControlSet\\Services\\NetBT\\Parameters\\Interfaces\\Tcpip_${interfaceGuid}`;
}

const UDP_FLOW_IDLE_MS = 60_000;
const ECHO_REQUEST_OF: Readonly<Record<number, number>> = {
  [IP_PROTO_ICMP]: icmpTypeNumber('echo-request'), [IP_PROTO_ICMPV6]: icmpv6TypeNumber('echo-request'),
};

interface FilteredPacket {
  readonly protocolNumber: number;
  readonly source: FirewallAddress;
  readonly destination: FirewallAddress;
  readonly sourcePort: number;
  readonly destinationPort: number;
  readonly bytes: number;
  readonly segment: TcpSegment | null;
  readonly icmpType?: number;
  readonly icmpCode?: number;
  readonly echoReply?: boolean;
  readonly icmpError?: boolean;
}

function seededFirewallRules(): Map<string, NetFirewallRuleEntry> {
  const store = new Map<string, NetFirewallRuleEntry>();
  seedBuiltInFirewallRules(store);
  return store;
}

const STATUS_CONTROL_C_EXIT = -1073741510;
const EXIT_PSSESSION = /^\s*(?:exit-pssession|exsn|exit)\s*$/i;

const WINDOWS_CLIENT_MAX_CACHE_TTL_SECONDS = 86400;
const WINDOWS_CLIENT_MAX_NEGATIVE_CACHE_TTL_SECONDS = 900;
const WINDOWS_CLIENT_CACHE_LIMITS: DnsCacheLimits = {
  ...DEFAULT_CACHE_LIMITS,
  maxTtlSeconds: WINDOWS_CLIENT_MAX_CACHE_TTL_SECONDS,
  maxNegativeTtlSeconds: WINDOWS_CLIENT_MAX_NEGATIVE_CACHE_TTL_SECONDS,
};

const CLIENT_CERTIFICATE_PATH = '<in-memory client certificate>';

const ELEVATED_START_DIRECTORY = 'C:\\Windows\\System32';

interface WindowsShellBaseline {
  readonly cwd: string;
  readonly env: Map<string, string>;
  readonly account: string;
  readonly domainSession: DomainSession | null;
}

export interface ElevatedLaunch {
  readonly program: string;
  readonly commandArguments: string;
  readonly account: string;
}

function refusalSeenBy(offered: { username: string; password: string } | undefined, error: string): string {
  return offered === undefined && error === WINRM_BAD_CREDENTIALS ? WINRM_ACCESS_DENIED : error;
}

const SELF_ANNOUNCED_PROGRAMS = new Set(['powershell', 'pwsh']);
const LAPS_CYCLE_MS = 3_600_000;

interface DomainLogon {
  readonly tickets: KerberosTicketCache;
  readonly drives: Map<string, NetUseEntry>;
  readonly shares: Map<string, NetUseEntry>;
  readonly secret: string | null;
}

const leafName = (qualified: string): string => qualified.slice(qualified.indexOf('\\') + 1);

const auditedProcess = (actor: FileActor): { pid: number; name: string } => ({ pid: actor.pid ?? 0, name: actor.pid === SYSTEM_PID ? '' : actor.process });

type UnattendedLogon = 'batch' | 'service';

interface UnattendedSession {
  readonly account: string;
  readonly session: DomainSession | null;
  readonly failure: WindowsLogonFailureCause | null;
}

const TASK_SETTLE_TURNS = 1000;
const UNATTENDED_LOGON_TYPES: Readonly<Record<UnattendedLogon, number>> = { batch: 4, service: 5 };
const UNATTENDED_LOGON_PROCESS: Readonly<Record<UnattendedLogon, string>> = {
  batch: 'C:\\Windows\\System32\\svchost.exe', service: 'C:\\Windows\\System32\\services.exe',
};

export class WindowsPC extends EndHost implements UserAccountHost {
  protected override echoPayload(dataSize: number): readonly number[] {
    return windowsEchoData(dataSize);
  }

  protected readonly defaultTTL = 128;

  protected override registersOwnForwardDns(): boolean { return true; }

  /** DHCP event log for Windows Event Viewer */
  private dhcpEventLog: string[] = [];
  /** Track synced DHCP events to avoid duplicates */
  private trackedEvents: Set<string> = new Set();
  /** Virtual file system */
  private fs: WindowsFileSystem;
  /** Current working directory */
  private cwd: string = 'C:\\Users\\User';
  private readonly deviceDriveDirectories = new Map<string, string>();
  private readonly deviceDirectoryStack: string[] = [];
  /** Environment variables */
  private env: Map<string, string> = new Map();
  /** Exposes the env map so subshells (PS / cmd) share the same source.
   *  Reads are case-insensitive on Windows. */
  getEnvVars(): Map<string, string> {
    const merged = this.wellKnownEnv();
    for (const [k, v] of this.env) merged.set(k.toUpperCase(), v);
    return merged;
  }

  setEnvVar(name: string, value: string): void { this.env.set(name.toUpperCase(), value); }

  removeEnvVar(name: string): void { this.env.delete(name.toUpperCase()); }
  getEnvVar(name: string): string | undefined {
    const u = name.toUpperCase();
    for (const [k, v] of this.env) if (k.toUpperCase() === u) return v;
    return undefined;
  }
  /** Per-interface DNS configuration: portName → { servers, mode } */
  private dnsConfig: Map<string, { servers: string[]; mode: 'static' | 'dhcp' }> = new Map();
  /** Per-interface DHCP class id (option 60 vendor class), set via `ipconfig /setclassid`. */
  private dhcpClassIds: Map<string, string> = new Map();
  /** Per-interface DHCPv6 class id, set via `ipconfig /setclassid6`. */
  private dhcpClassIds6: Map<string, string> = new Map();
  readonly dnsCache = new DnsCache(() => this.getSystemClockMs(), () => WINDOWS_CLIENT_CACHE_LIMITS);
  /** DHCP client trace flag */
  private dhcpTraceEnabled: boolean = false;
  /** Primary DNS suffix (set via netsh dnsclient set global) */
  private dnsSuffix: string = '';
  /** User and group manager (access control / privileges) */
  private userMgr: WindowsUserManager;
  /** Domain-join state (`Add-Computer`/`netdom join`) — null while this machine is in a workgroup (PRD-Windows-Server.md §5 P6). */
  private domainMembership: DomainMembership | null = null;
  /** `Install-ADServiceAccount`'s local cache — real Windows retrieves and caches the gMSA/sMSA's managed password locally once authorized; `Test-ADServiceAccount` reflects whether that succeeded on THIS machine, not global directory state. Keyed by sAMAccountName (`<name>$`), lowercased. */
  private readonly installedServiceAccounts = new Set<string>();
  /** The active domain logon (`LAB\alice`/`alice@lab.local`), if any — distinct from `userMgr.currentUser`, which domain logon also updates for prompt/env-var purposes. */
  private domainSession: DomainSession | null = null;
  /** Real Kerberos ticket cache (PRD-Windows-Server-Advanced.md §5 P2) — populated by an actual AS exchange as a side effect of domain logon, backing `klist`. */
  private kerberosTicketCache: KerberosTicketCache = new KerberosTicketCache();
  /** One entry per `replicateFrom` cycle, annotated intra-/inter-site (PRD-Windows-Server-Advanced.md §5 P6) — this simulator's minimal stand-in for a real replication event log (full observability arrives at §5 P12). */
  /** `repadmin /options` (PRD-Repadmin.md P8) — this DC's NTDS Settings flags. `DISABLE_OUTBOUND_REPL`/`DISABLE_INBOUND_REPL` have a real causal effect on `ReplicationServerHandler`/`replicateFrom`; `IS_GC`/`DISABLE_SPN_REGISTRATION` are declarative storage only (§2.1 P8). */
  private readonly ntdsOptions = new Set<NtdsOption>();
  /** This DC's own StartTLS identity (PRD-Windows-Server-Advanced.md §5 P11) — lazily created once and reused across connections, mirroring a real DC's stable machine certificate. */
  private ldapStartTlsIdentity: { cert: X509Certificate; keyPair: { privateKey: PkiPrivateKey } } | null = null;
  /** Activation/licensing state (PRD-Windows-Server-Advanced.md §5 P21) — ships on every SKU; toggled via `slmgr /ipk`/`/ato`. */
  readonly licensing: WindowsLicensingState = new WindowsLicensingState();
  /** This host's own RDP TLS identity (§5 P17) — lazily created once, mirroring `ldapStartTlsIdentity`'s own convention. */
  private rdpTlsIdentity: ReturnType<typeof generateSelfSignedCertificate> | null = null;
  /**
   * Observable read-models (PRD-Windows-Server-Advanced.md §5 P12) — purely
   * additive, no existing behavior depends on these. `KdcSessionHandler`/
   * `ReplicationServerHandler`/`replicateFrom` only publish `kerberos.*`/
   * `replication.*` events; a `KerberosSignalRefreshActor`/
   * `ReplicationSignalRefreshActor` subscribing on this device's bus (see
   * `wireReactiveProjections`) is what actually feeds these stores.
   */
  private readonly kerberosSignals = new KerberosSignalStore();
  private readonly replicationSignals = new ReplicationSignalStore();
  private kerberosSignalActor: KerberosSignalRefreshActor | null = null;
  private replicationSignalActor: ReplicationSignalRefreshActor | null = null;
  /** PRD Phase 23 (§5 P23): same signal-store/refresh-actor convention, transverse to the new roles §5 P13-P22 named by the PRD (`adcs.*`/`rdp.*`/`cluster.*`/`dfs.*`). */
  private readonly adcsSignals = new AdcsSignalStore();
  private readonly rdpSignals = new RdpSignalStore();
  private readonly clusterSignals = new ClusterSignalStore();
  private readonly dfsSignals = new DfsSignalStore();
  private adcsSignalActor: AdcsSignalRefreshActor | null = null;
  private rdpSignalActor: RdpSignalRefreshActor | null = null;
  private clusterSignalActor: ClusterSignalRefreshActor | null = null;
  private dfsSignalActor: DfsSignalRefreshActor | null = null;
  /** `Cert:\LocalMachine\My` stand-in (PRD-Windows-Server-Advanced.md §5 P13/P14) — available on every Windows host, not just servers, matching real Windows' personal certificate store. */
  private readonly certStore = new WindowsCertStore();
  getCertStore(): WindowsCertStore { return this.certStore; }
  /** `Cert:\LocalMachine\Root` — the anchors outbound TLS clients on this host verify against. */
  private readonly trustedCAs: X509Certificate[] = [];
  trustOnce(cert: X509Certificate): void {
    const thumbprint = certificateThumbprint(cert);
    if (!this.trustedCAs.some(known => certificateThumbprint(known) === thumbprint)) this.addTrustedCertificateAuthority(cert);
  }

  private certificateRequestContext(): CertReqContext {
    return {
      adcs: this.svcMgr.getService('CertSvc')?.state === 'Running' || this.getAdcsRole()?.pendingAuthority() ? this.getAdcsRole() : null,
      certStore: this.certStore,
      hostname: this.getHostname(),
      files: {
        read: path => { const file = this.fs.readFile(path); return file.ok ? file.content ?? '' : null; },
        write: (path, content) => this.fs.createFile(path, content).ok,
        normalize: path => this.fs.normalizePath(path, this.cwd),
      },
      judge: cert => new CertificateVerifier({ trustAnchors: this.certificateAnchors(), clock: () => this.simulatedDate().getTime() })
        .diagnose(cert, undefined, this.certStore.listIntermediates()).reason,
      displayDate: epochMs => this.certificateDate(epochMs),
      setExitCode: code => { this.commandExitStatus = code; },
    };
  }

  private certificateDate(epochMs: number): string {
    const { shortDate, timeFormat } = regionalFormatsFrom(this.registry.getItemPropertyValues(INTERNATIONAL_KEY));
    return formatDotNetDate(ZonedDate.in(epochMs, this.identity.timezone), `${shortDate} ${timeFormat.replace(':ss', '')}`);
  }

  addTrustedCertificateAuthority(cert: X509Certificate): void {
    this.trustedCAs.push(cert);
  }
  getTrustedCertificateAuthorities(): readonly X509Certificate[] { return this.trustedCAs; }
  certificateAnchors(): readonly X509Certificate[] { return [...this.certStore.listDisallowed(), ...this.trustedCAs]; }
  removeTrustedCertificateAuthority(cert: X509Certificate): boolean {
    const index = this.trustedCAs.indexOf(cert);
    if (index < 0) return false;
    this.trustedCAs.splice(index, 1);
    return true;
  }

  protected override dohPlanFor(server: IPAddress | IPv6Address): DnsHttpsPlan | null {
    const address = server.toString().toLowerCase();
    const entry = this.dnsClientSettings.dohServers().find(
      (candidate) => candidate.autoUpgrade && candidate.serverAddress.toLowerCase() === address,
    );
    const target = entry === undefined ? null : parseDohTemplate(entry.dohTemplate);
    return entry === undefined || target === null
      ? null
      : { target, allowFallbackToUdp: entry.allowFallbackToUdp, anchors: this.certificateAnchors() };
  }
  /** LSA account policy mirrored by `net accounts`. */
  readonly accountsPolicy: WindowsAccountsPolicy = new WindowsAccountsPolicy();
  readonly userRights: UserRightsAssignment = new UserRightsAssignment(
    this.getDeviceType() === 'windows-server' ? 'server' : 'client', WELL_KNOWN_ACCOUNT_SIDS.guest,
  );
  /** cmd.exe doskey macro table. */
  readonly doskey: DoskeyTable = new DoskeyTable();
  /** Per-device PowerShell shim state (functions, aliases, vars). */
  readonly psShimState: PsShimState = createShimState();
  /** Lazy full PowerShell interpreter reused across `powershell -Command`. */
  private psInterpreter: PSInterpreter | null = null;

  readonly rsatCapabilities = new Set<string>();
  readonly cmdletOverlay = createClientCmdletOverlay();

  getWindowsEdition(): 'client' | 'server' { return 'client'; }

  private async runPowerShellCode(code: string, interpreter: PSInterpreter = this.getPowerShellInterpreter()): Promise<string> {
    interpreter.beginInteractive(code);
    for (;;) {
      try {
        return interpreter.resumeInteractive();
      } catch (e) {
        if (e instanceof PendingHostStep) await this.answerHostStep(interpreter, e);
        else if (e instanceof PSRuntimeError) return e.message;
        else throw e;
      }
    }
  }

  private async answerNativeCommand(interpreter: PSInterpreter, needed: NativeCommandNeedsAsync): Promise<void> {
    const answer = await this.runProgram(needed.commandLine, needed.stdin ?? undefined);
    interpreter.provideNativeResult({
      output: translateNativeAnswer(needed.command, answer.output),
      exitCode: answer.exitCode,
      notRecognized: nativeNotRecognized(needed.command, answer.output),
    });
  }

  private powerShellKnows(word: string): boolean {
    const lower = word.toLowerCase();
    return this.getPowerShellInterpreter().listCommandNames().some(name => name.toLowerCase() === lower);
  }

  getPowerShellInterpreter(): PSInterpreter {
    if (!this.psInterpreter) {
      this.psInterpreter = new PSInterpreter(
        createWindowsPSProviders(this), { edition: this.getWindowsEdition(), registry: this.cmdletOverlay },
      );
    }
    return this.psInterpreter;
  }
  /** Reactive consumer: account/group/logon events → Security event log. */
  private securityAuditProjection: WindowsSecurityAuditProjection | null = null;
  /** Reactive consumer: service lifecycle events → System event log. */
  private eventLogProjection: WindowsEventLogProjection | null = null;
  /** Reactive consumer: service lifecycle events → socket-table ports. */
  private servicePortProjection: WindowsServicePortProjection | null = null;
  private tcpSocketProjection: TcpSocketStateProjection | null = null;
  /** `netsh interface portproxy` rules — port-forwarding entries. */
  readonly portProxyTable: PortProxyTable = new PortProxyTable(() => this.registry);
  readonly prefixPolicies: PrefixPolicyStore = new PrefixPolicyStore();
  /** Reactive consumer: port-proxy events → socket-table listeners. */
  private readonly portProxyEndpoint = new PortProxyEndpoint(() => this.portProxyTable.list(), this.getTcpStack());
  /** Service manager (service lifecycle, dependencies) */
  private svcMgr: WindowsServiceManager;
  /** Process manager (process table, PIDs, kill, tree) */
  private procMgr: WindowsProcessManager;
  /** Windows Event Collector subscriptions (PRD-Wecutil.md §2.1 P3) — keyed by SubscriptionId, populated by `wecutil cs`. */
  private wecSubscriptions: Map<string, WecSubscription> = new Map();

  // ── Per-device transitional state (Phase 4 relocation) ──────────────────
  // These maps + provider instances used to live as private fields on
  // PowerShellExecutor. Moving them to the device makes them visible to
  // any consumer (the interpreter, future Get-* cmdlets, the executor's
  // own handlers via shared references) without going through the
  // executor as the source of truth.
  /** Additional IP addresses (added via New-NetIPAddress). */
  readonly extraIPs: Map<string, NetIPAddressEntry> = new Map();
  /** Extra routes (added via New-NetRoute). */
  readonly extraRoutes: Map<string, NetRouteEntry> = new Map();
  /** Dynamic firewall rules (added via New-NetFirewallRule). */
  readonly firewallRules: Map<string, NetFirewallRuleEntry> = seededFirewallRules();
  /** Network connection profiles: ifIndex → category. */
  readonly networkProfiles: Map<number, string> = new Map();
  readonly firewallProfiles: Map<FirewallProfileName, NetFirewallProfileRow> =
    defaultFirewallProfiles();
  readonly vpnPhonebook: VpnPhonebook = new VpnPhonebook(this.name);
  private rasDialerInstance: RasDialer | null = null;
  private readonly rasAdapters = new Map<string, string>();
  private readonly wintunAdapters = new Set<string>();
  private nextRasAdapter = 0;
  /** In-memory registry hive (HKLM / HKCU). */
  readonly registry: PSRegistryProvider = new PSRegistryProvider(
    this.getDeviceType() === 'windows-server' ? WINDOWS_SERVER_PRODUCT_IDENTITY : WINDOWS_CLIENT_PRODUCT_IDENTITY,
  );
  readonly dnsClientSettings: WindowsDnsClientSettings = new WindowsDnsClientSettings(this.registry);
  readonly rdp: WindowsRdpConfig = new WindowsRdpConfig(this.registry);

  /**
   * Shared scheduled-task table. Both `schtasks` (cmd) and the Get/Register/
   * Unregister-ScheduledTask cmdlets read and write here so a task created
   * from one shell is visible from the other.
   */
  readonly scheduledTasks: Map<string, WinSys.WinScheduledTask> = new Map([
    ['googleupdatetaskuser',           { taskName: 'GoogleUpdateTaskUser',            taskPath: '\\',                         state: 'Ready' }],
    ['onedrive standalone update task',{ taskName: 'OneDrive Standalone Update Task', taskPath: '\\',                         state: 'Ready' }],
    ['.net framework ngen v4.0.30319', { taskName: '.NET Framework NGEN v4.0.30319',  taskPath: '\\Microsoft\\Windows\\.NET', state: 'Ready' }],
    ['simtesttask',                    { taskName: 'SimTestTask',                     taskPath: '\\',                         state: 'Ready' }],
  ]);
  /** Event-log store. */
  readonly eventLog: PSEventLogProvider = new PSEventLogProvider();
  /** `auditpol` subcategory state — gates 4657/4670 object-access auditing. */
  readonly auditPolicy: WindowsAuditPolicy = new WindowsAuditPolicy();
  readonly winrm: WindowsWinRmConfig = new WindowsWinRmConfig(
    this.registry, { isRunning: () => this.svcMgr.isStarted('WinRM'), start: () => { this.svcMgr.startService('WinRM', true); }, startAutomatically: () => this.startWinRmService(), hostname: () => this.hostname },
    this.certStore,
  );
  /** SMB share table (`net share` / `New-SmbShare`) — instance-owned (PRD-Windows-Server.md §7 risk 6). */
  readonly smbShares: SmbShareTable = new SmbShareTable((principal) => this.principalKey(principal));
  readonly smbServerConfiguration = new SmbServerConfiguration(this.smbParametersUnder(LANMAN_SERVER_PARAMETERS));
  readonly smbClientConfiguration = new SmbClientConfiguration(this.smbParametersUnder(LANMAN_WORKSTATION_PARAMETERS));
  /** `net use` drive-letter mappings — instance-owned. */
  netUseTable: Map<string, NetUseEntry> = new Map();
  private readonly networkDrives = new WeakMap<NetUseEntry, NetworkDrive>();
  private implicitShares = new Map<string, NetUseEntry>();
  private domainLogonSecret: string | null = null;
  private readonly deviceTemporaryDrives: Array<{ letter: string; depth: number }> = [];
  /** Live inbound SMB sessions (`Get-SmbSession` / `net session`). */
  readonly smbSessions: SmbSessionTable = new SmbSessionTable();

  private clockPort: HostClockPort = defaultHostClockPort();
  private bootMonotonicMs = this.clockPort.monotonic();

  constructor(type: DeviceType = 'windows-pc', name: string = 'WindowsPC', x: number = 0, y: number = 0) {
    super(type, name, x, y);
    installOracleClientHooks(this as unknown as HostCapableDevice, this, { clientOnly: true });
    // Windows (Vista+) uses the strong host model on IPv4: packets are only
    // accepted when addressed to the ingress interface (RFC 1122 §3.3.4.2).
    this.hostModel = 'strong';
    this.clockPort = {
      monotonic: () => this.getMonotonicClockMs(),
      wall: () => this.getSystemClockMs(),
      step: (deltaMs) => PathClock.wait(deltaMs),
      set: (epochMs) => this._setSystemClock(epochMs),
      detach: () => PathClock.detach(),
    };
    this.bootMonotonicMs = this.clockPort.monotonic();
    this.dhcpClient.setVendorClass('MSFT 5.0');
    this.dhcpClient.setBroadcastFlagToggling(false);
    this.dhcpClient.setPersonality(WINDOWS_DHCP_CLIENT_PERSONALITY);
    this.dhcpClient.setAddressConflictChecker((iface, ip) => this.addressAnsweredOnLink(iface, ip));
    this.createPorts();
    this.fs = new WindowsFileSystem(name);
    this.fs.setClock(() => this.getSystemClockMs());
    this.fs.attachPrincipalNaming(this.principalKey);
    this.registry.attachPrincipalNaming(this.principalKey);
    this.fs.attachProcesses({
      driveDirectory: letter => this.driveDirectory(letter),
      directoriesInUse: () => this.directoriesInUse(),
      imagesInUse: () => this.procMgr?.runningImages() ?? [],
    });
    this.fs.attachRemoteVolumes({
      volumeAt: letter => this.networkDriveAt(letter),
      shareAt: (server, share) => this.networkShareAt(server, share),
      letters: () => [...this.netUseTable.values()].map(entry => entry.local).filter(local => local !== ''),
    });
    this.fs.attachVolumeLocks(this.bitLocker);
    this.seedVolumesFromHardware();
    if (imageShipsOpenSshServer()) seedWindowsOpenSshFiles(this.fs);
    // Materialise the event logs as .evtx files under winevt\Logs.
    this.eventLog.attachFilesystem(this.fs);
    this.eventLog.newEventLog('OpenSSH/Operational', 'OpenSSH');
    this.userMgr = new WindowsUserManager();
    this.userMgr.attachPolicy(this.accountsPolicy);
    this.userMgr.attachUserRights(this.userRights);
    this.userMgr.attachTokenFilter(() => this.uacFiltersToken(this.userMgr.currentUser, this.currentLogon()));
    this.userMgr.attachDomain(() => this.domainPrincipals(), () => this.activeDomainSession());
    this.userMgr.attachDirectoryMembership((account) => this.directoryNamesOf(account));
    this.userMgr.attachMachine({
      nowMs: () => this.simulatedDate().getTime(),
      hostname: () => this.hostname,
      timezone: () => this.identity.timezone,
      directoryExists: (path) => this.fs.isDirectory(this.fs.normalizePath(path, 'C:\\')),
      regionalFormats: () => regionalFormatsFrom(this.registry.getItemPropertyValues(INTERNATIONAL_KEY)),
    });
    // Documents the real account roster (name/password/groups) next to the
    // other sample data files (numbers.txt) — driven entirely by userMgr so
    // it can never drift from the accounts that actually exist.
    this.fs.createFile('C:\\users.txt', this.userMgr.renderUsersDoc());
    this.svcMgr = new WindowsServiceManager();
    // One machine, one service configuration: the SCM writes its own keys
    // under `HKLM:\SYSTEM\CurrentControlSet\Services`, so `sc qc` and
    // `reg query` cannot end up describing the same service differently.
    this.svcMgr.attachRegistrySink(this.registry);
    this.svcMgr.attachLogonHost({
      knows: (account) => this.knowsAccount(account),
      logOn: (account, secret) => this.logOnUnattended(account, secret ?? '', 'service').failure,
      logOff: (account) => this.logOffUnattended(account, 'service'),
    });
    this.svcMgr.attachImageLocator({ locate: (commandLine) => launchedImage(commandLine, (path) => this.fs.isFile(path)) });
    this.procMgr = new WindowsProcessManager();
    this.procMgr.attachServiceManager(this.svcMgr, () => this.simulatedDate().getTime());
    if (!imageShipsOpenSshServer()) removeOpenSsh(this.openSshHost(), openSshCapabilityNamed(OPENSSH_SERVER_CAPABILITY)!);
    // Une seule horloge pour la machine : celle que `Get-Date` lit est
    // celle qui horodate le journal, sans quoi un filtre temporel écarte
    // les événements que la machine vient d'écrire.
    this.eventLog.attachClock(() => this.simulatedDate().getTime());
    this.eventLog.describeBootEvents(this.hostname.toUpperCase());
    this.eventLog.attachSourceRegisteredHook((logName, source) => {
      if (!logName.includes('/')) this.registry.upsertEventSourceKey(logName, source);
    });
    this.eventLog.announceExistingSources();
    for (const registration of classicEventSources()) this.eventLog.newEventLog(registration.log, registration.source);
    this.eventLog.attachCallerToken(() => (isSystemAccount(this.userMgr.currentUser) ? SYSTEM_TOKEN_SIDS : this.currentAccessToken()?.enabledSids ?? new Set()));
    this.eventLog.attachClearedHook((logName, backupPath) => this.auditLogCleared(logName, backupPath));
    this.auditPolicy.attachChangeListener((subcategory, changes) => {
      if (!this.auditPolicy.isEnabled('Audit Policy Change', 'success')) return;
      this.securityAudit().auditPolicyChanged(subcategory, changes, this.userMgr.currentUser || 'Administrator');
    });
    this.initDefaultSockets();
    this.wireReactiveProjections();
    this.auditPolicy.seedDefaults(type === 'windows-server' ? 'server' : 'client');
    this.registry.currentUserSid = () => this.registryUserSid();
    this.registry.accountOfSid = (sid) => this.accountOfSid(sid);
    this.registry.signedInUserSids = () => this.signedInUserSids();
    this.registry.onValueChanged = (change) => {
      this.reconcileListeners();
      if (change) this.auditRegistryChange(change);
    };
    this.startScheduledTaskTicker();
    this.installOracleInstantClient();
    this.fs.attachContentInspector(this.defender);
    this.fs.attachAccessAuditor(this.fileAccessAuditor());
  }

  // ─── LLMNR / mDNS (client DNS Windows) ──────────────────────────

  private _llmnrAgent: LlmnrAgent | null = null;
  private _mdnsAgent: MdnsAgent | null = null;

  /**
   * Les deux répondeurs de lien. Ce sont les mêmes agents que ceux de
   * systemd-resolved côté Linux — LLMNR est d'ailleurs une invention de
   * Microsoft, et un Windows le parle par défaut là où un Linux attend
   * qu'on le lui demande. Ils ne dépendent que de l'`EndHost` : rien à
   * spécialiser ici, seulement à brancher.
   */
  getLlmnrAgent(): LlmnrAgent {
    if (!this._llmnrAgent) this._llmnrAgent = new LlmnrAgent(this);
    return this._llmnrAgent;
  }

  getMdnsAgent(): MdnsAgent {
    if (!this._mdnsAgent) this._mdnsAgent = new MdnsAgent(this);
    return this._mdnsAgent;
  }

  /**
   * Aligne les deux répondeurs sur la stratégie du registre. Rappelé à
   * chaque écriture dans la base : sans cela, `reg add ... EnableMulticast
   * /d 0` annoncerait « opération réussie » et le port 5355 resterait
   * ouvert.
   */
  /**
   * 4657 — toute écriture dans la base laisse une trace auditée.
   *
   * Le seul chemin réellement audité jusqu'ici était le changement de
   * compte d'un service ; une valeur posée sous
   * `...\CurrentVersion\Run` — la persistance la plus classique qui
   * soit — ne produisait rien. Or ce n'est pas la clé qui doit décider,
   * c'est la stratégie d'audit : elle est consultée ici, et elle seule.
   */
  private auditRegistryChange(change: RegistryValueChange): void {
    if (!this.auditPolicy.isEnabled('Registry', 'success')) return;
    this.securityAudit().registryValueModified(
      `${change.path}\\${change.name}`,
      change.previous === undefined ? '' : String(change.previous),
      String(change.next),
      this.userMgr.currentUser || 'Administrator',
    );
  }

  private securityAuditInstance: WindowsSecurityAudit | null = null;

  /**
   * Le journal d'audit de CETTE machine : un seul exemplaire, donc une
   * seule identité (SID de machine, nom NetBIOS, sessions ouvertes) pour
   * tous les événements qu'elle écrit.
   */
  directoryAudit(): DirectoryAuditPort {
    const accounts = (write: () => void): void => {
      if (this.auditPolicy.isEnabled('User Account Management', 'success')) write();
    };
    const groups = (write: () => void): void => {
      if (this.auditPolicy.isEnabled('Security Group Management', 'success')) write();
    };
    const computers = (write: () => void): void => {
      if (this.auditPolicy.isEnabled('Computer Account Management', 'success')) write();
    };
    const audit = (): WindowsSecurityAudit => this.securityAudit();
    return {
      actor: () => this.userMgr.currentUser || 'Administrator',
      accountCreated: (account, actor) => accounts(() => audit().accountCreated(account, actor)),
      accountEnabled: (account, actor) => accounts(() => audit().accountEnabled(account, actor)),
      accountDisabled: (account, actor) => accounts(() => audit().accountDisabled(account, actor)),
      accountChanged: (account, actor) => accounts(() => audit().accountChanged(account, actor)),
      accountDeleted: (account, actor) => accounts(() => audit().accountDeleted(account, actor)),
      accountRenamed: (account, newName, actor) => {
        accounts(() => audit().accountRenamed(account, newName, actor));
        this.userMgr.followRename(account, newName);
      },
      accountUnlocked: (account, actor) => accounts(() => audit().accountUnlocked(account, actor)),
      passwordReset: (account, actor) => accounts(() => audit().passwordReset(account, actor)),
      computerCreated: (computer, actor, attributes) => computers(() => audit().computerCreated(computer, actor, attributes)),
      computerChanged: (computer, actor, attributes) => computers(() => audit().computerChanged(computer, actor, attributes)),
      computerDeleted: (computer, actor) => computers(() => audit().computerDeleted(computer, actor)),
      groupCreated: (group, scope, actor) => groups(() => audit().groupCreated(group, actor, scope)),
      groupDeleted: (group, scope, actor) => groups(() => audit().groupDeleted(group, actor, scope)),
      groupChanged: (group, scope, actor, samAccountName) => groups(() => audit().groupChanged(group, actor, scope, samAccountName)),
      groupMemberAdded: (group, member, scope, actor) => groups(() => audit().groupMemberAdded(group, member, scope, actor)),
      groupMemberRemoved: (group, member, scope, actor) => groups(() => audit().groupMemberRemoved(group, member, scope, actor)),
    };
  }

  private readonly knownDomainSids = new Map<string, string>();

  private readonly principalKey: PrincipalKey = (principal) => principalKeyAmong(principal, {
    machine: this.hostname, domain: this.domainPrincipals(), holdsDirectory: this.isDomainController(),
  });

  private actorPrincipal(actor: FileActor): FsPrincipal {
    const session = this.activeDomainSession();
    const signedIn = session !== null && this.principalKey(actor.user) === this.principalKey(`${session.netbiosName}\\${session.sam}`);
    const local = !this.principalKey(actor.user).includes('\\');
    const known = local || signedIn ? principalOf(this.userMgr, accountNameOf(actor.user)) : { name: actor.user, groups: [], administrator: false };
    return { ...known, groups: [...known.groups, ...actor.groups ?? []] };
  }

  private removeEveryRoute(network: IPAddress, mask: SubnetMask, filter?: RouteRemovalFilter): boolean {
    let removed = 0;
    while (this.removeRoute(network, mask, filter)) removed += 1;
    return removed > 0;
  }

  private domainPrincipals(): DomainPrincipals | null {
    const store = this.getDirectoryStore();
    if (store) return { netbios: store.netbiosName, dnsName: store.getRealm(), find: (sam) => this.principalOfOwnDirectory(sam) };
    const membership = this.domainMembership;
    if (membership === null) return null;
    return { netbios: membership.netbiosName, dnsName: membership.dnsName, find: (sam) => this.principalOfJoinedDomain(membership, sam) };
  }

  private principalOfOwnDirectory(identity: string): DomainPrincipal | null {
    const store = this.getDirectoryStore()!;
    const sam = store.resolveSidToSam(identity);
    const user = store.getUser(sam);
    if (user) return { account: `${store.netbiosName}\\${user.sam}`, kind: 'User', sid: user.sid };
    const sid = store.getGroupSid(sam);
    return sid ? { account: `${store.netbiosName}\\${sam}`, kind: 'Group', sid } : null;
  }

  private principalOfJoinedDomain(membership: DomainMembership, sam: string): DomainPrincipal | null {
    const found = lookupDomainPrincipal(this.getTcpStack(), membership, { user: `${this.getHostname()}$`, password: membership.machineSecret }, sam);
    if (found !== null && found.sid !== '') this.knownDomainSids.set(accountNameOf(found.account), found.sid);
    return found;
  }

  private auditDomainView(): AuditDomainView | null {
    const store = this.getDirectoryStore();
    if (store) {
      return { netbios: store.netbiosName, accountSid: (sam) => store.principalNamed(sam)?.sid, accountDn: (sam) => store.principalNamed(sam)?.dn };
    }
    const membership = this.domainMembership;
    return membership === null ? null : { netbios: membership.netbiosName, accountSid: (sam) => this.knownDomainSids.get(sam.toLowerCase()) };
  }

  private runSecedit(args: string[], fs: WindowsFileSystem, cwd: string): string {
    return cmdSecedit({
      isAdmin: this.userMgr.isCurrentUserAdmin(), policy: this.accountsPolicy, users: this.userMgr, rights: this.userRights,
      io: {
        resolvePath: (path) => fs.normalizePath(path, cwd),
        readFile: (path) => { const read = fs.readFile(path); return read.ok ? (read.content ?? '') : null; },
        writeFile: (path, content) => fs.createFile(path, content).ok,
        appendFile: (path, content) => fs.appendFile(path, content).ok,
      },
      localDateTime: () => WinSys.longDateTime(this.identity.timezone),
    }, args);
  }

  private readonly auditIdentity = createAuditIdentity(
    () => this.hostname.toUpperCase(),
    (account) => this.userMgr.getUser(account)?.sid,
    (group) => this.userMgr.getGroup(group)?.sid,
    () => this.auditDomainView(),
  );

  private principalSid(principal: string): string {
    const account = accountNameOf(principal);
    if (/^BUILTIN\\/i.test(principal)) return this.auditIdentity.groupSidOf(account).sid;
    if (!this.principalKey(principal).includes('\\')) {
      return this.auditIdentity.sidOf(this.isDomainController() ? account : `${this.hostname}\\${account}`);
    }
    return this.knownDomainSids.get(account) ?? this.userMgr.domainPrincipal(principal)?.sid ?? this.auditIdentity.sidOf(principal);
  }

  securityAudit(): WindowsSecurityAudit {
    this.securityAuditInstance ??= new WindowsSecurityAudit(this.eventLog, this.auditIdentity);
    return this.securityAuditInstance;
  }

  /** 4698 — `Register-ScheduledTask` laisse désormais une trace. */
  auditScheduledTaskCreated(task: WinSys.WinScheduledTask): void {
    if (!this.auditPolicy.isEnabled('Other Object Access Events', 'success')) return;
    this.securityAudit().scheduledTaskCreated(
      task.taskName, renderTaskDefinition(task, this.simulatedDate()), this.userMgr.currentUser || 'Administrator');
  }

  /**
   * 1102 — l'effacement d'un journal s'inscrit dans le journal Security,
   * *après* le vidage. Sans cela, effacer ses traces ne laisserait
   * aucune trace, ce que Windows refuse par construction.
   */
  auditLogCleared(logName: string, backupPath: string | null = null): void {
    this.securityAudit().auditLogCleared(
      logName, this.userMgr.currentUser || 'Administrator', backupPath);
  }

  private recordingFileAccess = false;

  private recordFileAccess(path: string, right: AuditedRight, outcome: 'success' | 'failure', given: FileActor | undefined, removed: boolean): void {
    if (this.recordingFileAccess || !this.auditPolicy.isEnabled('File System', outcome)) return;
    const actor = given ?? this.localFileActor();
    if (!this.fs.isAudited(path, accessIdentities(this.actorPrincipal(actor)), right, outcome)) return;
    const access = { path: this.fs.canonicalPath(path), right, user: actor.user, process: auditedProcess(actor) };
    this.recordingFileAccess = true;
    try {
      if (outcome === 'failure') this.securityAudit().objectRefused(access);
      else this.securityAudit().objectAccessed(access, removed);
    } finally {
      this.recordingFileAccess = false;
    }
  }

  private fileAccessAuditor(): FileAccessAuditor {
    return {
      used: (path, _entry, right, actor) => this.recordFileAccess(path, right, 'success', actor, right === 'delete'),
      renamed: (path, _entry, actor) => this.recordFileAccess(path, 'delete', 'success', actor, false),
      refused: (path, right, actor) => this.recordFileAccess(path, right, 'failure', actor, false),
    };
  }

  fileSddlOf(descriptor: WinSecurityDescriptor): string {
    return fileSddl(descriptor, this.sidLookup());
  }

  ownedFileSddlOf(descriptor: WinSecurityDescriptor, group: string): string {
    return ownedFileSddl(descriptor, group, this.sidLookup());
  }

  registryKeySddlOf(security: RegistrySecurity, group: string): string {
    return registryKeySddl(security, group, this.sidLookup());
  }

  private sidLookup(): SidLookup {
    return { sidOf: (principal) => (this.principalKey(principal).includes('\\') ? undefined : this.userMgr.getGroup(accountNameOf(principal))?.sid) ?? this.principalSid(principal) };
  }

  /**
   * 5142 — un partage réseau a été créé.
   *
   * Distinct de 5140, qui marque un *accès* à un partage : créer un
   * partage et l'atteindre sont deux événements différents, et les
   * confondre reviendrait à croire qu'un partage à peine créé a déjà
   * servi.
   */
  auditShareAdded(shareName: string, path: string): void {
    if (!this.auditPolicy.isEnabled('File Share', 'success')) return;
    this.securityAudit().shareAdded(
      shareName, path, this.userMgr.currentUser || 'Administrator');
  }

  /** 5140 — un client a atteint un partage. */
  auditShareAccessed(shareName: string, path: string, user: string, sourceAddress: string, sourcePort?: number): void {
    if (!this.auditPolicy.isEnabled('File Share', 'success')) return;
    this.securityAudit().shareAccessed(
      shareName, path, user, sourceAddress, sourcePort);
  }

  announceDescriptorChange(path: string, previous: WinSecurityDescriptor): void {
    const current = this.fs.effectiveDescriptorOf(path);
    if (current === null) return;
    const previousSddl = this.fileSddlOf(previous);
    const currentSddl = this.fileSddlOf(current);
    if (currentSddl === previousSddl) return;
    const actor = this.localFileActor();
    this.getBus().publish({
      topic: 'windows.filesystem.acl-changed',
      payload: {
        deviceId: this.id, path, previousSddl, currentSddl,
        changedBy: this.userMgr.currentUser || 'Administrator', process: auditedProcess(actor),
      },
    });
  }

  /** Quand la transcription de cette machine a commencé, et où. */
  private transcriptStartedAt: Date | null = null;

  /**
   * Ce que PowerShell journalise d'une commande exécutée : le bloc dans
   * le canal Operational (4104) si la stratégie l'exige, et la
   * transcription sur disque si elle est demandée.
   *
   * Le bloc est journalisé *tel qu'il s'exécute*. C'est ce qui rend
   * 4104 utile face à une obfuscation : un `-EncodedCommand` doit être
   * décodé pour tourner, et c'est la forme décodée qui atterrit ici.
   */
  private pipelineDetails: string[] = [];
  private pipelineSequence = 0;

  pipelineAudit(): PipelineAuditPort {
    return {
      commandInvoked: (invoked, parameters, positional, piped) => {
        const command = canonicalCommandName(invoked);
        const module = moduleOfCommand(command);
        if (module === null || !moduleIsLogged(loggedModuleNames(this.powerShellPolicySource()), module)) return;
        this.pipelineDetails.push(`CommandInvocation(${command}): "${command}"`);
        const bound = new Set(parameters.map(([name]) => name.toLowerCase()));
        const free = positionalParameterNames(command).filter((name) => !bound.has(name.toLowerCase()));
        const bindings = [...parameters, ...positional.slice(0, free.length).map((value, index): readonly [string, string] => [free[index], value])];
        for (const [name, value] of bindings) {
          this.pipelineDetails.push(`ParameterBinding(${command}): name="${name}"; value="${value}"`);
        }
        const pipeName = pipelineParameterName(command);
        const given = new Set([...bound, ...bindings.map(([name]) => name.toLowerCase())]);
        const byProperty = pipelinePropertyParameterNames(command).filter((name) => !given.has(name.toLowerCase()));
        for (const item of piped) {
          const matched = byProperty.filter((name) => Object.keys(item.properties).some((key) => key.toLowerCase() === name.toLowerCase()));
          if (matched.length > 0) {
            for (const name of matched) {
              const key = Object.keys(item.properties).find((candidate) => candidate.toLowerCase() === name.toLowerCase()) ?? name;
              this.pipelineDetails.push(`ParameterBinding(${command}): name="${name}"; value="${item.properties[key]}"`);
            }
          } else if (pipeName !== null && !given.has(pipeName.toLowerCase())) {
            this.pipelineDetails.push(`ParameterBinding(${command}): name="${pipeName}"; value="${item.text}"`);
          }
        }
      },
    };
  }

  private flushPipelineDetails(): void {
    const details = this.pipelineDetails;
    this.pipelineDetails = [];
    if (details.length === 0) return;
    const first = /^CommandInvocation\(([^)]*)\)/.exec(details[0])?.[1] ?? '';
    const user = this.userMgr.currentUser || 'Administrator';
    const context: ReadonlyArray<readonly [string, string]> = [
      ['Severity', 'Informational'], ['Host Name', 'ConsoleHost'], ['Host Version', '7.6.0'],
      ['Host ID', this.powerShellHostId()], ['Host Application', POWERSHELL_HOST_APPLICATION],
      ['Engine Version', '7.6.0'], ['Runspace ID', this.powerShellRunspaceId()], ['Pipeline ID', this.newTaskInstanceId().slice(1, -1).toLowerCase()],
      ['Command Name', first], ['Command Type', 'Cmdlet'], ['Script Name', ''], ['Command Path', ''],
      ['Sequence Number', String(++this.pipelineSequence)],
      ['User', `${this.getEnvVars().get('USERDOMAIN') ?? this.getHostname().toUpperCase()}\\${user}`],
      ['Connected User', ''], ['Shell ID', 'Microsoft.PowerShell'],
    ];
    this.eventLog.writeEventLog(
      POWERSHELL_OPERATIONAL_LOG, POWERSHELL_PROVIDER, PIPELINE_EXECUTION_DETAIL, 'Information',
      pipelineExecutionDetailMessage(details, context),
      { Payload: details.map((line) => `${line}\n`).join(''), ContextInfo: context.map(([label, value]) => `${label} = ${value}`).join('\n'), UserData: '' });
  }

  private hostId: string | null = null;

  private powerShellHostId(): string {
    this.hostId ??= this.newTaskInstanceId().slice(1, -1).toLowerCase();
    return this.hostId;
  }

  recordPowerShellExecution(scriptBlock: string, output: string): void {
    this.flushPipelineDetails();
    const text = scriptBlock.trim();
    if (!text) return;
    if (isScriptBlockLoggingEnabled(this.powerShellPolicySource())) {
      this.eventLog.writeEventLog(
        POWERSHELL_OPERATIONAL_LOG, POWERSHELL_PROVIDER, SCRIPT_BLOCK_LOGGED,
        'Information',
        `Creating Scriptblock text (1 of 1):\n${text}\n\n`
        + `ScriptBlock ID: ${scriptBlockId(text)}\nPath: `,
        {
          MessageNumber: '1', MessageTotal: '1',
          ScriptBlockText: text, ScriptBlockId: scriptBlockId(text), Path: '',
        });
    }
    if (isScriptBlockInvocationLoggingEnabled(this.powerShellPolicySource())) {
      for (const eventId of [SCRIPT_BLOCK_INVOCATION_STARTED, SCRIPT_BLOCK_INVOCATION_COMPLETED]) {
        this.eventLog.writeEventLog(
          POWERSHELL_OPERATIONAL_LOG, POWERSHELL_PROVIDER, eventId, 'Information',
          `${eventId === SCRIPT_BLOCK_INVOCATION_STARTED ? 'Started' : 'Completed'} invocation of ScriptBlock ID: ${scriptBlockId(text)}\nRunspace ID: ${this.powerShellRunspaceId()}`,
          { ScriptBlockId: scriptBlockId(text), RunspaceId: this.powerShellRunspaceId() });
      }
    }
    const handled = this.transcriptLineHandled;
    this.transcriptLineHandled = false;
    if (handled) return;
    if (isTranscriptionEnabled(this.powerShellPolicySource())) this.appendTranscript(text, output);
    for (const session of this.explicitTranscripts) {
      this.appendToFile(session.path, this.transcriptEntry(text, output, session.invocationHeader));
    }
  }

  private powerShellPolicySource(): PowerShellPolicySource {
    return {
      registry: this.registry,
      readFile: (path) => {
        const file = this.fs.readFile(path);
        return file.ok && file.content !== undefined ? file.content : null;
      },
      userConfigPath: userConfigPath(`C:\\Users\\${this.userMgr.currentUser}`),
    };
  }

  private runspaceId: string | null = null;

  private powerShellRunspaceId(): string {
    this.runspaceId ??= this.newTaskInstanceId().slice(1, -1).toLowerCase();
    return this.runspaceId;
  }

  /**
   * Ajoute une commande et sa sortie à la transcription en cours, en
   * créant le fichier — en-tête compris — à la première écriture.
   */
  private transcriptHeaderFields(startedAt: Date): TranscriptHeaderFields {
    const user = this.userMgr.currentUser || 'Administrator';
    const account = `${this.getEnvVars().get('USERDOMAIN') ?? this.getHostname().toUpperCase()}\\${user}`;
    const { release } = this.identity.kernel;
    return {
      startedAt, username: account, runAsUser: account, configurationName: '',
      machine: this.getHostname().toUpperCase(), osRelease: release,
      hostApplication: POWERSHELL_HOST_APPLICATION, processId: this.powerShellHostPids.at(-1) ?? POWERSHELL_PROCESS_ID,
    };
  }

  private powerShellHostPids: number[] = [];

  private spawnConsolePowerShell(commandLine?: string): number {
    const console = this.procMgr.getProcessesByName('cmd.exe')[0] ?? this.procMgr.getProcessesByName('explorer.exe')[0];
    const user = this.userMgr.currentUser;
    return this.procMgr.spawnProcess('pwsh.exe', console?.pid ?? 4, this.userMgr.qualifiedAccountName(user) ?? user, {
      session: 'Console', sessionId: 1, elevation: this.resolveElevationForCurrentUser(), commandLine,
    }).pid;
  }

  beginPowerShellHost(): number {
    const pid = this.spawnConsolePowerShell();
    this.powerShellHostPids.push(pid);
    return pid;
  }

  private explicitTranscripts: Array<{ path: string; invocationHeader: boolean }> = [];
  private powerShellPrompt = 'PS> ';

  notePowerShellPrompt(prompt: string): void {
    this.powerShellPrompt = prompt;
  }
  private transcriptLineHandled = false;

  private appendToFile(path: string, text: string): void {
    const existing = this.fs.readFile(path);
    this.fs.mkdirp(path.slice(0, path.lastIndexOf('\\')));
    this.fs.createFile(path, `${existing.ok && existing.content !== undefined ? existing.content : ''}${text}`);
  }

  private appendTranscript(command: string, output: string): void {
    const dir = transcriptDirectory(this.powerShellPolicySource());
    if (!this.transcriptStartedAt) this.transcriptStartedAt = this.simulatedDate();
    const path = `${dir}\\${transcriptFileName(this.getHostname(), this.transcriptStartedAt)}`;
    if (!this.fs.readFile(path).ok) this.appendToFile(path, transcriptHeader(this.transcriptHeaderFields(this.transcriptStartedAt)));
    this.appendToFile(path, this.transcriptEntry(command, output, isInvocationHeaderEnabled(this.powerShellPolicySource())));
  }

  private transcriptEntry(command: string, output: string, withInvocationHeader: boolean): string {
    const header = withInvocationHeader ? invocationHeader(this.simulatedDate()) : '';
    return `${header}${this.powerShellPrompt}${command}\n${output ? `${output}\n` : ''}`;
  }

  endPowerShellHost(typedExit: boolean, hostPid?: number): void {
    if (hostPid !== undefined && this.powerShellHostPids.includes(hostPid)) {
      this.powerShellHostPids = this.powerShellHostPids.filter(pid => pid !== hostPid);
      this.procMgr.killProcess(hostPid, true, true);
    }
    const ended = this.simulatedDate();
    for (const session of this.explicitTranscripts.reverse()) {
      this.appendToFile(session.path, `${typedExit ? `${this.powerShellPrompt}exit\n` : ''}${transcriptEpilogue(ended)}`);
    }
    this.explicitTranscripts = [];
    if (this.transcriptStartedAt !== null && isTranscriptionEnabled(this.powerShellPolicySource())) {
      const path = `${transcriptDirectory(this.powerShellPolicySource())}\\${transcriptFileName(this.getHostname(), this.transcriptStartedAt)}`;
      if (this.fs.readFile(path).ok) this.appendToFile(path, `${typedExit ? `${this.powerShellPrompt}exit\n` : ''}${transcriptEpilogue(ended)}`);
    }
    this.transcriptStartedAt = null;
  }

  transcriptPort(): TranscriptPort {
    return {
      start: (options) => {
        const startedAt = this.simulatedDate();
        const dir = options.outputDirectory ?? transcriptDirectory(this.powerShellPolicySource());
        const path = options.path ?? `${dir}\\${transcriptFileName(this.getHostname(), startedAt)}`;
        const existing = this.fs.readFile(path);
        if (existing.ok && !options.append && options.noClobber) {
          return { error: `File ${path} already exists and NoClobber was specified.` };
        }
        const entry = this.fs.resolve(path);
        if (entry?.type === 'file' && entry.attributes.has('readonly') && !options.append) {
          if (!options.force) {
            return { error: `File ${path} is read-only. Cannot write to this file. "Start-Transcript -Force" will clear the read-only attribute.` };
          }
          entry.attributes.delete('readonly');
        }
        const header = options.useMinimalHeader ? minimalTranscriptHeader(startedAt) : transcriptHeader(this.transcriptHeaderFields(startedAt));
        if (!(existing.ok && options.append)) {
          this.fs.mkdirp(path.slice(0, path.lastIndexOf('\\')));
          this.fs.createFile(path, `${header}Transcript started, output file is ${path}\n`);
        }
        this.explicitTranscripts.push({ path, invocationHeader: options.includeInvocationHeader });
        this.transcriptLineHandled = true;
        return { path };
      },
      stop: () => {
        const session = this.explicitTranscripts.pop();
        if (session === undefined) return { error: 'The host is not currently transcribing.' };
        this.appendToFile(session.path, `${this.powerShellPrompt}Stop-Transcript\n${transcriptEpilogue(this.simulatedDate())}`);
        this.transcriptLineHandled = true;
        return { path: session.path };
      },
    };
  }

  protected override linkLocalAutoconfigurationEnabled(): boolean {
    const values = this.registry.getItemPropertyValues(
      'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters');
    if (!values) return true;
    for (const [name, value] of Object.entries(values)) {
      if (name.toLowerCase() !== 'ipautoconfigurationenabled') continue;
      return String(value).trim() !== '0';
    }
    return true;
  }

  /**
   * `ProcessCreationIncludeCmdLine_Enabled` — la stratégie qui décide si
   * 4688 porte la ligne de commande. Elle existe parce qu'une ligne de
   * commande peut contenir un secret ; l'auditer est un choix, pas un
   * défaut, et c'est ce choix qui rend visible une obfuscation
   * `-EncodedCommand`.
   */
  isCommandLineAuditEnabled(): boolean {
    const values = this.registry.getItemPropertyValues(
      'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System\\Audit');
    if (!values) return false;
    for (const [name, value] of Object.entries(values)) {
      if (name.toLowerCase() !== 'processcreationincludecmdline_enabled') continue;
      return String(value).trim() !== '0' && String(value).trim() !== '';
    }
    return false;
  }

  override destinationPolicy(): DestinationPolicy {
    return this.prefixPolicies.policy();
  }

  override powerOn(): void {
    const starting = !this.getIsPoweredOn();
    if (starting) {
      this.eventLog.writeEventLog('System', 'EventLog', 6005, 'Information', 'The Event log service was started.');
      if (lsaRunsProtected(this.registry)) {
        this.eventLog.writeEventLog('System', 'Microsoft-Windows-Wininit', 12, 'Information', 'LSASS.exe was started as a protected process with level: 4');
      }
      this.updateAgent.completeAtBoot();
      this.getRoleManager()?.completeAtBoot();
      this.bitLocker.completeAtBoot();
    }
    super.powerOn();
    this.prefixPolicies.boot();
    this.reconcileListeners();
    this.startScheduledTaskTicker();
    if (starting) void this.runLogonPrograms(CONSOLE_SESSION_ID);
  }

  override powerOff(): void {
    if (this.getIsPoweredOn()) {
      this.power.forget();
      this.eventLog.writeEventLog('System', 'EventLog', 6006, 'Information', 'The Event log service was stopped.');
    }
    if (this.taskTimer !== null) {
      this.hostTimers.clear(this.taskTimer);
      this.taskTimer = null;
    }
    if (this.scheduledTriggerTimer !== null) {
      this.hostTimers.clear(this.scheduledTriggerTimer);
      this.scheduledTriggerTimer = null;
    }
    super.powerOff();
    this.reconcileListeners();
  }

  private taskTimer: symbol | null = null;

  /**
   * Le pendant de `startCronTicker` côté Linux, qui manquait.
   *
   * Le moteur existait — `fireDueScheduledTasks` relance vraiment le
   * programme et réarme la tâche — mais il n'était atteint que par
   * `advanceTime`, appelé nulle part hors des tests. Une tâche planifiée
   * ne partait donc jamais d'elle-même : c'était de la planification sans
   * horloge.
   *
   * La minute est la granularité du planificateur Windows comme de cron ;
   * elle borne aussi le nombre de réveils dans un lab qui tourne long.
   *
   * Le tour fait avancer `HostClock` d'autant, et c'est indispensable :
   * cette horloge ne bouge que sur `advance()`, si bien qu'un minuteur qui
   * se contenterait d'appeler `fireDueScheduledTasks` relirait éternellement
   * la même heure et ne trouverait jamais rien à faire. `simulatedDate()`
   * reste ainsi la seule heure de la machine — celle qui déclenche et celle
   * que `schtasks /query` affiche.
   */
  private startScheduledTaskTicker(): void {
    if (this.taskTimer !== null) return;
    this.taskTimer = this.hostTimers.setInterval(() => this.runDueWork(TASK_TICK_MS), TASK_TICK_MS);
    this.armScheduledTaskTrigger();
  }

  savedScheduledTasks(): ScheduledTaskSnapshot[] {
    return [...this.scheduledTasks.values()].map(snapshotScheduledTask);
  }

  restoreScheduledTasks(saved: readonly ScheduledTaskSnapshot[]): void {
    const now = this.simulatedDate();
    this.scheduledTasks.clear();
    for (const task of saved) this.scheduledTasks.set(task.taskName.toLowerCase(), scheduledTaskOf(task, now));
    this.sweepMissedScheduledRuns(now);
    this.armScheduledTaskTrigger();
  }

  private scheduledTriggerTimer: symbol | null = null;

  private armScheduledTaskTrigger(): void {
    if (this.scheduledTriggerTimer !== null) this.hostTimers.clear(this.scheduledTriggerTimer);
    this.scheduledTriggerTimer = null;
    const due = this.nextScheduledTrigger();
    if (due === Infinity) return;
    this.scheduledTriggerTimer = this.hostTimers.setTimeout(() => {
      this.scheduledTriggerTimer = null;
      this.fireDueScheduledTasks();
      this.armScheduledTaskTrigger();
    }, Math.max(0, due - this.simulatedDate().getTime()));
  }

  private nextScheduledTrigger(): number {
    if (!this.isPoweredOn || this.svcMgr.getService('Schedule')?.state !== 'Running') return Infinity;
    return [...this.scheduledTasks.values()]
      .filter(task => task.state !== 'Disabled' && task.runAt !== undefined)
      .reduce((earliest, task) => Math.min(earliest, task.runAt!.getTime()), Infinity);
  }

  /** Un tour d'horloge du planificateur. Exposé pour que les tests le
   *  battent sans attendre une minute, comme `cronTick` côté Linux. */
  scheduledTaskTick(): void {
    this.advanceTime(TASK_TICK_MS);
  }

  /**
   * Wire the Windows managers to the central event bus and stand up the
   * reactive consumers: account / group / logon changes flow to the Security
   * event log, service lifecycle to the System log. The managers only
   * announce — the projections keep the derived views coherent.
   */
  private bindSignalActors(): void {
    const bus = this.getBus();
    this.kerberosSignalActor?.stop();
    this.kerberosSignalActor = new KerberosSignalRefreshActor(bus, this.getHostname(), this.kerberosSignals);
    this.kerberosSignalActor.start();
    this.replicationSignalActor?.stop();
    this.replicationSignalActor = new ReplicationSignalRefreshActor(bus, this.getHostname(), this.replicationSignals);
    this.replicationSignalActor.start();
    this.adcsSignalActor?.stop();
    this.adcsSignalActor = new AdcsSignalRefreshActor(bus, this.getHostname(), this.adcsSignals);
    this.adcsSignalActor.start();
    this.rdpSignalActor?.stop();
    this.rdpSignalActor = new RdpSignalRefreshActor(bus, this.getHostname(), this.rdpSignals);
    this.rdpSignalActor.start();
    this.clusterSignalActor?.stop();
    this.clusterSignalActor = new ClusterSignalRefreshActor(bus, this.getHostname(), this.clusterSignals);
    this.clusterSignalActor.start();
    this.dfsSignalActor?.stop();
    this.dfsSignalActor = new DfsSignalRefreshActor(bus, this.getHostname(), this.dfsSignals);
    this.dfsSignalActor.start();
  }

  private wireReactiveProjections(): void {
    const bus = this.getBus();
    this.userMgr.attachBus(bus, this.id);
    this.svcMgr.attachBus(bus, this.id);
    this.procMgr.attachBus(bus, this.id);
    this.securityAuditProjection?.dispose();
    this.securityAuditProjection = new WindowsSecurityAuditProjection(
      bus, this.securityAudit(), this.id, this.auditPolicy,
      () => this.isCommandLineAuditEnabled(),
      { tokenOf: (logon) => this.auditedLogonToken(logon), isElevated: (account) => this.userMgr.isAdmin(this.localAccountOf(account) ?? account) },
      () => this.firewallStartState(),
    );
    this.eventLogProjection?.dispose();
    this.eventLog.attachBus(bus, this.id);
    this.eventLog.attachForwarder((logName, entry) => this.tryForwardMatchingEvent(logName, entry));
    this.eventLogProjection = new WindowsEventLogProjection(bus, this.eventLog, this.id, this.auditPolicy, () => this.userMgr.getUser(this.userMgr.currentUser)?.sid);
    this.servicePortProjection?.dispose();
    this.servicePortProjection = new WindowsServicePortProjection(bus, this.id, this.getTcpStack(), this.procMgr);
    this.servicePortProjection.declareEndpoint({
      owner: { service: 'sshd' },
      active: () => this.svcMgr.isStarted('sshd'),
      endpoint: { open: (identity) => this.openSshdListeners(identity), close: () => this.closeSshdListeners() },
    });
    this.servicePortProjection.declare({
      ports: [445],
      owner: { image: 'System' },
      active: () => this.svcMgr.isStarted('LanmanServer'),
      accept: () => (socket) => this.serveSmb(socket),
      families: DUAL_STACK,
    });
    this.servicePortProjection.declare({
      ports: [NETBIOS_SESSION_PORT],
      owner: { image: 'System' },
      active: () => this.svcMgr.isStarted('LanmanServer') && this.netbiosAddresses().length > 0,
      addresses: () => this.netbiosAddresses(),
      accept: () => (socket) => this.serveSmb(socket),
    });
    this.servicePortProjection.declareEndpoint({
      owner: { image: 'System' },
      active: () => this.netbiosAddresses().length > 0,
      endpoint: this.netbiosNames,
    });
    this.servicePortProjection.declare({
      ports: () => this.winRmPorts('HTTP'),
      owner: { image: 'System' },
      active: () => this.winrm.enabled && this.winrm.httpListener() !== undefined,
      accept: () => (socket) => this.serveWinRm(socket),
      families: DUAL_STACK,
    });
    this.servicePortProjection.declare({
      ports: () => this.winRmPorts('HTTPS'),
      owner: { image: 'System' },
      active: () => this.winrm.enabled && this.winrm.httpsListener() !== undefined,
      accept: () => (socket) => this.serveWinRmTls(socket),
      families: DUAL_STACK,
    });
    for (const implicitTls of [false, true]) {
      this.servicePortProjection.declare({
        ports: implicitTls ? [636, 3269] : [389, 3268],
        owner: { image: 'lsass.exe' },
        active: () => this.isDomainController(),
        accept: () => (socket) => this.serveLdap(socket, implicitTls),
      });
    }
    this.servicePortProjection.declare({
      ports: [88],
      owner: { image: 'lsass.exe' },
      active: () => this.isDomainController(),
      accept: () => (socket) => this.serveKdc(socket),
    });
    this.servicePortProjection.declare({
      ports: [KPASSWD_PORT],
      owner: { image: 'lsass.exe' },
      active: () => this.isDomainController(),
      accept: () => closeOnUnreadableRequest,
      families: DUAL_STACK,
    });
    this.servicePortProjection.declare({
      ports: [RPC_OVER_HTTP_ENDPOINT_MAPPER_PORT],
      owner: { service: 'RpcSs' },
      active: () => this.isDomainController() && this.svcMgr.isStarted('RpcSs'),
      accept: () => greetWithRpcOverHttp,
      families: DUAL_STACK,
    });
    this.servicePortProjection.declare({
      ports: [AD_WEB_SERVICES_PORT],
      owner: { service: 'ADWS' },
      active: () => this.isDomainController() && this.svcMgr.isStarted('ADWS'),
      accept: () => closeOnUnreadableRequest,
      families: DUAL_STACK,
    });
    this.servicePortProjection.declare({
      ports: [ENDPOINT_MAPPER_PORT.value],
      owner: { service: 'RpcSs' },
      active: () => this.svcMgr.isStarted('RpcSs'),
      accept: () => (socket) => serveEndpointMapper(socket, (interfaceId) => this.rpcServers.endpointOf(interfaceId)),
      families: DUAL_STACK,
    });
    for (const listener of this.rpcServers.listeners()) this.servicePortProjection.declare(listener);
    this.servicePortProjection.declare({
      ports: [DFSR_PORT],
      owner: { service: 'DFSR' },
      active: () => this.hasFeature('FS-DFS-Replication'),
      accept: () => (socket) => this.serveDfsr(socket),
    });
    this.servicePortProjection.declare({
      ports: () => [this.rdp.listeningPort],
      owner: { service: 'TermService' },
      active: () => this.rdp.listening(this.svcMgr.isStarted('TermService')),
      accept: () => (socket) => this.serveRdp(socket),
      families: DUAL_STACK,
    });
    this.servicePortProjection.declare({
      ports: [WSUS_PORT],
      owner: { image: 'System' },
      active: () => this.hasFeature('UpdateServices'),
      accept: () => (socket) => this.serveWsus(socket),
    });
    this.servicePortProjection.declare({
      ports: [LPD_PORT],
      owner: { service: 'Spooler' },
      active: () => this.hasFeature('Print-Services'),
      accept: () => (socket) => this.serveLpd(socket),
    });
    this.servicePortProjection.declareEndpoint({
      owner: { service: DNS_CLIENT_SERVICE },
      active: () => this.getIsPoweredOn() && this.svcMgr.isStarted(DNS_CLIENT_SERVICE) && isLlmnrEnabled(this.registry),
      endpoint: { open: (identity) => this.getLlmnrAgent().start(identity), close: () => this._llmnrAgent?.stop() },
    });
    this.servicePortProjection.declareEndpoint({
      owner: { service: DNS_CLIENT_SERVICE },
      active: () => this.getIsPoweredOn() && this.svcMgr.isStarted(DNS_CLIENT_SERVICE) && isMdnsEnabled(this.registry),
      endpoint: { open: (identity) => this.getMdnsAgent().start(identity), close: () => this._mdnsAgent?.stop() },
    });
    this.servicePortProjection.declareEndpoint({
      owner: { service: 'W32Time' },
      active: () => this.getIsPoweredOn() && this.svcMgr.isStarted('W32Time'),
      endpoint: { open: (identity) => this.openNtpPort(identity), close: () => this.closeNtpPort() },
    });
    this.servicePortProjection.declareEndpoint({
      owner: { service: 'iphlpsvc' },
      active: () => this.svcMgr.isStarted('iphlpsvc'),
      endpoint: this.portProxyEndpoint,
    });
    this._portProxyChangesOff?.();
    const offAdded = bus.subscribe('windows.portproxy.added', (e) => this.onPortProxyChange(e.payload.deviceId));
    const offRemoved = bus.subscribe('windows.portproxy.removed', (e) => this.onPortProxyChange(e.payload.deviceId));
    this._portProxyChangesOff = () => { offAdded(); offRemoved(); };
    this._netbiosAddressesOff?.();
    this._netbiosAddressesOff = bus.subscribe('port.config.ip-changed', (e) => {
      if (e.payload.deviceId === this.id) this.reconcileListeners();
    });
    this.servicePortProjection.reconcile();
    this.tcpSocketProjection?.dispose();
    this.tcpSocketProjection = new TcpSocketStateProjection(bus, this.socketTable, this.id);
    this.portProxyTable.attachBus(bus, this.id);
    this.rdp.sessions.attachBus(bus, this.getHostname());
    this.rdp.sessions.attachClock(() => this.simulatedDate().getTime());

    this.bindSignalActors();

    this._recoveryRunOff?.();
    this._recoveryRunOff = bus.subscribe('windows.service.recovery-run', (e) => {
      if (e.payload.deviceId !== this.id) return;
      this.runRecoveryCommand(e.payload.command);
    });

    this._processSocketReaperOff?.();
    this._processSocketReaperOff = bus.subscribe('windows.process.stopped', (e) => {
      const { pid, name, forced } = e.payload;
      this.reapProcessSockets(pid, name, forced ? 'reset' : 'graceful');
    });
  }

  private _processSocketReaperOff: (() => void) | null = null;
  private _portProxyChangesOff: (() => void) | null = null;

  private readonly winsServers = new Map<string, string[]>();

  private siteSubnets: string[] = [];

  private refreshSiteSubnets(): void {
    const membership = this.getDirectoryStore() ? null : this.servedDomainMembership();
    if (membership === null) return;
    const conn = dialLdap(this.getTcpStack(), membership.dcAddress);
    if (!conn.ok || !conn.client) return;
    if (conn.client.bind(`${this.getHostname()}$`, membership.machineSecret).ok) {
      const root = membership.dnsName.split('.').map((label) => `DC=${label}`).join(',');
      const found = conn.client.search(`CN=Subnets,CN=Sites,CN=Configuration,${root}`, 'one', parseLdapFilter('(objectClass=subnet)'), ['cn']);
      if (found.ok) {
        this.siteSubnets = found.entries.flatMap((entry) => entry.attributes.filter((attribute) => attribute.type.toLowerCase() === 'cn').flatMap((attribute) => attribute.values));
      }
    }
    conn.client.unbind();
  }

  private firewallAddressSets(): FirewallKeywordSets {
    const ports = [...this.getPorts()];
    const unique = (values: ReadonlyArray<string | null>): string[] => [...new Set(values.filter((value): value is string => value !== null && value !== ''))];
    return {
      dns: () => unique(ports.flatMap((port) => this.effectiveDnsServers(port.getName()))),
      dhcp: () => unique(ports.map((port) => this.getDhcpServer(port.getName()))),
      wins: () => unique(ports.flatMap((port) => this.winsServers.get(port.getName()) ?? [])),
      defaultGateway: () => unique([this.getDefaultGatewayString()]),
      intranet: () => unique([
        ...ports.map((port) => {
          const address = port.getIPAddress();
          const mask = port.getSubnetMask();
          return address === null || mask === null ? null : `${address.networkAddress(mask)}/${mask.toCIDR()}`;
        }),
        ...(this.getDirectoryStore()?.listSubnets().map((subnet) => subnet.cidr) ?? this.siteSubnets),
      ]),
      rpcPorts: () => this.rpcServers.listeningPorts(),
      programListeningOn: (localPort) => this.getTcpStack().listListeners()
        .find((listener) => listener.localPort === localPort)?.identity.processName ?? null,
      localSubnets: () => unique(ports.flatMap((port) => {
        const address = port.getIPAddress();
        const mask = port.getSubnetMask();
        return [
          address === null || mask === null ? null : `${address.networkAddress(mask)}/${mask.toCIDR()}`,
          ...port.getIPv6Addresses().map((entry) => `${entry.address.getNetworkPrefix(entry.prefixLength)}/${entry.prefixLength}`),
        ];
      })),
    };
  }

  private emptyAddressSetRules(): ReadonlyArray<{ ruleId: string; ruleName: string; attribute: string }> {
    this.refreshSiteSubnets();
    const sets = this.firewallAddressSets();
    return [...this.firewallRules.values()].filter((rule) => rule.enabled).flatMap((rule) => [
      ...(addressSetIsEmpty(rule.localAddress, sets) ? [{ ruleId: rule.name, ruleName: rule.displayName, attribute: 'Local Address' }] : []),
      ...(addressSetIsEmpty(rule.remoteAddress, sets) ? [{ ruleId: rule.name, ruleName: rule.displayName, attribute: 'Remote Address' }] : []),
    ]);
  }

  private firewallStartState(): FirewallStartState {
    this.refreshSiteSubnets();
    const flag = (value: string): 'Enabled' | 'Disabled' => (value === 'True' ? 'Enabled' : 'Disabled');
    return {
      profiles: [...this.firewallProfiles.values()].map((row) => ({
        profile: row.name,
        operationMode: row.enabled === 'True' ? 'On' : 'Off',
        multicastFlows: flag(row.allowUnicastResponseToMulticast),
        logDropped: flag(row.logBlocked),
        logSuccessful: flag(row.logAllowed),
      })),
      rules: [...this.firewallRules.values()]
        .filter((rule) => rule.enabled && profileSpecMatches(rule.profile, 'Public'))
        .map((rule) => ({ ruleId: rule.name, ruleName: rule.displayName })),
      unappliedRules: this.emptyAddressSetRules(),
    };
  }

  private journalFirewall(record: FirewallLogRecord): void {
    this.eventLog.writeEventLog(FIREWALL_OPERATIONAL_LOG, FIREWALL_PROVIDER, record.eventId, 'Information', record.message, record.data);
  }

  private firewallModifier(application: string): FirewallModifier {
    return { userSid: this.auditIdentity.sidOf(this.userMgr.currentUser), application };
  }

  announceFirewallRuleChange(change: FirewallRuleChange, rule: NetFirewallRuleEntry, application: string = WMI_PROVIDER_HOST): void {
    this.journalFirewall(firewallRuleRecord(change, rule, this.firewallModifier(application)));
    if (change !== 'deleted' && rule.enabled) {
      for (const unapplied of this.emptyAddressSetRules().filter((candidate) => candidate.ruleId === rule.name)) {
        this.getBus().publish({
          topic: 'windows.firewall.rule-not-applied',
          payload: { deviceId: this.id, ruleId: unapplied.ruleId, ruleName: unapplied.ruleName, attribute: unapplied.attribute },
        });
      }
    }
    this.getBus().publish({
      topic: 'windows.firewall.rule-changed',
      payload: {
        deviceId: this.id, change, ruleId: rule.name, ruleName: rule.displayName,
        profile: rule.profile === 'Any' ? 'All' : rule.profile,
      },
    });
  }

  announceFirewallProfileChange(profile: NetFirewallProfileRow, patch: Partial<NetFirewallProfileRow>, application: string = WMI_PROVIDER_HOST): void {
    if (patch.enabled !== undefined && patch.enabled !== profile.enabled) {
      this.journalFirewall(firewallProfileRecord(profile.name, 'Enable Windows Defender Firewall', String(patch.enabled) === 'True' ? 'Yes' : 'No', this.firewallModifier(application)));
    }
    const settings: ReadonlyArray<readonly [keyof NetFirewallProfileRow, string]> = [
      ['defaultInboundAction', 'Default Inbound Action'],
      ['defaultOutboundAction', 'Default Outbound Action'],
    ];
    for (const [field, label] of settings) {
      const value = patch[field];
      if (value === undefined || value === profile[field] || value === 'NotConfigured') continue;
      this.journalFirewall(firewallProfileRecord(profile.name, label, String(value), this.firewallModifier(application)));
      this.getBus().publish({
        topic: 'windows.firewall.setting-changed',
        payload: { deviceId: this.id, profile: profile.name, setting: label, value: String(value) },
      });
    }
  }

  private _netbiosAddressesOff: (() => void) | null = null;

  private readonly netbiosNames = new NetbiosNameService({
    names: () => this.netbiosNameTable(),
    interfaces: () => this.netbiosInterfaces(),
    bind: (address, port, listener, { pid, processName }) => { this.udpBindAddress(address.toString(), port, listener, processName, undefined, { pid }); },
    unbind: (address, port) => this.udpCloseAddress(address.toString(), port),
    send: (from, to, port, payload) => { this.sendUdpDatagram(to, port, NETBIOS_NAME_PORT, payload, payload.length, { sourceIp: from }); },
  });

  private netbiosInterfaces(): NetbiosInterface[] {
    return this.getPorts().flatMap((port): NetbiosInterface[] => {
      const address = port.getIPAddress();
      const mask = port.getSubnetMask();
      const usable = !port.isCarrierless() && this.netbiosOptionOf(this.interfaceGuidOf(port.getName())) !== NETBIOS_DISABLED;
      return usable && address !== null && mask !== null ? [{ address, broadcast: address.broadcastAddress(mask), mac: port.getMAC() }] : [];
    });
  }

  private netbiosAddresses(): string[] {
    return this.netbiosInterfaces().map(({ address }) => address.toString());
  }

  private netbiosNameTable(): NetbiosName[] {
    const domain = this.domainPrincipals()?.netbios ?? 'WORKGROUP';
    return [
      { name: this.hostname, suffix: SUFFIX_WORKSTATION, group: false },
      { name: domain, suffix: SUFFIX_WORKSTATION, group: true },
      ...(this.isDomainController() ? [{ name: domain, suffix: SUFFIX_DOMAIN_CONTROLLERS, group: true }] : []),
      ...(this.svcMgr.isStarted('LanmanServer') ? [{ name: this.hostname, suffix: SUFFIX_FILE_SERVER, group: false }] : []),
    ];
  }

  protected override boundAddressHearsBroadcasts(): boolean {
    return true;
  }

  netbiosOptionOf(interfaceGuid: string): number {
    return Number(this.registry.getItemPropertyValues(netbiosInterfaceKey(interfaceGuid))?.NetbiosOptions ?? 0);
  }

  setNetbiosOption(interfaceGuid: string, option: number): number {
    if (!this.userMgr.isCurrentUserAdmin()) return NETBIOS_ACCESS_DENIED;
    const port = this.getPorts().find((candidate) => this.interfaceGuidOf(candidate.getName()) === interfaceGuid);
    if (port === undefined || port.getIPAddress() === null) return NETBIOS_IP_NOT_ENABLED;
    this.registry.applyGpoRegistryValue(netbiosInterfaceKey(interfaceGuid), 'NetbiosOptions', option, 'DWord');
    this.reconcileListeners();
    return 0;
  }

  private onPortProxyChange(deviceId: string): void {
    if (deviceId === this.id) this.reconcileListeners();
  }
  private _recoveryRunOff: (() => void) | null = null;

  private serveSmb(socket: TcpSocket): void {
    if (this.svcMgr.getService('LanmanServer')?.state !== 'Running') {
      socket.close();
      return;
    }
    const clientHost = this.reverseLookupClient(socket.remoteIp);
    this.getSmbServerHandler().register(socket as unknown as TcpStream, socket.remoteIp, clientHost, socket.remotePort);
  }

  private initDefaultSockets(): void {
    // Persist SSH server config + host key under C:\ProgramData\ssh\ on
    // first boot so OpenSSH-for-Windows files are visible from the shell.
    if (openSshInstalled(this.openSshHost(), openSshCapabilityNamed(OPENSSH_SERVER_CAPABILITY)!)) this.getSshServerContext();
  }

  private winRmPorts(transport: WinRmTransport): number[] {
    return this.winrm.listeners.filter(listener => listener.transport === transport).map(listener => listener.port);
  }

  private serveWinRm(socket: TcpSocket): void {
    this.getWinRmServerHandler().register(socket as unknown as TcpStream, socket.remoteIp, this.reverseLookupClient(socket.remoteIp), socket.remotePort);
  }

  private serveWinRmTls(socket: TcpSocket): void {
    const thumbprint = this.winrm.httpsListener()?.certificateThumbprint;
    const entry = thumbprint === undefined ? null : this.certStore.get(thumbprint);
    if (entry === null) { socket.close(); return; }
    const stream = tlsServerStream(socket, new TlsServerSession({ serverCert: entry.cert, serverPrivateKey: entry.privateKey, serverChain: this.certStore.chainOf(entry.cert), alpnProtocols: [], ...schannelServerPolicy(this.registry) }));
    this.getWinRmServerHandler().register(stream, socket.remoteIp, this.reverseLookupClient(socket.remoteIp), socket.remotePort);
  }

  private serveKdc(socket: TcpSocket): void {
    const store = this.getDirectoryStore();
    if (!store) { socket.close(); return; }
    new KdcSessionHandler({
      store, deviceId: this.getHostname(), bus: this.getBus(), nowMs: () => this.getSystemClockMs(),
      writeSecurityEvent: (eventId, entryType, message, data) =>
        this.eventLog.writeEventLog('Security', 'Microsoft-Windows-Security-Auditing', eventId, entryType, message, data),
    }).register(socket);
  }

  private serveReplication(socket: TcpSocket): void {
    const store = this.getDirectoryStore();
    if (!store) { socket.close(); return; }
    const ownIp = this.getInterfaces().map(p => p.getIPAddress()).find((ip): ip is NonNullable<typeof ip> => ip !== null)?.toString();
    new ReplicationServerHandler(
      store, this.getHostname(), this.getBus(), ownIp,
      (partnerIp) => this.replicateFrom(partnerIp),
      () => this.getReplicationSignals().log.get(),
      () => this.ntdsOptions.has('DISABLE_OUTBOUND_REPL'),
      (sourceIp) => this.replicateFrom(sourceIp),
      (dn) => this.replicationStampOf(store, dn),
      (option, enabled) => {
        if (!NTDS_OPTION_NAMES.includes(option as NtdsOption)) return false;
        this.setNtdsOption(store, option as NtdsOption, enabled);
        return true;
      },
      () => [...this.ntdsOptions],
      () => this.heldNamingContexts(store),
    ).register(socket);
  }

  private serveDfsr(socket: TcpSocket): void {
    const role = this.getDfsrRole();
    if (!role) { socket.close(); return; }
    new DfsrServerHandler(role.getGroups()).register(socket);
  }

  private serveRdp(socket: TcpSocket): void {
    const session = (topic: 'windows.session.reconnected' | 'windows.session.disconnected') => ({ userName, sessionName, clientName, clientAddress }: RdpSessionState): void => {
      this.getBus().publish({
        topic, payload: { deviceId: this.id, account: userName ?? '', logonType: REMOTE_INTERACTIVE_LOGON, sessionName, clientName, clientAddress },
      });
    };
    new RdpServerHandler({
      security: this.rdp.security,
      tlsConfig: { serverCert: this.getRdpTlsCertificate()!, serverPrivateKey: this.rdpTlsIdentity!.privateKey, ...schannelServerPolicy(this.registry) },
      standardSecurityKeys: () => (this.rdpStandardSecurityKeys ??= generateRsaKeyPair()),
      sessions: this.rdp.sessions,
      auth: {
        localName: (typed) => stripLocalQualifier(typed, this.hostname),
        checkLocal: (u, p, logonType, workstation) => this.userMgr.checkCredentials(
          u, p, logonType, false, false, workstation === undefined ? undefined : { workstation }),
        checkDomain: (u, p) => Boolean(this.tryDomainAuth(u, p)?.ok),
      },
      desktopOf: (sessionId, userName, credentials) => this.rdpDesktopOf(sessionId, userName, credentials),
      reportLogon: (user, logonType, clientAddress, failure, workstation) => {
        this.getBus().publish({
          topic: 'windows.account.logon',
          payload: {
            deviceId: this.id, account: user, success: failure === null, logonType,
            details: {
              ipAddress: clientAddress, ipPort: '0',
              ...(logonType === NETWORK_LOGON ? { ...NTLM_NETWORK_LOGON, ...(workstation === undefined ? {} : { workstation }) } : {}),
            },
            ...(failure === null ? {} : { failure }),
          },
        });
      },
      reportNetworkLogoff: (user) => {
        this.getBus().publish({
          topic: 'windows.account.logoff', payload: { deviceId: this.id, account: user, logonType: NETWORK_LOGON },
        });
      },
      reportReconnect: session('windows.session.reconnected'),
      reportDisconnect: session('windows.session.disconnected'),
    }).register(socket);
  }

  private rdpStandardSecurityKeys: RsaKeyPair | null = null;

  private readonly rdpDesktops = new Map<number, { readonly desktop: RdpDesktop; close(): void }>();

  private rdpDesktopOf(sessionId: number, userName: string, credentials: RdpCredentials | null): RdpDesktop | null {
    const existing = this.rdpDesktops.get(sessionId);
    if (existing !== undefined) return existing.desktop;
    const opened = this.openDesktop(userName, credentials?.password ?? null, { logon: 'remote-interactive', sessionId }, () => {
      const ended = this.rdp.sessions.get(sessionId) === null;
      if (ended) this.closeRdpDesktop(sessionId);
      return ended;
    }, () => this.closeRdpDesktop(sessionId));
    if (opened === null) return null;
    this.rdpDesktops.set(sessionId, opened);
    return opened.desktop;
  }

  private interactiveDomainLogon(userName: string, password: string | null): { readonly session: DomainSession | null; readonly logon: DomainLogon } {
    const logon: DomainLogon = { tickets: new KerberosTicketCache(), drives: new Map(), shares: new Map(), secret: password };
    const parsed = this.domainMembership === null ? null : parseDomainQualifiedUser(userName, this.domainMembership);
    if (parsed === null) return { session: null, logon };
    if (password !== null) this.requestKerberosTgt(logon.tickets, parsed.sam, password);
    return { session: this.lookedUpDomainSession(parsed.sam), logon };
  }

  private openDesktop(
    userName: string, password: string | null, logonSession: { readonly logon: TokenLogon; readonly sessionId: number },
    endedElsewhere: () => boolean = () => false, onClosed: () => void = () => undefined,
  ): { readonly desktop: RdpDesktop; close(): void } | null {
    const { session, logon } = this.interactiveDomainLogon(userName, password);
    const account = session?.sam ?? this.resolveAccountName(userName) ?? userName;
    const directory = `C:\\Users\\${account}`;
    this.fs.mkdirp(directory);
    const vty = this.createVtyShell(account, { primaryKind: 'powershell', directory, logonSession, domainSession: session, ...(session === null ? {} : { logon }) });
    if (vty === null) return null;
    const screen = (output: string): RdpDesktopScreen => {
      const endedHere = vty.lastEndedSession();
      const closed = endedElsewhere() || endedHere;
      if (endedHere) onClosed();
      return { output, prompt: vty.getPrompt(), cleared: vty.lastClearedScreen(), pending: vty.lastPendingInput(), closed };
    };
    const started = logonSession.logon === 'remote-interactive'
      ? vty.within(() => this.runLogonPrograms(logonSession.sessionId))
      : Promise.resolve();
    let shown = false;
    const desktop: RdpDesktop = {
      open: async () => {
        const banner = shown ? '' : PWSH_BANNER;
        shown = true;
        await started;
        return screen(banner);
      },
      type: async (line) => screen(await vty.execute(line)),
      answer: async (value) => screen(await vty.handleInput(value)),
    };
    return { desktop, close: () => vty.close() };
  }

  openRunasWindow(userName: string, password: string): { readonly desktop: RdpDesktop; close(): void } | { readonly failure: WindowsLogonFailureCause } {
    const domain = this.tryDomainAuth(userName, password);
    const account = stripLocalQualifier(userName, this.hostname);
    const failure = domain === null ? this.userMgr.checkCredentials(account, password, 2, false) : domain.ok ? null : domain.cause ?? 'bad-password';
    if (failure !== null) return { failure };
    this.runasHost().onLogon?.(account, this.userMgr.currentUser);
    return this.openDesktop(account, password, { logon: 'interactive', sessionId: CONSOLE_SESSION_ID }) ?? { failure: 'unknown-user' };
  }

  private readonly logonProgramPids = new Map<number, number[]>();

  private async runLogonPrograms(sessionId: number): Promise<void> {
    this.endLogonPrograms(sessionId);
    const running: Promise<unknown>[] = [];
    const pids = logonPrograms(this.registry).flatMap(({ name, command, path, list }) => {
      if (list === 'RunOnce' && path.startsWith('HKLM') && !this.userMgr.isAdmin(this.userMgr.currentUser)) return [];
      if (list === 'RunOnce') this.registry.removeItemProperty(path, name);
      return this.launchLogonProgram(command, sessionId, running) ?? [];
    });
    this.logonProgramPids.set(sessionId, pids);
    await Promise.all(running);
  }

  private endLogonPrograms(sessionId: number): void {
    for (const pid of this.logonProgramPids.get(sessionId) ?? []) this.procMgr.killProcess(pid, true, true);
    this.logonProgramPids.delete(sessionId);
  }

  private launchLogonProgram(typed: string, sessionId: number, running: Promise<unknown>[]): number | null {
    const command = typed.replace(/%([^%]+)%/g, (whole, name: string) => this.getEnvVar(name) ?? whole);
    const folders = ['', ...(this.getEnvVar('PATH') ?? '').split(';').filter((folder) => folder !== '').map((folder) => `${folder.replace(/\\+$/, '')}\\`)];
    const image = folders.flatMap((folder) => launchedImage(folder + command, (path) => this.fs.isFile(path)) ?? [])[0];
    if (image === undefined) return null;
    const explorer = this.procMgr.getProcessesByName('explorer.exe')[0];
    const { pid } = this.procMgr.spawnProcess(image.slice(image.lastIndexOf('\\') + 1), explorer?.pid ?? 0, this.userMgr.currentUser, {
      session: 'Console', sessionId, commandLine: command, imagePath: image,
    });
    const program = this.runTaskProgram(command, pid);
    if (program === null) return pid;
    running.push(Promise.resolve(program));
    this.procMgr.killProcess(pid, true, true);
    return null;
  }

  private closeRdpDesktop(sessionId: number): void {
    const open = this.rdpDesktops.get(sessionId);
    this.rdpDesktops.delete(sessionId);
    this.endLogonPrograms(sessionId);
    open?.close();
  }

  logoffRdpSession(sessionId: number): boolean {
    const session = this.rdp.sessions.get(sessionId);
    if (session === null || !this.rdp.sessions.logoff(sessionId)) return false;
    this.getBus().publish({
      topic: 'windows.account.logoff',
      payload: { deviceId: this.id, account: session.userName ?? '', logonType: REMOTE_INTERACTIVE_LOGON },
    });
    if (this.logonSession?.sessionId !== sessionId) this.closeRdpDesktop(sessionId);
    return true;
  }

  private enforceRdpSessionLimits(): void {
    for (const { sessionId, action } of this.rdp.sessions.expired()) {
      if (action === 'logoff') this.logoffRdpSession(sessionId);
      else this.rdp.sessions.drop(sessionId);
    }
  }

  private rdpCommand(run: (ctx: RdpCommandContext) => RdpCommandResult): string {
    const result = run({
      sessions: this.rdp.sessions,
      console: {
        userName: this.consoleUser(),
        logonTimeMs: this.getLifecycle().bootedAt()?.getTime() ?? this.simulatedDate().getTime(),
      },
      currentSessionId: this.currentSessionId(),
      administrator: this.userMgr.isCurrentUserAdmin(),
      listening: this.rdp.listening(this.svcMgr.isStarted('TermService')),
      nowMs: this.simulatedDate().getTime(),
      timezone: this.identity.timezone,
      logoff: (sessionId) => { this.logoffRdpSession(sessionId); },
      disconnect: (sessionId) => { this.rdp.sessions.drop(sessionId); },
    });
    this.commandExitStatus = result.exitCode;
    return result.output;
  }

  private serveWsus(socket: TcpSocket): void {
    const role = this.getWsusRole();
    if (!role) { socket.close(); return; }
    new WsusServerHandler(role).register(socket);
  }

  private serveLpd(socket: TcpSocket): void {
    const role = this.getPrintServerRole();
    if (!role) { socket.close(); return; }
    new LpdServerHandler(role).register(socket);
  }

  private startWinRmService(): void {
    this.svcMgr.setStartType('WinRM', 'Automatic', true);
    this.svcMgr.startService('WinRM', true);
  }

  protected reconcileListeners(): void {
    this.servicePortProjection?.reconcile();
  }

  protected declareEndpoint(declaration: WindowsEndpointDeclaration): void {
    this.servicePortProjection?.declareEndpoint(declaration);
  }

  private heldByOwnDirectory(username: string): boolean {
    const sam = username.slice(username.lastIndexOf('\\') + 1).split('@')[0];
    return this.getDirectoryStore()?.getUser(sam) != null;
  }

  belongsToDomain(): boolean {
    return this.domainPrincipals() !== null;
  }

  private readonly rpcServers = new WindowsRpcServers([{
    port: LSASS_RPC_PORT,
    owner: { image: LSASS_IMAGE },
    active: () => true,
    interfaces: () => (this.isDomainController() ? [DIRECTORY_REPLICATION_INTERFACE] : []),
    accept: (socket) => (this.isDomainController() ? this.serveReplication(socket) : serveRpcInterfaces(socket, [])),
  }, ...systemRpcServers((service) => this.svcMgr.isStarted(service))]);

  private isDomainController(): boolean {
    return Boolean(this.getDirectoryStore());
  }

  private hasFeature(name: string): boolean {
    return this.getRoleManager()?.isInstalled(name) === true;
  }

  /** This host's own RDP TLS identity certificate (PRD-Windows-Server-Advanced.md §5 P17) — lazily created once; a real client would present its own trust decision UI for this cert, which a `dialRdp()` caller stands in for via an explicit `CertificateVerifier`. */
  getTlsIdentities(): { rdp?: { cert: X509Certificate; privateKey: PkiPrivateKey }; ldap?: { cert: X509Certificate; privateKey: PkiPrivateKey } } {
    return {
      ...(this.rdpTlsIdentity ? { rdp: { cert: this.rdpTlsIdentity.cert, privateKey: this.rdpTlsIdentity.privateKey } } : {}),
      ...(this.ldapStartTlsIdentity ? { ldap: { cert: this.ldapStartTlsIdentity.cert, privateKey: this.ldapStartTlsIdentity.keyPair.privateKey } } : {}),
    };
  }

  restoreTlsIdentities(identities: { rdp?: { cert: X509Certificate; privateKey: PkiPrivateKey }; ldap?: { cert: X509Certificate; privateKey: PkiPrivateKey } }): void {
    if (identities.rdp) this.rdpTlsIdentity = { cert: identities.rdp.cert, privateKey: identities.rdp.privateKey };
    if (identities.ldap) this.ldapStartTlsIdentity = { cert: identities.ldap.cert, keyPair: { privateKey: identities.ldap.privateKey } };
  }

  getRdpTlsCertificate(): X509Certificate {
    if (!this.rdpTlsIdentity) {
      this.rdpTlsIdentity = generateSelfSignedCertificate(`CN=${this.getHostname()}`, { now: this.simulatedDate().getTime() });
    }
    return this.rdpTlsIdentity.cert;
  }

  /**
   * Dial RDP on a remote device (PRD-Windows-Server-Advanced.md §5 P17):
   * TPKT/X.224 negotiation, a real TLS 1.3 handshake standing in for the
   * CredSSP/NLA security channel, then one credential PDU.
   */
  dialRdp(targetIp: string, username: string, password: string, verifier: CertificateVerifier): RdpDialResult {
    return dialRdp(this.getTcpStack(), targetIp, username, password, { verifier }, this.hostname);
  }

  /**
   * One AD replication pull cycle against `partnerIp` (PRD-Windows-
   * Server-Advanced.md §5 P4) — asks the partner's endpoint mapper for its drsuapi port, exchanges
   * high-watermark vectors, and applies whatever the partner has that
   * this DC doesn't. Manually triggered (no KCC/scheduled replication
   * modeled, per PRD §2.2 scope).
   */
  replicateFrom(partnerIp: string): ReplicationPullResult {
    const store = this.getDirectoryStore();
    if (!store) return { ok: false, error: 'This computer is not a domain controller.', applied: 0 };
    const result = pullReplication(this.getTcpStack(), partnerIp, store, {
      inboundReplDisabled: this.ntdsOptions.has('DISABLE_INBOUND_REPL'),
    });

    this.recordReplicationCycle(partnerIp, result, store, this.siteRelationTo(store, partnerIp));
    if (result.ok && result.applied > 0) this.onDirectoryReplicated(partnerIp);
    return result;
  }

  protected informFormerRoleHolder(holder: string): void {
    const store = this.getDirectoryStore();
    if (store === null || holder === '' || holder.toLowerCase() === this.getHostname().toLowerCase()) return;
    const address = this.addressOfController(store, holder);
    if (address !== null) notifySyncNow(this.getTcpStack(), address);
  }

  private reachesForestRoot(store: DirectoryStore, holder: string): boolean {
    const root = getForestForDomain(store.dnsName)?.getRootDomain();
    const address = root ? this.resolveHostnameSync(`${holder}.${root.dnsName}`) : null;
    return address !== null && queryRemoteReplicationStatus(this.getTcpStack(), address.toString()) !== null;
  }

  private replicationStampOf(store: DirectoryStore, dn: string): EntryReplMeta | null {
    try { return store.getTree().getByDn(parseDN(dn))?.replMeta ?? null; } catch { return null; }
  }

  private heldNamingContexts(store: DirectoryStore): string[] {
    return directoryNamingContexts(store, this.getDnsServerRole()?.getZone(store.dnsName) != null);
  }

  private controllerAddressNamed(store: DirectoryStore, name: string): string | null {
    const controller = name.toLowerCase().endsWith(`.${store.dnsName.toLowerCase()}`) ? name.slice(0, -store.dnsName.length - 1) : name;
    return store.ipForDc(controller) ?? this.resolveHostnameSync(name)?.toString() ?? null;
  }

  replicationStatusOf(store: DirectoryStore, name: string, objectDn?: string): DirectoryReplicationStatus | null {
    const fqdn = `${this.hostname}.${store.dnsName}`;
    if ([fqdn, this.hostname, 'localhost'].some((own) => own.toLowerCase() === name.toLowerCase())) {
      return {
        fqdn, hostname: this.hostname, invocationId: store.getInvocationId(), log: this.getReplicationSignals().log.get(),
        outboundVector: encodeHighWatermarkVector(store.getOutboundHighWatermark()), namingContexts: this.heldNamingContexts(store),
        options: [...this.ntdsOptions], objectMeta: objectDn === undefined ? undefined : this.replicationStampOf(store, objectDn),
      };
    }
    const address = this.controllerAddressNamed(store, name);
    if (address === null) return null;
    const started = simulationNowMs();
    const answer = queryRemoteReplicationStatus(this.getTcpStack(), address, objectDn);
    return answer && {
      fqdn: answer.fqdn, hostname: answer.fqdn.split('.')[0], invocationId: answer.invocationId, log: answer.log,
      outboundVector: answer.outboundVector, namingContexts: answer.namingContexts ?? directoryNamingContexts(store, false),
      options: answer.options ?? [], objectMeta: answer.objectMeta, latencyMs: simulationNowMs() - started,
    };
  }

  protected addressOfController(store: DirectoryStore, name: string): string | null {
    return store.ipForDc(name) ?? this.resolveHostnameSync(`${name}.${store.dnsName}`)?.toString() ?? null;
  }

  protected pullFromRoleHolder(role: FsmoRole): boolean {
    const store = this.getDirectoryStore();
    const holder = store === null ? '' : operationMasterRoleHolder(store, role);
    if (store === null || holder === '' || holder.toLowerCase() === this.getHostname().toLowerCase()) return true;
    if (!store.listDomainControllers().some((dc) => dc.name.toLowerCase() === holder.toLowerCase())) return this.reachesForestRoot(store, holder);
    const address = this.addressOfController(store, holder);
    return address !== null && this.replicateFrom(address).ok;
  }

  protected onDirectoryReplicated(_fromPartner: string): void {}

  private ownIpv4(): string | null {
    return this.getInterfaces().map((p) => p.getIPAddress()).find((ip): ip is NonNullable<typeof ip> => ip !== null)?.toString() ?? null;
  }

  locateDomainControllerFor(domainName: string): { located: ReturnType<typeof locateDomainController>; clientSite: string | null } {
    const dns = this as unknown as DnsRecordLookup;
    const onLink = (address: IPAddress): boolean => this.getInterfaces().some((port) => {
      const own = port.getIPAddress();
      const mask = port.getSubnetMask();
      return own !== null && mask !== null && own.isInSameSubnet(address, mask);
    });
    const answers = (address: IPAddress): boolean => this.probeTcpReachable(address.toString(), LDAP_PORT);
    const anyDc = locateDomainController(dns, domainName, null, onLink, answers);
    if (!anyDc) return { located: null, clientSite: null };
    const clientSite = readClientSiteName(this.getTcpStack(), anyDc.address.toString());
    return { located: clientSite === null ? anyDc : (locateDomainController(dns, domainName, clientSite, onLink, answers) ?? anyDc), clientSite };
  }

  domainControllerToJoin(domain: string): string {
    return (this.locateDomainControllerFor(domain).located?.address ?? this.resolveHostnameSync(domain))?.toString() ?? '';
  }

  servedDomainMembership(): DomainMembership | null {
    const membership = this.domainMembership;
    if (membership === null || this.probeTcpReachable(membership.dcAddress, LDAP_PORT)) return membership;
    const { located } = this.locateDomainControllerFor(membership.dnsName);
    if (located !== null) this.domainMembership = { ...membership, dcAddress: located.address.toString() };
    return this.domainMembership;
  }

  private locateDomainControllerBySite(): { hostname: string; address: string; site: string | null; clientSite: string | null } | null {
    const membership = this.domainMembership;
    if (!membership) return null;
    const { located, clientSite } = this.locateDomainControllerFor(membership.dnsName);
    if (!located) return null;
    const address = located.address.toString();
    const known = discoverDc(this.getTcpStack(), address, membership.dnsName);
    return { hostname: known?.hostname ?? located.hostname.split('.')[0], address, site: known?.site ?? null, clientSite };
  }

  private listDomainControllersForNltest(): { dnsName: string; source: string; controllers: Array<{ hostname: string; site: string | null; pdc: boolean }> } | null {
    const store = this.getDirectoryStore();
    if (store) {
      const pdc = store.getDomainFsmoRoleOwner('PDCEmulator');
      return {
        dnsName: store.dnsName, source: `${this.getHostname()}`,
        controllers: store.listDomainControllers().map((dc) => ({ hostname: dc.name, site: store.siteForDc(dc.name), pdc: dc.name.toLowerCase() === pdc.toLowerCase() })),
      };
    }
    const served = this.servedDomainMembership();
    if (!served) return null;
    const listed = listDomainControllers(this.getTcpStack(), { computerName: this.getHostname(), membership: served });
    if (!listed) return null;
    const located = discoverDc(this.getTcpStack(), served.dcAddress, served.dnsName);
    return {
      dnsName: served.dnsName, source: located?.hostname ?? served.dcAddress,
      controllers: listed.map((dc) => ({ ...dc, pdc: false })),
    };
  }

  /**
   * Explicit site assignment (Move-ADDirectoryServer) takes precedence over the subnet-derived guess for both ends, same precedence as
   * `resolveIpToSite`/`Get-ADDomainController` (forest/sites.ts header).
   */
  protected siteRelationTo(store: import('./windows/server/ad/DirectoryStore').DirectoryStore, partnerIp: string): 'intra-site' | 'inter-site' {
    const ownIp = this.getInterfaces().map(p => p.getIPAddress()).find((ip): ip is NonNullable<typeof ip> => ip !== null)?.toString();
    const ownSite = store.siteForDc(this.getHostname()) ?? (ownIp ? store.siteForIp(ownIp) : null);
    const partnerDcName = store.dcForIp(partnerIp);
    const partnerSite = (partnerDcName ? store.siteForDc(partnerDcName) : null) ?? store.siteForIp(partnerIp);
    return ownSite !== null && partnerSite !== null && ownSite !== partnerSite ? 'inter-site' : 'intra-site';
  }

  protected recordReplicationCycle(
    partnerIp: string, result: ReplicationPullResult,
    store: import('./windows/server/ad/DirectoryStore').DirectoryStore,
    siteRelation: 'intra-site' | 'inter-site',
  ): void {
    this.getBus().publish(
      result.ok
        ? {
            topic: 'replication.pull.completed',
            payload: {
              deviceId: this.getHostname(), invocationId: store.getInvocationId(), partnerAddress: partnerIp,
              applied: result.applied, siteRelation, remoteInvocationId: result.responderInvocationId,
            },
          }
        : {
            topic: 'replication.pull.failed',
            payload: {
              deviceId: this.getHostname(), invocationId: store.getInvocationId(), partnerAddress: partnerIp,
              error: result.error ?? 'unknown error', status: result.status, siteRelation,
            },
          },
    );
  }

  private setNtdsOption(store: DirectoryStore, option: NtdsOption, enabled: boolean): void {
    if (enabled) this.ntdsOptions.add(option); else this.ntdsOptions.delete(option);
    store.recordAgentOptions(this.getHostname(), ntdsOptionBits(this.ntdsOptions));
  }

  getNtdsOptions(): NtdsOption[] { return [...this.ntdsOptions]; }

  restoreNtdsOptions(options: readonly NtdsOption[]): void {
    this.ntdsOptions.clear();
    for (const option of options) this.ntdsOptions.add(option);
  }

  /** PRD-Windows-Server-Advanced.md §5 P6 — every past `replicateFrom` cycle, annotated intra-/inter-site. */
  getReplicationLog(): readonly ReplicationLogEntry[] { return this.replicationSignals.log.get(); }

  /** PRD-Windows-Server-Advanced.md §5 P12 — observable read-models for this DC's Kerberos KDC and AD replication activity. */
  getKerberosSignals(): KerberosSignalStore { return this.kerberosSignals; }
  getReplicationSignals(): ReplicationSignalStore { return this.replicationSignals; }

  /** PRD-Windows-Server-Advanced.md §5 P23 — observable read-models for AD CS/RDP/cluster/DFSR activity. */
  getAdcsSignals(): AdcsSignalStore { return this.adcsSignals; }
  getRdpSignals(): RdpSignalStore { return this.rdpSignals; }
  getClusterSignals(): ClusterSignalStore { return this.clusterSignals; }
  getDfsSignals(): DfsSignalStore { return this.dfsSignals; }

  /** Best-effort reverse DNS for the SMB session table's ClientComputerName column. */
  private reverseLookupClient(ip: string): string {
    return this.resolveAddressName(ip) ?? ip;
  }

  /**
   * Le nom d'une adresse, dans l'ordre du client Windows : fichier hosts,
   * puis cache du resolveur. C'est la moitie qui n'attend rien, donc la
   * seule qu'un appelant synchrone puisse lire ; `resolveAddressNameAsync`
   * y ajoute l'interrogation PTR. Une seule ecriture derriere les trois
   * appelants, sans quoi cette machine nommerait un poste ici et pas la.
   */
  private dnsCacheValue(qname: string, qtype: number): string | null {
    const hit = this.dnsCache.lookup(qname, qtype);
    if (hit.kind !== 'hit') return null;
    for (const rr of hit.records) {
      if (rr.data.type !== qtype) continue;
      const legacy = resourceRecordToLegacyRecord(rr);
      if (legacy) return legacy.value;
    }
    return null;
  }

  resolveAddressName(ip: string): string | null {
    const fromHosts = this.readHostsFile().reverse(ip)?.canonicalName;
    if (fromHosts) return fromHosts;
    return this.dnsCacheValue(ptrQName(ip), RRType.PTR);
  }

  /** La meme question, avec le droit d'interroger un serveur DNS. */
  async resolveAddressNameAsync(ip: string): Promise<string | null> {
    const local = this.resolveAddressName(ip);
    if (local) return local;
    const arpa = ptrQName(ip);
    const seen = new Set<string>();
    for (const [ifName] of this.ports) {
      for (const server of this.effectiveDnsServers(ifName)) {
        if (seen.has(server)) continue;
        seen.add(server);
        let response;
        try { response = await this.queryDnsServer(new IPAddress(server), arpa, 'PTR'); }
        catch { continue; }
        const ptr = response?.answers.find((rr) => rr.data.type === RRType.PTR);
        if (ptr) {
          this.dnsCache.storePositive(response!.answers, arpa);
          return (ptr.data as PtrRecordData).ptrdname;
        }
      }
    }
    return null;
  }

  private sshdRuntime: { readonly context: WindowsSshServerContext; readonly ports: Set<number> } | null = null;

  private sshdPortsOf(context: WindowsSshServerContext): number[] {
    const ports = [...context.rawConfig.matchAll(/^\s*port\s+(\d+)/gim)].map((match) => Number(match[1]));
    return ports.length === 0 ? [22] : ports;
  }

  private readonly sshPeerPorts = new Map<string, number>();
  private readonly sshPeerEndpoints = new Map<string, { readonly address: string; readonly port: number }>();

  private sshdProcessId(): number | null {
    return this.procMgr.getProcessesByName('sshd')[0]?.pid ?? null;
  }

  private openSshdListeners(identity: ListenerIdentity): void {
    this.sshdRuntime ??= { context: this.buildSshServerContext(), ports: new Set() };
    if (!this.registry.testPath(OPENSSH_REGISTRY_KEY)) this.registry.newItem(OPENSSH_REGISTRY_KEY, true);
    const runtime = this.sshdRuntime;
    const stack = this.getTcpStack();
    const desired = new Set(this.sshdPortsOf(runtime.context));
    for (const port of [...runtime.ports]) {
      if (desired.has(port)) continue;
      for (const family of DUAL_STACK) stack.closeListener(port, wildcardAddressOf(family));
      runtime.ports.delete(port);
    }
    for (const port of desired) {
      if (runtime.ports.has(port)) continue;
      for (const family of DUAL_STACK) {
        stack.listen(port, {
          identity,
          onAccept: (socket) => {
            this.sshPeerPorts.set(socket.remoteIp, socket.remotePort);
            this.sshPeerEndpoints.set(socket.remoteIp, { address: socket.localIp, port: socket.localPort });
            this.getSshServerHandler().register(socket as unknown as TcpStream, socket.remoteIp);
          },
        }, wildcardAddressOf(family));
      }
      runtime.ports.add(port);
    }
  }

  private sshDefaultShell(): WindowsDefaultShell {
    const configured = this.registry.getItemPropertyValues(OPENSSH_REGISTRY_KEY)?.DefaultShell;
    const path = typeof configured === 'string' && configured !== '' ? configured : 'C:\\Windows\\System32\\cmd.exe';
    return { path: path.replace(/\//g, '\\').toLowerCase(), kind: /(^|[\\/])(powershell|pwsh)\.exe$/i.test(path) ? 'powershell' : 'cmd' };
  }

  openSshHost(): OpenSshHost {
    return { files: this.fs, services: this.svcMgr, firewallRules: this.firewallRules };
  }

  private closeSshdListeners(): void {
    const runtime = this.sshdRuntime;
    if (runtime === null) return;
    const stack = this.getTcpStack();
    for (const port of runtime.ports) for (const family of DUAL_STACK) stack.closeListener(port, wildcardAddressOf(family));
    this.sshdRuntime = null;
  }

  getSshServerContext(): WindowsSshServerContext {
    return this.sshdRuntime?.context ?? this.buildSshServerContext();
  }

  /** Build a fresh ISshServerContext bound to this machine's NTFS / users. */
  private buildSshServerContext(): WindowsSshServerContext {
    return new WindowsSshServerContext(this.fs, this.userMgr, this.hostname, {}, {
      executeCmdCommand: (line: string) => this.executeCmdCommand(line),
      nowMs: () => this.simulatedDate().getTime(),
      getCwd: () => this.getCwd(),
      createVtyShell: (user: string) => this.createVtyShell(user, { elevated: true, primaryKind: this.sshDefaultShell().kind }),
      runExecAs: (user: string, line: string, stdin?: string) => this.runExecAs(user, line, stdin),
      createInteractiveShell: () => new SshInteractiveShell((line, hooks) => (hooks.nested === true ? null : planWinPingStream(this, line))),
      bindForwardedAgent: (user: string, agent: AgentPort) => this.bindForwardedAgent(user, agent),
      shellBanner: () => this.getSshMotd(),
      clientPort: (fromIp: string) => this.sshPeerPorts.get(fromIp),
      serverEndpoint: (fromIp: string) => this.sshPeerEndpoints.get(fromIp) ?? null,
      sshdProcessId: () => this.sshdProcessId(),
      defaultShell: () => this.sshDefaultShell(),
      sidOf: (principal) => this.principalSid(principal),
    },
    // Publish a `windows.account.logon` per inbound SSH auth attempt
    // — the SecurityAuditProjection turns each into a 4624 / 4625 in
    // the Security event log, matching what OpenSSH-for-Windows logs.
    // Win32-OpenSSH: S4U (LsaLogonUser, Network = type 3) for a key, LogonUserExExW
    // (NETWORK_CLEARTEXT = type 8) for a password -- never type 10, which is RDP.
    ({ user, success, method, failure }) => {
      this.getBus().publish({
        topic: 'windows.account.logon',
        payload: {
          deviceId: this.id, account: user, success, logonType: method === 'password' ? 8 : 3,
          details: withSshdProcess(S4U_LOGON, this.sshdProcessId()), ...(failure === undefined ? {} : { failure }),
        },
      });
    },
    // Paired logoff hook — turns into 4634 (Logoff) in the Security
    // event log when the SSH session ends.
    (user) => {
      this.getBus().publish({
        topic: 'windows.account.logoff',
        payload: { deviceId: this.id, account: user, logonType: 10 },
      });
    },
    () => this.getSshBanner(),
    (message) => { this.eventLog.writeEventLog('OpenSSH/Operational', 'OpenSSH', 4, 'Information', `sshd: ${message}`); });
  }

  private _sshHost: CrossVendorSshHost | null = null;
  private _sshAuthority: WindowsUserManagerAuthority | null = null;

  getSshHost(): CrossVendorSshHost {
    if (!this._sshAuthority) {
      this._sshAuthority = new WindowsUserManagerAuthority({
        userMgr: this.userMgr,
        deviceId: this.id,
        hostname: this.hostname,
        recordSshLogin: (user, fromIp, fromHost, accepted) => this.recordSshLogin(user, fromIp, fromHost, accepted),
      });
    }
    if (!this._sshHost) {
      this._sshHost = new CrossVendorSshHost({
        deviceId: this.id,
        hostname: this.hostname,
        vendor: 'windows',
        bus: this.getBus(),
        authority: this._sshAuthority,
        banner: this.getSshBanner(),
        motd: this.getSshMotd(),
        active: this.isSshActive(),
        now: () => this.simulatedDate().getTime(),
      });
    } else {
      this._sshHost.setSshActive(this.isSshActive());
      this._sshHost.setHostname(this.hostname);
      this._sshHost.setBanner(this.getSshBanner());
      this._sshHost.setMotd(this.getSshMotd());
    }
    return this._sshHost;
  }

  /** Build a SshServerHandler ready to be hooked onto a TcpConnection. */
  getSshServerHandler(): SshServerHandler {
    return new SshServerHandler(this.getSshServerContext());
  }

  /** Build a SmbServerHandler ready to be hooked onto a TcpConnection (one per accept, like SSH). */
  getSmbServerHandler(): SmbServerHandler {
    return new SmbServerHandler({
      fs: this.fs,
      userMgr: this.userMgr,
      shares: this.smbShares,
      sessions: this.smbSessions,
      configuration: this.smbServerConfiguration,
      now: () => this.simulatedDate().getTime(),
      hostname: this.hostname,
      heldByDirectory: (u) => this.heldByOwnDirectory(u),
      domainAuth: (u, p) => this.tryDomainAuth(u, p),
      kerberosAuth: (apReq) => this.acceptKerberosClient(apReq),
      dfsNamespaces: () => this.getDfsNamespaceRole(),
      accountLabel: (sam, viaDomain) => this.remoteAccountLabel(sam, viaDomain),
      networkTokenFiltered: (u) => this.uacFiltersToken(u, 'network'),
      acceptsNtlmV1: () => acceptsNtlmV1(this.registry),
      holdsPrivilege: (privilege, identities) =>
        this.userRights.heldBy(privilege, new Set(identities.map(name => this.userMgr.getGroup(name)?.sid ?? this.principalSid(name)))),
      shareConnected: (share, path, user, address, port) => this.auditShareAccessed(share, path, user, address, port),
    });
  }

  /**
   * Dial a remote SMB share over the real network (`net use`, UNC access
   * from cmd/PowerShell). Real TCP handshake through `tcpv2` — routing,
   * cables and a stopped `LanmanServer` on the far end all behave exactly
   * as they do for any other TCP client on this device.
   */
  dialSmbShare(targetIp: string, shareName: string, username: string, password: string, requirements: SmbMappingRequirements = {}, serverName = ''): SmbDialResult {
    const apReq = this.smbServiceTicket(username, serverName);
    return dialSmbShare({
      tcpStack: this.getTcpStack(), targetIp, shareName, username, password, workstation: this.hostname, ...(apReq === null ? { ntlmV1: sendsNtlmV1(this.registry) } : { apReq }), ...requirements,
      sign: requirements.sign === true || this.smbClientConfiguration.get('RequireSecuritySignature') === true,
    });
  }

  private smbParametersUnder(key: string): SmbParameterStore {
    return {
      read: (name) => {
        const value = readRegistryValue(this.registry, key, name);
        return value === undefined ? undefined : Number(value);
      },
      write: (name, value) => { this.registry.setValue(parseRegistryAddress(key)!, name, 'DWord', value); },
    };
  }

  private smbServiceTicket(username: string, serverName: string): Uint8Array | null {
    if (serverName === '' || IPAddress.tryParse(serverName) !== null || this.activeDomainSession() === null) return null;
    return username.toLowerCase() === this.networkIdentity().account.toLowerCase() ? this.kerberosApReqFor(serverName.split('.')[0], 'cifs') : null;
  }

  private acceptKerberosClient(apReq: Uint8Array): { sam: string; groups: string[] } | null {
    const identity = this.kerberosServiceIdentity();
    const sam = identity === undefined ? null : verifyApReq(apReq, identity);
    return sam === null ? null : { sam, groups: this.domainGroupsOf(sam) };
  }

  /** Build a WinRmServerHandler ready to be hooked onto a TcpConnection (one per accept). */
  getWinRmServerHandler(): WinRmServerHandler {
    return new WinRmServerHandler({
      hostname: this.hostname,
      userMgr: this.userMgr,
      heldByDirectory: (u) => this.heldByOwnDirectory(u),
      domainAuth: (u, p) => this.tryDomainAuth(u, p),
      wec: { receiveForwardedEvent: (subscriptionId, sourceMachine, event) => this.receiveForwardedEvent(subscriptionId, sourceMachine, event) },
      kerberos: this.kerberosServiceIdentity(),
      runCommand: (line, identity) => this.runRemoteLine(line, identity),
      openShell: (identity) => this.openWinRmShell(identity),
      refreshPolicy: (scope, delayMinutes, identity) => this.refreshPolicyForAdministrator(scope, delayMinutes, identity),
      journal: this.winRmJournal,
      mechanisms: () => this.winrm.serviceMechanisms,
      allowsRemoteShell: () => this.winrm.allowsRemoteShell,
      accountLabel: (sam, viaDomain) => this.remoteAccountLabel(sam, viaDomain),
    });
  }

  private kerberosServiceIdentity(): KerberosServiceIdentity | undefined {
    const store = this.getDirectoryStore();
    if (store) {
      const secret = store.getComputerSecret(this.getHostname());
      return secret !== null
        ? { realm: store.getRealm(), serviceSecret: secret, hostName: this.getHostname(), clockMs: () => this.getSystemClockMs() }
        : undefined;
    }
    return this.domainMembership
      ? {
        realm: this.domainMembership.dnsName.toUpperCase(), serviceSecret: this.domainMembership.machineSecret,
        hostName: this.getHostname(), clockMs: () => this.getSystemClockMs(),
      }
      : undefined;
  }

  grantRemoteAdministrationToLocalAccounts(): void {
    this.registry.setItemProperty(UAC_POLICY_KEY, 'LocalAccountTokenFilterPolicy', 1);
  }

  private readonly winRmJournal: WinRmJournal = winRmJournal((log, source, eventId, entryType, message, data) =>
    void this.eventLog.writeEventLog(log, source, eventId, entryType as 'Information' | 'Error', message, data));

  private remoteAccountLabel(sam: string, viaDomain: boolean): string {
    const authority = viaDomain ? this.domainMembership?.netbiosName ?? this.getDirectoryStore()?.getRealm().split('.')[0] : undefined;
    return `${(authority ?? this.hostname).toUpperCase()}\\${sam}`;
  }

  private runWinrm(args: string[]): string {
    return cmdWinrm({
      config: this.winrm,
      administrator: this.userMgr.isCurrentUserAdmin(),
      addresses: this.winRmAddresses(),
      quickConfigure: () => this.enableRemoteManagement(),
    }, args);
  }

  winRmAddresses(): string[] {
    const configured = [...this.ports.values()].map(port => port.getIPAddress()?.toString()).filter((ip): ip is string => ip !== undefined);
    return ['127.0.0.1', ...configured, '::1'];
  }

  enableRemoteManagement(): void {
    this.winrm.enable();
    this.allowRemoteManagementThroughFirewall();
    this.grantRemoteAdministrationToLocalAccounts();
  }

  protected shipRemoteManagement(): void {
    this.svcMgr.shipRunning('WinRM');
    this.winrm.enable();
    this.allowRemoteManagementThroughFirewall();
  }

  protected allowRemoteManagementThroughFirewall(): void {
    for (const name of WINRM_FIREWALL_RULES) {
      const key = firewallRuleKey(name);
      const rule = this.firewallRules.get(key);
      if (rule !== undefined && !rule.enabled) this.firewallRules.set(key, { ...rule, enabled: true });
    }
  }

  allowFileSharingThroughFirewall(): void {
    for (const rule of firewallRulesDisabledIn(this.firewallRules, FILE_AND_PRINTER_SHARING_GROUP)) {
      rule.enabled = true;
      this.announceFirewallRuleChange('modified', rule);
    }
  }

  private authenticatedSession: DomainSession | null = null;

  private activeDomainSession(): DomainSession | null {
    const current = this.userMgr.currentUser;
    return this.domainSession?.sam.toLowerCase() === current.slice(current.indexOf('\\') + 1).toLowerCase() ? this.domainSession : null;
  }

  private domainSessionOf(identity: WinRmIdentity): DomainSession | null {
    const domain = this.domainPrincipals();
    if (!identity.viaDomain || domain === null) return null;
    return this.lookedUpDomainSession(identity.sam)
      ?? { netbiosName: domain.netbios, sam: identity.sam, groups: this.domainGroupsOf(identity.sam) };
  }

  private lookedUpDomainSession(sam: string): DomainSession | null {
    const membership = this.getDirectoryStore() === null ? this.servedDomainMembership() : null;
    if (membership === null) return null;
    this.authenticatedSession = lookupDomainSession(
      this.getTcpStack(), membership,
      { user: `${this.getHostname()}$`, password: membership.machineSecret }, sam);
    return this.authenticatedSession;
  }

  private domainGroupsOf(sam: string): string[] {
    const store = this.getDirectoryStore();
    if (store) return store.groupsForUser(sam).map(g => g.name);
    const session = this.lookedUpDomainSession(sam);
    return [...new Set([...session?.groups ?? [], ...session?.token?.groups.map(group => leafName(group.name)) ?? []])];
  }

  private isRemoteAdministrator(identity: WinRmIdentity): boolean {
    if (!identity.viaDomain) return this.userMgr.isAdmin(identity.sam) && !this.uacFiltersToken(identity.sam, 'network');
    const session = this.domainSessionOf(identity);
    if (session === null) return false;
    const directoryAdministrator = this.getDirectoryStore() !== null && session.groups.includes('Administrators');
    return directoryAdministrator || this.userMgr.hasAnyMember('Administrators', domainAccountNames(session));
  }

  private refreshPolicyForAdministrator(scope: 'both' | 'computer' | 'user', delayMinutes: number, identity: WinRmIdentity): WinRmCommandResult {
    if (!this.winrm.enabled || !this.isRemoteAdministrator(identity)) return { ok: false, message: 'Access is denied.' };
    setTimeout(() => {
      if (delayMinutes > 0) this.advanceTime(delayMinutes * 60_000);
      this.gpupdateForce(scope);
    }, 0);
    return { ok: true, output: '' };
  }

  private admitsRemoteManagement(identity: WinRmIdentity): boolean {
    const session = this.domainSessionOf(identity);
    const accounts = session === null ? [identity.sam] : domainAccountNames(session);
    return this.isRemoteAdministrator(identity) || this.userMgr.hasAnyMember('Remote Management Users', accounts);
  }

  private openWinRmShell(identity: WinRmIdentity): WinRmShellHost | null {
    if (!this.winrm.enabled || !this.admitsRemoteManagement(identity)) return null;
    const account = this.resolveAccountName(identity.sam) ?? identity.sam;
    const directory = `C:\\Users\\${account}\\Documents`;
    this.fs.mkdirp(directory);
    const vty = this.createVtyShell(account, { primaryKind: 'powershell', directory, elevated: this.isRemoteAdministrator(identity), logonSession: { logon: 'network', sessionId: SERVICES_SESSION_ID }, domainSession: this.domainSessionOf(identity) });
    if (vty === null) return null;
    vty.setScriptVariable('PSSenderInfo', this.remoteSenderInfo(this.remoteAccountLabel(account, identity.viaDomain)));
    return {
      prompt: () => vty.getPrompt(),
      run: async (line) => {
        const leaving = EXIT_PSSESSION.test(line);
        if (leaving && !vty.isNested()) return { output: '', prompt: vty.getPrompt(), ended: true };
        const output = await vty.execute(leaving ? 'exit' : line);
        return { output, prompt: vty.getPrompt(), ended: vty.lastEndedSession() };
      },
      invoke: (invocation) => {
        const outcome = vty.invokeScript(decodeInvocation(invocation));
        return outcome instanceof Promise ? outcome.then(encodeItems) : encodeItems(outcome);
      },
      complete: (line) => ({ candidates: vty.getCompletions(line), start: vty.completionStart(line) }),
      close: () => vty.close(),
    };
  }

  private remoteSenderInfo(qualified: string): PSValue {
    return {
      UserInfo: { Identity: { AuthenticationType: 'Negotiate', IsAuthenticated: true, Name: qualified }, WindowsIdentity: qualified },
      ClientTimeZone: null,
      ConnectionString: `http://${this.hostname}:${WINRM_HTTP_PORT}/wsman?PSVersion=7.6.0`,
      ApplicationArguments: {},
      ConnectedUser: qualified,
      RunAsUser: qualified,
    } as unknown as PSValue;
  }

  private runRemoteLine(line: string, identity: WinRmIdentity): WinRmCommandResult {
    if (!this.winrm.enabled) return { ok: false, message: 'Access is denied.' };
    if (!this.isRemoteAdministrator(identity)) return { ok: false, message: 'Access is denied.' };
    const previous = this.userMgr.currentUser;
    this.setCurrentUser(identity.sam);
    try {
      return { ok: true, output: this.getPowerShellInterpreter().execute(line) };
    } catch (error) {
      return { ok: true, output: error instanceof Error ? error.message : String(error) };
    } finally {
      this.setCurrentUser(previous);
    }
  }

  private winRmAuthentication(
    computerName: string, credential?: { username: string; password: string },
  ): { credential: { username: string; password: string } } | { apReq: Uint8Array } | null {
    if (credential) return { credential };
    const apReq = IPAddress.tryParse(computerName) === null ? this.kerberosApReqFor(computerName.split('.')[0], 'HTTP') : null;
    return apReq === null ? null : { apReq };
  }

  private knowsDomainPrincipal(username: string): boolean {
    const store = this.getDirectoryStore();
    const names = store === null
      ? (this.domainMembership === null ? [] : [this.domainMembership.netbiosName, this.domainMembership.dnsName])
      : [store.getRealm(), store.getRealm().split('.')[0]];
    if (names.length === 0) return false;
    const qualifier = username.includes('\\') ? username.split('\\')[0] : username.split('@')[1];
    return qualifier === undefined || names.some(name => name.toLowerCase() === qualifier.toLowerCase());
  }

  private runspaceAuthentication(
    request: WinRmConnectionRequest,
  ): { credential: { username: string; password: string } } | { apReq: Uint8Array } | { refusal: string } {
    const { computerName, credential } = request;
    const byAddress = IPAddress.tryParse(computerName) !== null;
    const own = this.hostname.toLowerCase();
    const local = ['localhost', '127.0.0.1', own].includes(computerName.toLowerCase());
    const authenticated = request.useSsl === true || request.throughRpc === true || local || this.winrm.trusts(computerName);
    if (credential !== undefined) {
      const kerberos = !byAddress && this.knowsDomainPrincipal(credential.username);
      return authenticated || kerberos ? { credential } : { refusal: WINRM_UNTRUSTED_HOST };
    }
    const ticket = this.winRmAuthentication(computerName);
    if (ticket !== null) return ticket;
    if (byAddress && !local && request.throughRpc !== true) return { refusal: WINRM_ADDRESS_NEEDS_CREDENTIAL };
    if (!authenticated) return { refusal: WINRM_UNTRUSTED_HOST };
    const identity = this.networkIdentity();
    return { credential: { username: identity.account, password: identity.secret } };
  }

  runRemoteRequest(computerName: string, request: Record<string, unknown>, credential?: { username: string; password: string }): WinRmRunResult {
    const target = this.resolveHostnameSync(computerName);
    if (!target) {
      return { ok: false, error: `The computer "${computerName}" could not be resolved.` };
    }
    const own = this.networkIdentity();
    const authentication = this.winRmAuthentication(computerName, credential) ?? { credential: { username: own.account, password: own.secret } };
    const outcome = runWinRmRequest({ tcpStack: this.getTcpStack(), targetIp: target.toString(), request, workstation: this.hostname, ...authentication });
    return outcome.error === undefined ? outcome : { ...outcome, error: refusalSeenBy(credential, outcome.error) };
  }

  private runShutdown(args: string[]): string {
    const result = this.power.runShutdown(args);
    this.commandExitStatus = result.exitCode;
    return result.output;
  }

  private runRemoteTool(command: string, remote: RemoteTarget): string {
    const line = [command, ...remote.rest].join(' ');
    const outcome = this.runRemoteCommand(remote.host, line, remote.credential);
    if (outcome.ok) return outcome.output ?? '';
    this.commandExitStatus = 1;
    const unreachable = outcome.error === undefined || outcome.error.includes('could not be resolved') || outcome.error.startsWith('WinRM cannot complete');
    return `ERROR: ${unreachable ? 'The RPC server is unavailable.' : outcome.error}`;
  }

  runRemoteCommand(computerName: string, line: string, credential?: { username: string; password: string }): WinRmRunResult {
    return this.runRemoteRequest(computerName, { op: 'run', line }, credential);
  }

  adminApReqFor(serviceName: string): Uint8Array | null {
    return this.kerberosApReqFor(serviceName, 'host');
  }

  authenticateAdministrator(apReq: Uint8Array): boolean {
    const identity = this.kerberosServiceIdentity();
    const sam = identity ? verifyApReq(apReq, identity) : null;
    return sam !== null && this.isRemoteAdministrator({ sam, viaDomain: true });
  }

  private kerberosApReqFor(serviceName: string, serviceClass: 'cifs' | 'HTTP' | 'host'): Uint8Array | null {
    if (!this.domainMembership || !this.domainSession) return null;
    const realm = this.domainMembership.dnsName.toUpperCase();
    const cname = principalName(PrincipalNameType.NT_PRINCIPAL, this.domainSession.sam);
    const service = this.kerberosServiceTicket(serviceName, `${serviceClass}/${serviceName} @ ${realm}`, cname, realm);
    return service === null ? null : buildApReq(service.ticket, service.sessionKey, cname, realm, KU_AP_REQ_AUTHENTICATOR, this.getSystemClockMs());
  }

  private kerberosServiceTicket(serviceName: string, serverPrincipal: string, cname: PrincipalName, realm: string): CachedTicket | null {
    const cached = this.kerberosTicketCache.current(serverPrincipal, this.getSystemClockMs());
    if (cached !== undefined) return cached;
    const tgt = this.kerberosTicketCache.getTgt();
    if (!tgt || !this.domainMembership) return null;
    const conn = dialKdc(this.getTcpStack(), (this.servedDomainMembership() ?? this.domainMembership).dcAddress);
    if (!conn.ok || !conn.client) return null;
    const tgs = conn.client.tgsExchange(tgt.ticket, tgt.sessionKey, cname, realm, serviceName, realm, KDC_OPT_FORWARDABLE | KDC_OPT_RENEWABLE);
    if (!tgs.ok || !tgs.ticket || !tgs.sessionKey || !tgs.encKdcRepPart) return null;
    const granted: CachedTicket = {
      clientPrincipal: tgt.clientPrincipal, serverPrincipal, ticket: tgs.ticket, sessionKey: tgs.sessionKey, encKdcRepPart: tgs.encKdcRepPart,
    };
    this.kerberosTicketCache.add(granted);
    return granted;
  }

  // ─── Domain join / logon (PRD-Windows-Server.md §5 P6) ──────────────

  getDomainMembership(): DomainMembership | null { return this.domainMembership; }
  getDomainSession(): DomainSession | null { return this.domainSession; }

  /**
   * `Add-Computer -DomainName`/`netdom join` — real LDAP `AddRequest`
   * dialogue against the DC at `dcAddress` (no DNS SRV discovery yet,
   * P7 dependency — callers resolve the DC address themselves).
   */
  joinDomainNow(
    domainName: string, dcAddress: string, credentialUser: string, credentialPassword: string,
    opts: { ouPath?: string; newName?: string } = {},
  ): DomainJoinResult {
    if (this.domainMembership) {
      return { ok: false, message: `The computer '${this.getHostname()}' is already joined to a domain.` };
    }
    const computerName = opts.newName || this.getHostname();
    const result = joinDomain({
      tcpStack: this.getTcpStack(),
      computerName,
      domainName,
      dcAddress,
      credentialUser,
      credentialPassword,
      ouPath: opts.ouPath,
    });
    if (result.ok && result.membership) {
      this.adoptDomainMembership(result.membership);
      this.userMgr.trustDomainGroups(result.membership.netbiosName);
      if (opts.newName) this.setHostname(opts.newName);
      void this.registerHostInDomainDns();
    }
    return result;
  }

  /**
   * What a machine does once it belongs to a domain: it puts its own A
   * record into the domain's zone by RFC 2136 update, so every other
   * machine resolves it by name without anyone editing a hosts file.
   * Sent to the DNS server this machine is configured with — the update
   * crosses the wire and the SERVER decides whether to accept it.
   */
  async registerHostInDomainDns(): Promise<boolean> {
    const membership = this.domainMembership;
    if (!membership) return false;
    const resolver = this.firstConfiguredDnsServerAddress();
    const registering = this.getInterfaces().filter(port => this.dnsClientSettings.interfaceSettings(this.interfaceGuidOf(port.getName())).registerThisConnectionsAddress);
    const address = registering.map(p => p.getIPAddress()).find(ip => ip !== null);
    if (!resolver || !address) return false;
    const outcome = await sendDynamicUpdate(
      this, resolver,
      hostRegistrationRequest(membership.dnsName, this.getHostname(), address),
    );
    for (const port of registering) {
      const connectionAddress = port.getIPAddress();
      const settings = this.dnsClientSettings.interfaceSettings(this.interfaceGuidOf(port.getName()));
      const suffix = this.getConnectionDnsSuffix(port.getName());
      if (!settings.useSuffixWhenRegistering || connectionAddress === null || suffix === '' || suffix.toLowerCase() === membership.dnsName.toLowerCase()) continue;
      await sendDynamicUpdate(this, resolver, hostRegistrationRequest(suffix, this.getHostname(), connectionAddress));
    }
    return outcome.rcode === DnsRcode.NOERROR;
  }

  private firstConfiguredDnsServerAddress(): IPAddress | null {
    const first = this.firstConfiguredDnsServer();
    return first ? IPAddress.tryParse(first) : null;
  }

  captureDomainState(): WindowsDomainState | null {
    const groupPolicy: GroupPolicyClientState = {
      appliedComputer: [...this.gpoAppliedNames],
      appliedUser: [...this.gpoAppliedUserNames],
      managedValues: [...this.gpoPolicyValues].map(([identity, { key, valueName }]) => ({ identity, key, valueName })),
      lastAppliedAt: this.gpoLastAppliedAt ? this.gpoLastAppliedAt.toISOString() : null,
      logonBanner: this.gpoLogonBanner ? { ...this.gpoLogonBanner } : null,
      startupScript: this.gpoStartupScript,
      ...(this.gpoSource === null ? {} : { source: this.gpoSource }),
      signature: this.gpoLastSignature,
      refreshCycle: this.gpoRefreshCycle,
    };
    const applied = groupPolicy.lastAppliedAt !== null || groupPolicy.logonBanner !== null || groupPolicy.startupScript !== null
      || groupPolicy.appliedComputer.length + groupPolicy.appliedUser.length + groupPolicy.managedValues.length > 0;
    const state: WindowsDomainState = {
      ...(this.domainMembership ? { membership: { ...this.domainMembership } } : {}),
      ...(this.installedServiceAccounts.size > 0 ? { serviceAccounts: [...this.installedServiceAccounts] } : {}),
      ...(applied ? { groupPolicy } : {}),
    };
    return Object.keys(state).length > 0 ? state : null;
  }

  private adoptDomainMembership(membership: DomainMembership): void {
    this.domainMembership = membership;
    this.getW32Time().setType('NT5DS');
  }

  restoreDomainState(state: WindowsDomainState): void {
    if (state.membership) this.adoptDomainMembership({ ...state.membership });
    for (const sam of state.serviceAccounts ?? []) this.installedServiceAccounts.add(sam);
    const gp = state.groupPolicy;
    if (!gp) return;
    this.gpoAppliedNames = [...gp.appliedComputer];
    this.gpoAppliedUserNames = [...gp.appliedUser];
    this.gpoPolicyValues.clear();
    for (const { identity, key, valueName } of gp.managedValues) this.gpoPolicyValues.set(identity, { key, valueName });
    this.gpoLastAppliedAt = gp.lastAppliedAt ? new Date(gp.lastAppliedAt) : null;
    this.gpoLogonBanner = gp.logonBanner ? { ...gp.logonBanner } : null;
    this.gpoStartupScript = gp.startupScript;
    this.gpoSource = gp.source ?? null;
    this.gpoLastSignature = gp.signature;
    this.gpoRefreshCycle = gp.refreshCycle;
  }

  markServiceAccountInstalled(sam: string): void { this.installedServiceAccounts.add(sam.toLowerCase()); }
  hasServiceAccountInstalled(sam: string): boolean { return this.installedServiceAccounts.has(sam.toLowerCase()); }

  /**
   * `Test-ComputerSecureChannel`/`netdom verify` (docs/PRD-Netdom.md §2.1
   * P1) — a real LDAP bind against this machine's own DC using its
   * computer-account credentials (`<hostname>$` / the machine secret
   * recorded at join time). `false` both when never joined and when the
   * bind genuinely fails (DC unreachable or the secret is out of sync),
   * matching real Windows' single boolean result.
   */
  testSecureChannel(): boolean {
    const served = this.servedDomainMembership();
    if (!served) return false;
    const conn = dialLdap(this.getTcpStack(), served.dcAddress);
    if (!conn.ok || !conn.client) return false;
    const bind = conn.client.bind(`${this.getHostname()}$`, served.machineSecret);
    conn.client.unbind();
    return bind.ok;
  }

  /**
   * `netdom reset`/`netdom resetpwd` (docs/PRD-Netdom.md §2.1 P2/P3) —
   * generates a fresh machine secret and pushes it to the DC via a real
   * LDAP `ModifyRequest` (`ComputerSecureChannelClient`, § 1.3
   * grounding), then updates `domainMembership` in place so a
   * subsequent `testSecureChannel()`/`netdom verify` reflects the new
   * secret immediately — both sides change together, or neither does.
   */
  resetSecureChannel(credentialUser: string, credentialPassword: string, dcAddressOverride?: string): { ok: boolean; message: string } {
    if (!this.domainMembership) return { ok: false, message: 'The computer is not joined to a domain.' };
    const newSecret = randomSecret();
    const result = resetComputerSecretOverWire(
      this.getTcpStack(), dcAddressOverride || this.servedDomainMembership()?.dcAddress || this.domainMembership.dcAddress, this.domainMembership.dnsName,
      this.getHostname(), newSecret, credentialUser, credentialPassword,
    );
    if (!result.ok) return result;
    this.domainMembership = { ...this.domainMembership, machineSecret: newSecret };
    return { ok: true, message: '' };
  }

  /**
   * `netdom remove` (docs/PRD-Netdom.md §2.1 P4) — deletes this
   * machine's computer account on the DC via a real LDAP `DelRequest`
   * (real AD deletes the object outright, it doesn't just disable it),
   * then clears `domainMembership` so the machine is back in a
   * workgroup, symmetric with `joinDomainNow()`.
   */
  removeFromDomain(credentialUser: string, credentialPassword: string): { ok: boolean; message: string } {
    if (!this.domainMembership) return { ok: false, message: 'The computer is not joined to a domain.' };
    const result = removeComputerAccountOverWire(
      this.getTcpStack(), (this.servedDomainMembership() ?? this.domainMembership).dcAddress, this.domainMembership.dnsName,
      this.getHostname(), credentialUser, credentialPassword,
    );
    if (!result.ok) return result;
    this.userMgr.forgetDomainGroups(this.domainMembership.netbiosName);
    this.domainMembership = null;
    this.domainSession = null;
    this.getW32Time().setType('NTP');
    return { ok: true, message: '' };
  }

  /**
   * `Rename-Computer`/`netdom renamecomputer`/`netdom computername
   * /MakePrimary` (docs/PRD-Netdom.md §2.1 P5/P6) — renames this
   * machine both locally (`setHostname()`, existing) and on the DC's AD
   * computer object (`sAMAccountName`/`servicePrincipalName`/
   * `dNSHostName`, via a real LDAP `ModifyDNRequest`+`ModifyRequest`,
   * § 1.3 grounding) — unlike the join-time `-NewName` rename, this is
   * the first path that updates the AD side of an ALREADY-joined
   * machine's name. On a workgroup machine (not domain-joined), only
   * the local rename happens — no AD object to update.
   */
  renameComputer(newName: string, credential?: { username: string; password: string }): { ok: boolean; message: string } {
    if (!this.domainMembership) {
      this.setHostname(newName);
      return { ok: true, message: '' };
    }
    if (!credential) {
      return { ok: false, message: 'Cannot process command because of one or more missing mandatory parameters: Credential.' };
    }
    const oldName = this.getHostname();
    const result = renameComputerAccountOverWire(
      this.getTcpStack(), (this.servedDomainMembership() ?? this.domainMembership).dcAddress, this.domainMembership.dnsName,
      oldName, newName, credential.username, credential.password,
    );
    if (!result.ok) return result;
    this.setHostname(newName);
    return { ok: true, message: '' };
  }

  /** Domain logon (`LAB\alice`/`alice@lab.local`) — validated against the DC over the real network, not a topology shortcut. */
  logonDomain(rawUser: string, password: string): { ok: boolean; message: string } {
    if (!this.domainMembership) {
      return { ok: false, message: 'The trust relationship between this workstation and the primary domain failed.' };
    }
    const parsed = parseDomainQualifiedUser(rawUser, this.domainMembership);
    if (!parsed) return { ok: false, message: 'The user name or password is incorrect.' };
    const result = logonDomainUser(this.getTcpStack(), this.servedDomainMembership() ?? this.domainMembership, parsed.sam, password);
    if (!result.ok) return { ok: false, message: result.message };
    this.setCurrentUser(parsed.sam);
    this.domainSession = result.session ?? null;
    this.acquireKerberosTgt(parsed.sam, password);
    return { ok: true, message: '' };
  }

  /**
   * Real Kerberos AS exchange (PRD-Windows-Server-Advanced.md §5 P1/P2), run
   * as a side effect of a successful domain logon — mirrors real Windows'
   * SSO behavior of silently acquiring a TGT at logon time. Best-effort:
   * the LDAP simple-bind above remains the actual logon decision until
   * DomainLogonClient itself migrates onto Kerberos (§5 P25), so a KDC
   * unreachable/erroring here doesn't fail the logon, it just leaves
   * `klist` showing no cached tickets.
   */
  private acquireKerberosTgt(sam: string, password: string): void {
    this.kerberosTicketCache.clear();
    this.requestKerberosTgt(this.kerberosTicketCache, sam, password);
  }

  private requestKerberosTgt(cache: KerberosTicketCache, sam: string, password: string): void {
    if (!this.domainMembership) return;
    const conn = dialKdc(this.getTcpStack(), (this.servedDomainMembership() ?? this.domainMembership).dcAddress);
    if (!conn.ok || !conn.client) return;
    const realm = this.domainMembership.dnsName.toUpperCase();
    const result = conn.client.asExchange(sam, password, realm);
    if (!result.ok || !result.ticket || !result.encKdcRepPart || !result.sessionKey) return;
    cache.add({
      clientPrincipal: `${sam} @ ${realm}`,
      serverPrincipal: `krbtgt/${realm} @ ${realm}`,
      ticket: result.ticket, sessionKey: result.sessionKey, encKdcRepPart: result.encKdcRepPart,
    });
  }

  getKerberosTicketCache(): KerberosTicketCache { return this.kerberosTicketCache; }

  /** Domain-qualified credential check for inbound SMB/WinRM auth — real LDAP bind, not a topology shortcut. Returns null when unqualified/not domain-joined (caller should fall back to local auth). */
  tryDomainAuth(rawUser: string, password: string): { ok: boolean; sam: string; groups: string[]; authoritative?: boolean; cause?: 'unknown-user' | 'bad-password' | 'disabled' | 'locked' } | null {
    // A domain controller holds the directory: it answers for its own
    // domain accounts itself, exactly as a real DC does, instead of
    // dialling out to find an authority it already is. A member machine
    // has no such directory and must go to the wire below.
    const ownDirectory = this.getDirectoryStore();
    if (ownDirectory) {
      const qualifier = rawUser.includes('\\') ? rawUser.slice(0, rawUser.indexOf('\\')) : '';
      const sam = rawUser.includes('\\') ? rawUser.slice(rawUser.indexOf('\\') + 1) : rawUser.split('@')[0];
      const known = qualifier === ''
        || qualifier.toLowerCase() === ownDirectory.netbiosName.toLowerCase()
        || qualifier.toLowerCase() === ownDirectory.dnsName.toLowerCase();
      if (!known) return null;
      if (ownDirectory.isLockedOut(sam)) return { ok: false, sam, groups: [], authoritative: true, cause: 'locked' };
      if (!ownDirectory.getBindCheck().checkBind(sam, password)) {
        const account = ownDirectory.getUser(sam);
        const cause = account === null ? 'unknown-user' : account.enabled ? 'bad-password' : 'disabled';
        if (cause === 'bad-password') ownDirectory.recordBadPasswordAttempt(sam);
        return { ok: false, sam, groups: [], authoritative: true, cause };
      }
      ownDirectory.recordSuccessfulLogon(sam);
      return { ok: true, sam, groups: ownDirectory.groupsForUser(sam).map(g => g.name), authoritative: true };
    }
    if (!this.domainMembership) return null;
    const parsed = parseDomainQualifiedUser(rawUser, this.domainMembership);
    if (!parsed) return null;
    const result = logonDomainUser(this.getTcpStack(), this.servedDomainMembership() ?? this.domainMembership, parsed.sam, password);
    if (!result.ok) return { ok: false, sam: parsed.sam, groups: [], ...(result.cause ? { cause: result.cause } : {}) };
    this.authenticatedSession = result.session ?? null;
    return { ok: true, sam: parsed.sam, groups: result.session?.groups ?? [] };
  }

  /**
   * Domain-then-local credential resolution (PRD-Winlogon.md §1.3) —
   * the same order `WindowsTerminalSession.verifyRemoteCredentials`
   * already uses for SSH/RDP: `tryDomainAuth` first (only meaningful
   * for a domain-qualified name on a joined machine), `checkPassword`
   * local as the fallback. Shared by that method and by
   * `unlockWorkstation` so the two never drift apart.
   */
  resolveLocalOrDomainCredentials(user: string, password: string, logonType = 2, publishOnSuccess = true): { ok: boolean; sam: string } {
    const sam = stripLocalQualifier(user, this.hostname);
    const domainResult = sam === user ? this.tryDomainAuth(user, password) : null;
    if (domainResult !== null) return { ok: domainResult.ok, sam: domainResult.sam };
    return { ok: this.userMgr.checkPassword(sam, password, logonType, publishOnSuccess), sam };
  }

  isLocked(): boolean { return this.locked; }

  /**
   * SAS-equivalent lock (PRD-Winlogon.md §2.1 P2/P3) — `rundll32
   * user32.dll,LockWorkStation`, the `lock` console convenience, or a
   * password-protected screensaver (`origin: 'screensaver'`) all funnel
   * here. Idempotent: locking an already-locked workstation is a no-op,
   * matching real Winlogon (no second 4800 for a redundant lock).
   */
  lockWorkstation(origin: 'user' | 'screensaver' = 'user'): void {
    if (this.locked) return;
    this.locked = true;
    this.lockedBy = this.getCurrentUser();
    this.lockOrigin = origin;
    this.getBus().publish({
      topic: 'windows.workstation.locked',
      payload: { deviceId: this.id, account: this.lockedBy, origin },
    });
  }

  /**
   * Real credential check to leave the locked state — no scripted
   * success. A wrong password leaves `locked` true and generates a 4625
   * (via `checkPassword`'s own publish, logonType 7 = Unlock) exactly
   * like any other failed authentication.
   */
  unlockWorkstation(user: string, password: string): { ok: boolean; message: string } {
    if (!this.locked) return { ok: true, message: '' };
    // logonType 7 (Unlock); publishOnSuccess=false — a successful
    // unlock resumes the already-open session (4801 covers it), it
    // does not open a fresh one (PRD-Winlogon.md §2.1 P2). A wrong
    // password still publishes its own 4625 from inside checkPassword.
    const result = this.resolveLocalOrDomainCredentials(user, password, 7, false);
    if (!result.ok) {
      return { ok: false, message: 'The user name or password is incorrect.' };
    }
    const origin = this.lockOrigin ?? 'user';
    this.locked = false;
    this.lockedBy = null;
    this.lockOrigin = null;
    this.getBus().publish({
      topic: 'windows.workstation.unlocked',
      payload: { deviceId: this.id, account: result.sam, origin },
    });
    return { ok: true, message: '' };
  }

  openRdpDesktop(computerName: string, port: number, username: string, password: string): RdpConnection | null {
    const target = this.resolveHostnameSync(computerName);
    if (!target) return null;
    return connectRdp(this.getTcpStack(), target.toString(), port, username, password, {
      verifier: new CertificateVerifier({ trustAnchors: [] }), allowUntrustedPeer: true,
    }, undefined, this.hostname);
  }

  readTypedLine(prompt: string): Promise<string | null> {
    return this.readCommandInput(prompt);
  }

  openWinRmRunspace(request: WinRmConnectionRequest): WinRmRunspaceOpening {
    this.winRmJournal(6, `${request.computerName}/wsman?PSVersion=7.6.0`);
    const opening = this.dialWinRmRunspace(request);
    if (opening.ok === false) this.journalWinRmFailure(opening.error);
    return opening;
  }

  private journalWinRmFailure(error: string): void {
    const denied = error === WINRM_BAD_CREDENTIALS || error === WINRM_ACCESS_DENIED;
    if (error === WINRM_BAD_CREDENTIALS) this.winRmJournal(162);
    else if (!denied) this.winRmJournal(161, error);
    if (denied) this.winRmJournal(142, 'CreateShell', ERROR_ACCESS_DENIED);
    else if (error === WINRM_CANNOT_CONNECT) this.winRmJournal(142, 'CreateShell', ERROR_WSMAN_CANNOT_CONNECT);
  }

  private dialWinRmRunspace(request: WinRmConnectionRequest): WinRmRunspaceOpening {
    const target = this.resolveHostnameSync(request.computerName);
    if (!target) return { ok: false, error: WINRM_NAME_NOT_RESOLVED };
    const authentication = this.runspaceAuthentication(request);
    if ('refusal' in authentication) return { ok: false, error: authentication.refusal };
    const targetIp = target.toString();
    const tls = request.useSsl !== true ? undefined : {
      serverName: request.computerName, trustAnchors: this.certificateAnchors(),
      skipCaCheck: request.skipCaCheck === true, skipCnCheck: request.skipCnCheck === true, clockMs: () => this.getSystemClockMs(),
    };
    const opening = WinRmRunspace.open({
      tcpStack: this.getTcpStack(), targetIp, pathAlive: peerLiveness(this, targetIp), workstation: this.hostname,
      port: request.port ?? Number(this.winrm.setting(['Client', 'DefaultPorts'], tls === undefined ? 'HTTP' : 'HTTPS')
        ?? (tls === undefined ? WINRM_HTTP_PORT : WINRM_HTTPS_PORT)), ...(tls === undefined ? {} : { tls }), ...authentication,
    });
    return opening.ok === false ? { ok: false, error: refusalSeenBy(request.credential, opening.error) } : opening;
  }

  journaled<T>(start: () => StartedWork<T>): T | null {
    if (this.replayAwait !== null) return this.replayAwait.journaled(start)?.value ?? null;
    const started = start();
    return 'value' in started ? started.value : null;
  }

  promptForCredential(request: CredentialRequest): { username: string; password: string } | null {
    const prompt = this.elevationPrompt;
    if (prompt === null) return null;
    return this.journaled(() => ({ pending: answeredOrStopped(askForCredential(request, prompt)) }));
  }

  askToContinue(request: ContinueRequest): boolean | null {
    const prompt = this.elevationPrompt;
    return prompt === null ? null : this.journaled(() => ({ pending: answeredOrStopped(askToContinue(request, prompt)) }));
  }

  noteEnteredSession(entered: EnteredPSSession): void {
    this.enteredSession = entered;
  }

  takeEnteredSession(): EnteredPSSession | null {
    const entered = this.enteredSession;
    this.enteredSession = null;
    return entered;
  }

  private enteredSession: EnteredPSSession | null = null;

  /**
   * `Invoke-WebRequest -Uri` (PRD-Windows-Server.md §5 P11): resolves the
   * host via the same real DNS chain `resolveDnsSync` uses (hosts file,
   * search domains, cache, real DNS query), then dials a real HTTP
   * request over `TcpStack` — reaches the IIS role (or any other real
   * HTTP-hosting device), not a stub.
   */
  invokeWebRequest(url: string, options: WebRequestOptions = {}): WebRequestResult {
    const args = ['-s', url];
    if (options.skipCertificateCheck === true) args.push('-k');
    const credential = options.certificateThumbprint === undefined ? null : this.certStore.get(options.certificateThumbprint);
    if (options.certificateThumbprint !== undefined && credential === null) {
      return { ok: false, error: 'Invoke-WebRequest : The certificate has no private key available in the machine store.' };
    }
    if (credential !== null) args.push('--cert', CLIENT_CERTIFICATE_PATH);
    if (options.userAgent !== undefined) args.push('-A', options.userAgent);
    if (options.method !== undefined) args.push('-X', options.method);
    for (const [name, value] of Object.entries(options.headers ?? {})) args.push('-H', `${name}: ${value}`);
    if (options.body !== undefined) args.push('--data-raw', options.body);
    const parsed = parseCurlArgs(args);
    if (parsed.ok === false) return { ok: false, error: `Invoke-WebRequest : ${parsed.message}` };
    const target = parseCurlUrl(url);
    if (target.ok === false) return { ok: false, error: 'Invoke-WebRequest : Invalid URI: The format of the URI could not be determined.' };
    const machine = this.curlHost();
    const host: CurlHost = credential === null ? machine : {
      ...machine,
      readFile: (path: string) => path === CLIENT_CERTIFICATE_PATH
        ? `${certToPem(credential.cert)}${privateKeyToPem(credential.privateKey)}`
        : machine.readFile(path),
    };
    const awaited = this.replayAwait?.awaited(
      `iwr ${args.join(' ')}`, () => performCurlRequest(host, target.url, parsed.options),
    );
    if (awaited === null || awaited === undefined) {
      return { ok: false, error: 'Invoke-WebRequest : the request needs an interactive session to await the reply.' };
    }
    const outcome = awaited.value;
    if (outcome.ok === false) {
      const reason = outcome.code === 60 || outcome.code === 35
        ? 'The remote certificate is invalid because of errors in the certificate chain: UntrustedRoot'
        : outcome.code === 52 || outcome.code === 56
          ? 'An error occurred while sending the request.'
          : 'Unable to connect to the remote server';
      return { ok: false, error: `Invoke-WebRequest : ${reason}` };
    }
    if (outcome.statusCode >= 400) {
      return {
        ok: false,
        error: `Invoke-WebRequest : Response status code does not indicate success: ${outcome.statusCode} (${outcome.reasonPhrase}).`,
        statusCode: outcome.statusCode, statusDescription: outcome.reasonPhrase, content: fileTextOfWireString(outcome.body),
      };
    }
    const headers: Record<string, string> = {};
    for (const pair of outcome.headers) headers[pair.name] = pair.value;
    return { ok: true, statusCode: outcome.statusCode, statusDescription: outcome.reasonPhrase, content: fileTextOfWireString(outcome.body), headers };
  }

  /**
   * `Send-MailMessage` — a real outbound SMTP client transaction against
   * `-SmtpServer:-Port` (this machine's own `TcpStack`, real DNS
   * resolution, the same `SmtpClientSession` used by `relay.ts`/the
   * Exchange transport pipeline, docs/PRD-SMTP.md §0.2 — no second SMTP
   * engine). `-UseSsl` really attempts `STARTTLS`; since this device has
   * no trusted-root store wired yet for outbound clients (unlike
   * `LinuxMachine.trustedCAs`), a self-signed/AD-CS-issued peer
   * certificate won't validate and the send genuinely fails closed —
   * an honest limitation, not a shortcut that pretends success.
   */
  sendMailMessage(opts: {
    from: string; to: readonly string[]; cc?: readonly string[]; bcc?: readonly string[];
    subject: string; body: string; smtpServer: string; port?: number;
    useSsl?: boolean; credential?: { username: string; password: string };
  }): { ok: boolean; error?: string } {
    const ips = this.resolveDnsSync(opts.smtpServer);
    const targetIp = ips[0] ?? IPAddress.tryParse(opts.smtpServer)?.toString();
    if (!targetIp) return { ok: false, error: `Send-MailMessage : Unable to resolve the SMTP server '${opts.smtpServer}'.` };
    const iface = this.getInterfaces().find(p => p.getIPAddress() !== null);
    if (!iface) return { ok: false, error: 'Send-MailMessage : No network interface with an IP address is available.' };
    const localIp = iface.getIPAddress()!.toString();
    const port = opts.port ?? 25;

    const tlsConfig = opts.useSsl ? { verifier: new CertificateVerifier({ trustAnchors: [] }) } : undefined;
    const session = new SmtpClientSession(this.getTcpStack(), targetIp, localIp, port, tlsConfig);
    const banner = session.connect();
    if (!banner || banner.code !== 220) {
      return { ok: false, error: `Send-MailMessage : Unable to connect to the remote server ('${opts.smtpServer}:${port}').` };
    }
    session.sendCommand({ verb: 'EHLO', argument: this.getHostname() });

    if (opts.useSsl) {
      session.startTls();
      if (!session.isTlsActive()) {
        session.close();
        return { ok: false, error: `Send-MailMessage : The SMTP server '${opts.smtpServer}' does not support (or this client does not trust) a secure connection.` };
      }
      session.sendCommand({ verb: 'EHLO', argument: this.getHostname() });
    }

    if (opts.credential) {
      const auth = session.authPlain(opts.credential.username, opts.credential.password);
      if (!auth || auth.code !== 235) {
        session.close();
        return { ok: false, error: 'Send-MailMessage : Mailbox unavailable. The server response was: authentication failed.' };
      }
    }

    const mail = session.sendCommand({ verb: 'MAIL', argument: `FROM:<${opts.from}>` });
    if (!mail || mail.code >= 400) {
      session.close();
      return { ok: false, error: `Send-MailMessage : ${mail?.lines.join(' ') ?? 'The MAIL FROM command was rejected.'}` };
    }
    const to = opts.to;
    const cc = opts.cc ?? [];
    const bcc = opts.bcc ?? [];
    for (const recipient of [...to, ...cc, ...bcc]) {
      const rcpt = session.sendCommand({ verb: 'RCPT', argument: `TO:<${recipient}>` });
      if (!rcpt || rcpt.code >= 400) {
        session.close();
        return { ok: false, error: `Send-MailMessage : ${rcpt?.lines.join(' ') ?? `The recipient '${recipient}' was rejected.`}` };
      }
    }
    const dataReply = session.sendCommand({ verb: 'DATA' });
    if (!dataReply || dataReply.code !== 354) {
      session.close();
      return { ok: false, error: 'Send-MailMessage : The server refused to accept the message body.' };
    }
    const headerLines = [
      `From: ${opts.from}`,
      `To: ${to.join(', ')}`,
      ...(cc.length ? [`Cc: ${cc.join(', ')}`] : []),
      `Subject: ${opts.subject}`,
      `Date: ${this.simulatedDate().toUTCString()}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
    ];
    const rawMessage = `${headerLines.join('\r\n')}\r\n\r\n${opts.body}`;
    const final = session.sendDataBody(rawMessage);
    session.close();
    if (final && final.code >= 200 && final.code < 300) return { ok: true };
    return { ok: false, error: `Send-MailMessage : ${final?.lines.join(' ') ?? 'The message was rejected by the server.'}` };
  }

  ipGlobalProperties(): { hostName: string; domainName: string } {
    return { hostName: this.getHostname(), domainName: this.primaryDnsSuffix() };
  }

  openSocketConnection(server: string, port: number, transport: 'udp' | 'tcp'): SocketConnection | { ok: false; error: string } {
    const literal = parseDialAddress(server);
    const target = literal?.toString() ?? this.resolveDnsSync(server)[0];
    if (target === undefined) return { ok: false, error: `Unable to resolve the syslog server '${server}'.` };
    const destination = parseDialAddress(target);
    if (destination === null) return { ok: false, error: `'${target}' is not an IP address.` };
    if (transport === 'udp') {
      const sourcePort = this.allocateEphemeralPort();
      const source = destination instanceof IPAddress ? this.sourceAddressFor(destination) : null;
      return {
        ok: true, localAddress: source?.toString() ?? '',
        send: (bytes) => this.sendUdpDatagramTo(destination, port, sourcePort, bytes, bytes.length),
        close: () => undefined,
      };
    }
    const socket = this.getTcpStack().connect(destination.toString(), port);
    if (socket === null || socket.state !== 'established') {
      if (socket !== null && !socket.closed) socket.close();
      return { ok: false, error: `No connection could be made because the target machine actively refused it ${server}:${port}.` };
    }
    return {
      ok: true, localAddress: socket.localIp,
      send: (bytes) => { if (socket.closed) return false; socket.write(Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')); return true; },
      close: () => socket.close(),
    };
  }

  // ─── Group Policy (PRD-Windows-Server.md §5 P10) ────────────────────

  private gpoAppliedNames: string[] = [];
  private gpoAppliedUserNames: string[] = [];
  private readonly gpoPolicyValues = new Map<string, { key: string; valueName: string }>();
  private gpoRefreshDueAt: number | null = null;
  private lapsDueAt = 0;
  private gpoRefreshCycle = 0;
  private gpoLastSignature: string | null = null;
  private gpoLastAppliedAt: Date | null = null;
  private gpoLogonBanner: { title: string; text: string } | null = null;

  // ─── Workstation lock (PRD-Winlogon.md §2.1 P2/P3) ──────────────────
  private locked = false;
  private lockedBy: string | null = null;
  private lockOrigin: 'user' | 'screensaver' | null = null;
  private gpoStartupScript: string | null = null;
  private gpoSource: GroupPolicySource | null = null;

  private logonElevation: 'full' | 'filtered' | null = null;
  private elevationPrompt: ElevationPrompt | null = null;
  private elevatedLaunch: ElevatedLaunch | null = null;
  private logonSession: { readonly logon: TokenLogon; readonly sessionId: number; readonly consoleUser?: string } | null = null;

  /**
   * What TokenElevationType a process `start`ed right now should carry
   * (PRD-Winlogon.md §2.1 P5 — the %%1938 case). An Administrators-group member is
   * running *without* having elevated — the actual UAC filtered-token
   * case, previously unmodeled entirely. The built-in `Administrator`/
   * `SYSTEM` accounts are UAC-exempt in real Windows (no split token to
   * filter), so they're excluded here and fall through to
   * `processCreated`'s own name-based heuristic instead, which already
   * resolves them to %%1937 — this method returning `undefined` for
   * them is what preserves that existing behavior unchanged.
   */
  private resolveElevationForCurrentUser(): 'full' | 'default' | 'limited' | undefined {
    const current = this.userMgr.currentUser;
    if (this.uacFiltersToken(current, this.currentLogon())) return 'limited';
    return this.fullTokenRequested() && this.userMgr.isAdmin(current) ? 'full' : undefined;
  }

  private fullTokenRequested(): boolean {
    return this.logonElevation === null ? this._activeShellSession?.elevated === true : this.logonElevation === 'full';
  }

  private uacSettings(): UacSettings {
    return uacSettingsFrom(this.registry.getItemPropertyValues(UAC_POLICY_KEY));
  }

  private principalNamed(name: string): FsPrincipal {
    const principal = principalOf(this.userMgr, name);
    const filtered = name === this.userMgr.currentUser && principal.administrator && !this.userMgr.isCurrentUserAdmin();
    return filtered
      ? {
          ...principal, administrator: false, groups: principal.groups.filter((group) => group.toLowerCase() !== 'administrators'),
          denyOnlyGroups: ['administrators'], owner: this.userMgr.qualifiedAccountName(principal.name) ?? principal.name,
        }
      : principal;
  }

  private registryUserSid(): string {
    const { currentUser } = this.userMgr;
    return this.userMgr.getUserSID(currentUser) ?? this.auditIdentity.sidOf(currentUser);
  }

  private accountOfSid(sid: string): string {
    const name = this.userMgr.localAccountNameOf(sid);
    return name === undefined ? sid : `${this.hostname.toUpperCase()}\\${name}`;
  }

  private signedInUserSids(): readonly string[] {
    const remote = this.rdp.sessions.list().flatMap(({ userName }) => (userName === null ? [] : [userName]));
    const names = [this.consoleUser(), ...remote];
    return [...new Set([this.registryUserSid(), ...names.flatMap((name) => this.userMgr.getUserSID(accountNameOf(name)) ?? [])])];
  }

  private consoleUser(): string {
    return this.logonSession?.consoleUser ?? this.userMgr.currentUser;
  }

  mayAccessRegistry(path: string, right: RegistryRight): boolean {
    return this.userMgr.isCurrentUserAdmin() || this.registry.permitsPath(path, accessIdentities(this.currentPrincipal()), right);
  }

  private readonly mayAccessRegistryKey = (address: RegistryAddress, right: RegistryRight): boolean =>
    this.userMgr.isCurrentUserAdmin() || this.registry.permits(address, accessIdentities(this.currentPrincipal()), right);

  private currentPrincipal(): FsPrincipal {
    return this.principalNamed(this.userMgr.currentUser);
  }

  attachElevationPrompt(prompt: ElevationPrompt | null): void {
    this.elevationPrompt = prompt;
  }

  requestElevation(program: string): ElevationAnswer {
    const account = this.userMgr.currentUser;
    const demand = elevationDemandOf(this.uacSettings(), {
      administrator: this.userMgr.isAdmin(account), filtered: this.uacFiltersToken(account, this.currentLogon()),
    });
    if (demand === 'none') return { outcome: 'granted', account };
    if (demand === 'denied') return { outcome: 'denied' };
    const prompt = this.elevationPrompt;
    if (prompt === null) return { outcome: 'cancelled' };
    const answered = this.replayAwait?.awaited(`elevation:${program}`, () => askForElevation({ program, account, demand }, prompt, (name, password) => {
      const known = this.userMgr.getUser(name.slice(name.lastIndexOf('\\') + 1));
      if (known === undefined || !this.checkPassword(known.name, password)) return { kind: 'rejected' };
      if (!this.userMgr.isAdmin(known.name)) return { kind: 'standard' };
      this.runasHost().onLogon?.(known.name, account);
      return { kind: 'administrator', account: known.name };
    }));
    return answered?.value ?? { outcome: 'cancelled' };
  }

  noteElevatedLaunch(launch: ElevatedLaunch): void {
    this.elevatedLaunch = launch;
  }

  takeElevatedLaunch(): ElevatedLaunch | null {
    const launch = this.elevatedLaunch;
    this.elevatedLaunch = null;
    return launch;
  }

  openElevatedSession(account: string): WindowsShellSession {
    const env = new Map(this.getEnvVars());
    if (account !== this.userMgr.currentUser) for (const [name, value] of this.wellKnownEnv(account)) env.set(name, value);
    return this.openShellSession({ user: account, cwd: ELEVATED_START_DIRECTORY, env, elevated: true, account });
  }

  private currentLogon(): TokenLogon {
    return this.logonSession?.logon ?? 'interactive';
  }

  currentSessionId(): number {
    return this.logonSession?.sessionId ?? CONSOLE_SESSION_ID;
  }

  uacFiltersToken(account: string, logon: TokenLogon): boolean {
    const session = account.toLowerCase() === this.userMgr.currentUser.toLowerCase() ? this.activeDomainSession() : null;
    if (session !== null) {
      return logon !== 'network' && this.uacSettings().enableLua && this.userMgr.isAdmin(account) && !this.fullTokenRequested();
    }
    const sid = this.directoryTokenIdentity(account)?.userSid ?? this.userMgr.getUser(account)?.sid;
    if (sid === undefined) return false;
    return tokenIsFiltered(
      this.uacSettings(),
      { administratorsMember: this.userMgr.isAdmin(account), builtinAdministrator: isBuiltinAdministrator(sid) },
      logon, logon !== 'network' && this.fullTokenRequested(),
    );
  }

  private directoryTokenIdentity(account: string): DomainTokenIdentity | null {
    const store = this.getDirectoryStore();
    if (!store) return null;
    const sam = account.slice(account.lastIndexOf('\\') + 1);
    return expandTokenIdentity(store.netbiosName, store.accountView(sam), dn => store.accountViewAt(dn));
  }

  private directoryNamesOf(account: string): string[] | null {
    const identity = this.directoryTokenIdentity(account);
    if (identity === null) return null;
    return [`${this.getDirectoryStore()!.netbiosName}\\${accountNameOf(account)}`, ...identity.groups.map(({ name }) => name)];
  }

  currentAccessToken(): AccessToken | null {
    const current = this.userMgr.currentUser;
    const logon = this.currentLogon();
    const filtered = this.uacFiltersToken(current, logon);
    return this.accessTokenOf(current, this.activeDomainSession(), logon, filtered);
  }

  private accessTokenOf(account: string, session: DomainSession | null, logon: TokenLogon, filtered: boolean): AccessToken | null {
    const identity = this.directoryTokenIdentity(account) ?? session?.token ?? null;
    if (session === null && identity === null) return this.userMgr.logonToken(account, logon, filtered);
    const userSid = identity?.userSid ?? this.userMgr.domainPrincipal(account)?.sid;
    if (userSid === undefined) return null;
    const groups = identity?.groups ?? [];
    const ownAliases = this.userMgr.tokenAliasesOf(account, session === null ? undefined : domainAccountNames(session));
    const directoryAliases = this.getDirectoryStore() ? groups.filter(group => isBuiltinAlias(group.sid) && !ownAliases.some(alias => alias.sid === group.sid)) : [];
    return buildLogonToken({
      userSid, domainGroups: groups.filter(group => !isBuiltinAlias(group.sid)), localAccount: false, logon, rights: this.userRights,
      filtered, aliases: [...ownAliases, ...directoryAliases],
    });
  }

  private auditedLogonToken(
    { account, logonType, details }: Pick<WindowsLogonEventPayload, 'account' | 'logonType' | 'details'>,
  ): { elevated: boolean; specialPrivileges: readonly string[] } {
    if (isSystemAccount(account)) return { elevated: true, specialPrivileges: SYSTEM_LOGON_PRIVILEGES };
    const local = this.localAccountOf(account);
    const filtered = local !== null && logonType === NETWORK_LOGON && details?.authenticationPackage === 'NTLM' && this.uacFiltersToken(local, 'network');
    const token = this.accessTokenOf(local ?? accountNameOf(account), local === null ? this.authenticatedSessionOf(account) : null, RIGHT_CHECKED_LOGONS.get(logonType)?.token ?? 'interactive', filtered);
    const held = new Set(token?.privileges.map(({ definition }) => definition.name));
    return { elevated: token?.elevated === true, specialPrivileges: SPECIAL_LOGON_PRIVILEGES.filter((name) => held.has(name)) };
  }

  private authenticatedSessionOf(account: string): DomainSession | null {
    const sam = accountNameOf(this.domainAccountOf(account)).toLowerCase();
    const known = [this.authenticatedSession, this.domainSession].find((session) => session?.sam.toLowerCase() === sam);
    return known ?? this.lookedUpDomainSession(sam);
  }

  /**
   * `gpupdate /force` — pulls RSoP from the DC over the real network
   * (`GpoPullClient`, real LDAP) and applies it: the account-policy
   * settings replace this machine's local `WindowsAccountsPolicy`
   * (PRD §5 P10 — Default Domain Policy applies in place of the local
   * policy), and the logon banner/startup script are recorded for
   * `gpresult /r` to report. A domain controller applies its own
   * directory's RSoP directly (no need to dial itself over the wire).
   */
  gpupdateForce(scope: 'both' | 'computer' | 'user' = 'both'): { ok: boolean; message: string } {
    const wantsComputer = scope !== 'user';
    const wantsUser = scope !== 'computer';
    const userHive = /^(HKCU|HKEY_CURRENT_USER)([\\:]|$)/i;
    const inScope = (key: string): boolean => (userHive.test(key) ? wantsUser : wantsComputer);
    const localStore = this.getDirectoryStore();
    if (!this.domainMembership && !localStore) {
      return { ok: false, message: 'gpupdate : This computer is not joined to a domain.' };
    }
    // A domain user (not a local/built-in account) currently logged on —
    // real gpupdate resolves User Configuration policy (folder redirection,
    // HKCU registry policy, …) against THIS object's own OU, independently
    // of where the computer object sits (PRD AD roaming-profiles gap).
    const currentUser = this.userMgr.currentUser;
    const userSam = localStore === null && this.activeDomainSession() === null ? undefined
      : currentUser.slice(currentUser.lastIndexOf('\\') + 1);
    let appliedGpoNames: string[];
    let appliedUserGpoNames: string[];
    let settings: GpoSettings;
    if (localStore) {
      const computerIdentity = this.controllerIdentity(localStore);
      const rsop = localStore.resultantSetOfPolicy(this.getHostname(), userSam, {
        computer: policyAudience(tokenIdentitySids(computerIdentity)), user: this.userPolicyAudience(), wmi: this.wmiHost(),
      });
      appliedGpoNames = rsop.appliedGpoNames;
      appliedUserGpoNames = rsop.appliedUserGpoNames;
      settings = rsop.settings;
      this.gpoSource = {
        ...localStore.policySubjects(this.getHostname(), userSam),
        domainController: `${this.getHostname()}.${localStore.dnsName}`, site: localStore.siteForDc(this.getHostname()),
        filteredGpos: rsop.filteredGpos, filteredUserGpos: rsop.filteredUserGpos, computerIdentity,
      };
    } else {
      const result = pullGroupPolicy(this.getTcpStack(), this.servedDomainMembership()!, this.getHostname(), {
        userSam, user: this.userPolicyAudience(), wmi: this.wmiHost(),
      });
      if (!result.ok) {
        if (result.failure === 'no-domain-controller') this.logGroupPolicyConnectivityFailure();
        this.gpoRefreshDueAt = null;
        return { ok: false, message: `gpupdate : ${result.message}` };
      }
      appliedGpoNames = result.appliedGpoNames;
      appliedUserGpoNames = result.appliedUserGpoNames;
      settings = result.settings;
      this.gpoSource = result.source ?? null;
    }
    if (wantsComputer && settings.accountPolicy) this.accountsPolicy.applyGpoOverrides(settings.accountPolicy);
    if (wantsComputer && settings.logonBanner !== undefined) this.gpoLogonBanner = settings.logonBanner;
    if (wantsComputer && settings.startupScript !== undefined) this.gpoStartupScript = settings.startupScript;
    if (wantsComputer && settings.auditPolicy !== undefined) {
      for (const [subcategory, setting] of Object.entries(settings.auditPolicy)) {
        this.auditPolicy.set(subcategory, setting);
      }
    }
    const registryPolicy = (settings.registryPolicy ?? []).filter(entry => inScope(entry.key));
    const policyIdentity = (e: { key: string; valueName: string }): string => `${normalisedPolicyKey(e.key)}|${e.valueName.toLowerCase()}`;
    const stillSet = new Set(registryPolicy.map(policyIdentity));
    for (const [identity, entry] of [...this.gpoPolicyValues]) {
      if (!inScope(entry.key)) continue;
      if (!stillSet.has(identity)) this.registry.removeItemProperty(entry.key, entry.valueName);
      this.gpoPolicyValues.delete(identity);
    }
    for (const entry of registryPolicy) {
      const type = (['String', 'DWord', 'QWord', 'ExpandString', 'MultiString', 'Binary'] as const).includes(entry.type as never)
        ? entry.type as RegistryValue['type'] : 'String';
      const value = type === 'DWord' || type === 'QWord' ? Number(entry.value) : entry.value;
      this.registry.applyGpoRegistryValue(entry.key, entry.valueName, value, type);
      if (/\\Policies(\\|$)/i.test(entry.key)) this.gpoPolicyValues.set(policyIdentity(entry), { key: entry.key, valueName: entry.valueName });
    }
    if (wantsComputer) this.gpoAppliedNames = appliedGpoNames;
    if (wantsUser) this.gpoAppliedUserNames = appliedUserGpoNames;
    this.gpoLastAppliedAt = simulationDate();
    if (wantsComputer) {
      this.logGroupPolicyProcessed(appliedGpoNames.length + appliedUserGpoNames.length, JSON.stringify({ appliedGpoNames, appliedUserGpoNames, settings }));
    }
    this.gpoRefreshDueAt = null;
    if (wantsComputer) this.processLapsPolicy(false);
    return { ok: true, message: '' };
  }

  processLapsPolicy(forceRotation: boolean): boolean {
    this.lapsDueAt = this.simulatedDate().getTime() + LAPS_CYCLE_MS;
    return processLapsPolicy({
      computerName: this.getHostname(),
      tcpStack: () => this.getTcpStack(),
      membership: () => this.servedDomainMembership(),
      policyValues: () => this.registry.getItemPropertyValues(LAPS_POLICY_KEY),
      managedAccount: configured => this.userMgr.managedAdministrator(configured),
      storeManagedPassword: (account, password) => this.userMgr.setManagedPassword(account, password),
      now: () => this.simulatedDate(),
      log: event => this.eventLog.writeEventLog(LAPS_OPERATIONAL_LOG, LAPS_PROVIDER, event.id, event.type, event.message),
    }, { forceRotation });
  }

  private runBackgroundLapsPolicy(): void {
    if (this.domainMembership && this.simulatedDate().getTime() >= this.lapsDueAt) this.processLapsPolicy(false);
  }

  private cmdGpupdate(args: readonly string[]): string {
    let scope: 'both' | 'computer' | 'user' = 'both';
    for (const raw of args) {
      const arg = raw.toLowerCase();
      const target = /^[/-]target:(computer|user)$/.exec(arg);
      if (target) { scope = target[1] as 'computer' | 'user'; continue; }
      if (['/force', '-force', '/logoff', '-logoff', '/boot', '-boot', '/sync', '-sync'].includes(arg) || /^[/-]wait:\d+$/.test(arg)) continue;
      return 'ERROR: Invalid Argument specified.';
    }
    const res = this.gpupdateForce(scope);
    if (!res.ok) return res.message;
    const lines = ['Updating policy...', ''];
    if (scope !== 'user') lines.push('Computer Policy update has completed successfully.');
    if (scope !== 'computer') lines.push('User Policy update has completed successfully.');
    return lines.join('\n');
  }

  private logGroupPolicyProcessed(objectCount: number, signature: string): void {
    const changed = signature !== this.gpoLastSignature;
    this.gpoLastSignature = signature;
    this.eventLog.writeEventLog(
      'System', 'Microsoft-Windows-GroupPolicy', changed ? 1502 : 1500, 'Information',
      changed
        ? `The Group Policy settings for the computer were processed successfully. New settings from ${objectCount} Group Policy objects were detected and applied.`
        : 'The Group Policy settings for the computer were processed successfully. There were no changes detected since the last successful processing of Group Policy.');
  }

  private logGroupPolicyConnectivityFailure(): void {
    this.eventLog.writeEventLog(
      'System', 'Microsoft-Windows-GroupPolicy', 1129, 'Error',
      'The processing of Group Policy failed because of lack of network connectivity to a domain controller. This may be a transient condition. A success message would be generated once the machine gets connected to the domain controller and Group Policy has successfully processed. If you do not see a success message for several hours, then contact your administrator.');
  }

  private groupPolicySystemValues(): Record<string, string | number> | null {
    return this.registry.getItemPropertyValues(GROUP_POLICY_SYSTEM_KEY);
  }

  private groupPolicyRefreshDelay(): number {
    return refreshDelayMs({
      domainController: this.getDirectoryStore() !== null,
      values: this.groupPolicySystemValues(),
      hostname: this.getHostname(),
      cycle: this.gpoRefreshCycle,
    });
  }

  private runBackgroundGroupPolicyRefresh(elapsedMs: number): void {
    if (!this.domainMembership && !this.getDirectoryStore()) {
      this.gpoRefreshDueAt = null;
      return;
    }
    const now = this.simulatedDate().getTime();
    if (this.gpoRefreshDueAt === null) {
      this.gpoRefreshDueAt = now - elapsedMs + this.groupPolicyRefreshDelay();
    }
    if (now < this.gpoRefreshDueAt) return;
    if (!backgroundRefreshDisabled(this.groupPolicySystemValues())) this.gpupdateForce();
    this.gpoRefreshCycle++;
    this.gpoRefreshDueAt = now + this.groupPolicyRefreshDelay();
  }

  private userPolicyAudience(): PolicyAudience {
    const token = this.currentAccessToken();
    return policyAudience(token?.enabledSids ?? [], token?.denyOnlySids);
  }

  private controllerIdentity(store: DirectoryStore): DomainTokenIdentity | null {
    const { computerDn } = store.policySubjects(this.getHostname());
    return computerDn === null ? null
      : expandTokenIdentity(store.netbiosName, store.accountViewAt(computerDn), dn => store.accountViewAt(dn), DOMAIN_CONTROLLERS);
  }

  private computerAccessToken(): AccessToken | null {
    const identity = this.gpoSource?.computerIdentity ?? null;
    if (identity === null) return null;
    return buildLogonToken({
      userSid: identity.userSid, domainGroups: identity.groups.filter(group => !isBuiltinAlias(group.sid)), localAccount: false,
      logon: 'network', rights: this.userRights, filtered: false,
      aliases: [{ sid: ADMINISTRATORS_SID, name: 'BUILTIN\\Administrators' }, ...identity.groups.filter(group => isBuiltinAlias(group.sid))],
    });
  }

  private domainControllerIdentity(): { netbiosName: string; dcAddress: string } | null {
    const store = this.getDirectoryStore();
    if (!store) return null;
    const own = this.getInterfaces().find(p => p.getIPAddress() !== null)?.getIPAddress()?.toString() ?? '127.0.0.1';
    return { netbiosName: store.netbiosName, dcAddress: own };
  }

  cmdGpresult(args: readonly string[] = []): string {
    const invalid = findInvalidWindowsArgument(args, GPRESULT_SWITCHES);
    if (invalid !== null) return invalidArgumentError('gpresult', invalid);
    const asked = args[args.findIndex((arg) => arg.toLowerCase() === '/scope') + 1]?.toLowerCase();
    const scope = asked === 'computer' || asked === 'user' ? asked : 'both';
    const domain = this.domainMembership ?? this.domainControllerIdentity();
    if (!domain) {
      return 'gpresult : The processing of Group Policy failed. This computer is not a member of a domain.';
    }
    const user = this.userMgr.currentUser;
    const applied = this.gpoLastAppliedAt;
    return renderGroupPolicyResult({
      scope, user, hostname: this.getHostname(),
      domainUser: this.domainSession?.sam === user || (this.getDirectoryStore()?.policySubjects(this.getHostname(), user).userDn ?? null) !== null,
      osConfiguration: osConfigurationName(this.domainRole()), osVersion: this.getIdentity().os.version,
      profilePath: `C:\\Users\\${user}`, domainName: domain.netbiosName, fallbackController: domain.dcAddress, source: this.gpoSource,
      lastApplied: applied ? `${applied.toLocaleDateString('en-US', { timeZone: 'UTC' })} at ${applied.toLocaleTimeString('en-US', { timeZone: 'UTC' })}` : 'N/A',
      linkKbps: Math.max(0, ...this.getInterfaces().filter((port) => port.getIPAddress() !== null).map((port) => port.getNegotiatedSpeed() * 1000)),
      policyValues: this.groupPolicySystemValues(), computerPolicies: this.gpoAppliedNames, userPolicies: this.gpoAppliedUserNames,
      computerToken: this.computerAccessToken(), userToken: this.currentAccessToken(),
      logonBanner: this.gpoLogonBanner, startupScript: this.gpoStartupScript,
    });
  }

  domainRole(): WindowsDomainRole {
    const store = this.getDirectoryStore();
    const primary = store?.getDomainFsmoRoleOwner('PDCEmulator').toLowerCase() === this.getHostname().toLowerCase();
    return domainRoleOf({
      server: this.getIdentity().os.prettyName.includes('Server'), member: this.domainMembership !== null,
      controller: store === null ? null : primary ? 'primary' : 'backup',
    });
  }

  /** `net session` — inbound SMB sessions from other computers connected to shares on THIS device. */
  private cmdNetSession(args: string[]): string {
    if (!this.userMgr.isCurrentUserAdmin()) return systemError(5);
    if (args.some(a => a.toLowerCase() === '/delete')) {
      const target = args.find(a => a.startsWith('\\\\'));
      const before = this.smbSessions.list();
      for (const s of before) {
        if (!target || s.clientIp === target.slice(2) || s.clientComputerName === target.slice(2)) {
          this.smbSessions.terminate(s.id);
        }
      }
      return 'The command completed successfully.';
    }
    const sessions = this.smbSessions.list();
    const header =
      'Computer             User name            Client Type       Opens Idle time\n' +
      '-------------------------------------------------------------------------\n';
    if (sessions.length === 0) return header + 'There are no entries in the list.';
    const rows = sessions.map(s =>
      padToWidth(`\\\\${s.clientComputerName}`, 22) + padToWidth(s.user, 21) + padToWidth('', 18) + padToWidth(String(s.numOpens), 5, 'right') + '  00:00:00',
    );
    return header + rows.join('\n') + '\nThe command completed successfully.';
  }

  /**
   * Map a network drive. `net use` and PowerShell's `New-PSDrive -Persist`
   * both land here, so the two interfaces show one table rather than each
   * keeping its own idea of which drives exist.
   */
  mapNetworkDrive(local: string, remote: string, credential?: { username: string; password: string }, requirements?: SmbMappingRequirements):
    { ok: boolean; error?: string } {
    const identity = this.networkIdentity(credential?.username);
    const mapped = establishMapping(this.buildNetContext(), this.netUseTable, {
      local: local ? local.toUpperCase() : '', remote, username: identity.account, password: credential?.password ?? identity.secret,
      ...(requirements === undefined ? {} : { requirements }),
    });
    return mapped.ok ? mapped : { ok: false, error: plainNetworkError(mapped.error) };
  }

  private identityOnServer(server: string): { account: string; secret: string } {
    const held = [...this.netUseTable.values(), ...this.implicitShares.values()]
      .find(entry => entry.secret !== undefined && uncRootOf(entry.remote)?.split('\\')[2]?.toLowerCase() === server.toLowerCase());
    return held === undefined ? this.networkIdentity() : { account: held.user, secret: held.secret ?? '' };
  }

  networkIdentity(account?: string): { account: string; secret: string } {
    const named = account
      ?? (this.domainSession ? `${this.domainSession.netbiosName}\\${this.domainSession.sam}` : this.userMgr.currentUser || 'Administrator');
    const bare = named.includes('\\') ? named.slice(named.indexOf('\\') + 1) : named;
    const secret = this.userMgr.getSavedCredential(named)
      ?? this.userMgr.getSavedCredential(bare)
      ?? (this.activeDomainSession()?.sam.toLowerCase() === bare.toLowerCase() ? this.domainLogonSecret : null)
      ?? this.getDirectoryStore()?.getUserSecret(bare)
      ?? this.userMgr.getLogonSecret(bare)
      ?? '';
    return { account: named, secret };
  }

  /** Undo a mapping, whether named by drive letter or by UNC. */
  unmapNetworkDrive(target: string): boolean {
    return releaseMapping(this.buildNetContext(), this.netUseTable, target);
  }

  listSmbConnections(): Array<{ server: string; share: string; userName: string; credential: string; dialect: string; encrypted: boolean; signed: boolean; numOpens: number }> {
    const userName = this.domainSession ? `${this.domainSession.netbiosName}\\${this.domainSession.sam}` : `${this.hostname.toUpperCase()}\\${this.userMgr.currentUser}`;
    return [...this.netUseTable.values(), ...this.implicitShares.values()]
      .filter(entry => entry.connection !== undefined && entry.connection.isConnected())
      .map(entry => {
        const [server = '', share = ''] = entry.remote.replace(/^\\\\/, '').split('\\');
        const connection = entry.connection!;
        return {
          server, share, userName, credential: entry.user,
          dialect: windowsDialectRevision(connection.dialect), encrypted: connection.encrypted, signed: connection.signed, numOpens: 1,
        };
      });
  }

  /** Every mapped network drive this machine holds — the one table both interfaces read. */
  listNetworkDrives(): Array<{ local: string; remote: string; status: string; user: string }> {
    return Array.from(this.netUseTable.values())
      .map(e => ({ local: e.local, remote: e.remote, status: observedMappingStatus(e), user: e.user }));
  }

  private networkDriveFor(entry: NetUseEntry): NetworkDrive {
    let drive = this.networkDrives.get(entry);
    if (drive === undefined) {
      drive = new NetworkDrive(entry, held => this.redialMapping(held));
      this.networkDrives.set(entry, drive);
    }
    return drive;
  }

  private networkDriveAt(letter: string): NetworkDrive | null {
    const entry = this.netUseTable.get(letter);
    return entry === undefined || entry.local === '' ? null : this.networkDriveFor(entry);
  }

  private networkShareAt(server: string, share: string): RemoteVolume {
    if (server === '?' && share.toUpperCase() === 'GLOBALROOT') return this.shadowCopies;
    const remote = `\\\\${server}\\${share}`;
    const key = remote.toLowerCase();
    let entry = [...this.netUseTable.values()].find(held => held.remote.toLowerCase() === key) ?? this.implicitShares.get(key);
    if (entry === undefined) {
      const identity = this.identityOnServer(server);
      entry = { local: '', remote, status: 'Disconnected', user: identity.account, secret: identity.secret, persistent: false };
      this.implicitShares.set(key, entry);
    }
    return this.networkDriveFor(entry);
  }

  reachesNetwork(absolutePath: string): boolean {
    return absolutePath.startsWith('\\\\') || [...this.netUseTable.values()].some((held) => held.local !== '' && absolutePath.toUpperCase().startsWith(held.local.toUpperCase()));
  }

  sharesOfferedBy(server: string): string[] {
    const address = this.resolveHostnameSync(server);
    if (!address) return [];
    const identity = this.identityOnServer(server);
    const answer = requestShareEnum({
      tcpStack: this.getTcpStack(), targetIp: address.toString(), username: identity.account, password: identity.secret, workstation: this.hostname,
      ntlmV1: sendsNtlmV1(this.registry),
    });
    return (answer.shares ?? []).filter((share) => share.type === 'Disk').map((share) => share.name);
  }

  /** Re-establish a mapped drive's session with the identity that holds it. */
  private redialMapping(
    mapped: NetUseEntry,
  ): import('./windows/server/smb/SmbClient').SmbConnection | string {
    const parsed = /^\\\\([^\\]+)\\([^\\]+)/.exec(mapped.remote);
    if (!parsed) return ERROR_BAD_NETPATH;
    const targetIp = this.resolveHostnameSync(parsed[1]);
    if (!targetIp) return ERROR_BAD_NETPATH;
    const identity = mapped.secret !== undefined && mapped.user !== ''
      ? { account: mapped.user, secret: mapped.secret }
      : this.networkIdentity(mapped.user || undefined);
    const dial = this.dialSmbShare(targetIp.toString(), parsed[2], identity.account, identity.secret, mapped.requirements, parsed[1]);
    if (!dial.ok || !dial.connection) return plainNetworkError(dial.error);
    mapped.connection = dial.connection;
    mapped.status = 'OK';
    mapped.user = identity.account;
    return dial.connection;
  }

  private attachNetworkPath(target: string, depth: number): { path: string } | { error: string } | null {
    const absolute = this.fs.normalizePath(target, this.cwd);
    const share = uncRootOf(absolute);
    if (share === null) return null;
    const letter = nextFreeDrive(this.buildNetContext(), this.netUseTable);
    if (letter === null) return { error: ERROR_PATH_NOT_FOUND };
    const identity = this.identityOnServer(share.split('\\')[2]);
    const mapped = establishMapping(this.buildNetContext(), this.netUseTable, {
      local: letter, remote: share, username: identity.account, password: identity.secret, persistent: false,
    });
    if (!mapped.ok) return { error: plainNetworkError(mapped.error) };
    this.temporaryDrives().push({ letter, depth });
    return { path: `${letter}${absolute.slice(share.length) || '\\'}` };
  }

  private releaseTemporaryDrives(depth: number): void {
    const held = this.temporaryDrives();
    for (const drive of held.filter(candidate => candidate.depth > depth)) {
      releaseMapping(this.buildNetContext(), this.netUseTable, drive.letter);
    }
    held.splice(0, held.length, ...held.filter(candidate => candidate.depth <= depth));
  }

  private temporaryDrives(): Array<{ letter: string; depth: number }> {
    return this._activeShellSession?.temporaryDrives ?? this.deviceTemporaryDrives;
  }

  // ─── SSH server surface (consumed by the outbound ssh client) ───────

  /** Whether the OpenSSH server (`sshd` service) is accepting connections. */
  isSshActive(): boolean {
    return this.svcMgr.getService('sshd')?.state === 'Running';
  }

  /**
   * Login-policy decision for an inbound SSH user. Honours account
   * existence and the enabled flag; further policy (allowed groups,
   * `PermitRootLogin`-style gates) is layered on as the suite grows.
   */
  sshdAcceptsLogin(user: string): { ok: boolean; reason?: string } {
    const account = this.userMgr.getUser(user);
    if (!account) return { ok: false, reason: 'no such user' };
    if (!account.enabled) return { ok: false, reason: 'account disabled' };
    return { ok: true };
  }

  /**
   * Record an inbound SSH connection attempt in the audit trail. The
   * logon event feeds the Security event-log projection, exactly as a
   * real network logon (type 3) would.
   */
  recordSshLogin(user: string, _fromIp: string, _fromHost: string, accepted: boolean): void {
    this.getBus().publish({
      topic: 'windows.account.logon',
      payload: { deviceId: this.id, account: user, success: accepted, logonType: 3 },
    });
  }

  /**
   * Pre-auth banner shown to an interactive SSH client, before the MOTD.
   * Mirrors Router.sshBanner() — delegates to the LegalNoticeText-backed
   * getSshBanner() so the version banner (getSshMotd()) isn't echoed twice.
   */
  sshBanner(): string {
    return this.getSshBanner();
  }

  /** Run a command on this machine for an SSH exec-mode request. */
  async runSshCommand(user: string, command: string): Promise<{ output: string; exitCode: number }> {
    const previous = this.userMgr.currentUser;
    const previousElevation = this.logonElevation;
    if (this.userMgr.getUser(user)) this.userMgr.currentUser = user;
    this.logonElevation = 'full';
    try {
      const output = await this.executeCmdCommand(command);
      return { output, exitCode: 0 };
    } finally {
      this.logonElevation = previousElevation;
      this.userMgr.currentUser = previous;
    }
  }

  // ─── Equipment-level credential surface ─────────────────────────────

  /**
   * Validate <user, password> against the local SAM database. Override of
   * the {@link Equipment} stub so SSH (and any future caller) can authenticate
   * a Windows account without reaching into the private user manager.
   */
  checkPassword(username: string, password: string, logonType = 2): boolean {
    return this.userMgr.checkPassword(username, password, logonType);
  }

  /** Look up a local account without reaching into the private user manager — used by `runas`'s interactive validation (WindowsTerminalSession.tryStartRunasInteractive). */
  getUser(username: string): { name: string; enabled: boolean } | undefined {
    return this.userMgr.getUser(username);
  }

  /**
   * Set / change a user's password through the SAM database. Mirrors
   * LinuxMachine.setUserPassword so the two platforms expose a parallel
   * surface to callers that don't care which OS they're talking to.
   */
  setUserPassword(username: string, password: string): void {
    this.userMgr.setUserProperty(username, 'password', password);
  }

  /** The local SAM (users/groups) — used by the NPS role (PRD-Windows-Server.md §5 P9) to resolve RADIUS auth against the local account database. */
  getUserManager(): WindowsUserManager { return this.userMgr; }

  /** True iff the named account exists in the local SAM. */
  userExists(username: string): boolean {
    return this.userMgr.getUser(username) !== undefined;
  }

  // ─── SshExecTarget surface (sync path used by cross-platform clients) ───

  /** Hostname as it would appear in the remote shell's prompt. */
  getSshHostname(): string { return this.hostname; }

  /** Pre-auth banner. Windows ships an empty Banner by default. */
  getSshBanner(): string {
    const psKey = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System';
    try {
      const values = this.registry.getItemPropertyValues(psKey);
      const banner = values?.['LegalNoticeText'];
      return typeof banner === 'string' ? banner : '';
    } catch {
      return '';
    }
  }

  windowsVersionLine(): string {
    return `Microsoft Windows [Version ${this.identity.kernel.release}.${updateBuildRevision(this.registry)}]`;
  }

  cmdBanner(): readonly string[] {
    return [this.windowsVersionLine(), '(c) Microsoft Corporation. All rights reserved.'];
  }

  getSshMotd(): string {
    return this.sshDefaultShell().kind === 'powershell' ? PWSH_BANNER : this.cmdBanner().join('\n');
  }

  /** Polymorphic alias for `isSshActive` so any caller can ask by name. */
  isServiceActive(name: string): boolean {
    if (name === 'ssh' || name === 'sshd') return this.isSshActive();
    return this.svcMgr.getService(name)?.state === 'Running';
  }

  /**
   * Frozen view of OpenSSH-for-Windows policy. Reads from C:\ProgramData\
   * ssh\sshd_config when present, falls back to OpenSSH defaults.
   */
  getSshPolicy(): {
    readonly active: boolean;
    readonly ports: readonly number[];
    readonly permitRootLogin: boolean;
    readonly passwordAuthentication: boolean;
    readonly pubkeyAuthentication: boolean;
    readonly maxAuthTries: number;
    readonly permitEmptyPasswords: boolean;
  } {
    const cfgResult = this.fs.readFile('C:\\ProgramData\\ssh\\sshd_config');
    const cfg = cfgResult.ok && cfgResult.content ? cfgResult.content : '';
    const directive = (n: string): string | null => {
      const m = new RegExp(`^\\s*${n}\\s+(\\S+)`, 'im').exec(cfg);
      return m ? m[1].toLowerCase() : null;
    };
    const ports = Array.from(cfg.matchAll(/^\s*Port\s+(\d+)/gim))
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

  /** Stable host-key identity surfaced to known_hosts. */
  getSshHostKey(): {
    readonly type: 'ssh-rsa' | 'ssh-ed25519' | 'ecdsa-sha2-nistp256';
    readonly fingerprintSha256: string;
    readonly publicKey: string;
  } {
    return this.getSshServerContext().hostKey as unknown as {
      readonly type: 'ssh-rsa' | 'ssh-ed25519' | 'ecdsa-sha2-nistp256';
      readonly fingerprintSha256: string;
      readonly publicKey: string;
    };
  }

  /**
   * Curated, *synchronous* exec entry point used by the cross-platform
   * SSH client dispatch. Returns `null` for anything outside this
   * whitelist — the caller falls back to the async surface.
   *
   * The whitelist mirrors what an operator types right after
   * `ssh User@host` on a Windows box: identification, identity check,
   * trivial transforms. Everything else (PowerShell pipelines,
   * `dir`, `reg add`, …) goes through async cmd.exe.
   */
  runSshCommandSync(user: string, command: string): { output: string; exitCode: number } | null {
    let cmd = command.trim();
    if (!cmd) return { output: '', exitCode: 0 };
    // Outbound clients (Cisco / Huawei) preserve the surrounding quotes
    // when they hand the command string to the cross-platform bridge.
    if ((cmd.startsWith('"') && cmd.endsWith('"')) || (cmd.startsWith("'") && cmd.endsWith("'"))) {
      cmd = cmd.slice(1, -1).trim();
    }

    // `hostname` → the configured machine name.
    if (/^hostname\s*$/i.test(cmd)) {
      return { output: `${this.hostname}\n`, exitCode: 0 };
    }
    // `ver` → cmd.exe Windows-version banner.
    if (/^ver\s*$/i.test(cmd)) {
      return { output: `\n${this.windowsVersionLine()}\n\n`, exitCode: 0 };
    }
    // `whoami` → the SSH user. Real Windows returns "host\user"; we
    // keep that shape so AD-aware scripts see something coherent.
    if (/^whoami\s*$/i.test(cmd)) {
      return { output: `${this.hostname.toLowerCase()}\\${user}\n`, exitCode: 0 };
    }
    // `echo something` → literal echo (no variable expansion).
    const echoMatch = /^echo\s+(.*)$/i.exec(cmd);
    if (echoMatch) {
      return { output: `${echoMatch[1]}\n`, exitCode: 0 };
    }
    return null;
  }

  /** First IPv4 address configured on an up interface, or null. */
  private firstConfiguredIp(): string | null {
    for (const port of this.ports.values()) {
      const ip = port.getIPAddress()?.toString();
      if (ip && port.getIsUp()) return ip;
    }
    return null;
  }

  private readonly forwardedAgents = new Map<string, AgentPort>();
  private nextForwardedAgent = 1;

  bindForwardedAgent(_user: string, agent: AgentPort): { readonly path: string; release(): void } {
    const path = `\\\\.\\pipe\\openssh-ssh-agent-forwarded-${this.nextForwardedAgent++}`;
    this.forwardedAgents.set(path, agent);
    this.setEnvVar('SSH_AUTH_SOCK', path);
    return {
      path,
      release: () => {
        this.forwardedAgents.delete(path);
        if (this.getEnvVar('SSH_AUTH_SOCK') === path) this.env.delete('SSH_AUTH_SOCK');
      },
    };
  }

  private runningAgent: SshAgent | null = null;
  private agentWatched = false;

  private agentOfRunningService(): SshAgent | null {
    if (!this.agentWatched) {
      this.agentWatched = true;
      this.svcMgr.registerInstanceWatcher('ssh-agent', (event) => {
        if (event.newState !== 'Running') this.runningAgent = null;
      });
    }
    if (this.svcMgr.getService('ssh-agent')?.state !== 'Running') {
      this.runningAgent = null;
      return null;
    }
    this.runningAgent ??= new SshAgent();
    return this.runningAgent;
  }

  sshAgentIfRunning(): AgentPort | undefined {
    const forwarded = this.forwardedAgents.get(this.getEnvVar('SSH_AUTH_SOCK') ?? '');
    if (forwarded !== undefined) return forwarded;
    const agent = this.agentOfRunningService();
    return agent === null ? undefined : new LocalAgentPort(agent);
  }

  private userProfileDir(): string {
    return `C:\\Users\\${this.userMgr.currentUser}`;
  }

  private keygenHost(): SshKeygenHost {
    const files = this.currentFileSystem();
    return {
      store: {
        read: (path: string) => {
          const r = files.readFile(files.normalizePath(path, this.cwd));
          return r.ok ? (r.content ?? '') : null;
        },
        readFailure: () => strerror('ENOENT'),
        write: (path: string, content: string) => {
          const target = files.normalizePath(path, this.cwd);
          if (files.createFile(target, content).ok) return null;
          return files.isDirectory(target.slice(0, target.lastIndexOf('\\')))
            ? 'Permission denied'
            : 'No such file or directory';
        },
        isDirectory: (path: string) => files.isDirectory(files.normalizePath(path, this.cwd)),
        makePrivateDirectory: (path: string) => { files.mkdirp(files.normalizePath(path, this.cwd)); },
        remove: (path: string) => { files.deleteFile(files.normalizePath(path, this.cwd)); },
      },
      sshDir: `${this.userProfileDir()}/.ssh`,
      hostKeyDir: 'C:\\ProgramData\\ssh',
      user: this.userMgr.currentUser.toLowerCase(),
      hostname: this.hostname,
      release: OPENSSH_WINDOWS_8_6,
      nowSeconds: () => Math.floor(this.simulatedDate().getTime() / 1000),
      agent: keygenAgentOf(this.sshAgentIfRunning()),
    };
  }

  private agentHost(typedLines: string[]): SshAgentHost {
    const agent = this.sshAgentIfRunning();
    const disabled = this.svcMgr.getService('ssh-agent')?.startType === 'Disabled';
    return {
      agent,
      agentUnavailable: disabled
        ? 'unable to start ssh-agent service, error :1058'
        : 'Error connecting to agent: No such file or directory',
      reader: {
        readFile: (path: string) => {
          const files = this.currentFileSystem();
          const r = files.readFile(files.normalizePath(path, this.cwd));
          return r.ok ? (r.content ?? '') : null;
        },
      },
      homeDir: this.userProfileDir(),
      release: OPENSSH_WINDOWS_8_6,
      privateKeyMode: () => null,
      typedLine: () => typedLines.shift() ?? null,
    };
  }

  private cmdSshd(args: string[]): string {
    const read = (path: string): string | null => {
      const result = this.fs.readFile(windowsPathOf(path));
      return result.ok ? result.content ?? '' : null;
    };
    const wildcards = new Set(['0.0.0.0', '::']);
    const familyOf = (address: string): 'v4' | 'v6' => (address.includes(':') ? 'v6' : 'v4');
    const result = runSshd(args, {
      invokedAs: 'sshd',
      platform: 'windows',
      profile: WINDOWS_SSHD_PROFILE,
      defaultConfigPath: 'C:\\ProgramData\\ssh\\sshd_config',
      includeBase: 'C:\\ProgramData\\ssh',
      version: OPENSSH_WINDOWS_8_6.clientVersion,
      source: { readFile: read },
      resolvePath: (path) => this.fs.normalizePath(windowsPathOf(path), this.getCwd()),
      groupsOf: (user) => this.userMgr.getGroupsForUser(user).map((group) => group.name),
      isPrivileged: () => this.userMgr.isCurrentUserAdmin(),
      canReadHostKey: (path) => this.fs.exists(windowsPathOf(path)),
      portTaken: (address, port) => this.getTcpStack().listListeners().some((listener) => (
        listener.localPort === port && familyOf(listener.localIp) === familyOf(address)
        && (listener.localIp === address || wildcards.has(listener.localIp) || wildcards.has(address))
      )),
      separationDirectoryMissing: () => null,
      logDaemon: (level, message) => { this.noteSshdOperational(level === 'fatal' ? 'Error' : 'Warning', message); },
      startDaemon: (request) => { this.startExtraSshDaemon(request); },
    });
    this.commandExitStatus = result.exitCode;
    return result.output;
  }

  private startExtraSshDaemon(request: SshdDaemonRequest): void {
    const process = this.procMgr.spawnProcess('sshd.exe', 4, 'NT AUTHORITY\\SYSTEM', {
      commandLine: request.commandLine, systemOwned: true,
    });
    const stack = this.getTcpStack();
    const identity = this.procMgr.identityOfImage('sshd.exe');
    const opened: Array<{ port: number; address: string }> = [];
    for (const port of request.ports) {
      for (const family of DUAL_STACK) {
        const address = wildcardAddressOf(family);
        try {
          stack.listen(port, {
            identity: { ...identity, pid: process.pid },
            onAccept: (socket) => {
              this.getSshServerHandler().register(socket as unknown as TcpStream, socket.remoteIp);
            },
          }, address);
          opened.push({ port, address });
        } catch { /* port already bound */ }
      }
    }
    const off = this.getBus().subscribe('windows.process.stopped', (event) => {
      if (event.payload.deviceId !== this.id || event.payload.pid !== process.pid) return;
      for (const entry of opened) stack.closeListener(entry.port, entry.address);
      off();
    });
  }

  private noteSshdOperational(level: 'Error' | 'Warning' | 'Information', message: string): void {
    this.eventLog.writeEventLog('OpenSSH/Operational', 'OpenSSH', 4, level, `sshd: ${message}`);
  }

  private async openOutgoingSsh(args: string[], parsed: NonNullable<ReturnType<typeof parseSshArgs>>, live?: ITerminalIO): Promise<
    | { readonly kind: 'refused'; readonly output: string; readonly cancelled?: boolean }
    | {
      readonly kind: 'connected'; readonly session: SshSession; readonly dialogue: string; readonly typedHost: string;
      readonly address: string; readonly user: string; readonly port: number;
      readonly scripted: ScriptedTerminalIO;
      readonly release: () => void; readonly skippedLines: number; readonly forwardAgent: boolean;
    }
  > {
    const localUser = this.userMgr.currentUser;
    const invocation: ClientInvocation = {
      flags: posixClientFlags(splitSshCommandLine(args).flags),
      target: parsed.userAtHost,
      fs: sshLocalFsFor(this),
      localUser: localUser.toLowerCase(),
      localHostName: this.hostname,
      uid: 1000,
      layout: windowsClientLayout(`/Users/${localUser}`),
      cwd: this.cwd,
    };
    const unread = configFileFailure({ flags: invocation.flags, fs: invocation.fs, cwd: this.cwd }, splitSshCommandLine(args).flags);
    if (unread !== null) return { kind: 'refused', output: unread };
    const settings = resolveClientInvocation(invocation);
    const route = proxyJumpRoute(invocation, settings);
    if (route.kind === 'loop') return { kind: 'refused', output: route.message };
    const typedHost = settings.hostName;
    const user = settings.user;
    const port = settings.port;
    if (this.firstConfiguredIp() === null) {
      return { kind: 'refused', output: `ssh: connect to host ${typedHost} port ${port}: Network is unreachable` };
    }
    const hopSessions: SshSession[] = [];
    const release = (): void => {
      for (const session of [...hopSessions].reverse()) session.disconnect();
    };
    const stdin = this._scenarioStdin ?? '';
    const strict = settings.strictHostKeyChecking ?? (live === undefined ? 'accept-new' : 'ask');
    const asks = strict === 'ask';
    const allLines = stdin.split('\n');
    const hopCount = route.hops.length;
    const typedLines = allLines.slice(hopCount);
    let connector: TcpConnector | undefined;
    let dialHost = typedHost;
    const refusals: string[] = [];
    const [first] = route.hops;
    if (first === undefined) {
      const target = await resolveSshTarget(this, typedHost, port);
      if (target.kind === 'failed') return { kind: 'refused', output: target.line };
      dialHost = target.address;
    } else {
      const firstTarget = await resolveSshTarget(this, first.hostName, first.port);
      if (firstTarget.kind === 'failed') return { kind: 'refused', output: `${firstTarget.line}\n${PROXY_CLOSED}` };
      let dial: TcpConnector = ((_host: string, hostPort: number) => this.tcpConnect(firstTarget.address, hostPort)) as TcpConnector;
      for (const [index, hop] of route.hops.entries()) {
        const reached = await openWireSshConnection({
          device: this, localUser, user: hop.user, host: hop.hostName, port: hop.port,
          io: live ?? silentConnectIo(),
          ...(live === undefined ? { password: allLines[index] || undefined, credentialless: !allLines[index] } : {}),
          strict: hop.strictHostKeyChecking ?? (live === undefined ? 'accept-new' : 'ask'),
          connector: dial,
          fileNames: hop.fileNames,
          knownHosts: { user: hop.userKnownHostsFiles, global: hop.globalKnownHostsFiles },
          hashKnownHosts: hop.hashKnownHosts,
          identitiesOnly: hop.identitiesOnly,
          identityFiles: hop.identityFiles,
          certificateFiles: hop.certificateFiles,
          ...(hop.revokedHostKeys === undefined ? {} : { revokedHostKeys: hop.revokedHostKeys }),
          authentication: sshClientAuthentication(hop.optionValues),
          algorithms: sshClientAlgorithms(hop.optionValues),
          agent: this.sshAgentIfRunning(),
        });
        if (reached.kind !== 'connected') {
          release();
          const cause = refusals.length > 0 ? [...refusals, 'stdio forwarding failed']
            : reached.kind === 'auth-failed'
              ? live === undefined ? [`${hop.user}@${hop.hostName}: Permission denied (${reached.methods ?? 'publickey,password'}).`] : []
              : reached.kind === 'host-key-changed' ? ['Host key verification failed.']
                : reached.kind === 'rejected' || reached.kind === 'unreachable' ? [reached.message] : [];
          return { kind: 'refused', output: [...cause, PROXY_CLOSED].join('\n') };
        }
        hopSessions.push(reached.session);
        dial = tunnelThrough(reached.session, refusals);
      }
      connector = dial;
    }
    const scripted = new ScriptedTerminalIO(typedLines);
    const typesAnswers = live === undefined && !asks && (typedLines[0] ?? '') !== '';
    const fileNames = settings.fileNames;
    const local = sshLocalFsFor(this);
    const identityNotices = missingIdentityWarnings({ flags: invocation.flags, fs: local, cwd: this.cwd, layout: invocation.layout }, splitSshCommandLine(args).flags);
    if (live !== undefined) for (const notice of identityNotices) live.writeLine(notice);
    const outcome = await openWireSshConnection({
      device: this,
      localUser,
      user,
      host: typedHost,
      address: dialHost,
      port: port,
      io: live ?? scripted,
      ...(typesAnswers ? { password: () => scripted.takeAnswer() } : {}),
      fileNames,
      credentialless: live === undefined && !asks && !typesAnswers,
      strict,
      knownHosts: { user: settings.userKnownHostsFiles, global: settings.globalKnownHostsFiles },
      hashKnownHosts: settings.hashKnownHosts,
      identitiesOnly: settings.identitiesOnly,
      quiet: parsed.quiet,
      identityFiles: settings.identityFiles,
      certificateFiles: settings.certificateFiles,
      ...(settings.revokedHostKeys === undefined ? {} : { revokedHostKeys: settings.revokedHostKeys }),
      authentication: sshClientAuthentication(settings.optionValues),
      agent: this.sshAgentIfRunning(),
      algorithms: sshClientAlgorithms(settings.optionValues),
      ...(connector === undefined ? {} : { connector }),
    });
    const dialogue = [...(live === undefined ? identityNotices : []), ...scripted.transcript]
      .filter((line) => asks || parsed.command === null || !line.startsWith('Warning: Permanently added'))
      .map((line) => `${line}\n`).join('');
    if (outcome.kind !== 'connected') release();
    if (outcome.kind !== 'connected' && refusals.length > 0) {
      return { kind: 'refused', output: `${dialogue}${[...refusals, 'stdio forwarding failed', PROXY_CLOSED].join('\n')}` };
    }
    if (outcome.kind === 'auth-failed') {
      const denial = `${user}@${typedHost}: Permission denied (${outcome.methods ?? 'publickey,password'}).`;
      return { kind: 'refused', output: live !== undefined || dialogue.split('\n').includes(denial) ? dialogue.replace(/\n$/, '') : `${dialogue}${denial}` };
    }
    if (outcome.kind === 'host-key-changed') return { kind: 'refused', output: `${dialogue}Host key verification failed.` };
    if (outcome.kind === 'rejected' || outcome.kind === 'unreachable') return { kind: 'refused', output: `${dialogue}${outcome.message}` };
    if (outcome.kind !== 'connected') return { kind: 'refused', output: '', cancelled: true };
    hopSessions.push(outcome.session);
    const transcript = !invocation.flags.some((flag) => /^-v+$/.test(flag)) ? '' : verboseTranscript(
      verboseConnectionOf(outcome.session, { host: typedHost, address: dialHost, port }, (atMs) => ZonedDate.in(atMs, this.identity.timezone).offsetMinutes()), true,
      windowsClient([
        { path: invocation.layout.userConfig, shown: `C:\\Users\\${localUser}/.ssh/config` },
        { path: invocation.layout.systemConfig, shown: 'C:\\ProgramData\\ssh/ssh_config' },
      ].filter(({ path }) => invocation.fs.readFile(path) !== null).map(({ shown }) => shown)),
    );
    return {
      kind: 'connected', session: outcome.session, release, dialogue: `${transcript}${dialogue}`, typedHost, address: dialHost, user, port,
      scripted, skippedLines: hopCount, forwardAgent: settings.forwardAgent,
    };
  }

  async dialSsh(args: readonly string[], io: ITerminalIO): Promise<DialledSsh> {
    const refused = (outcome: DialledSsh['outcome']): DialledSsh => ({ outcome, endpoint: null, release: () => undefined });
    const parsed = parseSshArgs(args);
    if (parsed === null) return refused({ kind: 'rejected', message: OPENSSH_WINDOWS_8_6.sshUsage });
    const opened = await this.openOutgoingSsh([...args], parsed, io);
    if (opened.kind === 'refused') {
      return refused(opened.cancelled === true ? { kind: 'cancelled' } : { kind: 'rejected', message: opened.output });
    }
    const { session, release, address, user, port, typedHost } = opened;
    if (opened.dialogue !== '') for (const line of opened.dialogue.replace(/\n$/, '').split('\n')) io.writeLine(line);
    const endpoint = { user, host: typedHost, address, port };
    if (parsed.command !== null) return { outcome: { kind: 'connected', session }, endpoint, release };
    const agent = opened.forwardAgent ? this.sshAgentIfRunning() : undefined;
    if (agent !== undefined) session.forwardAgent(agent);
    const channel = session.openShellChannel({ forwardAgent: agent !== undefined });
    if (isOk(channel)) return { outcome: { kind: 'connected', session, channel: channel.value as never }, endpoint, release };
    release();
    return refused({ kind: 'rejected', message: 'ssh: failed to open shell channel' });
  }

  private async cmdSsh(args: string[], piped?: string): Promise<string> {
    this.commandExitStatus = null;
    const withoutSession = sshReplyWithoutSession(args, OPENSSH_WINDOWS_8_6);
    if (withoutSession) return withoutSession.output;
    const parsed = parseSshArgs(args);
    if (parsed === null) { this.commandExitStatus = 255; return OPENSSH_WINDOWS_8_6.sshUsage; }
    const opened = await this.openOutgoingSsh(args, parsed);
    if (opened.kind === 'refused') { this.commandExitStatus = 255; return opened.output; }
    const { session, release, dialogue, typedHost, scripted, skippedLines, forwardAgent } = opened;
    const forwardedAgent = forwardAgent ? this.sshAgentIfRunning() : undefined;
    if (forwardedAgent !== undefined) session.forwardAgent(forwardedAgent);
    const stdin = this._scenarioStdin ?? '';
    try {
      if (parsed.command !== null) {
        const onTerminal = parsed.requestTty === 'force' || (parsed.requestTty === 'yes' && piped === undefined);
        const keyboard = stdin === '' ? [] : stdin.split('\n').slice(skippedLines + scripted.consumed);
        const channel = session.openExecChannel(parsed.command, {
          ...(forwardedAgent === undefined ? {} : { forwardAgent: true }),
          ...(onTerminal ? { ...remoteTerminalOptions({ show: () => undefined, ask: () => keyboard.shift() ?? null }) } : {}),
          ...(piped === undefined ? {} : { stdin: piped }),
        });
        if (!isOk(channel)) return '';
        const result = await channel.value.execute();
        channel.value.close();
        this.commandExitStatus = result.exitCode;
        const body = `${result.clientNotices ?? ''}${execTerminalText({ ...result, unshownStdout: undefined })}`;
        const closing = onTerminal && !parsed.quiet ? `${connectionClosedLine(typedHost)}\n` : '';
        return dialogue + (body && !body.endsWith('\n') ? `${body}\n` : body) + closing;
      }
      const channel = session.openShellChannel({ forwardAgent: forwardedAgent !== undefined });
      if (!isOk(channel)) return '';
      const settled = await relayScriptedShell(
        channel.value, stdin, skippedLines + scripted.consumed, !parsed.quiet);
      channel.value.close();
      return [dialogue.replace(/\n$/, ''), settled.output, ...(parsed.quiet ? [] : [connectionClosedLine(typedHost)])]
        .filter((part) => part.length > 0).join('\n');
    } finally {
      release();
    }
  }

  private async runPathpingCommand(args: string[]): Promise<string> {
    if (args.some(argument => argument === '/?' || argument === '-?')) return PATHPING_HELP;
    const parsed = parseWinPathpingArgs(args);
    if (parsed.targetStr === '') return PATHPING_HELP;
    const lines: string[] = [];
    await runPathping(this, parsed, {
      line: text => { lines.push(text); },
      error: text => { lines.push(text); },
      cancelled: () => false,
      delay: () => Promise.resolve(),
    });
    return lines.join('\n');
  }

  private async cmdSftp(args: string[]): Promise<string> {
    this.commandExitStatus = null;
    const standardInput = args.length > 0 && args[args.length - 1].includes('\n') ? args.pop()! : '';
    const result = await runSftpCommand(args, this.sftpCommandHost(), undefined, standardInput);
    this.commandExitStatus = result.exitCode;
    return result.output;
  }

  async openSftpClientSession(args: string[], password: string, io: ITerminalIO | null = null, localDirectory?: string): ReturnType<typeof SftpClientSession.open> {
    const host: SftpCommandHost = { ...this.sftpCommandHost(localDirectory), interactive: true, stderrIsTerminal: true };
    this._scenarioStdin = password === '' ? undefined : password;
    try {
      return await SftpClientSession.open(args, host, password === '' ? undefined : password, io);
    } finally {
      this._scenarioStdin = undefined;
    }
  }

  private sftpCommandHost(localDirectory: string = this.cwd): SftpCommandHost {
    const user = this.userMgr.currentUser;
    const home = `C:\\Users\\${user}`;
    const localPort = new SftpLocalPort(
      new WindowsSftpFSAdapter(guardedFileSystem(this.fs, this.principalNamed(user)), 1000, 1000), localDirectory, 0, true, home);
    return {
      local: localPort,
      usage: OPENSSH_WINDOWS_8_6.sftpUsage,
      sshPrograms: ['ssh', 'ssh.exe', 'C:\\Windows\\System32\\OpenSSH\\ssh.exe'],
      interactive: false,
      stderrIsTerminal: false,
      timeZoneOffsetMinutes: (atMs) => ZonedDate.in(atMs, this.identity.timezone).offsetMinutes(),
      listCommand: (rest) => (rest === '' ? 'dir' : `dir ${rest}`),
      runShell: async (command) => {
        const restoreLocation = this.captureLocation();
        this.changeCurrentDirectory(localPort.cwd);
        try {
          const output = await this.executeCmdCommand(command ?? '');
          return { output, exitCode: this.batchInterpreter().getErrorLevel() };
        } finally {
          restoreLocation();
        }
      },
      attachServer: (program) => this.attachLocalSftpServer(program),
      readBatch: (path) => {
        const body = this.fs.readFile(this.fs.normalizePath(path, localDirectory));
        return body.ok && body.content !== undefined ? { content: body.content } : { failure: 'No such file or directory' };
      },
      connect: async (request) => {
        const sshArguments = [...request.sshArguments, request.destination];
        const parsed = parseSshArgs(sshArguments);
        if (parsed === null) return { kind: 'refused', lines: [OPENSSH_WINDOWS_8_6.sftpUsage], exitCode: 1 };
        const opened = await this.openOutgoingSsh(sshArguments, parsed, request.io ?? undefined);
        if (opened.kind === 'refused') return { kind: 'refused', lines: opened.output === '' ? [] : [opened.output], exitCode: 255 };
        const lines = opened.dialogue.replace(/\n$/, '').split('\n').filter((line) => line !== '');
        const channel = opened.session.openSftpChannel(
          request.serverCommand === null ? undefined : { kind: 'command', command: request.serverCommand });
        if (!isOk(channel) || !(await channel.value.accepted())) {
          opened.release();
          return { kind: 'refused', lines: [...lines, 'subsystem request failed on channel 0'], exitCode: 255 };
        }
        return { kind: 'connected', channel: channel.value, release: opened.release, lines };
      },
    };
  }

  private attachLocalSftpServer(program: string): SftpPacketChannel | null {
    const bare = !/[\\/]/.test(program);
    const executable = /\.exe$/i.test(program) ? program : `${program}.exe`;
    const candidate = bare ? `C:\\Windows\\System32\\OpenSSH\\${executable}` : this.fs.normalizePath(executable, this.cwd);
    if (!this.fs.exists(candidate) || sftpProgramOf(program) !== 'sftp-server') return null;
    const user = this.userMgr.currentUser;
    const context = new SshUserContext(user, 1000, 1000, [1000], `/C:/Users/${user}`);
    const files = new WindowsSftpFSAdapter(guardedFileSystem(this.fs, this.principalNamed(user)), 1000, 1000);
    return attachSftpServer(new SftpWireSession({ vfs: files, userCtx: context, rootPath: `/C:/Users/${user}` }));
  }

  private async cmdScp(args: string[]): Promise<string> {
    this.commandExitStatus = null;
    const user = this.userMgr.currentUser;
    const host: ScpClientHost = {
      local: new WindowsSftpFSAdapter(guardedFileSystem(this.fs, this.principalNamed(user)), 1000, 1000),
      cwd: `C:\\Users\\${user}`,
      usage: OPENSSH_WINDOWS_8_6.scpUsage,
      umask: 0,
      sshPrograms: ['ssh', 'ssh.exe', 'C:\\Windows\\System32\\OpenSSH\\ssh.exe'],
      connect: async (request) => {
        const sshArguments = [...request.sshArguments];
        const parsed = parseSshArgs(sshArguments);
        if (parsed === null) return { kind: 'refused', lines: [OPENSSH_WINDOWS_8_6.scpUsage], exitCode: 1 };
        const opened = await this.openOutgoingSsh(sshArguments, parsed);
        if (opened.kind === 'refused') return { kind: 'refused', lines: [opened.output], exitCode: 255 };
        const lines = opened.dialogue.replace(/\n$/, '').split('\n').filter((line) => line !== '');
        if (request.verbose) {
          lines.unshift(`Executing: program C:\\Windows\\System32\\OpenSSH\\ssh.exe host ${opened.address}, user ${opened.user}, command ${request.remoteCommand}`);
        }
        return { kind: 'connected', session: opened.session, release: opened.release, lines };
      },
    };
    const result = await runScpClient(args, host, undefined);
    this.commandExitStatus = result.exitCode;
    return result.output;
  }

  private async cmdTelnet(args: string[]): Promise<string> {
    const positional = args.filter((a) => !a.startsWith('-'));
    const host = positional[0];
    if (!host) {
      return `Microsoft Telnet> ?\nCommands may be abbreviated. Supported commands are:\n\nc\t- close\t\tclose current connection\nd\t- display\t\tdisplay operating parameters\no\t- open hostname [port]\tconnect to hostname (default port 23).\nq\t- quit\t\t\texit telnet`;
    }
    const port = positional[1] ? parseInt(positional[1], 10) : 23;
    if (!Number.isFinite(port) || port <= 0 || port > 65535) {
      return `Invalid command: ${positional[1]}`;
    }
    const sourceIp = this.firstConfiguredIp();
    if (!sourceIp) {
      return WINDOWS_TELNET.unreachable(host, host, port).join('\n');
    }
    const address = (await this.resolveHostname(host))?.toString();
    if (address === undefined) {
      return WINDOWS_TELNET.unresolved(host, port).join('\n');
    }
    const reach = await wireReachOutcomeRetransmitting(this, address, port);
    if (reach !== 'open') {
      return telnetWireFailure(WINDOWS_TELNET, reach, host, address, port).join('\n');
    }
    const sock = await this.tcpConnect(address, port);
    if (!sock) {
      return WINDOWS_TELNET.refused(host, address, port).join('\n');
    }
    const header = `Connecting To ${host}...\nWelcome to Microsoft Telnet Client\n\nEscape Character is 'CTRL+]'`;
    const session = new TelnetClientSession(sock as unknown as TelnetClientTransport);
    await WindowsPC.settleWire();
    let transcript = session.drain();
    for (const line of (this._scenarioStdin ?? '').split('\n')) {
      if (line.length === 0 && transcript.length > 0) continue;
      session.send(line);
      await WindowsPC.settleWire();
      transcript += session.drain();
    }
    const closedByPeer = session.closed;
    session.close();
    await WindowsPC.settleWire();
    return `${header}\n${transcript}${closedByPeer ? 'Connection closed by foreign host.\n' : ''}`;
  }

  private phonebookScopes(): PhonebookScope[] {
    const user = this.getCurrentUser();
    return [{ allUserConnection: false, user }, { allUserConnection: true, user }];
  }

  rasDialer(): RasDialer {
    if (this.rasDialerInstance === null) this.rasDialerInstance = new RasDialer(this.rasHost());
    return this.rasDialerInstance;
  }

  private rasHost(): RasHost {
    return {
      id: this.id,
      name: this.name,
      hostname: () => this.getHostname(),
      bus: () => this.getBus(),
      scheduler: () => this.getScheduler(),
      localAddresses: () => this.getPorts().filter(port => port.getIsUp() && !port.isLoopback())
        .flatMap(port => {
          const primary = port.getIPAddress();
          return primary ? [primary] : [];
        }),
      egressFor: (destination) => this.getEgressFor(destination),
      interfaceAddress: (iface) => this.getPort(iface)?.getIPAddress() ?? null,
      interfaceDown: (iface) => !(this.getPort(iface)?.getIsUp() ?? false),
      interfaceMtu: (iface) => this.getPort(iface)?.getMTU(),
      bindUdp: (port, listener) => {
        const identity = this.procMgr.identityOfService(IKE_EXTENSION_SERVICE);
        return this.udpBind(port, ({ sourceIP, destinationIP, udp }) => {
          if (sourceIP instanceof IPAddress && destinationIP instanceof IPAddress) listener({ sourceIP, destinationIP, udp });
        }, identity.processName, { pid: identity.pid, service: identity.service }) !== false;
      },
      sendUdp: (destination, port, payload, destinationPort = port) => this.sendUdpDatagram({
        destination, destinationPort, sourcePort: port, payload,
        payloadBytes: ikePayloadLength(payload),
      }),
      trustedRoots: () => this.certificateAnchors(),
      attachAdapter: (connection, address, dnsServers, transmit) => this.attachRasAdapter(connection, address, dnsServers, transmit),
      detachAdapter: (adapter) => this.detachRasAdapter(adapter),
      deliver: (adapter, packet) => this.receiveFromIpTunnel(adapter, packet),
      sendOuter: (packet) => {
        const route = this.resolveRoute(packet.destinationIP);
        if (route) this.sendIpv4FrameArpAware(route.iface, packet, route.nextHopIP);
      },
      addRoute: (network, mask, iface, nextHop, metric) => this.installTunnelRoute(network, mask, nextHop, iface, metric),
      removeRoute: (network, mask, iface) => { this.removeTunnelRoute(network, mask, iface); },
      connectionDropped: (connection) => {
        for (const scope of this.phonebookScopes()) {
          if (this.vpnPhonebook.find(scope, connection)?.connectionStatus === 'Connected') {
            this.vpnPhonebook.setConnectionStatus(scope, connection, 'Disconnected');
          }
        }
      },
    };
  }

  private createWintunAdapter(alias: string): TunInterface {
    let unit = 0;
    while (this.ports.has(`wintun${unit}`)) unit++;
    const name = `wintun${unit}`;
    const port = new Port(name, 'ethernet', undefined, { carrierless: true, pointToPoint: true });
    port.setAlias(alias);
    this.addPort(port);
    this.wintunAdapters.add(name);
    return this.tunInterfaceOver(port, {
      configured: () => undefined,
      removed: () => {
        this.wintunAdapters.delete(name);
        this.unconfigureInterface(name);
        this.forgetRoutesThrough(name);
        this.dnsConfig.delete(name);
        this.winsServers.delete(name);
        this.ports.delete(name);
      },
    });
  }

  private openConnectMachine(): OpenConnectMachine {
    const defaultOutside = () => this.getRoutingTable().find(({ mask, nextHop, iface }) => mask.toCIDR() === 0 && nextHop !== null && !this.wintunAdapters.has(iface));
    return {
      tcp: () => this.getTcpStack(), resolve: (name) => this.resolveHostname(name), trustAnchors: () => this.certificateAnchors(),
      readFile: (path) => this.readOracleClientPath(path),
      nowMs: () => this.simulatedDate().getTime(),
      clockText: () => this.simulatedDate().toISOString().slice(0, 19).replace('T', ' '),
      after: (milliseconds, run) => { const timer = this.hostTimers.setTimeout(run, milliseconds); return () => { this.hostTimers.clear(timer); }; },
      pathMtu: (gateway) => this.getPort(this.resolveRoute(gateway)?.iface ?? '')?.getMTU() ?? 0,
      udpConnect: (pid, gateway, port, localPort, received) => this.udpConnect(gateway, port, {
        processName: 'openconnect.exe', pid, ...(localPort === undefined ? {} : { localPort }), onDatagram: ({ udp }) => { if (udp.payload instanceof Uint8Array) received(udp.payload); },
      }),
      mayCreateAdapters: () => this.userMgr.isCurrentUserAdmin(),
      createAdapter: (alias) => this.createWintunAdapter(alias),
      script: {
        interfaceIndex: (device) => this.adapterIfIndexOf(device), interfaceAlias: (device) => this.adapterAlias(device),
        defaultGateway: () => { const route = defaultOutside(); return route === undefined ? null : { gateway: route.nextHop!, iface: route.iface }; },
        defaultGateway6: () => {
          const route = this.getIPv6RoutingTable().find(({ prefixLength, nextHop, iface }) => prefixLength === 0 && nextHop !== null && !this.wintunAdapters.has(iface));
          return route === undefined ? '' : `${this.adapterIfIndexOf(route.iface)} ${route.nextHop}`;
        },
        setAddress: (device, address, mask) => { this.configureInterface(device, address, mask); },
        setWinsServers: (device, servers) => { this.winsServers.set(device, [...servers]); },
        setNameServers: (device, servers) => { this.setDnsServers(device, [...servers]); },
        addRoute: (network, mask, iface, nextHop) => this.installTunnelRoute(network, mask, nextHop, iface, 0),
        removeRoute: (network, mask, iface) => { this.removeTunnelRoute(network, mask, iface); },
        addRoute6: (prefix, prefixLength, iface, nextHop) => { this.addIPv6StaticRoute(prefix, prefixLength, nextHop, iface, 0); },
      },
      spawn: (commandLine) => {
        const { pid } = this.procMgr.spawnProcess('openconnect.exe', this.procMgr.getProcessesByName('explorer.exe')[0]?.pid ?? 0, this.userMgr.currentUser, {
          session: 'Console', sessionId: 1, elevation: this.resolveElevationForCurrentUser(), commandLine, imagePath: `${OPENCONNECT_DIRECTORY}\\openconnect.exe`,
        });
        return {
          pid, exit: () => { this.procMgr.endProcess(pid); }, after: (milliseconds, run) => { this.hostTimers.setTimeout(run, milliseconds); },
          whenKilled: (listener) => this.getBus().subscribe('windows.process.stopped', ({ payload }) => { if (payload.deviceId === this.id && payload.pid === pid) listener(); }),
        };
      },
    };
  }

  openConnectOnConsole(line: string): { readonly output: string; readonly handoff?: VpnClientHandoff } | null {
    const words = this.parseCommandLine(line.trim().replace(/^&\s*/, '').replace(/^\.\\(?=openconnect)/i, ''));
    if (words.length === 0 || this.programStemOf(words[0]) !== 'openconnect') return null;
    return openConnectOnConsole(this.openConnectMachine(), words.slice(1));
  }

  private async runOpenConnectProgram(args: readonly string[], stdin?: string): Promise<string> {
    const { output, exitCode } = await runOpenConnect(this.openConnectMachine(), args, stdin);
    this.commandExitStatus = exitCode;
    return output.replace(/\n$/, '');
  }

  private attachRasAdapter(
    connection: string, address: IPAddress, dnsServers: readonly IPAddress[], transmit: (packet: IPv4Packet) => void,
  ): string {
    const name = `ppp${this.nextRasAdapter++}`;
    const port = new Port(name, 'ethernet', undefined, { carrierless: true });
    port.setAlias(connection);
    this.addPort(port);
    this.rasAdapters.set(name, connection);
    this.registerIpTunnel(name, (packet) => { transmit(packet); return true; });
    this.configureInterface(name, address, SubnetMask.fromCIDR(32));
    if (dnsServers.length > 0) this.setDnsServers(name, dnsServers.map(server => server.toString()));
    return name;
  }

  private detachRasAdapter(adapter: string): void {
    if (!this.rasAdapters.delete(adapter)) return;
    this.unregisterIpTunnel(adapter);
    this.unconfigureInterface(adapter);
    this.dnsConfig.delete(adapter);
    this.ports.delete(adapter);
  }

  protected override xfrmInput(packet: IPv4Packet): null | undefined {
    return this.rasDialerInstance === null ? undefined : this.rasDialerInstance.xfrmInput(packet);
  }

  private static async settleWire(times = 12): Promise<void> {
    for (let i = 0; i < times; i++) {
      await Promise.resolve();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  private createPorts(): void {
    const nics: NetworkAdapter[] = [];
    for (let i = 0; i < 4; i++) {
      const port = new Port(`eth${i}`, 'ethernet');
      port.onLinkChange((state) => {
        if (state === 'up' && !port.isIPv6Enabled()) this.enableIPv6(port.getName());
      });
      this.addPort(port);
      nics.push(new NetworkAdapter({
        name: `eth${i}`,
        macAddress: port.getMAC().toString(),
        speedMbps: port.getNegotiatedSpeed(),
      }));
    }
    this.hardware.adapters = nics;
  }

  machineUuid(): string {
    return this.hardware.productUuid;
  }

  readonly netAdapterRss = new NetAdapterRssStore(() => this.hardware.cpu.sockets);

  adapterAlias(portName: string): string {
    return this.getPort(portName)?.getAlias() ?? toDisplayName(portName);
  }

  setAdapterAlias(portName: string, alias: string): void {
    this.getPort(portName)?.setAlias(alias);
  }

  interfaceDescriptionOf(portName: string): string {
    const connection = this.rasAdapters.get(portName);
    if (connection !== undefined) return connection;
    if (this.wintunAdapters.has(portName)) return 'OpenConnect Tunnel';
    const model = this.driverModelOf(portName);
    const ordinal = this.getPorts()
      .filter(p => this.driverModelOf(p.getName()) === model)
      .findIndex(p => p.getName() === portName) + 1;
    return windowsInterfaceDescription(model, ordinal);
  }

  adapterIfIndexOf(portName: string): number {
    const position = this.getPorts().findIndex(p => p.getName() === portName);
    return position < 0 ? LOOPBACK_IFINDEX : adapterIfIndex(position);
  }

  interfaceGuidOf(portName: string): string {
    return interfaceGuidFor(this.name, portName);
  }

  adapterIdentityOf(portName: string): WindowsAdapterIdentity {
    return {
      description: this.interfaceDescriptionOf(portName),
      ifIndex: this.adapterIfIndexOf(portName),
      guid: this.interfaceGuidOf(portName),
      ...(this.rasAdapters.has(portName) ? { adapterKind: 'PPP' as const } : this.wintunAdapters.has(portName) ? { adapterKind: 'Unknown' as const } : {}),
    };
  }

  private driverModelOf(portName: string): string {
    const port = this.getPort(portName);
    if (port === undefined || port.isCarrierless()) return MULTIPLEXOR_DRIVER;
    return this.hardware.adapters.find(a => a.name === portName)?.model ?? MULTIPLEXOR_DRIVER;
  }

  protected logonDomainNames(): { netbios: string; dns: string } | null {
    const m = this.domainMembership;
    if (!this.domainSession || !m) return null;
    return { netbios: m.netbiosName, dns: m.dnsName };
  }

  wellKnownEnv(user = this.userMgr.currentUser): Map<string, string> {
    const u = user || 'User';
    const host = this.hostname;
    const domain = this.logonDomainNames();
    const out = new Map<string, string>([
      ['ALLUSERSPROFILE', 'C:\\ProgramData'],
      ['APPDATA', `C:\\Users\\${u}\\AppData\\Roaming`],
      ['COMPUTERNAME', host],
      ['COMSPEC', 'C:\\Windows\\System32\\cmd.exe'],
      ['HOMEDRIVE', 'C:'],
      ['HOMEPATH', `\\Users\\${u}`],
      ['LOCALAPPDATA', `C:\\Users\\${u}\\AppData\\Local`],
      ['LOGONSERVER', `\\\\${host}`],
      ['NUMBER_OF_PROCESSORS', '4'],
      ['OS', 'Windows_NT'],
      ['PATH', 'C:\\Windows\\System32;C:\\Windows;C:\\Windows\\System32\\Wbem;C:\\Windows\\System32\\WindowsPowerShell\\v1.0;C:\\Windows\\System32\\OpenSSH'],
      ['PATHEXT', '.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC;.PS1'],
      ['PROCESSOR_ARCHITECTURE', 'AMD64'],
      ['PROGRAMDATA', 'C:\\ProgramData'],
      ['PROGRAMFILES', 'C:\\Program Files'],
      ['PROGRAMFILES(X86)', 'C:\\Program Files (x86)'],
      ['PROMPT', DEFAULT_PROMPT],
      ['PSMODULEPATH', 'C:\\Program Files\\WindowsPowerShell\\Modules;C:\\Windows\\system32\\WindowsPowerShell\\v1.0\\Modules'],
      ['PUBLIC', 'C:\\Users\\Public'],
      ['SESSIONNAME', 'Console'],
      ['SYSTEMDRIVE', 'C:'],
      ['SYSTEMROOT', 'C:\\Windows'],
      ['TEMP', `C:\\Users\\${u}\\AppData\\Local\\Temp`],
      ['TMP', `C:\\Users\\${u}\\AppData\\Local\\Temp`],
      ['USERDOMAIN', domain ? domain.netbios : host],
      ['USERNAME', u],
      ['USERPROFILE', `C:\\Users\\${u}`],
      ['WINDIR', 'C:\\Windows'],
    ]);
    if (domain) {
      out.set('USERDNSDOMAIN', domain.dns.toUpperCase());
      out.set('USERDOMAIN_ROAMINGPROFILE', domain.netbios);
    }
    return out;
  }

  private static readonly HOSTS_FILE = 'C:\\Windows\\System32\\drivers\\etc\\hosts';
  private static readonly SERVICES_FILE = 'C:\\Windows\\System32\\drivers\\etc\\services';

  // ─── Hosts file ──────────────────────────────────────────────

  /** Read the Windows hosts file into a parsed {@link HostsFile}. */
  private readHostsFile(): HostsFile {
    const result = this.fs.readFile(WindowsPC.HOSTS_FILE);
    return HostsFile.parse(result.ok ? result.content : null);
  }

  /** Append a static name → IP mapping to the Windows hosts file. */
  addHostsEntry(ip: string, hostname: string): void {
    const updated = this.readHostsFile().withEntry(ip, hostname);
    this.fs.createFile(WindowsPC.HOSTS_FILE, updated.serialize());
  }

  /**
   * Re-sync the hosts file's self entry after a hostname change so the
   * machine keeps resolving its own name — the Windows analogue of the
   * Linux 127.0.1.1 convention.
   */
  private syncHostsFile(hostname: string): void {
    this.fs.createFile(
      WindowsPC.HOSTS_FILE,
      HostsFile.defaultWindows(hostname).serialize(),
    );
  }

  /**
   * Rename the machine. Besides the Equipment-level field, the hosts file
   * is rewritten so the new computer name keeps resolving locally and
   * `COMPUTERNAME` stays coherent.
   */
  override setHostname(hostname: string): void {
    super.setHostname(hostname);
    this.syncHostsFile(hostname);
    if (this.replicationSignalActor !== null) this.bindSignalActors();
  }

  protected async resolveHostForCommand(targetStr: string): Promise<IPAddress | null> {
    return this.resolveHostname(targetStr);
  }

  protected override resolveHost6ForCommand(targetStr: string): Promise<IPv6Address | null> {
    return this.resolveHostname6(targetStr);
  }

  async resolvePingTarget(name: string, family: 4 | 6 | null): Promise<IPAddress | IPv6Address | null> {
    const found = await resolveCurlName(name, family, {
      v4: (n) => this.resolveHostname(n), v6: (n) => this.resolveHostname6(n), destinations: this.destinationSelectionPort(),
    });
    return found === null ? null : IPv6Address.tryParse(found) ?? new IPAddress(found);
  }

  resolveHostnameSync(name: string): IPAddress | null {
    try { return new IPAddress(name); } catch { /* not an IP */ }
    const ip = this.readHostsFile().resolve(name, 4);
    if (ip) {
      try { return new IPAddress(ip); } catch { /* malformed entry */ }
    }
    const lower = name.toLowerCase();
    const ownHostname = typeof this.hostname === 'string' ? this.hostname.toLowerCase() : '';
    if (lower === 'localhost' || (ownHostname && lower === ownHostname)) {
      return new IPAddress('127.0.0.1');
    }
    const [dnsIp] = this.resolveDnsSync(name);
    if (dnsIp) {
      try { return new IPAddress(dnsIp); } catch { return null; }
    }
    return null;
  }

  /**
   * Le nom relève-t-il de mDNS et de lui seul ?
   *
   * `.local` ne part jamais vers un serveur DNS unicast (RFC 6762 §3),
   * et Windows respecte cette règle depuis la version 1703. Envoyer un
   * `.local` au DNS reviendrait à demander à un serveur de trancher sur
   * un espace de noms qui appartient au lien.
   */
  private isMdnsName(name: string): boolean {
    const lower = name.toLowerCase().replace(/\.$/, '');
    return lower.endsWith('.local') && lower.split('.').length === 2;
  }

  /** Un nom sans point : le domaine de LLMNR (RFC 4795 §2.1). */
  private isLlmnrName(name: string): boolean {
    const lower = name.toLowerCase().replace(/\.$/, '');
    return lower !== '' && !lower.includes('.');
  }

  /**
   * Le dernier recours du client DNS Windows : les deux protocoles de
   * lien. `.local` va à mDNS, un nom mono-label à LLMNR — jamais
   * l'inverse. Chacun n'est consulté que si la stratégie du registre le
   * laisse actif ; c'est la même porte que celle qui décide de tenir le
   * port, donc `EnableMulticast /d 0` ferme la résolution en même temps
   * que le répondeur.
   */
  private resolveLinkLocalSync(name: string): string[] {
    if (this.isMdnsName(name)) {
      return isMdnsEnabled(this.registry) ? this.getMdnsAgent().resolveSync(name) : [];
    }
    if (this.isLlmnrName(name)) {
      return isLlmnrEnabled(this.registry) ? this.getLlmnrAgent().resolveSync(name) : [];
    }
    return [];
  }

  private async resolveLinkLocal(name: string): Promise<string[]> {
    if (this.isMdnsName(name)) {
      return isMdnsEnabled(this.registry) ? this.getMdnsAgent().resolve(name) : [];
    }
    if (this.isLlmnrName(name)) {
      return isLlmnrEnabled(this.registry) ? this.getLlmnrAgent().resolve(name) : [];
    }
    return [];
  }

  /**
   * Une réponse de lien entre dans le cache du client DNS, avec son TTL.
   * Sans cela `ipconfig /displaydns` et `Get-DnsClientCache` ne
   * verraient jamais un nom que `ping` vient pourtant de résoudre — deux
   * commandes du même système se contrediraient.
   */
  private cacheLinkLocalAnswer(name: string, addresses: readonly string[]): void {
    if (addresses.length === 0) return;
    const ttl = this.isMdnsName(name) ? MDNS_RECORD_TTL : LLMNR_RECORD_TTL;
    this.dnsCache.storePositive(addresses.map((ip) => ({
      name, ttl, rrClass: 1, data: { type: RRType.A, address: new IPAddress(ip) },
    })), name);
  }

  /**
   * Resolve a name to an IPv4 address, mirroring the Windows resolver
   * order: literal IP → hosts file → the machine's own name → DNS.
   * The DNS step queries each configured server over UDP/53 through the
   * simulated network, so unreachable servers time out like real ones.
   */
  async resolveHostname(name: string): Promise<IPAddress | null> {
    // 1. Already a literal IP address.
    try { return new IPAddress(name); } catch { /* not an IP */ }

    // 2. Static hosts file.
    const ip = this.readHostsFile().resolve(name, 4);
    if (ip) {
      try { return new IPAddress(ip); } catch { /* malformed entry */ }
    }

    // 3. The machine's own name always resolves to loopback.
    const ownHostname = typeof this.hostname === 'string' ? this.hostname.toLowerCase() : '';
    if (ownHostname && name.toLowerCase() === ownHostname) {
      return new IPAddress('127.0.0.1');
    }

    // 4. Resolver cache, then DNS over the wire via every effective server.
    const answered = await this.dnsAddress(name, 'A');
    if (answered !== null) {
      try { return new IPAddress(answered); } catch { void 0; }
    }

    // 5. Le lien, quand le DNS n'a rien su dire.
    const linkLocal = await this.resolveLinkLocal(name);
    if (linkLocal.length > 0) {
      this.cacheLinkLocalAnswer(name, linkLocal);
      try { return new IPAddress(linkLocal[0]); } catch { return null; }
    }
    return null;
  }

  private async dnsAddress(name: string, type: 'A' | 'AAAA'): Promise<string | null> {
    const wanted = type === 'A' ? RRType.A : RRType.AAAA;
    for (const qname of this.dnsSearchCandidates(name)) {
      const cached = this.dnsCacheValue(qname, wanted);
      if (cached) return cached;
    }
    if (this.isMdnsName(name)) return null;
    const settled = new Set<string>();
    for (const { server, qname } of this.dnsResolutionAttempts(name)) {
      if (settled.has(qname) || this.dnsCache.lookup(qname, wanted).kind !== 'miss') continue;
      const response = await this.queryDnsServer(server, qname, type);
      const outcome = this.absorbDnsResponse(response, qname, wanted);
      if (outcome === 'final') settled.add(qname);
      if (outcome !== 'answered') continue;
      const records = response!.answers.filter((rr) => rr.data.type === wanted);
      return (records[0].data as ARecordData | AaaaRecordData).address.toString();
    }
    return null;
  }

  private absorbDnsResponse(response: DnsMessage | null, qname: string, qtype: number): 'answered' | 'final' | 'retry' {
    const rcode = response?.flags.rcode;
    if (response === null || (rcode !== DnsRcode.NOERROR && rcode !== DnsRcode.NXDOMAIN)) return 'retry';
    this.dnsCache.storeReply(qname, qtype, { rcode, answers: response.answers, authorities: response.authorities }, { entry: qname });
    return response.answers.some((rr) => rr.data.type === qtype) ? 'answered' : 'final';
  }

  private knownMissing(qname: string, qtype: number): boolean {
    const known = this.dnsCache.lookup(qname, qtype);
    if (known.kind === 'negative') this.dnsFailures.note(known.rcode === DnsRcode.NXDOMAIN ? 'NXDOMAIN' : 'NODATA');
    if (known.kind === 'servfail') this.dnsFailures.note('SERVFAIL');
    return known.kind === 'negative' || known.kind === 'servfail';
  }

  async resolveHostname6(name: string): Promise<IPv6Address | null> {
    const literal = IPv6Address.tryParse(name);
    if (literal !== null) return literal;
    const hosts = this.readHostsFile().resolve(name, 6);
    if (hosts) return IPv6Address.tryParse(hosts);
    const answered = await this.dnsAddress(name, 'AAAA');
    return answered === null ? null : IPv6Address.tryParse(answered);
  }

  /**
   * L'ordre du client DNS Windows, avec les restrictions que
   * `Resolve-DnsName` sait poser : fichier hosts, cache, serveurs DNS,
   * puis le lien. Chaque commutateur retire une étape — c'est ainsi que
   * l'opérateur découvre *qui* a répondu, puisque la cmdlet ne le dit
   * pas d'elle-même.
   */
  private replayAwait: ReplayAwait | null = null;
  private readonly dnsFailures = new DnsFailureLedger();

  lastDnsLookupFailure(): DnsLookupFailure | null {
    return this.dnsFailures.failure();
  }

  attachReplayAwait(port: ReplayAwait | null): void {
    this.replayAwait = port;
  }

  private outsideTypedCommand<T>(work: () => T): T {
    const typed = this.replayAwait;
    this.replayAwait = null;
    try {
      return work();
    } finally {
      this.replayAwait = typed;
    }
  }

  private queryDnsServerAwaiting(server: IPAddress, qname: string, qtype: string): DnsMessage | null {
    const awaited = this.replayAwait?.awaited(
      `dns ${server.toString()} ${qname.toLowerCase()} ${qtype}`,
      () => this.queryDnsServer(server, qname, qtype),
    );
    return awaited === null || awaited === undefined ? this.queryDnsServerSync(server, qname, qtype) : awaited.value;
  }

  resolveDnsSync(name: string, options: DnsClientQueryOptions = {}): string[] {
    this.dnsFailures.reset();
    const linkOnly = options.llmnrOnly === true;
    if (!options.noHostsFile && !linkOnly) {
      const hostsIp = this.readHostsFile().resolve(name, 4);
      if (hostsIp) return [hostsIp];
    }
    if (!linkOnly) {
      for (const qname of this.dnsSearchCandidates(name)) {
        const cached = this.dnsCacheValue(qname, RRType.A);
        if (cached) return [cached];
      }
    }
    if (options.cacheOnly) return [];
    if (!this.isMdnsName(name) && !linkOnly) {
      const settled = new Set<string>();
      for (const { server, qname } of this.dnsResolutionAttempts(name)) {
        if (settled.has(qname)) continue;
        if (this.knownMissing(qname, RRType.A)) {
          settled.add(qname);
          continue;
        }
        const response = this.queryDnsServerAwaiting(server, qname, 'A');
        const outcome = this.absorbDnsResponse(response, qname, RRType.A);
        if (outcome === 'answered') {
          return response!.answers.filter((rr) => rr.data.type === RRType.A).map((rr) => (rr.data as ARecordData).address.toString());
        }
        if (outcome === 'final') settled.add(qname);
        this.dnsFailures.noteUnanswered(response);
      }
    }
    if (options.dnsOnly) return [];
    const linkLocal = this.resolveLinkLocalSync(name);
    if (linkLocal.length > 0) this.cacheLinkLocalAnswer(name, linkLocal);
    return linkLocal;
  }

  cachedAnswerRecords(name: string): readonly ResourceRecord[] {
    for (const qname of this.dnsSearchCandidates(name)) {
      const cached = this.dnsCache.lookup(qname, RRType.A);
      if (cached.kind === 'hit') return cached.records;
    }
    return [];
  }

  resolveDnsViaServerSync(name: string, server: string): string[] {
    return this.resolveDnsViaServerWithTtlSync(name, server).map(r => r.ip);
  }

  resolveDnsViaServerWithTtlSync(name: string, server: string): Array<{ ip: string; ttl: number }> {
    return (this.lookupDnsRecordsSync(name, 'A', server) ?? [])
      .filter((rr) => rr.data.type === RRType.A)
      .map((rr) => ({ ip: (rr.data as ARecordData).address.toString(), ttl: rr.ttl }));
  }

  lookupDnsRecordsSync(name: string, qtype: string, server?: string): readonly ResourceRecord[] | null {
    const wanted = rrTypeFromName(qtype);
    if (wanted === null) return null;
    this.dnsFailures.reset();
    const settled = new Set<string>();
    for (const attempt of this.typedDnsAttempts(name, server)) {
      if (settled.has(attempt.qname)) continue;
      if (server === undefined && wanted !== RRType.ANY) {
        const cached = this.dnsCache.lookup(attempt.qname, wanted);
        if (cached.kind === 'hit') return cached.records;
        if (this.knownMissing(attempt.qname, wanted)) {
          settled.add(attempt.qname);
          continue;
        }
      }
      const response = this.queryDnsServerAwaiting(attempt.server, attempt.qname, qtype);
      const answers = response?.answers ?? [];
      const asked = wanted === RRType.ANY ? answers : answers.filter((rr) => rr.data.type === wanted);
      if (asked.length > 0) {
        if (server === undefined) this.dnsCache.storePositive(response!.answers, attempt.qname);
        return wanted === RRType.ANY ? answers : answers.filter((rr) => rr.data.type === wanted || rr.data.type === RRType.CNAME);
      }
      if (server === undefined && wanted !== RRType.ANY && this.absorbDnsResponse(response, attempt.qname, wanted) === 'final') {
        settled.add(attempt.qname);
      }
      this.dnsFailures.noteUnanswered(response);
    }
    return [];
  }

  private typedDnsAttempts(name: string, server?: string): Array<{ server: IPAddress; qname: string }> {
    if (server === undefined) return this.dnsResolutionAttempts(name);
    const resolver = IPAddress.tryParse(server);
    if (!resolver) return [];
    return this.dnsSearchCandidates(name).map((qname) => ({ server: resolver, qname }));
  }

  private dhcpLease(ifName: string) {
    return this.dhcpClient.getState(ifName)?.lease ?? null;
  }

  private effectiveDnsServers(ifName: string): string[] {
    const cfg = this.dnsConfig.get(ifName);
    if (cfg?.mode === 'static') return [...cfg.servers];
    return this.dhcpLease(ifName)?.dnsServers ?? [];
  }

  primaryDnsSuffix(): string {
    return this.dnsSuffix || this.domainMembership?.dnsName || this.getDirectoryStore()?.dnsName || '';
  }

  getConnectionDnsSuffix(ifName: string): string {
    const configured = this.dnsClientSettings.interfaceSettings(this.interfaceGuidOf(ifName)).connectionSuffix;
    if (configured !== '') return configured;
    const cfg = this.dnsConfig.get(ifName);
    const leaseSuffix = cfg?.mode === 'static' ? '' : (this.dhcpLease(ifName)?.domainName ?? '');
    return leaseSuffix || this.primaryDnsSuffix();
  }

  private dnsSearchCandidates(name: string): string[] {
    if (name.includes('.')) return [name];
    return [...this.dnsSearchSuffixes().map((s) => `${name}.${s}`), name];
  }

  private dnsSearchSuffixes(): string[] {
    const settings = this.dnsClientSettings.globalSettings();
    if (settings.suffixSearchList.length > 0) return [...settings.suffixSearchList];
    const suffixes = new Set<string>();
    if (this.primaryDnsSuffix()) {
      suffixes.add(this.primaryDnsSuffix());
      if (settings.useDevolution) {
        for (const parent of devolvedSuffixes(this.primaryDnsSuffix(), settings.devolutionLevel)) suffixes.add(parent);
      }
    }
    for (const [ifName] of this.ports) {
      const suffix = this.getConnectionDnsSuffix(ifName);
      if (suffix) suffixes.add(suffix);
    }
    return [...suffixes];
  }

  private dnsResolutionAttempts(name: string): Array<{ server: IPAddress; qname: string }> {
    const attempts: Array<{ server: IPAddress; qname: string }> = [];
    const rules = this.dnsClientSettings.nrptRules();
    for (const qname of this.dnsSearchCandidates(name)) {
      const seen = new Set<string>();
      const policy = nrptRuleFor(rules, qname);
      for (const [ifName] of this.ports) {
        const servers = policy !== null && policy.nameServers.length > 0 ? policy.nameServers : this.effectiveDnsServers(ifName);
        for (const server of servers) {
          if (seen.has(server)) continue;
          seen.add(server);
          try { attempts.push({ server: new IPAddress(server), qname }); } catch { void 0; }
        }
      }
    }
    return attempts;
  }

  // ─── Terminal ──────────────────────────────────────────────────

  /** CrashOnAuditFail (PRD-Auditpol.md §2.1 P10): once enabled, a full Security log with DoNotOverwrite retention halts every non-administrative command until an admin clears the log or disables the option. */
  private isAuditFailBlocked(): boolean {
    return this.auditPolicy.getOption('CrashOnAuditFail') === true && this.eventLog.isFullAndProtected('Security');
  }

  async executeCommand(command: string, stdin?: string): Promise<string> {
    await this.settleTaskRuns();
    if (stdin !== undefined) this._scenarioStdin = stdin;
    try {
      const output = await this.executeCmdCommand(command);
      await this.settleTaskRuns();
      return output;
    } finally {
      if (stdin !== undefined) this._scenarioStdin = undefined;
    }
  }

  private readonly taskRuns = new Set<Promise<unknown>>();

  async settleTaskRuns(): Promise<void> {
    for (let turn = 0; turn < TASK_SETTLE_TURNS && this.taskRuns.size > 0; turn++) await Promise.resolve();
  }

  private _scenarioStdin: string | undefined;

  setTypedInput(text: string | undefined): void {
    this._scenarioStdin = text;
  }

  private readonly askCommandInput: CommandInput = async (prompt, preceding, secret) => ({
    answer: await this.readCommandInput(prompt, preceding, secret),
    flushed: this._activeShellSession?.inputReader != null,
  });

  private async readCommandInput(prompt: string, preceding?: string, secret = false): Promise<string | null> {
    const reader = this._activeShellSession?.inputReader;
    if (reader) return reader(prompt, preceding, secret);
    return this.takeScenarioInputLine();
  }

  private takeScenarioInputLine(): string | null {
    const remaining = this._scenarioStdin;
    if (remaining === undefined || remaining === '') return null;
    const newline = remaining.indexOf('\n');
    this._scenarioStdin = newline < 0 ? '' : remaining.slice(newline + 1);
    return (newline < 0 ? remaining : remaining.slice(0, newline)).replace(/\r$/, '');
  }

  /**
   * Execute a command in CMD mode.
   * Also used by PowerShellExecutor (via PSDeviceContext) to delegate
   * native commands (ipconfig, ping, cd, etc.) directly to cmd.
   */
  async runProgram(commandLine: string, stdin?: string): Promise<{ output: string; exitCode: number }> {
    const output = await this.executeCmdCommand(commandLine, stdin);
    return { output, exitCode: this.batchInterpreter().getErrorLevel() };
  }

  async executeCmdCommand(trimmed: string, stdin?: string): Promise<string> {
    if (!this.isPoweredOn) return 'Device is powered off';
    const oracle = oracleWantedBy(trimmed);
    if (oracle !== null) await oracle;

    trimmed = trimmed.trim();
    if (!trimmed) return '';

    // Workstation lock (PRD-Winlogon.md §2.1 P2/P3), checked before
    // anything else — mirrors CrashOnAuditFail's gate just below.
    // `unlock <user> <password>` is the one command that still runs
    // while locked. Real Windows shows a graphical lock screen instead
    // of a command prompt at all; this simulator is command-line-only,
    // so a literal `unlock` command is the deliberate, documented
    // substitute for typing into a masked password field — the
    // password does appear in command echo/history as a result, a
    // known and bounded simplification (§2.2 of the PRD).
    const unlockMatch = /^unlock\s+(\S+)\s+(.+)$/i.exec(trimmed);
    if (unlockMatch) {
      const [, unlockUser, unlockPassword] = unlockMatch;
      return this.unlockWorkstation(unlockUser, unlockPassword).message
        || 'The workstation was unlocked successfully.';
    }
    if (this.locked) {
      const banner = this.gpoLogonBanner
        ? `${this.gpoLogonBanner.title}\n\n${this.gpoLogonBanner.text}\n\n`
        : '';
      return `${banner}This computer is locked.\nOnly ${this.lockedBy} or an administrator can unlock this computer.\nType UNLOCK <username> <password> to continue.`;
    }
    if (/^rundll32(?:\.exe)?\s+user32\.dll\s*,\s*LockWorkStation\s*$/i.test(trimmed) || /^lock$/i.test(trimmed)) {
      this.lockWorkstation('user');
      return '';
    }

    if (this.isAuditFailBlocked() && !this.userMgr.isCurrentUserAdmin()) {
      return 'STOP: C0000244 {Audit Failed}\nAn attempt to generate a security audit failed.\nAn administrator must clear the Security event log or disable CrashOnAuditFail to continue.';
    }

    try {
      return await this.batchInterpreter().runLine(trimmed, stdin);
    } catch (error) {
      if (!(error instanceof RemoteVolumeError)) throw error;
      this.commandExitStatus = 1;
      return error.message;
    }
  }

  private batch: BatchInterpreter | null = null;
  private commandExitStatus: number | null = null;
  private runningInScript = false;

  getBatchInterpreter(): BatchInterpreter { return this.batchInterpreter(); }

  private batchInterpreter(): BatchInterpreter {
    if (this.batch === null) {
      this.batch = new BatchInterpreter(createWindowsBatchHost({
        fileSystem: () => this.currentFileSystem(),
        currentDirectory: () => this.cwd,
        enterDirectory: target => enterDirectory(this.buildFileContext(), target),
        directoryStack: () => this.directoryStack(),
        attachNetworkPath: (target, depth) => this.attachNetworkPath(target, depth),
        releaseTemporaryDrives: depth => this.releaseTemporaryDrives(depth),
        captureLocation: () => this.captureLocation(),
        prompt: () => this.commandPrompt(),
        environment: () => this.getEnvVars(),
        setVariable: (name, value) => this.setEnvVar(name, value),
        removeVariable: name => this.removeEnvVar(name),
        runSimple: async (line, stdin, inScript) => {
          this.commandExitStatus = null;
          this.runningInScript = inScript === true;
          const output = await this.executeSimpleCommand(line, stdin);
          this.runningInScript = false;
          return { output, exitCode: this.commandExitStatus };
        },
        timeZone: () => this.identity.timezone,
        nowMs: () => this.simulatedDate().getTime(),
        readInputLine: prompt => this.readCommandInput(prompt),
        inputIsInteractive: () => this._activeShellSession?.inputReader != null,
      }));
    }
    return this.batch;
  }

  programStemOf(token: string): string | null {
    return programStem({
      exists: path => this.fs.resolve(path)?.type === 'file',
      normalize: path => this.fs.normalizePath(path, this.cwd),
      searchDirectories: () => (this.getEnvVars().get('PATH') ?? '').split(';').map(entry => entry.trim()).filter(entry => entry !== ''),
    }, token);
  }

  _oracleBootstrap: ((args: string[], stdin?: string) => SqlPlusRun | null) | null = null;
  _oracleTnsping: ((args: string[]) => NetUtilityRun) | null = null;

  installOracleInstantClient(directory = 'C:\\oracle\\instantclient_19_23', options: { administrator?: boolean } = {}): void {
    this.fs.mkdirp(directory);
    const programs = options.administrator === true ? ['sqlplus.exe', 'tnsping.exe', 'orapki.exe'] : ['sqlplus.exe', 'tnsping.exe'];
    for (const program of programs) this.fs.createFile(`${directory}\\${program}`, 'MZ');
    const path = this.getEnvVars().get('PATH') ?? '';
    if (!path.split(';').some((entry) => entry.trim().toLowerCase() === directory.toLowerCase())) this.setEnvVar('PATH', `${path};${directory}`);
  }

  readOracleClientPath(path: string): string | null {
    const read = this.fs.readFile(this.fs.normalizePath(path.replace(/\//g, '\\'), this.cwd));
    return read.ok ? read.content ?? null : null;
  }

  writeOracleClientPath(path: string, content: string): boolean {
    return this.fs.createFile(this.fs.normalizePath(path.replace(/\//g, '\\'), this.cwd), content).ok;
  }

  oracleClientFile(name: string): { readonly path: string; readonly content: string } | null {
    const explicit = this.getEnvVars().get('TNS_ADMIN');
    const directories = explicit !== undefined && explicit !== ''
      ? [explicit]
      : (this.getEnvVars().get('PATH') ?? '').split(';').map((entry) => entry.trim()).filter((entry) => entry !== '').map((entry) => `${entry.replace(/\\$/, '')}\\network\\admin`);
    for (const directory of directories) {
      const path = `${directory}\\${name}`;
      const content = this.readOracleClientPath(path);
      if (content !== null) return { path, content };
    }
    return null;
  }

  private runOrapkiProgram(args: string[]): string {
    if (!this.oracleClientProgramPresent('orapki')) return `'orapki' is not recognized as an internal or external command,\noperable program or batch file.`;
    const windowsPath = (path: string): string => this.fs.normalizePath(path.replace(/\//g, '\\'), this.cwd);
    const result = runOrapki(args, {
      read: (path) => this.readOracleClientPath(path),
      write: (path, content) => this.fs.createFile(windowsPath(path), content).ok,
      makeDirectory: (path) => { this.fs.mkdirp(windowsPath(path)); return true; },
      remove: (path) => { this.fs.deleteFile(windowsPath(path)); },
      nowMs: () => simulationNowMs(),
    });
    return result.output;
  }

  oracleClientProgramPresent(name: string): boolean {
    const directories = (this.getEnvVars().get('PATH') ?? '').split(';').map((entry) => entry.trim()).filter((entry) => entry !== '');
    return directories.some((directory) => this.fs.resolve(`${directory.replace(/\\$/, '')}\\${name}.exe`)?.type === 'file');
  }

  private runOracleClient(program: 'sqlplus' | 'tnsping', args: string[], stdin?: string): string {
    if (!this.oracleClientProgramPresent(program)) return `'${program}' is not recognized as an internal or external command,\noperable program or batch file.`;
    if (program === 'tnsping') {
      const ping = this._oracleTnsping?.(args) ?? { output: '', exitCode: 1 };
      this.commandExitStatus = ping.exitCode;
      return ping.output.replace(/\n$/, '');
    }
    const run = this._oracleBootstrap?.(args, stdin) ?? null;
    if (run !== null) {
      this.commandExitStatus = run.exitCode;
      return run.output;
    }
    return 'SQL*Plus: Release 19.0.0.0.0 - Production\n\nERROR:\nORA-12162: TNS:net service name is incorrectly specified\n\nSP2-0157: unable to CONNECT to ORACLE after 3 attempts, exiting SQL*Plus';
  }

  private async executeSimpleCommand(trimmed: string, stdin?: string): Promise<string> {
    const expanded = this.doskey.expand(trimmed);
    if (expanded !== trimmed) return this.executeCmdCommand(expanded);
    const parts = this.parseCommandLine(expanded);
    if (parts.length === 0) return '';

    const stem = this.programStemOf(parts[0]);
    const cmd = stem ?? parts[0].toLowerCase();
    if (stem === 'openconnect') return this.runOpenConnectProgram(parts.slice(1), stdin ?? this._scenarioStdin);
    return this.asObservedProgram(cmd, parts.slice(1), expanded, () => this.executeResolvedCommand(expanded, parts, stem, cmd, stdin));
  }

  private async executeResolvedCommand(expanded: string, parts: string[], stem: string | null, cmd: string, stdin?: string): Promise<string> {
    let args = parts.slice(1);

    if (stem === 'mpcmdrun') return this.runMpCmdRun(args);

    // Bare drive letter (e.g. "D:" or "D:\\path") — change current drive
    // and restore the per-drive last cwd. Real cmd.exe: typing `D:` at the
    // prompt does not run an external command, it switches to drive D and
    // its remembered cwd (terminal_gap.md §6.3).
    const driveOnly = /^([a-zA-Z]):$/.exec(parts[0]);
    const drivePath = /^([a-zA-Z]):[\\/](.*)$/.exec(parts[0]);
    if (stem === null && (driveOnly || drivePath) && args.length === 0) {
      const letter = (driveOnly ? driveOnly[1] : drivePath![1]).toUpperCase();
      return this.switchActiveDrive(letter, drivePath ? parts[0] : null);
    }

    if (credentialWithoutComputer(cmd, args)) {
      this.commandExitStatus = 1;
      return invalidSyntax(cmd);
    }
    const takesOwnership = cmd === 'takeown' || cmd === 'takeown.exe';
    if (REMOTE_CAPABLE_COMMANDS.has(cmd) || takesOwnership) {
      const remote = takesOwnership ? remoteTakeown(args) : extractRemoteTarget(args);
      if (remote !== null) {
        const local = ['localhost', '127.0.0.1', this.hostname.toLowerCase(), ...[...this.ports.values()].map((port) => port.getIPAddress()?.toString())].includes(remote.host.toLowerCase());
        if (!local) return this.runRemoteTool(cmd, remote);
        args = [...remote.rest];
      }
    }

    // File commands (use file context)
    const fileCtx = this.buildFileContext();
    switch (cmd) {
      case 'cd':
      case 'chdir':   return cmdCd(fileCtx, args);
      case 'dir':     return cmdDir(fileCtx, args);
      case 'mkdir':
      case 'md':      return cmdMkdir(fileCtx, args);
      case 'rmdir':
      case 'rd':      return cmdRmdir(fileCtx, args);
      case 'type':    return cmdType(fileCtx, args);
      case 'copy':    return cmdCopy(fileCtx, args);
      case 'move':    return cmdMove(fileCtx, args);
      case 'ren':
      case 'rename':  return cmdRen(fileCtx, args);
      case 'del':
      case 'erase':   return cmdDel(fileCtx, args);
      case 'tree':    return cmdTree(fileCtx, args);
      case 'tasklist': return this.cmdTasklist(args);
      case 'taskkill': return this.cmdTaskkillLocal(args);
      case 'sc':
      case 'sc.exe': return cmdSc(
        { serviceManager: this.svcMgr, processManager: this.procMgr, isAdmin: this.userMgr.isCurrentUserAdmin(), currentUser: this.userMgr.currentUser }, args);
      case 'secedit':
      case 'secedit.exe': return this.runSecedit(args, fileCtx.fs, fileCtx.cwd);
      case 'manage-bde':
      case 'manage-bde.exe': return this.runManageBde(args);
      case 'auditpol':
      case 'auditpol.exe': return cmdAuditpol(this.auditPolicy, args, this.userMgr.isCurrentUserAdmin(), {
        resolvePath: (p) => fileCtx.fs.normalizePath(p, fileCtx.cwd),
        readFile: (p) => { const r = fileCtx.fs.readFile(p); return r.ok ? (r.content ?? '') : null; },
        writeFile: (p, c) => fileCtx.fs.createFile(p, c).ok,
      }, fileCtx.hostname);
      case 'winrm':   return this.runWinrm(args);
      case 'netstat': return runNetstat(this.netstatMachine(), args);
      case 'attrib':  return cmdAttrib(fileCtx, args);
      case 'find':    return cmdFind(fileCtx, args, stdin);
      case 'findstr': return cmdFindstr(fileCtx, args, stdin);
      case 'where':   return cmdWhere(fileCtx, args);
      case 'more':    return cmdMore(fileCtx, args, stdin);
      case 'fc':      return cmdFc(fileCtx, args);
      case 'comp':    return cmdComp(fileCtx, args);
      case 'xcopy':   return cmdXcopy(fileCtx, args);
      case 'robocopy':
      case 'robocopy.exe': return cmdRobocopy(fileCtx, args);
      case 'sort':    return cmdSort(fileCtx, args, stdin);
      case 'cls':     return '';
      case 'doskey':  return this.cmdDoskey(args);
      case 'powershell':
      case 'powershell.exe':
      case 'pwsh':
      case 'pwsh.exe': {
        const processPolicy = powerShellProcessPolicy(args);
        if ('error' in processPolicy) return processPolicy.error;
        return this.inChildProcess(() => this.withProcessExecutionPolicy(processPolicy.policy,
          () => this.launchPowerShell(args, splitCmdArgs(expanded, true).slice(1))), expanded);
      }
      case 'ver':     return `\n${this.windowsVersionLine()}`;
      case 'hostname': return this.hostname;
      case 'systeminfo': return this.cmdSysteminfoChecked(args);
      case 'whoami':  return cmdWhoami({ hostname: this.hostname, logonDomain: this.getEnvVars().get('USERDOMAIN'), userManager: this.userMgr, domainSession: this.domainSession, token: () => this.currentAccessToken() }, args);
      case 'icacls':  return cmdIcacls({
        fs: this.fs, cwd: this.cwd, userManager: this.userMgr, principal: this.currentPrincipal(),
        sids: this.sidLookup(), mayRelabelAbove: this.holdsPrivilege('SeRelabelPrivilege'),
        mayAssignOwner: (path, owner) => this.mayAssignOwner(path, owner),
        descriptorChanged: (path, previous) => this.announceDescriptorChange(path, previous),
      }, args);
      case 'takeown':
      case 'takeown.exe': return cmdTakeown(this.takeownContext(fileCtx), args);
      case 'vssadmin':
      case 'vssadmin.exe': return cmdVssadmin(fileCtx, this.shadowCopyMachine(), args);
      case 'wbadmin':
      case 'wbadmin.exe':
        if (this.hasImageBackup()) return cmdWbadmin(fileCtx, this.imageBackupMachine(), args);
        break;
      case 'runas':   return this.cmdRunas(args);
      case 'vol':     return this.cmdVol(args);
      case 'chcp':    return this.cmdChcp(args);
      case 'date':    return this.cmdDate(args);
      case 'time':    return this.cmdTime(args);
      case 'start':   return this.cmdStart(args);
      case 'prompt':  return this.cmdPrompt(expanded);
      case 'setx':    return this.cmdSetx(args);
      case 'schtasks': return this.cmdSchtasksPrompting(args);
      case 'shutdown':
      case 'shutdown.exe': return this.runShutdown(args);
      case 'print':    return cmdPrint(this.buildNetContext(), args);
      case 'lpr':      return cmdLpr({ hostname: this.getHostname(), owner: this.userMgr.currentUser, fs: this.getFileSystem(), tcpStack: this.getTcpStack() }, args);
      case 'slmgr':
      case 'slmgr.vbs':
        return cmdSlmgr({
          productName: this.getDeviceType() === 'windows-server' ? WINDOWS_SERVER_PRODUCT_IDENTITY.productName : WINDOWS_CLIENT_PRODUCT_IDENTITY.productName,
          licensing: this.licensing,
        }, args);
      case 'nbtstat': return this.cmdNbtstat(args);
      case 'w32tm':   return this.cmdW32tm(args);
      case 'tzutil': {
        const result = cmdTzutil({
          timezone: () => this.identity.timezone,
          setTimezone: (iana) => this.identity.setTimezone(iana),
          nowMs: () => this.simulatedDate().getTime(),
        }, args);
        this.commandExitStatus = result.exitCode;
        return result.output;
      }
      case 'eventcreate': return this.runEventcreate(args);
      case 'wmic':    return this.cmdWmic(args);
      case 'fsutil':  return cmdFsutil(this.buildSystemContext(), args);
      case 'reg':     return this.cmdReg(args);
      case 'assoc':
      case 'ftype': {
        const host = { registry: this.registry, mayAccess: this.mayAccessRegistryKey };
        const text = splitCmdArgs(expanded, true).slice(1).join(' ');
        const result = cmd === 'assoc' ? cmdAssoc(host, text) : cmdFtype(host, text);
        this.commandExitStatus = result.exitCode;
        return result.output;
      }
      case 'nltest':  return cmdNltest({
        domainMembership: this.servedDomainMembership(),
        probeDc: (address) => this.probeTcpReachable(address, 389),
        discoverDc: (address, dnsName) => discoverDc(this.getTcpStack(), address, dnsName),
        locateDc: () => this.locateDomainControllerBySite(),
        listDomainControllers: () => this.listDomainControllersForNltest(),
      }, args);
      case 'dcdiag': {
        const store = this.getDirectoryStore();
        return cmdDcdiag({
          hostname: this.hostname,
          dnsName: store?.dnsName ?? '',
          isDc: store !== null,
          servicesRunning: {
            ntds: this.svcMgr.getService('NTDS')?.state === 'Running',
            netlogon: this.svcMgr.getService('Netlogon')?.state === 'Running',
            kdc: this.svcMgr.getService('Kdc')?.state === 'Running',
          },
          sysvolShareExists: this.smbShares.get('SYSVOL') !== undefined,
          replicationHealthy: this.getReplicationSignals().log.get().every(e => e.ok),
        });
      }
      case 'repadmin': {
        const store = this.getDirectoryStore();
        if (!store) return "'repadmin' requires this computer to be a domain controller.";
        const ctx: RepadminContext = {
          hostname: this.hostname,
          fqdn: `${this.hostname}.${store.dnsName}`,
          store,
          timezone: this.identity.timezone,
          options: this.ntdsOptions,
          statusOf: (name, objectDn) => this.replicationStatusOf(store, name, objectDn),
          addressOf: (name) => this.controllerAddressNamed(store, name),
          pullFrom: (ip) => this.replicateFrom(ip),
          triggerPull: (destinationIp, sourceIp) => triggerRemotePull(this.getTcpStack(), destinationIp, sourceIp),
          setOption: (opt, enabled) => this.setNtdsOption(store, opt, enabled),
          setRemoteOption: (targetIp, opt, enabled) => setRemoteOption(this.getTcpStack(), targetIp, opt, enabled),
        };
        return cmdRepadmin(ctx, args);
      }
      case 'klist':   return cmdKlist({ ticketCache: this.kerberosTicketCache });
      case 'netdom':  return this.cmdNetdom(args);
      case 'wecutil': return this.cmdWecutil(args);
      case 'dnscmd':  return cmdDnscmd({ dns: this.getDnsServerRole() }, args);
      case 'certreq': return cmdCertreq(this.certificateRequestContext(), args);
      case 'certutil': return cmdCertutil({ ...this.certificateRequestContext(), trust: cert => this.trustOnce(cert) }, args);
      case 'query': {
        const kind = (args[0] ?? '').toLowerCase();
        if (kind === 'session') return this.rdpCommand(ctx => cmdQuerySession(ctx));
        if (kind === 'user') return this.rdpCommand(ctx => cmdQueryUser(ctx, args.slice(1)));
        return `'${args[0] ?? ''}' is not a recognized query type.`;
      }
      case 'qwinsta': return this.rdpCommand(ctx => cmdQuerySession(ctx));
      case 'quser': return this.rdpCommand(ctx => cmdQueryUser(ctx, args));
      case 'logoff':
      case 'rwinsta': return this.rdpCommand(ctx => cmdLogoff(ctx, args));
      case 'tsdiscon': return this.rdpCommand(ctx => cmdTsdiscon(ctx, args));
      case 'gpupdate': return this.cmdGpupdate(args);
      case 'gpresult': return this.cmdGpresult(args);
      case 'dsregcmd': {
        const whfb = this.registry.getItemPropertyValues('HKLM\\SOFTWARE\\Policies\\Microsoft\\PassportForWork');
        const helloEnabledByPolicy = Number(whfb?.['Enabled'] ?? 0) === 1;
        return cmdDsregcmd({
          domainJoined: this.domainMembership !== null,
          domainNetbiosName: this.domainMembership?.netbiosName ?? null,
          domainDnsName: this.domainMembership?.dnsName ?? null,
          hostname: this.getHostname(),
          currentUser: this.userMgr.currentUser,
          helloEnabledByPolicy,
        }, args);
      }
      case 'iisreset': {
        const iis = this.getIisRole();
        if (!iis) return "'iisreset' is not recognized as an internal or external command,\noperable program or batch file.";
        iis.iisreset();
        return `Attempting stop...\nInternet services successfully stopped\nAttempting start...\nInternet services successfully restarted`;
      }
    }

    // net user / net localgroup / net start / net stop / net help
    if (cmd === 'net') {
      if (args.length === 0) {
        return 'The syntax of this command is:\n\nNET\n    [ ACCOUNTS | COMPUTER | CONFIG | CONTINUE | FILE | GROUP | HELP |\n      HELPMSG | LOCALGROUP | PAUSE | SESSION | SHARE | START |\n      STATISTICS | STOP | TIME | USE | USER | VIEW ]';
      }
      const subCmd = args[0].toLowerCase();
      const subArgs = args.slice(1);
      const netCtx2 = this.netUserContext();
      if (subCmd === 'user') return cmdNetUser(netCtx2, subArgs);
      if (subCmd === 'localgroup') return cmdNetLocalgroup(netCtx2, subArgs);
      if (subCmd === 'group') return cmdNetGroup(netCtx2, subArgs);
      if (subCmd === 'helpmsg') return cmdNetHelpmsg(subArgs);
      const netSvcCtx = { serviceManager: this.svcMgr, isAdmin: this.userMgr.isCurrentUserAdmin() };
      if (subCmd === 'start') return cmdNetStart(netSvcCtx, subArgs);
      if (subCmd === 'stop') return cmdNetStop(netSvcCtx, subArgs);
      if (subCmd === 'use') return cmdNetUse(this.buildNetContext(), subArgs);
      if (subCmd === 'share') return cmdNetShare(this.buildNetContext(), subArgs);
      if (subCmd === 'session') return this.cmdNetSession(subArgs);
      if (subCmd === 'view') return cmdNetView(this.buildNetContext(), subArgs);
      if (subCmd === 'accounts') {
        if (subArgs.length === 0) return this.accountsPolicy.render();
        for (const a of subArgs) {
          const m = /^\/([a-z]+):(.+)$/i.exec(a);
          if (m) {
            const err = this.accountsPolicy.apply(m[1], m[2]);
            if (err) return err;
          }
        }
        return 'The command completed successfully.';
      }
      if (subCmd === 'help' || subCmd === '/?' || subCmd === '-?') {
        const topic = (subArgs[0] ?? '').toLowerCase();
        if (!topic) {
          return 'The following commands are available:\n\nNET ACCOUNTS         NET HELPMSG       NET STATISTICS\nNET COMPUTER         NET LOCALGROUP    NET STOP\nNET CONFIG           NET PAUSE         NET TIME\nNET CONTINUE         NET SESSION       NET USE\nNET FILE             NET SHARE         NET USER\nNET GROUP            NET START         NET VIEW\nNET HELP             NET HELPMSG       NET HELP SERVICES';
        }
        return `The syntax of this command is:\n\nNET ${topic.toUpperCase()} [...]`;
      }
      return `The syntax of this command is:\n\nNET ${subCmd.toUpperCase()} [...]`;
    }

    // Network commands (use network context)
    const netCtx = this.buildNetContext();
    switch (cmd) {
      case 'help':     return cmdHelp(args);
      case 'ipconfig': return cmdIpconfig(netCtx, args);
      case 'netsh':    return cmdNetsh(netCtx, args);
      case 'ping': {
        const output = await cmdPing(netCtx, args);
        this.commandExitStatus = pingExitCode(output);
        return output;
      }
      case 'arp':      return cmdArp(netCtx, args);
      case 'getmac':   return cmdGetmac(netCtx, args);
      case 'tracert':
      case 'traceroute': return cmdTracert(netCtx, args);
      case 'route':    return cmdRoute(netCtx, args);
      case 'wevtutil': return cmdWevtutil(netCtx, args);
      case 'nslookup': return this.cmdNslookup(args);
      case 'curl':
      case 'curl.exe': return this.cmdCurl(args);
      case 'nmap':
      case 'nmap.exe': return this.cmdNmap(args);
      case 'ssh':      return this.cmdSsh(args, stdin);
      case 'sshd':     return Promise.resolve(this.cmdSshd(args));
      case 'ssh-agent':
        return this.runSshAgentTool(args);
      case 'ssh-add':
        return runSshAddCommand(args, this.agentHost((this._scenarioStdin ?? '').split('\n'))).then((outcome) => {
          this.commandExitStatus = outcome.exitCode;
          return outcome.output;
        });
      case 'ssh-keygen':
      case 'ssh-keyscan':
        return Promise.resolve(this.runOpenSshTool(cmd, args, stdin ?? this._scenarioStdin));
      case 'pathping': return this.runPathpingCommand(args);
      case 'sftp':     return this.cmdSftp(args);
      case 'scp':      return this.cmdScp(args);
      case 'telnet':   return this.cmdTelnet(args);
      case 'rasdial':  return runRasdial({
        phonebook: this.vpnPhonebook,
        phonebookScopes: () => this.phonebookScopes(),
        resolveServer: (name) => this.resolveHostname(name),
        dialer: () => this.rasDialer(),
      }, args);
      case 'orapki':   return this.runOrapkiProgram(args);
      case 'sqlplus':
      case 'tnsping':  return this.runOracleClient(cmd, args, stdin ?? this._scenarioStdin);
      default:
        return `'${parts[0]}' is not recognized as an internal or external command,\noperable program or batch file.`;
    }
  }

  // ─── Command Parsing ──────────────────────────────────────────────

  private parseCommandLine(line: string): string[] {
    return separateCommandWord(splitCmdArgs(line));
  }

  // ─── Tab Completion ──────────────────────────────────────────────

  private static readonly CMD_FLAGS: Readonly<Record<string, readonly string[]>> = {
    ping: ['-4', '-6', '-a', '-l', '-n', '-t', '-w'],
    ipconfig: ['/all', '/displaydns', '/flushdns', '/registerdns', '/release', '/renew'],
    netstat: ['-a', '-b', '-e', '-n', '-o', '-p', '-r', '-s'],
    tracert: ['-4', '-6', '-d', '-h', '-w'],
    arp: ['-a', '-d', '-g', '-s'],
    route: ['-4', '-6', '-p'],
    getmac: ['/fo', '/nh', '/s', '/v'],
    dir: ['/a', '/b', '/o', '/p', '/q', '/s', '/w'],
    del: ['/a', '/f', '/p', '/q', '/s'],
    erase: ['/a', '/f', '/p', '/q', '/s'],
    copy: ['/v', '/y', '/z'],
    rmdir: ['/q', '/s'],
    rd: ['/q', '/s'],
    tasklist: ['/fi', '/fo', '/m', '/svc', '/v'],
    systeminfo: ['/fo', '/s', '/u'],
    tree: ['/a', '/f'],
    wevtutil: [],
  };

  getCompletions(partial: string): string[] {
    const { done, typing } = scanWords(partial.trimStart(), CMD_COMPLETION_WORDS);
    const commandWord = (done[0] ?? '').toLowerCase();

    if (done.length === 0 && !pathLooksLikeAPath(typing)) {
      const prefix = typing.toLowerCase();
      const commands = [
        'help', 'ipconfig', 'netsh', 'ping', 'arp', 'getmac', 'tracert', 'route',
        'nslookup', 'wevtutil', 'hostname', 'ver', 'cls', 'systeminfo', 'tasklist',
        'netstat', 'dir', 'cd', 'mkdir', 'md', 'rmdir', 'rd', 'type',
        'copy', 'move', 'ren', 'rename', 'del', 'erase', 'echo', 'set',
        'tree', 'powershell', 'exit',
      ];
      return commands.filter(c => c.startsWith(prefix)).sort();
    }

    if (typing.startsWith('/') || typing.startsWith('-')) {
      const flags = WindowsPC.CMD_FLAGS[commandWord];
      if (flags) {
        return flags.filter(f => f.toLowerCase().startsWith(typing.toLowerCase()));
      }
    }

    return completeWindowsPath(this.fs, {
      token: typing,
      cwd: this.cwd,
      home: this.env.get('USERPROFILE') ?? null,
      directoriesOnly: WindowsPC.CMD_DIRECTORY_COMMANDS.has(commandWord),
      style: 'cmd',
    });
  }

  private static readonly CMD_DIRECTORY_COMMANDS: ReadonlySet<string> = new Set(['cd', 'chdir', 'pushd', 'rd', 'rmdir']);

  // ─── Build Contexts ──────────────────────────────────────────────

  private holdsPrivilege(privilege: string): boolean {
    return this.currentAccessToken()?.privileges.some((held) => held.definition.name === privilege) ?? false;
  }

  private backupFileSystem(): WindowsFileSystem | null {
    if (!this.holdsPrivilege('SeBackupPrivilege') || !this.holdsPrivilege('SeRestorePrivilege')) return null;
    return guardedFileSystem(this.fs, { ...this.currentPrincipal(), backupIntent: true });
  }

  private mayTakeOwnership(path: string, processName: string): boolean {
    return this.exercisePrivilege({ privilege: 'SeTakeOwnershipPrivilege', server: 'Security', processName })
      || !accessDenied(this.fs, path, this.currentPrincipal(), 'take-ownership');
  }

  private mayAssignOwner(path: string, owner: string): 'yes' | 'access-denied' | 'not-assignable' {
    if (this.holdsPrivilege('SeRestorePrivilege')) return 'yes';
    if (!this.mayTakeOwnership(path, 'C:\\Windows\\System32\\icacls.exe')) return 'access-denied';
    const who = this.currentPrincipal();
    const assignable = [who.name, ...(who.administrator ? [ADMINISTRATORS_OWNER] : [])];
    return assignable.some((name) => this.fs.sameAccount(name, owner)) ? 'yes' : 'not-assignable';
  }

  private takeownContext(files: WinFileCommandContext): TakeownContext {
    const principal = this.currentPrincipal();
    return {
      fs: this.fs, cwd: this.cwd, ask: files.ask, setExitCode: files.setExitCode, administrator: principal.administrator,
      account: this.userMgr.qualifiedAccountName(principal.name) ?? principal.name,
      sharedDirectory: (share) => this.smbShares.get(share)?.path ?? null,
      mayTakeOwnership: (path) => this.mayTakeOwnership(path, 'C:\\Windows\\System32\\takeown.exe'),
      mayList: (path) => !accessDenied(this.fs, path, principal, 'read'),
      descriptorChanged: (path, previous) => this.announceDescriptorChange(path, previous),
    };
  }

  private buildFileContext(): WinFileCommandContext {
    return {
      fs: this.currentFileSystem(),
      cwd: this.cwd,
      hostname: this.hostname,
      env: this.getEnvVars(),
      setExitCode: (code: number) => { this.commandExitStatus = code; },
      inScript: this.runningInScript,
      timezone: this.identity.timezone,
      ask: this.askCommandInput,
      mayList: (path) => !this.currentAccessDenied(path, 'read'),
      openForBackup: () => this.backupFileSystem(),
      setEnv: (name: string, value: string) => this.setEnvVar(name, value),
      setCwd: (path: string) => this.changeCurrentDirectory(path),
      driveDirectory: (letter: string) => this.driveDirectory(letter),
      setDriveDirectory: (letter: string, path: string) => this.rememberDriveDirectory(letter, path),
    };
  }

  private driveMemory(): Map<string, string> {
    return this._activeShellSession?.driveCwd ?? this.deviceDriveDirectories;
  }

  driveDirectory(letter: string): string {
    const remembered = directoryOfDrive(letter, this.cwd, this.driveMemory());
    return this.fs.isDirectory(remembered) ? remembered : `${letter}:\\`;
  }

  private rememberDriveDirectory(letter: string, path: string): void {
    if (driveLetterOf(this.cwd) === letter) this.changeCurrentDirectory(path);
    else this.driveMemory().set(letter, path);
  }

  private changeCurrentDirectory(path: string): void {
    const memory = this.driveMemory();
    const left = driveLetterOf(this.cwd);
    const entered = driveLetterOf(path);
    if (left !== null && entered !== null && left !== entered) memory.set(left, this.cwd);
    if (entered !== null) memory.set(entered, path);
    this.cwd = path;
  }

  commandPrompt(session: WindowsShellSession | null = null): string {
    const timezone = this.identity.timezone;
    const nowMs = this.simulatedDate().getTime();
    const idle = session !== null && session !== this._activeShellSession ? session : null;
    return renderPrompt((idle?.env ?? this.getEnvVars()).get('PROMPT') ?? DEFAULT_PROMPT, {
      directory: idle?.cwd ?? this.cwd,
      stackDepth: (idle?.directoryStack ?? this.directoryStack()).length,
      date: WinSys.cmdDate([], timezone, nowMs),
      time: WinSys.clockTimeWithCentiseconds(timezone, nowMs),
      version: this.windowsVersionLine(),
      remoteName: '',
    });
  }

  private cmdPrompt(line: string): string {
    const text = line.trim().replace(/^prompt\b[\s=,;]*/i, '');
    if (text === '/?') return PROMPT_HELP;
    this.setEnvVar('PROMPT', text === '' ? DEFAULT_PROMPT : text);
    return '';
  }

  private async withProcessExecutionPolicy<T>(policy: ExecutionPolicy | null, run: () => Promise<T>): Promise<T> {
    if (policy === null) return run();
    const interpreter = this.getPowerShellInterpreter();
    const inherited = interpreter.getVariable(PROCESS_POLICY_VARIABLE);
    interpreter.setVariable(PROCESS_POLICY_VARIABLE, policy);
    try {
      return await run();
    } finally {
      interpreter.setVariable(PROCESS_POLICY_VARIABLE, inherited ?? '');
    }
  }

  private async inChildProcess<T>(run: () => T | Promise<T>, commandLine?: string): Promise<T> {
    const restoreLocation = this.captureLocation();
    const interpreter = this.getPowerShellInterpreter();
    const inheritedPid = interpreter.getVariable('PID');
    const child = this.spawnConsolePowerShell(commandLine);
    interpreter.setVariable('PID', child);
    try {
      return await run();
    } finally {
      interpreter.setVariable('PID', inheritedPid ?? POWERSHELL_PROCESS_ID);
      this.procMgr.killProcess(child, true, true);
      restoreLocation();
    }
  }

  private directoryStack(): string[] {
    return this._activeShellSession?.directoryStack ?? this.deviceDirectoryStack;
  }

  private captureLocation(): () => void {
    const cwd = this.cwd;
    const memory = this.driveMemory();
    const remembered = [...memory];
    const stack = this.directoryStack();
    const stacked = [...stack];
    return () => {
      this.cwd = cwd;
      memory.clear();
      for (const [letter, directory] of remembered) memory.set(letter, directory);
      stack.splice(0, stack.length, ...stacked);
    };
  }

  private directoriesInUse(): string[] {
    const sessions = [...this.shellSessions.values()].filter(session => !session.disposed);
    const held = sessions.filter(session => session !== this._activeShellSession).map(session => session.cwd);
    if (this._activeShellSession !== null || sessions.length === 0) held.push(this.cwd);
    return held;
  }

  private switchActiveDrive(letter: string, fullPath: string | null): string {
    return enterDirectory(this.buildFileContext(), fullPath ?? `${letter}:`) ?? '';
  }

  tracertHost(): TracertHost {
    return tracertHostOf(this.buildNetContext());
  }

  private netstatMachine(): NetstatMachine {
    return {
      computerName: this.hostname,
      primaryDnsSuffix: this.primaryDnsSuffix(),
      elevated: this.userMgr.isCurrentUserAdmin(),
      sockets: () => this.socketTable.getAll(),
      processImage: (pid) => this.procMgr.getProcess(pid)?.name ?? null,
      servicesFile: () => {
        const file = this.fs.readFile(WindowsPC.SERVICES_FILE);
        return file.ok ? file.content ?? '' : null;
      },
      isOwnAddress: (address) => {
        if (address.includes(':')) {
          const parsed = IPv6Address.tryParse(address);
          return parsed !== null && (parsed.isUnspecified() || this.isLocalAddress6(parsed));
        }
        const parsed = IPAddress.tryParse(address);
        return parsed !== null && (parsed.isUnspecified() || this.isLocalAddress(parsed));
      },
      zoneOf: (address) => {
        const bare = address.replace(/%.*$/, '').toLowerCase();
        if (!bare.startsWith('fe80:')) return null;
        const position = [...this.ports.values()].findIndex((port) =>
          port.getLinkLocalIPv6()?.toString().replace(/%.*$/, '').toLowerCase() === bare);
        return position === -1 ? null : adapterIfIndex(position);
      },
      resolveAddress: (address) => this.resolveAddressNameAsync(address),
      linkCounters: () => {
        const totals = { bytesIn: 0, bytesOut: 0, framesIn: 0, framesOut: 0 };
        for (const port of this.ports.values()) {
          const counters = port.getCounters?.();
          totals.bytesIn += counters?.bytesIn ?? 0;
          totals.bytesOut += counters?.bytesOut ?? 0;
          totals.framesIn += counters?.framesIn ?? 0;
          totals.framesOut += counters?.framesOut ?? 0;
        }
        return totals;
      },
      routePrint: () => showRoutePrint(this.buildNetContext()),
      protocolStatistics: (only) => netstatStatistics(snmpSnapshot(this.getProtocolCounters()), only),
    };
  }

  private buildNetContext(): WinCommandContext {
    // The gateway is read through a getter, not snapshotted: `ipconfig
    // /renew` obtains the lease and then re-displays the adapter within the
    // same context, so a value captured at dispatch time would always show
    // the addressing the command has just replaced.
    const host = this;
    return {
      hostname: this.hostname,
      ports: this.ports,
      siteCertificates: () => httpCertificateBindings(this.getIisRole()),
      adapterIdentityOf: (portName: string) => this.adapterIdentityOf(portName),
      protocolCounters: () => this.getProtocolCounters(),
      get defaultGateway() { return host.defaultGateway?.toString() || null; },
      get defaultGateway6() { return host.getDefaultGateway6()?.toString() || null; },
      arpTable: this.arpTable,
      getNeighborCache: () => this.getNeighborCache(),

      configureInterface: (ifName: string, ip: IPAddress, mask: SubnetMask) =>
        this.configureInterface(ifName, ip, mask),
      setDefaultGateway: (gw: IPAddress) => this.setDefaultGateway(gw),
      clearDefaultGateway: () => this.clearDefaultGateway(),
      addStaticRoute: (network: IPAddress, mask: SubnetMask, nextHop: IPAddress, metric: number) =>
        this.addStaticRoute(network, mask, nextHop, metric),
      removeRoute: (dest: IPAddress, mask: SubnetMask, filter?: RouteRemovalFilter) => this.removeEveryRoute(dest, mask, filter),
      getRoutingTable: () => this.getRoutingTable() as RouteEntry[],
      getIPv6RoutingTable: () => this.getIPv6RoutingTable(),
      configureIPv6Interface: (ifName, address, prefixLength) =>
        this.configureIPv6Interface(ifName, address, prefixLength),
      removeIPv6Interface: (ifName, address) => this.removeIPv6Interface(ifName, address),
      addIPv6StaticRoute: (prefix, prefixLength, nextHop, iface, metric) =>
        this.addIPv6StaticRoute(prefix, prefixLength, nextHop, iface, metric),
      removeIPv6StaticRoute: (prefix, prefixLength, nextHop) =>
        this.removeIPv6StaticRoute(prefix, prefixLength, nextHop),

      isDHCPConfigured: (ifName: string) => this.isDHCPConfigured(ifName),
      getDHCPState: (ifName: string) => this.dhcpClient.getState(ifName),
      timezone: this.identity.timezone,
      releaseLease: (ifName: string) => this.dhcpClient.releaseLease(ifName),
      requestLease: (ifName: string, opts: any) => this.dhcpClient.requestLease(ifName, opts),
      renewLease: (ifName: string) => this.dhcpClient.renewLease(ifName),
      autoDiscoverDHCPServers: () => this.autoDiscoverDHCPServers(),

      addDHCPEvent: (type: string, message: string) => this.addDHCPEvent(type, message),
      syncDHCPEvents: () => this.syncDHCPEvents(),
      getDHCPEventLog: () => this.dhcpEventLog,

      resolvePingEgress: (target: IPAddress) => {
        const route = this.resolveRoute(target);
        if (!route) return null;
        // On-link means the next hop is the destination itself: the ARP
        // that follows is for the target, and its failure is the target's
        // silence rather than a broken path.
        return { port: route.port, onLink: route.nextHopIP.toString() === target.toString() };
      },
      executePingSequence: (target: IPAddress, count: number, timeout?: number, ttl?: number,
        opts?: { dataSize?: number; df?: boolean; pauseAfterErrorReplyMs?: number }) =>
        this.executePingSequence(target, count, timeout, ttl, opts),
      executeTraceroute: (
        target: IPAddress, maxHops?: number, timeoutMs?: number,
        hooks?: { onHop?: (hop: TracerouteHop) => void; shouldStop?: () => boolean; compressedWaitMs?: number; probesInSequence?: boolean },
      ) => this.executeTraceroute(
        target, maxHops, timeoutMs ?? 500, 3, 1,
        hooks as TraceHopHooks | undefined,
      ) as Promise<TracerouteHop[]>,

      reverseLookup: (ip: string): string | null => this.resolveAddressName(ip),

      listMulticastGroups: (ifName?: string) => this.listMulticastGroups(ifName),

      resetStack: () => {
        for (const [name, port] of this.ports) {
          port.clearIP();
          this.dhcpClient.releaseLease(name);
        }
        this.defaultGateway = null;
        this.routingTable = [];
        this.arpTable.clear();
        this.dnsConfig.clear();
        this.dnsSuffix = '';
      },

      // DNS management
      getDnsServers: (ifName: string) => this.effectiveDnsServers(ifName),
      getWinsServers: (ifName: string) => this.winsServers.get(ifName) ?? [],
      setWinsServers: (ifName: string, servers: string[]) => { this.winsServers.set(ifName, [...servers]); },
      getDohServers: () => this.dnsClientSettings.dohServers(),
      setDnsServers: (ifName: string, servers: string[]) => {
        this.dnsConfig.set(ifName, { servers: [...servers], mode: 'static' });
      },
      getDnsMode: (ifName: string) => {
        return this.dnsConfig.get(ifName)?.mode ?? 'dhcp';
      },
      setDnsMode: (ifName: string, mode: 'static' | 'dhcp') => {
        if (mode === 'dhcp') {
          this.resetDnsServers(ifName);
        } else {
          const cfg = this.dnsConfig.get(ifName);
          if (cfg) cfg.mode = 'static';
          else this.dnsConfig.set(ifName, { servers: [], mode: 'static' });
        }
      },

      // Interface admin state
      setInterfaceAdmin: (ifName: string, enabled: boolean) => {
        const port = this.ports.get(ifName);
        if (port) port.setAdminDown(!enabled);
      },
      getInterfaceAdmin: (ifName: string) => {
        const port = this.ports.get(ifName);
        return port ? !port.isAdminDown() : false;
      },

      // IP address removal
      clearInterfaceIP: (ifName: string) => {
        // Clears the address AND its connected route, so `route print`
        // stops advertising the network after the IP is gone.
        this.unconfigureInterface(ifName);
      },

      // Switch interface to DHCP address mode
      setAddressDhcp: (ifName: string) => {
        // Drop the static address AND its connected route before handing
        // the interface to DHCP, so a stale static network route doesn't
        // linger until the lease reconfigures it.
        this.unconfigureInterface(ifName);
        this.clearDefaultGateway();
        this.dhcpInterfaces.add(ifName);
        const port = this.getPort(ifName);
        if (!port?.isOperationallyUp()) return;
        this.autoDiscoverDHCPServers();
        this.dhcpClient.requestLease(ifName, { verbose: false });
      },

      // DHCP tracing
      getDhcpTraceEnabled: () => this.dhcpTraceEnabled,
      setDhcpTraceEnabled: (enabled: boolean) => { this.dhcpTraceEnabled = enabled; },

      // DNS suffix
      getDnsSuffix: () => this.primaryDnsSuffix(),
      setDnsSuffix: (suffix: string) => { this.dnsSuffix = suffix; },
      getConnectionDnsSuffix: (ifName: string) => this.getConnectionDnsSuffix(ifName),
      getDnsSuffixSearchList: () => this.dnsSearchSuffixes(),

      // ARP table mutation
      addStaticARP: (ip: IPAddress, mac: any, iface: string) => this.addStaticARP(ip, mac, iface),
      deleteARP: (ip: IPAddress) => this.deleteARP(ip),
      clearARPTable: () => this.clearARPTable(),

      // Interface renaming
      renameInterface: (portName: string, newName: string): boolean => {
        if (!this.ports.has(portName)) return false;
        if (adapterNameProblem(newName) !== null) return false;
        const identities = this.getPorts().map(identityOfPort);
        if (adapterNameTaken(identities, newName, portName)) return false;
        this.setAdapterAlias(portName, newName);
        return true;
      },

      getClassId: (ifName: string) => this.getClassId(ifName),
      setClassId: (ifName: string, classId: string | null) => this.setClassId(ifName, classId),
      getClassId6: (ifName: string) => this.getClassId6(ifName),
      setClassId6: (ifName: string, classId: string | null) => this.setClassId6(ifName, classId),
      sendRouterSolicitation: (ifName: string) => this.sendRouterSolicitation(ifName),

      // Hostname resolution
      resolveHostname: (name: string) => this.resolveHostname(name),
      resolveHostname6: (name: string) => this.resolveHostname6(name),
      resolvePingTarget: (name, family) => this.resolvePingTarget(name, family),
      canReach6: (target) => this.canReach6(target),
      executePing6Sequence: (target, count, timeoutMs, opts) => this.executePing6Sequence(target, count, timeoutMs, opts),
      executeTraceroute6: (
        target: IPv6Address, maxHops?: number, timeoutMs?: number,
        hooks?: { onHop?: (hop: TracerouteHop) => void; shouldStop?: () => boolean; compressedWaitMs?: number; probesInSequence?: boolean },
        sourceIp?: IPv6Address,
      ) => this.executeTraceroute6(
        target, maxHops, timeoutMs ?? 500, 3, 1,
        hooks as TraceHopHooks | undefined,
        { kind: 'icmp' }, sourceIp === undefined ? {} : { sourceIp6: sourceIp },
      ) as Promise<TracerouteHop[]>,

      // Service state query
      isServiceRunning: (name: string) => {
        const svc = this.svcMgr.getService(name);
        return svc ? svc.state === 'Running' : false;
      },

      portProxy: this.portProxyTable,
      prefixPolicies: this.prefixPolicies,
      isElevated: () => this.userMgr.isCurrentUserAdmin(),
      firewallRules: this.firewallRules,
      firewallProfiles: this.firewallProfiles,
      firewallReset: () => this.getBus().publish({ topic: 'windows.firewall.reset', payload: { deviceId: this.id } }),
      firewallRuleChanged: (change, rule) => this.announceFirewallRuleChange(change, rule, NETSH_IMAGE),
      firewallProfileChanged: (profile, patch) => this.announceFirewallProfileChange(profile, patch, NETSH_IMAGE),
      currentFirewallProfile: () =>
        this.activeFirewallProfileName(this.getPorts()[0]?.getName() ?? ''),
      eventLog: this.eventLog,
      dnsCache: this.dnsCache,

      smbShares: this.smbShares,
      netUseTable: this.netUseTable,
      smbSessions: this.smbSessions,
      dialSmbShare: (targetIp: string, shareName: string, username: string, password: string, requirements?: SmbMappingRequirements, serverName?: string) =>
        this.dialSmbShare(targetIp, shareName, username, password, requirements, serverName),
      registry: this.registry,
      localDrives: () => this.fs.listDrives(),
      requestDfsReferral: (targetIp: string, path: string, username: string, password: string) =>
        requestDfsReferral({ tcpStack: this.getTcpStack(), targetIp, path, username, password, workstation: this.hostname }),
      resolveHostnameSync: (name: string) => this.resolveHostnameSync(name),
      requestShareEnum: (targetIp: string, username: string, password: string) =>
        requestShareEnum({ tcpStack: this.getTcpStack(), targetIp, username, password, workstation: this.hostname, ntlmV1: sendsNtlmV1(this.registry) }),
      registerHostInDomainDns: () => this.registerHostInDomainDns(),
      ask: this.askCommandInput,
      signedInIdentity: () => (this.domainSession
        ? `${this.domainSession.netbiosName}\\${this.domainSession.sam}`
        : this.userMgr.currentUser || 'Administrator'),
      secretFor: (account: string) => {
        const bare = account.includes('\\') ? account.slice(account.indexOf('\\') + 1) : account.split('@')[0];
        return this.userMgr.getSavedCredential(account)
          ?? this.userMgr.getSavedCredential(bare)
          ?? this.userMgr.getLogonSecret(bare);
      },
      rememberSecret: (account: string, secret: string) => this.userMgr.saveCredential(account, secret),
      dhcpServerRole: this.getDhcpServerRole(),
      npsRole: this.getNpsRole(),
    };
  }

  // ─── DHCP Event Log ─────────────────────────────────────────────

  /**
   * Les identifiants que le client DHCP de Windows pose dans le journal
   * Système. Repris tels quels du rendu que `wevtutil` fabriquait
   * autrefois, pour que la transition ne déplace aucun numéro.
   */
  private static readonly DHCP_EVENT_IDS: Record<string, number> = {
    INIT: 1000, DISCOVER: 1001, OFFER: 1002, REQUEST: 1003,
    ACK: 1004, RELEASE: 1005, NAK: 1006, RENEW: 1007, RESET: 1008,
  };

  private syncDHCPEvents(): void {
    for (const [name] of this.ports) {
      const logs = this.dhcpClient.getLogs(name);
      if (!logs) continue;
      const logLines = logs.split('\n').filter(Boolean);
      for (const line of logLines) {
        const eventKey = `${name}:${line}`;
        if (!this.trackedEvents.has(eventKey)) {
          this.trackedEvents.add(eventKey);
          let type = 'INFO';
          if (line.includes('DHCPDISCOVER')) type = 'DISCOVER';
          else if (line.includes('DHCPOFFER')) type = 'OFFER';
          else if (line.includes('DHCPREQUEST')) type = 'REQUEST';
          else if (line.includes('DHCPACK')) type = 'ACK';
          else if (line.includes('DHCPNAK')) type = 'NAK';
          else if (line.includes('released')) type = 'RELEASE';
          else if (line.includes('RENEWING')) type = 'RENEW';
          else if (line.includes('INIT')) type = 'INIT';
          else if (line.includes('bound')) type = 'ACK';
          this.addDHCPEvent(type, `${line} on ${name}`);
        }
      }
    }
  }

  private addDHCPEvent(type: string, message: string): void {
    const timestamp = this.simulatedDate().toISOString();
    this.dhcpEventLog.push(`[${timestamp}] DHCP ${type}: ${message}`);
    // Et dans le journal Système, pour de vrai. `wevtutil` synthétisait
    // auparavant ces lignes à la volée dès que la ligne de commande
    // contenait le mot « dhcp » ; désormais une requête XPath sur le
    // fournisseur `Dhcp-Client` les trouve parce qu'elles y sont —
    // c'est la même information, mais atteignable pour la bonne raison,
    // et visible aussi de `Get-WinEvent` et de l'Observateur.
    this.eventLog.writeEventLog(
      'System', 'Dhcp-Client', WindowsPC.DHCP_EVENT_IDS[type] ?? 1000, 'Information',
      message, { DhcpEventType: type });
  }

  // ─── systeminfo ────────────────────────────────────────────────

  /**
   * Run a synchronous native CLI command (ipconfig / netsh / arp / route /
   * getmac / systeminfo / ver / net) directly. Used by the interpreter's
   * native-command cmdlets so they can deliver real output without going
   * through the async PowerShellExecutor pipeline.
   *
   * Returns null when the command is async (ping / tracert) or unknown —
   * callers fall back to executeCmdCommand() in that case.
   */
  private runOpenSshTool(name: string, args: string[], stdin: string | undefined = this._scenarioStdin): string {
    switch (name) {
      case 'ssh-keygen': {
        const keygen = runSshKeygenCommand(args, this.keygenHost(), stdin);
        this.commandExitStatus = keygen.exitCode;
        return keygen.interleaved ?? keygen.output;
      }
      default:
        return runSshKeyscanCommand(args, {
          resolve: (target: string) => this.resolveHostnameSync(target)?.toString() ?? null,
          lookupFailure: () => GAI_NO_NAME,
          probe: (ip, port, hostKeyAlgorithms) =>
            probeSshHostKey(this.getTcpStack().connect(ip, port) as unknown as TcpStream | null, hostKeyAlgorithms),
        }).lines.map((line) => line.text).join('\n');
    }
  }

  private runSshAgentTool(args: string[]): Promise<string> {
    const pipe = '\\\\.\\pipe\\openssh-ssh-agent';
    return runSshAgentCommand(args, {
      release: OPENSSH_WINDOWS_8_6,
      environment: (name) => this.getEnvVar(name),
      start: () => ({ pid: 1, socket: pipe }),
      kill: () => false,
      runWith: async (argv) => ({ output: await this.executeCommand(argv.join(' ')), exitCode: 0 }),
    }).then((outcome) => outcome.output);
  }

  lastNativeExitCode(output: string): number {
    return this.commandExitStatus ?? commandExitCode(output);
  }

  private runEventcreate(args: string[]): string {
    const result = cmdEventcreate({
      logNames: () => this.eventLog.getAllLogsStructured().map((log) => log.logName),
      write: (log, source, id, type, description) => {
        if (this.registry.isInstalledEventSource(log, source)) {
          return 'Source parameter is used to identify custom applications/scripts only (not installed applications).';
        }
        this.eventLog.newEventLog(log, source);
        this.registry.markCustomEventSource(log, source, '%SystemRoot%\\System32\\EventCreate.exe');
        return this.eventLog.writeEventLog(log, source, id, type, description);
      },
    }, args);
    this.commandExitStatus = result.exitCode;
    return result.output;
  }

  private awaitedProgram: { name: string; end: () => void; finished: boolean } | null = null;

  private beginProgram(name: string, args: readonly string[], typedLine?: string): () => void {
    const audited = this.auditPolicy.isEnabled('Process Creation', 'success') || this.auditPolicy.isEnabled('Process Termination', 'success');
    const stem = name.toLowerCase().replace(/\.(?:exe|com)$/, '');
    const imagePath = shippedImagePath(`${stem}.exe`) ?? shippedImagePath(`${stem}.com`);
    if (!audited || imagePath === undefined || SELF_ANNOUNCED_PROGRAMS.has(stem)) return () => {};
    const host = this.localFileActor();
    return this.procMgr.announceTransient({
      name: imagePath.slice(imagePath.lastIndexOf('\\') + 1), imagePath,
      ppid: host.pid ?? 0, parentName: host.process, owner: host.user, elevation: this.resolveElevationForCurrentUser(),
      commandLine: this.powerShellHostPids.length > 0 || typedLine === undefined
        ? [`"${imagePath}"`, ...args.map(quoteNativeArgument)].join(' ') : typedLine,
    });
  }

  runSyncNativeCommand(cmd: string, args: string[]): string | null {
    const name = cmd.toLowerCase();
    if (this.awaitedProgram?.name === name && this.awaitedProgram.finished) {
      this.awaitedProgram = null;
      return this.runSyncProgram(cmd, args);
    }
    const end = this.beginProgram(name, args);
    const output = this.runSyncProgram(cmd, args);
    if (output === null) this.awaitedProgram = { name, end, finished: false };
    else end();
    return output;
  }

  private async asObservedProgram<T>(name: string, args: readonly string[], typedLine: string, work: () => Promise<T>): Promise<T> {
    const awaited = this.awaitedProgram?.name === name.toLowerCase() && !this.awaitedProgram.finished ? this.awaitedProgram : null;
    const end = awaited?.end ?? this.beginProgram(name, args, typedLine);
    try {
      return await work();
    } finally {
      end();
      if (awaited !== null) awaited.finished = true;
    }
  }

  private runSyncProgram(cmd: string, args: string[]): string | null {
    const lower = cmd.toLowerCase();
    this.commandExitStatus = null;
    if (lower === 'ssh-keyscan') {
      return this.runOpenSshTool(lower, args);
    }
    if (lower === 'systeminfo') return this.cmdSysteminfoChecked(args);
    if (lower === 'tasklist') return this.cmdTasklist(args);
    if (lower === 'taskkill') return this.cmdTaskkillLocal(args);
    if (lower === 'schtasks') return this.cmdSchtasks(args);
    if (lower === 'shutdown' || lower === 'shutdown.exe') return this.runShutdown(args);
    if (lower === 'ver') return `\n${this.windowsVersionLine()}`;
    if (lower === 'hostname') return this.hostname;
    if (lower === 'vol')  return this.cmdVol(args);
    if (lower === 'chcp') return this.cmdChcp(args);
    if (lower === 'date') return this.cmdDate(args);
    if (lower === 'time') return this.cmdTime(args);
    if (lower === 'eventcreate' || lower === 'eventcreate.exe') return this.runEventcreate(args);
    if (lower === 'mpcmdrun') return this.runMpCmdRun(args);
    if (lower === 'secedit' || lower === 'secedit.exe') return this.runSecedit(args, this.fs, this.cwd);
    if (lower === 'sc' || lower === 'sc.exe') {
      return cmdSc(
        { serviceManager: this.svcMgr, processManager: this.procMgr, isAdmin: this.userMgr.isCurrentUserAdmin(), currentUser: this.userMgr.currentUser },
        args,
      );
    }
    if (lower === 'manage-bde' || lower === 'manage-bde.exe') return this.runManageBde(args);
    if (lower === 'auditpol' || lower === 'auditpol.exe') {
      return cmdAuditpol(this.auditPolicy, args, this.userMgr.isCurrentUserAdmin(), {
        resolvePath: (p) => this.fs.normalizePath(p, this.cwd),
        readFile: (p) => { const r = this.fs.readFile(p); return r.ok ? (r.content ?? '') : null; },
        writeFile: (p, c) => this.fs.createFile(p, c).ok,
      }, this.hostname);
    }
    if (lower === 'winrm') {
      return this.runWinrm(args);
    }
    // `net` is a multi-subcommand router — all its subhandlers are sync
    // (cmdNetUser / cmdNetLocalgroup / cmdNetStart / cmdNetStop). `net use`
    // now dials the network for its add-form (PRD-Windows-Server.md §5 P3)
    // so — like ping/tracert — it no longer has a sync path here; it falls
    // through to `null` and callers retry via executeCmdCommand().
    if (lower === 'net' && args.length > 0) {
      const subCmd = args[0].toLowerCase();
      const subArgs = args.slice(1);
      const netUserCtx = this.netUserContext();
      if (subCmd === 'user')        return cmdNetUser(netUserCtx, subArgs);
      if (subCmd === 'localgroup')  return cmdNetLocalgroup(netUserCtx, subArgs);
      if (subCmd === 'group')       return cmdNetGroup(netUserCtx, subArgs);
      if (subCmd === 'helpmsg')     return cmdNetHelpmsg(subArgs);
      const netSvcCtx = { serviceManager: this.svcMgr, isAdmin: this.userMgr.isCurrentUserAdmin() };
      if (subCmd === 'start')       return cmdNetStart(netSvcCtx, subArgs);
      if (subCmd === 'stop')        return cmdNetStop(netSvcCtx, subArgs);
      if (subCmd === 'share')       return cmdNetShare(this.buildNetContext(), subArgs);
      if (subCmd === 'session')     return this.cmdNetSession(subArgs);
    }
    const netCtx = this.buildNetContext();
    switch (lower) {
      case 'ipconfig': return cmdIpconfig(netCtx, args);
      case 'netsh':    return cmdNetsh(netCtx, args);
      case 'arp':      return cmdArp(netCtx, args);
      case 'getmac':   return cmdGetmac(netCtx, args);
      case 'route':    return cmdRoute(netCtx, args);
      // ping / tracert / nslookup are async (they touch the wire) — no sync path.
      default: return null;
    }
  }

  /**
   * Narrow surface handed to the extracted cmd.exe system commands
   * (WinSystemCommands.ts). Rebuilt per call so it always reflects the
   * live hostname / user / hardware state.
   */
  private buildSystemContext(): WinSys.WinSystemContext {
    return {
      hostname: this.hostname,
      isAdmin: this.userMgr.isCurrentUserAdmin(),
      os: this.getIdentity().os,
      domainRole: this.domainRole(),
      bootedAt: () => this.getLifecycle().bootedAt() ?? null,
      installedUpdates: () => installedUpdates(this.registry),
      startupCommands: () => startupCommands(this.registry),
      accountNameOf: (sid: string) => (sid === SYSTEM_SID ? 'NT AUTHORITY\\SYSTEM' : sid),
      nowMs: () => this.simulatedDate().getTime(),
      timezone: this.identity.timezone,
      hardware: this.hardware,
      adapterIdentityOf: (portName: string) => this.adapterIdentityOf(portName),
      volumes: {
        letters: () => this.fs.listDrives(),
        capacityBytes: (letter) => this.fs.getDriveCapacity(letter),
        freeBytes: (letter) => this.fs.getFreeDiskSpace(letter),
        label: (letter) => this.fs.getVolumeLabel(letter),
      },
      ports: this.ports,
      isDHCPConfigured: (ifName) => this.isDHCPConfigured(ifName),
      getVolumeSerialNumber: (letter) => this.fs.getVolumeSerialNumber(letter),
      doskey: this.doskey,
      env: this.env,
      processManager: this.procMgr,
      currentUser: this.userMgr.currentUser,
      isServiceRunning: (name) => this.svcMgr.getService(name)?.state === 'Running',
      scheduledTasks: this.scheduledTasks,
      now: () => this.simulatedDate(),
      elevationContext: () => this.resolveElevationForCurrentUser(),
      taskAccounts: this.taskAccounts,
      onTaskRegistered: (t) => this.announceTaskRegistered(t),
      onTaskDeleted: (task) => this.announceTaskDeleted(task),
      onTaskStateChanged: (task, enabled) => this.announceTaskStateChange(task, enabled),
      onTaskUpdated: (task) => this.announceTaskUpdated(task),
      endTask: (task) => this.endScheduledTask(task),
      runTaskNow: (t) => this.runScheduledTaskNow(t),
    };
  }

  /**
   * `Microsoft-Windows-TaskScheduler/Operational` — les quatre moments
   * de la vie d'une tâche que Windows y consigne, et qu'on vient lire
   * pour savoir pourquoi elle n'a pas fait ce qu'on croyait.
   *
   * Les identifiants et le texte suivent la documentation Microsoft ;
   * faute de Windows sur la machine de mesure, ils n'ont pas pu être
   * relevés sur un vrai journal.
   */
  private taskEvent(eventId: number, message: string, data: Record<string, string>, level: 'Information' | 'Warning' | 'Error' = 'Information'): void {
    this.eventLog.writeEventLog(
      'Microsoft-Windows-TaskScheduler/Operational', 'Microsoft-Windows-TaskScheduler',
      eventId, level, message, data);
  }

  announceTaskRegistered(task: WinSys.WinScheduledTask): void {
    this.armScheduledTaskTrigger();
    this.logTaskRegistered(task.taskName);
    this.auditScheduledTaskCreated(task);
  }

  announceTaskDeleted(task: WinSys.WinScheduledTask): void {
    this.armScheduledTaskTrigger();
    this.logTaskDeleted(task.taskName);
    if (!this.auditPolicy.isEnabled('Other Object Access Events', 'success')) return;
    this.securityAudit().scheduledTaskDeleted(task.taskName, renderTaskDefinition(task, this.simulatedDate()), this.userMgr.currentUser || 'Administrator');
  }

  announceTaskUpdated(task: WinSys.WinScheduledTask): void {
    this.armScheduledTaskTrigger();
    this.taskEvent(140, `User "${this.taskUserContext()}"  updated Task Scheduler task "\\${task.taskName}"`,
      { UserName: this.taskUserContext(), TaskName: `\\${task.taskName}` });
    if (!this.auditPolicy.isEnabled('Other Object Access Events', 'success')) return;
    this.securityAudit().scheduledTaskUpdated(task.taskName, renderTaskDefinition(task, this.simulatedDate()), this.userMgr.currentUser || 'Administrator');
  }

  announceTaskStateChange(task: WinSys.WinScheduledTask, enabled: boolean): void {
    this.armScheduledTaskTrigger();
    if (enabled) this.taskEvent(140, `User "${this.taskUserContext()}"  updated Task Scheduler task "\\${task.taskName}"`,
      { UserName: this.taskUserContext(), TaskName: `\\${task.taskName}` });
    else this.taskEvent(142, `User "${this.taskUserContext()}"  disabled Task Scheduler task "\\${task.taskName}"`,
      { UserName: this.taskUserContext(), TaskName: `\\${task.taskName}` });
    if (!this.auditPolicy.isEnabled('Other Object Access Events', 'success')) return;
    const actor = this.userMgr.currentUser || 'Administrator';
    const content = renderTaskDefinition(task, this.simulatedDate());
    if (enabled) this.securityAudit().scheduledTaskEnabled(task.taskName, content, actor);
    else this.securityAudit().scheduledTaskDisabled(task.taskName, content, actor);
  }

  private taskUserContext(): string {
    return `${this.hostname}\\${this.userMgr.currentUser}`;
  }

  private newTaskInstanceId(): string {
    return `{${'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    }).toUpperCase()}}`;
  }

  private logTaskRegistered(taskName: string): void {
    this.taskEvent(106, `User "${this.taskUserContext()}"  registered Task Scheduler task "\\${taskName}"`,
      { UserContext: this.taskUserContext(), TaskName: `\\${taskName}` });
  }

  private logTaskDeleted(taskName: string): void {
    this.taskEvent(141, `User "${this.taskUserContext()}"  deleted Task Scheduler task "\\${taskName}"`,
      { UserName: this.taskUserContext(), TaskName: `\\${taskName}` });
  }

  runScheduledTaskNow(task: WinSys.WinScheduledTask): void {
    this.launchScheduledTask(task, 'user', this.simulatedDate());
  }

  private launchScheduledTask(task: WinSys.WinScheduledTask, trigger: 'user' | 'time', now: Date): void {
    const principal = this.logOnTaskPrincipal(task, now);
    if (principal === null) return;
    const pid = WinSys.runScheduledProgram(task, this.procMgr, now);
    if (!task.command) { principal.end(); return; }
    const instanceId = this.logTaskLaunched(task, pid, trigger);
    const restore = this.enterTaskPrincipal(task, principal);
    const leave = (): void => { restore(); principal.end(); };
    const outcome = this.runTaskProgram(task.command, pid);
    if (outcome instanceof Promise) {
      const run = outcome.finally(leave).then((exitCode) => this.finishTaskInstance(task, instanceId, pid, exitCode));
      this.taskRuns.add(run);
      void run.finally(() => this.taskRuns.delete(run));
      return;
    }
    leave();
    if (outcome === null) this.logTaskCompleted(task, instanceId, 0);
    else this.finishTaskInstance(task, instanceId, pid, outcome);
  }

  readonly taskAccounts: TaskAccounts = {
    knows: (account) => this.knowsAccount(account),
    verify: (account, password) => this.logOnUnattended(account, password, 'batch', false).failure,
  };

  private localAccountOf(principal: string): string | null {
    if (this.getDirectoryStore() !== null) return null;
    const bare = stripLocalQualifier(principal.replace(/^\.\\/, ''), this.hostname);
    return /[\\@]/.test(bare) ? null : this.userMgr.getUser(bare)?.name ?? null;
  }

  private domainAccountOf(principal: string): string {
    const domain = this.domainPrincipals();
    return /[\\@]/.test(principal) || domain === null ? principal : `${domain.netbios}\\${principal}`;
  }

  private directoryAccountOf(principal: string): { readonly sam: string; readonly session: DomainSession | null } | null {
    const qualified = this.domainAccountOf(principal);
    const store = this.getDirectoryStore();
    if (store !== null) {
      const known = store.accountView(accountNameOf(qualified));
      return known === null || known.sid === '' ? null : { sam: known.name, session: null };
    }
    const parsed = this.domainMembership === null ? null : parseDomainQualifiedUser(qualified, this.domainMembership);
    const session = parsed === null ? null : this.lookedUpDomainSession(parsed.sam);
    return session?.token === undefined ? null : { sam: session.sam, session };
  }

  private knowsAccount(principal: string): boolean {
    return this.localAccountOf(principal) !== null || this.directoryAccountOf(principal) !== null;
  }

  private logOnUnattended(principal: string, password: string | null, kind: UnattendedLogon, announced = true): UnattendedSession {
    const logonType = UNATTENDED_LOGON_TYPES[kind];
    const local = this.localAccountOf(principal);
    if (local !== null) {
      const failure = password === null ? this.userMgr.checkTrustedLogon(local, logonType)
        : this.userMgr.checkCredentials(local, password, logonType, false, false);
      return this.announceUnattended({ account: local, session: null, failure }, kind, announced);
    }
    const managed = principal.endsWith('$') && this.hasServiceAccountInstalled(accountNameOf(principal).slice(0, -1));
    const authenticated = password === null || managed ? null : this.tryDomainAuth(this.domainAccountOf(principal), password);
    if (authenticated?.ok === false) {
      const failure = authenticated.cause ?? (authenticated.authoritative === true ? 'bad-password' : 'no-logon-servers');
      return this.announceUnattended({ account: principal, session: null, failure }, kind, announced);
    }
    const found = authenticated === null && password !== null && !managed ? null : this.directoryAccountOf(principal);
    if (found === null) return this.announceUnattended({ account: principal, session: null, failure: 'unknown-user' }, kind, announced);
    const failure = this.directoryAccountMay(found.sam, found.session, kind) ? null : 'logon-type';
    return this.announceUnattended({ account: found.sam, session: found.session, failure }, kind, announced);
  }

  private directoryAccountMay(sam: string, session: DomainSession | null, kind: UnattendedLogon): boolean {
    const leave = this.enterUnattendedSession({ account: sam, session }, kind, 'full');
    try {
      const token = this.currentAccessToken();
      return token !== null && this.userRights.permitsLogon(kind, new Set([...token.enabledSids, ...token.denyOnlySids]));
    } finally {
      leave();
    }
  }

  private announceUnattended(result: UnattendedSession, kind: UnattendedLogon, announced: boolean): UnattendedSession {
    if (!announced) return result;
    this.getBus().publish({
      topic: 'windows.account.logon',
      payload: {
        deviceId: this.id, account: result.account, success: result.failure === null, logonType: UNATTENDED_LOGON_TYPES[kind],
        details: { logonProcess: 'Advapi', processName: UNATTENDED_LOGON_PROCESS[kind] },
        ...(result.failure === null ? {} : { failure: result.failure }),
      },
    });
    return result;
  }

  private logOffUnattended(principal: string, kind: UnattendedLogon): void {
    this.getBus().publish({
      topic: 'windows.account.logoff',
      payload: { deviceId: this.id, account: this.localAccountOf(principal) ?? accountNameOf(principal), logonType: UNATTENDED_LOGON_TYPES[kind] },
    });
  }

  private enterUnattendedSession(
    { account, session }: Pick<UnattendedSession, 'account' | 'session'>, logon: UnattendedLogon, elevation: 'full' | 'filtered',
  ): () => void {
    const { currentUser } = this.userMgr;
    const { logonElevation, domainSession, logonSession } = this;
    this.userMgr.setCurrentUser(account);
    this.domainSession = session;
    this.logonElevation = elevation;
    this.logonSession = { logon, sessionId: SERVICES_SESSION_ID, consoleUser: logonSession?.consoleUser ?? currentUser };
    return () => {
      this.userMgr.currentUser = currentUser;
      this.domainSession = domainSession;
      this.logonElevation = logonElevation;
      this.logonSession = logonSession;
    };
  }

  private signedIn(account: string): boolean {
    const wanted = accountNameOf(account).toLowerCase();
    const remote = this.rdp.sessions.list().flatMap(({ userName }) => (userName === null ? [] : [userName]));
    return [this.consoleUser(), this.userMgr.currentUser, ...remote].some((name) => accountNameOf(name).toLowerCase() === wanted);
  }

  private logOnTaskPrincipal(task: WinSys.WinScheduledTask, now: Date): { readonly session: UnattendedSession | null; end(): void } | null {
    const account = task.runAsUser ?? '';
    const name = `\\${task.taskName}`;
    const attended = { session: null, end: () => undefined };
    if (isBuiltinServiceAccount(account)) return attended;
    const user = this.taskPrincipalContext(task);
    if ((task.logon?.method ?? 'interactive') === 'interactive') {
      if (this.signedIn(account)) return attended;
      this.taskEvent(332, `Task Scheduler did not launch the "${name}" task because user "${user}" was not logged on when the launching conditions were met. `
        + 'Ensure the user is logged on or change the task definition to allow the task to launch when the user is logged off.',
      { TaskName: name, UserName: user }, 'Warning');
      return null;
    }
    const session = this.logOnUnattended(account, task.logon?.method === 's4u' ? null : task.logon?.password ?? '', 'batch');
    if (session.failure === null) return { session, end: () => this.logOffUnattended(account, 'batch') };
    const result = hresultFromWin32(logonFailureCode(session.failure));
    task.lastRunTime = now;
    task.lastResult = result;
    this.taskEvent(104, `Task Scheduler failed to log on "${user}". The failure occurred in "LogonUserExEx". Ensure the credentials for the task are correctly specified. The error value is: ${result}.`,
      { UserContext: user, FailureLocation: 'LogonUserExEx', ErrorCode: String(result) }, 'Error');
    this.taskEvent(101, `Task Scheduler failed to start "${name}" task for user "${user}". Additional Data: Error Value: ${result}.`,
      { TaskName: name, UserContext: user, ResultCode: String(result) }, 'Error');
    return null;
  }

  private enterTaskPrincipal(task: WinSys.WinScheduledTask, { session }: { readonly session: UnattendedSession | null }): () => void {
    if (session !== null) return this.enterUnattendedSession(session, 'batch', task.principal?.runLevel === 'Highest' ? 'full' : 'filtered');
    const principal = task.runAsUser ?? '';
    const account = isSystemAccount(principal) ? principal : this.userMgr.getUser(principal.slice(principal.lastIndexOf('\\') + 1))?.name;
    if (account === undefined) return () => undefined;
    const { currentUser } = this.userMgr;
    const { logonElevation, domainSession } = this;
    if (account.toLowerCase() !== currentUser.toLowerCase()) {
      this.userMgr.setCurrentUser(account);
      this.domainSession = null;
    }
    this.logonElevation = isSystemAccount(account) || task.principal?.runLevel === 'Highest' ? 'full' : 'filtered';
    return () => {
      this.userMgr.currentUser = currentUser;
      this.domainSession = domainSession;
      this.logonElevation = logonElevation;
    };
  }

  private finishTaskInstance(task: WinSys.WinScheduledTask, instanceId: string, pid: number | null, exitCode: number): void {
    if (pid !== null) {
      if (task.instance?.pid !== pid) return;
      this.procMgr.killProcess(pid, true, true);
    }
    task.instance = undefined;
    task.lastResult = exitCode;
    this.logTaskCompleted(task, instanceId, exitCode);
  }

  endScheduledTask(task: WinSys.WinScheduledTask): boolean {
    const instance = task.instance;
    if (instance === undefined) return false;
    task.instance = undefined;
    this.procMgr.killProcess(instance.pid, true, true);
    this.taskEvent(111, `Task Scheduler terminated "${instance.id}"  instance of the "\\${task.taskName}"  task.`,
      { InstanceId: instance.id, TaskName: `\\${task.taskName}` });
    return true;
  }

  private logTaskLaunched(task: WinSys.WinScheduledTask, pid: number | null, trigger: 'user' | 'time'): string {
    const command = task.command ?? '';
    const name = `\\${task.taskName}`;
    const instanceId = this.newTaskInstanceId();
    const runAs = this.taskPrincipalContext(task);
    if (pid !== null) task.instance = { id: instanceId, pid };
    if (trigger === 'user') {
      const user = this.taskUserContext();
      this.taskEvent(110, `Task Scheduler launched "${instanceId}"  instance of task "${name}"  for user "${user}" .`,
        { InstanceId: instanceId, TaskName: name, UserContext: user });
    } else {
      this.taskEvent(107, `Task Scheduler launched "${instanceId}"  instance of task "${name}" due to a time trigger condition.`,
        { InstanceId: instanceId, TaskName: name });
    }
    this.taskEvent(100, `Task Scheduler started "${instanceId}" instance of the "${name}" task for user "${runAs}".`,
      { InstanceId: instanceId, TaskName: name, UserContext: runAs });
    if (pid !== null) {
      const path = WinSys.scheduledActionPath(task);
      this.taskEvent(129, `Task Scheduler launch task "${name}" ; instance "${path}"  with process ID ${pid}.`,
        { TaskName: name, Path: path, ProcessID: String(pid) });
    }
    this.taskEvent(200, `Task Scheduler launched action "${command}" in instance "${instanceId}" of task "${name}".`,
      { ActionName: command, TaskInstanceId: instanceId, TaskName: name });
    return instanceId;
  }

  private logTaskCompleted(task: WinSys.WinScheduledTask, instanceId: string, exitCode: number): void {
    const returned = hresultFromWin32(exitCode);
    const command = task.command ?? '';
    const name = `\\${task.taskName}`;
    const runAs = this.taskPrincipalContext(task);
    this.taskEvent(201, `Task Scheduler successfully completed task "${name}" ; instance "${instanceId}" ; action "${command}" with return code ${returned}.`,
      { TaskName: name, TaskInstanceId: instanceId, ActionName: command, ResultCode: String(returned) });
    this.taskEvent(102, `Task Scheduler successfully finished "${instanceId}" instance of the "${name}" task for user "${runAs}".`,
      { InstanceId: instanceId, TaskName: name, UserContext: runAs });
  }

  private taskPrincipalContext(task: WinSys.WinScheduledTask): string {
    const principal = task.runAsUser;
    return (principal ? this.userMgr.qualifiedAccountName(principal) : null) ?? this.taskUserContext();
  }

  simulatedDate(): Date {
    return ZonedDate.in(this.clockPort.wall(), this.identity.timezone);
  }

  hostWallClock(): { nowMs(): number; zoneName(): string } {
    return { nowMs: () => this.simulatedDate().getTime(), zoneName: () => this.identity.timezone };
  }

  simulatedNow(): number {
    return this.clockPort.monotonic() - this.bootMonotonicMs;
  }

  private netUserPassword: string | null = null;

  offerNetUserPassword(password: string): void { this.netUserPassword = password; }

  private takeNetUserPassword(): string | null {
    const typed = this.netUserPassword;
    this.netUserPassword = null;
    return typed;
  }

  private netUserContext(): NetUserContext {
    return {
      hostname: this.hostname, userManager: this.userMgr, directoryStore: this.getDirectoryStore(), timezone: this.identity.timezone,
      now: () => this.simulatedDate(),
      domainName: () => this.domainMembership?.dnsName ?? 'WORKGROUP',
      openDomainDirectory: () => this.openDomainDirectory(),
      promptedPassword: () => this.takeNetUserPassword(),
      enumerated: (kind, target) => this.announceGroupEnumeration(kind, target, 'C:\\Windows\\System32\\net1.exe'),
    };
  }

  private openDomainDirectory(): DomainDirectory | null {
    const store = this.getDirectoryStore();
    if (store !== null) return directoryOfController(store, this.getHostname());
    const membership = this.servedDomainMembership();
    return membership === null ? null : openMemberDirectory(this.getTcpStack(), { computerName: this.getHostname(), membership });
  }

  announceGroupEnumeration(kind: 'user-groups' | 'group-members', target: string, processName: string): void {
    this.userMgr.recordGroupEnumeration(kind, target, this.runningPidOf(processName), processName);
  }

  private exercisePrivilege({ privilege, server, processName }: PrivilegeExercise): boolean {
    const granted = this.holdsPrivilege(privilege);
    this.getBus().publish({
      topic: 'windows.privilege.used',
      payload: { deviceId: this.id, privilege, server, actor: this.userMgr.currentUser, processId: this.runningPidOf(processName), processName, granted },
    });
    return granted;
  }

  private runningPidOf(processName: string): number {
    const image = processName.slice(processName.lastIndexOf('\\') + 1);
    const host = this.procMgr.getProcessesByName(image)[0]
      ?? (image === 'pwsh.exe' ? this.procMgr.getProcessesByName('powershell.exe')[0] : undefined);
    return host?.pid ?? 0;
  }

  mayChangeTimezone(processName = POWERSHELL_HOST_APPLICATION): boolean {
    return this.exercisePrivilege({ privilege: 'SeTimeZonePrivilege', server: 'Security', processName });
  }

  changeSystemTime(epochMs: number, processName = POWERSHELL_HOST_APPLICATION): boolean {
    if (!this.exercisePrivilege({ privilege: 'SeSystemtimePrivilege', server: 'Security', processName })) return false;
    this.setSystemTime(epochMs, processName);
    return true;
  }

  setSystemTime(epochMs: number, processName = POWERSHELL_HOST_APPLICATION): void {
    const previousMs = this.clockPort.wall();
    this.clockPort.set(epochMs);
    this.getBus().publish({
      topic: 'windows.system.time-changed',
      payload: {
        deviceId: this.id, previousMs, newMs: this.clockPort.wall(), actor: this.userMgr.currentUser,
        processId: this.runningPidOf(processName), processName,
      },
    });
  }

  stepClock(deltaMs: number): void {
    if (deltaMs > 0) this.clockPort.step(deltaMs);
  }

  advanceTime(ms: number): void {
    let remaining = ms;
    for (let trigger = 0; trigger < 20_000; trigger++) {
      const wait = Math.min(this.nextScheduledTrigger(), this.updateAgent.nextDueMs(), this.defender.nextDueMs()) - this.simulatedDate().getTime();
      if (!(wait > 0 && wait < remaining)) break;
      this.stepClock(wait);
      this.runDueWork(wait);
      remaining -= wait;
    }
    this.stepClock(remaining);
    this.runDueWork(remaining);
  }

  protected runDirectoryMaintenance(_elapsedMs: number): void {}

  private runDueWork(ms: number): void {
    this.procMgr.advanceTime(ms);
    this.fireDueScheduledTasks();
    this.armScheduledTaskTrigger();
    this.runBackgroundGroupPolicyRefresh(ms);
    this.runBackgroundLapsPolicy();
    this.runDirectoryMaintenance(ms);
    this.getDnsServerRole()?.tick();
    this.getDhcpServerRole()?.tick();
    this.svcMgr.advanceRecoveryTimers(this.simulatedDate().getTime());
    this.enforceRdpSessionLimits();
    if (this.isPoweredOn) this.updateAgent.tick();
    if (this.isPoweredOn) this.defender.tick();
  }

  /**
   * Une occurrence dont l'heure passe pendant que le planificateur est
   * arrêté est **manquée** : personne n'était là pour la lancer. C'est
   * exactement ce que compte le `NumberOfMissedRuns` de
   * `Get-ScheduledTaskInfo`, qui rendait zéro faute de quoi que ce soit
   * qui les compte.
   *
   * Les occurrences sont comptées puis l'échéance est réarmée en avant,
   * plutôt que laissées dans le passé : sans cela la reprise du service
   * les rejouerait toutes d'un coup, ce qu'un vrai Windows ne fait pas
   * — la case « exécuter dès que possible après un démarrage manqué »
   * est décochée par défaut, et une occurrence ratée est perdue, pas
   * différée.
   *
   * Une tâche **désactivée** ne compte rien : elle n'a pas d'horaire en
   * vigueur, il n'y a donc rien à manquer.
   */
  private sweepMissedScheduledRuns(now: Date): void {
    for (const task of this.scheduledTasks.values()) {
      if (task.state === 'Disabled' || !task.runAt || !task.intervalMs) continue;
      let guard = 0;
      while (task.runAt.getTime() <= now.getTime() && guard++ < 20_000) {
        task.missedRuns = (task.missedRuns ?? 0) + 1;
        task.runAt = likeDate(task.runAt, task.runAt.getTime() + task.intervalMs);
      }
    }
  }

  private fireDueScheduledTasks(): void {
    if (this.svcMgr.getService('Schedule')?.state !== 'Running') {
      this.sweepMissedScheduledRuns(this.simulatedDate());
      return;
    }
    const now = this.simulatedDate();
    for (const task of this.scheduledTasks.values()) {
      // Désactiver une tâche coupe ses déclencheurs — c'est le sens de
      // `schtasks /change /disable`. Un `/run` manuel reste possible.
      if (task.state === 'Disabled') continue;
      let guard = 0;
      while (task.runAt && task.runAt.getTime() <= now.getTime() && guard++ < 20_000) {
        this.launchScheduledTask(task, 'time', now);
        task.runAt = task.intervalMs
          ? likeDate(task.runAt, task.runAt.getTime() + task.intervalMs)
          : undefined;
      }
    }
  }

  private async answerHostStep(interpreter: PSInterpreter, step: PendingHostStep): Promise<void> {
    if (await interpreter.settleAwaited(step)) return;
    if (!(step instanceof NativeCommandNeedsAsync)) throw step;
    await this.answerNativeCommand(interpreter, step);
  }

  private runTaskProgram(command: string, processId: number | null): Eventual<number> | null {
    const [program = '', ...args] = splitCmdArgs(command.trim());
    if (/^(?:.*\\)?(?:powershell|pwsh)(?:\.exe)?$/i.test(program)) return this.runPowerShellProcess(args, processId);
    if (/^(?:.*\\)?cmd(?:\.exe)?$/i.test(program) && /^\/c$/i.test(args[0] ?? '') || /\.(?:bat|cmd)$/i.test(program)) {
      return this.runProgram(command.trim()).then(({ exitCode }) => exitCode);
    }
    return null;
  }

  private runPowerShellProcess(args: string[], processId: number | null): Eventual<number> | null {
    const processPolicy = powerShellProcessPolicy(args);
    if ('error' in processPolicy) return POWERSHELL_BAD_COMMAND_LINE;
    const script = powerShellProcessScript(args);
    if (script === null) return null;
    const runspace = new PSInterpreter(
      createWindowsPSProviders(this), { edition: this.getWindowsEdition(), registry: this.cmdletOverlay },
    );
    if (processId !== null) runspace.setVariable('PID', processId);
    if (processPolicy.policy !== null) runspace.setVariable(PROCESS_POLICY_VARIABLE, processPolicy.policy);
    runspace.beginProcess(script.text, script.fromFile);
    return this.finishPowerShellProcess(runspace);
  }

  private finishPowerShellProcess(runspace: PSInterpreter): Eventual<number> {
    try {
      runspace.resumeInteractive();
    } catch (e) {
      if (!(e instanceof PendingHostStep)) return runspace.processExitCode(e);
      return this.answerHostStep(runspace, e).then(() => this.finishPowerShellProcess(runspace));
    }
    return runspace.processExitCode(null);
  }

  /** `sc failure ... actions= run/<delay>` fires: a transient `powershell.exe`
   *  runs the configured command, matching real SCM recovery-action behavior. */
  private runRecoveryCommand(command: string): void {
    if (!command) return;
    const proc = this.procMgr.spawnProcess('powershell.exe', 620, 'NT AUTHORITY\\SYSTEM', { systemOwned: true });
    void whenReady(this.runTaskProgram(command, proc.pid), () => { this.procMgr.killProcess(proc.pid, true, true); });
  }

  private cmdSysteminfoChecked(args: string[]): string {
    const invalid = findInvalidWindowsArgument(args, SYSTEMINFO_SWITCHES);
    return invalid !== null ? invalidArgumentError('systeminfo', invalid) : this.cmdSysteminfo();
  }

  private cmdSysteminfo(): string {
    return WinSys.cmdSysteminfo(this.buildSystemContext());
  }

  // ─── PSDeviceContext implementation ───────────────────────────

  getFileSystem(): WindowsFileSystem { return this.fs; }

  readPackedTextsAhead(): Promise<void> {
    return this.fs.readPackedTextsAhead();
  }

  currentFileSystem(): WindowsFileSystem {
    return guardedFileSystem(this.fs, this.currentPrincipal());
  }

  currentMayReadPermissions(path: string): boolean {
    return mayReadPermissions(this.fs, path, this.currentPrincipal());
  }

  currentMayChangePermissions(path: string): boolean {
    return mayChangePermissions(this.fs, path, this.currentPrincipal());
  }

  currentAccessDenied(path: string, right: FsRight): boolean {
    return accessDenied(this.fs, path, this.currentPrincipal(), right);
  }
  getPortsMap(): Map<string, Port> { return this.ports; }
  getCwd(): string { return this.cwd; }

  /**
   * The account's own spelling for a login name. Windows logins are
   * case-insensitive, but the profile directory and the prompt carry the
   * canonical casing — so `ssh user@host` belongs in `C:\\Users\\User`.
   * Returns undefined for a name no account matches, leaving the caller's
   * own fallback in place.
   */
  resolveAccountName(name: string): string | undefined {
    return this.userMgr.getUser(name)?.name;
  }

  /**
   * A stacked CLI session for one SSH channel — cmd at the bottom, with
   * `powershell` and friends pushed on top. The stack lives here, on the
   * server side of the wire, so an SSH client only ever exchanges lines
   * and a prompt (docs/PRD-SSH-Unification.md §4bis B2).
   */
  private launchPowerShell(args: string[], typedArgs: string[]): ReturnType<typeof runPowerShellShim> {
    return runPowerShellShim({
      executeCmdCommand: (line) => this.executeCmdCommand(line),
      shimState: this.psShimState,
      runFullPs: (code) => this.runPowerShellCode(code),
      isPowerShellCommand: (word) => this.powerShellKnows(word),
    }, args, typedArgs);
  }

  async runExecAs(user: string, line: string, stdin?: string): Promise<{ output: string; exitCode: number }> {
    const sessionUser = this.userMgr.getUser(user)?.name ?? user;
    const previous = this.userMgr.currentUser;
    const batch = this.batchInterpreter();
    const savedLevel = batch.getErrorLevel();
    const savedCwd = this.cwd;
    const previousElevation = this.logonElevation;
    this.logonElevation = 'full';
    if (previous !== sessionUser) this.setCurrentUser(sessionUser);
    batch.setErrorLevel(0);
    this.buildFileContext().setCwd(`C:\\Users\\${sessionUser}`);
    try {
      const output = this.sshDefaultShell().kind === 'powershell'
        ? await this.inChildProcess(() => this.launchPowerShell(['-c', line], ['-c', line]), `pwsh.exe -c ${line}`)
        : await this.executeCmdCommand(line, stdin);
      const level = batch.getErrorLevel();
      return { output, exitCode: level !== 0 ? level : this.lastNativeExitCode(output) };
    } finally {
      this.buildFileContext().setCwd(savedCwd);
      batch.setErrorLevel(savedLevel);
      this.logonElevation = previousElevation;
      if (previous !== sessionUser) this.setCurrentUser(previous);
    }
  }

  createVtyShell(user: string, options: {
    primaryKind?: 'cmd' | 'powershell'; directory?: string; logonSession?: { readonly logon: TokenLogon; readonly sessionId: number };
    elevated?: boolean; domainSession?: DomainSession | null; logon?: DomainLogon;
  } = {}): {
    execute(rawInput: string): Promise<string>;
    getPrompt(): string;
    getCompletions(line: string): string[];
    completionStart(line: string): number | null;
    isNested(): boolean;
    lastClearedScreen(): boolean;
    lastPendingInput(): { kind: 'password' | 'text'; promptText: string } | null;
    lastEndedSession(): boolean;
    lastExitCode(): number;
    handleInput(value: string): Promise<string>;
    invokeScript(request: RemoteScript): RemoteStreamItem[] | Promise<RemoteStreamItem[]>;
    setScriptVariable(name: string, value: PSValue): void;
    within<T>(action: () => Promise<T> | T): Promise<T>;
    close(): void;
  } | null {
    let stack: CrossVendorRemoteShell;
    installDefaultShells();
    const previousUser = this.userMgr.currentUser;
    const sessionOwner = this.userMgr.getUser(user)?.name ?? user;
    const previousLogon = this.logonSession;
    if (options.logonSession !== undefined) {
      this.logonSession = { ...options.logonSession, consoleUser: previousLogon?.consoleUser ?? previousUser };
    }
    if (previousUser !== sessionOwner) this.setCurrentUser(sessionOwner);
    try {
      stack = new CrossVendorRemoteShell({
        device: this, user, primaryKind: options.primaryKind ?? 'cmd', directory: options.directory,
      });
    } catch {
      return null;
    } finally {
      if (previousUser !== sessionOwner) this.setCurrentUser(previousUser);
      this.logonSession = previousLogon;
    }
    // `cls` is a screen wipe, and the screen belongs to the client — so
    // the intent is remembered here and reported over the wire rather
    // than silently dropped (docs/PRD-SSH-Unification.md §4bis B4).
    const { logon } = options;
    const tickets = logon?.tickets ?? new KerberosTicketCache();
    let cleared = false;
    let pending: { kind: 'password' | 'text'; promptText: string } | null = null;
    // `exit` at the bottom cmd logs the channel out. The exit word is the
    // remote's own, so the remote is what says the session is over — a
    // client cannot tell that from the text alone.
    let ended = false;
    let exitCode = 0;
    const absorb = (result: { output: readonly string[]; clearScreen?: boolean; exit?: boolean; exitCode?: number;
      pendingInput?: { kind: 'password' | 'text'; promptText: string } }) => {
      cleared = result.clearScreen === true;
      pending = result.pendingInput ?? null;
      ended = result.exit === true;
      exitCode = result.exitCode ?? 0;
      return result.output.join('\n');
    };
    const sessionUser = this.userMgr.getUser(user)?.name ?? user;
    const enterSession = (): (() => void) => {
      const previous = this.userMgr.currentUser;
      const previousSession = this.logonSession;
      const previousElevation = this.logonElevation;
      const previousDomain = this.domainSession;
      this.logonElevation = options.elevated === true ? 'full' : null;
      if (options.logonSession !== undefined) {
        this.logonSession = { ...options.logonSession, consoleUser: previousSession?.consoleUser ?? previous };
      }
      const previousTickets = this.kerberosTicketCache;
      const switchTo = (account: string, cache: KerberosTicketCache): void => {
        this.kerberosTicketCache = new KerberosTicketCache();
        if (account !== this.userMgr.currentUser) this.setCurrentUser(account);
        this.kerberosTicketCache = cache;
      };
      switchTo(sessionUser, tickets);
      this.domainSession = options.domainSession ?? null;
      const held = { drives: this.netUseTable, shares: this.implicitShares, secret: this.domainLogonSecret };
      const connectAs = ({ drives, shares, secret }: typeof held): void => {
        this.netUseTable = drives;
        this.implicitShares = shares;
        this.domainLogonSecret = secret;
      };
      if (logon !== undefined) connectAs(logon);
      return () => {
        switchTo(previous, previousTickets);
        this.domainSession = previousDomain;
        connectAs(held);
        this.logonSession = previousSession;
        this.logonElevation = previousElevation;
      };
    };
    const asSessionUser = async <T>(action: () => Promise<T> | T): Promise<T> => {
      const leave = enterSession();
      try {
        return await action();
      } finally {
        leave();
      }
    };
    const beginAsSessionUser = <T>(action: () => T): T => {
      const leave = enterSession();
      try {
        return action();
      } finally {
        leave();
      }
    };
    return {
      execute: (rawInput: string) => asSessionUser(async () => absorb(await stack.processLine(rawInput))),
      handleInput: (value: string) => asSessionUser(async () => absorb(await stack.handleInput(value))),
      within: asSessionUser,
      getPrompt: () => stack.getPrompt(),
      getCompletions: (line: string) => [...stack.getCompletions(line)],
      completionStart: (line: string) => stack.completionStart(line),
      isNested: () => stack.depth > 1,
      lastClearedScreen: () => cleared,
      lastPendingInput: () => pending,
      lastEndedSession: () => ended,
      lastExitCode: () => exitCode,
      invokeScript: (request: RemoteScript) => {
        const host = stack.scriptHost();
        if (host === null) return [];
        return beginAsSessionUser(() => host.beginScript(request)) ?? asSessionUser(() => host.finishScript());
      },
      setScriptVariable: (name: string, value: PSValue) => { stack.scriptHost()?.setVariable(name, value); },
      close: () => stack.dispose(),
    };
  }
  setCwd(path: string): void { this.changeCurrentDirectory(path); }
  /**
   * String-returning surface for PowerShell/cmd consumers (PSDeviceContext).
   * Deliberately NOT named `getDefaultGateway` - that name is EndHost's own
   * IPAddress-returning method, and overriding it here with a different
   * return type would violate that base contract for every generic
   * EndHost-typed caller (Linux/router/switch code all expect IPAddress).
   */
  getDefaultGatewayString(): string | null { return this.defaultGateway?.toString() ?? null; }
  getDnsServers(ifName: string): string[] {
    return this.effectiveDnsServers(ifName);
  }

  /**
   * Residual DHCP-lease lifetimes for an interface, or null when the address
   * is not leased. Feeds Get-NetIPAddress's ValidLifetime / PreferredLifetime,
   * the way a real Windows host reports the time left on a DHCP address.
   */
  getInterfaceLeaseLifetimes(ifName: string): { validSeconds: number; preferredSeconds: number } | null {
    const lease = this.dhcpClient.getState(ifName)?.lease;
    if (!lease) return null;
    if (lease.serverIdentifier === '0.0.0.0') return null;
    const remaining = Math.max(0, Math.floor((lease.expiration - simulationNowMs()) / 1000));
    const preferred = Math.max(0, Math.min(remaining, Math.floor((lease.leaseStart + lease.renewalTime * 1000 - simulationNowMs()) / 1000)));
    return { validSeconds: remaining, preferredSeconds: preferred };
  }

  getDhcpServer(ifName: string): string | null {
    const lease = this.dhcpClient.getState(ifName)?.lease;
    if (!lease || lease.serverIdentifier === '0.0.0.0') return null;
    return lease.serverIdentifier;
  }

  setDnsServers(ifName: string, servers: string[]): void {
    this.dnsConfig.set(ifName, { servers: [...servers], mode: 'static' });
  }

  resetDnsServers(ifName: string): void {
    this.dnsConfig.set(ifName, { servers: [], mode: 'dhcp' });
  }

  staticDnsServers(): { interface: string; servers: string[] }[] {
    return [...this.dnsConfig]
      .filter(([, config]) => config.mode === 'static' && config.servers.length > 0)
      .map(([ifName, config]) => ({ interface: ifName, servers: [...config.servers] }));
  }

  getClassId(ifName: string): string | null { return this.dhcpClassIds.get(ifName) ?? null; }
  setClassId(ifName: string, classId: string | null): void {
    if (classId) this.dhcpClassIds.set(ifName, classId);
    else this.dhcpClassIds.delete(ifName);
  }
  getClassId6(ifName: string): string | null { return this.dhcpClassIds6.get(ifName) ?? null; }
  setClassId6(ifName: string, classId: string | null): void {
    if (classId) this.dhcpClassIds6.set(ifName, classId);
    else this.dhcpClassIds6.delete(ifName);
  }

  private cmdDoskey(args: string[]): string {
    return WinSys.cmdDoskey(this.buildSystemContext(), args);
  }

  private cmdVol(args: string[]): string {
    return WinSys.cmdVol(this.buildSystemContext(), args);
  }

  private cmdChcp(args: string[]): string {
    return WinSys.cmdChcp(args);
  }

  private cmdClock(): WinSys.SystemClockControl {
    return { set: (epochMs) => this.changeSystemTime(epochMs, 'C:\\Windows\\System32\\cmd.exe') };
  }

  private cmdDate(args: string[]): string {
    return WinSys.cmdDate(args, this.identity.timezone, this.simulatedDate().getTime(), this.cmdClock());
  }

  private cmdTime(args: string[]): string {
    return WinSys.cmdTime(args, this.identity.timezone, this.simulatedDate().getTime(), this.cmdClock());
  }

  private cmdStart(args: string[]): string {
    return WinSys.cmdStart(this.buildSystemContext(), args);
  }

  private cmdSetx(args: string[]): string {
    return WinSys.cmdSetx(this.buildSystemContext(), args);
  }

  private cmdTasklist(args: string[]): string {
    return cmdTasklistDynamic({ processManager: this.procMgr, currentUser: this.userMgr.currentUser, hostname: this.hostname }, args);
  }

  private cmdTaskkillLocal(args: string[]): string {
    return cmdTaskkill({ processManager: this.procMgr, isAdmin: this.userMgr.isCurrentUserAdmin() }, args);
  }

  private cmdSchtasksPrompting(args: string[]): Promise<string> {
    return WinSys.cmdSchtasksPrompting(this.buildSystemContext(), args, this.askCommandInput);
  }

  private cmdSchtasks(args: string[]): string {
    return WinSys.cmdSchtasks(this.buildSystemContext(), args);
  }

  private cmdNbtstat(args: string[]): string {
    const interfaces = this.netbiosInterfaces();
    return cmdNbtstat(args, {
      adapters: this.getPorts().filter((port) => !port.isCarrierless()).map((port) => {
        const address = port.getIPAddress()?.toString() ?? '0.0.0.0';
        return { name: this.adapterAlias(port.getName()), address, netbios: interfaces.find((one) => one.address.toString() === address) ?? null };
      }),
      names: this.netbiosNameTable(),
      service: this.netbiosNames,
    });
  }

  private cmdWmic(args: string[]): string {
    return WinSys.cmdWmic(this.buildSystemContext(), args);
  }

  /**
   * Ce que les classes WMI lisent de la machine. `wmic` y arrive par le
   * contexte des commandes cmd, `Get-CimInstance` par le fournisseur
   * PowerShell : deux facades, une seule source.
   */
  wmiHost(): WmiHost {
    return this.buildSystemContext();
  }

  /**
   * La taille et l'etiquette d'un volume viennent de la partition qui le
   * porte. Sans cela le systeme de fichiers inventait ses propres 100 Go
   * pour `C:` pendant que l'inventaire materiel en annoncait d'autres —
   * deux ecritures du meme fait.
   */
  private seedVolumesFromHardware(): void {
    for (const disk of this.hardware.storage) {
      for (const part of disk.partitions) {
        if (!part.mountPoint) continue;
        const letter = part.mountPoint.charAt(0).toUpperCase();
        this.fs.mkdirp(`${letter}:\\`);
        this.fs.setDriveCapacity(letter, part.sizeBytes);
        this.fs.setVolumeLabel(letter, part.label);
      }
    }
  }

  private async cmdReg(args: string[]): Promise<string> {
    const result = await winCmdReg({
      registry: this.registry,
      mayAccess: this.mayAccessRegistryKey,
      computerName: this.hostname,
      files: {
        read: path => { const file = this.fs.readFile(path); return file.ok ? file.content ?? '' : null; },
        write: (path, content) => this.fs.createFile(path, content).ok,
        exists: path => this.fs.exists(path),
        normalize: path => this.fs.normalizePath(path, this.cwd),
      },
      interactive: this._activeShellSession?.inputReader != null,
      ask: prompt => this.readCommandInput(prompt),
    }, args);
    this.commandExitStatus = result.exitCode;
    return result.output;
  }

  private curlHost(): CurlHost {
    return {
      signal: this._activeShellSession?.foregroundAbort?.signal,
      resolveHostname: (name: string, family?: CurlIpFamily): Promise<string | null> =>
        resolveCurlName(name, family ?? null, { v4: (n) => this.resolveHostname(n), v6: (n) => this.resolveHostname6(n), destinations: this.destinationSelectionPort() }),
      tcpStack: () => this.getTcpStack(),
      interfaceAddress: (name: string): string | null => this.getPorts().find(port => port.getName() === name)?.getIPAddress()?.toString() ?? null,
      resetText: 'Connection was reset',
      ownsAddress: (address: string): boolean => {
        const ip = IPAddress.tryParse(address);
        return ip !== null && this.isLocalAddress(ip);
      },
      trustAnchors: () => this.certificateAnchors(),
      readFile: (path: string): string | null => {
        const r = this.fs.readFile(this.fs.normalizePath(path, this.cwd));
        return r.ok && r.content !== undefined ? r.content : null;
      },
      writeFile: (target: string, content: string): boolean =>
        this.fs.createFile(this.fs.normalizePath(target, this.cwd), content).ok,
    };
  }

  async cmdCurl(args: string[]): Promise<string> {
    const result = await this.runCurlWithStatus(args);
    this.commandExitStatus = result.exitCode;
    return [result.output, result.stderr].filter((s) => s.length > 0).join('\n');
  }

  async runCurlWithStatus(args: string[]): Promise<{ output: string; exitCode: number; stderr: string }> {
    const host = this.curlHost();
    const result = await runCurl(host, args);
    return host.signal?.aborted ? { output: '', stderr: '', exitCode: STATUS_CONTROL_C_EXIT } : result;
  }

  private scanHost(): ScanHost {
    return {
      privileged: true,
      localTime: (format, atMs) => formatLocalTime(
        format, atMs, this.identity.timezone, windowsZoneNameAt(this.identity.timezone, atMs)),
      device: this,
      nowMs: () => this.getSystemClockMs(),
      readFile: (p) => {
        const r = this.fs.readFile(this.fs.normalizePath(p, this.cwd));
        return r.ok ? r.content : null;
      },
      ping: (ip, timeoutMs) => (ip.includes(':')
        ? this.executePing6Sequence(new IPv6Address(ip), 1, timeoutMs)
        : this.executePingSequence(new IPAddress(ip), 1, timeoutMs)),
      tcpOutcome: (ip, port) => (ip.includes(':')
        ? this.tcpConnectOutcome6(new IPv6Address(ip), port)
        : this.tcpConnectOutcome(new IPAddress(ip), port)),
      probeService: (ip, port, payload) =>
        this.getTcpStack().probeService(ip, port, payload),
      routes: () => this.getRoutingTable().map((r) => ({
        dest: r.network.toString(), maskBits: r.mask.toCIDR(),
        dev: r.iface, metric: r.metric,
        gateway: r.nextHop?.toString(),
      })),
      sendUdpProbe: (ip, port, sourcePort, options) => {
        const { payload, ...emission } = options ?? {};
        return this.sendUdpDatagram(
          new IPAddress(ip), port, sourcePort, payload ?? null,
          payload?.length ?? 0, emission);
      },
      scanProbe: (ip, port, flags, shape) =>
        this.getTcpStack().scanProbeDetail(ip, port, flags, shape),
      pause: simulatedWait,
      sendIcmpTimestamp: (ip) => this.sendCraftedIcmpTimestamp(new IPAddress(ip)),
      linkNeighbour: (ip) => linkNeighbourOf(this, ip),
      reverseName: (ip) => this.resolveAddressNameAsync(ip),
      resolveName: async (name) => (await this.resolveHostname(name))?.toString() ?? null,
      tracePath: async (ip) => (await this.executeTraceroute(new IPAddress(ip)))
        .map((h) => ({ ttl: h.hop, ip: h.ip, rttMs: h.rttMs })),
    };
  }

  async cmdNmap(args: string[]): Promise<string> {
    const result = await runNmap(this.scanHost(), args);
    if (result.outputNormalPath) {
      this.fs.createFile(
        this.fs.normalizePath(result.outputNormalPath, this.cwd), result.normal + '\n');
    }
    if (result.outputGreppablePath && result.greppable !== null) {
      this.fs.createFile(
        this.fs.normalizePath(result.outputGreppablePath, this.cwd), result.greppable + '\n');
    }
    if (result.outputXmlPath && result.xml !== null) {
      this.fs.createFile(
        this.fs.normalizePath(result.outputXmlPath, this.cwd), result.xml + '\n');
    }
    return result.output;
  }

  private cmdNslookup(args: string[]): Promise<string> | string {
    if (this.svcMgr.getService('Dnscache')?.state !== 'Running') {
      const host = args.find(a => !a.startsWith('-')) ?? '';
      return `*** Can't find ${host}: No DNS servers available\n` +
             `The DNS Client (Dnscache) service is not running.`;
    }
    return new WinNslookup(this.nslookupEnvironment()).runCommandLine(args);
  }

  private nslookupEnvironment(): WinNslookupEnvironment {
    return {
      query: this.dnsQueryFn(),
      defaultServer: () => this.firstConfiguredDnsServer(),
      primarySuffix: () => this.primaryDnsSuffix(),
      searchList: () => this.dnsSearchSuffixes(),
    };
  }

  private dnsQueryFn(): DnsQueryFn {
    return async (s, n, t, ms, options) => {
      let server: IPAddress;
      try { server = new IPAddress(s); } catch { return null; }
      return this.queryDnsServer(server, n, t, ms, options);
    };
  }

  private firstConfiguredDnsServer(): string {
    for (const [ifName] of this.ports) {
      const servers = this.getDnsServers(ifName);
      if (servers.length > 0) return servers[0];
    }
    return '';
  }

  getInteractiveNslookup(): NslookupInterpreter | null {
    if (this.svcMgr.getService('Dnscache')?.state !== 'Running') return null;
    return new WinNslookup(this.nslookupEnvironment());
  }

  // ─── User / Access Control ──────────────────────────────────────

  /** Switch current user context (for testing & runas). Always drops any active domain logon — `logonDomain` re-establishes it right after calling this. */
  setCurrentUser(name: string): void {
    this.domainSession = null;
    this.kerberosTicketCache.clear();
    restorePersistentMappings(this.registry, this.netUseTable);
    this.implicitShares.clear();
    this.userMgr.setCurrentUser(name);
  }

  /** Override Equipment's hard-coded 'user' default so syncDeviceState
   *  reports the real currently-logged-in account on this Windows host. */
  getCurrentUser(): string { return this.userMgr.currentUser; }
  runSshKeygenInteractive(args: readonly string[], terminal: SshKeygenTerminal): Promise<number> {
    return runSshKeygenInteractive(args, this.keygenHost(), terminal);
  }

  runSshAddInteractive(args: readonly string[], terminal: SshKeygenTerminal): Promise<number> {
    return runSshAddOnTerminal(args, this.agentHost([]), terminal);
  }

  /** Get the service manager (for PowerShellExecutor and other integrations) */
  private lacpAgentInstance: LacpAgent | null = null;
  private readonly nicTeams = new Map<string, NicTeam>();
  private readonly teamSavedMacs = new Map<string, string>();

  getLacpAgent(): LacpAgent {
    if (!this.lacpAgentInstance) {
      this.lacpAgentInstance = new LacpAgent(
        {
          id: this.id, name: this.name,
          getHostname: () => this.getHostname(),
          getPort: (n: string) => this.getPort(n),
          getPorts: () => this.getPorts(),
          sendOnLink: (request) => this.getLinkLayer().send(request),
        },
        () => this.getBus(),
        this.getPorts()[0]?.getMAC().toString() ?? '00:00:00:00:00:00',
        () => this.getScheduler(),
      );
      this.lacpAgentInstance.start();
    }
    return this.lacpAgentInstance;
  }

  getNicTeams(): ReadonlyMap<string, NicTeam> { return this.nicTeams; }

  getNicTeam(name: string): NicTeam | undefined {
    for (const [nom, t] of this.nicTeams) {
      if (nom.toLowerCase() === name.toLowerCase()) return t;
    }
    return undefined;
  }

  createNicTeam(team: NicTeam): string {
    if (this.getNicTeam(team.name)) return `A team named '${team.name}' already exists.`;
    for (const m of team.members) {
      if (!this.getPort(m.name)) return `The network adapter '${m.name}' was not found.`;
      const deja = this.teamOwning(m.name);
      if (deja) return `The network adapter '${m.name}' is already a member of team '${deja.name}'.`;
    }
    const primaire = this.getPort(team.members[0]?.name ?? '');
    const nic = new Port(primaryTeamNic(team), 'ethernet',
      primaire ? new MACAddress(primaire.getMAC().toString()) : undefined,
      { carrierless: true });
    nic.setUp(false);
    this.addPort(nic);
    this.nicTeams.set(team.name, team);
    for (const m of team.members) this.adoptTeamMember(team, m);
    this.applyNicTeam(team.name);
    return '';
  }

  removeNicTeam(name: string): boolean {
    const team = this.getNicTeam(name);
    if (!team) return false;
    for (const m of [...team.members]) this.releaseTeamMember(m.name);
    for (const n of team.teamNics) {
      this.ports.delete(n.name);
      this.unregisterVlanSubInterface(n.name);
    }
    return this.nicTeams.delete(team.name);
  }

  addNicTeamNic(teamName: string, vlanId: number, name?: string): string {
    const team = this.getNicTeam(teamName);
    if (!team) return `The team '${teamName}' was not found.`;
    if (!Number.isInteger(vlanId) || vlanId < 0 || vlanId >= 4095) {
      return `The VLAN ID '${vlanId}' is not valid. VlanID values must meet the criteria 0 <= VlanID < 4095.`;
    }
    if (team.teamNics.some(n => n.vlanId === vlanId)) {
      return `A team interface with VLAN ID ${vlanId} already exists on team '${team.name}'.`;
    }
    const nom = name ?? defaultTeamNicName(team.name, vlanId);
    if (this.getPort(nom)) return `An interface named '${nom}' already exists.`;
    const parent = this.getPort(primaryTeamNic(team));
    const nic = new Port(nom, 'ethernet',
      parent ? new MACAddress(parent.getMAC().toString()) : undefined,
      { carrierless: true });
    nic.setUp(true);
    this.addPort(nic);
    this.registerVlanSubInterface(nom, primaryTeamNic(team), vlanId);
    team.teamNics.push({ name: nom, vlanId, primary: false });
    return '';
  }

  removeNicTeamNic(teamName: string, vlanId: number): string {
    const team = this.getNicTeam(teamName);
    if (!team) return `The team '${teamName}' was not found.`;
    const nic = team.teamNics.find(n => n.vlanId === vlanId);
    if (!nic) return `No team interface with VLAN ID ${vlanId} exists on team '${team.name}'.`;
    if (nic.primary) return 'The default team interface cannot be removed.';
    this.ports.delete(nic.name);
    this.unregisterVlanSubInterface(nic.name);
    team.teamNics = team.teamNics.filter(n => n !== nic);
    return '';
  }

  findNicTeamNic(name: string): { team: NicTeam; nic: TeamNic } | null {
    for (const team of this.nicTeams.values()) {
      const nic = team.teamNics.find(n => n.name.toLowerCase() === name.toLowerCase());
      if (nic) return { team, nic };
    }
    return null;
  }

  setNicTeamNic(name: string, patch: { vlanId?: number; isDefault?: boolean }): string {
    const trouve = this.findNicTeamNic(name);
    if (!trouve) return `The team interface '${name}' was not found.`;
    const { team, nic } = trouve;
    if (patch.isDefault) {
      if (!nic.primary) {
        return 'Only the team interface that was created with the team can be set to Default mode.';
      }
      return this.renameTeamNic(team, nic, team.name, null);
    }
    if (patch.vlanId === undefined) return '';
    const vlanId = patch.vlanId;
    if (!Number.isInteger(vlanId) || vlanId < 0 || vlanId >= 4095) {
      return `The VLAN ID '${vlanId}' is not valid. VlanID values must meet the criteria 0 <= VlanID < 4095.`;
    }
    if (team.teamNics.some(n => n !== nic && n.vlanId === vlanId)) {
      return `A team interface with VLAN ID ${vlanId} already exists on team '${team.name}'.`;
    }
    return this.renameTeamNic(team, nic, defaultTeamNicName(team.name, vlanId), vlanId);
  }

  private renameTeamNic(
    team: NicTeam, nic: TeamNic, nouveau: string, vlanId: number | null,
  ): string {
    const ancien = nic.name;
    if (nouveau.toLowerCase() !== ancien.toLowerCase()) {
      if (this.getPort(nouveau)) return `An interface named '${nouveau}' already exists.`;
      if (!this.renamePort(ancien, nouveau)) {
        return `The team interface '${ancien}' was not found.`;
      }
      this.renameInterfaceReferences(ancien, nouveau);
    }
    this.unregisterVlanSubInterface(nouveau);
    nic.name = nouveau;
    nic.vlanId = vlanId;
    if (!nic.primary && vlanId !== null) {
      this.registerVlanSubInterface(nouveau, primaryTeamNic(team), vlanId);
    }
    if (nic.primary) {
      for (const autre of team.teamNics) {
        if (autre.primary || autre.vlanId === null) continue;
        this.unregisterVlanSubInterface(autre.name);
        this.registerVlanSubInterface(autre.name, nouveau, autre.vlanId);
      }
    }
    return '';
  }

  private renameInterfaceReferences(ancien: string, nouveau: string): void {
    const pareil = (n: string) => n.toLowerCase() === ancien.toLowerCase();
    for (const route of this.routingTable) {
      if (pareil(route.iface)) route.iface = nouveau;
    }
    for (const [cle, entree] of this.extraIPs) {
      if (pareil(entree.ifAlias)) this.extraIPs.set(cle, { ...entree, ifAlias: nouveau });
    }
    const sub = this.getVlanSubInterface(ancien);
    if (sub) {
      this.unregisterVlanSubInterface(ancien);
      this.registerVlanSubInterface(nouveau, sub.parent, sub.vid);
    }
  }

  addNicTeamMember(teamName: string, member: TeamMember): string {
    const team = this.getNicTeam(teamName);
    if (!team) return `The team '${teamName}' was not found.`;
    if (!this.getPort(member.name)) return `The network adapter '${member.name}' was not found.`;
    const deja = this.teamOwning(member.name);
    if (deja) return `The network adapter '${member.name}' is already a member of team '${deja.name}'.`;
    team.members.push(member);
    this.adoptTeamMember(team, member);
    this.applyNicTeam(team.name);
    return '';
  }

  removeNicTeamMember(memberName: string): string {
    const team = this.teamOwning(memberName);
    if (!team) return `The network adapter '${memberName}' is not a member of any team.`;
    team.members = team.members.filter(m => m.name !== memberName);
    this.releaseTeamMember(memberName);
    this.applyNicTeam(team.name);
    return '';
  }

  teamOwning(nic: string): NicTeam | null {
    for (const t of this.nicTeams.values()) {
      if (t.members.some(m => m.name.toLowerCase() === nic.toLowerCase())) return t;
    }
    return null;
  }

  private adoptTeamMember(team: NicTeam, member: TeamMember): void {
    const nic = this.getPort(primaryTeamNic(team));
    const port = this.getPort(member.name);
    if (!nic || !port) return;
    this.teamSavedMacs.set(member.name, port.getMAC().toString());
    port.setMAC(new MACAddress(nic.getMAC().toString()));
    port.onLinkChange((state) => {
      this.refreshTeamCarrier(team.name);
      if (state !== 'down' || this.teamOwning(member.name)?.name !== team.name) return;
      this.eventLog.writeEventLog(
        'System', 'Microsoft-Windows-MsLbfoSysEvtProvider', 16949, 'Warning',
        `Member Nic ${toDisplayName(member.name)} Disconnected.`,
        { Team: team.name, MemberNic: toDisplayName(member.name) });
    });
  }

  private releaseTeamMember(memberName: string): void {
    this.getLacpAgent().removePort(memberName);
    const rendue = this.teamSavedMacs.get(memberName);
    if (rendue) {
      this.getPort(memberName)?.setMAC(new MACAddress(rendue));
      this.teamSavedMacs.delete(memberName);
    }
  }

  applyNicTeam(name: string): void {
    const team = this.getNicTeam(name);
    if (!team) return;
    const agent = this.getLacpAgent();
    agent.setFastRate(team.lacpTimer === 'Fast');
    for (const m of team.members) {
      if (!this.getPort(m.name)) continue;
      if (team.teamingMode !== 'LACP' || m.adminMode === 'Standby') {
        agent.removePort(m.name);
        continue;
      }
      agent.addPortToGroup(m.name, 1, 'active');
    }
    this.refreshTeamCarrier(name);
  }

  private refreshTeamCarrier(name: string): void {
    const team = this.getNicTeam(name);
    const nic = team ? this.getPort(primaryTeamNic(team)) : undefined;
    if (!team || !nic) return;
    nic.setUp(this.activeTeamMembers(team).length > 0);
  }

  activeTeamMembers(team: NicTeam): string[] {
    const agent = this.getLacpAgent();
    return team.members
      .filter(m => m.adminMode === 'Active')
      .map(m => m.name)
      .filter(n => this.getPort(n)?.isOperationallyUp())
      .filter(n => team.teamingMode !== 'LACP' || agent.getPortInfo(n)?.bundled === true);
  }

  aggregateLinkSpeedMbps(portName: string): number | null {
    const team = [...this.nicTeams.values()]
      .find(t => primaryTeamNic(t).toLowerCase() === portName.toLowerCase());
    if (!team) return null;
    return this.activeTeamMembers(team)
      .reduce((total, n) => total + (this.getPort(n)?.getNegotiatedSpeed() ?? 0), 0);
  }

  protected override aggregateMemberFor(
    portName: string, frame: EthernetFrame,
  ): string | null | undefined {
    const team = [...this.nicTeams.values()]
      .find(t => primaryTeamNic(t).toLowerCase() === portName.toLowerCase());
    if (!team) return undefined;
    return selectBundleMember(this.activeTeamMembers(team), frame,
      lbAlgorithmToLoadBalance(team.loadBalancingAlgorithm));
  }

  protected override aggregateIngressPort(portName: string): string | undefined {
    const team = this.teamOwning(portName);
    return team ? primaryTeamNic(team) : undefined;
  }

  protected override receiveSlowProtocol(portName: string, frame: EthernetFrame): void {
    if (this.nicTeams.size === 0) return;
    this.getLacpAgent().handleFrame(portName, frame);
    for (const nom of this.nicTeams.keys()) this.refreshTeamCarrier(nom);
  }

  getServiceManager(): WindowsServiceManager { return this.svcMgr; }

  /**
   * Server Manager's role/feature model — null on a client (the
   * ServerManager module doesn't ship on Windows client), overridden by
   * `WindowsServer`. This null default is what makes
   * `Get/Install-WindowsFeature` fall through to "not recognized" on a
   * `windows-pc`, matching real Windows.
   */
  getRoleManager(): import('./windows/server/RoleManager').RoleManager | null { return null; }

  /**
   * AD DS directory (PRD-Windows-Server.md §5 P5) — null until
   * `Install-ADDSForest` promotes a `WindowsServer` to a domain
   * controller; always null on a client, overridden by `WindowsServer`.
   */
  getDirectoryStore(): import('./windows/server/ad/DirectoryStore').DirectoryStore | null { return null; }

  private serveLdap(socket: TcpSocket, implicitTls: boolean): void {
    const store = this.getDirectoryStore();
    if (!store) { socket.close(); return; }
    const serviceSecret = store.getComputerSecret(this.getHostname());
    if (!this.ldapStartTlsIdentity) {
      const dnsHostName = `${this.getHostname()}.${store.dnsName}`.toLowerCase();
      this.ldapStartTlsIdentity = selfSignedLdapCert(dnsHostName, [dnsHostName]);
    }
    const forest = getForestForDomain(store.dnsName);
    if (forest !== null && forest.listDomains().length > 1) store.publishForestPartitions(forest.listDomains());
    const otherDomainRoots = forest
      ? forest.listDomains()
        .filter(d => d.dnsName.toLowerCase() !== store.dnsName.toLowerCase())
        .map(d => d.dnsName.split('.').map(p => `DC=${p}`).join(','))
      : [];
    new LdapServerHandler({
      tree: store.getTree(), auth: store.getBindCheck(),
      kerberos: serviceSecret !== null
        ? { realm: store.getRealm(), serviceSecret, hostName: this.getHostname(), clockMs: () => this.getSystemClockMs() }
        : undefined,
      startTls: { serverCert: this.ldapStartTlsIdentity.cert, serverPrivateKey: this.ldapStartTlsIdentity.keyPair.privateKey, ...schannelServerPolicy(this.registry) },
      implicitTls,
      otherForestDomainRoots: () => otherDomainRoots,
      serverIdentity: () => ({
        hostname: this.getHostname(), dnsName: store.dnsName,
        site: store.siteForDc(this.getHostname()),
      }),
      clientSite: () => store.siteForIp(socket.remoteIp),
      audit: new DirectoryWriteAudit(store.getTree(), this.directoryAudit()),
      subjectName: (name) => store.resolveIdentity(name.slice(name.lastIndexOf('\\') + 1)),
      constructedAttributes: (entry, wanted) => store.constructedAttributes(entry, wanted),
      deletion: store.deletion,
      operate: (subject, changes) => performDirectoryOperation(store, { hostName: this.getHostname(), pullFromHolder: (role) => this.pullFromRoleHolder(role), informFormerHolder: (holder) => this.informFormerRoleHolder(holder) }, subject, changes),
      functionalLevels: () => ({ domain: rankOfDomainMode(store.domainMode), forest: rankOfForestMode(store.forestMode()) }),
      readAccess: (subject, dn, attribute) => new LapsDirectory(store).accessResult(subject, dn, attribute, 'read'),
      writeAccess: new DirectoryWriteAccess({
        tree: store.getTree(), access: store.accessControl(), now: () => new Date(this.getSystemClockMs()),
        holdsPrivilege: (privilege, sids) => this.userRights.heldBy(privilege, sids),
        delegatedAttribute: (subject, dn, attribute) =>
          (isLapsAttribute(attribute) ? new LapsDirectory(store).accessResult(subject, dn, attribute, 'write') : null),
        completeCreation: (dn, creation) => store.completeCreation(dn, creation),
        securityDescriptor: (dn) => { const entry = store.getTree().getByDn(dn); return entry === null ? '' : store.securityDescriptorOf(entry); },
        writeSecurityDescriptor: (dn, descriptor) => store.writeSecurityDescriptor(dn, descriptor),
      }),
    }).register(socket);
  }

  /**
   * DNS Server role (PRD-Windows-Server.md §5 P7) — null until
   * `Install-WindowsFeature DNS` on a `WindowsServer`; always null on a
   * client, overridden by `WindowsServer`.
   */
  getDnsServerRole(): import('./windows/server/dns/WindowsDnsServerRole').WindowsDnsServerRole | null { return null; }

  /**
   * DHCP Server role (PRD-Windows-Server.md §5 P8) — null until
   * `Install-WindowsFeature DHCP` on a `WindowsServer`; always null on a
   * client, overridden by `WindowsServer`.
   */
  getDhcpServerRole(): import('./windows/server/dhcp/WindowsDhcpServerRole').WindowsDhcpServerRole | null { return null; }

  /**
   * NPS (RADIUS) role (PRD-Windows-Server.md §5 P9) — null until
   * `Install-WindowsFeature NPAS` on a `WindowsServer`; always null on a
   * client, overridden by `WindowsServer`.
   */
  getNpsRole(): import('./windows/server/nps/WindowsNpsRole').WindowsNpsRole | null { return null; }

  /**
   * Web Server (IIS) role (PRD-Windows-Server.md §5 P11) — null until
   * `Install-WindowsFeature Web-Server` on a `WindowsServer`; always null
   * on a client, overridden by `WindowsServer`.
   */
  getIisRole(): import('./windows/server/iis/WindowsIisRole').WindowsIisRole | null { return null; }

  /**
   * Exchange organization membership (docs/PRD-Exchange.md §2.1 P1) —
   * null until `Install-ExchangeServer` on a `WindowsServer`; always null
   * on a client, overridden by `WindowsServer`.
   */
  getExchangeOrganizationName(): string | null { return null; }

  installExchangeServer(_organizationName: string, _roles?: readonly string[]): { ok: boolean; message: string } {
    return { ok: false, message: 'Install-ExchangeServer : Exchange Server setup cannot run on this computer.' };
  }

  getExchangeServer(_hostname?: string): import('./windows/server/exchange/ExchangeOrganization').ExchangeServerRecord | null { return null; }

  listExchangeServers(): import('./windows/server/exchange/ExchangeOrganization').ExchangeServerRecord[] { return []; }

  getMailboxStore(): import('./windows/server/exchange/MailboxStore').MailboxStore | null { return null; }

  enableMailbox(_identity: string): { ok: boolean; message: string } {
    return { ok: false, message: 'Enable-Mailbox : Exchange Server has not been installed on this computer.' };
  }

  newMailbox(_sam: string, _password: string): { ok: boolean; message: string } {
    return { ok: false, message: 'New-Mailbox : Exchange Server has not been installed on this computer.' };
  }

  disableMailbox(_identity: string): { ok: boolean; message: string } {
    return { ok: false, message: 'Disable-Mailbox : Exchange Server has not been installed on this computer.' };
  }

  removeMailbox(_identity: string): { ok: boolean; message: string } {
    return { ok: false, message: 'Remove-Mailbox : Exchange Server has not been installed on this computer.' };
  }

  getDistributionGroupStore(): import('./windows/server/exchange/DistributionGroupStore').DistributionGroupStore | null { return null; }

  newDistributionGroup(_sam: string, _type?: 'Distribution' | 'SecurityMailEnabled'): { ok: boolean; message: string } {
    return { ok: false, message: 'New-DistributionGroup : Exchange Server has not been installed on this computer.' };
  }

  setDistributionGroupPrimarySmtpAddress(_identity: string, _address: string): { ok: boolean; message: string } {
    return { ok: false, message: 'Set-DistributionGroup : Exchange Server has not been installed on this computer.' };
  }

  addDistributionGroupMember(_identity: string, _memberSam: string): { ok: boolean; message: string } {
    return { ok: false, message: 'Add-DistributionGroupMember : Exchange Server has not been installed on this computer.' };
  }

  getDistributionGroupMembers(_identity: string): string[] | null { return null; }

  deliverToRecipient(_recipientAddress: string, _from: string, _subject: string, _rawMessage: string, _receivedAt: number): import('./windows/server/exchange/MailboxStore').DeliverResult[] {
    return [{ delivered: false, reason: 'not-found' }];
  }

  getGlobalAddressList(): import('./windows/server/exchange/GlobalAddressList').GalEntry[] { return []; }

  resolveRecipientAddress(_query: string): string | null { return null; }

  newReceiveConnector(_def: import('./windows/server/exchange/TransportConnector').ReceiveConnectorDef): { ok: boolean; message: string } {
    return { ok: false, message: 'New-ReceiveConnector : Exchange Server has not been installed on this computer.' };
  }

  removeReceiveConnector(_name: string): { ok: boolean; message: string } {
    return { ok: false, message: 'Remove-ReceiveConnector : Exchange Server has not been installed on this computer.' };
  }

  getReceiveConnector(_name: string): import('./windows/server/exchange/TransportConnector').ReceiveConnectorDef | null { return null; }

  listReceiveConnectors(): import('./windows/server/exchange/TransportConnector').ReceiveConnectorDef[] { return []; }

  newSendConnector(_def: import('./windows/server/exchange/TransportConnector').SendConnectorDef): { ok: boolean; message: string } {
    return { ok: false, message: 'New-SendConnector : Exchange Server has not been installed on this computer.' };
  }

  getSendConnector(_name: string): import('./windows/server/exchange/TransportConnector').SendConnectorDef | null { return null; }

  listSendConnectors(): import('./windows/server/exchange/TransportConnector').SendConnectorDef[] { return []; }

  getTransportRuleStore(): import('./windows/server/exchange/TransportRuleEngine').TransportRuleStore | null { return null; }

  newTransportRule(_rule: import('./windows/server/exchange/TransportRuleEngine').TransportRule): { ok: boolean; message: string } {
    return { ok: false, message: 'New-TransportRule : Exchange Server has not been installed on this computer.' };
  }

  getTransportRule(_name: string): import('./windows/server/exchange/TransportRuleEngine').TransportRule | null { return null; }

  listTransportRules(): import('./windows/server/exchange/TransportRuleEngine').TransportRule[] { return []; }

  getMessageTrackingLog(): import('./windows/server/exchange/MessageTrackingLog').MessageTrackingLog | null { return null; }

  queryMessageTracking(_filter: import('./windows/server/exchange/MessageTrackingLog').TrackingFilter): import('./windows/server/exchange/MessageTrackingLog').TrackingEntry[] { return []; }

  getDeliveryQueue(): import('@/network/smtp/queue').DeliveryQueue | null { return null; }

  getAutodiscoverResponse(_emailAddress: string): import('./windows/server/exchange/Autodiscover').AutodiscoverResponse | null { return null; }

  addMailboxPermission(_identity: string, _user: string): { ok: boolean; message: string } {
    return { ok: false, message: 'Add-MailboxPermission : Exchange Server has not been installed on this computer.' };
  }

  addRecipientPermission(_identity: string, _trustee: string): { ok: boolean; message: string } {
    return { ok: false, message: 'Add-RecipientPermission : Exchange Server has not been installed on this computer.' };
  }

  getMailboxPermissions(_identity: string, _rights: 'FullAccess' | 'SendAs'): string[] { return []; }

  userHasMailboxAccess(_identity: string, _userSam: string, _rights: 'FullAccess' | 'SendAs'): boolean { return false; }

  getMailboxContentsAsUser(_identity: string, _requestingUserSam: string): readonly import('./windows/server/exchange/MailboxStore').StoredMailItem[] | null { return null; }

  newJournalRule(_journalEmailAddress: string): { ok: boolean; message: string } {
    return { ok: false, message: 'New-JournalRule : Exchange Server has not been installed on this computer.' };
  }

  getJournalRule(): import('./windows/server/exchange/TransportRuleEngine').TransportRule | null { return null; }

  newDatabaseAvailabilityGroup(_name: string): { ok: boolean; message: string } {
    return { ok: false, message: 'New-DatabaseAvailabilityGroup : Exchange Server has not been installed on this computer.' };
  }

  addDatabaseAvailabilityGroupServer(_dagName: string, _server: string): { ok: boolean; message: string } {
    return { ok: false, message: 'Add-DatabaseAvailabilityGroupServer : Exchange Server has not been installed on this computer.' };
  }

  addMailboxDatabaseCopy(_dagName: string, _database: string, _server: string): { ok: boolean; message: string } {
    return { ok: false, message: 'Add-MailboxDatabaseCopy : Exchange Server has not been installed on this computer.' };
  }

  updateMailboxDatabaseCopy(_dagName: string, _database: string, _server: string): { ok: boolean; message: string } {
    return { ok: false, message: 'Update-MailboxDatabaseCopy : Exchange Server has not been installed on this computer.' };
  }

  getMailboxDatabaseCopyStatus(_dagName: string, _database?: string): import('./windows/server/exchange/DatabaseAvailabilityGroup').MailboxDatabaseCopy[] { return []; }

  testServiceHealth(): import('./WindowsServer').ServiceHealthCheck[] { return []; }

  testMailflow(fromIdentity: string, toIdentity: string): import('./WindowsServer').MailflowTestResult {
    return { success: false, fromMailbox: fromIdentity, toMailbox: toIdentity, latencyMs: 0, failureReason: 'Exchange Server has not been installed on this computer.' };
  }

  /**
   * AD CS (Certificate Services) role (PRD-Windows-Server-Advanced.md §5
   * P13) — null until `Install-WindowsFeature AD-Certificate` on a
   * `WindowsServer`; always null on a client, overridden by `WindowsServer`.
   */
  getAdcsRole(): import('./windows/server/adcs/CaRole').WindowsAdcsRole | null { return null; }

  /**
   * DFS Namespaces role (PRD-Windows-Server-Advanced.md §5 P16) — null
   * until `Install-WindowsFeature FS-DFS-Namespace` on a `WindowsServer`;
   * always null on a client, overridden by `WindowsServer`.
   */
  getDfsNamespaceRole(): import('./windows/server/dfs/DfsNamespace').DfsNamespaceRegistry | null { return null; }

  /**
   * DFS Replication role (PRD-Windows-Server-Advanced.md §5 P16) — null
   * until `Install-WindowsFeature FS-DFS-Replication` on a `WindowsServer`
   * (also gates the TCP/5722 listener below); always null on a client,
   * overridden by `WindowsServer`.
   */
  getDfsrRole(): import('./windows/server/dfs/DfsReplicationGroup').WindowsDfsrRole | null { return null; }

  /**
   * WSFC cluster membership (PRD-Windows-Server-Advanced.md §5 P18) — null
   * until `New-Cluster` succeeds on a `WindowsServer`; always null on a
   * client, overridden by `WindowsServer`.
   */
  getClusterRole(): import('./windows/server/cluster/ClusterService').ClusterService | null { return null; }

  /**
   * WSUS role (PRD-Windows-Server-Advanced.md §5 P19) — null until
   * `Install-WindowsFeature UpdateServices` on a `WindowsServer`; always
   * null on a client, overridden by `WindowsServer`.
   */
  getWsusRole(): import('./windows/server/wsus/WsusRole').WindowsWsusRole | null { return null; }

  /**
   * Print and Document Services role (PRD-Windows-Server-Advanced.md §5
   * P20) — null until `Install-WindowsFeature Print-Services` on a
   * `WindowsServer`; always null on a client, overridden by `WindowsServer`.
   */
  getPrintServerRole(): import('./windows/server/print/PrintServerRole').WindowsPrintServerRole | null { return null; }

  readonly bitLocker: BitLockerVolumes = new BitLockerVolumes({
    letters: () => this.fs.localDriveLetters(),
    label: (letter) => this.fs.getVolumeLabel(letter),
    capacityBytes: (letter) => this.fs.getDriveCapacity(letter),
    usedBytes: (letter) => this.fs.withoutInspection(() => this.fs.getUsedSpace(letter)),
    inUse: (letter) => this.fs.isDirectoryInUse(`${letter}:\\`),
    nowMs: () => this.getSystemClockMs(),
    log: (eventId, message) => { this.eventLog.writeEventLog(BITLOCKER_LOG, BITLOCKER_PROVIDER, eventId, 'Information', message); },
  });

  hasBitLocker(): boolean {
    const features = this.getRoleManager();
    return features === null || features.isInstalled('BitLocker');
  }

  private runManageBde(args: string[]): string {
    if (!this.hasBitLocker()) return `'manage-bde' is not recognized as an internal or external command,\noperable program or batch file.`;
    const run = runManageBde(this.bitLocker, args, {
      build: this.identity.kernel.release, elevated: this.userMgr.isCurrentUserAdmin(),
    });
    this.commandExitStatus = run.exitCode;
    return run.output;
  }

  readonly power: WindowsPowerControl = new WindowsPowerControl({
    computer: () => this.hostname.toUpperCase(),
    user: () => `${this.getEnvVars().get('USERDOMAIN') ?? this.hostname.toUpperCase()}\\${this.userMgr.currentUser}`,
    exercisePrivilege: (use) => this.exercisePrivilege(use),
    record: (eventId, message) => { this.eventLog.writeEventLog('System', 'User32', eventId, 'Information', message); },
    runRemote: (computer, line) => {
      const outcome = this.runRemoteCommand(computer, line);
      return { ok: outcome.ok, output: outcome.ok ? outcome.output : outcome.error };
    },
    requestedRemotely: () => ['network', 'remote-interactive'].includes(this.currentLogon()),
    signOut: () => this.rdpCommand((ctx) => cmdLogoff(ctx, [])),
    apply: (kind) => {
      for (const session of this.rdp.sessions.list()) if (session.sessionId > CONSOLE_SESSION_ID) this.logoffRdpSession(session.sessionId);
      this.getTcpStack().abortEveryConnection();
      this.powerOff();
      if (kind === 'restart') this.powerOn();
    },
    schedule: (run, ms) => this.hostTimers.setTimeout(run, ms),
    cancel: (timer) => { this.hostTimers.clear(timer); },
  });

  readonly updateAgent: WindowsUpdateAgent = new WindowsUpdateAgent({
    registry: this.registry,
    tcp: () => this.getTcpStack(),
    resolve: (name) => this.resolveHostnameSync(name)?.toString() ?? null,
    identity: () => ({ computer: this.hostname, operatingSystem: this.identity.os.prettyName }),
    nowMs: () => this.simulatedDate().getTime(),
    localTime: (atMs) => {
      const local = ZonedDate.in(atMs, this.identity.timezone);
      return { weekday: local.getDay(), hour: local.getHours() };
    },
    isAdmin: () => this.userMgr.isCurrentUserAdmin(),
    startService: (name) => {
      const refusal = this.svcMgr.startRefusal(name, true);
      if (refusal === ServiceControlError.ServiceAlreadyRunning) return true;
      return refusal === ServiceControlError.None && this.svcMgr.startService(name, true) === '';
    },
    readFile: (path) => {
      const file = this.fs.readFile(path);
      return file.ok ? file.content ?? '' : null;
    },
    writeFile: (path, content) => {
      this.fs.mkdirp(path.slice(0, path.lastIndexOf('\\')));
      this.fs.createFile(path, content);
    },
    record: (eventId, message, data) => {
      this.eventLog.writeEventLog('System', 'Microsoft-Windows-WindowsUpdateClient', eventId, 'Information', message, data);
    },
    refreshDefinitions: () => { this.defender.updateDefinitions('InternalDefinitionUpdateServer'); },
    restart: () => { this.power.restartForUpdates(); },
  });

  private shadowCopyStore: ShadowCopyStore | null = null;

  get shadowCopies(): ShadowCopyStore {
    this.shadowCopyStore ??= new ShadowCopyStore(this.fs, () => this.simulatedDate().getTime());
    return this.shadowCopyStore;
  }

  protected hasImageBackup(): boolean { return false; }

  private shadowCopyMachine(): VssadminMachine {
    return {
      shadows: this.shadowCopies,
      isAdmin: this.userMgr.isCurrentUserAdmin(),
      isServer: this.getWindowsEdition() === 'server',
      volumes: this.fs.listDrives(),
      localTime: (ms) => ZonedDate.in(ms, this.identity.timezone),
    };
  }

  private imageBackupMachine(): WbadminMachine {
    return {
      backup: new WindowsImageBackup({
        fs: this.fs,
        shadows: this.shadowCopies,
        systemState: new WindowsSystemState(this.registry, () => this.userMgr),
        hostname: () => this.hostname.toUpperCase(),
        nowMs: () => this.simulatedDate().getTime(),
      }),
      mayBackUp: this.userMgr.isCurrentUserAdmin(),
      localTime: (ms) => ZonedDate.in(ms, this.identity.timezone),
      nowMs: () => this.simulatedDate().getTime(),
      requestRestart: () => { this.power.restartForUpdates(); },
    };
  }

  private localFileActor(): FileActor {
    const user = this.userMgr.currentUser || 'Administrator';
    const host = this.powerShellHostPids.at(-1);
    return {
      user: this.userMgr.qualifiedAccountName(user) ?? user,
      process: `${host === undefined ? 'C:\\Windows\\System32\\cmd.exe' : 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'}`,
      pid: host ?? this.procMgr.getProcessesByName('cmd.exe')[0]?.pid ?? 0,
    };
  }

  readonly defender: DefenderEngine = new DefenderEngine({
    registry: this.registry,
    files: () => this.fs,
    serviceRunning: () => this.svcMgr.getService(DEFENDER_SERVICE)?.state === 'Running',
    tamperProtected: () => this.getDeviceType() !== 'windows-server',
    factoryDefinitionsMs: () => firstReleaseMs(currentBuild(this.registry)),
    nowMs: () => this.simulatedDate().getTime(),
    minuteOfDay: (atMs) => {
      const local = ZonedDate.in(atMs, this.identity.timezone);
      return { weekday: local.getDay(), minute: local.getHours() * 60 + local.getMinutes() };
    },
    actor: () => this.localFileActor(),
    record: ({ id, level, message }) => { this.eventLog.writeEventLog(DEFENDER_LOG, DEFENDER_SOURCE, id, level, message); },
    definitionSources: {
      InternalDefinitionUpdateServer: (current) => this.updateAgent.intranetDefinitions(current),
      MicrosoftUpdateServer: () => this.updateAgent.publicDefinitions(),
      MMPC: () => this.updateAgent.publicDefinitions(),
    },
  });

  private runMpCmdRun(args: string[]): string {
    const { output, exitCode } = cmdMpCmdRun({
      engine: this.defender, isAdmin: this.userMgr.isCurrentUserAdmin(), logFolder: this.getEnvVars().get('TEMP') ?? 'C:\\Windows\\Temp', resolvePath: (path) => this.fs.normalizePath(path, this.cwd),
    }, args);
    this.commandExitStatus = exitCode;
    return output;
  }

  /** Get the process manager (for PowerShellExecutor and other integrations) */
  getProcessManager(): WindowsProcessManager { return this.procMgr; }

  /** Adapts this device to `WinRunas.ts`'s narrow `RunasHost` contract. */
  private runasHost(): RunasHost {
    return {
      getUser: (name) => this.userMgr.getUser(name) ?? this.getDomainUserForRunas(name),
      getCurrentUser: () => this.userMgr.currentUser,
      setCurrentUser: (name) => this.setCurrentUser(name),
      executeCmdCommand: async (command) => {
        const previousElevation = this.logonElevation;
        this.logonElevation = 'filtered';
        try {
          return await this.executeCmdCommand(command);
        } finally {
          this.logonElevation = previousElevation;
        }
      },
      onLogon: (userName, subject) => {
        this.getBus().publish({
          topic: 'windows.account.logon',
          payload: { deviceId: this.id, account: userName, success: true, logonType: 2 },
        });
        // 4648 (PRD-Winlogon.md §2.1 P5) — real explicit-credentials
        // logon, dynamically generated with the actual caller/target
        // pair instead of the one static demo entry seeded at boot.
        this.getBus().publish({
          topic: 'windows.account.explicit-credentials',
          payload: { deviceId: this.id, subject, target: userName },
        });
      },
    };
  }

  /**
   * `runas /user:DOMAIN\sam` — the local WindowsUserManager only knows
   * local accounts. When this device is itself the DC (its own
   * DirectoryStore is right here, no network round-trip needed), a
   * domain-qualified name matching its own domain is resolved against
   * the real directory instead of being unconditionally "not recognized".
   * A name qualified with a *different* domain is checked as a real
   * cross-realm Kerberos referral request against this device's own DC
   * (`crossRealmRunasCheck`) — that DC's own real `TrustRegistry` is the
   * sole authority on whether it succeeds.
   */
  private getDomainUserForRunas(name: string): RunasUserLookup | undefined {
    const backslash = name.indexOf('\\');
    if (backslash === -1) return undefined;
    const domainPart = name.slice(0, backslash);
    const sam = name.slice(backslash + 1);
    const store = this.getDirectoryStore();
    const ownNetbiosName = store?.netbiosName ?? this.domainMembership?.netbiosName;
    if (ownNetbiosName && domainPart.toUpperCase() === ownNetbiosName.toUpperCase()) {
      if (store === null && this.domainMembership) {
        const account = readDomainAccount(this.getTcpStack(), { computerName: this.getHostname(), membership: this.servedDomainMembership() ?? this.domainMembership }, sam);
        return account ? { name: sam, enabled: account.enabled } : undefined;
      }
      const u = store?.getUser(sam);
      return u ? { name: sam, enabled: u.enabled } : undefined;
    }
    return this.crossRealmRunasCheck(domainPart, sam);
  }

  /**
   * `runas /user:<foreign-realm>\<sam>` on a domain-joined machine
   * (docs — scenario-ad-trust-relationships gap 2): performs a genuine
   * AS-REQ (as this computer's own machine account) then a TGS-REQ with
   * `targetRealm = <foreign-realm>` against this device's own DC —
   * exactly the real inter-realm referral request a workstation's KDC
   * chase produces (`KdcSession.handleTgsReq`'s `isOutboundReferral`
   * branch, which only succeeds if that DC's own `TrustRegistry` actually
   * has a matching Outbound/Bidirectional trust — real 4769 auditing on
   * that DC included). Documented simplification: this does not chase the
   * referral all the way to the foreign realm's own KDC to fully
   * authenticate as `sam` there — verifying the real referral succeeds is
   * as far as this simulator's cross-realm model goes.
   */
  private crossRealmRunasCheck(targetRealm: string, sam: string): RunasUserLookup | undefined {
    if (!this.domainMembership) return undefined;
    const kdcConn = dialKdc(this.getTcpStack(), (this.servedDomainMembership() ?? this.domainMembership).dcAddress);
    if (!kdcConn.ok || !kdcConn.client) return undefined;
    const ownSam = `${this.hostname}$`;
    const realm = this.domainMembership.dnsName.toUpperCase();
    const asResult = kdcConn.client.asExchange(ownSam, this.domainMembership.machineSecret, realm);
    if (!asResult.ok || !asResult.ticket || !asResult.sessionKey) return undefined;
    const cname = principalName(PrincipalNameType.NT_PRINCIPAL, ownSam);
    const tgsResult = kdcConn.client.tgsExchange(asResult.ticket, asResult.sessionKey, cname, realm, ownSam, targetRealm.toLowerCase());
    if (!tgsResult.ok) return undefined;
    return { name: sam, enabled: true };
  }

  /**
   * `runas` — non-interactive path (no password prompt: this is
   * `device.executeCommand()`, with no terminal to prompt through). The
   * real, password-verified interactive prompt lives in
   * `WindowsTerminalSession` (PRD-Nslookup-Dig-Rndc-Runas.md P11), which
   * calls {@link runAsUserVerified} after collecting and checking the
   * password via the same masked-prompt mechanism SSH's top-level password
   * challenge already uses.
   */
  private async cmdRunas(args: string[]): Promise<string> {
    return runRunasNonInteractive(this.runasHost(), args);
  }

  /** Runs `command` as `userName` — called by `WindowsTerminalSession` once the password has already been verified via `checkPassword`/`tryDomainAuth`. A domain-qualified `userName` also acquires a real Kerberos TGT, so `klist` sees it afterward — acquired only once `runAsUser` (and its internal `setCurrentUser` impersonate/revert, which always drops any cached ticket) has fully returned, matching `logonDomain`'s cache-survives-the-call contract. */
  async runAsUserVerified(userName: string, command: string, password?: string): Promise<string> {
    if (password !== undefined && this.domainMembership) {
      const parsed = parseDomainQualifiedUser(userName, this.domainMembership);
      if (parsed) {
        const output = await runAsUser(this.runasHost(), parsed.sam, command);
        this.acquireKerberosTgt(parsed.sam, password);
        return output;
      }
    }
    return runAsUser(this.runasHost(), userName, command);
  }

  /** `runas /netonly` — real semantics simplified to "run as the caller" (PRD-Nslookup-Dig-Rndc-Runas.md §2.2): the target account is never verified locally or switched into. */
  async runNetOnlyCommand(command: string): Promise<string> {
    return runAsUser(this.runasHost(), this.userMgr.currentUser, command);
  }

  /** `runas /savecred` vault passthrough — used by `WindowsTerminalSession` to skip re-prompting once a credential has been saved. */
  getSavedRunasCredential(userName: string): string | null {
    return this.userMgr.getSavedCredential(userName);
  }

  saveRunasCredential(userName: string, password: string): void {
    this.userMgr.saveCredential(userName, password);
  }

  /** Real TCP connect+close reachability probe, used by `nltest /dsgetdc:` — not a topology shortcut. */
  private probeTcpReachable(address: string, port: number): boolean {
    const socket = this.getTcpStack().connectNow(address, port);
    if (!socket) return false;
    socket.close();
    return true;
  }

  /** `netdom join`/`netdom trust`/`netdom verify` — cmd-level equivalents of `Add-Computer -DomainName`/`New-ADTrust`/`Test-ComputerSecureChannel`, same real wire dialogue underneath. */
  /**
   * A collector-side lookup (docs/PRD-Wecutil.md §2.1 P4): the first
   * `Enabled` `SourceInitiated` subscription whose `Query` matches
   * `(logName, eventId)`, provided `Wecsvc` is actually running — never
   * a match against a subscription nobody would currently service.
   */
  findMatchingActiveWecSubscription(logName: string, eventId: number): WecSubscription | null {
    if (this.svcMgr.getService('Wecsvc')?.state !== 'Running') return null;
    for (const sub of this.wecSubscriptions.values()) {
      if (!sub.enabled) continue;
      if (sub.query.logName && sub.query.logName.toLowerCase() !== logName.toLowerCase()) continue;
      if (sub.query.eventIds.length > 0 && !sub.query.eventIds.includes(eventId)) continue;
      return sub;
    }
    return null;
  }

  /**
   * Collector-side landing point for a real `wecPush` (docs/PRD-Wecutil.md
   * §2.1 P4), invoked by `WinRmServerHandler` once the pushing source has
   * authenticated. Materializes into this device's own `ForwardedEvents`
   * log with `MachineName` set to the real source, via the same
   * `writeEventLog()` every other event on this device already goes
   * through (no second, forwarding-only code path).
   */
  receiveForwardedEvent(subscriptionId: string, sourceMachine: string, event: {
    eventId: number; timeGenerated: string; message: string; sourceLogName: string;
  }): { ok: boolean; message: string } {
    const sub = this.wecSubscriptions.get(subscriptionId);
    if (!sub || !sub.enabled) return { ok: false, message: `The specified subscription "${subscriptionId}" does not exist or is disabled.` };
    this.eventLog.writeEventLog(
      sub.logFile, event.sourceLogName, event.eventId, 'Information',
      event.message, { MachineName: sourceMachine },
    );
    return { ok: true, message: '' };
  }

  /**
   * Source-side hook (docs/PRD-Wecutil.md §2.1 P4), fired after every
   * local `writeEventLog()`: finds domain-joined collectors reachable on
   * the network with a matching active subscription and pushes the event
   * to each, by a real dial per event (§1.3 — same one-shot pattern as
   * `Send-MailMessage`). A local write never blocks on this — exactly
   * like real Windows, which never fails a local audit write because a
   * forwarding collector happens to be unreachable.
   *
   * Discovery of "which machines are collectors" and their IP is an
   * in-process `EquipmentRegistry` scan (the same established precedent
   * ARP/DNS/`netdom query dc` already use) rather than a simulation of
   * the GPO `SubscriptionManager` push that would normally tell a real
   * source where to forward — out of scope, documented in
   * docs/PRD-Wecutil.md §2.2.
   */
  private tryForwardMatchingEvent(logName: string, entry: EventLogEntry): void {
    if (!this.domainMembership) return;
    const myRealm = this.domainMembership.dnsName.toLowerCase();
    for (const eq of EquipmentRegistry.getInstance().getAll()) {
      if (eq === this || !(eq instanceof WindowsPC)) continue;
      const collectorMembership = eq.getDomainMembership();
      if (!collectorMembership || collectorMembership.dnsName.toLowerCase() !== myRealm) continue;
      const sub = eq.findMatchingActiveWecSubscription(logName, entry.eventId);
      if (!sub) continue;
      const collectorIp = eq.getPorts().map(p => p.getIPAddress()).find((ip): ip is IPAddress => ip !== null);
      if (!collectorIp) continue;
      pushForwardedEvent({
        tcpStack: this.getTcpStack(),
        targetIp: collectorIp.toString(),
        // UPN form ("<hostname>$@<realm>") — `tryDomainAuth`'s
        // `parseDomainQualifiedUser` requires an explicit domain
        // qualifier (NetBIOS\ or @dns); a bare "<hostname>$" isn't a
        // recognized form even though it's a valid Kerberos principal.
        username: `${this.hostname}$@${this.domainMembership.dnsName}`,
        password: this.domainMembership.machineSecret,
        workstation: this.hostname,
        subscriptionId: sub.subscriptionId,
        sourceMachine: this.hostname,
        event: { eventId: entry.eventId, timeGenerated: entry.timeGenerated.toISOString(), message: entry.message, sourceLogName: logName },
      });
    }
  }

  /**
   * `wecutil` (docs/PRD-Wecutil.md) — Windows Event Collector CLI.
   * P1: `qc` only. P3 adds `cs`/`gs`/`ds`/`es`/`rs`/`ss`.
   */
  private cmdWecutil(args: string[]): string {
    const sub = (args[0] ?? '').toLowerCase();
    const rest = args.slice(1);
    if (sub === 'qc') return this.cmdWecutilQc(rest);
    if (sub === 'cs') return this.cmdWecutilCs(rest);
    if (sub === 'gs') return this.cmdWecutilGs(rest);
    if (sub === 'ds') return this.cmdWecutilDs(rest);
    if (sub === 'es') return this.cmdWecutilEs();
    if (sub === 'rs') return this.cmdWecutilRs(rest);
    if (sub === 'ss') return this.cmdWecutilSs(rest);
    return `wecutil: '${sub || ''}' is not a valid sub-command. Valid sub-commands are: es, gs, gr, ss, cs, rs, ds, qc.`;
  }

  /**
   * `wecutil cs <path>` (docs/PRD-Wecutil.md §2.1 P3) — reads the
   * subscription XML from this machine's own filesystem (the file a
   * prior `Out-File`/`scp` already wrote there) and registers it in
   * `wecSubscriptions`, keyed by `SubscriptionId`.
   */
  private cmdWecutilCs(args: string[]): string {
    const path = args[0];
    if (!path) return 'wecutil: cs: missing <FilePath>.';
    const abs = this.fs.normalizePath(path, this.getCwd());
    const read = this.fs.readFile(abs);
    if (!read.ok || read.content === undefined) {
      return `Error querying for the source file (Error = 2). File "${path}"`;
    }
    const parsed = parseSubscriptionXml(read.content);
    if (!parsed.ok) return `wecutil: ${parsed.error}`;
    if (this.wecSubscriptions.has(parsed.subscription.subscriptionId)) {
      return `Subscription "${parsed.subscription.subscriptionId}" already exists.`;
    }
    this.wecSubscriptions.set(parsed.subscription.subscriptionId, parsed.subscription);
    // Real Wecsvc auto-starts on the first configured subscription
    // (Microsoft docs) rather than requiring a separate `wecutil qc`
    // first — mirrored here so `cs` alone is enough to make the
    // subscription observably Active (§1.3 same effect as `qc`, §2.1 P1).
    // Real `wecutil qc`/`cs` also enables the WinRM HTTP listener the
    // subscription is pushed over (Microsoft docs: "enabling the ability
    // to receive HTTP requests") — without it, a source's real dial to
    // this collector's port 5985 would be refused at negotiate.
    this.svcMgr.setStartType('Wecsvc', 'Automatic', true);
    this.svcMgr.startService('Wecsvc', true);
    this.winrm.enable();
    return `Subscription "${parsed.subscription.subscriptionId}" created successfully.`;
  }

  /**
   * `wecutil gs <SubscriptionId>` — a subscription is `Active` only when
   * it is `Enabled` *and* `Wecsvc` is actually running (§2.1 P1/P3) —
   * never a status independent of the real service state.
   */
  private cmdWecutilGs(args: string[]): string {
    const id = args[0];
    if (!id) return 'wecutil: gs: missing <SubscriptionId>.';
    const sub = this.wecSubscriptions.get(id);
    if (!sub) return `The specified subscription "${id}" does not exist.`;
    const wecsvcRunning = this.svcMgr.getService('Wecsvc')?.state === 'Running';
    const active = sub.enabled && wecsvcRunning;
    const status = active ? 'Active' : 'Disabled';
    return [
      `Subscription Id: ${sub.subscriptionId}`,
      `SubscriptionType: ${sub.subscriptionType}`,
      `Description: ${sub.description}`,
      `Enabled: ${sub.enabled}`,
      `Status: ${status}`,
      `RunTimeStatus: ${active ? 'Active' : 'Disabled'}`,
      `LogFile: ${sub.logFile}`,
    ].join('\n');
  }

  private cmdWecutilDs(args: string[]): string {
    const id = args[0];
    if (!id) return 'wecutil: ds: missing <SubscriptionId>.';
    if (!this.wecSubscriptions.has(id)) return `The specified subscription "${id}" does not exist.`;
    this.wecSubscriptions.delete(id);
    return '';
  }

  private cmdWecutilEs(): string {
    return [...this.wecSubscriptions.keys()].join('\n');
  }

  /**
   * `wecutil rs <SubscriptionId>` — real `wecutil` retries delivery of
   * queued-but-undelivered events. This simulator pushes each event
   * synchronously, by real dial, the moment it is generated (§1.3 —
   * same one-shot-dial pattern as `Send-MailMessage`) — there is never a
   * pending queue to retry, so `rs` is an honest no-op, not a silent
   * fake success (docs/PRD-Wecutil.md §2.2, same treatment as
   * `repadmin /queue`).
   */
  private cmdWecutilRs(args: string[]): string {
    const id = args[0];
    if (!id) return 'wecutil: rs: missing <SubscriptionId>.';
    if (!this.wecSubscriptions.has(id)) return `The specified subscription "${id}" does not exist.`;
    return `No events are queued for retry on subscription "${id}" (this simulator forwards synchronously — see PRD-Wecutil.md §2.2).`;
  }

  /**
   * `wecutil ss <SubscriptionId> [/e:true|false] [/l:<LogFile>]` — only
   * the enabled toggle and log-file target are supported (§2.2, the rest
   * of the real flag surface is out of scope).
   */
  private cmdWecutilSs(args: string[]): string {
    const id = args[0];
    if (!id) return 'wecutil: ss: missing <SubscriptionId>.';
    const sub = this.wecSubscriptions.get(id);
    if (!sub) return `The specified subscription "${id}" does not exist.`;
    for (const arg of args.slice(1)) {
      const m = /^\/([a-z]+):(.*)$/i.exec(arg);
      if (!m) continue;
      const key = m[1].toLowerCase();
      if (key === 'e') sub.enabled = m[2].toLowerCase() === 'true';
      else if (key === 'l') sub.logFile = m[2];
    }
    return '';
  }

  /**
   * `wecutil qc [/q|/quiet]` (docs/PRD-Wecutil.md §2.1 P1) — sets Wecsvc
   * to Automatic and starts it, the exact same two effects a plain
   * `Set-Service -StartupType Automatic; Start-Service` already produce
   * generically (§1.3) — no duplicate service-state logic here.
   */
  private cmdWecutilQc(_args: string[]): string {
    const isAdmin = this.userMgr.isCurrentUserAdmin();
    if (!isAdmin) return 'Access is denied.\nThe command failed to complete successfully.';
    this.svcMgr.setStartType('Wecsvc', 'Automatic', isAdmin);
    const err = this.svcMgr.startService('Wecsvc', isAdmin);
    if (err && !err.includes('already running')) {
      return `${err}\nThe command failed to complete successfully.`;
    }
    this.winrm.enable();
    return [
      'Windows Event Collector service was configured to start automatically with the Wecsvc service.',
      'The subscriptions store has been created.',
      'Windows Event Collector service is now configured correctly.',
    ].join('\n');
  }

  private cmdNetdom(args: string[]): string {
    const sub = args[0]?.toLowerCase();
    if (sub === 'trust') return this.cmdNetdomTrust(args.slice(1));
    if (sub === 'verify') return this.cmdNetdomVerify(args.slice(1));
    if (sub === 'reset') return this.cmdNetdomReset(args.slice(1));
    if (sub === 'resetpwd') return this.cmdNetdomResetpwd(args.slice(1));
    if (sub === 'remove') return this.cmdNetdomRemove(args.slice(1));
    if (sub === 'renamecomputer') return this.cmdNetdomRenameComputer(args.slice(1));
    if (sub === 'computername') return this.cmdNetdomComputerName(args.slice(1));
    if (sub === 'add') return this.cmdNetdomAdd(args.slice(1));
    if (sub === 'query') return this.cmdNetdomQuery(args.slice(1));
    if (args.length === 0 || sub !== 'join') {
      return 'NETDOM JOIN /Domain:<Domain> /UserD:<User> /PasswordD:<Password> [/Server:<DC>]';
    }
    let domain = '';
    let server = '';
    let userD = '';
    let passwordD = '';
    for (const arg of args.slice(1)) {
      const m = /^\/([a-z]+):(.*)$/i.exec(arg);
      if (!m) continue;
      const key = m[1].toLowerCase();
      if (key === 'domain') domain = m[2];
      else if (key === 'server') server = m[2];
      else if (key === 'userd') userD = m[2];
      else if (key === 'passwordd') passwordD = m[2];
    }
    if (!domain || !userD) {
      return 'NETDOM JOIN /Domain:<Domain> /UserD:<User> /PasswordD:<Password> [/Server:<DC>]';
    }
    const dcAddress = server || this.domainControllerToJoin(domain);
    if (!dcAddress) {
      return `The specified domain either does not exist or could not be contacted.\nThe command failed to complete successfully.`;
    }
    const result = this.joinDomainNow(domain, dcAddress, userD, passwordD);
    if (!result.ok) return `${result.message}\nThe command failed to complete successfully.`;
    return `The computer name '${this.getHostname()}' has been successfully joined to the domain '${domain}'.\nThe command completed successfully.`;
  }

  /**
   * `netdom add <MachineName> /Domain:<Domain> /UserD:<User>
   * /PasswordD:<Password> [/OU:<OUPath>] [/Server:<DC>]` (docs/PRD-
   * Netdom.md §2.1 P8) — pre-stages a computer account without joining
   * THIS machine: the exact same real wire dialogue as `netdom join`
   * (`joinDomain()`, real Kerberos AS+TGS+AP-REQ, § 1.3 grounding), just
   * for a DIFFERENT machine name, and without ever assigning the result
   * to this device's own `domainMembership`.
   */
  private cmdNetdomAdd(args: string[]): string {
    let domain = '';
    let server = '';
    let userD = '';
    let passwordD = '';
    let ouPath: string | undefined;
    const positional: string[] = [];
    for (const arg of args) {
      const m = /^\/([a-z]+):(.*)$/i.exec(arg);
      if (!m) { if (!arg.startsWith('/')) positional.push(arg); continue; }
      const key = m[1].toLowerCase();
      if (key === 'domain') domain = m[2];
      else if (key === 'server') server = m[2];
      else if (key === 'userd') userD = m[2];
      else if (key === 'passwordd') passwordD = m[2];
      else if (key === 'ou') ouPath = m[2];
    }
    const machineName = positional[0] || '';
    if (!machineName || !domain || !userD) {
      return 'NETDOM ADD <MachineName> /Domain:<Domain> /UserD:<User> /PasswordD:<Password> [/OU:<OUPath>] [/Server:<DC>]';
    }
    const dcAddress = server || this.domainControllerToJoin(domain);
    if (!dcAddress) {
      return `The specified domain either does not exist or could not be contacted.\nThe command failed to complete successfully.`;
    }
    const result: DomainJoinResult = joinDomain({
      tcpStack: this.getTcpStack(), computerName: machineName, domainName: domain,
      dcAddress, credentialUser: userD, credentialPassword: passwordD, ouPath,
    });
    if (!result.ok) return `${result.message}\nThe command failed to complete successfully.`;
    return `The account for the workstation '${machineName}' has been successfully pre-created.\nThe command completed successfully.`;
  }

  /**
   * `netdom trust <TrustingDomain> /Domain:<TrustedDomain> [/Verify] |
   * netdom trust /d:<RemoteRealm> /Direction:<Inbound|Outbound|Bidirectional>
   * /Server:<RemoteDC> /UserD:<User> /PasswordD:<Password> [/Transitive:No]`
   * — cmd-level equivalent of `New-ADTrust`/`Get-ADTrust` (PRD-Windows-
   * Server-Advanced.md §5 P9). Real `netdom trust` accepts the trusted
   * domain as either a positional `TrustingDomain` + `/Domain:` pair
   * (the create/verify form) or the older `/d:` flag (this simulator's
   * original create-only form) — both map onto the same `DirectoryStore`
   * trust registry, no second implementation. `/Verify` doesn't create
   * anything: it just confirms an existing trust's secure channel, so it
   * looks the trust up instead of calling `newADTrust`. Server-only: a
   * no-op stub on a plain workstation.
   */
  private cmdNetdomTrust(args: string[]): string {
    let remoteRealm = '';
    let server = '';
    let userD = '';
    let passwordD = '';
    let direction: 'Inbound' | 'Outbound' | 'Bidirectional' = 'Bidirectional';
    let transitive = true;
    let verify = false;
    let removeTrust = false;
    let resetTrust = false;
    const positional: string[] = [];
    for (const arg of args) {
      const m = /^\/([a-z]+):(.*)$/i.exec(arg);
      if (!m) {
        const flag = arg.toLowerCase();
        if (flag === '/verify') { verify = true; continue; }
        if (flag === '/remove') { removeTrust = true; continue; }
        if (flag === '/reset') { resetTrust = true; continue; }
        if (flag === '/force') { continue; } // accepted, no additional observable effect (docs/PRD-Netdom.md §2.2)
        if (!arg.startsWith('/')) positional.push(arg);
        continue;
      }
      const key = m[1].toLowerCase();
      if (key === 'd' || key === 'domain') remoteRealm = m[2];
      else if (key === 'server') server = m[2];
      else if (key === 'userd') userD = m[2];
      else if (key === 'passwordd') passwordD = m[2];
      else if (key === 'direction' && (m[2] === 'Inbound' || m[2] === 'Outbound' || m[2] === 'Bidirectional')) direction = m[2];
      else if (key === 'transitive') transitive = m[2].toLowerCase() !== 'no';
    }
    const trustingDomain = positional[0] ?? '';

    if (verify) {
      if (!remoteRealm) {
        return 'NETDOM TRUST <TrustingDomain> /Domain:<TrustedDomain> /Verify';
      }
      const store = this.getDirectoryStore();
      if (!store) return 'The trust could not be verified. This computer is not a domain controller.\nThe command failed to complete successfully.';
      const trust = store.getTrust(remoteRealm);
      if (!trust) return `The secure channel between '${trustingDomain || store.dnsName}' and '${remoteRealm}' was not verified.\nThe command failed to complete successfully.`;
      return `The secure channel from '${trustingDomain || store.dnsName}' to the domain '${remoteRealm}' has been verified.\nThe command completed successfully.`;
    }

    if (removeTrust) {
      if (!remoteRealm) return 'NETDOM TRUST <TrustingDomain> /Domain:<TrustedDomain> /Remove [/Server:<RemoteDC> /UserD:<User> /PasswordD:<Password>]';
      const server2_ = this as unknown as { removeADTrust?: (r: string, s?: string, u?: string, p?: string) => { ok: boolean; message: string } };
      if (typeof server2_.removeADTrust !== 'function') {
        return 'The trust could not be removed. This computer is not a domain controller.\nThe command failed to complete successfully.';
      }
      const result = server2_.removeADTrust(remoteRealm, server || undefined, userD || undefined, passwordD || undefined);
      if (!result.ok) return `${result.message}\nThe command failed to complete successfully.`;
      return `The trust with '${remoteRealm}' has been successfully removed.\nThe command completed successfully.`;
    }

    if (resetTrust) {
      if (!remoteRealm) return 'NETDOM TRUST <TrustingDomain> /Domain:<TrustedDomain> /Reset [/Server:<RemoteDC> /UserD:<User> /PasswordD:<Password>]';
      const server3_ = this as unknown as { resetADTrust?: (r: string, s?: string, u?: string, p?: string) => { ok: boolean; message: string } };
      if (typeof server3_.resetADTrust !== 'function') {
        return 'The trust could not be reset. This computer is not a domain controller.\nThe command failed to complete successfully.';
      }
      const result = server3_.resetADTrust(remoteRealm, server || undefined, userD || undefined, passwordD || undefined);
      if (!result.ok) return `${result.message}\nThe command failed to complete successfully.`;
      return `The trust with '${remoteRealm}' has been successfully reset.\nThe command completed successfully.`;
    }

    if (!remoteRealm || !server || !userD) {
      return 'NETDOM TRUST /d:<RemoteRealm> /Server:<RemoteDC> /UserD:<User> /PasswordD:<Password> [/Direction:<Inbound|Outbound|Bidirectional>] [/Transitive:No]';
    }
    const server_ = this as unknown as { newADTrust?: (r: string, s: string, d: typeof direction, t: boolean, u: string, p: string) => { ok: boolean; message: string } };
    if (typeof server_.newADTrust !== 'function') {
      return 'The trust could not be established. This computer is not a domain controller.\nThe command failed to complete successfully.';
    }
    const result = server_.newADTrust(remoteRealm, server, direction, transitive, userD, passwordD);
    if (!result.ok) return `${result.message}\nThe command failed to complete successfully.`;
    return `The trust with '${remoteRealm}' has been successfully established.\nThe command completed successfully.`;
  }

  /**
   * `netdom verify <MachineName> [/Domain:<Domain>]` (docs/PRD-Netdom.md
   * §2.1 P1) — verifies the LOCAL machine's own secure channel to its
   * domain via `testSecureChannel()` (§ 1.3 grounding: same primitive
   * `Test-ComputerSecureChannel` already uses, no second implementation).
   * `MachineName`/`/Domain:` are accepted (real `netdom verify` can
   * target a remote machine given credentials) but only checked against
   * this machine's own hostname/domain — this simulator has no remote
   * dial for a THIRD machine's secure channel, only its own.
   */
  private cmdNetdomVerify(args: string[]): string {
    let domain = '';
    const positional: string[] = [];
    for (const arg of args) {
      const m = /^\/([a-z]+):(.*)$/i.exec(arg);
      if (!m) { if (!arg.startsWith('/')) positional.push(arg); continue; }
      if (m[1].toLowerCase() === 'domain') domain = m[2];
    }
    const machineName = positional[0] || this.getHostname();
    if (!this.domainMembership) {
      return `The secure channel between the workstation and the primary domain failed.\nThe command failed to complete successfully.`;
    }
    const targetDomain = domain || this.domainMembership.dnsName;
    if (targetDomain.toLowerCase() !== this.domainMembership.dnsName.toLowerCase()) {
      return `NetGetAnyDCName failed: Status = 1355 0x54b ERROR_NO_SUCH_DOMAIN\nThe command failed to complete successfully.`;
    }
    if (!this.testSecureChannel()) {
      return `The secure channel between '${machineName}' and the domain '${targetDomain}' failed.\nThe command failed to complete successfully.`;
    }
    return `The secure channel from '${machineName}' to the domain '${targetDomain}' has been verified.\nThe command completed successfully.`;
  }

  /**
   * `netdom reset <MachineName> /Domain:<Domain> /UserO:<User>
   * /PasswordO:<Password>` (docs/PRD-Netdom.md §2.1 P2) — regenerates
   * and repushes this machine's own secure-channel secret via
   * `resetSecureChannel()`. `MachineName`/`/Domain:` are accepted for
   * fidelity with real `netdom` syntax but, like `verify` (P1), only
   * this machine's own channel can actually be reset.
   */
  private cmdNetdomReset(args: string[]): string {
    let userO = '';
    let passwordO = '';
    const positional: string[] = [];
    for (const arg of args) {
      const m = /^\/([a-z]+):(.*)$/i.exec(arg);
      if (!m) { if (!arg.startsWith('/')) positional.push(arg); continue; }
      const key = m[1].toLowerCase();
      if (key === 'usero' || key === 'userd') userO = m[2];
      else if (key === 'passwordo' || key === 'passwordd') passwordO = m[2];
    }
    const machineName = positional[0] || this.getHostname();
    if (!userO) {
      return 'NETDOM RESET <MachineName> /Domain:<Domain> /UserO:<User> /PasswordO:<Password>';
    }
    const result = this.resetSecureChannel(userO, passwordO);
    if (!result.ok) return `${result.message}\nThe command failed to complete successfully.`;
    return `The secure channel from '${machineName}' to the domain has been reset.\nThe command completed successfully.`;
  }

  /**
   * `netdom resetpwd /Server:<DC> /UserD:<User> /PasswordD:<Password>`
   * (docs/PRD-Netdom.md §2.1 P3) — the DC-only variant of `reset` (P2):
   * repairs THIS server's own computer-account secure channel, dialing
   * a DIFFERENT DC (`/Server:`) than the one it would otherwise use,
   * which is the whole point when the usual DC is the one that's
   * unreachable/broken. Same underlying primitive as P2, not a second
   * mechanism.
   */
  private cmdNetdomResetpwd(args: string[]): string {
    let server = '';
    let userD = '';
    let passwordD = '';
    for (const arg of args) {
      const m = /^\/([a-z]+):(.*)$/i.exec(arg);
      if (!m) continue;
      const key = m[1].toLowerCase();
      if (key === 'server') server = m[2];
      else if (key === 'userd') userD = m[2];
      else if (key === 'passwordd') passwordD = m[2];
    }
    if (!server || !userD) {
      return 'NETDOM RESETPWD /Server:<DC> /UserD:<User> /PasswordD:<Password>';
    }
    const result = this.resetSecureChannel(userD, passwordD, server);
    if (!result.ok) return `${result.message}\nThe command failed to complete successfully.`;
    return `The password has been set successfully.\nThe command completed successfully.`;
  }

  /**
   * `netdom remove <MachineName> /Domain:<Domain> /UserD:<User>
   * /PasswordD:<Password>` (docs/PRD-Netdom.md §2.1 P4) — unjoins this
   * machine via `removeFromDomain()` (real LDAP `DelRequest`, § 1.3).
   * Same limitation as `verify`/`reset`: only this machine's own
   * membership can be removed, `MachineName`/`/Domain:` are accepted
   * for syntax fidelity but not used to target a third machine.
   */
  private cmdNetdomRemove(args: string[]): string {
    let userD = '';
    let passwordD = '';
    for (const arg of args) {
      const m = /^\/([a-z]+):(.*)$/i.exec(arg);
      if (!m) continue;
      const key = m[1].toLowerCase();
      if (key === 'userd') userD = m[2];
      else if (key === 'passwordd') passwordD = m[2];
    }
    if (!userD) {
      return 'NETDOM REMOVE <MachineName> /Domain:<Domain> /UserD:<User> /PasswordD:<Password>';
    }
    const result = this.removeFromDomain(userD, passwordD);
    if (!result.ok) return `${result.message}\nThe command failed to complete successfully.`;
    return `The computer '${this.getHostname()}' has been removed from the domain.\nThe command completed successfully.`;
  }

  /**
   * `netdom renamecomputer <MachineName> /NewName:<NewName>
   * [/UserD:<User> /PasswordD:<Password>]` (docs/PRD-Netdom.md §2.1 P5)
   * — renames this machine via `renameComputer()` (local + AD object).
   */
  private cmdNetdomRenameComputer(args: string[]): string {
    let newName = '';
    let userD = '';
    let passwordD = '';
    for (const arg of args) {
      const m = /^\/([a-z]+):(.*)$/i.exec(arg);
      if (!m) continue;
      const key = m[1].toLowerCase();
      if (key === 'newname') newName = m[2];
      else if (key === 'userd') userD = m[2];
      else if (key === 'passwordd') passwordD = m[2];
    }
    if (!newName) {
      return 'NETDOM RENAMECOMPUTER <MachineName> /NewName:<NewName> [/UserD:<User> /PasswordD:<Password>]';
    }
    const result = this.renameComputer(newName, this.domainMembership ? { username: userD, password: passwordD } : undefined);
    if (!result.ok) return `${result.message}\nThe command failed to complete successfully.`;
    return `The computer name has been successfully changed to '${newName}'.\nThe command completed successfully.`;
  }

  /**
   * `netdom computername <MachineName> /Enumerate | /MakePrimary:<Name>`
   * (docs/PRD-Netdom.md §2.1 P6) — `/Enumerate` lists the single
   * primary name this simulator models (no alternate-name bookkeeping,
   * § 2.2 non-objective); `/MakePrimary` is a full rename, same
   * primitive as `renamecomputer` (P5).
   */
  private cmdNetdomComputerName(args: string[]): string {
    if (args.some(a => a.toLowerCase() === '/enumerate')) {
      return [`Primary name:  ${this.getHostname()}`, 'The command completed successfully.'].join('\n');
    }
    const makePrimary = args.find(a => /^\/makeprimary:/i.exec(a));
    if (!makePrimary) {
      return 'NETDOM COMPUTERNAME <MachineName> /Enumerate | /MakePrimary:<Name>';
    }
    const newName = makePrimary.slice(makePrimary.indexOf(':') + 1);
    let userD = '';
    let passwordD = '';
    for (const arg of args) {
      const m = /^\/([a-z]+):(.*)$/i.exec(arg);
      if (!m) continue;
      if (m[1].toLowerCase() === 'userd') userD = m[2];
      else if (m[1].toLowerCase() === 'passwordd') passwordD = m[2];
    }
    const result = this.renameComputer(newName, this.domainMembership ? { username: userD, password: passwordD } : undefined);
    if (!result.ok) return `${result.message}\nThe command failed to complete successfully.`;
    return `The primary computer name has been successfully changed to '${newName}'.\nThe command completed successfully.`;
  }

  /**
   * Le fuseau de la machine, pour `Get-TimeZone`/`Set-TimeZone`.
   *
   * Il n'y a PAS de second magasin : `EndHost` porte deja une
   * `SystemIdentity` qui tient le fuseau, et c'est celle que
   * `timedatectl` lit cote Linux. Cet accesseur ne fait que l'exposer,
   * parce que le champ est protege — sans quoi une machine Windows et
   * une machine Linux du meme laboratoire donneraient deux fuseaux
   * differents pour la meme configuration.
   */
  getTimezoneStore(): { readonly timezone: string; setTimezone(n: string): void } {
    return this.identity;
  }

  /** L'agent NTP de cette machine — le MEME moteur que Cisco et Linux. */
  private _ntpAgent: NtpAgent | null = null;
  public override resolverIdentity(): ListenerIdentity { return this.procMgr.identityOfService(DNS_CLIENT_SERVICE); }

  getNtpAgent(): NtpAgent {
    if (!this._ntpAgent) {
      this._ntpAgent = new NtpAgent(this as unknown as NtpHost, () => this.getBus(), () => this.getScheduler());
      this._ntpAgent.setProfile({ enforcesRootDistance: false });
    }
    return this._ntpAgent;
  }

  private openNtpPort(identity: ListenerIdentity): void {
    const agent = this.getNtpAgent();
    this.udpBind(UDP_PORT_NTP, ({ inPort, sourceIP, udp }) => {
      agent.handleUdp(inPort, sourceIP as IPAddress, udp);
    }, identity.processName, { pid: identity.pid, service: identity.service, families: DUAL_STACK });
    if (this.ntpPortOpened) return;
    this.ntpPortOpened = true;
    this.getW32Time().applyConfiguration();
  }

  private ntpPortOpened = false;

  private closeNtpPort(): void {
    this.udpClose(UDP_PORT_NTP);
    this.ntpPortOpened = false;
    this._w32time?.stop();
  }

  private _w32time: W32TimeService | null = null;

  reapplyTimeConfiguration(): void {
    if (this.svcMgr.isStarted('W32Time')) this.getW32Time().applyConfiguration();
  }

  getW32Time(): W32TimeService {
    if (!this._w32time) {
      this._w32time = new W32TimeService({
        ntp: () => this.getNtpAgent(),
        registry: this.registry,
        isServerEdition: () => this.getDeviceType() === 'windows-server',
        isDomainMember: () => this.domainMembership !== null || this.getDirectoryStore() !== null,
        domainSource: () => this.w32DomainSource(),
        resolve: (name) => this.outsideTypedCommand(() => this.resolveHostnameSync(name)?.toString() ?? null),
        isServiceRunning: () => this.getIsPoweredOn() && this.svcMgr.isStarted('W32Time'),
        writeEvent: (id, level, message) => {
          this.eventLog.writeEventLog('System', 'Microsoft-Windows-Time-Service', id, level, message);
        },
        onSynchronised: (listener) => this.getBus().subscribe('ntp.synced', (event) => {
          if (event.payload.deviceId === this.id) listener(event.payload.serverIp);
        }),
      });
    }
    return this._w32time;
  }

  private w32MonitorTargets(domain: string | undefined, computers: readonly string[]): Array<{ name: string; address: string; pdc: boolean }> {
    const targets: Array<{ name: string; address: string; pdc: boolean }> = [];
    for (const entry of computers) {
      const pdc = entry.startsWith('*');
      const name = pdc ? entry.slice(1) : entry;
      const address = this.resolveHostnameSync(name)?.toString();
      if (address) targets.push({ name, address, pdc });
    }
    if (computers.length > 0) return targets;
    const store = this.getDirectoryStore();
    if (!store || (domain !== undefined && domain.toLowerCase() !== store.dnsName.toLowerCase())) return targets;
    const pdcName = store.getDomainFsmoRoleOwner('PDCEmulator') ?? '';
    for (const controller of store.listDomainControllers()) {
      const name = controller.name.replace(/\$$/, '');
      const address = name === this.getHostname() ? '127.0.0.1' : store.ipForDc(name);
      if (address) targets.push({ name: `${name}.${store.dnsName}`, address, pdc: name === pdcName });
    }
    return targets;
  }

  private w32TimeZone(): { standardName: string; daylightName: string; standardBias: number; daylightBias: number; state: 'STANDARD' | 'DAYLIGHT' | 'UNUSED' } {
    const zone = windowsZoneOf(this.identity.timezone);
    const parsed = TimeZone.parse(zone.iana);
    const now = simulationNowMs();
    const observes = parsed !== null && observesDaylightSaving(parsed, now);
    const standardBias = parsed === null ? 0 : -standardOffsetMinutes(parsed, now);
    const standardName = zone.id === 'UTC' ? 'Coordinated Universal Time' : zone.id;
    if (!observes) return { standardName, daylightName: standardName, standardBias, daylightBias: standardBias, state: 'UNUSED' };
    return {
      standardName, daylightName: standardName.replace(/Standard Time$/, 'Daylight Time'),
      standardBias, daylightBias: standardBias - 60,
      state: isDaylightSavingAt(parsed!, now) ? 'DAYLIGHT' : 'STANDARD',
    };
  }

  private registerW32Time(): void {
    this.getW32Time();
    this.svcMgr.setStartType('W32Time', 'Automatic', true);
    this.svcMgr.startService('W32Time', true);
  }

  private unregisterW32Time(): void {
    this.svcMgr.stopService('W32Time', true);
    this.svcMgr.setStartType('W32Time', 'Disabled', true);
    for (const key of ['Parameters', 'Config', 'TimeProviders']) {
      const address = parseRegistryAddress(`${W32TIME_KEY}\\${key}`);
      if (address !== null) this.registry.deleteKey(address);
    }
    this._w32time = null;
  }

  private w32DomainSource(): { name: string; address: string } | null {
    const store = this.getDirectoryStore();
    if (store) {
      const pdc = store.getDomainFsmoRoleOwner('PDCEmulator') ?? '';
      const address = pdc && pdc !== this.getHostname() ? store.ipForDc(pdc) : null;
      return address ? { name: `${pdc}.${store.dnsName}`, address } : null;
    }
    const membership = this.servedDomainMembership();
    if (!membership) return null;
    const address = this.resolveHostnameSync(membership.dcAddress)?.toString() ?? null;
    return address ? { name: membership.dcAddress, address } : null;
  }

  private cmdW32tm(args: string[]): Promise<string> {
    const store = this.getDirectoryStore();
    return runW32tm(args, {
      service: this.getW32Time(),
      agent: this.getNtpAgent(),
      hostname: this.getHostname(),
      timezone: this.identity.timezone,
      isAdministrator: this.userMgr.isCurrentUserAdmin(),
      serviceRunning: this.svcMgr.isStarted('W32Time'),
      resolve: (name) => this.resolveHostnameSync(name)?.toString() ?? null,
      wait: simulatedWait,
      monitorTargets: (domain, computers) => this.w32MonitorTargets(domain, computers),
      remote: (computer, line) => this.runRemoteCommand(computer, line),
      timeZone: () => this.w32TimeZone(),
      register: () => this.registerW32Time(),
      unregister: () => this.unregisterW32Time(),
    });
  }

  /**
   * `netdom query {fsmo|pdc|dc|dclist|ou}` (docs/PRD-Netdom.md §2.1 P7 —
   * `pdc`/`dc`/`dclist`/`ou` are the extension, `fsmo` pre-existing) —
   * every form is read-only formatting on data already real elsewhere
   * (`Get-ADDomain`/`Get-ADDomainController`/`Get-ADOrganizationalUnit`),
   * no second data collection.
   */
  private cmdNetdomQuery(args: string[]): string {
    const mode = args[0]?.toLowerCase();
    if (mode === 'fsmo') return this.cmdNetdomQueryFsmo();
    if (mode === 'pdc') return this.cmdNetdomQueryPdc();
    if (mode === 'dc' || mode === 'dclist') return this.cmdNetdomQueryDc();
    if (mode === 'ou') return this.cmdNetdomQueryOu();
    return 'NETDOM QUERY {FSMO | PDC | DC | DCLIST | OU}';
  }

  /** `netdom query fsmo` — the 5 real FSMO role owners, server-only (a plain workstation has no directory to query). */
  private cmdNetdomQueryFsmo(): string {
    const store = this.getDirectoryStore();
    if (!store) return 'This computer is not a domain controller.\nThe command failed to complete successfully.';
    const fqdn = (short: string) => short ? `${short}.${store.dnsName}` : '';
    const forestFsmo = store.forestFsmoRoles();
    return [
      `Schema master               ${fqdn(forestFsmo.schemaMaster)}`,
      `Domain naming master        ${fqdn(forestFsmo.domainNamingMaster)}`,
      `PDC                         ${fqdn(store.getDomainFsmoRoleOwner('PDCEmulator'))}`,
      `RID pool manager            ${fqdn(store.getDomainFsmoRoleOwner('RIDMaster'))}`,
      `Infrastructure master       ${fqdn(store.getDomainFsmoRoleOwner('InfrastructureMaster'))}`,
      'The command completed successfully.',
    ].join('\n');
  }

  /** `netdom query pdc` — the domain's PDC Emulator FQDN. */
  private cmdNetdomQueryPdc(): string {
    const store = this.getDirectoryStore();
    if (!store) return 'This computer is not a domain controller.\nThe command failed to complete successfully.';
    const pdc = store.getDomainFsmoRoleOwner('PDCEmulator');
    return [pdc ? `${pdc}.${store.dnsName}` : '', 'The command completed successfully.'].join('\n');
  }

  /** `netdom query dc`/`netdom query dclist` — every DC known to the local domain's directory. */
  private cmdNetdomQueryDc(): string {
    const store = this.getDirectoryStore();
    if (!store) return 'This computer is not a domain controller.\nThe command failed to complete successfully.';
    const dcs = store.listDomainControllers();
    return [
      `List of domain controllers with accounts in the domain:`,
      ...dcs.map(dc => dc.name),
      'The command completed successfully.',
    ].join('\n');
  }

  /** `netdom query ou` — every organizational unit in the local domain's directory. */
  private cmdNetdomQueryOu(): string {
    const store = this.getDirectoryStore();
    if (!store) return 'This computer is not a domain controller.\nThe command failed to complete successfully.';
    const ous = store.listOrgUnits();
    return [
      `List of OUs in the domain:`,
      ...ous.map(ou => ou.dn),
      'The command completed successfully.',
    ].join('\n');
  }

  // ─── OS Info ───────────────────────────────────────────────────

  getOSType(): string { return 'windows'; }

  // ─── Shell sessions (per-terminal isolation, §6 of terminal_gap.md) ─

  /** Live shell sessions keyed by their internal id. */
  private readonly shellSessions = new Map<string, WindowsShellSession>();
  /**
   * Per-device queue serialising concurrent executeCommandInSession calls.
   * Without it, two terminals issuing `cd` at the same time would race on
   * the device's mutable `cwd`/`env` swap window.
   */
  private readonly sessionQueue = new SessionWorkQueue();

  /** Swap-window over the device's cwd/env state (shared protocol). */
  private readonly sessionSwap = new SessionSwapWindow<
    WindowsShellSession, WindowsShellBaseline
  >({
    snapshot: () => this.snapshotShellState(),
    swapIn: (s) => this.swapInWindowsSession(s),
    captureInto: (s) => this.captureShellStateInto(s),
    restore: (b) => this.restoreShellState(b),
  });

  /**
   * Allocate a fresh cmd.exe shell session — one per terminal window.
   * Initial cwd = `%USERPROFILE%`, env is the device's seed env (copied,
   * so the session may freely mutate via `set FOO=bar` without leaking).
   */
  openShellSession(init?: { user?: string; cwd?: string; env?: Map<string, string>; elevated?: boolean; account?: string | null }): WindowsShellSession {
    const deviceEnv = this.getEnvVars();
    const user = init?.user ?? (deviceEnv.get('USERNAME') ?? 'User');
    const profile = deviceEnv.get('USERPROFILE') ?? 'C:\\Users\\User';
    const env = new Map(init?.env ?? deviceEnv);
    const session = new WindowsShellSession({
      user,
      cwd: init?.cwd ?? profile,
      env,
      comSpec: env.get('COMSPEC') ?? env.get('ComSpec'),
      elevated: init?.elevated,
      account: init?.account,
    });
    this.shellSessions.set(session.id, session);
    return session;
  }

  forkShellSession(parent: WindowsShellSession, inheritDriveDirectories = true): WindowsShellSession {
    const child = this.openShellSession({
      user: parent.user, cwd: parent.cwd, env: parent.env, elevated: parent.elevated, account: parent.account,
    });
    if (inheritDriveDirectories) for (const [letter, directory] of parent.driveCwd) child.driveCwd.set(letter, directory);
    return child;
  }

  /** Tear down a shell session — the cmd.exe instance is reclaimed. */
  closeShellSession(sessionOrId: WindowsShellSession | string): void {
    const id = typeof sessionOrId === 'string' ? sessionOrId : sessionOrId.id;
    const s = this.shellSessions.get(id);
    if (!s) return;
    s.dispose();
    this.shellSessions.delete(id);
  }

  /** Lookup helper for the terminal layer / tests. */
  getShellSession(id: string): WindowsShellSession | undefined {
    return this.shellSessions.get(id);
  }

  /**
   * Like `executeCommand`, but uses the per-terminal session as the swap-in
   * state holder. Calls are serialised per device so the mutation window
   * around `this.cwd` / `this.env` is never observed concurrently from
   * another terminal.
   */
  executeCommandInSession(command: string, session: WindowsShellSession): Promise<string> {
    return this.sessionQueue.run(async () => {
      if (!this.isPoweredOn) return 'Device is powered off';
      if (session.disposed) return '';
      session.foregroundAbort = new AbortController();
      try {
        return await this.sessionSwap.within(session, () => this.executeCommand(command));
      } finally {
        session.foregroundAbort = null;
      }
    });
  }

  interruptForeground(session: WindowsShellSession): boolean {
    const running = session.foregroundAbort;
    if (running === null || running.signal.aborted) return false;
    running.abort();
    return true;
  }

  /**
   * Run an arbitrary callback inside a session swap-window. Used by
   * PowerShellSubShell so the interpreter, the legacy executor, and every
   * cmd-command delegation triggered during `processLine()` observe the
   * caller terminal's cwd / env / driveCwd — not the device-wide shared
   * fields. Serialised through the same per-device queue as
   * executeCommandInSession (terminal_gap.md §7.x).
   */
  runInSession<T>(session: WindowsShellSession, fn: () => Promise<T>): Promise<T> {
    return this.sessionQueue.run(async (): Promise<T> => {
      if (session.disposed) {
        // Best-effort no-op so callers don't crash post-tear-down.
        return fn();
      }
      return this.sessionSwap.within(session, fn);
    });
  }

  runInSessionSync<T>(session: WindowsShellSession, fn: () => T, options: SwapWindowOptions = {}): T {
    return this.sessionSwap.withinSync(session, fn, options);
  }

  /** Tab completion against a specific shell session's cwd/env. */
  getCompletionsForSession(partial: string, session: WindowsShellSession): string[] {
    if (session.disposed || !this.isPoweredOn) return [];
    return this.runInSessionSync(session, () => this.getCompletions(partial), { capture: false });
  }

  /**
   * Active shell session during executeCommandInSession / completion swap.
   * Null outside the swap window. The bare drive-letter command and
   * `cd /d` handler consult this to update the per-drive cwd map on the
   * caller's WindowsShellSession (terminal_gap.md §6.3).
   */
  private _activeShellSession: WindowsShellSession | null = null;

  /** @internal — exposed for the cd /d and `D:` drive-switch handlers. */
  _getActiveShellSession(): WindowsShellSession | null {
    return this._activeShellSession;
  }

  private snapshotShellState(): WindowsShellBaseline {
    return { cwd: this.cwd, env: new Map(this.env), account: this.userMgr.currentUser, domainSession: this.domainSession };
  }

  private swapInWindowsSession(s: WindowsShellSession): void {
    this._activeShellSession = s;
    if (s.account !== null && s.account !== this.userMgr.currentUser) {
      this.userMgr.setCurrentUser(s.account);
      this.domainSession = null;
    }
    this.cwd = s.cwd;
    // The device env carries seed values (USERPROFILE, ComSpec, …) that
    // sub-shells consume; we don't want a session to lose them when its
    // own env doesn't define them. Merge: device defaults first, session
    // overrides on top, so user `set FOO=bar` wins but builtins survive.
    const merged = new Map<string, string>();
    for (const [k, v] of this.env) merged.set(k, v);
    for (const [k, v] of s.env) merged.set(k, v);
    this.env = merged;
  }

  private captureShellStateInto(s: WindowsShellSession): void {
    s.cwd = this.cwd;
    // Capture only the keys that the session actually owned plus any
    // newly-defined ones. Keys unchanged from the device defaults stay
    // on the device — we don't want every session to drift its own copy
    // of USERPROFILE.
    const next = new Map<string, string>();
    for (const [k, v] of this.env) {
      if (!s.env.has(k)) {
        // Newly-defined or never-owned: belongs to the session iff it
        // differs from the baseline (captured below). We can't compute
        // that here cheaply, so we err on the safe side and store it.
        next.set(k, v);
      } else if (s.env.get(k) !== v) {
        next.set(k, v);
      } else {
        next.set(k, v);
      }
    }
    s.env = next;
    // Track drive cwd map for future `cd /d` support.
    const drive = this.cwd.match(/^([A-Za-z]):/)?.[1]?.toUpperCase();
    if (drive) s.driveCwd.set(drive, this.cwd);
  }

  override setEventBus(bus: import('@/events/EventBus').IEventBus | null): void {
    super.setEventBus(bus);
    this.wireReactiveProjections();
  }

  private restoreShellState(b: WindowsShellBaseline): void {
    if (b.account !== this.userMgr.currentUser && this._activeShellSession?.account != null) {
      this.userMgr.setCurrentUser(b.account);
      this.domainSession = b.domainSession;
    }
    this.cwd = b.cwd;
    this.env = b.env;
    this._activeShellSession = null;
  }

  /**
   * Public surface used by the topology-bypass SSH client: synthesize an
   * inbound TCP SYN to (dstIp, dstPort) coming from `srcIp` and feed it
   * through {@link firewallFilter}. The Windows Filtering Platform
   * silently drops blocked packets (no RST, no ICMP) so the client times
   * out — exactly like a real Windows host. The matching Security event
   * `5152` is still emitted via the bus → WindowsEventLogProjection.
   */
  inboundSshFirewallVerdict(srcIp: string, dstPort: number): 'accept' | 'drop' {
    const dstIp = this.getPorts().map(p => p.getIPAddress()?.toString()).find(Boolean) ?? '0.0.0.0';
    const tcp = synProbeSegment(dstPort);
    const ipPkt = createIPv4Packet(
      new IPAddress(srcIp), new IPAddress(dstIp),
      IP_PROTO_TCP, 64, tcp, 20,
    );
    const verdict = this.firewallFilter(this.getPorts()[0]?.getName() ?? 'eth0', ipPkt, 'in');
    return verdict === 'accept' ? 'accept' : 'drop';
  }

  defaultNetworkCategory(): string {
    return this.domainMembership !== null ? 'DomainAuthenticated' : 'Public';
  }

  networkCategoryOf(portName: string): string {
    return this.networkProfiles.get(this.adapterIfIndexOf(portName))
      ?? this.defaultNetworkCategory();
  }

  activeFirewallProfileName(portName: string): FirewallProfileName {
    return profileForNetworkCategory(this.networkCategoryOf(portName));
  }

  activeFirewallProfile(portName: string): NetFirewallProfileRow {
    const name = this.activeFirewallProfileName(portName);
    const row = this.firewallProfiles.get(name);
    if (row) return row;
    const rebuilt = defaultFirewallProfiles();
    for (const [key, value] of rebuilt) this.firewallProfiles.set(key, value);
    return this.firewallProfiles.get(name)!;
  }

  protected override filtersLoopbackTraffic(): boolean {
    return false;
  }

  protected override answersForClosedPorts(portName: string): boolean {
    return portName === 'lo' || !stealthModeHidesClosedPorts(this.activeFirewallProfile(portName), this.registry);
  }

  protected override firewallFilter(
    portName: string,
    ipPkt: IPv4Packet,
    direction: 'in' | 'out' | 'forward',
  ): 'accept' | 'drop' | 'reject' {
    if (direction === 'forward') return 'accept';
    const ports = this.extractPorts(ipPkt);
    const icmp = ipPkt.protocol === IP_PROTO_ICMP ? ipPkt.payload as ICMPPacket | null : null;
    return this.filterPacket(portName, direction, {
      protocolNumber: ipPkt.protocol, source: ipPkt.sourceIP, destination: ipPkt.destinationIP,
      sourcePort: ports.srcPort, destinationPort: ports.dstPort, bytes: ipPkt.totalLength,
      segment: ipPkt.protocol === IP_PROTO_TCP ? ipPkt.payload as TcpSegment | null : null,
      ...(icmp?.type === 'icmp' ? {
        icmpType: icmpTypeNumber(icmp.icmpType), icmpCode: icmp.code,
        echoReply: icmp.icmpType === 'echo-reply', icmpError: icmp.icmpType !== 'echo-request' && icmp.icmpType !== 'echo-reply',
      } : {}),
    });
  }

  protected override firewallFilter6(
    portName: string,
    ipv6Pkt: IPv6Packet,
    direction: 'in' | 'out' | 'forward',
  ): 'accept' | 'drop' | 'reject' {
    if (direction === 'forward') return 'accept';
    const transport = ipv6Pkt.payload as { sourcePort?: number; destinationPort?: number } | null;
    const icmp = ipv6Pkt.nextHeader === IP_PROTO_ICMPV6 ? ipv6Pkt.payload as ICMPv6Packet | null : null;
    return this.filterPacket(portName, direction, {
      protocolNumber: ipv6Pkt.nextHeader, source: ipv6Pkt.sourceIP, destination: ipv6Pkt.destinationIP,
      sourcePort: transport?.sourcePort ?? 0, destinationPort: transport?.destinationPort ?? 0, bytes: ipv6PacketBytes(ipv6Pkt),
      segment: ipv6Pkt.nextHeader === IP_PROTO_TCP ? ipv6Pkt.payload as TcpSegment | null : null,
      ...(icmp?.type === 'icmpv6' && icmp.icmpType !== undefined ? {
        icmpType: icmpv6TypeNumber(icmp.icmpType), icmpCode: icmp.code,
        echoReply: icmp.icmpType === 'echo-reply', icmpError: isICMPv6ErrorMessage(ipv6Pkt),
      } : {}),
    });
  }

  private filterPacket(portName: string, direction: 'in' | 'out', packet: FilteredPacket): 'accept' | 'drop' {
    const profile = this.activeFirewallProfile(portName);
    if (!firewallIsOn(profile)) return 'accept';
    const facts = this.firewallFactsFor(portName, packet, direction);
    const flow = this.flowDirection(packet, facts);
    const refusal = this.firewallRefusal(profile, packet, { ...facts, direction: flow });
    if (refusal !== null) {
      this.publishFirewallDrop(packet, facts, refusal.ruleName, refusal.protocol);
      this.logFirewallPacket(profile, 'DROP', packet, facts);
      return 'drop';
    }
    if (this.opensFlow(packet, facts, flow)) this.logFirewallPacket(profile, 'ALLOW', packet, facts);
    return 'accept';
  }

  private firewallRefusal(
    profile: NetFirewallProfileRow, packet: FilteredPacket, facts: FirewallPacketFacts,
  ): { ruleName: string; protocol: string } | null {
    if (rulesApplyTo(profile, facts.direction)) {
      const sets = this.firewallAddressSets();
      const matching = [...this.firewallRules.values()].filter(r => firewallRuleMatches(r, facts, sets));
      const blocking = matching.find(r => r.action === 'Block');
      if (blocking !== undefined) return { ruleName: blocking.name, protocol: blocking.protocol };
      if (matching.some(r => r.action === 'Allow')) return null;
    }
    if (defaultActionFor(profile, facts.direction) === 'Allow') return null;
    return this.isSolicited(packet, facts) ? null : { ruleName: '', protocol: String(packet.protocolNumber) };
  }

  private publishFirewallDrop(
    packet: FilteredPacket, facts: FirewallPacketFacts, ruleName: string, protocol: string,
  ): void {
    this.getBus().publish({
      topic: 'windows.firewall.drop',
      payload: {
        deviceId: this.id, hostname: this.getHostname(),
        ruleName,
        sourceIp: packet.source.toString(),
        destinationIp: packet.destination.toString(),
        sourcePort: packet.sourcePort,
        destinationPort: packet.destinationPort,
        protocol, direction: facts.direction,
      },
    });
  }

  private logFirewallPacket(
    profile: NetFirewallProfileRow, action: FirewallLogAction, packet: FilteredPacket, facts: FirewallPacketFacts,
  ): void {
    if (!isFirewallLogged(profile, action)) return;
    appendFirewallLog({
      sizeOf: (path) => this.fs.resolve(path)?.size ?? null,
      append: (path, content) => {
        this.fs.mkdirp(path.slice(0, path.lastIndexOf('\\')));
        this.fs.appendFile(path, content);
      },
      setAside: (path, aside) => {
        this.fs.copyFile(path, aside);
        this.fs.createFile(path, '');
      },
    }, profile, {
      at: this.simulatedDate(), action, direction: facts.direction, protocolNumber: packet.protocolNumber,
      source: packet.source.toString(), destination: packet.destination.toString(),
      sourcePort: packet.sourcePort, destinationPort: packet.destinationPort, bytes: packet.bytes,
      ...(packet.segment === null ? {} : { segment: packet.segment }),
      icmpType: packet.icmpType, icmpCode: packet.icmpCode,
    });
  }

  private readonly udpFlows = new Map<string, { direction: NetFirewallDirection; seenAt: number }>();

  private static udpFlowKey(facts: FirewallPacketFacts): string {
    return `${facts.localPort}|${facts.remoteAddress.toString()}|${facts.remotePort}`;
  }

  private flowDirection(packet: FilteredPacket, facts: FirewallPacketFacts): NetFirewallDirection {
    const opposite = facts.direction === 'Inbound' ? 'Outbound' : 'Inbound';
    if (packet.echoReply === true) return opposite;
    if (packet.protocolNumber === IP_PROTO_UDP) {
      const known = this.udpFlows.get(WindowsPC.udpFlowKey(facts));
      return known !== undefined && this.simulatedNow() - known.seenAt < UDP_FLOW_IDLE_MS ? known.direction : facts.direction;
    }
    if (packet.segment === null || (packet.segment.flags.syn && !packet.segment.flags.ack)) return facts.direction;
    const peer = facts.remoteAddress.toString();
    const socket = this.getTcpStack().listSockets().find(s => s.localPort === facts.localPort
      && s.remotePort === facts.remotePort && s.remoteIp === peer);
    if (socket !== undefined) return socket.passive ? 'Inbound' : 'Outbound';
    return 'Inbound';
  }

  private opensFlow(packet: FilteredPacket, facts: FirewallPacketFacts, flow: NetFirewallDirection): boolean {
    if (packet.protocolNumber === IP_PROTO_UDP) return this.trackUdpFlow(facts, flow);
    if (packet.protocolNumber === IP_PROTO_TCP) return packet.segment !== null && packet.segment.flags.syn && !packet.segment.flags.ack;
    return packet.echoReply !== true && packet.icmpError !== true;
  }

  private trackUdpFlow(facts: FirewallPacketFacts, direction: NetFirewallDirection): boolean {
    const now = this.simulatedNow();
    for (const [key, flow] of this.udpFlows) if (now - flow.seenAt >= UDP_FLOW_IDLE_MS) this.udpFlows.delete(key);
    const key = WindowsPC.udpFlowKey(facts);
    const known = this.udpFlows.has(key);
    this.udpFlows.set(key, { direction, seenAt: now });
    return !known;
  }

  private isSolicited(packet: FilteredPacket, facts: FirewallPacketFacts): boolean {
    if (facts.direction !== 'Inbound') return false;
    if (packet.protocolNumber === IP_PROTO_UDP) {
      const range = this.getTcpStack().getEphemeralRange();
      return facts.localPort >= range.min && facts.localPort <= range.max;
    }
    return packet.icmpError === true;
  }

  private firewallFactsFor(
    portName: string, packet: FilteredPacket, direction: 'in' | 'out',
  ): FirewallPacketFacts {
    const inbound = direction === 'in';
    return {
      direction: inbound ? 'Inbound' : 'Outbound',
      protocolNumber: packet.protocolNumber,
      localAddress: inbound ? packet.destination : packet.source,
      remoteAddress: inbound ? packet.source : packet.destination,
      localPort: inbound ? packet.destinationPort : packet.sourcePort,
      remotePort: inbound ? packet.sourcePort : packet.destinationPort,
      icmpType: packet.echoReply === true ? ECHO_REQUEST_OF[packet.protocolNumber] : packet.icmpType,
      icmpCode: packet.icmpCode,
      profile: this.activeFirewallProfileName(portName),
    };
  }
}

registerDeviceFamily('WindowsPC', WindowsPC);
