/**
 * featureCatalog — Windows Server 2022 feature/role definitions consumed
 * by `RoleManager` (PRD-Windows-Server.md §5 P2, §2.1.2). A deliberate
 * subset: the 7 roles named in the PRD plus the one RSAT tool feature
 * needed by `-IncludeManagementTools`, not the full real-world tree
 * (hundreds of sub-role-services) — see PRD §2.2 non-objectifs.
 *
 * `services` are the WindowsServiceManager entries a feature's install
 * brings up. `FS-FileServer`/`Print-Services` point at services that
 * already exist as OS built-ins (`LanmanServer`/`Spooler`) — installing
 * the role only has to ensure they're running, never create them, since
 * real Windows ships those services on every SKU. The others are
 * role-only services `RoleManager` creates on install and retires on
 * uninstall.
 */

export interface WindowsFeatureDef {
  /** Canonical `Name` column value (e.g. `FS-FileServer`). */
  readonly name: string;
  /** `Display Name` column value (e.g. `File Server`). */
  readonly displayName: string;
  /** What `Get-WindowsFeature` reports in `FeatureType`. */
  readonly featureType: 'Role' | 'Role Service' | 'Feature';
  /** WindowsServiceManager service names this feature's install brings up. */
  readonly services: readonly string[];
  readonly images?: Readonly<Record<string, string>>;
  readonly serviceDisplayNames?: Readonly<Record<string, string>>;
  /** PowerShell module the feature unlocks (e.g. `SmbShare`, `DnsServer`). */
  readonly psModule?: string;
  /** Companion tool feature installed when `-IncludeManagementTools` is passed. */
  readonly managementToolsFeature?: string;
  /**
   * Other real Windows feature names that resolve to this same entry —
   * e.g. real admins install ADCS by its actual role-service names
   * (`ADCS-Cert-Authority`/`ADCS-Web-Enrollment`), not the umbrella
   * `AD-Certificate` role name this simulator's minimal catalog tracks
   * install state under (PRD §2.2 non-objectifs: no full role-service
   * tree). Installing under any alias marks the canonical `name` as
   * installed, matching real `Get-WindowsFeature` grouping.
   */
  readonly aliases?: readonly string[];
  readonly restartRequired?: true;
  readonly installedByDefault?: true;
  readonly ownsShippedServices?: true;
}

const LSASS = 'C:\\Windows\\System32\\lsass.exe';

