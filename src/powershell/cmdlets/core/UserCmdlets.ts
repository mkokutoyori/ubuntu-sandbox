/**
 * UserCmdlets — Get/New/Set/Remove/Enable/Disable/Rename-LocalUser
 *               Get/New/Set/Rename/Remove-LocalGroup
 *               Add/Remove/Get-LocalGroupMember
 *
 * All routing goes through `ctx.providers.users`.
 */

import { securityIdentifierOrNull } from '@/powershell/runtime/dotnetSecurityIdentifier';
import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { UserInfo, GroupInfo, IUserProvider, LocalUserChanges } from '@/powershell/providers/PSProviders';
import { declaredAs, psValueToString } from '@/powershell/runtime/PSExpansion';
import { wildcardMatches } from '@/powershell/runtime/PSWildcard';
import { securePasswordOf } from './SecurePassword';
import { NERR_MESSAGES } from '@/network/devices/windows/NerrMessages';

const INVALID_PASSWORD = 'Unable to update the password. The value provided for the new password does not meet the length, complexity, or history requirements of the domain.';

function reportAccountFailure(ctx: CmdletContext, message: string, reported: RegExp): void {
  if (message === NERR_MESSAGES.get(2245)) ctx.emitError(INVALID_PASSWORD);
  else if (message && reported.test(message)) ctx.emitError(message);
}

function requireUsers(ctx: CmdletContext): IUserProvider {
  if (!ctx.providers.users) {
    throw new PSRuntimeError(commandNotFoundMessage('Get-LocalUser'));
  }
  return ctx.providers.users;
}

function userToPSObject(u: UserInfo): Record<string, PSValue> {
  return declaredAs({
    Name:             u.name,
    FullName:         u.fullName,
    Description:      u.description,
    SID:              securityIdentifierOrNull(u.sid),
    Enabled:          u.enabled,
    PasswordRequired: u.passwordRequired,
    LastLogon:        u.lastLogon,
    PasswordLastSet:  u.passwordLastSet ?? null,
    AccountExpires:   u.accountExpires ?? null,
    UserMayChangePassword: u.userMayChangePassword ?? true,
    PasswordExpires:  u.passwordExpires ?? null,
    PasswordChangeableDate: u.passwordChangeableDate ?? null,
    PrincipalSource:  'Local',
    ObjectClass:      'User',
  }, 'Microsoft.PowerShell.Commands.LocalUser');
}

function groupToPSObject(g: GroupInfo): Record<string, PSValue> {
  return declaredAs({
    Name:        g.name,
    Description: g.description,
    SID:         securityIdentifierOrNull(g.sid),
    Members:     [...g.members] as PSValue,
  }, 'Microsoft.PowerShell.Commands.LocalGroup');
}

function pickName(ctx: CmdletContext, paramName = 'name'): string | string[] | null {
  const named = ctx.named[paramName];
  if (named !== undefined && named !== null && named !== '') {
    return Array.isArray(named) ? named.map(psValueToString) : psValueToString(named);
  }
  if (ctx.positional.length > 0) {
    const p = ctx.positional[0];
    return Array.isArray(p) ? p.map(psValueToString) : psValueToString(p);
  }
  return null;
}

// ── Get-LocalUser ─────────────────────────────────────────────────────────

export class GetLocalUserCmdlet implements ICmdlet {
  readonly name = 'get-localuser';
  readonly displayName = 'Get-LocalUser';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'SID'] as const;
  readonly parameterValues = { Name: 'localUser' } as const;

  execute(ctx: CmdletContext): PSValue {
    const users = requireUsers(ctx);
    const sid = ctx.named['sid'];
    if (sid !== undefined && sid !== null && sid !== '') {
      const wanted = (Array.isArray(sid) ? sid : [sid]).map(psValueToString);
      const matched = users.listUsers().filter(u => wanted.includes(u.sid));
      for (const missing of wanted.filter(w => !matched.some(u => u.sid === w))) {
        ctx.emitError(`User ${missing} was not found.`);
      }
      return matched.map(userToPSObject) as PSValue;
    }
    const name  = pickName(ctx);
    if (name === null) return users.listUsers().map(userToPSObject) as PSValue;
    const names = Array.isArray(name) ? name : [name];
    const out: UserInfo[] = [];
    for (const n of names) {
      if (/[*?]/.test(n)) {
        const pat = new RegExp('^' + n.replace(/\./g, '\\.').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
        for (const u of users.listUsers()) if (pat.test(u.name)) out.push(u);
        continue;
      }
      const u = users.getUser(n);
      if (u) out.push(u);
      else ctx.emitError(`User ${n} was not found.`);
    }
    return out.map(userToPSObject) as PSValue;
  }
}

