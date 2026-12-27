/**
 * Core cmdlet barrel — registers all built-in cmdlets that work without
 * any Windows system providers. Called by PSInterpreter and PowerShellExecutor.
 */

import {
  GetNetFirewallAddressFilterCmdlet, GetNetFirewallPortFilterCmdlet,
  SetNetFirewallAddressFilterCmdlet, SetNetFirewallPortFilterCmdlet,
} from './NetFirewallFilterCmdlets';
import { GetAliasCmdlet, NewAliasCmdlet, SetAliasCmdlet, RemoveAliasCmdlet } from './AliasCmdlets';
import {
  GetNetLbfoTeamCmdlet, NewNetLbfoTeamCmdlet, SetNetLbfoTeamCmdlet, RemoveNetLbfoTeamCmdlet,
  GetNetLbfoTeamMemberCmdlet, GetNetLbfoTeamNicCmdlet, AddNetLbfoTeamMemberCmdlet,
  AddNetLbfoTeamNicCmdlet, RemoveNetLbfoTeamNicCmdlet, SetNetLbfoTeamNicCmdlet,
  SetNetLbfoTeamMemberCmdlet,
  RemoveNetLbfoTeamMemberCmdlet,
} from './NetLbfoCmdlets';
import { CmdletRegistry } from '@/powershell/runtime/PSCmdletRegistry';
import { JoinStringCmdlet, TestJsonCmdlet } from './CoreEditionCmdlets';
import {
  WriteOutputCmdlet, WriteHostCmdlet, WriteErrorCmdlet,
  WriteWarningCmdlet, WriteVerboseCmdlet,
  WriteDebugCmdlet, WriteProgressCmdlet, WriteInformationCmdlet,
  OutNullCmdlet, OutStringCmdlet, OutHostCmdlet,
  OutPrinterCmdlet,
} from './OutputCmdlets';
import {
  SetVariableCmdlet, GetVariableCmdlet, ClearVariableCmdlet,
  RemoveVariableCmdlet, NewVariableCmdlet,
} from './VariableCmdlets';
import {
  WhereObjectCmdlet, ForEachObjectCmdlet, SelectObjectCmdlet,
  SortObjectCmdlet, MeasureObjectCmdlet, GroupObjectCmdlet,
  GetUniqueCmdlet, TeeObjectCmdlet, CompareObjectCmdlet,
  SelectStringCmdlet, FormatTableCmdlet, FormatListCmdlet,
  FormatWideCmdlet, FormatCustomCmdlet, GetMemberCmdlet,
} from './CollectionCmdlets';
import {
  ConvertToJsonCmdlet, ConvertFromJsonCmdlet,
  ConvertToCsvCmdlet, ConvertFromCsvCmdlet, ExportCsvCmdlet, ImportCsvCmdlet,
} from './ConversionCmdlets';
import {
  GetDateCmdlet, SetDateCmdlet, NewTimespanCmdlet, StartSleepCmdlet,
  GetTimeZoneCmdlet, SetTimeZoneCmdlet, GetCultureCmdlet, SetCultureCmdlet,
  MeasureCommandCmdlet,
} from './DateTimeCmdlets';
import {
  SplitPathCmdlet, JoinPathCmdlet, TestPathCmdlet, ResolvePathCmdlet, ConvertPathCmdlet,
  GetChildItemCmdlet, GetContentCmdlet, SetContentCmdlet, AddContentCmdlet,
  ClearContentCmdlet,
  NewItemCmdlet, RemoveItemCmdlet, CopyItemCmdlet, MoveItemCmdlet,
  OutFileCmdlet as OutFilePathCmdlet,
  GetItemPropertyCmdlet, GetItemPropertyValueCmdlet, SetItemPropertyCmdlet, NewItemPropertyCmdlet, RemoveItemPropertyCmdlet, ClearItemPropertyCmdlet,
  GetItemCmdlet, SetItemCmdlet, GetAclCmdlet, SetAclCmdlet,
  RenameItemCmdlet, MkdirCmdlet, GetFileHashCmdlet, GetAuthenticodeSignatureCmdlet,
} from './PathCmdlets';
import {
  NewObjectCmdlet, GetRandomCmdlet, InvokeExpressionCmdlet,
  ConvertToSecureStringCmdlet, ReadHostCmdlet, GetHostCmdlet, GetHelpCmdlet, GetCommandCmdlet,
  GetModuleCmdlet, ImportModuleCmdlet, ClearHostCmdlet,
  StartJobCmdlet, GetJobCmdlet, ReceiveJobCmdlet, WaitJobCmdlet,
  NewPSDriveCmdlet, GetPSDriveCmdlet, RemovePSDriveCmdlet,
  GetPSProviderCmdlet,
  GetHistoryCmdlet, GetExecutionPolicyCmdlet, SetExecutionPolicyCmdlet,
} from './MiscCmdlets';
import { SetLocationCmdlet, GetLocationCmdlet, PushLocationCmdlet, PopLocationCmdlet } from './LocationCmdlets';
import { AddMemberCmdlet } from './AddMemberCmdlet';
import {
  GetServiceCmdlet, StartServiceCmdlet, StopServiceCmdlet,
  RestartServiceCmdlet, SuspendServiceCmdlet, ResumeServiceCmdlet,
  SetServiceCmdlet, NewServiceCmdlet, RemoveServiceCmdlet,
  RegisterWmiEventCmdlet,
} from './ServiceCmdlets';
import {
  GetProcessCmdlet, StopProcessCmdlet, StartProcessCmdlet,
} from './ProcessCmdlets';
import {
  GetLocalUserCmdlet, NewLocalUserCmdlet, SetLocalUserCmdlet,
  RemoveLocalUserCmdlet, EnableLocalUserCmdlet, DisableLocalUserCmdlet,
  RenameLocalUserCmdlet,
  GetLocalGroupCmdlet, NewLocalGroupCmdlet, RemoveLocalGroupCmdlet,
  AddLocalGroupMemberCmdlet, RemoveLocalGroupMemberCmdlet,
  GetLocalGroupMemberCmdlet, RenameLocalGroupCmdlet,
} from './UserCmdlets';
import {
  GetNetAdapterCmdlet, GetNetIPAddressCmdlet, GetNetIPInterfaceCmdlet, GetNetNeighborCmdlet,
  NewNetNeighborCmdlet, RemoveNetNeighborCmdlet, SetNetNeighborCmdlet,
  TestConnectionCmdlet, ResolveDnsNameCmdlet, InvokeWebRequestCmdlet,
  GetNetIPConfigurationCmdlet, GetNetRouteCmdlet, GetNetPrefixPolicyCmdlet,
  GetNetTCPConnectionCmdlet, GetNetUDPEndpointCmdlet, HostnameCmdlet,
  NewNetIPAddressCmdlet, RemoveNetIPAddressCmdlet,
  NewNetRouteCmdlet, RemoveNetRouteCmdlet,
  EnableNetAdapterCmdlet, DisableNetAdapterCmdlet, RenameNetAdapterCmdlet,
  GetDnsClientServerAddressCmdlet, SetDnsClientServerAddressCmdlet,
  GetDnsClientCacheCmdlet, ClearDnsClientCacheCmdlet,
  GetNetFirewallRuleCmdlet, NewNetFirewallRuleCmdlet,
  SetNetFirewallRuleCmdlet, RemoveNetFirewallRuleCmdlet,
  EnableNetFirewallRuleCmdlet, DisableNetFirewallRuleCmdlet,
  GetNetConnectionProfileCmdlet, SetNetConnectionProfileCmdlet,
  GetNetFirewallProfileCmdlet, SetNetFirewallProfileCmdlet,
  SetNetIPAddressCmdlet, SetNetRouteCmdlet,
  RestartNetAdapterCmdlet, SetNetAdapterCmdlet, TestNetConnectionCmdlet,
  ClearNetNeighborCacheCmdlet, GetNetAdapterStatisticsCmdlet,
  GetNetAdapterRssCmdlet, SetNetAdapterRssCmdlet, EnableNetAdapterRssCmdlet, DisableNetAdapterRssCmdlet,
} from './NetworkCmdlets';
import {
  GetDnsClientCmdlet, SetDnsClientCmdlet, RegisterDnsClientCmdlet, GetDnsClientGlobalSettingCmdlet,
  SetDnsClientGlobalSettingCmdlet, AddDnsClientNrptRuleCmdlet, GetDnsClientNrptRuleCmdlet,
  SetDnsClientNrptRuleCmdlet, RemoveDnsClientNrptRuleCmdlet, GetDnsClientNrptPolicyCmdlet,
  GetDnsClientNrptGlobalCmdlet, SetDnsClientNrptGlobalCmdlet, AddDnsClientDohServerAddressCmdlet,
  GetDnsClientDohServerAddressCmdlet, SetDnsClientDohServerAddressCmdlet, RemoveDnsClientDohServerAddressCmdlet,
} from './DnsClientCmdlets';
import { SendMailMessageCmdlet } from './MailMessageCmdlets';
import { SendSyslogMessageCmdlet } from './SyslogCmdlets';
import { StartTranscriptCmdlet, StopTranscriptCmdlet } from './TranscriptCmdlets';
import {
  AddVpnConnectionCmdlet, GetVpnConnectionCmdlet,
  SetVpnConnectionCmdlet, RemoveVpnConnectionCmdlet,
  AddVpnConnectionRouteCmdlet, RemoveVpnConnectionRouteCmdlet, SetVpnConnectionIPsecConfigurationCmdlet,
} from './VpnCmdlets';
import {
  GetWinEventCmdlet,
} from './EventLogCmdlets';
import {
  IpconfigCmdlet, NetshCmdlet, ArpCmdlet, RouteCmdlet, FindstrCmdlet,
  GetmacCmdlet, SysteminfoCmdlet, TasklistCmdlet, TaskkillCmdlet, SchtasksCmdlet, ShutdownCmdlet, VerCmdlet, NslookupCmdlet, EventcreateCmdlet,
  NetCmdlet, VolCmdlet, ChcpCmdlet, ScCmdlet, MpCmdRunCmdlet, WhoamiCmdlet,
  SshKeygenCmdlet, SshAgentCmdlet, SshAddCmdlet, SshKeyscanCmdlet,
} from './NativeShimCmdlets';
import {
  GetScheduledTaskCmdlet, RegisterScheduledTaskCmdlet,
  UnregisterScheduledTaskCmdlet, NewScheduledTaskTriggerCmdlet,
  GetScheduledTaskInfoCmdlet, StartScheduledTaskCmdlet, StopScheduledTaskCmdlet,
  EnableScheduledTaskCmdlet, DisableScheduledTaskCmdlet, SetScheduledTaskCmdlet,
  NewScheduledTaskActionCmdlet, NewScheduledTaskPrincipalCmdlet, GetDiskCmdlet, GetVolumeCmdlet,
  GetPartitionCmdlet,
  InitializeDiskCmdlet, FormatVolumeCmdlet,
  GetCimInstanceCmdlet, GetCounterCmdlet,
  GetComputerInfoCmdlet,
} from './SystemMgmtCmdlets';
import { InvokeCommandCmdlet } from './InvokeCommandCmdlet';
import {
  EnablePSRemotingCmdlet, TestWSManCmdlet, GetWSManCredSSPCmdlet, GetPSSessionConfigurationCmdlet, NewPSSessionOptionCmdlet,
  NewPSSessionCmdlet, GetPSSessionCmdlet, RemovePSSessionCmdlet, EnterPSSessionCmdlet, GetCredentialCmdlet,
} from './RemotingCmdlets';
import {
  GetWindowsFeatureCmdlet, InstallWindowsFeatureCmdlet, UninstallWindowsFeatureCmdlet,
} from './ServerManagerCmdlets';
import {
  GetSmbServerConfigurationCmdlet, SetSmbServerConfigurationCmdlet, GetSmbClientConfigurationCmdlet, SetSmbClientConfigurationCmdlet, GetSmbShareCmdlet, NewSmbShareCmdlet, RemoveSmbShareCmdlet, GetSmbSessionCmdlet,
  GetSmbShareAccessCmdlet, GrantSmbShareAccessCmdlet, RevokeSmbShareAccessCmdlet,
  GetSmbMappingCmdlet, NewSmbMappingCmdlet, RemoveSmbMappingCmdlet,
  SetSmbShareCmdlet, CloseSmbSessionCmdlet, GetSmbConnectionCmdlet,
} from './SmbCmdlets';
import {
  InstallADDSForestCmdlet, InstallADDSDomainControllerCmdlet, GetADDomainControllerCmdlet, RemoveADDomainControllerCmdlet,
  NewADUserCmdlet, GetADUserCmdlet, SetADUserCmdlet, RemoveADUserCmdlet, SetADAccountPasswordCmdlet,
  DisableADAccountCmdlet, EnableADAccountCmdlet,
  NewADGroupCmdlet, SetADGroupCmdlet, GetADGroupCmdlet, RemoveADGroupCmdlet, AddADGroupMemberCmdlet, RemoveADGroupMemberCmdlet, GetADGroupMemberCmdlet,
  GetADComputerCmdlet, SetADComputerCmdlet, GetADObjectCmdlet, NewADObjectCmdlet, SetADObjectCmdlet, RestoreADObjectCmdlet,
  GetADPrincipalGroupMembershipCmdlet, MoveADObjectCmdlet, UnlockADAccountCmdlet, SetADAccountExpirationCmdlet, ClearADAccountExpirationCmdlet, SetADAccountControlCmdlet,
  GetADOptionalFeatureCmdlet, EnableADOptionalFeatureCmdlet, GetADRootDSECmdlet, SearchADAccountCmdlet,
  AddKdsRootKeyCmdlet, GetKdsRootKeyCmdlet, NewADServiceAccountCmdlet, GetADServiceAccountCmdlet,
  SetADServiceAccountCmdlet, AddADComputerServiceAccountCmdlet,
  NewADOrganizationalUnitCmdlet, GetADOrganizationalUnitCmdlet,
  SetADOrganizationalUnitCmdlet, RemoveADOrganizationalUnitCmdlet,
  NewADReplicationSiteCmdlet, SetADReplicationSiteCmdlet, GetADReplicationSiteCmdlet,
  NewADReplicationSubnetCmdlet, GetADReplicationSubnetCmdlet,
  NewADReplicationSiteLinkCmdlet, GetADReplicationSiteLinkCmdlet, SetADReplicationSiteLinkCmdlet,
  MoveADDirectoryServerCmdlet, GetADReplicationUpToDatenessVectorTableCmdlet,
  GetADReplicationConnectionCmdlet, GetADReplicationFailureCmdlet,
  GetADDefaultDomainPasswordPolicyCmdlet, SetADDefaultDomainPasswordPolicyCmdlet,
  NewADFineGrainedPasswordPolicyCmdlet, AddADFineGrainedPasswordPolicySubjectCmdlet,
  GetADFineGrainedPasswordPolicyCmdlet, GetADFineGrainedPasswordPolicySubjectCmdlet,
  GetADUserResultantPasswordPolicyCmdlet,
  NewADAttributeCmdlet, NewADObjectClassCmdlet,
  NewADDomainCmdlet, GetADForestCmdlet, GetADDomainCmdlet, MoveADDirectoryServerOperationMasterRoleCmdlet,
  NewADTrustCmdlet, GetADTrustCmdlet,
} from './ActiveDirectoryCmdlets';
import {
  InstallAdcsCertificationAuthorityCmdlet, GetCATemplateCmdlet, AddCATemplateCmdlet, GetCertificateCmdlet,
} from './AdcsCmdlets';
import { AddComputerCmdlet, RemoveComputerCmdlet, RenameComputerCmdlet, TestComputerSecureChannelCmdlet, InstallADServiceAccountCmdlet, TestADServiceAccountCmdlet } from './ComputerCmdlets';
import {
  GetDnsServerCacheCmdlet, SetDnsServerCacheCmdlet,
  GetDnsServerGlobalQueryBlockListCmdlet, SetDnsServerGlobalQueryBlockListCmdlet,
  GetDnsServerEDnsCmdlet, SetDnsServerEDnsCmdlet,
  GetDnsServerGlobalNameZoneCmdlet, SetDnsServerGlobalNameZoneCmdlet,
  GetDnsServerSettingCmdlet, SetDnsServerSettingCmdlet,
} from './DnsServerSettingsCmdlets';
import { GetDnsServerDiagnosticsCmdlet, SetDnsServerDiagnosticsCmdlet } from './DnsServerDiagnosticsCmdlets';
import { GetDnsServerStatisticsCmdlet, ClearDnsServerStatisticsCmdlet } from './DnsServerStatisticsCmdlets';
import {
  AddDnsServerClientSubnetCmdlet, GetDnsServerClientSubnetCmdlet, SetDnsServerClientSubnetCmdlet, RemoveDnsServerClientSubnetCmdlet,
} from './DnsClientSubnetCmdlets';
import { GetDnsServerResponseRateLimitingCmdlet, SetDnsServerResponseRateLimitingCmdlet } from './DnsResponseRateLimitingCmdlets';
import {
  AddDnsServerResponseRateLimitingExceptionlistCmdlet, GetDnsServerResponseRateLimitingExceptionlistCmdlet,
  SetDnsServerResponseRateLimitingExceptionlistCmdlet, RemoveDnsServerResponseRateLimitingExceptionlistCmdlet,
} from './DnsRateLimitingExceptionCmdlets';
import {
  AddDnsServerQueryResolutionPolicyCmdlet, GetDnsServerQueryResolutionPolicyCmdlet,
  SetDnsServerQueryResolutionPolicyCmdlet, RemoveDnsServerQueryResolutionPolicyCmdlet,
} from './DnsQueryResolutionPolicyCmdlets';
import { EnableDnsServerPolicyCmdlet, DisableDnsServerPolicyCmdlet } from './DnsPolicyStateCmdlets';
import {
  AddDnsServerRecursionScopeCmdlet, GetDnsServerRecursionScopeCmdlet, RemoveDnsServerRecursionScopeCmdlet, SetDnsServerRecursionScopeCmdlet,
} from './DnsRecursionScopeCmdlets';
import { AddDnsServerZoneScopeCmdlet, GetDnsServerZoneScopeCmdlet, RemoveDnsServerZoneScopeCmdlet } from './DnsZoneScopeCmdlets';
import {
  ExportDnsServerZoneCmdlet, ResumeDnsServerZoneCmdlet, RestoreDnsServerPrimaryZoneCmdlet, RestoreDnsServerSecondaryZoneCmdlet,
  SetDnsServerResourceRecordAgingCmdlet, SuspendDnsServerZoneCmdlet, SyncDnsServerZoneCmdlet,
} from './DnsZoneLifecycleCmdlets';
import {
  AddDnsServerZoneTransferPolicyCmdlet, GetDnsServerZoneTransferPolicyCmdlet, RemoveDnsServerZoneTransferPolicyCmdlet, SetDnsServerZoneTransferPolicyCmdlet,
} from './DnsZoneTransferPolicyCmdlets';
import { remotable } from '../remoteDispatch';
import { InvokeCimMethodCmdlet } from './CimMethodCmdlet';
import { RestartComputerCmdlet, StopComputerCmdlet } from './PowerCmdlets';
import { GetHotFixCmdlet } from './HotFixCmdlets';
import { GetWindowsCapabilityCmdlet, AddWindowsCapabilityCmdlet, RemoveWindowsCapabilityCmdlet } from './CapabilityCmdlets';
import {
  AddDnsServerPrimaryZoneCmdlet, GetDnsServerZoneCmdlet, SetDnsServerPrimaryZoneCmdlet,
  AddDnsServerTsigKeyCmdlet, GetDnsServerTsigKeyCmdlet, RemoveDnsServerTsigKeyCmdlet,
  AddDnsServerTrustAnchorCmdlet, GetDnsServerTrustAnchorCmdlet, RemoveDnsServerTrustAnchorCmdlet,
  AddDnsServerResourceRecordACmdlet, AddDnsServerResourceRecordAAAACmdlet,
  AddDnsServerResourceRecordCNameCmdlet, AddDnsServerResourceRecordMXCmdlet,
  AddDnsServerResourceRecordPtrCmdlet, AddDnsServerResourceRecordCmdlet,
  RemoveDnsServerResourceRecordCmdlet, GetDnsServerResourceRecordCmdlet,
  SetDnsServerForwarderCmdlet, GetDnsServerForwarderCmdlet, AddDnsServerForwarderCmdlet, RemoveDnsServerForwarderCmdlet,
  AddDnsServerSecondaryZoneCmdlet, AddDnsServerConditionalForwarderZoneCmdlet, SetDnsServerConditionalForwarderZoneCmdlet,
  SetDnsServerSecondaryZoneCmdlet, RemoveDnsServerZoneCmdlet, StartDnsServerZoneTransferCmdlet,
  AddDnsServerZoneDelegationCmdlet, GetDnsServerZoneDelegationCmdlet, RemoveDnsServerZoneDelegationCmdlet, SetDnsServerZoneDelegationCmdlet,
  SetDnsServerResourceRecordCmdlet, SetDnsServerRecursionCmdlet, GetDnsServerRecursionCmdlet,
  ClearDnsServerCacheCmdlet, ShowDnsServerCacheCmdlet,
  SetDnsServerZoneAgingCmdlet, GetDnsServerZoneAgingCmdlet, SetDnsServerScavengingCmdlet, GetDnsServerScavengingCmdlet, StartDnsServerScavengingCmdlet,
  GetDnsServerRootHintCmdlet, AddDnsServerRootHintCmdlet, SetDnsServerRootHintCmdlet,
  RemoveDnsServerRootHintCmdlet, ImportDnsServerRootHintCmdlet,
} from './DnsServerCmdlets';
import {
  AddDhcpServerv6ScopeCmdlet, GetDhcpServerv6ScopeCmdlet, SetDhcpServerv6ScopeCmdlet, RemoveDhcpServerv6ScopeCmdlet,
  AddDhcpServerv6ExclusionRangeCmdlet, GetDhcpServerv6ExclusionRangeCmdlet,
  AddDhcpServerv6ReservationCmdlet, GetDhcpServerv6ReservationCmdlet, RemoveDhcpServerv6ReservationCmdlet,
  SetDhcpServerv6OptionValueCmdlet, GetDhcpServerv6OptionValueCmdlet,
  GetDhcpServerv6LeaseCmdlet, RemoveDhcpServerv6LeaseCmdlet,
} from './DhcpServerV6Cmdlets';
import {
  AddDhcpServerv4ScopeCmdlet, GetDhcpServerv4ScopeCmdlet, GetDhcpServerv4BindingCmdlet,
  GetDhcpServerv4DnsSettingCmdlet, SetDhcpServerv4DnsSettingCmdlet,
  AddDhcpServerv4ExclusionRangeCmdlet, AddDhcpServerv4ReservationCmdlet,
  SetDhcpServerv4OptionValueCmdlet, GetDhcpServerv4LeaseCmdlet,
  AddDhcpServerInDCCmdlet,
  SetDhcpServerv4ScopeCmdlet,
  RemoveDhcpServerv4ScopeCmdlet,
  GetDhcpServerv4ReservationCmdlet,
  RemoveDhcpServerv4ReservationCmdlet,
  GetDhcpServerv4ExclusionRangeCmdlet,
  RemoveDhcpServerv4ExclusionRangeCmdlet,
  GetDhcpServerv4OptionValueCmdlet,
  RemoveDhcpServerv4OptionValueCmdlet,
  RemoveDhcpServerv4LeaseCmdlet,
  GetDhcpServerv4ScopeStatisticsCmdlet,
  GetDhcpServerv4StatisticsCmdlet,
  GetDhcpServerInDCCmdlet,
  RemoveDhcpServerInDCCmdlet,
  GetDhcpServerSettingCmdlet,
  SetDhcpServerSettingCmdlet,
  AddDhcpServerv4FailoverCmdlet, GetDhcpServerv4FailoverCmdlet, SetDhcpServerv4FailoverCmdlet, RemoveDhcpServerv4FailoverCmdlet,
  AddDhcpServerv4FailoverScopeCmdlet, RemoveDhcpServerv4FailoverScopeCmdlet, InvokeDhcpServerv4FailoverReplicationCmdlet,
} from './DhcpServerCmdlets';
import {
  NewNpsRadiusClientCmdlet, GetNpsRadiusClientCmdlet, RemoveNpsRadiusClientCmdlet,
  NewNpsNetworkPolicyCmdlet, GetNpsNetworkPolicyCmdlet, RemoveNpsNetworkPolicyCmdlet,
  NewNpsConnectionRequestPolicyCmdlet, GetNpsConnectionRequestPolicyCmdlet, RemoveNpsConnectionRequestPolicyCmdlet,
  SetNpsAccountingConfigurationCmdlet,
} from './NpsCmdlets';
import {
  UpdateLapsADSchemaCmdlet, SetLapsADComputerSelfPermissionCmdlet, SetLapsADReadPasswordPermissionCmdlet,
  SetLapsADResetPasswordPermissionCmdlet, FindLapsADExtendedRightsCmdlet, SetLapsADPasswordExpirationTimeCmdlet,
  GetLapsADPasswordCmdlet, InvokeLapsPolicyProcessingCmdlet, ResetLapsPasswordCmdlet,
} from './LapsCmdlets';
import { bitLockerCmdlets } from './BitLockerCmdlets';
import {
  NewGPOCmdlet, GetGPOCmdlet, RemoveGPOCmdlet, RenameGPOCmdlet, NewGPLinkCmdlet, SetGPLinkCmdlet, RemoveGPLinkCmdlet,
  SetGPRegistryValueCmdlet, GetGPRegistryValueCmdlet, RemoveGPRegistryValueCmdlet, SetGPInheritanceCmdlet, GetGPInheritanceCmdlet, GetGPPermissionCmdlet, SetGPPermissionCmdlet, InvokeGPUpdateCmdlet,
} from './GroupPolicyCmdlets';
import {
  NewWebsiteCmdlet, GetWebsiteCmdlet, StartWebsiteCmdlet, StopWebsiteCmdlet, RemoveWebsiteCmdlet,
  NewWebAppPoolCmdlet, GetIISAppPoolCmdlet, RemoveWebAppPoolCmdlet, StartWebAppPoolCmdlet, StopWebAppPoolCmdlet,
  RestartWebAppPoolCmdlet, GetWebGlobalModuleCmdlet, SetWebConfigurationPropertyCmdlet, GetWebConfigurationPropertyCmdlet,
} from './WebAdminCmdlets';
import { webBindingCmdlets } from './WebBindingCmdlets';
import { NewSelfSignedCertificateCmdlet, ExportCertificateCmdlet, ImportCertificateCmdlet } from './PkiCmdlets';
import {
  InstallExchangeServerCmdlet, GetExchangeServerCmdlet,
  EnableMailboxCmdlet, NewMailboxCmdlet, GetMailboxCmdlet, SetMailboxCmdlet,
  GetMailboxStatisticsCmdlet, DisableMailboxCmdlet, RemoveMailboxCmdlet,
  NewDistributionGroupCmdlet, SetDistributionGroupCmdlet, GetDistributionGroupCmdlet,
  AddDistributionGroupMemberCmdlet, GetDistributionGroupMemberCmdlet,
  GetGlobalAddressListCmdlet,
  NewReceiveConnectorCmdlet, RemoveReceiveConnectorCmdlet, GetReceiveConnectorCmdlet, NewSendConnectorCmdlet, GetSendConnectorCmdlet,
  NewTransportRuleCmdlet, GetTransportRuleCmdlet,
  GetQueueCmdlet, RetryQueueCmdlet, SuspendQueueCmdlet, ResumeQueueCmdlet,
  AddMailboxPermissionCmdlet, GetMailboxPermissionCmdlet, AddRecipientPermissionCmdlet, GetRecipientPermissionCmdlet,
  NewJournalRuleCmdlet, GetJournalRuleCmdlet,
  NewDatabaseAvailabilityGroupCmdlet, AddDatabaseAvailabilityGroupServerCmdlet,
  AddMailboxDatabaseCopyCmdlet, UpdateMailboxDatabaseCopyCmdlet, GetMailboxDatabaseCopyStatusCmdlet,
  TestServiceHealthCmdlet, TestMailflowCmdlet, GetTransportServiceCmdlet, SetTransportServiceCmdlet, GetMessageTrackingLogCmdlet,
} from './ExchangeCmdlets';
import {
  NewDfsnRootCmdlet, GetDfsnRootCmdlet, NewDfsnFolderCmdlet, NewDfsnFolderTargetCmdlet,
  GetDfsnFolderCmdlet, GetDfsnFolderTargetCmdlet, SetDfsnFolderTargetCmdlet,
  NewDfsReplicationGroupCmdlet, GetDfsReplicationGroupCmdlet, SyncDfsReplicationGroupCmdlet,
  AddDfsrMemberCmdlet, GetDfsrMemberCmdlet, NewDfsReplicatedFolderCmdlet, AddDfsrConnectionCmdlet,
  SetDfsrMembershipCmdlet, GetDfsrMembershipCmdlet, GetDfsrStateCmdlet,
} from './DfsCmdlets';
import {
  EnableRemoteDesktopCmdlet, DisableRemoteDesktopCmdlet, GetRDUserSessionCmdlet, LogoffRdSessionCmdlet,
} from './RdpCmdlets';
import {
  NewClusterCmdlet, GetClusterNodeCmdlet, GetClusterCmdlet,
  AddClusterFileServerRoleCmdlet, GetClusterGroupCmdlet, MoveClusterGroupCmdlet,
} from './ClusterCmdlets';
import {
  GetWsusProductCmdlet, SetWsusProductCmdlet, GetWsusUpdateCmdlet, ApproveWsusUpdateCmdlet, DenyWsusUpdateCmdlet, GetWsusServerCmdlet, GetWsusComputerCmdlet, SetWUSettingsCmdlet, GetWindowsUpdateCmdlet,
} from './WsusCmdlets';
import { DEFENDER_CMDLETS } from './DefenderCmdlets';
import { AddPrinterCmdlet, GetPrintJobCmdlet, GetPrinterCmdlet, RemovePrintJobCmdlet } from './PrintCmdlets';

