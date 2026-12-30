import { AUTHENTICATED_USERS_SID, EVERYONE_SID, INTERACTIVE_SID } from './AccessToken';
import { WELL_KNOWN_GROUP_SIDS } from '../WindowsUserManager';

const SID_ALIASES: Readonly<Record<string, string>> = {
  WD: EVERYONE_SID,
  IU: INTERACTIVE_SID,
  SU: 'S-1-5-6',
  ED: 'S-1-5-9',
  AU: AUTHENTICATED_USERS_SID,
  SY: 'S-1-5-18',
  LS: 'S-1-5-19',
  NS: 'S-1-5-20',
  BA: WELL_KNOWN_GROUP_SIDS['Administrators'],
  BU: WELL_KNOWN_GROUP_SIDS['Users'],
  SO: 'S-1-5-32-549',
  BO: WELL_KNOWN_GROUP_SIDS['Backup Operators'],
  ER: WELL_KNOWN_GROUP_SIDS['Event Log Readers'],
};

export interface SddlAce {
  readonly type: string;
  readonly flags: string;
  readonly rights: string;
  readonly objectType: string;
  readonly inheritedObjectType?: string;
  readonly sid: string;
}

export function sddlOwner(sddl: string): string | null {
  const [, owner] = /O:(S-[\d-]+|[A-Z]{2})(?=[GDS]:|$)/.exec(sddl) ?? [];
  return owner === undefined ? null : SID_ALIASES[owner] ?? owner;
}

export function sddlDaclControl(sddl: string): string {
  return /D:([A-Z]*)(?=\(|$|S:)/.exec(sddl)?.[1] ?? '';
}

export function sddlDacl(sddl: string): readonly SddlAce[] | null {
  const start = sddl.indexOf('D:');
  if (start < 0) return null;
  const rest = sddl.slice(start + 2);
  const end = rest.search(/S:(?![^(]*\))/);
  const dacl = end < 0 ? rest : rest.slice(0, end);
  return [...dacl.matchAll(/\(([^)]*)\)/g)].map(([, body]) => {
    const [type = '', flags = '', rights = '', objectType = '', inheritedObjectType = '', trustee = ''] = body.split(';');
    return { type: type.toUpperCase(), flags, rights, objectType: objectType.toLowerCase(),
      ...(inheritedObjectType === '' ? {} : { inheritedObjectType: inheritedObjectType.toLowerCase() }), sid: SID_ALIASES[trustee.toUpperCase()] ?? trustee };
  });
}

export function renderDacl(control: string, aces: readonly SddlAce[]): string {
  return `D:${control}${aces.map((ace) => `(${ace.type};${ace.flags};${ace.rights};${ace.objectType};${ace.inheritedObjectType ?? ''};${ace.sid})`).join('')}`;
}
