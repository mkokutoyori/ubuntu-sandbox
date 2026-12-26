import type { LinuxCommandExecutor } from '../LinuxCommandExecutor';
import type { TerminalProgram } from '../interaction/TerminalDialogueInteraction';
import { Streams, type CoreutilsRun } from '../coreutils/CoreutilsKit';
import { DPKG_VERSION } from '../packages/DpkgQuery';
import { UpdateAlternatives, type AlternativesFiles } from './UpdateAlternatives';

const DENIED = 'Permission denied';

function filesOf(executor: LinuxCommandExecutor, asRoot: boolean): AlternativesFiles {
  const files = asRoot ? executor.vfs : executor.fileAccess();
  const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/';
  const mayCreate = (path: string): boolean => asRoot || files.path(parentOf(path), '/', executor.currentPathActor()).canWrite();
  return {
    kind: (path) => {
      const type = files.getType(path, false);
      return type === null ? 'missing' : type === 'symlink' ? 'symlink' : 'other';
    },
    exists: (path) => files.exists(path),
    target: (path) => {
      const inode = files.resolveInode(path, false);
      return inode?.type === 'symlink' ? inode.target : null;
    },
    read: (path) => files.readFile(path),
    list: (directory) => (files.listDirectory(directory) ?? []).map(({ name }) => name).filter((name) => name !== '.' && name !== '..'),
    write: (path, content) => {
      if (!mayCreate(path)) return DENIED;
      files.writeFile(path, content, 0, 0, 0o022);
      return null;
    },
    append: (path, line) => {
      const present = files.resolveInode(path);
      if (present === null ? !mayCreate(path) : !asRoot && !files.path(path, '/', executor.currentPathActor()).canWrite()) return;
      files.mkdirp(parentOf(path), 0o755, 0, 0);
      files.writeFile(path, line, 0, 0, 0o022, true);
    },
    symlink: (path, target) => {
      if (!files.exists(parentOf(path))) return 'No such file or directory';
      if (!mayCreate(path)) return DENIED;
      files.createSymlink(path, target, 0, 0);
      return null;
    },
    rename: (from, to) => {
      if (!mayCreate(to)) return DENIED;
      if (files.existsNoFollow(to)) files.deleteFile(to);
      files.rename(from, to);
      return null;
    },
    remove: (path) => {
      if (!files.existsNoFollow(path)) return null;
      if (!mayCreate(path)) return DENIED;
      files.deleteFile(path);
      return null;
    },
    makeDirectory: (path) => (files.mkdirp(path, 0o755, 0, 0) ? null : DENIED),
  };
}

function programOf(executor: LinuxCommandExecutor, asRoot: boolean, selections: string, streams: Streams): UpdateAlternatives {
  return new UpdateAlternatives({
    files: filesOf(executor, asRoot), environment: executor.environmentOfCommand(), version: DPKG_VERSION, selections,
    timestamp: () => executor.localTimeText('%Y-%m-%d %H:%M:%S'),
  }, streams);
}

export function runUpdateAlternatives(executor: LinuxCommandExecutor, args: readonly string[], stdin: string | undefined): CoreutilsRun {
  const streams = new Streams();
  const input = stdin ?? '';
  const answers = input.split('\n').slice(0, input === '' ? 0 : input.endsWith('\n') ? -1 : undefined);
  const dialogue = programOf(executor, executor.userMgr.currentUid === 0, input, streams).run(args);
  for (let step = dialogue.next(); step.done !== true;) {
    streams.stdout(step.value);
    step = dialogue.next(answers.shift() ?? null);
  }
  return streams.result();
}

export function updateAlternativesOnTerminal(executor: LinuxCommandExecutor, args: readonly string[], asRoot: boolean): TerminalProgram {
  return async (terminal) => {
    const streams = new Streams();
    const dialogue = programOf(executor, asRoot || executor.userMgr.currentUid === 0, '', streams).run(args);
    let shown = 0;
    const show = (): void => {
      const text = streams.result().interleaved.slice(shown).replace(/\n$/, '');
      shown = streams.result().interleaved.length;
      if (text !== '') terminal.print(text);
    };
    for (let step = dialogue.next(); step.done !== true;) {
      show();
      step = dialogue.next(await terminal.ask(step.value, false));
    }
    show();
  };
}