/**
 * Register all core (provider-independent) cmdlets into the given registry.
 * Safe to call multiple times on the same registry (idempotent due to overwrite).
 */
export function registerCoreCmdlets(registry: CmdletRegistry, opts: { includeServerCmdlets?: boolean } = {}): void {
  // ── Output ────────────────────────────────────────────────────────────────
  registry.register(new WriteOutputCmdlet());
  registry.register(new WriteHostCmdlet());
  registry.register(new WriteErrorCmdlet());
  registry.register(new WriteWarningCmdlet());
  registry.register(new WriteVerboseCmdlet());
  registry.register(new WriteDebugCmdlet());
  registry.register(WriteProgressCmdlet);
  registry.register(new WriteInformationCmdlet());
  registry.register(new OutNullCmdlet());
  registry.register(new OutStringCmdlet());
  registry.register(new OutHostCmdlet());
  registry.register(new OutFilePathCmdlet());
  registry.register(OutPrinterCmdlet);

  // ── Variables ─────────────────────────────────────────────────────────────
  registry.register(new SetVariableCmdlet());
  registry.register(new GetVariableCmdlet());
  registry.register(new ClearVariableCmdlet());
  registry.register(new RemoveVariableCmdlet());
  registry.register(new NewVariableCmdlet());

  // ── Collection / pipeline ─────────────────────────────────────────────────
  registry.register(new WhereObjectCmdlet());
  registry.register(new ForEachObjectCmdlet());
  registry.register(new SelectObjectCmdlet());
  registry.register(new SortObjectCmdlet());
  registry.register(new MeasureObjectCmdlet());
  registry.register(new GroupObjectCmdlet());
  registry.register(new GetUniqueCmdlet());
  registry.register(new TeeObjectCmdlet());
  registry.register(new CompareObjectCmdlet());
  registry.register(new SelectStringCmdlet());
  registry.register(new FormatTableCmdlet());
  registry.register(new FormatListCmdlet());
  registry.register(new FormatWideCmdlet());
  registry.register(new FormatCustomCmdlet());
  registry.register(new GetMemberCmdlet());
  registry.register(new JoinStringCmdlet());
  registry.register(new TestJsonCmdlet());

  // ── Conversion ────────────────────────────────────────────────────────────
  registry.register(new ConvertToJsonCmdlet());
  registry.register(new ConvertFromJsonCmdlet());
  registry.register(new ConvertToCsvCmdlet());
  registry.register(new ConvertFromCsvCmdlet());
  registry.register(new ExportCsvCmdlet());
  registry.register(new ImportCsvCmdlet());

  // ── Date/Time ─────────────────────────────────────────────────────────────
  registry.register(new GetDateCmdlet());
  registry.register(new GetTimeZoneCmdlet());
  registry.register(new SetTimeZoneCmdlet());
  registry.register(new GetCultureCmdlet());
  registry.register(new SetCultureCmdlet());
  registry.register(new SetDateCmdlet());
  registry.register(new NewTimespanCmdlet());
  registry.register(new StartSleepCmdlet());
  registry.register(new MeasureCommandCmdlet());

  // ── Path & IO ─────────────────────────────────────────────────────────────
  registry.register(new SplitPathCmdlet());
  registry.register(new JoinPathCmdlet());
  registry.register(new TestPathCmdlet());
  registry.register(new ResolvePathCmdlet());
  registry.register(new ConvertPathCmdlet());
  registry.register(new GetChildItemCmdlet());
  registry.register(new GetContentCmdlet());
  registry.register(new SetContentCmdlet());
  registry.register(new AddContentCmdlet());
  registry.register(new ClearContentCmdlet());
  registry.register(new GetHistoryCmdlet());
  registry.register(new GetExecutionPolicyCmdlet());
  registry.register(new SetExecutionPolicyCmdlet());
  registry.register(new GetComputerInfoCmdlet());
  registry.register(new NewItemCmdlet());
  registry.register(new RemoveItemCmdlet());
  registry.register(new CopyItemCmdlet());
  registry.register(new MoveItemCmdlet());
  registry.register(new GetItemPropertyCmdlet());
  registry.register(new GetItemPropertyValueCmdlet());
  registry.register(new SetItemPropertyCmdlet());
  registry.register(new NewItemPropertyCmdlet());
  registry.register(new RemoveItemPropertyCmdlet());
  registry.register(new ClearItemPropertyCmdlet());
  registry.register(new GetItemCmdlet());
  registry.register(new SetItemCmdlet());
  registry.register(new GetAclCmdlet());
  registry.register(new SetAclCmdlet());
  registry.register(new RenameItemCmdlet());
  registry.register(new MkdirCmdlet());
  registry.register(new GetFileHashCmdlet());
  registry.register(new GetAuthenticodeSignatureCmdlet());

  // ── Misc ──────────────────────────────────────────────────────────────────
  registry.register(new NewObjectCmdlet());
  registry.register(new AddMemberCmdlet());
  registry.register(new GetRandomCmdlet());
  registry.register(new InvokeExpressionCmdlet());
  registry.register(new ConvertToSecureStringCmdlet());
  registry.register(new ReadHostCmdlet());
  registry.register(new GetHostCmdlet());
  registry.register(new GetHelpCmdlet());
  registry.register(new GetCommandCmdlet());
  registry.register(new GetModuleCmdlet());
  registry.register(new ImportModuleCmdlet());
  registry.register(new InvokeCommandCmdlet());
  registry.register(new StartJobCmdlet());
  registry.register(new GetJobCmdlet());
  registry.register(new ReceiveJobCmdlet());
  registry.register(new WaitJobCmdlet());
  registry.register(new SetLocationCmdlet());
  registry.register(new GetLocationCmdlet());
  registry.register(new PushLocationCmdlet());
  registry.register(new PopLocationCmdlet());
  registry.register(new NewPSDriveCmdlet());
  registry.register(new GetPSDriveCmdlet());
  registry.register(new RemovePSDriveCmdlet());
  registry.register(new ClearHostCmdlet());
  registry.register(new GetAliasCmdlet());
  registry.register(new NewAliasCmdlet());
  registry.register(new SetAliasCmdlet());
  registry.register(new RemoveAliasCmdlet());
  registry.register(new GetPSProviderCmdlet());

  // ── Services (provider-backed) ────────────────────────────────────────────
  registry.register(new GetServiceCmdlet());
  registry.register(new StartServiceCmdlet());
  registry.register(new StopServiceCmdlet());
  registry.register(new RestartServiceCmdlet());
  registry.register(new SuspendServiceCmdlet());
  registry.register(new ResumeServiceCmdlet());
  registry.register(new SetServiceCmdlet());
  registry.register(new NewServiceCmdlet());
  registry.register(new RemoveServiceCmdlet());
  registry.register(new RegisterWmiEventCmdlet());

  // ── Processes (provider-backed) ───────────────────────────────────────────
  registry.register(new GetProcessCmdlet());
  registry.register(new StopProcessCmdlet());
  registry.register(new StartProcessCmdlet());

  // ── Local users / groups (provider-backed) ────────────────────────────────
  registry.register(new GetLocalUserCmdlet());
  registry.register(new NewLocalUserCmdlet());
  registry.register(new SetLocalUserCmdlet());
  registry.register(new RemoveLocalUserCmdlet());
  registry.register(new EnableLocalUserCmdlet());
  registry.register(new DisableLocalUserCmdlet());
  registry.register(new RenameLocalUserCmdlet());
  registry.register(new GetLocalGroupCmdlet());
  registry.register(new NewLocalGroupCmdlet());
  registry.register(new RemoveLocalGroupCmdlet());
  registry.register(new AddLocalGroupMemberCmdlet());
  registry.register(new RemoveLocalGroupMemberCmdlet());
  registry.register(new GetLocalGroupMemberCmdlet());
  registry.register(new RenameLocalGroupCmdlet());

  // ── Network (provider-backed, partial — see INetworkProvider) ─────────────
  registry.register(new GetNetAdapterCmdlet());
  registry.register(new GetNetLbfoTeamCmdlet());
  registry.register(new NewNetLbfoTeamCmdlet());
  registry.register(new SetNetLbfoTeamCmdlet());
  registry.register(new RemoveNetLbfoTeamCmdlet());
  registry.register(new GetNetLbfoTeamMemberCmdlet());
  registry.register(new GetNetLbfoTeamNicCmdlet());
  registry.register(new AddNetLbfoTeamNicCmdlet());
  registry.register(new RemoveNetLbfoTeamNicCmdlet());
  registry.register(new SetNetLbfoTeamNicCmdlet());
  registry.register(new AddNetLbfoTeamMemberCmdlet());
  registry.register(new SetNetLbfoTeamMemberCmdlet());
  registry.register(new RemoveNetLbfoTeamMemberCmdlet());
  registry.register(new GetNetIPAddressCmdlet());
  registry.register(new GetNetIPInterfaceCmdlet());
  registry.register(new TestConnectionCmdlet());
  registry.register(new ResolveDnsNameCmdlet());
  registry.register(new InvokeWebRequestCmdlet());
  registry.register(new GetNetIPConfigurationCmdlet());
  registry.register(new GetNetRouteCmdlet());
  registry.register(new GetNetPrefixPolicyCmdlet());
  registry.register(new GetNetTCPConnectionCmdlet());
  registry.register(new GetNetUDPEndpointCmdlet());
  registry.register(new GetNetNeighborCmdlet());
  registry.register(new NewNetNeighborCmdlet());
  registry.register(new RemoveNetNeighborCmdlet());
  registry.register(new ClearNetNeighborCacheCmdlet());
  registry.register(new GetNetAdapterStatisticsCmdlet());
  registry.register(new GetNetAdapterRssCmdlet());
  registry.register(new SetNetAdapterRssCmdlet());
  registry.register(new EnableNetAdapterRssCmdlet());
  registry.register(new DisableNetAdapterRssCmdlet());
  registry.register(new SetNetNeighborCmdlet());
  registry.register(new HostnameCmdlet());
  registry.register(WhoamiCmdlet);

  // ── Network mutations & profiles (provider-backed) ────────────────────────
  registry.register(new NewNetIPAddressCmdlet());
  registry.register(new RemoveNetIPAddressCmdlet());
  registry.register(new NewNetRouteCmdlet());
  registry.register(new RemoveNetRouteCmdlet());
  registry.register(new EnableNetAdapterCmdlet());
  registry.register(new DisableNetAdapterCmdlet());
  registry.register(new RenameNetAdapterCmdlet());
  registry.register(new GetDnsClientServerAddressCmdlet());
  registry.register(new SetDnsClientServerAddressCmdlet());
  registry.register(new GetDnsClientCacheCmdlet());
  registry.register(new ClearDnsClientCacheCmdlet());
  registry.register(new GetDnsClientCmdlet());
  registry.register(new SetDnsClientCmdlet());
  registry.register(new RegisterDnsClientCmdlet());
  registry.register(new GetDnsClientGlobalSettingCmdlet());
  registry.register(new SetDnsClientGlobalSettingCmdlet());
  registry.register(new AddDnsClientNrptRuleCmdlet());
  registry.register(new GetDnsClientNrptRuleCmdlet());
  registry.register(new SetDnsClientNrptRuleCmdlet());
  registry.register(new RemoveDnsClientNrptRuleCmdlet());
  registry.register(new GetDnsClientNrptPolicyCmdlet());
  registry.register(new GetDnsClientNrptGlobalCmdlet());
  registry.register(new SetDnsClientNrptGlobalCmdlet());
  registry.register(new AddDnsClientDohServerAddressCmdlet());
  registry.register(new GetDnsClientDohServerAddressCmdlet());
  registry.register(new SetDnsClientDohServerAddressCmdlet());
  registry.register(new RemoveDnsClientDohServerAddressCmdlet());
  registry.register(new GetNetFirewallRuleCmdlet());
  registry.register(new GetNetFirewallAddressFilterCmdlet());
  registry.register(new GetNetFirewallPortFilterCmdlet());
  registry.register(new SetNetFirewallAddressFilterCmdlet());
  registry.register(new SetNetFirewallPortFilterCmdlet());
  registry.register(new NewNetFirewallRuleCmdlet());
  registry.register(new SetNetFirewallRuleCmdlet());
  registry.register(new RemoveNetFirewallRuleCmdlet());
  registry.register(new EnableNetFirewallRuleCmdlet());
  registry.register(new DisableNetFirewallRuleCmdlet());
  registry.register(new GetNetFirewallProfileCmdlet());
  registry.register(new SetNetFirewallProfileCmdlet());
  registry.register(new GetNetConnectionProfileCmdlet());
  registry.register(new SetNetConnectionProfileCmdlet());
  registry.register(new SetNetIPAddressCmdlet());
  registry.register(new SetNetRouteCmdlet());
  registry.register(new RestartNetAdapterCmdlet());
  registry.register(new SetNetAdapterCmdlet());
  registry.register(new TestNetConnectionCmdlet());
  registry.register(new SendMailMessageCmdlet());
  registry.register(new SendSyslogMessageCmdlet());
  registry.register(new StartTranscriptCmdlet());
  registry.register(new StopTranscriptCmdlet());

  // ── VPN (provider-backed) ─────────────────────────────────────────────────
  registry.register(new AddVpnConnectionCmdlet());
  registry.register(new GetVpnConnectionCmdlet());
  registry.register(new SetVpnConnectionCmdlet());
  registry.register(new RemoveVpnConnectionCmdlet());
  registry.register(new AddVpnConnectionRouteCmdlet());
  registry.register(new RemoveVpnConnectionRouteCmdlet());
  registry.register(new SetVpnConnectionIPsecConfigurationCmdlet());

  // ── Event log (provider-backed) ───────────────────────────────────────────
  registry.register(new GetWinEventCmdlet());

  // ── Scheduled tasks / disks / CIM (provider-backed) ───────────────────────
  registry.register(new GetScheduledTaskCmdlet());
  registry.register(new RegisterScheduledTaskCmdlet());
  registry.register(new UnregisterScheduledTaskCmdlet());
  registry.register(new GetScheduledTaskInfoCmdlet());
  registry.register(new StartScheduledTaskCmdlet());
  registry.register(new StopScheduledTaskCmdlet());
  registry.register(new EnableScheduledTaskCmdlet());
  registry.register(new DisableScheduledTaskCmdlet());
  registry.register(new SetScheduledTaskCmdlet());
  registry.register(new NewScheduledTaskTriggerCmdlet());
  registry.register(new NewScheduledTaskActionCmdlet());
  registry.register(new NewScheduledTaskPrincipalCmdlet());
  registry.register(new GetDiskCmdlet());
  registry.register(new InitializeDiskCmdlet());
  registry.register(new FormatVolumeCmdlet());
  registry.register(new GetVolumeCmdlet());
  registry.register(new GetPartitionCmdlet());
  registry.register(remotable('Get-CimInstance', new GetCimInstanceCmdlet()));
  registry.register(remotable('Invoke-CimMethod', new InvokeCimMethodCmdlet()));
  registry.register(new GetCounterCmdlet());

  registry.register(new GetHotFixCmdlet());
  registry.register(new GetWindowsCapabilityCmdlet());
  registry.register(new AddWindowsCapabilityCmdlet());
  registry.register(new RemoveWindowsCapabilityCmdlet());

  // ── PowerShell Remoting (provider-backed) ─────────────────────────────────
  registry.register(new EnablePSRemotingCmdlet());
  registry.register(new TestWSManCmdlet());
  registry.register(new GetWSManCredSSPCmdlet());
  registry.register(new GetPSSessionConfigurationCmdlet());
  registry.register(new NewPSSessionOptionCmdlet());
  registry.register(new NewPSSessionCmdlet());
  registry.register(new GetPSSessionCmdlet());
  registry.register(new RemovePSSessionCmdlet());
  registry.register(new EnterPSSessionCmdlet());
  registry.register(new GetCredentialCmdlet());

  // ── SMB file sharing (available on client and server editions) ───────────
  registry.register(new GetSmbShareCmdlet());
  registry.register(new GetSmbServerConfigurationCmdlet());
  registry.register(new SetSmbServerConfigurationCmdlet());
  registry.register(new GetSmbClientConfigurationCmdlet());
  registry.register(new SetSmbClientConfigurationCmdlet());
  registry.register(new NewSmbShareCmdlet());
  registry.register(new GetSmbMappingCmdlet());
  registry.register(new NewSmbMappingCmdlet());
  registry.register(new RemoveSmbMappingCmdlet());
  registry.register(new RemoveSmbShareCmdlet());
  registry.register(new GetSmbSessionCmdlet());
  registry.register(new SetSmbShareCmdlet());
  registry.register(new CloseSmbSessionCmdlet());
  registry.register(new GetSmbConnectionCmdlet());
  registry.register(new GetSmbShareAccessCmdlet());
  registry.register(new GrantSmbShareAccessCmdlet());
  registry.register(new RevokeSmbShareAccessCmdlet());

  // ── Client-side PKI (Get-Certificate enrollment, self-signed certs) ──────
  registry.register(new GetCertificateCmdlet());
  registry.register(new NewSelfSignedCertificateCmdlet());
  registry.register(new ExportCertificateCmdlet());
  registry.register(new ImportCertificateCmdlet());

  // ── Domain join (a workstation joins a domain with Add-Computer) ─────────
  registry.register(new AddComputerCmdlet());
  registry.register(new RemoveComputerCmdlet());
  registry.register(new RenameComputerCmdlet());
  registry.register(new TestComputerSecureChannelCmdlet());
  for (const cmdlet of bitLockerCmdlets()) registry.register(cmdlet);
  registry.register(new UpdateLapsADSchemaCmdlet());
  registry.register(new SetLapsADComputerSelfPermissionCmdlet());
  registry.register(new SetLapsADReadPasswordPermissionCmdlet());
  registry.register(new SetLapsADResetPasswordPermissionCmdlet());
  registry.register(new FindLapsADExtendedRightsCmdlet());
  registry.register(new SetLapsADPasswordExpirationTimeCmdlet());
  registry.register(new GetLapsADPasswordCmdlet());
  registry.register(new InvokeLapsPolicyProcessingCmdlet());
  registry.register(new ResetLapsPasswordCmdlet());
  registry.register(new InstallADServiceAccountCmdlet());
  registry.register(new TestADServiceAccountCmdlet());
  // Real Get-ADDomainController: `-Discover` is a client-side DC-locator
  // dial (works from any domain-joined machine, RSAT-only in real Windows,
  // simplified here to "any domain-joined machine"), while the plain
  // `-Filter`/no-argument form still requires this machine to itself be a
  // DC (gated inside the cmdlet via `requireAd`) — so it's safe to register
  // for every Windows device, not just servers.
  registry.register(new GetADDomainControllerCmdlet());

  // ── Remote Desktop toggle + Windows Update client settings ───────────────
  registry.register(new EnableRemoteDesktopCmdlet());
  registry.register(new DisableRemoteDesktopCmdlet());
  registry.register(new SetWUSettingsCmdlet());
  registry.register(new GetWindowsUpdateCmdlet());
  registry.register(new RestartComputerCmdlet());
  registry.register(new StopComputerCmdlet());
  registry.register(ShutdownCmdlet);

  // ── Printing (client-available) ──────────────────────────────────────────
  registry.register(new AddPrinterCmdlet());
  registry.register(new GetPrintJobCmdlet());
  registry.register(new GetPrinterCmdlet());
  registry.register(new RemovePrintJobCmdlet());

  // ── Native CLI shims (sync subset) ────────────────────────────────────────
  // ping / tracert stay in the legacy executor — they're async and the
  // PSRuntime tree-walker is sync.
  registry.register(FindstrCmdlet);
  registry.register(IpconfigCmdlet);
  registry.register(NetshCmdlet);
  registry.register(ArpCmdlet);
  registry.register(RouteCmdlet);
  registry.register(GetmacCmdlet);
  registry.register(SysteminfoCmdlet);
  registry.register(TasklistCmdlet);
  registry.register(TaskkillCmdlet);
  registry.register(SchtasksCmdlet);
  registry.register(VerCmdlet);
  registry.register(NslookupCmdlet);
  registry.register(EventcreateCmdlet);
  registry.register(NetCmdlet);
  registry.register(VolCmdlet);
  registry.register(ChcpCmdlet);
  registry.register(ScCmdlet);
  registry.register(MpCmdRunCmdlet);
  for (const Cmdlet of DEFENDER_CMDLETS) registry.register(new Cmdlet());
  registry.register(SshKeygenCmdlet);
  registry.register(SshAgentCmdlet);
  registry.register(SshAddCmdlet);
  registry.register(SshKeyscanCmdlet);

  if (opts.includeServerCmdlets ?? true) registerServerCmdlets(registry);
}

