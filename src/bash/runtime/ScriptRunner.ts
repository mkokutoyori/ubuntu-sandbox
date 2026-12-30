/**
 * ScriptRunner — Execute bash scripts with privilege enforcement.
 *
 * Integrates the bash interpreter pipeline (lexer → parser → interpreter)
 * with the Linux simulation layer (VirtualFileSystem, LinuxUserManager).
 *
 * Checks:
 * - File existence
 * - Execute permission (owner/group/other bits)
 * - Shebang detection (#!/bin/bash, #!/bin/sh)
 */

import type { TypedCompletion } from './TypedCompletion';
import type { ShellContext } from '@/network/devices/linux/LinuxFileCommands';
import type { INode } from '@/network/devices/linux/VirtualFileSystem';
import { parseScript } from '@/bash/parser/ParseScript';
import { BashInterpreter, type BackgroundChunk, type Effects, type InterruptToken, type IOContext, type ProgramOutcome } from '@/bash/interpreter/BashInterpreter';
import { DaemonParkSignal } from '@/bash/errors/BashError';
import type { ShellMemory } from '@/bash/runtime/ShellMemory';
import type { AliasTable } from '@/bash/runtime/AliasTable';
import { fileTextOfWireString } from '@/crypto/encoding';
import { execveVerdict, leadingBytes, type ExecveVerdict } from '@/network/devices/linux/process/Execve';
import { strerror, type Errno } from '@/network/core/Errno';

export interface ScriptResult {
  output: string;
  exitCode: number;
  /** Final environment variables after execution (for state sync). */
  env?: Record<string, string>;
  exported?: string[];
  /**
   * Pure stderr stream (content routed to fd 2). `output` remains the
   * merged terminal view; this lets callers route stderr independently.
   */
  stderr?: string;
  chunks?: readonly BackgroundChunk[];
  exited?: boolean;
  killedBy?: string;
  /** True when a `daemonMode` job parked in an unconditional loop instead
   *  of running forever — see {@link DaemonParkSignal}. `interp` is the
   *  live interpreter, kept alive so `kill -SIGNAL` can fire its traps. */
  parked?: boolean;
  interp?: BashInterpreter;
}

/**
 * Execute a bash script from a file path.
 */
export function runScript(
  ctx: ShellContext,
  scriptPath: string,
  scriptArgs: string[],
  executeCommand: (args: string[], env?: Record<string, string>, background?: boolean, outputPiped?: boolean, stdin?: string) => { output: string; exitCode: number; backgroundPid?: number },
  aliases: AliasTable | undefined,
  functions: Map<string, import('@/bash/parser/ASTNode').Command> | undefined,
  invocation: 'direct' | 'interpreter' = 'direct',
  identity: { pid?: number; ppid?: number; initialExitCode?: number; stdin?: string; interactive?: boolean; dashDiagnostics?: boolean; restricted?: boolean; login?: boolean; prettyPrint?: boolean; commandString?: boolean; shellName?: string } | undefined,
  io: IOContext,
  inherited?: Record<string, string>,
): ScriptResult {
  const preflight = scriptPreflight(ctx, scriptPath, invocation, identity?.dashDiagnostics === true, identity?.shellName ?? 'bash');
  if ('refused' in preflight) return preflight.refused;
  const { content } = preflight;

  return runScriptContent(
    content, scriptPath, scriptArgs, executeCommand,
    inherited ?? buildEnvVars(ctx), io, identity, aliases, functions,
  );
}

/**
 * Execute bash script content directly (for `bash -c "..."` or piped input).
 * No permission check — content is already in memory.
 */
