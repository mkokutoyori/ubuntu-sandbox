/**
 * SmbCmdlets — New/Get/Remove-SmbShare, Get-SmbSession, and the
 * New/Get/Remove-SmbMapping family (PRD-Windows-Server.md §5 P3).
 *
 * Provider: ctx.providers.smb (ISmbProvider). Serving a share is
 * live-gated on the FS-FileServer role (PRD §8 acceptance criterion 2);
 * mapping one is not, because any Windows machine maps a drive — see
 * WindowsSmbAdapter.
 * When absent, these throw the same "not recognized" signal every other
 * provider-backed cmdlet uses, falling through to the real "term ... is
 * not recognized" message.
 */

import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { ISmbProvider, SmbShareInfo, SmbSessionInfo, SmbConnectionInfo } from '@/powershell/providers/PSProviders';
import { mayProceed } from '../confirmation';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import { SMB_SERVER_SETTINGS } from '@/network/devices/windows/SmbServerConfiguration';
import { SMB_CLIENT_SETTINGS } from '@/network/devices/windows/SmbClientConfiguration';
import type { SmbSettingDefinition } from '@/network/devices/windows/SmbConfiguration';
import { booleanArgument } from '@/powershell/runtime/semantics/BooleanArgument';

function requireSmb(ctx: CmdletContext): ISmbProvider {
  if (!ctx.providers.smb) {
    throw new PSRuntimeError(commandNotFoundMessage('New-SmbShare'));
  }
  return ctx.providers.smb;
}

function shareToPSObject(s: SmbShareInfo): Record<string, PSValue> {
  return {
    Name: s.name, Path: s.path, Description: s.description,
    ShareState: 'Online', ShareType: s.special ? 'Special' : 'FileSystemDirectory',
    ScopeName: '*', EncryptData: s.encryptData,
  };
}

const byShareName = (a: SmbShareInfo, b: SmbShareInfo): number => {
  const left = a.name.toUpperCase();
  const right = b.name.toUpperCase();
  return left < right ? -1 : left > right ? 1 : 0;
};

function sessionToPSObject(s: SmbSessionInfo): Record<string, PSValue> {
  return {
    SessionId: s.id, ClientComputerName: s.clientIp, ClientUserName: s.user,
    NumOpens: s.numOpens, Dialect: s.dialect, ScopeName: '*', SecondsExists: s.secondsExists,
  };
}

function connectionToPSObject(c: SmbConnectionInfo): Record<string, PSValue> {
  return {
    ServerName: c.server, ShareName: c.share, UserName: c.userName, Credential: c.credential,
    Dialect: c.dialect, NumOpens: c.numOpens, Encrypted: c.encrypted, Signed: c.signed,
  };
}

function booleanParameters(ctx: CmdletContext, cmdlet: string, parameters: readonly string[]): Map<string, boolean> | null {
  const values = new Map<string, boolean>();
  for (const parameter of parameters) {
    const raw = ctx.named[parameter.toLowerCase()];
    if (raw === undefined) continue;
    const parsed = booleanArgument(parameter, raw);
    if (parsed.ok === false) {
      ctx.emitError(`${cmdlet} : ${parsed.message}`);
      return null;
    }
    values.set(parameter, parsed.value);
  }
  return values;
}

function namesOf(ctx: CmdletContext): string[] {
  const raw = ctx.named['name'] ?? (ctx.positional.length > 0 ? ctx.positional[0] : undefined);
  if (raw === undefined) return [];
  return Array.isArray(raw) ? raw.map(psValueToString) : [psValueToString(raw)];
}

function principalsOf(ctx: CmdletContext, key: string): string[] {
  const raw = ctx.named[key];
  if (raw === undefined) return [];
  return Array.isArray(raw) ? raw.map(psValueToString) : [psValueToString(raw)];
}

// ── Get-SmbShare ─────────────────────────────────────────────────────────────

export class GetSmbShareCmdlet implements ICmdlet {
  readonly name = 'get-smbshare';
  readonly displayName = 'Get-SmbShare';
  readonly aliases = [] as const;
  readonly parameters = ['Name'] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    const names = namesOf(ctx);
    if (names.length === 0) return [...smb.listShares()].sort(byShareName).map(shareToPSObject) as PSValue;
    const out: Record<string, PSValue>[] = [];
    for (const n of names) {
      const s = smb.getShare(n);
      if (!s) { ctx.emitError(`Get-SmbShare : No SMB share exists with the name "${n}".`); continue; }
      out.push(shareToPSObject(s));
    }
    return out as PSValue;
  }
}

