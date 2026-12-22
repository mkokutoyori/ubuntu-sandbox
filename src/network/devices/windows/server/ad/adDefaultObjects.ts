export interface DefaultGroupSpec {
  readonly cn: string;
  readonly container: 'Users' | 'Builtin';
  readonly sid: string;
  readonly groupType: number;
  readonly members: readonly string[];
  readonly description: string;
}

export const DEFAULT_GROUPS: readonly DefaultGroupSpec[] = [
  { cn: 'Allowed RODC Password Replication Group', container: 'Users', sid: '571', groupType: -2147483644, members: [], description: 'Members in this group can have their passwords replicated to all ' },
  { cn: 'Cert Publishers', container: 'Users', sid: '517', groupType: -2147483644, members: [], description: 'Members of this group are permitted to publish certificates to th' },
  { cn: 'Denied RODC Password Replication Group', container: 'Users', sid: '572', groupType: -2147483644, members: ['krbtgt', 'Group Policy Creator Owners', 'Domain Admins', 'Domain Controllers', 'Schema Admins', 'Enterprise Admins', 'Read-only Domain Controllers', 'Cert Publishers'], description: 'Members in this group cannot have their passwords replicated to a' },
  { cn: 'DnsAdmins', container: 'Users', sid: '1101', groupType: -2147483644, members: [], description: 'DNS Administrators Group' },
  { cn: 'DnsUpdateProxy', container: 'Users', sid: '1102', groupType: -2147483646, members: [], description: 'DNS clients who are permitted to perform dynamic updates on behal' },
  { cn: 'Domain Admins', container: 'Users', sid: '512', groupType: -2147483646, members: ['Administrator'], description: 'Designated administrators of the domain' },
  { cn: 'Domain Computers', container: 'Users', sid: '515', groupType: -2147483646, members: [], description: 'All workstations and servers joined to the domain' },
  { cn: 'Domain Controllers', container: 'Users', sid: '516', groupType: -2147483646, members: [], description: 'All domain controllers in the domain' },
  { cn: 'Domain Guests', container: 'Users', sid: '514', groupType: -2147483646, members: [], description: 'All domain guests' },
  { cn: 'Domain Users', container: 'Users', sid: '513', groupType: -2147483646, members: [], description: 'All domain users' },
  { cn: 'Enterprise Admins', container: 'Users', sid: '519', groupType: -2147483640, members: ['Administrator'], description: 'Designated administrators of the enterprise' },
  { cn: 'Enterprise Read-only Domain Controllers', container: 'Users', sid: '498', groupType: -2147483640, members: [], description: 'Members of this group are Read-Only Domain Controllers in the ent' },
  { cn: 'Group Policy Creator Owners', container: 'Users', sid: '520', groupType: -2147483646, members: ['Administrator'], description: 'Members in this group can modify group policy for the domain' },
  { cn: 'Protected Users', container: 'Users', sid: '525', groupType: -2147483646, members: [], description: 'Members of this group are afforded additional protections against' },
  { cn: 'RAS and IAS Servers', container: 'Users', sid: '553', groupType: -2147483644, members: [], description: 'Servers in this group can access remote access properties of user' },
  { cn: 'Read-only Domain Controllers', container: 'Users', sid: '521', groupType: -2147483646, members: [], description: 'Members of this group are Read-Only Domain Controllers in the dom' },
  { cn: 'Schema Admins', container: 'Users', sid: '518', groupType: -2147483640, members: ['Administrator'], description: 'Designated administrators of the schema' },
  { cn: 'Account Operators', container: 'Builtin', sid: 'S-1-5-32-548', groupType: -2147483643, members: [], description: 'Members can administer domain user and group accounts' },
  { cn: 'Administrators', container: 'Builtin', sid: 'S-1-5-32-544', groupType: -2147483643, members: ['Administrator', 'Domain Admins', 'Enterprise Admins'], description: 'Administrators have complete and unrestricted access to the compu' },
  { cn: 'Backup Operators', container: 'Builtin', sid: 'S-1-5-32-551', groupType: -2147483643, members: [], description: 'Backup Operators can override security restrictions for the sole ' },
  { cn: 'Certificate Service DCOM Access', container: 'Builtin', sid: 'S-1-5-32-574', groupType: -2147483643, members: [], description: 'Members of this group are allowed to connect to Certification Aut' },
  { cn: 'Cryptographic Operators', container: 'Builtin', sid: 'S-1-5-32-569', groupType: -2147483643, members: [], description: 'Members are authorized to perform cryptographic operations.' },
  { cn: 'Distributed COM Users', container: 'Builtin', sid: 'S-1-5-32-562', groupType: -2147483643, members: [], description: 'Members are allowed to launch, activate and use Distributed COM o' },
  { cn: 'Event Log Readers', container: 'Builtin', sid: 'S-1-5-32-573', groupType: -2147483643, members: [], description: 'Members of this group can read event logs from local machine' },
  { cn: 'Guests', container: 'Builtin', sid: 'S-1-5-32-546', groupType: -2147483643, members: ['Guest', 'Domain Guests'], description: 'Guests have the same access as members of the Users group by defa' },
  { cn: 'IIS_IUSRS', container: 'Builtin', sid: 'S-1-5-32-568', groupType: -2147483643, members: ['S-1-5-17'], description: 'Built-in group used by Internet Information Services.' },
  { cn: 'Incoming Forest Trust Builders', container: 'Builtin', sid: 'S-1-5-32-557', groupType: -2147483643, members: [], description: 'Members of this group can create incoming, one-way trusts to this' },
  { cn: 'Network Configuration Operators', container: 'Builtin', sid: 'S-1-5-32-556', groupType: -2147483643, members: [], description: 'Members in this group can have some administrative privileges to ' },
  { cn: 'Performance Log Users', container: 'Builtin', sid: 'S-1-5-32-559', groupType: -2147483643, members: [], description: 'Members of this group may schedule logging of performance counter' },
  { cn: 'Performance Monitor Users', container: 'Builtin', sid: 'S-1-5-32-558', groupType: -2147483643, members: [], description: 'Members of this group can access performance counter data locally' },
  { cn: 'Pre-Windows 2000 Compatible Access', container: 'Builtin', sid: 'S-1-5-32-554', groupType: -2147483643, members: ['S-1-5-11'], description: 'A backward compatibility group which allows read access on all us' },
  { cn: 'Print Operators', container: 'Builtin', sid: 'S-1-5-32-550', groupType: -2147483643, members: [], description: 'Members can administer domain printers' },
  { cn: 'Remote Desktop Users', container: 'Builtin', sid: 'S-1-5-32-555', groupType: -2147483643, members: [], description: 'Members in this group are granted the right to logon remotely' },
  { cn: 'Remote Management Users', container: 'Builtin', sid: 'S-1-5-32-580', groupType: -2147483643, members: [], description: 'Members of this group can access WMI resources over management protocols (such as WS-Management via the Windows Remote Management service). This applies only to WMI namespaces that grant access to the user.' },
  { cn: 'Replicator', container: 'Builtin', sid: 'S-1-5-32-552', groupType: -2147483643, members: [], description: 'Supports file replication in a domain' },
  { cn: 'Server Operators', container: 'Builtin', sid: 'S-1-5-32-549', groupType: -2147483643, members: [], description: 'Members can administer domain servers' },
  { cn: 'Terminal Server License Servers', container: 'Builtin', sid: 'S-1-5-32-561', groupType: -2147483643, members: [], description: 'Members of this group can update user accounts in Active Director' },
  { cn: 'Users', container: 'Builtin', sid: 'S-1-5-32-545', groupType: -2147483643, members: ['Domain Users', 'S-1-5-4', 'S-1-5-11'], description: 'Users are prevented from making accidental or intentional system-' },
  { cn: 'Windows Authorization Access Group', container: 'Builtin', sid: 'S-1-5-32-560', groupType: -2147483643, members: ['S-1-5-9'], description: 'Members of this group have access to the computed tokenGroupsGlob' },
];

export const DEFAULT_CONTAINERS: readonly { readonly cn: string; readonly objectClass: string; readonly description?: string }[] = [
  { cn: 'LostAndFound', objectClass: 'lostAndFound', description: 'Default container for orphaned objects' },
  { cn: 'Program Data', objectClass: 'container', description: 'Default location for storage of application data.' },
  { cn: 'NTDS Quotas', objectClass: 'msDS-QuotaContainer', description: 'Quota specifications container' },
  { cn: 'Builtin', objectClass: 'builtinDomain' },
  { cn: 'TPM Devices', objectClass: 'msTPM-InformationObjectsContainer' },
  { cn: 'Keys', objectClass: 'container', description: 'Default container for key credential objects' },
  { cn: 'Infrastructure', objectClass: 'infrastructureUpdate' },
  { cn: 'Managed Service Accounts', objectClass: 'container', description: 'Default container for managed service accounts' },
  { cn: 'ForeignSecurityPrincipals', objectClass: 'container', description: 'Default container for security identifiers (SIDs) associated with objects from external, trusted domains' },
];