export function runScriptContent(
  content: string,
  scriptName: string,
  scriptArgs: string[],
  executeCommand: (args: string[], env?: Record<string, string>, background?: boolean, outputPiped?: boolean, stdin?: string) => { output: string; exitCode: number; backgroundPid?: number },
  variables?: Record<string, string>,
  io?: IOContext,
  identity?: { pid?: number; ppid?: number; initialExitCode?: number; daemonMode?: boolean; asyncJob?: boolean; stdin?: string; interactive?: boolean; fromStandardInput?: boolean; dashDiagnostics?: boolean; restricted?: boolean; login?: boolean; prettyPrint?: boolean; commandString?: boolean; memory?: ShellMemory; childMemory?: ShellMemory; firstLine?: number; completing?: TypedCompletion },
  aliases?: AliasTable,
  functions?: Map<string, import('@/bash/parser/ASTNode').Command>,
): ScriptResult {
  // Strip shebang — heredoc bodies are collected natively by BashLexer.
  const source = stripShebang(content);

  let interp: BashInterpreter | undefined;
  try {
    const ast = parseScript(source, identity?.firstLine ?? 1, identity?.interactive === true ? 'always' : 'declared', identity?.dashDiagnostics === true ? 'dash' : 'bash');

    interp = new BashInterpreter({
      executeCommand: (args, env, background, outputPiped, stdin) => executeCommand(args, env, background, outputPiped, stdin),
      variables: variables ?? {},
      scriptName,
      positionalArgs: scriptArgs,
      io,
      pid: identity?.pid,
      ppid: identity?.ppid,
      initialExitCode: identity?.initialExitCode,
      aliases,
      functions,
      daemonMode: identity?.daemonMode,
      asyncJob: identity?.asyncJob,
      interactive: identity?.interactive,
      fromStandardInput: identity?.fromStandardInput,
      dashDiagnostics: identity?.dashDiagnostics,
      restricted: identity?.restricted,
      login: identity?.login,
      prettyPrint: identity?.prettyPrint,
      completing: identity?.completing,
      commandString: identity?.commandString,
      memory: identity?.memory,
      childMemory: identity?.childMemory,
      stdin: identity?.stdin,
    });

    const result = interp.execute(ast);
    if (identity?.memory !== undefined) identity.memory.variables = interp.env.carry();
    // Export final environment for state synchronization
    const finalEnv: Record<string, string> = {};
    for (const [k, v] of interp.env.getAll()) {
      finalEnv[k] = v;
    }
    return { ...result, env: finalEnv, exported: Object.keys(interp.env.getExported()) };
  } catch (e: unknown) {
    if (e instanceof DaemonParkSignal) {
      return { output: e.output, exitCode: 0, parked: true, interp: (e.interp as BashInterpreter | undefined) ?? interp };
    }
    const msg = e instanceof Error ? e.message : String(e);
    // Normalize lexer/parser errors to "syntax error" format for compatibility
    const normalized = msg.replace(/Lexer error|Parse error/, 'syntax error');
    return { output: `bash: ${scriptName}: ${normalized}\n`, exitCode: 2 };
  }
}

export interface OpenedScript {
  readonly interpreter: BashInterpreter;
  readonly steps: Effects<ProgramOutcome>;
}

export function openScript(
  content: string,
  scriptName: string,
  scriptArgs: readonly string[],
  variables: Record<string, string>,
  io: IOContext,
  identity: { readonly pid: number; readonly ppid: number; readonly dashDiagnostics?: boolean; readonly commandString?: boolean; readonly login?: boolean; readonly restricted?: boolean; readonly childMemory: ShellMemory; readonly stdin?: string },
): OpenedScript {
  const ast = parseScript(stripShebang(content), 1, 'declared', identity.dashDiagnostics === true ? 'dash' : 'bash');
  const interpreter = new BashInterpreter({
    executeCommand: () => { throw new Error('a stepped script hands its commands to its driver'); },
    variables, scriptName, positionalArgs: [...scriptArgs], io, ...identity,
  });
  return { interpreter, steps: interpreter.steps(ast) };
}

/**
 * Async twin of {@link runScript}: same file-existence/permission checks,
 * but the final execution step goes through {@link runScriptContentAsync}
 * so a network command inside the script file (`ssh`, `curl`, …) is
 * genuinely awaited instead of silently discarded by a synchronous caller.
 */