// ── New-SmbShare ─────────────────────────────────────────────────────────────

export class NewSmbShareCmdlet implements ICmdlet {
  readonly name = 'new-smbshare';
  readonly displayName = 'New-SmbShare';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Path', 'Description', 'FullAccess', 'ChangeAccess', 'ReadAccess', 'EncryptData'] as const;
  readonly parameterValues = { Path: 'path' } as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    const path = psValueToString(ctx.named['path'] ?? ctx.positional[1] ?? '');
    if (!name || !path) {
      ctx.emitError('New-SmbShare : Cannot process command because of one or more missing mandatory parameters: Name Path.');
      return null;
    }
    const booleans = booleanParameters(ctx, 'New-SmbShare', ['EncryptData']);
    if (booleans === null) return null;
    const res = smb.newShare(name, path, {
      description: ctx.named['description'] !== undefined ? psValueToString(ctx.named['description']) : undefined,
      fullAccess: principalsOf(ctx, 'fullaccess'),
      changeAccess: principalsOf(ctx, 'changeaccess'),
      readAccess: principalsOf(ctx, 'readaccess'),
      encryptData: booleans.get('EncryptData') === true,
    });
    if (!res.ok) { ctx.emitError(`New-SmbShare : ${res.message}`); return null; }
    const share = smb.getShare(name);
    return share ? shareToPSObject(share) : null;
  }
}

function accessRightOf(ctx: CmdletContext): 'Full' | 'Change' | 'Read' | null {
  const raw = psValueToString(ctx.named['accessright'] ?? '').toLowerCase();
  return raw === 'full' ? 'Full' : raw === 'change' ? 'Change' : raw === 'read' ? 'Read' : null;
}

export class GetSmbShareAccessCmdlet implements ICmdlet {
  readonly name = 'get-smbshareaccess';
  readonly displayName = 'Get-SmbShareAccess';
  readonly aliases = [] as const;
  readonly parameters = ['Name'] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    const names = namesOf(ctx);
    if (names.length === 0) {
      ctx.emitError('Get-SmbShareAccess : Cannot process command because of one or more missing mandatory parameters: Name.');
      return null;
    }
    const out: Record<string, PSValue>[] = [];
    for (const n of names) {
      const entries = smb.listShareAccess?.(n) ?? null;
      if (entries === null) { ctx.emitError(`Get-SmbShareAccess : No SMB share exists with the name "${n}".`); continue; }
      for (const e of entries) {
        out.push({ Name: n, ScopeName: '*', AccountName: e.account, AccessControlType: 'Allow', AccessRight: e.access });
      }
    }
    return out as PSValue;
  }
}

export class GrantSmbShareAccessCmdlet implements ICmdlet {
  readonly name = 'grant-smbshareaccess';
  readonly displayName = 'Grant-SmbShareAccess';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'AccountName', 'AccessRight', 'Force'] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    const accounts = principalsOf(ctx, 'accountname');
    const right = accessRightOf(ctx);
    if (namesOf(ctx).length === 0 || accounts.length === 0 || right === null) {
      ctx.emitError('Grant-SmbShareAccess : Cannot process command because of one or more missing mandatory parameters: Name AccountName AccessRight.');
      return null;
    }
    const out: Record<string, PSValue>[] = [];
    for (const n of namesOf(ctx)) {
      for (const account of accounts) {
        const res = smb.grantShareAccess?.(n, account, right) ?? { ok: false, message: 'This computer cannot change share access.' };
        if (!res.ok) { ctx.emitError(`Grant-SmbShareAccess : ${res.message}`); continue; }
      }
      for (const e of smb.listShareAccess?.(n) ?? []) {
        out.push({ Name: n, ScopeName: '*', AccountName: e.account, AccessControlType: 'Allow', AccessRight: e.access });
      }
    }
    return out as PSValue;
  }
}

export class RevokeSmbShareAccessCmdlet implements ICmdlet {
  readonly name = 'revoke-smbshareaccess';
  readonly displayName = 'Revoke-SmbShareAccess';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'AccountName', 'Force'] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    const accounts = principalsOf(ctx, 'accountname');
    if (namesOf(ctx).length === 0 || accounts.length === 0) {
      ctx.emitError('Revoke-SmbShareAccess : Cannot process command because of one or more missing mandatory parameters: Name AccountName.');
      return null;
    }
    const out: Record<string, PSValue>[] = [];
    for (const n of namesOf(ctx)) {
      for (const account of accounts) {
        const res = smb.revokeShareAccess?.(n, account) ?? { ok: false, message: 'This computer cannot change share access.' };
        if (!res.ok) { ctx.emitError(`Revoke-SmbShareAccess : ${res.message}`); continue; }
      }
      for (const e of smb.listShareAccess?.(n) ?? []) {
        out.push({ Name: n, ScopeName: '*', AccountName: e.account, AccessControlType: 'Allow', AccessRight: e.access });
      }
    }
    return out as PSValue;
  }
}

