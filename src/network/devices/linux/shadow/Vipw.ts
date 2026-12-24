import { AccountSession, E_USAGE, longOptions, runTool, type ShadowToolHost, type ShadowToolResult } from './AccountSession';

const EXIT_LOCKED = 5;
const EXIT_FAILED = 1;
const VIPW_OPTIONS = `${[
  '  -g, --group                   edit group database', '  -h, --help                    display this help message and exit',
  '  -p, --passwd                  edit passwd database', '  -q, --quiet                   quiet mode',
  '  -R, --root CHROOT_DIR         directory to chroot into', '  -s, --shadow                  edit shadow or gshadow database', '',
].join('\n')}\n`;

export type VipwProgram = 'vipw' | 'vigr';

export const vipwUsage = (program: VipwProgram): string => `Usage: ${program} [options]\n\nOptions:\n${VIPW_OPTIONS}`;

const LONG = longOptions([['group', 'g', false], ['help', 'h', false], ['passwd', 'p', false], ['quiet', 'q', false], ['root', 'R', true], ['shadow', 's', false]]);

type Database = 'passwd' | 'shadow' | 'group' | 'gshadow';
const SIBLINGS: Readonly<Record<Database, { readonly other: Database; readonly command: string }>> = {
  passwd: { other: 'shadow', command: 'vipw -s' }, shadow: { other: 'passwd', command: 'vipw' },
  group: { other: 'gshadow', command: 'vigr -s' }, gshadow: { other: 'group', command: 'vigr' },
};

export interface VipwEdit {
  readonly program: VipwProgram;
  readonly file: string;
  readonly draft: string;
  readonly quiet: boolean;
  readonly epilogue: string;
  readonly openedAt: number;
}

export interface VipwOpening { readonly result: ShadowToolResult; readonly edit: VipwEdit | null }

function open(session: AccountSession, program: VipwProgram, args: readonly string[]): VipwEdit {
  const usage = (status: number): never => {
    session.warn(`Usage: ${program} [options]\n\nOptions:`);
    return session.usage(status, VIPW_OPTIONS);
  };
  const { seen, operands } = session.options(args, 'ghpqR:s', LONG, usage);
  session.applyRoots(seen);
  if (seen.some(({ letter }) => letter === 'h')) usage(0);
  session.settleOptions();
  if (operands.length > 0) usage(E_USAGE);
  const chosen = seen.filter(({ letter }) => letter === 'g' || letter === 'p').at(-1)?.letter ?? (program === 'vigr' ? 'g' : 'p');
  const secret = seen.some(({ letter }) => letter === 's');
  const quiet = seen.some(({ letter }) => letter === 'q');
  const database: Database = chosen === 'g' ? (secret ? 'gshadow' : 'group') : (secret ? 'shadow' : 'passwd');
  const { vfs } = session.host;
  const file = session.real(session.shownPath(database));
  const giveUp = (status: number, reason: string): never => {
    session.complain(reason);
    if (!quiet) session.print(`${program}: ${file} is unchanged`);
    return session.fail(status);
  };
  const inode = vfs.resolveInode(file);
  if (inode === null) giveUp(EXIT_FAILED, `${file}: No such file or directory`);
  if (session.host.caller().uid !== 0) giveUp(EXIT_LOCKED, "Couldn't lock file: Permission denied");
  const refused = session.host.lockRefusal(program, file, false);
  if (refused !== null) giveUp(EXIT_LOCKED, "Couldn't lock file");
  const draft = `${file}.edit`;
  vfs.writeFile(draft, vfs.readFile(file) ?? '', inode!.uid, inode!.gid, 0o077);
  vfs.chown(draft, inode!.uid, inode!.gid);
  vfs.chmod(draft, inode!.permissions);
  const { other, command } = SIBLINGS[database];
  const epilogue = secret || session.present(other)
    ? `You have modified ${session.shownPath(database)}.\nYou may need to modify ${session.shownPath(other)} for consistency.\nPlease use the command '${command}' to do so.\n`
    : '';
  return { program, file, draft, quiet, epilogue, openedAt: vfs.resolveInode(draft)?.mtime ?? 0 };
}

export function openVipw(program: VipwProgram, host: ShadowToolHost, args: readonly string[]): VipwOpening {
  let edit: VipwEdit | null = null;
  const result = runTool(program, host, (session) => { edit = open(session, program, args); });
  return { result, edit };
}

export function closeVipw(host: ShadowToolHost, edit: VipwEdit, editor: string, editorStatus: number): ShadowToolResult {
  return runTool(edit.program, host, (session) => {
    const { vfs } = host;
    const leave = (status: number): never => {
      vfs.deleteFile(edit.draft);
      if (!edit.quiet) session.print(`${edit.program}: ${edit.file} is unchanged`);
      return session.fail(status);
    };
    if (editorStatus !== 0) {
      session.complain(`${editor} returned with status ${editorStatus}`);
      leave(editorStatus);
    }
    const draft = vfs.resolveInode(edit.draft);
    if (draft === null) {
      session.complain(`${edit.draft}: No such file or directory`);
      leave(EXIT_FAILED);
    }
    const previous = vfs.readFile(edit.file) ?? '';
    const text = vfs.readFile(edit.draft) ?? '';
    if (text === previous && draft!.mtime === edit.openedAt) leave(0);
    const owner = vfs.resolveInode(edit.file);
    const { uid, gid, permissions } = owner ?? draft!;
    vfs.writeFile(`${edit.file}-`, previous, uid, gid, 0o077);
    vfs.chown(`${edit.file}-`, uid, gid);
    vfs.chmod(`${edit.file}-`, permissions);
    vfs.writeFile(edit.file, text, draft!.uid, draft!.gid, 0o077);
    vfs.chown(edit.file, draft!.uid, draft!.gid);
    vfs.chmod(edit.file, draft!.permissions);
    vfs.deleteFile(edit.draft);
    session.log(`file ${edit.draft} edited`);
    session.write(edit.epilogue);
  });
}
