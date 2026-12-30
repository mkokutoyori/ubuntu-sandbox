export enum WindowsDomainRole {
  StandaloneWorkstation = 0,
  MemberWorkstation = 1,
  StandaloneServer = 2,
  MemberServer = 3,
  BackupDomainController = 4,
  PrimaryDomainController = 5,
}

const OS_CONFIGURATIONS: Readonly<Record<WindowsDomainRole, string>> = {
  [WindowsDomainRole.StandaloneWorkstation]: 'Standalone Workstation',
  [WindowsDomainRole.MemberWorkstation]: 'Member Workstation',
  [WindowsDomainRole.StandaloneServer]: 'Standalone Server',
  [WindowsDomainRole.MemberServer]: 'Member Server',
  [WindowsDomainRole.BackupDomainController]: 'Additional/Backup Domain Controller',
  [WindowsDomainRole.PrimaryDomainController]: 'Primary Domain Controller',
};

export interface DomainRoleFacts {
  readonly server: boolean;
  readonly member: boolean;
  readonly controller: 'primary' | 'backup' | null;
}

export function domainRoleOf(facts: DomainRoleFacts): WindowsDomainRole {
  if (facts.controller !== null) {
    return facts.controller === 'primary' ? WindowsDomainRole.PrimaryDomainController : WindowsDomainRole.BackupDomainController;
  }
  if (facts.server) return facts.member ? WindowsDomainRole.MemberServer : WindowsDomainRole.StandaloneServer;
  return facts.member ? WindowsDomainRole.MemberWorkstation : WindowsDomainRole.StandaloneWorkstation;
}

export function productTypeOf(role: WindowsDomainRole): number {
  if (role <= WindowsDomainRole.MemberWorkstation) return 1;
  return role >= WindowsDomainRole.BackupDomainController ? 2 : 3;
}

export function osConfigurationName(role: WindowsDomainRole): string {
  return OS_CONFIGURATIONS[role];
}