// ── Remove-SmbShare ──────────────────────────────────────────────────────────

export class RemoveSmbShareCmdlet implements ICmdlet {
  readonly name = 'remove-smbshare';
  readonly displayName = 'Remove-SmbShare';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Force'] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    for (const n of namesOf(ctx)) {
      const res = smb.removeShare(n);
      if (!res.ok) ctx.emitError(`Remove-SmbShare : ${res.message}`);
    }
    return null;
  }
}

export class SetSmbShareCmdlet implements ICmdlet {
  readonly name = 'set-smbshare';
  readonly displayName = 'Set-SmbShare';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'EncryptData', 'Force', 'PassThru', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    const names = namesOf(ctx);
    if (names.length === 0) {
      ctx.emitError('Set-SmbShare : Cannot process command because of one or more missing mandatory parameters: Name.');
      return null;
    }
    const booleans = booleanParameters(ctx, 'Set-SmbShare', ['EncryptData']);
    if (booleans === null) return null;
    const encrypt = booleans.get('EncryptData') ?? null;
    if (ctx.named['force'] === undefined && !mayProceed(ctx, 'Set-SmbShare', 'High')) return null;
    const out: Record<string, PSValue>[] = [];
    for (const n of names) {
      if (encrypt !== null) {
        const res = smb.setShareEncryption?.(n, encrypt) ?? { ok: false, message: 'This computer cannot change share settings.' };
        if (!res.ok) { ctx.emitError(`Set-SmbShare : ${res.message}`); continue; }
      }
      const share = smb.getShare(n);
      if (share && ctx.named['passthru'] !== undefined) out.push(shareToPSObject(share));
    }
    return out.length === 0 ? null : out as PSValue;
  }
}

// ── Get-SmbSession ───────────────────────────────────────────────────────────

function sessionsMatching(ctx: CmdletContext, smb: ISmbProvider): SmbSessionInfo[] {
  const ids = principalsOf(ctx, 'sessionid').map(Number);
  const computers = principalsOf(ctx, 'clientcomputername').map(v => v.toLowerCase());
  const users = principalsOf(ctx, 'clientusername').map(v => v.toLowerCase());
  return smb.listSessions()
    .filter(s => ids.length === 0 || ids.includes(s.id))
    .filter(s => computers.length === 0 || computers.includes(s.clientIp.toLowerCase()))
    .filter(s => users.length === 0 || users.includes(s.user.toLowerCase()));
}

export class GetSmbSessionCmdlet implements ICmdlet {
  readonly name = 'get-smbsession';
  readonly displayName = 'Get-SmbSession';
  readonly aliases = [] as const;
  readonly parameters = ['SessionId', 'ClientComputerName', 'ClientUserName'] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    return sessionsMatching(ctx, smb).map(sessionToPSObject) as PSValue;
  }
}

export class CloseSmbSessionCmdlet implements ICmdlet {
  readonly name = 'close-smbsession';
  readonly displayName = 'Close-SmbSession';
  readonly aliases = [] as const;
  readonly parameters = ['SessionId', 'ClientComputerName', 'ClientUserName', 'Force', 'PassThru', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    const targets = sessionsMatching(ctx, smb);
    if (ctx.named['force'] === undefined && !mayProceed(ctx, 'Close-SmbSession', 'High')) return null;
    const closed: Record<string, PSValue>[] = [];
    for (const session of targets) {
      if (smb.closeSession?.(session.id)) closed.push(sessionToPSObject(session));
    }
    return ctx.named['passthru'] !== undefined ? closed as PSValue : null;
  }
}

export class GetSmbConnectionCmdlet implements ICmdlet {
  readonly name = 'get-smbconnection';
  readonly displayName = 'Get-SmbConnection';
  readonly aliases = [] as const;
  readonly parameters = ['ServerName', 'UserName'] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    const servers = principalsOf(ctx, 'servername').map(v => v.toLowerCase());
    const users = principalsOf(ctx, 'username').map(v => v.toLowerCase());
    return (smb.listConnections?.() ?? [])
      .filter(c => servers.length === 0 || servers.includes(c.server.toLowerCase()))
      .filter(c => users.length === 0 || users.includes(c.userName.toLowerCase()))
      .map(connectionToPSObject) as PSValue;
  }
}

