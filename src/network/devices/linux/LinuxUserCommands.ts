/**
 * User/group management commands: useradd, usermod, userdel, passwd, chpasswd,
 * chage, groupadd, groupmod, groupdel, gpasswd, id, whoami, groups, who, w, last, getent, sudo
 */

import { ShellContext } from './LinuxFileCommands';
import { Streams, quoteLocale, type CoreutilsRun } from './coreutils/CoreutilsKit';
import { parseUseraddArgs } from './iam/useraddOptions';

export function cmdUseradd(ctx: ShellContext, args: string[]): string {
  const req = parseUseraddArgs(args);
  if (!req.username) return 'useradd: missing username';

  return ctx.userMgr.useradd(req.username, {
    m: req.createHome,
    M: req.noCreateHome,
    s: req.shell,
    G: req.supplementaryGroups.length > 0 ? req.supplementaryGroups.join(',') : undefined,
    d: req.home,
    g: req.primaryGroup,
    c: req.comment,
    u: req.uid,
    o: req.nonUnique,
    r: req.systemAccount,
    N: req.noUserGroup,
    p: req.passwordHash,
    e: parseExpireDays(req.expireDate),
    f: req.inactiveDays,
  });
}

/** Convert a `useradd -e` date string (YYYY-MM-DD) to days since the epoch. */
function parseExpireDays(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return undefined;
  return Math.floor(ms / 86_400_000);
}

export function cmdUsermod(ctx: ShellContext, args: string[]): string {
  let s: string | undefined, d: string | undefined, c: string | undefined, m = false;
  let groupsList: string | undefined, appendGroups = false, L = false, U = false;
  let username = '';

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '-s': case '--shell':   s = args[++i]; break;
      case '-d': case '--home':    d = args[++i]; break;
      case '-c': case '--comment': c = args[++i]; break;
      case '-m': case '--move-home': m = true; break;
      // `-a` only ever modifies `-G`: append to the supplementary groups
      // instead of replacing the whole list. `-aG` is the common combined
      // short-flag form of `-a -G`.
      case '-a': case '--append':  appendGroups = true; break;
      case '-aG': groupsList = args[++i]; appendGroups = true; break;
      case '-G': case '--groups':  groupsList = args[++i]; break;
      case '-L': case '--lock':    L = true; break;
      case '-U': case '--unlock':  U = true; break;
      default:
        if (!args[i].startsWith('-')) username = args[i];
        break;
    }
  }

  if (!username) return 'usermod: missing username';
  return ctx.userMgr.usermod(username, {
    s, d, c, m, L, U,
    aG: appendGroups ? groupsList : undefined,
    G: appendGroups ? undefined : groupsList,
  });
}

export function cmdUserdel(ctx: ShellContext, args: string[]): string {
  let removeHome = false;
  let username = '';

  for (const a of args) {
    if (a === '-r') { removeHome = true; continue; }
    if (!a.startsWith('-')) username = a;
  }

  if (!username) return 'userdel: missing username';
  return ctx.userMgr.userdel(username, removeHome);
}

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

  const messages: string[] = [];
  if (lock) push(messages, ctx.userMgr.usermod(target, { L: true }), `passwd: password expiry information changed.`);
  if (unlock) push(messages, ctx.userMgr.usermod(target, { U: true }), `passwd: password expiry information changed.`);
  if (expire) push(messages, ctx.userMgr.expirePassword(target), `passwd: password expiry information changed.`);
  if (deletePw) push(messages, ctx.userMgr.deletePassword(target), `passwd: password expiry information changed.`);
  if (n !== undefined || x !== undefined || w !== undefined) {
    push(messages, ctx.userMgr.chage(target, { m: n, M: x, W: w }), `passwd: password expiry information changed.`);
  }
  return messages.join('\n');
}

/** Collect a manager result: its error string, or the success line on ''. */
function push(into: string[], result: string, successLine: string): void {
  into.push(result === '' ? successLine : result);
}

/**
 * Parse a `chage` date argument. Accepts a `YYYY-MM-DD` calendar date, a plain
 * day count (days since the epoch), or `-1` / `''` meaning "disabled" — all
 * resolved to the shadow-file day unit.
 */
export function parseChageDate(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === '-1') return -1;
  if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10);
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return undefined;
  return Math.floor(ms / 86_400_000);
}

export function cmdGroupadd(ctx: ShellContext, args: string[]): string {
  let gid: number | undefined;
  let name = '';

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-g') { gid = parseInt(args[++i], 10); continue; }
    if (!args[i].startsWith('-')) name = args[i];
  }

  if (!name) return 'groupadd: missing group name';
  return ctx.userMgr.groupadd(name, { g: gid });
}

export function cmdGroupmod(ctx: ShellContext, args: string[]): string {
  let g: number | undefined, n: string | undefined;
  let name = '';

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '-g': g = parseInt(args[++i], 10); break;
      case '-n': n = args[++i]; break;
      default:
        if (!args[i].startsWith('-')) name = args[i];
        break;
    }
  }

  if (!name) return 'groupmod: missing group name';
  return ctx.userMgr.groupmod(name, { g, n });
}

export function cmdGroupdel(ctx: ShellContext, args: string[]): string {
  const name = args.find(a => !a.startsWith('-'));
  if (!name) return 'groupdel: missing group name';
  return ctx.userMgr.groupdel(name);
}

export function cmdGpasswd(ctx: ShellContext, args: string[]): string {
  return ctx.userMgr.gpasswd(args);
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
