import type { ExecStep, ExecTransition, FilePermission } from './PolicyModel';

export interface ParsedFileMode {
  readonly permissions: ReadonlySet<FilePermission>;
  readonly exec: Omit<ExecTransition, 'target'> | null;
}

const PLAIN: Readonly<Record<string, FilePermission>> = { r: 'r', l: 'l', k: 'k', m: 'm' };

const sameExec = (a: ParsedFileMode['exec'], b: NonNullable<ParsedFileMode['exec']>): boolean =>
  a === null || (a.unsafe === b.unsafe && a.steps.join() === b.steps.join());

export function parseFileMode(text: string, fail: (reason: string) => never, warn: (code: 'uppercase' | 'dangerous', detail: string) => void): ParsedFileMode {
  const permissions = new Set<FilePermission>();
  let exec: ParsedFileMode['exec'] = null;
  let at = 0;
  const execute = (steps: readonly ExecStep[], unsafe: boolean, conflict: string, length: number): void => {
    const next = { steps, unsafe };
    if (!sameExec(exec, next)) fail(`Exec qualifier '${conflict}' invalid, conflicting qualifier already specified`);
    if (/[A-Z]/.test(text[at + length - 1] ?? '')) warn('uppercase', '');
    exec = next;
    permissions.add('x');
    at += length;
  };
  while (at < text.length) {
    const ch = text[at];
    const next = text[at + 1] ?? '';
    const lower = ch.toLowerCase();
    if (lower in PLAIN) {
      if (ch !== lower) warn('uppercase', '');
      permissions.add(PLAIN[lower]);
      at += 1;
    } else if (lower === 'w') {
      if (permissions.has('a') && !permissions.has('w')) fail("Conflict 'a' and 'w' perms are mutually exclusive.");
      permissions.add('w').add('a');
      at += 1;
    } else if (lower === 'a') {
      if (permissions.has('w')) fail("Conflict 'a' and 'w' perms are mutually exclusive.");
      permissions.add('a');
      at += 1;
    } else if (lower === 'x') {
      permissions.add('x');
      at += 1;
    } else if (lower === 'i') {
      if (exec !== null) fail("Exec qualifier 'i' invalid, conflicting qualifier already specified");
      execute(['inherit'], false, 'i', 2);
    } else if (lower === 'u') {
      if (ch === 'u') warn('dangerous', `Unconfined exec qualifier (${ch}x) allows some dangerous environment variables to be passed to the unconfined process; 'man 5 apparmor.d' for details.\n`);
      execute(['unconfined'], ch === 'u', ch, 2);
    } else if (lower === 'p' || lower === 'c') {
      const base: ExecStep = lower === 'p' ? 'profile' : 'child';
      if (next.toLowerCase() === 'i') execute([base, 'inherit'], ch === lower, ch + next, 3);
      else if (next.toLowerCase() === 'u') execute([base, 'unconfined'], ch === lower, ch + next, 3);
      else execute([base], ch === lower, ch, 2);
    } else fail(`Internal: unexpected mode character '${ch}' in input`);
  }
  return { permissions, exec };
}