export const WINDOWS_FEATURE_CATALOG: readonly WindowsFeatureDef[] = [
  { name: 'FileAndStorage-Services', displayName: 'File and Storage Services', featureType: 'Role', services: [], installedByDefault: true },
  { name: 'Storage-Services', displayName: 'Storage Services', featureType: 'Role Service', services: [], installedByDefault: true },
  { name: 'NET-Framework-45-Features', displayName: '.NET Framework 4.6 Features', featureType: 'Feature', services: [], installedByDefault: true },
  { name: 'NET-Framework-45-Core', displayName: '.NET Framework 4.6', featureType: 'Feature', services: [], installedByDefault: true },
  { name: 'NET-WCF-Services45', displayName: 'WCF Services', featureType: 'Feature', services: [], installedByDefault: true },
  { name: 'NET-WCF-TCP-PortSharing45', displayName: 'TCP Port Sharing', featureType: 'Feature', services: [], installedByDefault: true },
  { name: 'Windows-Defender-Features', displayName: 'Windows Defender Features', featureType: 'Feature', services: [], installedByDefault: true },
  { name: 'Windows-Defender', displayName: 'Windows Defender', featureType: 'Feature', services: ['WinDefend'], installedByDefault: true, ownsShippedServices: true, restartRequired: true },
  { name: 'WoW64-Support', displayName: 'WoW64 Support', featureType: 'Feature', services: [], installedByDefault: true },
  {
    name: 'BitLocker', displayName: 'BitLocker Drive Encryption',
    featureType: 'Feature',
    services: [], psModule: 'BitLocker', restartRequired: true,
  },
  {
    name: 'FS-FileServer', displayName: 'File Server',
    featureType: 'Role Service',
    services: ['LanmanServer'], psModule: 'SmbShare',
  },
  {
    name: 'AD-Domain-Services', displayName: 'Active Directory Domain Services',
    featureType: 'Role',
    services: ['NTDS', 'Netlogon', 'Kdc'], psModule: 'ActiveDirectory',
    images: { NTDS: LSASS, Netlogon: LSASS, Kdc: LSASS },
    serviceDisplayNames: { NTDS: 'Active Directory Domain Services', Kdc: 'Kerberos Key Distribution Center' },
    managementToolsFeature: 'RSAT-AD-PowerShell',
  },
  {
    name: 'DNS', displayName: 'DNS Server',
    featureType: 'Role',
    services: ['DNS'], psModule: 'DnsServer',
    images: { DNS: 'C:\\Windows\\System32\\dns.exe' },
    serviceDisplayNames: { DNS: 'DNS Server' },
  },
  {
    name: 'DHCP', displayName: 'DHCP Server',
    featureType: 'Role',
    services: ['DHCPServer'], psModule: 'DhcpServer',
  },
  {
    name: 'NPAS', displayName: 'Network Policy and Access Services',
    featureType: 'Role',
    services: ['IAS'], psModule: 'NPS',
  },
  {
    name: 'Windows-Server-Backup', displayName: 'Windows Server Backup',
    featureType: 'Feature',
    services: ['wbengine'], psModule: 'WindowsServerBackup',
    images: { wbengine: 'C:\\Windows\\System32\\wbengine.exe' },
    serviceDisplayNames: { wbengine: 'Block Level Backup Engine Service' },
  },
  {
    name: 'Web-Server', displayName: 'Web Server (IIS)',
    featureType: 'Role',
    services: ['W3SVC'], psModule: 'WebAdministration',
    aliases: [
      'Web-WebServer', 'Web-Common-Http', 'Web-Default-Doc', 'Web-Static-Content', 'Web-Http-Errors',
      'Web-Security', 'Web-Basic-Auth', 'Web-Windows-Auth', 'Web-App-Dev', 'Web-WebSockets',
      'Web-Asp-Net45', 'Web-Net-Ext45', 'Web-ISAPI-Ext', 'Web-ISAPI-Filter',
    ],
  },
  {
    name: 'SNMP-Service', displayName: 'SNMP Service',
    featureType: 'Feature',
    services: ['SNMP'],
    images: { SNMP: 'C:\\Windows\\System32\\snmp.exe' },
  },
  {
    name: 'Print-Services', displayName: 'Print and Document Services',
    featureType: 'Role',
    services: ['Spooler'], psModule: 'PrintManagement',
  },
  {
    name: 'AD-Certificate', displayName: 'Active Directory Certificate Services',
    featureType: 'Role',
    services: ['CertSvc'], psModule: 'ADCSDeployment',
    images: { CertSvc: 'C:\\Windows\\System32\\certsrv.exe' },
    aliases: ['ADCS-Cert-Authority', 'ADCS-Web-Enrollment'],
  },
  {
    name: 'FS-DFS-Namespace', displayName: 'DFS Namespaces',
    featureType: 'Role Service',
    services: ['Dfs'], psModule: 'DFSN',
    images: { Dfs: 'C:\\Windows\\System32\\dfssvc.exe' },
  },
  {
    name: 'FS-DFS-Replication', displayName: 'DFS Replication',
    featureType: 'Role Service',
    services: ['DFSR'], psModule: 'DFSR',
    images: { DFSR: 'C:\\Windows\\System32\\DFSR.exe' },
  },
  {
    name: 'Failover-Clustering', displayName: 'Failover Clustering',
    featureType: 'Feature',
    services: ['ClusSvc'], psModule: 'FailoverClusters',
    images: { ClusSvc: 'C:\\Windows\\Cluster\\clussvc.exe' },
  },
  {
    name: 'UpdateServices', displayName: 'Windows Server Update Services',
    featureType: 'Role',
    services: ['WsusService'], psModule: 'UpdateServices',
    images: { WsusService: '"C:\\Program Files\\Update Services\\Services\\WsusService.exe"' },
  },
  {
    name: 'RSAT-AD-PowerShell', displayName: 'Active Directory module for Windows PowerShell',
    featureType: 'Feature',
    services: [], psModule: 'ActiveDirectory',
  },
] as const;