// ─── SMB mappings — the same table `net use` and `New-PSDrive` read ────────

const UNHONOURED_MAPPING_SETTINGS = [
  'BlockNTLM', 'CompressNetworkTraffic',
  'TransportType', 'QuicPort', 'RdmaPort', 'TcpPort', 'SkipCertificateCheck',
  'UseWriteThrough', 'GlobalMapping',
] as const;

function refusedMappingSetting(ctx: CmdletContext): string | null {
  for (const setting of UNHONOURED_MAPPING_SETTINGS) {
    if (ctx.named[setting.toLowerCase()] !== undefined) return setting;
  }
  return null;
}

function mappingToPSObject(m: { local: string; remote: string; status: string; user: string }): Record<string, PSValue> {
  return { Status: m.status, LocalPath: m.local, RemotePath: m.remote, UserName: m.user };
}

function mappingsOf(smb: ISmbProvider): Array<{ local: string; remote: string; status: string; user: string }> {
  return smb.listMappings?.() ?? [];
}

export class GetSmbMappingCmdlet implements ICmdlet {
  readonly name = 'get-smbmapping';
  readonly displayName = 'Get-SmbMapping';
  readonly aliases = [] as const;
  readonly parameters = ['LocalPath', 'RemotePath'] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    const local = psValueToString(ctx.named['localpath'] ?? ctx.positional[0] ?? '').toLowerCase();
    const remote = psValueToString(ctx.named['remotepath'] ?? ctx.positional[1] ?? '').toLowerCase();
    return mappingsOf(smb)
      .filter(m => !local || m.local.toLowerCase() === local)
      .filter(m => !remote || m.remote.toLowerCase() === remote)
      .map(mappingToPSObject) as PSValue;
  }
}

export class NewSmbMappingCmdlet implements ICmdlet {
  readonly name = 'new-smbmapping';
  readonly displayName = 'New-SmbMapping';
  readonly aliases = [] as const;
  readonly parameters = ['LocalPath', 'RemotePath', 'UserName', 'Password', 'Persistent',
    'SaveCredentials', 'HomeFolder', 'Credential', 'RequireIntegrity', 'RequirePrivacy', 'WhatIf', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    const refused = refusedMappingSetting(ctx);
    if (refused) {
      ctx.emitError(`New-SmbMapping : -${refused} cannot be honoured here — a drive mapping does not carry this setting to the SMB session it opens.`);
      return null;
    }
    const requirements = booleanParameters(ctx, 'New-SmbMapping', ['RequireIntegrity', 'RequirePrivacy']);
    if (requirements === null) return null;
    if (!smb.mapDrive) {
      ctx.emitError('New-SmbMapping : This computer cannot map a network drive.');
      return null;
    }
    const localRaw = psValueToString(ctx.named['localpath'] ?? ctx.positional[0] ?? '');
    const remote = psValueToString(ctx.named['remotepath'] ?? ctx.positional[1] ?? '');
    if (!remote) {
      ctx.emitError('New-SmbMapping : Cannot process command because of one or more missing mandatory parameters: RemotePath.');
      return null;
    }
    const local = localRaw && !localRaw.endsWith(':') ? `${localRaw}:` : localRaw;
    const userName = ctx.named['username'] !== undefined ? psValueToString(ctx.named['username']) : '';
    const password = ctx.named['password'] !== undefined ? psValueToString(ctx.named['password']) : '';
    const credential = userName ? { username: userName, password } : undefined;

    const mapped = smb.mapDrive(local, remote, credential, {
      sign: requirements.get('RequireIntegrity') === true,
      encrypt: requirements.get('RequirePrivacy') === true,
    });
    if (!mapped.ok) {
      ctx.emitError(`New-SmbMapping : ${mapped.error ?? 'The network path was not found.'}`);
      return null;
    }
    const created = mappingsOf(smb).find(m => m.remote.toLowerCase() === remote.toLowerCase());
    return created ? mappingToPSObject(created) : null;
  }
}