// ── New-LocalUser ─────────────────────────────────────────────────────────

export class NewLocalUserCmdlet implements ICmdlet {
  readonly name = 'new-localuser';
  readonly displayName = 'New-LocalUser';
  readonly aliases = [] as const;
  readonly parameters = ['AccountExpires', 'AccountNeverExpires', 'Description', 'Disabled', 'FullName', 'Name', 'NoPassword', 'Password', 'PasswordNeverExpires', 'UserMayNotChangePassword'] as const;
  readonly parameterValues = { Name: 'localUser' } as const;

  execute(ctx: CmdletContext): PSValue {
    const users = requireUsers(ctx);
    const name  = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    if (!name) { ctx.emitError('New-LocalUser requires -Name'); return null; }

    const opts = {
      password:    ctx.named['password']    ? securePasswordOf(ctx, 'password')    : undefined,
      fullName:    ctx.named['fullname']    ? psValueToString(ctx.named['fullname'])    : undefined,
      description: ctx.named['description'] ? psValueToString(ctx.named['description']) : undefined,
      noPassword:  ctx.named['nopassword'] === true,
    };
    const msg = users.createUser(name, opts);
    reportAccountFailure(ctx, msg, /error|denied|exists/i);
    if (msg !== '') return null;
    const changes: LocalUserChanges = {};
    const expires = ctx.named['accountexpires'];
    if (expires instanceof Date) changes.accountExpires = expires;
    if (ctx.named['disabled'] === true) changes.enabled = false;
    if (ctx.named['passwordneverexpires'] === true) changes.passwordNeverExpires = true;
    if (ctx.named['usermaynotchangepassword'] === true) changes.userMayChangePassword = false;
    if (Object.keys(changes).length > 0) users.setUser(name, changes);
    const u = users.getUser(name);
    return u ? userToPSObject(u) : null;
  }
}

// ── Set-LocalUser ─────────────────────────────────────────────────────────

export class SetLocalUserCmdlet implements ICmdlet {
  readonly name = 'set-localuser';
  readonly displayName = 'Set-LocalUser';
  readonly aliases = [] as const;
  readonly parameters = ['AccountExpires', 'AccountNeverExpires', 'Description', 'Enabled', 'FullName', 'Name', 'Password', 'PasswordNeverExpires', 'UserMayChangePassword'] as const;
  readonly parameterValues = { Name: 'localUser' } as const;

  execute(ctx: CmdletContext): PSValue {
    const users = requireUsers(ctx);
    const name  = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    if (!name) { ctx.emitError('Set-LocalUser requires -Name'); return null; }

    const opts: LocalUserChanges = {};
    if (ctx.named['fullname']    !== undefined) opts.fullName    = psValueToString(ctx.named['fullname']);
    if (ctx.named['description'] !== undefined) opts.description = psValueToString(ctx.named['description']);
    if (ctx.named['password']    !== undefined) opts.password    = securePasswordOf(ctx, 'password');
    if (ctx.named['enabled']     !== undefined) opts.enabled     = ctx.named['enabled'] === true;
    if (ctx.named['accountneverexpires'] === true) opts.accountExpires = null;
    if (ctx.named['usermaychangepassword'] !== undefined) opts.userMayChangePassword = ctx.named['usermaychangepassword'] === true;
    if (ctx.named['passwordneverexpires'] !== undefined) opts.passwordNeverExpires = ctx.named['passwordneverexpires'] === true;
    const expires = ctx.named['accountexpires'];
    if (expires instanceof Date) opts.accountExpires = expires;

    const msg = users.setUser(name, opts);
    reportAccountFailure(ctx, msg, /error|denied|not found/i);
    return null;
  }
}

// ── Remove-LocalUser / Enable / Disable / Rename ──────────────────────────

