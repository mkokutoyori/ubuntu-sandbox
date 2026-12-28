import { strerror } from '@/network/core/Errno';
import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { actorOf, type ShellContext } from '../LinuxFileCommands';
import type { INode } from '../VirtualFileSystem';
import { fileType } from './StatCommand';
import { argumentFailure } from './BackupControl';
import { Streams, docsResult, quoteShell, usageFailure, type CoreutilsRun } from './CoreutilsKit';

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'force', letter: 'f', takesArgument: false },
  { name: 'interactive', letter: 'i', takesArgument: false, optionalArgument: true },
  { name: 'one-file-system', letter: 'O', takesArgument: false },
  { name: 'no-preserve-root', letter: 'N', takesArgument: false },
  { name: 'preserve-root', letter: 'P', takesArgument: false, optionalArgument: true },
  { name: 'recursive', letter: 'r', takesArgument: false },
  { name: 'dir', letter: 'd', takesArgument: false },
  { name: 'verbose', letter: 'v', takesArgument: false },
  { name: '-presume-input-tty', letter: 'T', takesArgument: false },
  { name: 'help', letter: 'H', takesArgument: false },
  { name: 'version', letter: 'V', takesArgument: false },
];

type Interaction = 'never' | 'sometimes' | 'always';

const WHEN_CHOICES: ReadonlyArray<readonly [string, Interaction | 'once']> = [
  ['never', 'never'], ['no', 'never'], ['none', 'never'], ['once', 'once'], ['always', 'always'], ['yes', 'always'],
];

export interface RmTerminal {
  readonly stdinIsTerminal: boolean;
  readonly typedAhead: readonly string[];
  readonly dryRun?: boolean;
}

export interface RmQuestion {
  readonly offset: number;
  readonly text: string;
}

export type RmRun = CoreutilsRun & { readonly questions: readonly RmQuestion[] };

const NO_TERMINAL: RmTerminal = { stdinIsTerminal: false, typedAhead: [] };