/**
 * Windows Server-only roles and RSAT tooling. Registered on top of the core
 * set for Server editions; a workstation's Get-Command must not list these.
 */
export function registerServerCmdlets(registry: CmdletRegistry): void {
  // ── Server Manager roles/features ─────────────────────────────────────────
  registry.register(new GetWindowsFeatureCmdlet());
  registry.register(new InstallWindowsFeatureCmdlet());
  registry.register(new UninstallWindowsFeatureCmdlet());

  // ── AD DS (PRD-Windows-Server.md §5 P5) ─────────────────────────────────────
  registry.register(new InstallADDSForestCmdlet());
  registry.register(new InstallADDSDomainControllerCmdlet());
  // Get-ADDomainController is registered in the common section above (its
  // -Discover form must work from a plain domain-joined client).
  registry.register(new RemoveADDomainControllerCmdlet());
  registry.register(new NewADReplicationSiteCmdlet());
  registry.register(new SetADReplicationSiteCmdlet());
  registry.register(new GetADReplicationSiteCmdlet());
  registry.register(new NewADReplicationSubnetCmdlet());
  registry.register(new GetADReplicationSubnetCmdlet());
  registry.register(new NewADReplicationSiteLinkCmdlet());
  registry.register(new GetADReplicationSiteLinkCmdlet());
  registry.register(new SetADReplicationSiteLinkCmdlet());
  registry.register(new MoveADDirectoryServerCmdlet());
  registry.register(new GetADReplicationUpToDatenessVectorTableCmdlet());
  registry.register(new GetADReplicationConnectionCmdlet());
  registry.register(new GetADReplicationFailureCmdlet());
  registry.register(new GetADDefaultDomainPasswordPolicyCmdlet());
  registry.register(new SetADDefaultDomainPasswordPolicyCmdlet());
  registry.register(new NewADFineGrainedPasswordPolicyCmdlet());
  registry.register(new AddADFineGrainedPasswordPolicySubjectCmdlet());
  registry.register(new GetADFineGrainedPasswordPolicyCmdlet());
  registry.register(new GetADFineGrainedPasswordPolicySubjectCmdlet());
  registry.register(new GetADUserResultantPasswordPolicyCmdlet());
  registry.register(new NewADAttributeCmdlet());
  registry.register(new NewADObjectClassCmdlet());
  registry.register(new NewADUserCmdlet());
  registry.register(new GetADUserCmdlet());
  registry.register(new SetADUserCmdlet());
  registry.register(new SetADAccountPasswordCmdlet());
  registry.register(new RemoveADUserCmdlet());
  registry.register(new DisableADAccountCmdlet());
  registry.register(new EnableADAccountCmdlet());
  registry.register(new NewADGroupCmdlet());
  registry.register(new SetADGroupCmdlet());
  registry.register(new GetADGroupCmdlet());
  registry.register(new RemoveADGroupCmdlet());
  registry.register(new AddADGroupMemberCmdlet());
  registry.register(new RemoveADGroupMemberCmdlet());
  registry.register(new GetADGroupMemberCmdlet());
  registry.register(new GetADPrincipalGroupMembershipCmdlet());
  registry.register(new MoveADObjectCmdlet());
  registry.register(new UnlockADAccountCmdlet());
  registry.register(new SetADAccountExpirationCmdlet());
  registry.register(new ClearADAccountExpirationCmdlet());
  registry.register(new SetADAccountControlCmdlet());
  registry.register(new GetADComputerCmdlet());
  registry.register(new SetADComputerCmdlet());
  registry.register(new GetADObjectCmdlet());
  registry.register(new NewADObjectCmdlet());
  registry.register(new SetADObjectCmdlet());
  registry.register(new RestoreADObjectCmdlet());
  registry.register(new GetADOptionalFeatureCmdlet());
  registry.register(new EnableADOptionalFeatureCmdlet());
  registry.register(new GetADRootDSECmdlet());
  registry.register(new AddKdsRootKeyCmdlet());
  registry.register(new GetKdsRootKeyCmdlet());
  registry.register(new NewADServiceAccountCmdlet());
  registry.register(new GetADServiceAccountCmdlet());
  registry.register(new SetADServiceAccountCmdlet());
  registry.register(new AddADComputerServiceAccountCmdlet());
  registry.register(new SearchADAccountCmdlet());
  registry.register(new NewADOrganizationalUnitCmdlet());
  registry.register(new SetADOrganizationalUnitCmdlet());
  registry.register(new RemoveADOrganizationalUnitCmdlet());
  registry.register(new GetADOrganizationalUnitCmdlet());
  registry.register(new NewADDomainCmdlet());
  registry.register(new GetADForestCmdlet());
  registry.register(new GetADDomainCmdlet());
  registry.register(new MoveADDirectoryServerOperationMasterRoleCmdlet());
  registry.register(new NewADTrustCmdlet());
  registry.register(new GetADTrustCmdlet());

  // ── Exchange Server (docs/PRD-Exchange.md §2.1 P1/P2) ───────────────────────
  registry.register(new InstallExchangeServerCmdlet());
  registry.register(new GetExchangeServerCmdlet());
  registry.register(new EnableMailboxCmdlet());
  registry.register(new NewMailboxCmdlet());
  registry.register(new GetMailboxCmdlet());
  registry.register(new SetMailboxCmdlet());
  registry.register(new GetMailboxStatisticsCmdlet());
  registry.register(new DisableMailboxCmdlet());
  registry.register(new RemoveMailboxCmdlet());
  registry.register(new NewDistributionGroupCmdlet());
  registry.register(new SetDistributionGroupCmdlet());
  registry.register(new GetDistributionGroupCmdlet());
  registry.register(new AddDistributionGroupMemberCmdlet());
  registry.register(new GetDistributionGroupMemberCmdlet());
  registry.register(new GetGlobalAddressListCmdlet());
  registry.register(new NewReceiveConnectorCmdlet());
  registry.register(new RemoveReceiveConnectorCmdlet());
  registry.register(new GetReceiveConnectorCmdlet());
  registry.register(new NewSendConnectorCmdlet());
  registry.register(new GetSendConnectorCmdlet());
  registry.register(new NewTransportRuleCmdlet());
  registry.register(new GetTransportRuleCmdlet());
  registry.register(new GetTransportServiceCmdlet());
  registry.register(new SetTransportServiceCmdlet());
  registry.register(new GetMessageTrackingLogCmdlet());
  registry.register(new GetQueueCmdlet());
  registry.register(new RetryQueueCmdlet());
  registry.register(new SuspendQueueCmdlet());
  registry.register(new ResumeQueueCmdlet());
  registry.register(new AddMailboxPermissionCmdlet());
  registry.register(new GetMailboxPermissionCmdlet());
  registry.register(new AddRecipientPermissionCmdlet());
  registry.register(new GetRecipientPermissionCmdlet());
  registry.register(new NewJournalRuleCmdlet());
  registry.register(new GetJournalRuleCmdlet());
  registry.register(new NewDatabaseAvailabilityGroupCmdlet());
  registry.register(new AddDatabaseAvailabilityGroupServerCmdlet());
  registry.register(new AddMailboxDatabaseCopyCmdlet());
  registry.register(new UpdateMailboxDatabaseCopyCmdlet());
  registry.register(new GetMailboxDatabaseCopyStatusCmdlet());
  registry.register(new TestServiceHealthCmdlet());
  registry.register(new TestMailflowCmdlet());

  // ── AD CS (PRD-Windows-Server-Advanced.md §5 P13) ───────────────────────────
  registry.register(new InstallAdcsCertificationAuthorityCmdlet());
  registry.register(new GetCATemplateCmdlet());
  registry.register(new AddCATemplateCmdlet());

  registerDnsServerCmdlets(registry);

  registerDhcpServerCmdlets(registry);

  // ── NPS (RADIUS) role (PRD-Windows-Server.md §5 P9 + Advanced P22) ──────────
  registry.register(new NewNpsRadiusClientCmdlet());
  registry.register(new GetNpsRadiusClientCmdlet());
  registry.register(new RemoveNpsRadiusClientCmdlet());
  registry.register(new NewNpsNetworkPolicyCmdlet());
  registry.register(new GetNpsNetworkPolicyCmdlet());
  registry.register(new RemoveNpsNetworkPolicyCmdlet());
  registry.register(new NewNpsConnectionRequestPolicyCmdlet());
  registry.register(new GetNpsConnectionRequestPolicyCmdlet());
  registry.register(new RemoveNpsConnectionRequestPolicyCmdlet());
  registry.register(new SetNpsAccountingConfigurationCmdlet());

  registerGroupPolicyCmdlets(registry);

  // ── Web Server / IIS role (PRD-Windows-Server.md §5 P11) ────────────────────
  registry.register(new NewWebsiteCmdlet());
  registry.register(new GetWebsiteCmdlet());
  registry.register(new StartWebsiteCmdlet());
  registry.register(new StopWebsiteCmdlet());
  registry.register(new RemoveWebsiteCmdlet());
  for (const cmdlet of webBindingCmdlets()) registry.register(cmdlet);
  registry.register(new NewWebAppPoolCmdlet());
  registry.register(new GetIISAppPoolCmdlet());
  registry.register(new RemoveWebAppPoolCmdlet());
  registry.register(new StartWebAppPoolCmdlet());
  registry.register(new StopWebAppPoolCmdlet());
  registry.register(new RestartWebAppPoolCmdlet());
  registry.register(new GetWebGlobalModuleCmdlet());
  registry.register(new SetWebConfigurationPropertyCmdlet());
  registry.register(new GetWebConfigurationPropertyCmdlet());

  // ── DFS Namespaces + DFSR (PRD-Windows-Server-Advanced.md §5 P16) ──────────
  registry.register(new NewDfsnRootCmdlet());
  registry.register(new GetDfsnRootCmdlet());
  registry.register(new NewDfsnFolderCmdlet());
  registry.register(new NewDfsnFolderTargetCmdlet());
  registry.register(new GetDfsnFolderCmdlet());
  registry.register(new GetDfsnFolderTargetCmdlet());
  registry.register(new SetDfsnFolderTargetCmdlet());
  registry.register(new NewDfsReplicationGroupCmdlet());
  registry.register(new GetDfsReplicationGroupCmdlet());
  registry.register(new SyncDfsReplicationGroupCmdlet());
  registry.register(new AddDfsrMemberCmdlet());
  registry.register(new GetDfsrMemberCmdlet());
  registry.register(new NewDfsReplicatedFolderCmdlet());
  registry.register(new AddDfsrConnectionCmdlet());
  registry.register(new SetDfsrMembershipCmdlet());
  registry.register(new GetDfsrMembershipCmdlet());
  registry.register(new GetDfsrStateCmdlet());

  // ── RDS session management (PRD-Windows-Server-Advanced.md §5 P17) ─────────
  registry.register(new GetRDUserSessionCmdlet());
  registry.register(new LogoffRdSessionCmdlet());

  // ── Failover Clustering / WSFC (PRD-Windows-Server-Advanced.md §5 P18) ─────
  registry.register(new NewClusterCmdlet());
  registry.register(new GetClusterNodeCmdlet());
  registry.register(new GetClusterCmdlet());
  registry.register(new AddClusterFileServerRoleCmdlet());
  registry.register(new GetClusterGroupCmdlet());
  registry.register(new MoveClusterGroupCmdlet());

  // ── WSUS (PRD-Windows-Server-Advanced.md §5 P19) ────────────────────────────
  registry.register(new GetWsusProductCmdlet());
  registry.register(new SetWsusProductCmdlet());
  registry.register(new GetWsusUpdateCmdlet());
  registry.register(new ApproveWsusUpdateCmdlet());
  registry.register(new DenyWsusUpdateCmdlet());
  registry.register(new GetWsusServerCmdlet());
  registry.register(new GetWsusComputerCmdlet());
}