export async function runScriptAsync(
  ctx: ShellContext,
  scriptPath: string,
  scriptArgs: string[],
  executeCommand: (args: string[], env?: Record<string, string>, background?: boolean, outputPiped?: boolean, stdin?: string) =>
    { output: string; exitCode: number; stderr?: string; backgroundPid?: number }
    | Promise<{ output: string; exitCode: number; stderr?: string; backgroundPid?: number }>,
  aliases: AliasTable | undefined,
  functions: Map<string, import('@/bash/parser/ASTNode').Command> | undefined,
  invocation: 'direct' | 'interpreter' = 'direct',
  identity: { pid?: number; ppid?: number; initialExitCode?: number; stdin?: string; interactive?: boolean; dashDiagnostics?: boolean; restricted?: boolean; login?: boolean; prettyPrint?: boolean; commandString?: boolean; shellName?: string } | undefined,
  io: IOContext,
  inherited?: Record<string, string>,
): Promise<ScriptResult> {
  const preflight = scriptPreflight(ctx, scriptPath, invocation, identity?.dashDiagnostics === true, identity?.shellName ?? 'bash');
  if ('refused' in preflight) return preflight.refused;
  const { content } = preflight;

  return runScriptContentAsync(
    content, scriptPath, scriptArgs, executeCommand,
    inherited ?? buildEnvVars(ctx), io, identity, aliases, functions,
  );
}

/**
 * Async twin of {@link runScriptContent}: drives the same interpreter core
 * through its async driver so external commands may return Promises
 * (network commands that traverse the simulated wire).
 */
export async function runScriptContentAsync(
  content: string,
  scriptName: string,
  scriptArgs: string[],
  executeCommand: (args: string[], env?: Record<string, string>, background?: boolean, outputPiped?: boolean, stdin?: string) =>
    { output: string; exitCode: number; stderr?: string; backgroundPid?: number }
    | Promise<{ output: string; exitCode: number; stderr?: string; backgroundPid?: number }>,
  variables?: Record<string, string>,
  io?: IOContext,
  identity?: { pid?: number; ppid?: number; initialExitCode?: number; daemonMode?: boolean; stdin?: string; interactive?: boolean; fromStandardInput?: boolean; dashDiagnostics?: boolean; restricted?: boolean; login?: boolean; prettyPrint?: boolean; commandString?: boolean; memory?: ShellMemory; childMemory?: ShellMemory; firstLine?: number; interrupt?: InterruptToken },
  aliases?: AliasTable,
  functions?: Map<string, import('@/bash/parser/ASTNode').Command>,
): Promise<ScriptResult> {
  const source = stripShebang(content);

  let interp: BashInterpreter | undefined;
  try {
    const ast = parseScript(source, identity?.firstLine ?? 1, identity?.interactive === true ? 'always' : 'declared', identity?.dashDiagnostics === true ? 'dash' : 'bash');

    interp = new BashInterpreter({
      executeCommand: (args, env, background, outputPiped, stdin) => executeCommand(args, env, background, outputPiped, stdin),
      variables: variables ?? {},
      scriptName,
      positionalArgs: scriptArgs,
      io,
      pid: identity?.pid,
      ppid: identity?.ppid,
      initialExitCode: identity?.initialExitCode,
      aliases,
      functions,
      daemonMode: identity?.daemonMode,
      interactive: identity?.interactive,
      fromStandardInput: identity?.fromStandardInput,
      stdin: identity?.stdin,
      dashDiagnostics: identity?.dashDiagnostics,
      restricted: identity?.restricted,
      login: identity?.login,
      prettyPrint: identity?.prettyPrint,
      commandString: identity?.commandString,
      memory: identity?.memory,
      childMemory: identity?.childMemory,
      interrupt: identity?.interrupt,
    });

    const result = await interp.executeAsync(ast);
    if (identity?.memory !== undefined) identity.memory.variables = interp.env.carry();
    const finalEnv: Record<string, string> = {};
    for (const [k, v] of interp.env.getAll()) {
      finalEnv[k] = v;
    }
    return { ...result, env: finalEnv, exported: Object.keys(interp.env.getExported()) };
  } catch (e: unknown) {
    if (e instanceof DaemonParkSignal) {
      return { output: e.output, exitCode: 0, parked: true, interp: (e.interp as BashInterpreter | undefined) ?? interp };
    }
    const msg = e instanceof Error ? e.message : String(e);
    const normalized = msg.replace(/Lexer error|Parse error/, 'syntax error');
    return { output: `bash: ${scriptName}: ${normalized}\n`, exitCode: 2 };
  }
}

