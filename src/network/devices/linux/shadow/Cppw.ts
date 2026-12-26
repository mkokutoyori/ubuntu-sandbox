import { runTool, type AccountSession, type ShadowToolHost, type ShadowToolResult } from './AccountSession';

const EXIT_FAILED = 1;
const EXIT_LOCKED = 5;

export const CPPW_USAGE = "Usage:\n`cppw <file>' copys over /etc/passwd   `cppw -s <file>' copys over /etc/shadow\n"
  + "`cpgr <file>' copys over /etc/group    `cpgr -s <file>' copys over /etc/gshadow\n";

export type CppwProgram = 'cppw' | 'cpgr';

function copyOver(session: AccountSession, program: CppwProgram, source: string, database: 'passwd' | 'shadow' | 'group' | 'gshadow'): void {
  const { vfs } = session.host;
  const target = session.shownPath(database);
  const giveUp = (status: number, reason: string): never => {
    session.complain(reason);
    session.warn(`${program}: ${target} is unchanged`);
    return session.fail(status);
  };
  const inode = vfs.resolveInode(target);
  if (inode === null) return giveUp(EXIT_FAILED, `${target}: No such file or directory`);
  const refusal = session.host.lockRefusal(program, target, false);
  if (refusal !== null) {
    if (session.host.caller().uid !== 0) session.warn(`${program}: Permission denied.`);
    giveUp(EXIT_LOCKED, "Couldn't lock file");
  }
  const input = vfs.normalizePath(source, session.host.workingDirectory());
  const text = vfs.readFile(input);
  if (text === null && vfs.resolveInode(input)?.type !== 'directory') return giveUp(EXIT_FAILED, `${source}: No such file or directory`);
  const { uid, gid, permissions, mtime, atime } = inode;
  const copy = `${target}.new`;
  vfs.writeFile(copy, text ?? '', uid, gid, 0o077);
  vfs.chown(copy, uid, gid);
  vfs.chmod(copy, permissions);
  vfs.setTimes(copy, { atime, mtime });
  vfs.rename(copy, target);
}

export function runCppw(program: CppwProgram, host: ShadowToolHost, args: readonly string[]): ShadowToolResult {
  return runTool(program, host, (session) => {
    const usage = (status: number): never => session.usage(status, CPPW_USAGE);
    const { seen, operands } = session.options(args, 'ghps', [], usage);
    const helped = seen.some(({ letter }) => letter === 'h');
    if (helped) usage(0);
    session.settleOptions();
    if (operands.length !== 1) {
      session.complain('wrong number of arguments, -h for usage');
      session.warn(`${program}: no changes`);
      session.fail(EXIT_FAILED);
    }
    const chosen = seen.filter(({ letter }) => letter === 'g' || letter === 'p').at(-1)?.letter ?? (program === 'cpgr' ? 'g' : 'p');
    const secret = seen.some(({ letter }) => letter === 's');
    copyOver(session, program, operands[0], chosen === 'g' ? (secret ? 'gshadow' : 'group') : (secret ? 'shadow' : 'passwd'));
  });
}