abstract class UserActionCmdlet implements ICmdlet {
  abstract readonly name: string;
  abstract readonly aliases: readonly string[];
  protected abstract act(users: IUserProvider, name: string, ctx: CmdletContext): string;

  execute(ctx: CmdletContext): PSValue {
    const users = requireUsers(ctx);
    const name  = pickName(ctx);
    if (name === null) { ctx.emitError(`${this.name} requires -Name`); return null; }
    const names = Array.isArray(name) ? name : [name];
    for (const n of names) {
      const msg = this.act(users, n, ctx);
      if (msg && /error|denied|not found/i.test(msg)) ctx.emitError(msg);
    }
    return null;
  }
}

export class RemoveLocalUserCmdlet extends UserActionCmdlet {
  readonly name = 'remove-localuser';
  readonly supportsShouldProcess = true as const;
  readonly displayName = 'Remove-LocalUser';
  readonly aliases = [] as const;
  protected act(u: IUserProvider, n: string) { return u.removeUser(n); }
}
export class EnableLocalUserCmdlet extends UserActionCmdlet {
  readonly name = 'enable-localuser';
  readonly supportsShouldProcess = true as const;
  readonly displayName = 'Enable-LocalUser';
  readonly aliases = [] as const;
  protected act(u: IUserProvider, n: string) { return u.enableUser(n); }
}
export class DisableLocalUserCmdlet extends UserActionCmdlet {
  readonly name = 'disable-localuser';
  readonly supportsShouldProcess = true as const;
  readonly displayName = 'Disable-LocalUser';
  readonly aliases = [] as const;
  protected act(u: IUserProvider, n: string) { return u.disableUser(n); }
}
export class RenameLocalUserCmdlet implements ICmdlet {
  readonly name = 'rename-localuser';
  readonly displayName = 'Rename-LocalUser';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'NewName'] as const;
  readonly parameterValues = { Name: 'localUser' } as const;

  execute(ctx: CmdletContext): PSValue {
    const users = requireUsers(ctx);
    const oldName = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    const newName = psValueToString(ctx.named['newname'] ?? ctx.positional[1] ?? '');
    if (!oldName || !newName) {
      ctx.emitError('Rename-LocalUser requires -Name and -NewName');
      return null;
    }
    const msg = users.renameUser(oldName, newName);
    if (msg) ctx.emitError(msg);
    return null;
  }
}

// ── Get / New / Remove-LocalGroup ─────────────────────────────────────────

export class GetLocalGroupCmdlet implements ICmdlet {
  readonly name = 'get-localgroup';
  readonly displayName = 'Get-LocalGroup';
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const users = requireUsers(ctx);
    const name  = pickName(ctx);
    if (name === null) return users.listGroups().map(groupToPSObject) as PSValue;
    const names = Array.isArray(name) ? name : [name];
    const out: GroupInfo[] = [];
    for (const n of names) {
      const g = users.getGroup(n);
      if (g) out.push(g);
      else ctx.emitError(`Group ${n} was not found.`);
    }
    return out.map(groupToPSObject) as PSValue;
  }
}

export class NewLocalGroupCmdlet implements ICmdlet {
  readonly name = 'new-localgroup';
  readonly displayName = 'New-LocalGroup';
  readonly aliases = [] as const;
  readonly parameters = ['Description', 'Name'] as const;

  execute(ctx: CmdletContext): PSValue {
    const users = requireUsers(ctx);
    const name  = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    if (!name) { ctx.emitError('New-LocalGroup requires -Name'); return null; }
    const description = ctx.named['description'] ? psValueToString(ctx.named['description']) : undefined;
    const msg = users.createGroup(name, { description });
    if (msg && /error|denied|exists/i.test(msg)) ctx.emitError(msg);
    const g = users.getGroup(name);
    return g ? groupToPSObject(g) : null;
  }
}

export class RemoveLocalGroupCmdlet implements ICmdlet {
  readonly name = 'remove-localgroup';
  readonly displayName = 'Remove-LocalGroup';
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const users = requireUsers(ctx);
    const name  = pickName(ctx);
    if (name === null) { ctx.emitError('Remove-LocalGroup requires -Name'); return null; }
    const names = Array.isArray(name) ? name : [name];
    for (const n of names) {
      const msg = users.removeGroup(n);
      if (msg && /error|denied|not found/i.test(msg)) ctx.emitError(msg);
    }
    return null;
  }
}

