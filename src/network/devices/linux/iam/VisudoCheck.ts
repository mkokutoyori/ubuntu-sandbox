import type { VirtualFileSystem } from '../VirtualFileSystem';
import { checkAliases, checkDefaults } from './SudoersChecks';
import { parseSudoers, type ParsedSudoers } from './SudoersGrammar';
import { readSudoers } from './SudoPolicyEngine';

const SUDOERS_MODE = 0o440;
const PERMISSION_BITS = 0o7777;

export interface VisudoCheckOptions {
  readonly quiet: boolean;
  readonly strict: boolean;
  readonly checksOwner: boolean;
  readonly checksMode: boolean;
}

export interface SudoersSyntax {
  readonly ok: boolean;
  readonly stderr: string[];
  readonly errorLine: number | null;
}

export function sudoersSyntax(parsed: ParsedSudoers, strict: boolean): SudoersSyntax {
  const stderr = parsed.diagnostics.flatMap((diagnostic) => (diagnostic.kind === 'syntax' ? diagnostic.lines : [`visudo: ${diagnostic.text}`]));
  if (parsed.failed) return { ok: false, stderr, errorLine: parsed.diagnostics[0]?.line ?? null };
  const defaults = checkDefaults(parsed.defaults);
  const aliases = checkAliases(parsed, strict);
  return {
    ok: defaults.length === 0 && aliases.errors === 0,
    stderr: [...stderr, ...defaults.map((problem) => `visudo: ${problem.text}`), ...aliases.lines],
    errorLine: defaults[0]?.line ?? null,
  };
}

export function sudoersTextSyntax(path: string, content: string): SudoersSyntax {
  return sudoersSyntax(parseSudoers(path, content), false);
}

function fileFaults(vfs: VirtualFileSystem, path: string, options: VisudoCheckOptions): string[] {
  const inode = vfs.resolveInode(path);
  if (inode === null) return [];
  return [
    ...(options.checksOwner && (inode.uid !== 0 || inode.gid !== 0) ? [`${path}: wrong owner (uid, gid) should be (0, 0)`] : []),
    ...(options.checksMode && (inode.permissions & PERMISSION_BITS) !== SUDOERS_MODE ? [`${path}: bad permissions, should be mode 0440`] : []),
  ];
}

export function checkSudoersFile(
  vfs: VirtualFileSystem, path: string, hostname: string, options: VisudoCheckOptions,
): { readonly stdout: string[]; readonly stderr: string[]; readonly exitCode: number } {
  const refusal = vfs.readRefusal(path);
  if (refusal !== null) return { stdout: [], stderr: options.quiet ? [] : [`visudo: unable to open ${path}: ${refusal}`], exitCode: 1 };
  if (vfs.getType(path) === 'directory') return { stdout: [], stderr: ['input in flex scanner failed'], exitCode: 2 };
  const parsed = readSudoers(vfs, path, 'visudo', hostname);
  const syntax = sudoersSyntax(parsed, options.strict);
  const said = options.quiet ? [] : syntax.stderr;
  if (!syntax.ok) return { stdout: [], stderr: said, exitCode: 1 };
  const stdout: string[] = [];
  let sound = true;
  for (const file of parsed.files) {
    const faults = fileFaults(vfs, file, options);
    if (faults.length > 0) { sound = false; if (!options.quiet) said.push(...faults); } else if (!options.quiet) stdout.push(`${file}: parsed OK`);
  }
  return { stdout, stderr: said, exitCode: sound ? 0 : 1 };
}