const HASH_BANG_BUFSIZ = 128;
const SHELL_SCRIPT_SAMPLE_SIZE = 80;
const EX_NOEXEC = 126;
const EX_BINARY_FILE = 126;

export type Preflight = { readonly refused: ScriptResult } | { readonly content: string };

export function scriptPreflight(ctx: ShellContext, scriptPath: string, invocation: 'direct' | 'interpreter', dash: boolean, shellName: string): Preflight {
  const absPath = ctx.vfs.normalizePath(scriptPath, ctx.cwd);
  const refused = (exitCode: number, reason: string): Preflight => ({ refused: { output: `${reason}\n`, exitCode } });
  const inode = ctx.vfs.resolveInode(absPath);
  if (!inode) {
    const failure = ctx.vfs.lookupFailure(absPath);
    const missing = failure === 'ENOENT' || failure === 'ENOTDIR';
    return dash ? refused(2, `${shellName}: 0: cannot open ${scriptPath}: ${missing ? 'No such file' : strerror(failure)}`) : refused(failure === 'ENOENT' ? 127 : EX_NOEXEC, `${shellName}: ${scriptPath}: ${strerror(failure)}`);
  }
  if (inode.type === 'directory') {
    if (dash) return { refused: { output: '', exitCode: 0 } };
    return refused(126, `${invocation === 'interpreter' ? scriptPath : shellName}: ${scriptPath}: Is a directory`);
  }
  const permitted = invocation === 'interpreter'
    ? checkReadPermission(inode, ctx.uid, ctx.gid, ctx.userMgr)
    : checkExecutePermission(inode, ctx.uid, ctx.gid, ctx.userMgr);
  if (!permitted) {
    return dash ? refused(2, `${shellName}: 0: cannot open ${scriptPath}: Permission denied`) : refused(126, `${shellName}: ${scriptPath}: Permission denied`);
  }
  const content = ctx.vfs.readFile(absPath);
  if (content === null) return refused(127, `${shellName}: ${scriptPath}: No such file or directory`);
  const refusal = invocation === 'direct' ? shellExecveRefusal(ctx, scriptPath, content) : dash ? null : shellScriptRefusal(scriptPath, content);
  return refusal === null ? { content } : { refused: refusal };
}

export function execveScript(ctx: ShellContext, content: string): ExecveVerdict {
  return execveVerdict(content, (interpreter) => openExecutable(ctx, interpreter));
}

function openExecutable(ctx: ShellContext, path: string): Errno | null {
  const components = ctx.vfs.normalizePath(path, ctx.cwd).split('/').filter((component) => component !== '');
  for (let depth = 1; depth < components.length; depth++) {
    const ancestor = ctx.vfs.resolveInode(`/${components.slice(0, depth).join('/')}`);
    if (!ancestor) return 'ENOENT';
    if (ancestor.type !== 'directory') return 'ENOTDIR';
  }
  const inode = ctx.vfs.resolveInode(`/${components.join('/')}`);
  if (!inode) return 'ENOENT';
  if (inode.type !== 'file' || !checkExecutePermission(inode, ctx.uid, ctx.gid, ctx.userMgr)) return 'EACCES';
  return null;
}

