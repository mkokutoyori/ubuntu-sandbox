/**
 * User/group management commands: useradd, usermod, userdel, passwd, chpasswd,
 * chage, groupadd, groupmod, groupdel, gpasswd, id, whoami, groups, who, w, last, getent, sudo
 */

import { ShellContext } from './LinuxFileCommands';
import { Streams, quoteLocale, type CoreutilsRun } from './coreutils/CoreutilsKit';

export function cmdWhoami(ctx: ShellContext): string {
  return ctx.userMgr.whoami();
}

export function cmdGroups(ctx: ShellContext, args: string[]): CoreutilsRun {
  const separator = args.indexOf('--');
  const operands = args.filter((word, index) => (separator >= 0 ? index > separator : !word.startsWith('-')));
  const streams = new Streams();
  if (operands.length === 0) {
    const own = ctx.userMgr.groupNamesOf();
    if (own !== null) streams.stdout(`${own.groups.join(' ')}\n`);
    return streams.result();
  }
  for (const operand of operands) {
    const found = ctx.userMgr.groupNamesOf(operand);
    if (found === null) {
      streams.diagnostic(`groups: ${quoteLocale(operand)}: no such user`);
      streams.exitCode = 1;
    } else {
      streams.stdout(`${found.name} : ${found.groups.join(' ')}\n`);
    }
  }
  return streams.result();
}

export function cmdWho(ctx: ShellContext): string {
  return ctx.userMgr.who();
}

export function cmdW(ctx: ShellContext, uptimeSeconds = 0): string {
  return ctx.userMgr.w(uptimeSeconds);
}
