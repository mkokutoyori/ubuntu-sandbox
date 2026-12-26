/**
 * SmbShareTable — per-device share table backing both `net share` (cmd)
 * and `New/Get/Remove-SmbShare` (PowerShell), and consulted by
 * `SmbServerHandler` for tree-connect/read/write permission checks.
 *
 * Instance-owned (constructed once per device, e.g. `WindowsPC.smbShares`)
 * rather than the module-level `Map` `WinNetShare.ts` used to key by
 * hostname — PRD-Windows-Server.md §7 risk 6 flags that pattern as
 * leaking state across devices that share a hostname and across tests.
 */

import { cimNotFoundByProperty } from '@/network/devices/windows/cimQuery';
import type { SharePermission, SmbShare, SmbShareView } from './SmbTypes';
import { accountNameOf, type PrincipalKey } from '../../PrincipalName';

export class SmbShareTable {
  private readonly shares = new Map<string, SmbShare>();

  constructor(private readonly principalKey: PrincipalKey = accountNameOf) {
    this.seedDefaults();
  }

  private seedDefaults(): void {
    this.shares.set('admin$', {
      name: 'ADMIN$', path: 'C:\\Windows', description: 'Remote Admin', special: true,
      permissions: new Map([['Administrators', 'Full']]),
    });
    this.shares.set('c$', {
      name: 'C$', path: 'C:\\', description: 'Default share', special: true,
      permissions: new Map([['Administrators', 'Full']]),
    });
    this.shares.set('ipc$', {
      name: 'IPC$', path: '', description: 'Remote IPC', special: true,
      permissions: new Map(),
    });
  }

  list(): SmbShare[] {
    return [...this.shares.values()];
  }

  get(name: string): SmbShare | undefined {
    return this.shares.get(name.toLowerCase());
  }

  /** Effective share permission for `principal` — exact match, else `Everyone`, else none. */
  permissionFor(share: SmbShare, principal: string, groups: readonly string[]): SharePermission | null {
    const granted = (account: string): SharePermission | null => {
      const wanted = this.principalKey(account);
      for (const [holder, access] of share.permissions) {
        if (this.principalKey(holder) === wanted) return access;
      }
      return null;
    };
    const byUser = granted(principal);
    if (byUser) return byUser;
    for (const g of groups) {
      const byGroup = granted(g);
      if (byGroup) return byGroup;
    }
    return granted('Everyone');
  }

  grant(name: string, account: string, access: SharePermission): { ok: boolean; message: string } {
    const share = this.shares.get(name.toLowerCase());
    if (!share) return { ok: false, message: `No SMB share exists with the name "${name}".` };
    for (const holder of [...share.permissions.keys()]) {
      if (this.principalKey(holder) === this.principalKey(account)) share.permissions.delete(holder);
    }
    share.permissions.set(account, access);
    return { ok: true, message: '' };
  }

  revoke(name: string, account: string): { ok: boolean; message: string } {
    const share = this.shares.get(name.toLowerCase());
    if (!share) return { ok: false, message: `No SMB share exists with the name "${name}".` };
    for (const holder of [...share.permissions.keys()]) {
      if (this.principalKey(holder) === this.principalKey(account)) share.permissions.delete(holder);
    }
    return { ok: true, message: '' };
  }

  add(
    name: string,
    path: string,
    opts: { description?: string; permissions?: Map<string, SharePermission>; encryptData?: boolean } = {},
  ): { ok: boolean; message: string } {
    if (this.shares.has(name.toLowerCase())) {
      return { ok: false, message: `The specified share name already exists.` };
    }
    this.shares.set(name.toLowerCase(), {
      name, path, description: opts.description ?? '', special: false,
      permissions: opts.permissions ?? new Map([['Everyone', 'Read']]),
      encryptData: opts.encryptData === true,
    });
    return { ok: true, message: '' };
  }

  setEncryptData(name: string, encryptData: boolean): { ok: boolean; message: string } {
    const share = this.shares.get(name.toLowerCase());
    if (!share) return { ok: false, message: cimNotFoundByProperty('MSFT_SmbShare', 'Name', name) };
    share.encryptData = encryptData;
    return { ok: true, message: '' };
  }

  remove(name: string): { ok: boolean; message: string } {
    const key = name.toLowerCase();
    const share = this.shares.get(key);
    if (!share) return { ok: false, message: 'This shared resource does not exist.' };
    if (share.special) return { ok: false, message: 'The specified share name cannot be deleted.' };
    this.shares.delete(key);
    return { ok: true, message: '' };
  }

  toView(share: SmbShare): SmbShareView {
    return {
      name: share.name, path: share.path, description: share.description, special: share.special,
      encryptData: share.encryptData === true,
      permissions: [...share.permissions.entries()].map(([principal, access]) => ({ principal, access })),
    };
  }
}
