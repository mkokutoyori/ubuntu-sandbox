/**
 * User/group management commands: useradd, usermod, userdel, passwd, chpasswd,
 * chage, groupadd, groupmod, groupdel, gpasswd, id, whoami, groups, who, w, last, getent, sudo
 */

import { ShellContext } from './LinuxFileCommands';
import { PASSWD_UNLOCK_REFUSAL } from './LinuxUserManager';
import { Streams, quoteLocale, type CoreutilsRun } from './coreutils/CoreutilsKit';

/**
 * `passwd` — account-maintenance overloads (the password *change* itself is
 * driven by the interactive flow). Supports the status / lock / unlock /
 * expire / delete and aging flags a real `passwd` carries.
 */
export function cmdPasswd(ctx: ShellContext, args: string[]): string {
  if (args.length === 0) return '';

  let lock = false, unlock = false, expire = false, deletePw = false, status = false, all = false;
  let n: number | undefined, x: number | undefined, w: number | undefined;
  let username = '';

  const words = args.flatMap((arg) => (/^-[A-Za-z]{2,}$/.test(arg) ? [...arg.slice(1)].map((letter) => `-${letter}`) : [arg]));
  for (let i = 0; i < words.length; i++) {
    switch (words[i]) {
      case '-a': case '--all': all = true; break;
      case '-S': case '--status': status = true; break;
      case '-l': case '--lock': lock = true; break;
      case '-u': case '--unlock': unlock = true; break;
      case '-e': case '--expire': expire = true; break;
      case '-d': case '--delete': deletePw = true; break;
      case '-n': case '--mindays': n = parseInt(words[++i], 10); break;
      case '-x': case '--maxdays': x = parseInt(words[++i], 10); break;
      case '-w': case '--warndays': w = parseInt(words[++i], 10); break;
      default:
        if (!words[i].startsWith('-')) username = words[i];
        break;
    }
  }

  // A bare `passwd` / `passwd <user>` is handled by the interactive flow.
  if (!lock && !unlock && !expire && !deletePw && !status && !all &&
      n === undefined && x === undefined && w === undefined) {
    return '';
  }

  if (all) {
    if (!status || lock || unlock || expire || deletePw || n !== undefined || x !== undefined || w !== undefined || username !== '') {
      return PASSWD_USAGE;
    }
    if (ctx.userMgr.currentUid !== 0) return 'passwd: Permission denied.';
    return ctx.userMgr.getAllUsers().map((user) => ctx.userMgr.passwdStatus(user.username)).join('\n');
  }

  const target = username || ctx.userMgr.currentUser;
  if (status) return ctx.userMgr.passwdStatus(target);

  if (ctx.userMgr.getUser(target) === undefined) return `passwd: user '${target}' does not exist`;
  const messages: string[] = [];
  if (unlock && ctx.userMgr.getAccount(target)?.shadowSecret === '!') return PASSWD_UNLOCK_REFUSAL;
  if (lock) push(messages, ctx.userMgr.setPasswordLock(target, true), `passwd: password expiry information changed.`);
  if (unlock) push(messages, ctx.userMgr.setPasswordLock(target, false), `passwd: password expiry information changed.`);
  if (expire) push(messages, ctx.userMgr.expirePassword(target), `passwd: password expiry information changed.`);
  if (deletePw) push(messages, ctx.userMgr.deletePassword(target), `passwd: password expiry information changed.`);
  if (n !== undefined || x !== undefined || w !== undefined) {
    push(messages, ctx.userMgr.chage(target, { m: n, M: x, W: w }), `passwd: password expiry information changed.`);
  }
  ctx.userMgr.logShadowTool('passwd', `password for '${target}' changed by '${ctx.userMgr.currentUser}'`);
  return [...new Set(messages)].join('\n');
}

/** Collect a manager result: its error string, or the success line on ''. */
function push(into: string[], result: string, successLine: string): void {
  into.push(result === '' ? successLine : result);
}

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

const PASSWD_USAGE = [
  'Usage: passwd [options] [LOGIN]',
  '',
  'Options:',
  '  -a, --all                     report password status on all accounts',
  '  -d, --delete                  delete the password for the named account',
  '  -e, --expire                  force expire the password for the named account',
  '  -h, --help                    display this help message and exit',
  '  -k, --keep-tokens             change password only if expired',
  '  -i, --inactive INACTIVE       set password inactive after expiration',
  '                                to INACTIVE',
  '  -l, --lock                    lock the password of the named account',
  '  -n, --mindays MIN_DAYS        set minimum number of days before password',
  '                                change to MIN_DAYS',
  '  -q, --quiet                   quiet mode',
  '  -r, --repository REPOSITORY   change password in REPOSITORY repository',
  '  -R, --root CHROOT_DIR         directory to chroot into',
  '  -S, --status                  report password status on the named account',
  '  -u, --unlock                  unlock the password of the named account',
  '  -w, --warndays WARN_DAYS      set expiration warning days to WARN_DAYS',
  '  -x, --maxdays MAX_DAYS        set maximum number of days before password',
  '                                change to MAX_DAYS',
  '',
].join('\n');