export function registerDnsServerCmdlets(registry: CmdletRegistry): void {
  // ── DNS Server role (PRD-Windows-Server.md §5 P7) ───────────────────────────
  registry.register(remotable('Add-DnsServerPrimaryZone', new AddDnsServerPrimaryZoneCmdlet()));
  registry.register(remotable('Set-DnsServerPrimaryZone', new SetDnsServerPrimaryZoneCmdlet()));
  registry.register(remotable('Add-DnsServerTsigKey', new AddDnsServerTsigKeyCmdlet()));
  registry.register(remotable('Get-DnsServerTsigKey', new GetDnsServerTsigKeyCmdlet()));
  registry.register(remotable('Remove-DnsServerTsigKey', new RemoveDnsServerTsigKeyCmdlet()));
  registry.register(remotable('Add-DnsServerTrustAnchor', new AddDnsServerTrustAnchorCmdlet()));
  registry.register(remotable('Get-DnsServerTrustAnchor', new GetDnsServerTrustAnchorCmdlet()));
  registry.register(remotable('Remove-DnsServerTrustAnchor', new RemoveDnsServerTrustAnchorCmdlet()));
  registry.register(remotable('Get-DnsServerZone', new GetDnsServerZoneCmdlet()));
  registry.register(remotable('Add-DnsServerResourceRecordA', new AddDnsServerResourceRecordACmdlet()));
  registry.register(remotable('Add-DnsServerResourceRecordAAAA', new AddDnsServerResourceRecordAAAACmdlet()));
  registry.register(remotable('Add-DnsServerResourceRecordCName', new AddDnsServerResourceRecordCNameCmdlet()));
  registry.register(remotable('Add-DnsServerResourceRecordMX', new AddDnsServerResourceRecordMXCmdlet()));
  registry.register(remotable('Add-DnsServerResourceRecordPtr', new AddDnsServerResourceRecordPtrCmdlet()));
  registry.register(remotable('Add-DnsServerResourceRecord', new AddDnsServerResourceRecordCmdlet()));
  registry.register(remotable('Remove-DnsServerResourceRecord', new RemoveDnsServerResourceRecordCmdlet()));
  registry.register(remotable('Get-DnsServerResourceRecord', new GetDnsServerResourceRecordCmdlet()));
  registry.register(remotable('Set-DnsServerForwarder', new SetDnsServerForwarderCmdlet()));
  registry.register(remotable('Get-DnsServerForwarder', new GetDnsServerForwarderCmdlet()));
  registry.register(remotable('Add-DnsServerForwarder', new AddDnsServerForwarderCmdlet()));
  registry.register(remotable('Remove-DnsServerForwarder', new RemoveDnsServerForwarderCmdlet()));
  registry.register(remotable('Add-DnsServerSecondaryZone', new AddDnsServerSecondaryZoneCmdlet()));
  registry.register(remotable('Add-DnsServerConditionalForwarderZone', new AddDnsServerConditionalForwarderZoneCmdlet()));
  registry.register(remotable('Set-DnsServerConditionalForwarderZone', new SetDnsServerConditionalForwarderZoneCmdlet()));
  registry.register(remotable('Set-DnsServerSecondaryZone', new SetDnsServerSecondaryZoneCmdlet()));
  registry.register(remotable('Remove-DnsServerZone', new RemoveDnsServerZoneCmdlet()));
  registry.register(remotable('Add-DnsServerZoneDelegation', new AddDnsServerZoneDelegationCmdlet()));
  registry.register(remotable('Get-DnsServerZoneDelegation', new GetDnsServerZoneDelegationCmdlet()));
  registry.register(remotable('Remove-DnsServerZoneDelegation', new RemoveDnsServerZoneDelegationCmdlet()));
  registry.register(remotable('Set-DnsServerZoneDelegation', new SetDnsServerZoneDelegationCmdlet()));
  registry.register(remotable('Start-DnsServerZoneTransfer', new StartDnsServerZoneTransferCmdlet()));
  registry.register(remotable('Set-DnsServerResourceRecord', new SetDnsServerResourceRecordCmdlet()));
  registry.register(remotable('Set-DnsServerRecursion', new SetDnsServerRecursionCmdlet()));
  registry.register(remotable('Get-DnsServerRecursion', new GetDnsServerRecursionCmdlet()));
  registry.register(remotable('Clear-DnsServerCache', new ClearDnsServerCacheCmdlet()));
  registry.register(remotable('Show-DnsServerCache', new ShowDnsServerCacheCmdlet()));
  registry.register(remotable('Get-DnsServerCache', new GetDnsServerCacheCmdlet()));
  registry.register(remotable('Set-DnsServerCache', new SetDnsServerCacheCmdlet()));
  registry.register(remotable('Get-DnsServerGlobalQueryBlockList', new GetDnsServerGlobalQueryBlockListCmdlet()));
  registry.register(remotable('Set-DnsServerGlobalQueryBlockList', new SetDnsServerGlobalQueryBlockListCmdlet()));
  registry.register(remotable('Get-DnsServerEDns', new GetDnsServerEDnsCmdlet()));
  registry.register(remotable('Set-DnsServerEDns', new SetDnsServerEDnsCmdlet()));
  registry.register(remotable('Get-DnsServerGlobalNameZone', new GetDnsServerGlobalNameZoneCmdlet()));
  registry.register(remotable('Set-DnsServerGlobalNameZone', new SetDnsServerGlobalNameZoneCmdlet()));
  registry.register(remotable('Get-DnsServerSetting', new GetDnsServerSettingCmdlet()));
  registry.register(remotable('Set-DnsServerSetting', new SetDnsServerSettingCmdlet()));
  registry.register(remotable('Get-DnsServerDiagnostics', new GetDnsServerDiagnosticsCmdlet()));
  registry.register(remotable('Set-DnsServerDiagnostics', new SetDnsServerDiagnosticsCmdlet()));
  registry.register(remotable('Get-DnsServerStatistics', new GetDnsServerStatisticsCmdlet()));
  registry.register(remotable('Clear-DnsServerStatistics', new ClearDnsServerStatisticsCmdlet()));
  registry.register(remotable('Add-DnsServerClientSubnet', new AddDnsServerClientSubnetCmdlet()));
  registry.register(remotable('Get-DnsServerClientSubnet', new GetDnsServerClientSubnetCmdlet()));
  registry.register(remotable('Set-DnsServerClientSubnet', new SetDnsServerClientSubnetCmdlet()));
  registry.register(remotable('Remove-DnsServerClientSubnet', new RemoveDnsServerClientSubnetCmdlet()));
  registry.register(remotable('Get-DnsServerResponseRateLimiting', new GetDnsServerResponseRateLimitingCmdlet()));
  registry.register(remotable('Set-DnsServerResponseRateLimiting', new SetDnsServerResponseRateLimitingCmdlet()));
  registry.register(remotable('Add-DnsServerResponseRateLimitingExceptionlist', new AddDnsServerResponseRateLimitingExceptionlistCmdlet()));
  registry.register(remotable('Get-DnsServerResponseRateLimitingExceptionlist', new GetDnsServerResponseRateLimitingExceptionlistCmdlet()));
  registry.register(remotable('Set-DnsServerResponseRateLimitingExceptionlist', new SetDnsServerResponseRateLimitingExceptionlistCmdlet()));
  registry.register(remotable('Remove-DnsServerResponseRateLimitingExceptionlist', new RemoveDnsServerResponseRateLimitingExceptionlistCmdlet()));
  registry.register(remotable('Add-DnsServerQueryResolutionPolicy', new AddDnsServerQueryResolutionPolicyCmdlet()));
  registry.register(remotable('Get-DnsServerQueryResolutionPolicy', new GetDnsServerQueryResolutionPolicyCmdlet()));
  registry.register(remotable('Set-DnsServerQueryResolutionPolicy', new SetDnsServerQueryResolutionPolicyCmdlet()));
  registry.register(remotable('Remove-DnsServerQueryResolutionPolicy', new RemoveDnsServerQueryResolutionPolicyCmdlet()));
  registry.register(remotable('Enable-DnsServerPolicy', new EnableDnsServerPolicyCmdlet()));
  registry.register(remotable('Disable-DnsServerPolicy', new DisableDnsServerPolicyCmdlet()));
  registry.register(remotable('Add-DnsServerRecursionScope', new AddDnsServerRecursionScopeCmdlet()));
  registry.register(remotable('Get-DnsServerRecursionScope', new GetDnsServerRecursionScopeCmdlet()));
  registry.register(remotable('Set-DnsServerRecursionScope', new SetDnsServerRecursionScopeCmdlet()));
  registry.register(remotable('Remove-DnsServerRecursionScope', new RemoveDnsServerRecursionScopeCmdlet()));
  registry.register(remotable('Add-DnsServerZoneScope', new AddDnsServerZoneScopeCmdlet()));
  registry.register(remotable('Get-DnsServerZoneScope', new GetDnsServerZoneScopeCmdlet()));
  registry.register(remotable('Remove-DnsServerZoneScope', new RemoveDnsServerZoneScopeCmdlet()));
  registry.register(remotable('Add-DnsServerZoneTransferPolicy', new AddDnsServerZoneTransferPolicyCmdlet()));
  registry.register(remotable('Get-DnsServerZoneTransferPolicy', new GetDnsServerZoneTransferPolicyCmdlet()));
  registry.register(remotable('Set-DnsServerZoneTransferPolicy', new SetDnsServerZoneTransferPolicyCmdlet()));
  registry.register(remotable('Remove-DnsServerZoneTransferPolicy', new RemoveDnsServerZoneTransferPolicyCmdlet()));
  registry.register(remotable('Suspend-DnsServerZone', new SuspendDnsServerZoneCmdlet()));
  registry.register(remotable('Resume-DnsServerZone', new ResumeDnsServerZoneCmdlet()));
  registry.register(remotable('Sync-DnsServerZone', new SyncDnsServerZoneCmdlet()));
  registry.register(remotable('Export-DnsServerZone', new ExportDnsServerZoneCmdlet()));
  registry.register(remotable('Set-DnsServerResourceRecordAging', new SetDnsServerResourceRecordAgingCmdlet()));
  registry.register(remotable('Restore-DnsServerPrimaryZone', new RestoreDnsServerPrimaryZoneCmdlet()));
  registry.register(remotable('Restore-DnsServerSecondaryZone', new RestoreDnsServerSecondaryZoneCmdlet()));
  registry.register(remotable('Get-DnsServerRootHint', new GetDnsServerRootHintCmdlet()));
  registry.register(remotable('Add-DnsServerRootHint', new AddDnsServerRootHintCmdlet()));
  registry.register(remotable('Set-DnsServerRootHint', new SetDnsServerRootHintCmdlet()));
  registry.register(remotable('Remove-DnsServerRootHint', new RemoveDnsServerRootHintCmdlet()));
  registry.register(remotable('Import-DnsServerRootHint', new ImportDnsServerRootHintCmdlet()));
  registry.register(remotable('Set-DnsServerZoneAging', new SetDnsServerZoneAgingCmdlet()));
  registry.register(remotable('Get-DnsServerZoneAging', new GetDnsServerZoneAgingCmdlet()));
  registry.register(remotable('Set-DnsServerScavenging', new SetDnsServerScavengingCmdlet()));
  registry.register(remotable('Get-DnsServerScavenging', new GetDnsServerScavengingCmdlet()));
  registry.register(remotable('Start-DnsServerScavenging', new StartDnsServerScavengingCmdlet()));
}

