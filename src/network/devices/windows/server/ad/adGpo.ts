export const DEFAULT_DOMAIN_CONTROLLERS_POLICY = 'Default Domain Controllers Policy';

const WELL_KNOWN_GPO_IDS: ReadonlyMap<string, string> = new Map([
  ['default domain policy', '31b2f340-016d-11d2-945f-00c04fb984f9'],
  ['default domain controllers policy', '6ac1786c-016f-11d2-945f-00c04fb984f9'],
]);

export function gpoIdOf(name: string, objectGuid: string): string {
  return WELL_KNOWN_GPO_IDS.get(name.toLowerCase()) ?? objectGuid;
}

export const USER_SETTINGS_DISABLED = 1;
export const COMPUTER_SETTINGS_DISABLED = 2;

export const GPO_STATUSES = ['AllSettingsEnabled', 'UserSettingsDisabled', 'ComputerSettingsDisabled', 'AllSettingsDisabled'] as const;

export interface GpoVersions { user: number; computer: number }

export function decodeGpoVersion(versionNumber: number): GpoVersions {
  return { user: versionNumber >>> 16, computer: versionNumber & 0xffff };
}

export function nextGpoVersion(versionNumber: number, touched: { user: boolean; computer: boolean }): number {
  const { user, computer } = decodeGpoVersion(versionNumber);
  return (((user + (touched.user ? 1 : 0)) << 16) | (computer + (touched.computer ? 1 : 0))) >>> 0;
}

export interface StoredDirectoryObject {
  dn: string;
  attributes: Record<string, string[]>;
}

const POLICY_CONTAINER_DN = /^CN=([^{][^,]*)(,CN=Policies,CN=System,.*)$/i;

export function withPoliciesNamedByGuid<T extends StoredDirectoryObject>(entries: readonly T[]): T[] {
  const renamed = new Map<string, string>();
  const policies = entries.map((entry) => {
    const named = POLICY_CONTAINER_DN.exec(entry.dn);
    if (named === null || !(entry.attributes.objectclass ?? []).includes('groupPolicyContainer')) return entry;
    const cn = `{${gpoIdOf(named[1], entry.attributes.objectguid?.[0] ?? '')}}`;
    renamed.set(entry.dn.toLowerCase(), `CN=${cn}${named[2]}`);
    return { ...entry, dn: `CN=${cn}${named[2]}`, attributes: { ...entry.attributes, cn: [cn] } };
  });
  if (renamed.size === 0) return policies;
  return policies.map((entry) => {
    const links = entry.attributes.gplink;
    if (links === undefined) return entry;
    const gplink = links.map((link) => {
      const [dn, ...options] = link.split(';');
      return [renamed.get(dn.toLowerCase()) ?? dn, ...options].join(';');
    });
    return { ...entry, attributes: { ...entry.attributes, gplink } };
  });
}
