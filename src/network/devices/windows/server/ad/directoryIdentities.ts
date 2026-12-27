import { AUTHENTICATED_USERS_SID, EVERYONE_SID } from '../../security/AccessToken';
import type { DirectoryEntry, DirectoryTree } from './ldap/DirectoryTree';
import { parseDN } from './ldap/LdapDN';

export interface DirectoryRequester {
  readonly sam: string;
  readonly names: ReadonlySet<string>;
  readonly sids: ReadonlySet<string>;
}

const valueOf = (entry: DirectoryEntry, attribute: string): string => entry.attributes.get(attribute)?.[0] ?? '';

export function directoryRequester(tree: DirectoryTree, sam: string): DirectoryRequester {
  const names = new Set<string>([sam.toLowerCase()]);
  const sids = new Set<string>([AUTHENTICATED_USERS_SID, EVERYONE_SID]);
  const visit = (current: DirectoryEntry): void => {
    const sid = valueOf(current, 'objectsid');
    if (sid !== '') sids.add(sid);
    for (const dn of current.attributes.get('memberof') ?? []) {
      const group = tree.getByDn(parseDN(dn));
      const name = group === null ? '' : valueOf(group, 'samaccountname').toLowerCase();
      if (group === null || name === '' || names.has(name)) continue;
      names.add(name);
      visit(group);
    }
  };
  const entry = tree.search(tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: 'sAMAccountName', value: sam })
    .find((candidate) => valueOf(candidate, 'isdeleted').toUpperCase() !== 'TRUE');
  if (entry !== undefined) visit(entry);
  return { sam, names, sids };
}