export function registerDhcpServerCmdlets(registry: CmdletRegistry): void {
  // ── DHCP Server role (PRD-Windows-Server.md §5 P8) ──────────────────────────
  registry.register(new AddDhcpServerv6ScopeCmdlet());
  registry.register(new GetDhcpServerv6ScopeCmdlet());
  registry.register(new SetDhcpServerv6ScopeCmdlet());
  registry.register(new RemoveDhcpServerv6ScopeCmdlet());
  registry.register(new AddDhcpServerv6ExclusionRangeCmdlet());
  registry.register(new GetDhcpServerv6ExclusionRangeCmdlet());
  registry.register(new AddDhcpServerv6ReservationCmdlet());
  registry.register(new GetDhcpServerv6ReservationCmdlet());
  registry.register(new RemoveDhcpServerv6ReservationCmdlet());
  registry.register(new SetDhcpServerv6OptionValueCmdlet());
  registry.register(new GetDhcpServerv6OptionValueCmdlet());
  registry.register(new GetDhcpServerv6LeaseCmdlet());
  registry.register(new RemoveDhcpServerv6LeaseCmdlet());
  registry.register(new AddDhcpServerv4ScopeCmdlet());
  registry.register(new GetDhcpServerv4ScopeCmdlet());
  registry.register(new GetDhcpServerv4BindingCmdlet());
  registry.register(new GetDhcpServerv4DnsSettingCmdlet());
  registry.register(new SetDhcpServerv4DnsSettingCmdlet());
  registry.register(new AddDhcpServerv4ExclusionRangeCmdlet());
  registry.register(new AddDhcpServerv4ReservationCmdlet());
  registry.register(new SetDhcpServerv4OptionValueCmdlet());
  registry.register(new GetDhcpServerv4LeaseCmdlet());
  registry.register(new AddDhcpServerInDCCmdlet());
  registry.register(new SetDhcpServerv4ScopeCmdlet());
  registry.register(new RemoveDhcpServerv4ScopeCmdlet());
  registry.register(new GetDhcpServerv4ReservationCmdlet());
  registry.register(new RemoveDhcpServerv4ReservationCmdlet());
  registry.register(new GetDhcpServerv4ExclusionRangeCmdlet());
  registry.register(new RemoveDhcpServerv4ExclusionRangeCmdlet());
  registry.register(new GetDhcpServerv4OptionValueCmdlet());
  registry.register(new RemoveDhcpServerv4OptionValueCmdlet());
  registry.register(new RemoveDhcpServerv4LeaseCmdlet());
  registry.register(new GetDhcpServerv4ScopeStatisticsCmdlet());
  registry.register(new GetDhcpServerv4StatisticsCmdlet());
  registry.register(new GetDhcpServerInDCCmdlet());
  registry.register(new RemoveDhcpServerInDCCmdlet());
  registry.register(new GetDhcpServerSettingCmdlet());
  registry.register(new SetDhcpServerSettingCmdlet());
  registry.register(remotable('Add-DhcpServerv4Failover', new AddDhcpServerv4FailoverCmdlet()));
  registry.register(remotable('Get-DhcpServerv4Failover', new GetDhcpServerv4FailoverCmdlet()));
  registry.register(remotable('Set-DhcpServerv4Failover', new SetDhcpServerv4FailoverCmdlet()));
  registry.register(remotable('Remove-DhcpServerv4Failover', new RemoveDhcpServerv4FailoverCmdlet()));
  registry.register(remotable('Add-DhcpServerv4FailoverScope', new AddDhcpServerv4FailoverScopeCmdlet()));
  registry.register(remotable('Remove-DhcpServerv4FailoverScope', new RemoveDhcpServerv4FailoverScopeCmdlet()));
  registry.register(remotable('Invoke-DhcpServerv4FailoverReplication', new InvokeDhcpServerv4FailoverReplicationCmdlet()));
}

export function registerGroupPolicyCmdlets(registry: CmdletRegistry): void {
  // ── Group Policy (PRD-Windows-Server.md §5 P10) ─────────────────────────────
  registry.register(new NewGPOCmdlet());
  registry.register(new GetGPOCmdlet());
  registry.register(new RemoveGPOCmdlet());
  registry.register(new RenameGPOCmdlet());
  registry.register(new RemoveGPLinkCmdlet());
  registry.register(new GetGPRegistryValueCmdlet());
  registry.register(new RemoveGPRegistryValueCmdlet());
  registry.register(new NewGPLinkCmdlet());
  registry.register(new SetGPLinkCmdlet());
  registry.register(new SetGPRegistryValueCmdlet());
  registry.register(new SetGPInheritanceCmdlet());
  registry.register(new GetGPInheritanceCmdlet());
  registry.register(new GetGPPermissionCmdlet());
  registry.register(new SetGPPermissionCmdlet());
  registry.register(new InvokeGPUpdateCmdlet());
}
