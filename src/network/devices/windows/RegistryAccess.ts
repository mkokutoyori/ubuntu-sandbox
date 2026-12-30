import { accountNameOf, type PrincipalKey } from './PrincipalName';

export const REGISTRY_RIGHTS = {
  QueryValues: 0x1,
  SetValue: 0x2,
  CreateSubKey: 0x4,
  EnumerateSubKeys: 0x8,
  Notify: 0x10,
  CreateLink: 0x20,
  Delete: 0x10000,
  ReadPermissions: 0x20000,
  WriteKey: 0x20006,
  ReadKey: 0x20019,
  ChangePermissions: 0x40000,
  TakeOwnership: 0x80000,
  FullControl: 0xf003f,
} as const;

export type RegistryRight = keyof typeof REGISTRY_RIGHTS;

export interface RegistryAce {
  readonly principal: string;
  readonly type: 'allow' | 'deny';
  readonly rights: number;
  readonly containerInherit: boolean;
  readonly inheritOnly?: boolean;
  readonly inherited?: boolean;
}

export interface RegistrySecurity {
  readonly owner: string;
  readonly isProtected: boolean;
  readonly rules: readonly RegistryAce[];
}

const NAMES_BY_DESCENDING_VALUE = (Object.entries(REGISTRY_RIGHTS) as Array<[RegistryRight, number]>).sort((a, b) => b[1] - a[1]);
const ALIASES: Readonly<Record<string, RegistryRight>> = { executekey: 'ReadKey' };

export function registryRightsText(rights: number): string {
  const names: string[] = [];
  let remaining = rights;
  for (const [name, value] of NAMES_BY_DESCENDING_VALUE) {
    if ((remaining & value) !== value) continue;
    names.unshift(name);
    remaining &= ~value;
    if (remaining === 0) return names.join(', ');
  }
  return String(rights);
}

export function registryRightsOf(text: string): number | null {
  const trimmed = text.trim();
  if (/^-?\d+$/.test(trimmed)) return Number(trimmed);
  let rights = 0;
  for (const word of trimmed.split(',').map((part) => part.trim().toLowerCase())) {
    const found = NAMES_BY_DESCENDING_VALUE.find(([name]) => name.toLowerCase() === (ALIASES[word]?.toLowerCase() ?? word));
    if (found === undefined) return null;
    rights |= found[1];
  }
  return rights;
}

const everywhere = (principal: string, right: RegistryRight, inheritOnly = false): RegistryAce =>
  ({ principal, type: 'allow', rights: REGISTRY_RIGHTS[right], containerInherit: true, ...(inheritOnly ? { inheritOnly } : {}) });

export const MACHINE_HIVE_RULES: readonly RegistryAce[] = [
  everywhere('CREATOR OWNER', 'FullControl', true),
  everywhere('NT AUTHORITY\\SYSTEM', 'FullControl'),
  everywhere('BUILTIN\\Administrators', 'FullControl'),
  everywhere('BUILTIN\\Users', 'ReadKey'),
  everywhere('APPLICATION PACKAGE AUTHORITY\\ALL APPLICATION PACKAGES', 'ReadKey'),
];

export function userHiveRules(account: string): readonly RegistryAce[] {
  return [
    everywhere(account, 'FullControl'),
    everywhere('NT AUTHORITY\\SYSTEM', 'FullControl'),
    everywhere('BUILTIN\\Administrators', 'FullControl'),
    everywhere('NT AUTHORITY\\RESTRICTED', 'ReadKey'),
  ];
}

export function inheritedRules(parent: readonly RegistryAce[]): RegistryAce[] {
  return parent.filter((ace) => ace.containerInherit).map((ace) => ({ ...ace, inherited: true }));
}

export function rulesPermit(rules: readonly RegistryAce[], identities: ReadonlySet<string>, right: RegistryRight, keyOf: PrincipalKey = accountNameOf): boolean {
  const wanted = REGISTRY_RIGHTS[right];
  const held = new Set([...identities].map(keyOf));
  const applying = rules.filter((ace) => ace.inheritOnly !== true && held.has(keyOf(ace.principal)));
  if (applying.some((ace) => ace.type === 'deny' && (ace.rights & wanted) !== 0)) return false;
  return applying.some((ace) => ace.type === 'allow' && (ace.rights & wanted) === wanted);
}