function shellExecveRefusal(ctx: ShellContext, command: string, content: string): ScriptResult | null {
  const verdict = execveScript(ctx, content);
  if (verdict.kind === 'script') return null;
  const sample = leadingBytes(content, HASH_BANG_BUFSIZ);
  if (verdict.errno !== 'ENOEXEC') {
    return { output: `bash: ${command}: ${sampleInterpreter(sample)}: bad interpreter: ${strerror(verdict.errno)}\n`, exitCode: EX_NOEXEC };
  }
  if (!leadingLineIsBinary(sample)) return null;
  return { output: `bash: ${command}: cannot execute binary file: ${strerror(verdict.errno)}\n`, exitCode: EX_BINARY_FILE };
}

function shellScriptRefusal(filename: string, content: string): ScriptResult | null {
  if (!leadingLineIsBinary(leadingBytes(content, SHELL_SCRIPT_SAMPLE_SIZE))) return null;
  return { output: `${filename}: ${filename}: cannot execute binary file\n`, exitCode: EX_BINARY_FILE };
}

function leadingLineIsBinary(sample: string): boolean {
  for (const character of sample) {
    if (character === '\n') return false;
    if (character === '\0') return true;
  }
  return false;
}

function sampleInterpreter(sample: string): string {
  const text = sample.slice(0, Math.max(0, sample.length - 1));
  const isBlank = (character: string): boolean => character === ' ' || character === '\t';
  let at = 2;
  while (at < text.length && isBlank(text[at])) at++;
  const start = at;
  while (at < text.length && !isBlank(text[at]) && text[at] !== '\n') at++;
  const name = text.slice(start, at).split('\0')[0];
  return fileTextOfWireString(name.endsWith('\r') ? `${name.slice(0, -1)}^M` : name);
}

// ─── Permission Checking ────────────────────────────────────────

/**
 * Check if the given uid/gid has execute permission on a file.
 */
function checkExecutePermission(
  inode: INode,
  uid: number,
  gid: number,
  userMgr: ShellContext['userMgr'],
): boolean {
  // Root can execute if any execute bit is set
  if (uid === 0) {
    return (inode.permissions & 0o111) !== 0;
  }

  const perms = inode.permissions & 0o7777;

  // Owner
  if (inode.uid === uid) {
    return !!((perms >> 6) & 1);
  }

  // Group
  const userGroups = userMgr.getUserGroups(userMgr.currentUser);
  const isInGroup = inode.gid === gid || userGroups.some(g => g.gid === inode.gid);
  if (isInGroup) {
    return !!((perms >> 3) & 1);
  }

  // Other
  return !!(perms & 1);
}

function checkReadPermission(
  inode: INode,
  uid: number,
  gid: number,
  userMgr: ShellContext['userMgr'],
): boolean {
  if (uid === 0) return true;

  const perms = inode.permissions & 0o7777;

  if (inode.uid === uid) {
    return !!((perms >> 6) & 4);
  }

  const userGroups = userMgr.getUserGroups(userMgr.currentUser);
  const isInGroup = inode.gid === gid || userGroups.some(g => g.gid === inode.gid);
  if (isInGroup) {
    return !!((perms >> 3) & 4);
  }

  return !!(perms & 4);
}

// ─── Helpers ────────────────────────────────────────────────────

/** Remove shebang line if present. */
function stripShebang(content: string): string {
  if (content.startsWith('#!')) {
    const newline = content.indexOf('\n');
    return newline >= 0 ? content.substring(newline) : '';
  }
  return content;
}

/** Build initial environment variables from ShellContext. */
function buildEnvVars(ctx: ShellContext): Record<string, string> {
  return {
    HOME: ctx.uid === 0 ? '/root' : `/home/${ctx.userMgr.currentUser}`,
    PWD: ctx.cwd,
    USER: ctx.userMgr.currentUser,
    LOGNAME: ctx.userMgr.currentUser,
    UID: String(ctx.uid),
    EUID: String(ctx.uid),
    SHELL: '/bin/bash',
    PATH: '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
  };
}