export class RemoveSmbMappingCmdlet implements ICmdlet {
  readonly name = 'remove-smbmapping';
  readonly displayName = 'Remove-SmbMapping';
  readonly aliases = [] as const;
  readonly parameters = ['LocalPath', 'RemotePath', 'Force', 'UpdateProfile', 'PassThru', 'WhatIf', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    const local = psValueToString(ctx.named['localpath'] ?? ctx.positional[0] ?? '');
    const remote = psValueToString(ctx.named['remotepath'] ?? ctx.positional[1] ?? '');
    const target = local ? (local.endsWith(':') ? local : `${local}:`) : remote;
    if (!target) {
      ctx.emitError('Remove-SmbMapping : Cannot process command because of one or more missing mandatory parameters: LocalPath.');
      return null;
    }
    const gone = mappingsOf(smb).find(m =>
      (local && m.local.toLowerCase() === target.toLowerCase())
      || (!local && m.remote.toLowerCase() === target.toLowerCase()));
    if (!smb.unmapDrive?.(target)) {
      ctx.emitError(`Remove-SmbMapping : Cannot find the mapping '${target}'.`);
      return null;
    }
    return ctx.named['passthru'] !== undefined && gone ? mappingToPSObject(gone) : null;
  }
}

export class GetSmbServerConfigurationCmdlet implements ICmdlet {
  readonly name = 'get-smbserverconfiguration';
  readonly displayName = 'Get-SmbServerConfiguration';
  readonly aliases = [] as const;
  readonly parameters = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    if (!smb.serverConfiguration) throw new PSRuntimeError(commandNotFoundMessage('Get-SmbServerConfiguration'));
    return Object.fromEntries(smb.serverConfiguration()) as Record<string, PSValue>;
  }
}

function applySmbSettings(
  ctx: CmdletContext, cmdlet: string, settings: readonly SmbSettingDefinition[],
  store: (name: string, value: boolean | number | string) => { ok: boolean; message: string },
): PSValue {
  for (const [key, raw] of Object.entries(ctx.named)) {
    if (['force', 'confirm', 'whatif', 'asjob', 'cimsession', 'throttlelimit'].includes(key.toLowerCase())) continue;
    const setting = settings.find(candidate => candidate.name.toLowerCase() === key.toLowerCase());
    const parsed = setting?.kind === 'boolean' ? booleanArgument(setting.name, raw) : null;
    if (parsed !== null && parsed.ok === false) { ctx.emitError(`${cmdlet} : ${parsed.message}`); return null; }
    const value: boolean | number | string = parsed !== null && parsed.ok ? parsed.value
      : setting?.kind === 'unsigned' ? Number(psValueToString(raw)) : psValueToString(raw);
    const result = store(key, value);
    if (!result.ok) { ctx.emitError(`${cmdlet} : ${result.message}`); return null; }
  }
  return null;
}

export class SetSmbServerConfigurationCmdlet implements ICmdlet {
  readonly name = 'set-smbserverconfiguration';
  readonly displayName = 'Set-SmbServerConfiguration';
  readonly aliases = [] as const;
  readonly parameters = [...SMB_SERVER_SETTINGS.map(setting => setting.name), 'Force', 'Confirm', 'WhatIf'];

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    if (!smb.setServerConfiguration) throw new PSRuntimeError(commandNotFoundMessage('Set-SmbServerConfiguration'));
    return applySmbSettings(ctx, 'Set-SmbServerConfiguration', SMB_SERVER_SETTINGS, (name, value) => smb.setServerConfiguration!(name, value));
  }
}

export class GetSmbClientConfigurationCmdlet implements ICmdlet {
  readonly name = 'get-smbclientconfiguration';
  readonly displayName = 'Get-SmbClientConfiguration';
  readonly aliases = [] as const;
  readonly parameters = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    if (!smb.clientConfiguration) throw new PSRuntimeError(commandNotFoundMessage('Get-SmbClientConfiguration'));
    return Object.fromEntries(smb.clientConfiguration()) as Record<string, PSValue>;
  }
}

export class SetSmbClientConfigurationCmdlet implements ICmdlet {
  readonly name = 'set-smbclientconfiguration';
  readonly displayName = 'Set-SmbClientConfiguration';
  readonly aliases = [] as const;
  readonly parameters = [...SMB_CLIENT_SETTINGS.map(setting => setting.name), 'Force', 'Confirm', 'WhatIf'];

  execute(ctx: CmdletContext): PSValue {
    const smb = requireSmb(ctx);
    if (!smb.setClientConfiguration) throw new PSRuntimeError(commandNotFoundMessage('Set-SmbClientConfiguration'));
    return applySmbSettings(ctx, 'Set-SmbClientConfiguration', SMB_CLIENT_SETTINGS, (name, value) => smb.setClientConfiguration!(name, value));
  }
}