export function runRm(ctx: ShellContext, args: readonly string[], stdin: string | undefined, terminal: RmTerminal = NO_TERMINAL): RmRun {
  let interaction: Interaction = 'sometimes';
  let ignoreMissing = false;
  let promptOnce = false;
  let presumeTerminal = false;
  let recursive = false;
  let directories = false;
  let verbose = false;
  let preserveRoot = true;
  const operands: string[] = [];
  const refused = (run: CoreutilsRun): RmRun => ({ ...run, questions: [] });
  for (const item of shortOptions(args, 'dfiIrRv', LONG_OPTIONS)) {
    if (item.kind === 'operand') { operands.push(item.value); continue; }
    if (item.kind !== 'option') return refused(usageFailure('rm', getoptDiagnostic('rm', item)));
    switch (item.letter) {
      case 'H': return refused(docsResult('rm', 'help'));
      case 'V': return refused(docsResult('rm', 'version'));
      case 'f': interaction = 'never'; ignoreMissing = true; promptOnce = false; break;
      case 'i':
        if (item.argument === undefined) { interaction = 'always'; ignoreMissing = false; promptOnce = false; break; }
        {
          const match = WHEN_CHOICES.find(([name]) => name === item.argument);
          if (match === undefined) {
            return refused(usageFailure('rm', argumentFailure('rm', 'invalid', item.argument, '--interactive', ['never, no, none', 'once', 'always, yes'])));
          }
          if (match[1] === 'never') { interaction = 'never'; promptOnce = false; break; }
          ignoreMissing = false;
          interaction = match[1] === 'once' ? 'sometimes' : 'always';
          promptOnce = match[1] === 'once';
        }
        break;
      case 'I': interaction = 'sometimes'; ignoreMissing = false; promptOnce = true; break;
      case 'T': presumeTerminal = true; break;
      case 'r': case 'R': recursive = true; break;
      case 'd': directories = true; break;
      case 'v': verbose = true; break;
      case 'N': preserveRoot = false; break;
      default: break;
    }
  }
  const streams = new Streams();
  const questions: RmQuestion[] = [];
  const finished = (): RmRun => ({ ...streams.result(), questions });
  if (operands.length === 0) {
    if (ignoreMissing) return finished();
    return refused(usageFailure('rm', 'rm: missing operand'));
  }
  const stdinIsTerminal = presumeTerminal || (stdin === undefined && terminal.stdinIsTerminal);
  const answers = stdin !== undefined ? stdin.split('\n') : [...terminal.typedAhead];
  const ask = (question: string): boolean => {
    questions.push({ offset: streams.result().interleaved.length, text: question });
    streams.stderr(question);
    const answer = answers.shift();
    return answer !== undefined && /^[yY]/.test(answer);
  };
  const actor = actorOf(ctx);
  const removed = new Set<string>();
  const gone = (absPath: string): boolean => [...removed].some((path) => absPath === path || absPath.startsWith(`${path}/`));
  const inodeAt = (absPath: string): INode | null => (gone(absPath) ? null : ctx.vfs.resolveInode(absPath, false));
  const unlink = (absPath: string, directory: boolean): boolean => {
    if (terminal.dryRun === true) { removed.add(absPath); return true; }
    return directory ? ctx.vfs.rmdir(absPath) : ctx.vfs.deleteFile(absPath);
  };
  const childrenOf = (absPath: string): string[] => (ctx.vfs.listDirectory(absPath) ?? [])
    .map((entry) => entry.name)
    .filter((name) => name !== '.' && name !== '..' && !gone(`${absPath.replace(/\/$/, '')}/${name}`));

  if (promptOnce && (operands.length > 3 || recursive)) {
    const noun = operands.length === 1 ? 'argument' : 'arguments';
    if (!ask(`rm: remove ${operands.length} ${noun}${recursive ? ' recursively' : ''}? `)) return finished();
  }

  const fail = (shown: string, reason: string): void => {
    streams.diagnostic(`rm: cannot remove ${quoteShell(shown)}: ${reason}`);
    streams.exitCode = 1;
  };
  const denied = (absPath: string): string | null => ctx.vfs.path(absPath, '/', actor).removalRefusal();
  const writeProtected = (absPath: string, inode: INode): boolean => {
    if (ignoreMissing || inode.type === 'symlink' || actor.uid === 0) return false;
    if (interaction !== 'always' && !stdinIsTerminal) return false;
    return !ctx.vfs.path(absPath, '/', actor).canWrite();
  };
  const confirmed = (shown: string, absPath: string, inode: INode, descending: boolean): boolean => {
    if (interaction === 'never') return true;
    const isProtected = writeProtected(absPath, inode);
    if (!isProtected && interaction !== 'always') return true;
    const wp = isProtected ? 'write-protected ' : '';
    if (inode.type === 'directory' && descending) return ask(`rm: descend into ${wp}directory ${quoteShell(shown)}? `);
    return ask(`rm: remove ${wp}${fileType(inode)} ${quoteShell(shown)}? `);
  };
  const excise = (shown: string, absPath: string, directory: boolean): boolean => {
    const reason = denied(absPath);
    if (reason !== null) { fail(shown, reason); return false; }
    if (!unlink(absPath, directory)) { fail(shown, directory && ctx.vfs.listDirectory(absPath) === null ? 'Permission denied' : 'Operation not permitted'); return false; }
    if (verbose) streams.stdout(directory ? `removed directory ${quoteShell(shown)}\n` : `removed ${quoteShell(shown)}\n`);
    return true;
  };

  const removeEntry = (shown: string, absPath: string, inode: INode): boolean => {
    if (inode.type !== 'directory') return confirmed(shown, absPath, inode, false) && excise(shown, absPath, false);
    const children = childrenOf(absPath);
    if (!recursive && !(directories && children.length === 0)) {
      fail(shown, directories ? 'Directory not empty' : 'Is a directory');
      return false;
    }
    if (!confirmed(shown, absPath, inode, children.length > 0)) return false;
    if (children.length === 0) return excise(shown, absPath, true);
    let emptied = true;
    for (const name of children) {
      const childShown = `${shown.replace(/\/+$/, '')}/${name}`;
      const childPath = `${absPath.replace(/\/$/, '')}/${name}`;
      const child = inodeAt(childPath);
      if (child === null) continue;
      if (!removeEntry(childShown, childPath, child)) emptied = false;
    }
    if (!emptied) return false;
    return confirmed(shown, absPath, inode, false) && excise(shown, absPath, true);
  };

  for (const operand of operands) {
    const trimmed = operand.replace(/\/+$/, '') || operand;
    const base = trimmed.slice(trimmed.lastIndexOf('/') + 1);
    const named = ctx.vfs.normalizePath(operand, ctx.cwd);
    if ((base === '.' || base === '..') && recursive && inodeAt(named) !== null) {
      streams.diagnostic(`rm: refusing to remove '.' or '..' directory: skipping ${quoteShell(operand)}`);
      streams.exitCode = 1;
      continue;
    }
    const absPath = named;
    if (absPath === '/' && recursive && preserveRoot) {
      streams.diagnostic("rm: it is dangerous to operate recursively on '/'");
      streams.diagnostic('rm: use --no-preserve-root to override this failsafe');
      streams.exitCode = 1;
      continue;
    }
    const inode = inodeAt(absPath);
    const slashed = operand.endsWith('/') ? ctx.vfs.path(operand, ctx.cwd).entry() : null;
    if (slashed?.isSymlink()) {
      if (slashed.isDirectory() && !recursive && !directories) fail(operand, strerror('EISDIR'));
      else if (!ignoreMissing) fail(operand, strerror('ENOTDIR'));
      continue;
    }
    if (inode === null) {
      const absence = gone(absPath) ? 'No such file or directory' : ctx.vfs.absenceOf(absPath);
      if (!ignoreMissing || (absence !== strerror('ENOENT') && absence !== strerror('ENOTDIR'))) fail(operand, absence);
      continue;
    }
    removeEntry(operand, absPath, inode);
  }
  return finished();
}
