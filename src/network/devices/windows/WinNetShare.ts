/**
 * `net share` — SMB server-side share table.
 *
 * Gated on the Server (LanmanServer) service: without it the SMB
 * server is down, and `net share` refuses every form. Backed by
 * `ctx.smbShares` (an instance-owned `SmbShareTable`, PRD-Windows-Server.md
 * §7 risk 6) so a share added here is immediately visible to
 * `Get-SmbShare`/`New-SmbShare` and to `SmbServerHandler`'s tree-connect
 * checks — one shared table, three front-ends.
 *
 * Supported forms:
 *   net share                            — list current shares
 *   net share NAME=path [/GRANT:USER,*]  — add a share
 *   net share NAME /delete               — remove a share
 */

import type { WinCommandContext } from './WinCommandExecutor';
import { requireWindowsService } from './WinFeatureGate';
import type { SharePermission, SmbShare } from './server/smb/SmbTypes';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

function listShares(shares: SmbShare[]): string {
  const lines: string[] = [];
  lines.push('');
  lines.push('Share name   Resource                        Remark');
  lines.push('');
  lines.push('-------------------------------------------------------------------------------');
  for (const e of shares) {
    lines.push(`${padToWidth(e.name, 13)}${padToWidth(e.path, 32)}${e.description}`);
  }
  lines.push('The command completed successfully.');
  return lines.join('\n');
}

const NET_SHARE_USAGE = `The syntax of this command is:\n\nNET SHARE\nsharename\nsharename=drive:path [/GRANT:user,[READ | CHANGE | FULL]]\n                     [/USERS:number | /UNLIMITED]\n                     [/REMARK:"text"]\nsharename [/USERS:number | /UNLIMITED] [/REMARK:"text"]\n{sharename | devicename | drive:path} /DELETE`;

const GRANTABLE: Readonly<Record<string, SharePermission>> = { read: 'Read', change: 'Change', full: 'Full' };

function grantedPermissions(args: readonly string[]): Map<string, SharePermission> | null {
  const permissions = new Map<string, SharePermission>();
  for (const arg of args.filter(a => /^\/grant:/i.test(a))) {
    const [, account, level] = /^\/grant:"?([^",]+)"?,"?(\w+)"?$/i.exec(arg) ?? [];
    const access = GRANTABLE[level?.toLowerCase() ?? ''];
    if (account === undefined || access === undefined) return null;
    permissions.set(account, access);
  }
  return permissions.size > 0 ? permissions : new Map([['Everyone', 'Full']]);
}

export function cmdNetShare(ctx: WinCommandContext, args: string[]): string {
  const gate = requireWindowsService(ctx, 'LanmanServer');
  if (!gate.ok) return gate.error;
  const table = ctx.smbShares;

  if (args.length === 0) return listShares(table.list());

  // Delete form: net share NAME /delete
  const wantsDelete = args.some(a => /^\/(delete|d)$/i.test(a));
  if (wantsDelete) {
    const name = args[0];
    const result = table.remove(name);
    if (!result.ok) return result.message;
    return `${name} was deleted successfully.`;
  }

  // Add form: net share NAME=PATH ...
  // Classic net.exe defaults an ad-hoc share to Everyone:Full (unlike the
  // modern New-SmbShare cmdlet, which defaults to Everyone:Read).
  const m = /^([A-Za-z][\w$]*)=(.+)$/.exec(args[0]);
  if (m) {
    const [, name, resource] = m;
    const remarkArg = args.find(a => a.toLowerCase().startsWith('/remark:'));
    const remark = remarkArg ? remarkArg.slice('/remark:'.length).replace(/^"|"$/g, '') : '';
    const permissions = grantedPermissions(args);
    if (permissions === null) return NET_SHARE_USAGE;
    const result = table.add(name, resource, {
      description: remark,
      permissions,
    });
    if (!result.ok) return result.message;
    return `${name} was shared successfully.`;
  }

  return NET_SHARE_USAGE;
}