// ── Add / Remove / Get-LocalGroupMember ───────────────────────────────────

abstract class GroupMemberCmdlet implements ICmdlet {
  abstract readonly name: string;
  abstract readonly aliases: readonly string[];
  readonly parameters = ['Group', 'Member'] as const;
  protected abstract act(users: IUserProvider, group: string, member: string): string;

  execute(ctx: CmdletContext): PSValue {
    const users  = requireUsers(ctx);
    const group  = psValueToString(ctx.named['group']  ?? ctx.positional[0] ?? '');
    const member = ctx.named['member'] ?? ctx.named['members'] ?? ctx.positional[1];
    if (!group || member === undefined || member === null) {
      ctx.emitError(`${this.name} requires -Group and -Member`);
      return null;
    }
    const members = Array.isArray(member) ? member : [member];
    for (const m of members) {
      const msg = this.act(users, group, psValueToString(m));
      if (msg && /error|denied|not found/i.test(msg)) ctx.emitError(msg);
    }
    return null;
  }
}

export class AddLocalGroupMemberCmdlet extends GroupMemberCmdlet {
  readonly name = 'add-localgroupmember';
  readonly displayName = 'Add-LocalGroupMember';
  readonly aliases = [] as const;
  protected act(u: IUserProvider, g: string, m: string) { return u.addGroupMember(g, m); }
}
export class RemoveLocalGroupMemberCmdlet extends GroupMemberCmdlet {
  readonly name = 'remove-localgroupmember';
  readonly displayName = 'Remove-LocalGroupMember';
  readonly aliases = [] as const;
  protected act(u: IUserProvider, g: string, m: string) { return u.removeGroupMember(g, m); }
}

export class SetLocalGroupCmdlet extends UserActionCmdlet {
  readonly name = 'set-localgroup';
  readonly supportsShouldProcess = true as const;
  readonly displayName = 'Set-LocalGroup';
  readonly aliases = ['slg'] as const;
  readonly parameters = ['Description', 'Name'] as const;
  protected act(users: IUserProvider, name: string, ctx: CmdletContext): string {
    return users.describeGroup(name, psValueToString(ctx.named['description'] ?? ''));
  }
}

export class RenameLocalGroupCmdlet implements ICmdlet {
  readonly name = 'rename-localgroup';
  readonly displayName = 'Rename-LocalGroup';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'NewName'] as const;

  execute(ctx: CmdletContext): PSValue {
    const users = requireUsers(ctx);
    const oldName = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    const newName = psValueToString(ctx.named['newname'] ?? ctx.positional[1] ?? '');
    if (!oldName || !newName) {
      ctx.emitError('Rename-LocalGroup requires -Name and -NewName');
      return null;
    }
    const msg = users.renameGroup(oldName, newName);
    if (msg) ctx.emitError(msg);
    return null;
  }
}

export class GetLocalGroupMemberCmdlet implements ICmdlet {
  readonly name = 'get-localgroupmember';
  readonly displayName = 'Get-LocalGroupMember';
  readonly aliases = [] as const;
  readonly parameters = ['Group', 'Name', 'SID', 'Member'] as const;

  execute(ctx: CmdletContext): PSValue {
    const users = requireUsers(ctx);
    const sid = ctx.named['sid'] === undefined ? null : psValueToString(ctx.named['sid']);
    const group = sid === null
      ? psValueToString(ctx.named['group'] ?? ctx.named['name'] ?? ctx.positional[0] ?? '')
      : users.listGroups().find((candidate) => candidate.sid === sid)?.name ?? '';
    const wanted = ctx.named['member'] ?? ctx.positional[1];
    if (!group) { ctx.emitError('Get-LocalGroupMember requires -Group'); return null; }
    const pattern = wanted === undefined ? null : psValueToString(wanted);
    const members = users.getGroupMembers(group).filter((member) => pattern === null
      || wildcardMatches(pattern, member.name) || wildcardMatches(pattern, member.name.slice(member.name.indexOf('\\') + 1)));
    return members.map(u => ({
      ObjectClass:     u.objectClass,
      Name:            u.name,
      PrincipalSource: u.principalSource,
      SID:             securityIdentifierOrNull(u.sid),
    })) as PSValue;
  }
}
