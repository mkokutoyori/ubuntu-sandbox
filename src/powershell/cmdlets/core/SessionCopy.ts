import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { IFileSystemProvider as FileSystem, RemoteRunspace } from '@/powershell/providers/PSProviders';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntimeError';
import { runInRunspace } from './InvokeCommandCmdlet';
import { sessionEntryOf, sessionNotOpen, isSessionObject } from './RemotingCmdlets';
import { expandPathSpec } from './PathCmdlets';

const READ_REMOTE = `param($path, $recurse)
foreach ($found in @(Get-Item -Path $path)) {
  if (-not $found.PSIsContainer) { [pscustomobject]@{ Kind = 'file'; Relative = ''; Name = $found.Name; Text = (Get-Content -LiteralPath $found.FullName -Raw) }; continue }
  [pscustomobject]@{ Kind = 'directory'; Relative = ''; Name = $found.Name }
  if (-not $recurse) { continue }
  foreach ($child in @(Get-ChildItem -LiteralPath $found.FullName -Recurse -Force)) {
    $relative = $child.FullName.Substring($found.FullName.Length).TrimStart('\\')
    if ($child.PSIsContainer) { [pscustomobject]@{ Kind = 'directory'; Relative = $relative; Name = $found.Name } }
    else { [pscustomobject]@{ Kind = 'file'; Relative = $relative; Name = $found.Name; Text = (Get-Content -LiteralPath $child.FullName -Raw) } }
  }
}`;

const WRITE_REMOTE = `param($destination, $entries, $force)
$into = Test-Path -LiteralPath $destination -PathType Container
foreach ($entry in $entries) {
  $target = $destination
  if ($into) { $target = Join-Path $destination $entry.Name }
  if ($entry.Relative -ne '') { $target = Join-Path $target $entry.Relative }
  if ($entry.Kind -eq 'directory') {
    if (-not (Test-Path -LiteralPath $target)) { $null = New-Item -Path $target -ItemType Directory }
  } elseif ($force) { Set-Content -LiteralPath $target -Value $entry.Text -NoNewline -Force }
  else { Set-Content -LiteralPath $target -Value $entry.Text -NoNewline }
}`;

interface CopiedEntry {
  readonly Kind: string;
  readonly Relative: string;
  readonly Name: string;
  readonly Text?: string;
}

function openRunspaceOf(ctx: CmdletContext, session: PSValue): RemoteRunspace {
  const entry = sessionEntryOf(ctx, session);
  if (entry !== null && entry.runspace.isOpen()) return entry.runspace;
  const message = isSessionObject(session) ? sessionNotOpen(session) : `Cannot convert "${psValueToString(session)}" to type "System.Management.Automation.Runspaces.PSSession".`;
  throw new PSRuntimeError(message, 'System.ArgumentException');
}

function localEntries(ctx: CmdletContext, fs: FileSystem, specs: readonly string[], recurse: boolean): CopiedEntry[] {
  const entries: CopiedEntry[] = [];
  const walk = (absolute: string, name: string, relative: string): void => {
    if (!fs.isDirectory(absolute)) {
      entries.push({ Kind: 'file', Relative: relative, Name: name, Text: fs.readFile(absolute) });
      return;
    }
    entries.push({ Kind: 'directory', Relative: relative, Name: name });
    if (!recurse) return;
    for (const child of fs.listDir(absolute)) walk(`${absolute.replace(/\\+$/, '')}\\${child.name}`, name, relative === '' ? child.name : `${relative}\\${child.name}`);
  };
  for (const spec of specs) {
    const found = expandPathSpec(fs, spec, ctx.named['force'] === true);
    if (found.length === 0) {
      ctx.emitFailure({
        message: `Cannot find path '${fs.normalizePath(spec, fs.getCwd())}' because it does not exist.`, category: 'ObjectNotFound', errorId: 'PathNotFound',
        exceptionType: 'System.Management.Automation.ItemNotFoundException', target: spec,
      });
    }
    for (const absolute of found) walk(absolute, absolute.slice(absolute.lastIndexOf('\\') + 1), '');
  }
  return entries;
}

function call(ctx: CmdletContext, runspace: RemoteRunspace, script: string, args: readonly PSValue[]): PSValue[] {
  return runInRunspace(ctx, runspace, { script, arguments: args, input: [], variables: {} }, false);
}

export function copyThroughSession(ctx: CmdletContext, fs: FileSystem, specs: readonly string[], destination: string): PSValue {
  const recurse = ctx.named['recurse'] === true;
  const force = ctx.named['force'] === true;
  if (ctx.named['tosession'] !== undefined && ctx.named['fromsession'] !== undefined) {
    throw new PSRuntimeError("'-ToSession' and '-FromSession' are mutually exclusive and cannot be specified at the same time.", 'System.ArgumentException');
  }
  if (ctx.named['tosession'] !== undefined) {
    const runspace = openRunspaceOf(ctx, ctx.named['tosession']);
    const entries = localEntries(ctx, fs, specs, recurse);
    if (entries.length > 0) call(ctx, runspace, WRITE_REMOTE, [destination, entries as unknown as PSValue, force]);
    return null;
  }
  const runspace = openRunspaceOf(ctx, ctx.named['fromsession'] ?? null);
  const target = fs.normalizePath(destination === '' ? '.' : destination, fs.getCwd());
  const into = fs.isDirectory(target);
  for (const spec of specs) {
    for (const value of call(ctx, runspace, READ_REMOTE, [spec, recurse])) {
      const entry = value as unknown as CopiedEntry;
      const base = into ? `${target.replace(/\\+$/, '')}\\${entry.Name}` : target;
      const path = entry.Relative === '' ? base : `${base}\\${entry.Relative}`;
      if (entry.Kind === 'directory') fs.createDir(path);
      else fs.writeFile(path, psValueToString(entry.Text ?? ''));
    }
  }
  return null;
}
