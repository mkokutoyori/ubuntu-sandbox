/**
 * BashInterpreter — Walks the AST and executes bash commands.
 *
 * Orchestrates: Environment, Expansion, Builtins, and external command delegation.
 *
 * The evaluation core is a sans-IO generator: visitors never call the
 * external-command callback directly, they `yield` an {@link ExternalRequest}
 * and receive the result back from the driver. Two drivers exist —
 * {@link BashInterpreter.execute} (synchronous, the historical API) and
 * {@link BashInterpreter.executeAsync} (awaits Promise-returning externals,
 * e.g. network commands that traverse the simulated wire).
 *
 * Command substitutions inside word expansion are resolved through a
 * replay-with-memoization bridge (`withSubstitutions`): the synchronous
 * expansion code runs against memoized results; when it hits a not-yet-run
 * substitution it aborts with {@link NeedSubcommand}, the generator core
 * evaluates that subcommand (possibly awaiting externals) and the expansion
 * is replayed. Each unique occurrence executes exactly once.
 */

import type { ShellSignalPort } from '../runtime/ShellSignals';
import type { ShellProgram } from '@/bash/runtime/ShellInvocation';
import {
  dashAnswer, dashArguments, dashBuiltinKind, dashChunks, dashDiagnostic, dashExecOperands, dashFailure, dashOptions, dashWording, describeForDash,
  type DashAnswer, type DashShell,
} from '@/bash/dash/DashBuiltins';
import { inDashTableOrder } from '@/bash/dash/DashVariableTable';
import { exportFunction, importFunctions, isFunctionExported } from '@/bash/runtime/ExportedFunctions';
import type {
  Program, CommandList, AndOrList, Pipeline, Command,
  SimpleCommand, IfClause, ForClause, WhileClause, UntilClause, TimedAs,
  CaseClause, FunctionDef, BraceGroup, Subshell,
  DoubleBracket, DBExpr, ArithmeticCommand, CStyleForClause,
  Word, Assignment, Redirection,
} from '@/bash/parser/ASTNode';
import { isPlainPipeline } from '@/bash/parser/ASTNode';
import { timeFormat, timeReport } from '@/bash/runtime/TimeReport';
import type { SyntaxFailure } from '@/bash/parser/SyntaxFailure';
import { parseScript, tokensBeforeStray } from '@/bash/parser/ParseScript';
import { Environment, withParentShellOptions, type PromptSource } from '@/bash/runtime/Environment';
import type { PromptFacts } from '@/bash/runtime/PromptString';
import { initializeShellOptions, isShellOptionEnabled, optionFlags, setShellOption, type CommandSource } from '@/bash/runtime/ShellOptions';
import { InputLines } from '@/bash/interpreter/InputLines';
import { restrictedBuiltin, restrictedCommandName, restrictedOperand, restrictedRedirection } from '@/bash/runtime/RestrictedShell';
import { signalDescription, signalName, signalNumber, terminatesByDefault } from '@/bash/runtime/Signals';
import { expandWord, expandWords, expandPattern, expandPrompt, expandText, BashRuntimeError, evaluateArithmetic, expandArithmeticText } from '@/bash/runtime/Expansion';
import type { GlobFn, HomeForFn } from '@/bash/runtime/Expansion';
import { evaluateArithmeticExpression } from '@/bash/runtime/Arithmetic';
import { andOrString, commandString, functionDefinition, prettyPrint, wordSource } from './Unparse';
import { standardOutputFailure } from './StandardOutputFailure';
import { BAD_DESCRIPTOR, closedOutput, commandName, unreadableInput } from './StandardStreamFailures';
import { strerror } from '@/network/core/Errno';
import type { ShellLimitsPort } from '@/network/devices/linux/limits/Ulimit';
import { assignmentTarget, tracedAssignment, tracedCaseHead, tracedCondition, tracedList, tracedLoopHead, tracedWord, singleQuoted } from './CommandTrace';
import {
  ArithmeticError, ExitSignal, InterruptSignal, KilledSignal, ReturnSignal, BreakSignal, ContinueSignal, DaemonParkSignal,
} from '@/bash/errors/BashError';
import { yieldToEventLoop, yieldWhenSliceIsSpent } from '@/events/CooperativeYield';
import { BASH_KEYWORD_NAMES, isBuiltin, isShellBuiltinName, executeBuiltin } from '@/bash/runtime/Builtins';
import { BASH_BUILTIN_NAMES } from '@/bash/runtime/EnableBuiltin';
import { parseDeclarationFlags } from '@/bash/runtime/Declare';
import type { DeclarationCommand } from '@/bash/runtime/Declare';
import { RedirectWriteError } from './RedirectWriteError';
import {
  argumentZeroOfExec,
  EXEC_OPTIONS, fullPathname, lastUnitTail, loneInputFile, soleCommandTail, subshellTail, TRAPS_KEEPING_EXEC_IN_PLACE, withoutOperands, type InPlaceTail,
} from './ExecInPlace';
import { internalGetopt } from '@/bash/runtime/InternalGetopt';
import { helpOptionAnswer, usageFailure } from '@/bash/runtime/HelpBuiltin';
import { runFixCommand, type HistoryBuiltinHost } from '@/bash/history/HistoryBuiltins';
import { ALIAS_BUCKETS, HASHED_COMMAND_BUCKETS } from '@/bash/runtime/BucketTable';
import { COMPLETION_KEY, type TypedCompletion } from '@/bash/runtime/TypedCompletion';
import { TopLevelJump } from '@/bash/runtime/ParameterExpansion';
import { compgenSpec, generateCompletions, runComplete, runCompopt, type CompletionSource, type CompletionSpec } from '@/bash/runtime/CompletionBuiltins';
import { legalNumber, requestedStatus } from '@/bash/runtime/ExitStatus';
import { builtinCall, builtinOptionFailure } from '@/bash/runtime/BuiltinOptions';
import { loopDeparture } from '@/bash/runtime/FlowBuiltins';
import { runMapfile } from '@/bash/runtime/MapfileBuiltin';
import { parseKill } from '@/bash/runtime/KillBuiltin';
import { runHash } from '@/bash/runtime/HashBuiltin';

import { ShellMemory, spokenShellName, type OutputConsole, type Sink } from '@/bash/runtime/ShellMemory';
import { BASH_DEFAULT_PATH, shellLevel } from '@/bash/runtime/ShellInvocation';
import { SHELL_CATALOG } from '@/network/devices/linux/resolve/ShellCatalog';
import { CONFSTR_CS_PATH } from '@/network/devices/linux/commands/system/Getconf';
import { chunkText, OutputLog, withTrailingNewline } from '@/bash/runtime/OutputLog';
import type { Newline } from '@/bash/runtime/OutputLog';
import { StdinSource } from '@/bash/runtime/StdinSource';
import { ConnectionSource } from '@/bash/runtime/ConnectionSource';
import { networkPath, type ConnectionAttempt, type NetworkPath, type ShellConnection, type ShellNetwork, type WaitOutcome, type WhenInterrupted } from '@/bash/runtime/ShellConnection';
import { builtinInputNeeds, EVERYTHING, type InputNeeds } from '@/bash/runtime/InputNeeds';
import { fnmatch } from '@/network/devices/linux/fs/Glob';
import { AliasTable, type ShellAlias } from '@/bash/runtime/AliasTable';
import { BashLexer } from '@/bash/lexer/BashLexer';
import { BashParser } from '@/bash/parser/BashParser';
import { LexerError } from '@/bash/lexer/LexerError';
import { ParserError } from '@/bash/parser/ParserError';


/** Result from executing an external command. */
export interface ExternalCommandResult {
  output: string;
  exitCode: number;
  /**
   * Optional pure stderr stream. When present, `output` is the command's
   * stdout (fd 1) and `stderr` its fd 2 — letting the shell route them to
   * separate redirections. When absent, the legacy model applies (the
   * whole `output` is treated as stderr iff the exit code is non-zero).
   */
  stderr?: string;
  interleaved?: string;
  prompts?: string;
  chunks?: ReadonlyArray<{ readonly fd: 1 | 2; readonly text: string; readonly at?: number }>;
  backgroundPid?: number;
  lineOriented?: boolean;
  killedBy?: { readonly signal: string; readonly pid: number };
}

/**
 * Callback type for executing external (non-builtin) commands.
 *
 * `env` carries a snapshot of the shell environment at dispatch time
 * (exported variables plus any per-command `VAR=val` prefix assignments)
 * so external commands such as `ssh` can honour environment forwarding.
 *
 * A Promise return is only honoured by the async driver
 * ({@link BashInterpreter.executeAsync}); the sync driver rejects it.
 */
export type ExternalCommandFn = (
  argv: string[],
  env?: Record<string, string>,
  background?: boolean,
  outputPiped?: boolean,
  stdin?: string,
) => ExternalCommandResult | string | Promise<ExternalCommandResult | string>;

/** A request the evaluation core yields to its driver. */
export interface ExternalRequest {
  argv: string[];
  checkpoint?: true;
  until?: () => Promise<void>;
  env?: Record<string, string>;
  background?: boolean;
  /**
   * True when this command's stdout is not a terminal — it feeds a later
   * pipeline stage, or is redirected to a file (`>`/`>>`). Real coreutils
   * (`ls`, …) call `isatty(STDOUT_FILENO)` and change their formatting
   * accordingly (e.g. `ls` drops multi-column layout); this is that
   * signal, computed here since only the interpreter walks the
   * Pipeline/Redirection AST.
   */
  outputPiped?: boolean;
  /**
   * The content on this command's standard input — from a pipe, a `<`
   * redirection or a herestring — or `undefined` when stdin is the
   * terminal.
   *
   * It is *also* appended to `argv` as a trailing word, which is how every
   * consumer has read it so far and stays the case here. That convention
   * cannot express the difference between `cmd file` and `printf x | cmd`,
   * since both arrive as one trailing word; this field can, and is what a
   * driver should read when it needs to tell them apart.
   */
  stdin?: string;
}

/** The sans-IO evaluation type: yields external requests, receives results. */
export type Effects<T> = Generator<ExternalRequest, T, ExternalCommandResult>;

/** Normalize an external command result to the standard format. */
function refill<K, V>(table: Map<K, V>, entries: ReadonlyMap<K, V>): void {
  table.clear();
  for (const [key, value] of entries) table.set(key, value);
}

export function normalizeResult(result: ExternalCommandResult | string): ExternalCommandResult {
  if (typeof result === 'string') return { output: result, exitCode: 0 };
  return result;
}

function terminalText(output: string, lineOriented: boolean | undefined): string {
  return lineOriented === false ? output : withTrailingNewline(output);
}

export type FileAccess = 'read' | 'write' | 'append' | 'update';

export interface TestFacts {
  readonly terminalDescriptors: ReadonlySet<number>;
  readonly setVariables: ReadonlySet<string>;
  readonly references: ReadonlySet<string>;
  readonly enabledOptions: ReadonlySet<string>;
}

/** IO context for file redirections. */
export interface IOContext {
  writeFile(path: string, content: string, append: boolean): void;
  readFile(path: string): string | null;
  /** Resolve a path relative to cwd. */
  resolvePath(path: string, cwd?: string): string;
  physicalPath?(path: string): string | null;
  openRefusal?(path: string, access: FileAccess): string | null;
  tellTestFacts?(facts: TestFacts): void;
  nameNextImage?(argumentZero: string): void;
  openPipe?(fd: number, content: string): (() => void) | null;
  /** Check if a path exists and its type. Returns null if not found. */
  stat?(path: string): { type: 'file' | 'directory'; executable?: boolean; regular?: boolean } | null;
  absenceOf?(path: string): string;
  /**
   * Expand a shell glob (`*`, `?`, `[…]`) against the live filesystem.
   * Returns the matched paths, or `null` to indicate the host could not
   * resolve the pattern (the interpreter then falls back to the literal,
   * matching bash's `nullglob`-off default).
   */
  globExpand?(pattern: string, cwd: string, options?: { dotglob?: boolean; nocaseglob?: boolean; globstar?: boolean; extglob?: boolean }): string[] | null;
  /** Resolve the home directory of `user`; `null` means the user is unknown. */
  homeFor?(user: string): string | null;
  wallClock?(): { nowMs(): number; format(pattern: string, epochMs: number, zone?: string): string };
  /**
   * A backgrounded command keeps writing to its stdout after the shell has
   * moved on (`nc -l > file &` receives data minutes later): the shell binds
   * the file to the job's pid once the redirection is applied.
   */
  getUmask?(): number;
  setUmask?(mask: number): void;
  shellLimits?: ShellLimitsPort;
  takeFileSizeExcess?(): number | null;
  forkLimits?(): () => void;
  bindBackgroundStdout?(pid: number, path: string): void;
  bindBackgroundStderr?(pid: number, path: string, append: boolean): void;
  holdShellDescriptor?(fd: number, path: string, mode: 'r' | 'w' | 'rw' | 'a'): void;
  releaseShellDescriptor?(fd: number): void;
  holdBackgroundStdin?(pid: number, path: string): void;
  beginBackgroundSubshell?(label: string): number;
  beginBackgroundPipeline?(): void;
  endBackgroundPipeline?(): void;
  endBackgroundSubshell?(pid: number, outcome: { cwd: string; image: readonly string[] | null; output: readonly BackgroundChunk[]; exitCode: number; parked: boolean }): void;
  elapsedClock?(): number;
  awaitBackground?(pid: number): number | 'interrupted' | undefined;
  backgroundOutput?: BackgroundOutputPort;
  shellSignals?: ShellSignalPort;
  backgroundAnnouncement?(pid: number): string | null;
  endedJobNotices?(): string;
  forkJobs?(): () => void;
  labelBackgroundJob?(pid: number, command: string): void;
  ignoresStdin?(argv: readonly string[]): boolean;
  inputNeeds?(argv: readonly string[]): InputNeeds;
  network?: ShellNetwork;
  executablePath?(name: string, searchPath: string): string | null;
  shellJobs?(): ShellJobs;
  tracksJobs?(operands: readonly string[]): boolean;
  backgroundJobs?(): ReadonlyArray<{ readonly pid: number; readonly completesAt?: number }>;
  completionNames?(source: CompletionSource, word: string): readonly string[];
  presentShell?(shell: PresentedShell): void;
  reservePid?(): number;
  jobAwaited?(pid: number): void;
  settleJobs?(discard: boolean): ReadonlyArray<{ readonly pid: number; readonly status: number }>;
  jobProcess?(specification: string): number | 'ambiguous' | null;
  redirectNextBackgroundJob?(outputs: BackgroundOutputs): void;
  promptFacts?(): PromptFacts;
  historyHost?(variable: (name: string) => string | undefined): HistoryBuiltinHost;
}

export interface PresentedShell {
  readonly isDisabled: (name: string) => boolean;
  readonly hashedPath: (name: string) => string | undefined;
}

interface OpenCapture {
  readonly plan: RedirectPlan;
  readonly captured: OutputLog;
  readonly outer: OutputLog;
}

interface ExecRedirect {
  readonly log: OutputLog;
  readonly from: number;
  readonly targets: ReadonlyMap<1 | 2, Sink>;
  readonly pipe?: string;
  readonly pipedStreams: ReadonlySet<1 | 2>;
}

export interface BackgroundOutputs {
  readonly stdout: string | null;
  readonly stderr: string | null;
}

export interface ShellJobs {
  readonly stopped: boolean;
  readonly running: boolean;
  listing(): string;
}

interface RedirectPlan {
  stdin?: StdinSource;
  stdinPath?: string;
  readonly inputs: Map<number, StdinSource | null>;
  readonly kept: Set<number>;
  readonly sinks: Map<number, Sink>;
  failed: boolean;
  stdoutRedirected: boolean;
}

export interface InterpreterOptions {
  /** Execute an external command (e.g., ls, cat). Returns stdout. */
  executeCommand: ExternalCommandFn;
  /** Initial environment variables. */
  variables?: Record<string, string>;
  /** Script name ($0). */
  scriptName?: string;
  /** Positional args ($1, $2, ...). */
  positionalArgs?: string[];
  /** IO context for file redirections. Optional — if missing, redirections are ignored. */
  io?: IOContext;
  /** Shell PID ($$). */
  pid?: number;
  /** Parent PID ($PPID). */
  ppid?: number;
  /** Initial `$?` carried from the previous command. */
  initialExitCode?: number;
  /**
   * Shared alias table. When provided, the interpreter mutates it in
   * place so `alias` / `unalias` definitions persist across commands.
   */
  aliases?: AliasTable;
  functions?: Map<string, Command>;
  /** True for a backgrounded job — makes unconditional loops (`while
   *  true`) run their body once, then park via {@link DaemonParkSignal}. */
  daemonMode?: boolean;
  asyncJob?: boolean;
  stdin?: string;
  /** True for a shell reading commands from a terminal (aliases expand). */
  interactive?: boolean;
  fromStandardInput?: boolean;
  dashDiagnostics?: boolean;
  interrupt?: InterruptToken;
  restricted?: boolean;
  login?: boolean;
  commandString?: boolean;
  prettyPrint?: boolean;
  completing?: TypedCompletion;
  memory?: ShellMemory;
  childMemory?: ShellMemory;
}

export interface InterruptToken {
  requested: boolean;
  whenRequested?: WhenInterrupted;
}

export interface BackgroundChunk {
  readonly fd: 1 | 2;
  readonly text: string;
  readonly at: number;
}

export interface BackgroundOutputPort {
  before(writers?: ReadonlySet<number>): readonly BackgroundWrite[];
  upToNow(writers?: ReadonlySet<number>): readonly BackgroundWrite[];
  allOf(writers: ReadonlySet<number>): readonly BackgroundWrite[];
  orphan(writers: ReadonlySet<number>): void;
}

export interface BackgroundWrite {
  readonly pid: number;
  readonly fd: 1 | 2;
  readonly text: string;
}

export interface ProgramOutcome {
  readonly chunks: readonly BackgroundChunk[];
  readonly output: string;
  readonly exitCode: number;
  readonly stderr: string;
  readonly exited: boolean;
  readonly killedBy?: string;
}

const HELD_OUTSIDE_THE_TABLE: ReadonlySet<string> = new Set(['complete', 'compopt', 'bind', 'suspend']);
const EXITING_AT_ONCE: ReadonlySet<string> = new Set(['exit', 'logout', 'jobs']);
const LOOP_CHECKPOINT_INTERVAL = 256;
const SYNCHRONOUS_LOOP_CAP = 10000;
const SYNCHRONOUS_ARITHMETIC_LOOP_CAP = 100_000;
const INTERRUPTED_EXIT_CODE = 130;
const BAD_INTERPRETER = /: bad interpreter: [^\n]*\n?$/;

/**
 * Raised by the memoized substitution lookup when synchronous expansion
 * hits a command substitution whose result has not been computed yet.
 * The generator core catches it, evaluates the subcommand, memoizes the
 * result and replays the expansion.
 */
class NeedSubcommand {
  constructor(readonly command: string) {}
}

/**
 * Memoized command-substitution results, keyed by command text with
 * per-replay occurrence counters so `$(cmd)` appearing twice in one word
 * gets two independent evaluations, in order.
 */
interface Substituted {
  readonly output: string;
  readonly status: number;
}

class SubstitutionMemo {
  private readonly results = new Map<string, Substituted[]>();
  private counters = new Map<string, number>();

  beginReplay(): void {
    this.counters = new Map();
  }

  lookup(command: string): Substituted | undefined {
    const occurrence = this.counters.get(command) ?? 0;
    this.counters.set(command, occurrence + 1);
    return this.results.get(command)?.[occurrence];
  }

  store(command: string, value: Substituted): void {
    const list = this.results.get(command);
    if (list) list.push(value);
    else this.results.set(command, [value]);
  }
}

const UNREACHED_PROGRAM = /: (?:Not a directory|Too many levels of symbolic links)$/;

export class BashInterpreter {
  env: Environment;
  private executeCommand: ExternalCommandFn;
  private io: IOContext | null;
  private log = new OutputLog();
  private mainLog = this.log;
  /** Set by a bare `exec >> file 2>> errfile` — see runProgram. */
  private execRedirect: ExecRedirect | null = null;
  private stdin: StdinSource | null = null;
  private awayFromTerminal: ReadonlySet<number> = new Set();
  private readonly fdOutputs: Map<number, Sink>;
  private readonly fdInputs: Map<number, StdinSource>;
  private lastSubstitutionStatus: number | null = null;
  private currentLine = 1;
  private functionBase = 0;
  private statusFromGuard = false;
  private functions: Map<string, Command>;
  /** Command aliases — shared with the owning shell when one is passed. */
  readonly aliases: AliasTable;
  private readonly daemonMode: boolean;
  private readonly asyncJob: boolean;
  private readonly interactive: boolean;
  private readonly interrupt: InterruptToken | undefined;
  private readonly readsTerminal: boolean;
  private readonly memory: ShellMemory;
  private exitTrapStatus: number | null = null;
  private loggedOut = false;
  private synchronousDepth = 0;
  private callFrames: Array<{ name: string; source: string; line: number; isFunction: boolean }> = [];
  private readonly functionSources = new Map<string, string>();
  private readonly failurePrefixes = new WeakMap<Error, string>();
  private runningSource: string | null = null;
  private readonly fromStandardInput: boolean;
  private readonly dashDiagnostics: boolean;
  private get dialect(): ShellProgram {
    return this.dashDiagnostics ? 'dash' : 'bash';
  }

  private readonly prettyPrint: boolean;
  private readonly completing: TypedCompletion | null;
  private readonly commandSource: CommandSource;
  private readonly jobs = new Map<string, number>();
  private jobCounter = 0;

  constructor(options: InterpreterOptions) {
    this.executeCommand = options.executeCommand;
    this.io = options.io ?? null;
    this.aliases = options.aliases ?? new AliasTable();
    this.functions = options.functions ?? new Map();
    this.daemonMode = options.daemonMode ?? false;
    this.asyncJob = options.asyncJob ?? false;
    this.interactive = options.interactive ?? false;
    this.fromStandardInput = options.fromStandardInput ?? false;
    this.dashDiagnostics = options.dashDiagnostics ?? false;
    this.prettyPrint = options.prettyPrint ?? false;
    this.completing = options.completing ?? null;
    this.commandSource = options.commandString === true ? 'command' : this.interactive || this.fromStandardInput ? 'stdin' : 'file';
    this.interrupt = options.interrupt;
    this.readsTerminal = options.memory !== undefined;
    this.memory = options.memory ?? options.childMemory ?? new ShellMemory(options.login === true);
    this.fdOutputs = this.memory.descriptorOutputs;
    this.fdInputs = this.memory.descriptorInputs;
    if (!this.dashDiagnostics) importFunctions(options.variables ?? {}, this.functions);
    if (options.stdin !== undefined) this.stdin = new StdinSource(options.stdin);
    const now = (): number => this.clockNow();
    const startedAt = this.memory.startedAt ??= now();
    this.env = new Environment({
      program: this.dialect,
      prompt: this.promptSource(),
      dynamicVariables: {
        ...(this.dialect === 'bash' ? { BASHPID: () => String(this.env.processOf(() => this.io?.reservePid?.())) } : {}),
        RANDOM: () => String(Math.floor(Math.random() * 32768)),
        SECONDS: () => String(Math.floor((now() - startedAt) / 1000)),
        EPOCHSECONDS: () => String(Math.floor(now() / 1000)),
        EPOCHREALTIME: () => (now() / 1000).toFixed(6),
        LINENO: () => String(this.currentLine - this.functionBase),
        '-': () => optionFlags(this.env, this.interactive, this.commandSource),
      },
      liveTables: this.dialect === 'bash' ? {
        BASH_ALIASES: { buckets: ALIAS_BUCKETS, entries: () => (this.aliases?.list() ?? []).map((alias) => [alias.name, alias.value] as const), set: (name, value) => this.aliases?.define(name, value) },
        BASH_CMDS: { buckets: HASHED_COMMAND_BUCKETS, entries: () => this.memory.hashed.entries().map(({ name, path }) => [name, path] as const), set: (name, path) => this.memory.hashed.under(this.env).remember(name, path) },
      } : {},
      variables: options.variables,
      scriptName: options.scriptName ?? 'bash',
      positionalArgs: options.positionalArgs,
      pid: options.pid,
      ppid: options.ppid,
      initialExitCode: options.initialExitCode,
      traps: this.memory.traps,
      carried: this.memory.variables,
      disabledBuiltins: this.memory.disabledBuiltins,
      directoryStack: this.memory.directoryStack,
      readonlyFunctions: this.memory.readonlyFunctions,
    });
    initializeShellOptions(this.env, this.interactive);
    if (options.restricted === true) this.env.restrict(true);
    if (this.memory.login) this.env.markLoginShell();
    this.publishCallFrames(this.env);
  }

  private publishCallFrames(target: Environment): void {
    if (this.dashDiagnostics) return;
    const script = this.env.get('0') ?? 'bash';
    const scriptMode = this.commandSource === 'file' && script !== 'bash';
    const frames = this.callFrames;
    if (!frames.some((frame) => frame.isFunction)) {
      target.unset('FUNCNAME');
      if (scriptMode) {
        target.setArray('BASH_SOURCE', [...frames.map((frame) => frame.source), script]);
        target.setArray('BASH_LINENO', [...frames.map((frame) => String(frame.line)), '0']);
      }
      return;
    }
    target.setArray('FUNCNAME', [...frames.map((frame) => frame.name), ...(scriptMode ? ['main'] : [])]);
    target.setArray('BASH_LINENO', [...frames.map((frame) => String(frame.line)), ...(scriptMode ? ['0'] : [])]);
    target.setArray('BASH_SOURCE', [...frames.map((frame) => frame.source), ...(scriptMode ? [script] : [])].map((source) => (source === '' ? 'environment' : source)));
  }

  // ─── Public API ───────────────────────────────────────────────

  /** Execute a Program AST synchronously. External commands must be sync. */
  execute(program: Program): ProgramOutcome {
    return this.driveSync(this.runToItsEnd(program));
  }

  steps(program: Program): Effects<ProgramOutcome> {
    return this.runToItsEnd(program);
  }

  private *runToItsEnd(program: Program): Effects<ProgramOutcome> {
    let survives = this.readsTerminal;
    try {
      const outcome = yield* this.runProgram(program);
      survives &&= !outcome.exited;
      return outcome;
    } catch (e) {
      survives ||= e instanceof DaemonParkSignal;
      throw e;
    } finally {
      if (!survives) this.memory.closeConnections();
    }
  }

  private readonly openCaptures: OpenCapture[] = [];

  private deliverCaptured(): void {
    this.settleExecRedirect();
    const current = this.log;
    try {
      for (const { plan, captured, outer } of [...this.openCaptures].reverse()) {
        this.log = outer;
        this.deliver(plan, captured.takeAll(), undefined);
      }
    } finally {
      this.log = current;
    }
    this.settleExecRedirect();
  }

  drainOutput(): readonly BackgroundChunk[] {
    this.deliverCaptured();
    const own = this.mainLog.takeFrom(0, new Set(([1, 2] as const).filter((stream) => this.execRedirect?.pipedStreams.has(stream) !== true)), true);
    if (this.execRedirect !== null && this.execRedirect.pipedStreams.size === 0) this.execRedirect = { ...this.execRedirect, from: 0 };
    return timedChunks(own);
  }

  /**
   * Execute a Program AST, awaiting Promise-returning external commands.
   * Semantically identical to {@link execute} for synchronous externals.
   */
  executeAsync(program: Program): Promise<ProgramOutcome> {
    return this.driveAsync(this.runToItsEnd(program));
  }

  /**
   * Execute a command string for command substitution ($(...)).
   * Parses and runs through the full interpreter pipeline in the current env.
   */
  executeSubcommand(cmd: string): string {
    return this.driveSync(this.subcommandG(cmd));
  }

  getTrap(signal: string): string | undefined {
    return this.env.getTrap(signal);
  }

  /** Run a `trap` handler against this interpreter's live env — how a
   *  POSIX signal reaches a parked background job. Returns whether the
   *  handler called `exit` (only then should the caller terminate). */
  runInterrupt(signalHandlerBody: string): { output: string; exited: boolean; exitCode: number } {
    const savedLog = this.log;
    this.log = new OutputLog();
    let exited = false;
    let exitCode = this.env.lastExitCode;
    try {
      this.driveSync(this.executeEvalG(signalHandlerBody));
    } catch (e) {
      if (e instanceof ExitSignal) {
        exited = true;
        exitCode = e.exitCode;
        this.env.lastExitCode = exitCode;
        this.driveSync(this.fireExitTrap()); // exit always fires EXIT, even mid-signal-handler
      } else {
        throw e;
      }
    }
    const out = this.log.terminal();
    this.log = savedLog;
    return { output: out, exited, exitCode };
  }

  // ─── Drivers ──────────────────────────────────────────────────

  private driveSync<T>(gen: Effects<T>): T {
    this.synchronousDepth++;
    try {
      return this.driveSyncSteps(gen);
    } finally {
      this.synchronousDepth--;
    }
  }

  private driveSyncSteps<T>(gen: Effects<T>): T {
    let step = gen.next();
    while (step.done !== true) {
      if (step.value.checkpoint === true || step.value.until !== undefined) {
        step = gen.next({ output: '', exitCode: 0 });
        continue;
      }
      let feed: ExternalCommandResult;
      try {
        const raw = this.executeCommand(
          step.value.argv, step.value.env, step.value.background, step.value.outputPiped,
          step.value.stdin);
        if (raw instanceof Promise) {
          feed = {
            output: `bash: ${step.value.argv[0]}: cannot run an asynchronous command in a synchronous shell\n`,
            exitCode: 1,
          };
        } else {
          feed = normalizeResult(raw);
        }
      } catch (e) {
        if (e instanceof ExitSignal || e instanceof DaemonParkSignal) {
          step = gen.throw(e);
          continue;
        }
        feed = { output: '', exitCode: 127 };
      }
      step = gen.next(feed);
    }
    return step.value;
  }

  private async driveAsync<T>(gen: Effects<T>): Promise<T> {
    let step = gen.next();
    while (step.done !== true) {
      if (step.value.checkpoint === true) {
        await yieldToEventLoop();
        step = gen.next({ output: '', exitCode: 0 });
        continue;
      }
      if (step.value.until !== undefined) {
        await step.value.until();
        step = gen.next({ output: '', exitCode: 0 });
        continue;
      }
      let feed: ExternalCommandResult;
      try {
        feed = normalizeResult(await this.executeCommand(
          step.value.argv, step.value.env, step.value.background, step.value.outputPiped,
          step.value.stdin));
        await yieldWhenSliceIsSpent();
        if (this.interrupt?.requested === true && feed.exitCode === INTERRUPTED_EXIT_CODE) throw new InterruptSignal(INTERRUPTED_EXIT_CODE);
      } catch (e) {
        if (e instanceof ExitSignal || e instanceof DaemonParkSignal) {
          step = gen.throw(e);
          continue;
        }
        feed = { output: '', exitCode: 127 };
      }
      step = gen.next(feed);
    }
    return step.value;
  }

  private *runProgram(program: Program): Effects<ProgramOutcome> {
    this.log = new OutputLog(() => this.io?.elapsedClock?.() ?? 0);
    this.mainLog = this.log;
    this.memory.console.log = this.log;
    if (this.memory.outputs.size > 0) this.execRedirect = { log: this.log, from: 0, targets: this.memory.outputs, pipedStreams: new Set() };
    let exited = false;
    let killedBy: string | undefined;
    if (!this.asyncJob) this.io?.shellSignals?.listen(Number(this.env.get('$')), (name) => this.ignoresSignal(name));
    if (this.prettyPrint) return this.prettyPrintProgram(program);
    if (this.completing !== null) return yield* this.completeTypedLine(this.completing);
    try {
      const fromString = this.commandSource === 'command';
      let input = InputLines.of(program);
      this.inPlaceTail = this.programTail(program, fromString);
      yield* this.visitTopLevel(program.body, program.warnings, input, fromString);
      const last = yield* this.resumeUnderExtglob(program, (next) => {
        input = InputLines.of(next);
        this.inPlaceTail = this.programTail(next, fromString);
        return this.visitTopLevel(next.body, next.warnings, input, fromString);
      });
      this.echoInput(input, last.syntaxFailure?.line ?? Infinity, fromString);
      if (last.syntaxFailure !== undefined) {
        this.reportSyntaxFailure(last.syntaxFailure, this.syntaxLabel());
        if (last.syntaxFailure.inSubstitution && fromString) this.env.lastExitCode = 127;
      }
    } catch (e) {
      if (e instanceof ExitSignal) {
        this.env.lastExitCode = e.exitCode;
        exited = !(e instanceof InterruptSignal);
        if (e instanceof KilledSignal) killedBy = e.signal;
      } else if (e instanceof BashRuntimeError || e instanceof ArithmeticError) {
        this.emitFailure(e);
        this.env.lastExitCode = this.dashDiagnostics ? 2 : this.fatalStatus(e);
      } else if (this.dashDiagnostics && isReadonlyFailure(e)) {
        this.emitFailure(e);
        this.env.lastExitCode = 2;
      } else if (e instanceof DaemonParkSignal) {
        throw e; // parked, not exiting — no EXIT trap
      } else {
        if (!this.readsTerminal) yield* this.fireExitTrap();
        throw e;
      }
    }
    if (exited || !this.readsTerminal) yield* this.fireExitTrap();
    this.showChildrenAwaited();
    if (!this.readsTerminal) this.io?.backgroundOutput?.orphan(new Set(this.backgroundLogs.keys()));
    this.settleExecRedirect();
    const redirect = this.execRedirect;
    if (redirect?.pipe !== undefined && this.io) {
      const piped = this.log.takeFrom(redirect.from, redirect.pipedStreams);
      const path = this.openProcSub(piped.terminal());
      const stderr = this.log.stream(2);
      const output = this.log.terminal() + (yield* this.subcommandG(`${redirect.pipe} < ${path}`));
      this.closePipes();
      return { output, exitCode: this.env.lastExitCode, stderr, exited, chunks: [{ fd: 1, text: output, at: this.io.elapsedClock?.() ?? 0 }] };
    }
    return { output: this.log.terminal(), exitCode: this.env.lastExitCode, stderr: this.log.stream(2), exited, killedBy, chunks: timedChunks(this.log) };
  }

  // ─── Expansion bridge (replay with memoization) ───────────────

  private *withSubstitutions<T>(run: (cmdExec: (cmd: string) => string) => T): Effects<T> {
    const memo = new SubstitutionMemo();
    const cmdExec = (cmd: string): string => {
      const hit = memo.lookup(cmd);
      if (hit === undefined) throw new NeedSubcommand(cmd);
      this.env.lastExitCode = hit.status;
      return hit.output;
    };
    const statusBefore = this.env.lastExitCode;
    for (;;) {
      memo.beginReplay();
      this.env.lastExitCode = statusBefore;
      try {
        return run(cmdExec);
      } catch (e) {
        if (!(e instanceof NeedSubcommand)) throw e;
        const output = yield* this.subcommandG(e.command);
        memo.store(e.command, { output, status: this.lastSubstitutionStatus ?? 0 });
      }
    }
  }

  private *expandWordG(word: Word): Effects<string> {
    return yield* this.withSubstitutions(
      (cmdExec) => expandWord(word, this.env, cmdExec, this.homeFor()),
    );
  }

  private *expandTextG(text: string): Effects<string> {
    return yield* this.withSubstitutions(
      (cmdExec) => expandText(text, this.env, cmdExec, this.homeFor()),
    );
  }

  private *expandPatternG(word: Word): Effects<string> {
    return yield* this.withSubstitutions(
      (cmdExec) => expandPattern(word, this.env, cmdExec, this.homeFor(), this.tracing),
    );
  }

  private *expandWordsG(words: Word[]): Effects<string[]> {
    return yield* this.withSubstitutions(
      (cmdExec) => expandWords(words, this.env, cmdExec, this.makeGlobFn(), this.homeFor()),
    );
  }

  private *subcommandG(cmd: string): Effects<string> {
    const outer = this.log;
    const inner = new OutputLog();
    const savedEnv = this.env;
    const endProcess = this.forkProcessState();
    const savedTail = this.inPlaceTail;
    const savedAway = this.awayFromTerminal;
    let status = 0;
    try {
      const ast = this.parseSubstitution(cmd);
      this.log = inner;
      this.env = savedEnv.createSubshell();
      setShellOption(this.env, 'SHELLOPTS', 'verbose', false);
      this.inPlaceTail = this.dashDiagnostics ? null : lastUnitTail(ast.body, true);
      this.substitutionDepth++;
      this.awayFromTerminal = new Set([...savedAway, 1]);
      const readFile = this.dashDiagnostics ? null : loneInputFile(ast.body);
      try {
        if (readFile === null) yield* this.visitCommandList(ast.body);
        else {
          const plan = yield* this.openRedirections([readFile], undefined, false);
          if (plan.failed) this.redirectionRefused();
          else {
            inner.write(1, plan.stdin?.readRest() ?? '', 'never');
            this.env.lastExitCode = 0;
          }
        }
        if (ast.syntaxFailure !== undefined) {
          this.reportSubstitutionFailure(ast.syntaxFailure, inner);
          this.env.lastExitCode = 2;
        }
        status = this.env.lastExitCode;
      } catch (e) {
        if (!(e instanceof ExitSignal)) throw e;
        status = e.exitCode;
      } finally {
        this.substitutionDepth--;
      }
    } catch (e) {
      if (e instanceof BashRuntimeError || e instanceof ArithmeticError || (this.dashDiagnostics && isReadonlyFailure(e))) {
        inner.write(2, this.prefixDiagnostics(`bash: ${this.failureText(e)}\n`));
        status = this.dashDiagnostics ? 2 : 1;
      } else if (e instanceof LexerError || e instanceof ParserError) {
        this.reportSubstitutionFailure(parseScript(cmd, this.currentLine, 'always', this.dialect).syntaxFailure, inner);
        status = 2;
      } else {
        throw e;
      }
    } finally {
      this.settleBackground(inner);
      this.env = savedEnv;
      this.log = outer;
      endProcess();
      this.inPlaceTail = savedTail;
    }
    this.forward(inner, outer, false);
    this.lastSubstitutionStatus = status;
    return inner.stream(1);
  }

  private parseSubstitution(cmd: string): Program {
    const tokens = new BashLexer(this.dialect).tokenize(cmd, true, this.currentLine);
    try {
      return new BashParser(this.dialect).parse(tokens);
    } catch (error) {
      if (!this.dashDiagnostics) return parseScript(cmd, this.currentLine + (cmd.match(/\n/g)?.length ?? 0));
      const readable = error instanceof ParserError ? tokensBeforeStray(tokens, error) : null;
      if (readable === null) throw error;
      return new BashParser(this.dialect).parse([...readable]);
    }
  }

  private reportSubstitutionFailure(failure: SyntaxFailure | undefined, log: OutputLog): void {
    const name = this.env.get('0') ?? 'bash';
    for (const { line, text, dash } of failure?.diagnostics ?? []) {
      log.write(2, this.dashDiagnostics ? `${name}: ${dash ?? `${line}: Syntax error: ${text}`}\n` : `${name}: command substitution: line ${line}: ${text}\n`, 'never');
    }
  }

  private forward(from: OutputLog, to: OutputLog, includeStdout: boolean): void {
    for (const chunk of from.entries()) {
      if (chunk.fd === 2 || includeStdout) to.write(chunk.fd, chunk.text, chunk.newline, chunk.ambiguous);
    }
  }

  private makeGlobFn(): GlobFn | undefined {
    if (!this.io?.globExpand) return undefined;
    const expand = this.io.globExpand.bind(this.io);
    return (pattern: string, options) => {
      const cwd = this.env.get('PWD') ?? '/';
      try { return expand(pattern, cwd, options); }
      catch { return null; }
    };
  }

  /** Tilde-expander bound to the host's user database (or null). */
  private homeFor(): HomeForFn | undefined {
    if (!this.io?.homeFor) return undefined;
    const lookup = this.io.homeFor.bind(this.io);
    return (user) => { try { return lookup(user); } catch { return null; } };
  }

  // ─── Traps ────────────────────────────────────────────────────

  /** Run the EXIT trap (if any), preserving the parent script's exit code. */
  private *fireExitTrap(): Effects<void> {
    const handler = this.env.getTrap('EXIT');
    if (!handler) return;
    this.env.clearTrap('EXIT');                              // prevent re-entry
    const savedExit = this.env.lastExitCode;
    this.exitTrapStatus = savedExit;
    try { yield* this.executeEvalG(handler, false, this.currentLine); }
    catch (e) {
      if (e instanceof ExitSignal) { this.env.lastExitCode = e.exitCode; return; }
    } finally {
      this.exitTrapStatus = null;
    }
    this.env.lastExitCode = savedExit;
  }

  // Re-entry guard so a trap handler cannot recursively re-fire its own signal.
  private inTrap = 0;

  private *fireSignalTrap(signal: 'ERR' | 'DEBUG' | 'RETURN'): Effects<void> {
    if (this.inTrap > 0) return;
    const handler = this.lookupTrapInherited(signal);
    if (!handler) return;
    const savedExit = this.env.lastExitCode;
    this.inTrap++;
    try { yield* this.executeEvalG(handler, false, this.currentLine); } catch { /* a broken trap must not crash the script */ }
    finally { this.inTrap--; this.env.lastExitCode = savedExit; }
  }

  // Traps set at script scope must fire from inside functions too
  // (equivalent of bash `set -E -T`).
  private lookupTrapInherited(signal: string): string | undefined {
    let cursor: Environment | null = this.env;
    while (cursor) {
      const h = cursor.getTrap(signal);
      if (h !== undefined) return h;
      cursor = cursor.getParent();
    }
    return undefined;
  }

  // ─── Visitors ─────────────────────────────────────────────────

  /** Counter for contexts that suppress `errexit` (if/while/until heads, &&/|| LHS, `!`). */
  private errexitSuppress = 0;

  /** True when `set -e` is active. */
  private isErrExit(): boolean {
    return isShellOptionEnabled(this.env, 'errexit');
  }
  /** True when `set -o pipefail` is active. */
  private isPipefail(): boolean {
    return isShellOptionEnabled(this.env, 'pipefail');
  }
  /** True when `set -u` (nounset) is active — consulted by expansion. */
  isNounset(): boolean {
    return isShellOptionEnabled(this.env, 'nounset');
  }

  private lastPipelineNegated = false;

  private syntaxLabel(): string {
    const name = this.env.get('0');
    if (this.commandSource === 'command' && !this.dashDiagnostics) return `${name}: -c`;
    if (name === 'bash') return this.fromStandardInput ? 'bash' : 'bash: -c';
    return name ?? 'bash';
  }

  private prettyPrintProgram(program: Program): ProgramOutcome {
    this.log.write(1, prettyPrint(program), 'never');
    this.env.lastExitCode = 0;
    if (program.syntaxFailure !== undefined) {
      this.reportSyntaxFailure(program.syntaxFailure, this.syntaxLabel());
      this.env.lastExitCode = 1;
    }
    return { output: this.log.terminal(), exitCode: this.env.lastExitCode, stderr: this.log.stream(2), exited: false, chunks: timedChunks(this.log) };
  }

  private reportSyntaxFailure(failure: SyntaxFailure, label: string): void {
    const dashed = this.dashDiagnostics ? failure.diagnostics[0]?.dash : undefined;
    if (dashed !== undefined) {
      const evaluated = label.endsWith(': eval');
      const command = this.dashCommandName;
      this.log.write(2, `${command !== null ? `${this.env.get('0')}: ${evaluated ? this.currentLine : Number.parseInt(dashed, 10)}: ${command}: ${dashed.replace(/^\d+: /, '')}` : `${label}: ${dashed}`}\n`, 'never');
      this.env.lastExitCode = 2;
      if (evaluated && !this.interactive) throw new ExitSignal(2);
      return;
    }
    if (this.interactive) this.log.write(2, `${this.interactiveShellName()}: ${failure.diagnostics[0]?.text}\n`, 'never');
    else for (const diagnostic of failure.diagnostics) this.log.write(2, `${label}: line ${diagnostic.line}: ${diagnostic.text}\n`, 'never');
    this.env.lastExitCode = 2;
  }

  private isolatedStatus(e: unknown, simpleCommand = false): number {
    if (e instanceof ExitSignal) return e.exitCode;
    if (!(e instanceof BashRuntimeError || e instanceof ArithmeticError || isReadonlyFailure(e))) throw e;
    this.emitFailure(e);
    if (this.dashDiagnostics) return 2;
    return simpleCommand ? this.fatalStatus(e) : 1;
  }

  private fatalStatus(e: Error): number {
    return e instanceof BashRuntimeError && e.fatal && this.commandSource === 'command' && !this.interactive ? 127 : e instanceof TopLevelJump ? e.status : 1;
  }

  private failureText(e: Error): string {
    return this.dashDiagnostics ? dashFailure(e) : e.message.replace(/^bash: /, '');
  }

  private isLineAbort(e: unknown): e is Error {
    if (this.dashDiagnostics && !this.interactive) return false;
    if (e instanceof TopLevelJump && !this.interactive) return e.status === 1 && this.commandSource !== 'command';
    if (e instanceof BashRuntimeError) return !e.fatal;
    if (e instanceof ArithmeticError) return true;
    return isReadonlyFailure(e);
  }

  private *resumeUnderExtglob(program: Program, run: (next: Program) => Effects<void>): Effects<Program> {
    let current = program;
    while (current.syntaxFailure !== undefined && current.resume !== undefined && isShellOptionEnabled(this.env, 'extglob')) {
      current = parseScript(current.resume.source, current.resume.line, 'always', this.dialect);
      yield* run(current);
    }
    return current;
  }

  private echoInput(input: InputLines | null, throughLine: number | undefined, fromString: boolean): void {
    const text = input?.readThrough(throughLine ?? Infinity) ?? '';
    if (text === '' || !isShellOptionEnabled(this.env, 'verbose') || (this.dashDiagnostics && fromString)) return;
    this.log.write(2, text);
  }

  private *visitEchoing(node: CommandList, input: InputLines | null, fromString: boolean): Effects<void> {
    for (const andOr of node.commands) {
      this.echoInput(input, andOr.inputEnd, fromString);
      yield* this.visitCommandList({ ...node, commands: [andOr] });
    }
  }

  private *visitTopLevel(node: CommandList, warnings: Program['warnings'] = [], input: InputLines | null = null, fromString = false): Effects<void> {
    let abortedLine = 0;
    for (const [index, andOr] of node.commands.entries()) {
      this.echoInput(input, andOr.inputEnd, fromString);
      const nextStart = node.commands[index + 1]?.position?.line ?? Infinity;
      for (const warning of warnings) {
        if (warning.line >= (andOr.position?.line ?? 0) && warning.line < nextStart) {
          this.log.write(2, `${this.interactive ? `${this.interactiveShellName()}: ` : `${this.env.get('0') ?? 'bash'}: line ${warning.reportedLine}: `}${warning.text}\n`, 'never');
        }
      }
      if ((andOr.position?.line ?? Infinity) <= abortedLine) continue;
      try {
        yield* this.visitCommandList({ ...node, commands: [andOr] });
      } catch (e) {
        if (!this.isLineAbort(e)) throw e;
        this.emitFailure(e);
        this.env.lastExitCode = this.dashDiagnostics ? 2 : this.fatalStatus(e);
        abortedLine = this.currentLine;
      }
    }
  }

  private runsInsideTheShell(command: SimpleCommand): boolean {
    if (this.io?.beginBackgroundSubshell === undefined) return false;
    if (command.words.length === 0) return true;
    const name = literalHeadName(command);
    return this.functions.has(name) || name === 'kill' || (this.builtinActive(name) && name !== 'exec');
  }

  private readonly backgroundLogs = new Map<number, OutputLog>();
  private readonly backgroundLines = new Map<number, number>();

  private launchedInto(pid: number): void {
    this.backgroundLogs.set(pid, this.log);
  }

  private listenedChildren(): ReadonlySet<number> | undefined {
    return this.readsTerminal ? undefined : new Set(this.backgroundLogs.keys());
  }

  private showChildrenAwaited(): void {
    this.showBackgroundWrites(this.io?.backgroundOutput?.upToNow(this.listenedChildren()));
  }

  private showBackgroundWrites(writes: readonly BackgroundWrite[] | undefined): void {
    for (const { pid, fd, text } of writes ?? []) {
      const line = this.backgroundLines.get(pid);
      (this.backgroundLogs.get(pid) ?? this.log).write(fd, fd === 2 && line !== undefined ? this.saidAtLine(line, text) : text, 'never');
    }
  }

  private saidAtLine(line: number, text: string): string {
    const current = this.currentLine;
    this.currentLine = line;
    try {
      return this.prefixDiagnostics(text);
    } finally {
      this.currentLine = current;
    }
  }

  private childrenWritingTo(log: OutputLog): ReadonlySet<number> {
    return new Set([...this.backgroundLogs].filter(([, target]) => target === log).map(([pid]) => pid));
  }

  private settleBackground(log: OutputLog): void {
    const writers = this.childrenWritingTo(log);
    this.showBackgroundWrites(this.io?.backgroundOutput?.allOf(writers));
    for (const pid of writers) this.backgroundLogs.delete(pid);
  }

  private *visitCommandList(node: CommandList): Effects<void> {
    for (const andOr of node.commands) {
      this.statusFromGuard = false;
      yield* this.visitAndOrList(andOr);
      this.showBackgroundWrites(this.io?.backgroundOutput?.before(this.listenedChildren()));
      yield* this.receiveSignals();
      if (this.errexitSuppress === 0 && this.isErrExit() && this.env.lastExitCode !== 0
          && !this.lastPipelineNegated && !this.statusFromGuard) {
        throw new ExitSignal(this.env.lastExitCode);
      }
    }
  }

  private readonly externalChildren = new Set<string>();
  private readonly awaitedStatuses = new Map<string, number>();
  private readonly aliasDefinedOnLine = new Map<string, number>();
  private loopDepth = 0;
  private sourceDepth = 0;

  private lastLineOriented: boolean | undefined = undefined;
  private pendingBackground = false;
  private backgroundLastStage = false;
  private pipelineLabel: string | null = null;
  private inPlaceTail: InPlaceTail | null = null;
  private pipelineStage = false;
  private parenSubshellDepth = 0;
  private substitutionDepth = 0;
  private execImage: string[] | null = null;
  private daemonDepth = 0;

  private announcesJobs = true;

  private *visitAndOrList(node: AndOrList): Effects<void> {
    const outer = this.announcesJobs;
    this.announcesJobs = !this.env.isSubshell();
    try {
      yield* this.runAndOrList(node);
    } finally {
      this.announcesJobs = outer;
    }
  }

  private *runAndOrList(node: AndOrList): Effects<void> {
    if (node.background && node.rest.length === 0
        && node.first.commands.length === 1 && isPlainPipeline(node.first)
        && node.first.commands[0].type === 'SimpleCommand' && !this.runsInsideTheShell(node.first.commands[0])) {
      this.pendingBackground = true;
      try {
        yield* this.visitPipeline(node.first);
      } catch (e) {
        this.recordFinishedJob(this.isolatedStatus(e, true));
      } finally {
        this.pendingBackground = false;
      }
      this.env.lastExitCode = 0;
      return;
    }
    if (node.background && node.rest.length === 0 && isPlainPipeline(node.first)
        && node.first.commands.length === 1
        && (node.first.commands[0].type === 'Subshell' || node.first.commands[0].type === 'BraceGroup')
        && this.io?.beginBackgroundSubshell !== undefined) {
      yield* this.runBackgroundGroup(node.first.commands[0], commandString(node.first.commands[0]));
      this.env.lastExitCode = 0;
      return;
    }
    if (node.background && node.rest.length === 0 && isPlainPipeline(node.first)
        && node.first.commands.length === 1 && isLoopCommand(node.first.commands[0])
        && this.io?.beginBackgroundSubshell !== undefined) {
      yield* this.runBackgroundGroup(foregroundGroup(node), commandString(node.first.commands[0]));
      this.env.lastExitCode = 0;
      return;
    }
    if (node.background && node.rest.length === 0 && isPlainPipeline(node.first)
        && node.first.commands.length > 1 && node.first.commands.every((command) => command.type === 'SimpleCommand')
        && !this.runsInsideTheShell(node.first.commands[node.first.commands.length - 1] as SimpleCommand)) {
      this.backgroundLastStage = true;
      this.pipelineLabel = andOrString(node);
      this.io?.beginBackgroundPipeline?.();
      try {
        yield* this.visitPipeline(node.first);
      } finally {
        this.io?.endBackgroundPipeline?.();
        this.pipelineLabel = null;
        this.backgroundLastStage = false;
        this.pendingBackground = false;
      }
      this.env.lastExitCode = 0;
      return;
    }
    if (node.background && this.io?.beginBackgroundSubshell !== undefined) {
      yield* this.runBackgroundGroup(foregroundGroup(node), andOrString({ ...node, background: false }), isLoneSimpleCommand(node));
      this.env.lastExitCode = 0;
      return;
    }
    if (node.background) {
      yield* this.runAsJob({ ...node, background: false });
      return;
    }
    // `set -e` is suppressed for every stage EXCEPT the last in an
    // and-or chain (bash semantics: `cmd1 && cmd2` aborts on cmd2's
    // failure, never on cmd1's, because cmd1 is itself a guard).
    const hasRest = node.rest.length > 0;
    let finalExecuted = !hasRest;
    if (hasRest) this.errexitSuppress++;
    try {
      yield* this.visitPipeline(node.first);
      for (let i = 0; i < node.rest.length; i++) {
        const part = node.rest[i];
        const isLast = i === node.rest.length - 1;
        if (part.operator === '&&' && this.env.lastExitCode !== 0) continue;
        if (part.operator === '||' && this.env.lastExitCode === 0) continue;
        if (isLast) this.errexitSuppress--;
        yield* this.visitPipeline(part.pipeline);
        if (isLast) { this.errexitSuppress++; finalExecuted = true; }
      }
    } finally {
      if (hasRest) this.errexitSuppress--;
    }
    this.statusFromGuard = !finalExecuted;
  }

  private *runAsJob(node: AndOrList): Effects<void> {
    const jobEnv = this.env.createSubshell();
    const shellEnv = this.env;
    const endProcess = this.forkProcessState();
    this.env = jobEnv;
    let status = 0;
    try {
      yield* this.visitAndOrList(node);
      status = this.env.lastExitCode;
    } catch (e) {
      status = this.isolatedStatus(e, isLoneSimpleCommand(node));
    } finally {
      this.env = shellEnv;
      endProcess();
    }
    this.recordFinishedJob(status);
    this.env.lastExitCode = 0;
  }

  private recordFinishedJob(status: number): void {
    this.jobCounter++;
    const pid = String(Number(this.env.get('$')) + this.jobCounter);
    this.jobs.set(pid, status);
    this.env.recordBackgroundPid(pid);
  }

  private *runWait(args: string[]): Effects<void> {
    const { operands, letters, argumentOf } = builtinCall('wait', args);
    const variable = argumentOf('p');
    if (variable !== undefined) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*(\[.+\])?$/s.test(variable)) return this.refuseWait(`bash: wait: \`${variable}': not a valid identifier`, 1);
      this.env.unset(variable);
    }
    const keep = (pid: string | null): void => { if (variable !== undefined && pid !== null) this.env.set(variable, pid); };
    if (letters.has('n')) return yield* this.waitForFirst(operands, keep);
    if (operands.length === 0) return yield* this.waitForAll();
    let last: string | null = null;
    for (const word of operands) {
      const pid = this.awaitedProcess(word);
      last = pid;
      if (pid === null) {
        if (/^\d/.test(word)) return;
        continue;
      }
      if (yield* this.waitForProcess(pid)) return;
    }
    keep(last);
  }

  private refuseWait(message: string, status: number): void {
    this.emitError(message);
    this.env.lastExitCode = status;
  }

  private settleJobs(discard: boolean): void {
    if (this.interactive || this.inForkedShell()) return;
    for (const { pid, status } of this.io?.settleJobs?.(discard) ?? []) this.awaitedStatuses.set(String(pid), this.jobs.get(String(pid)) ?? status);
  }

  private awaitedProcess(word: string): string | null {
    if (word.startsWith('%')) {
      const pid = this.io?.jobProcess?.(word) ?? null;
      if (typeof pid === 'number') return String(pid);
      if (pid === 'ambiguous') this.emitError(`bash: wait: ${word.replace(/^%\??/, '')}: ambiguous job spec`);
      else this.emitError(`bash: wait: ${word}: no such job`);
      this.env.lastExitCode = 127;
      return null;
    }
    const pid = /^\d/.test(word) ? legalNumber(word) : null;
    if (pid !== null) return String(pid);
    this.refuseWait(`bash: wait: \`${word}': not a pid or valid job spec`, 1);
    return null;
  }

  private *waitForAll(): Effects<void> {
    if (yield* this.waitForJobs([])) return;
    yield* this.waitOutside([]);
  }

  private *waitForProcess(pid: string): Effects<boolean> {
    this.waitCutShort = false;
    if (!(yield* this.waitForJobs([pid]))) yield* this.waitOutside([pid]);
    if (!this.waitCutShort && !this.interactive) {
      if (this.env.lastExitCode !== 127) this.awaitedStatuses.set(pid, this.env.lastExitCode);
      this.io?.jobAwaited?.(Number(pid));
    }
    return this.waitCutShort;
  }

  private *waitOutside(operands: readonly string[]): Effects<void> {
    const result = normalizeResult(yield { argv: ['wait', ...operands] });
    this.showChildrenAwaited();
    this.emitResult(result, result.exitCode, { builtin: 'wait' });
    this.env.lastExitCode = result.exitCode;
    yield* this.receiveWhileWaiting();
  }

  private *waitForFirst(operands: readonly string[], keep: (pid: string | null) => void): Effects<void> {
    const jobs = this.io?.backgroundJobs?.() ?? [];
    const own = new Set([...this.jobs.keys(), ...this.externalChildren, ...(this.interactive ? jobs.map(({ pid }) => String(pid)) : [])]);
    let candidates = [...own];
    if (operands.length > 0) {
      candidates = [];
      for (const word of operands) {
        const pid = /^\d+$/.test(word) ? word : this.io?.jobProcess?.(word);
        if (pid !== null && pid !== undefined && own.has(String(pid))) candidates.push(String(pid));
        else this.emitError(`bash: wait: ${word}: no such job`);
      }
    }
    const endOf = (pid: string): number => jobs.find((job) => String(job.pid) === pid)?.completesAt ?? (this.jobs.has(pid) ? -Infinity : Infinity);
    const [first] = candidates.sort((a, b) => (endOf(a) < endOf(b) ? -1 : endOf(a) > endOf(b) ? 1 : 0));
    if (first === undefined) {
      this.env.lastExitCode = 127;
      return;
    }
    if (yield* this.waitForProcess(first)) return;
    this.externalChildren.delete(first);
    keep(first);
  }

  private *runWithJobProcesses(args: string[], node: SimpleCommand, plan: RedirectPlan): Effects<number | undefined> {
    const { options, operands } = builtinCall('jobs', args);
    if (options.slice(0, options.findIndex(({ letter }) => letter === 'x')).some(({ letter }) => 'lpn'.includes(letter))) {
      this.emitError("bash: jobs: no other options allowed with `-x'");
      this.env.lastExitCode = 1;
      return undefined;
    }
    const words = operands.map((word) => {
      const pid = word.startsWith('%') ? this.io?.jobProcess?.(word) : null;
      return typeof pid === 'number' ? String(pid) : word;
    });
    if (words.length === 0) {
      this.env.lastExitCode = 0;
      return undefined;
    }
    return yield* this.dispatchCommand(words, node, plan);
  }

  private waitCutShort = false;

  private *waitForJobs(operands: string[]): Effects<boolean> {
    this.waitedForeground = true;
    for (const pid of operands.length === 0 ? [...this.jobs.keys()] : operands.filter((operand) => this.jobs.has(operand))) {
      let killedWith = this.io?.awaitBackground?.(Number(pid));
      while (killedWith === 'interrupted') {
        this.showChildrenAwaited();
        if (yield* this.receiveWhileWaiting()) return true;
        killedWith = this.io?.awaitBackground?.(Number(pid));
      }
      if (killedWith !== undefined) this.jobs.set(pid, killedWith);
    }
    this.showChildrenAwaited();
    if (operands.length === 0) {
      this.awaitedStatuses.clear();
      this.jobs.clear();
      this.env.lastExitCode = 0;
      const elsewhere = this.externalChildren.size > 0 || this.io?.tracksJobs?.(operands) === true;
      this.externalChildren.clear();
      return !elsewhere;
    }
    if (!operands.some((operand) => this.jobs.has(operand) || this.awaitedStatuses.has(operand)) && this.io?.tracksJobs?.(operands) === true) return false;
    if (operands.every((operand) => this.externalChildren.has(operand))) return false;
    let status = 0;
    for (const operand of operands) {
      const known = this.jobs.get(operand) ?? this.awaitedStatuses.get(operand);
      if (known !== undefined) {
        status = known;
        this.jobs.delete(operand);
        this.awaitedStatuses.set(operand, status);
      } else if (/^\d+$/.test(operand)) {
        if (!this.dashDiagnostics) this.emitError(`bash: wait: pid ${operand} is not a child of this shell`);
        status = 127;
      } else {
        this.emitError(this.dashDiagnostics ? `bash: wait: No such job: ${operand}` : `bash: wait: \`${operand}': not a pid or valid job spec`);
        status = this.dashDiagnostics ? 2 : 127;
      }
    }
    this.env.lastExitCode = status;
    return true;
  }

  private *visitPipeline(node: Pipeline): Effects<void> {
    this.lastPipelineNegated = node.negated === true;
    if (node.negated) this.errexitSuppress++;
    const waitedBefore = this.waitedForeground;
    const inBackground = this.backgroundLastStage || this.pendingBackground;
    const outerStage = this.pipelineStage;
    if (node.commands.length > 1) this.pipelineStage = true;
    try {
      if (node.timed === undefined) yield* this.runPipelineStages(node);
      else yield* this.timePipeline(node, node.timed);
    } finally {
      if (node.negated) this.errexitSuppress--;
      this.pipelineStage = outerStage;
    }
    if (inBackground) this.waitedForeground = waitedBefore;
    this.showEndedJobs();
  }

  private *timePipeline(node: Pipeline, timedAs: TimedAs): Effects<void> {
    const startedAt = this.clockNow();
    try {
      yield* this.runPipelineStages(node);
    } finally {
      const processorMs = isEmptyPipeline(node) ? 0 : ASSUMED_PROCESSOR_MS;
      const report = timeReport(timeFormat(timedAs, this.env.get('TIMEFORMAT')), {
        realMs: this.clockNow() - startedAt, userMs: processorMs, sysMs: processorMs,
      });
      if (report !== null) {
        this.log.write(2, 'text' in report ? `${report.text}\n` : `${this.diagnosticPrefix()}TIMEFORMAT: \`${report.invalid}': invalid format character\n`, 'never');
      }
    }
  }

  private waitedForeground = false;

  private showEndedJobs(): void {
    if (!this.waitedForeground || !this.interactive || this.env.isSubshell()) return;
    this.waitedForeground = false;
    const notices = this.io?.endedJobNotices?.() ?? '';
    if (notices !== '') this.log.write(1, notices, 'never');
  }

  private clockNow(): number {
    return this.io?.wallClock?.().nowMs() ?? Date.now();
  }

  private *runPipelineStages(node: Pipeline): Effects<void> {
    if (node.commands.length === 0) {
      this.env.lastExitCode = node.negated ? 1 : 0;
      return;
    }
    if (node.commands.length === 1) {
      yield* this.visitCommand(node.commands[0]);
      if (!node.negated) this.env.setArray('PIPESTATUS', [String(this.env.lastExitCode)]);
      if (node.negated) {
        this.env.setArray('PIPESTATUS', [String(this.env.lastExitCode)]);
        this.env.lastExitCode = this.env.lastExitCode === 0 ? 1 : 0;
      }
      return;
    }

    const stageCodes: number[] = [];
    let pipeInput = '';
    const outer = this.log;
    const outerStdin = this.stdin;
    for (let i = 0; i < node.commands.length; i++) {
      const cmd = node.commands[i];
      const stage = new OutputLog();
      this.log = stage;
      if (i > 0) this.stdin = new StdinSource(pipeInput);

      // Every stage except the last is itself a guard — its failure
      // must NOT trigger errexit, only the final stage's (or, with
      // pipefail, the aggregate) does.
      const isLast = i === node.commands.length - 1;
      if (isLast && this.backgroundLastStage) {
        this.backgroundLastStage = false;
        this.pendingBackground = true;
      }
      if (!isLast) this.errexitSuppress++;
      const savedAway = this.awayFromTerminal;
      if (!isLast) this.awayFromTerminal = new Set([...savedAway, 1]);
      const shellEnv = this.env;
      const runsInSubshell = !(isLast && isShellOptionEnabled(shellEnv, 'lastpipe'));
      if (runsInSubshell) this.env = shellEnv.createSubshell();
      const endProcess = runsInSubshell ? this.forkProcessState(this.pendingBackground) : undefined;
      let stageStatus = 0;
      const outerFeeding = this.stageFeedingAnother;
      this.stageFeedingAnother = isLast ? null : cmd;
      try {
        yield* this.visitCommand(cmd);
        stageStatus = this.env.lastExitCode;
      } catch (e) {
        stageStatus = e instanceof ReturnSignal ? e.exitCode : this.isolatedStatus(e, cmd.type === 'SimpleCommand');
      } finally {
        this.stageFeedingAnother = outerFeeding;
        const stageBackground = this.env.get('!') ?? '';
        this.env = shellEnv;
        if (runsInSubshell && stageBackground !== '' && stageBackground !== shellEnv.get('!')) shellEnv.recordBackgroundPid(stageBackground);
        this.awayFromTerminal = savedAway;
        if (!isLast) this.errexitSuppress--;
        endProcess?.();
        if (!isLast) this.settleBackground(stage);
        for (const pid of this.childrenWritingTo(stage)) this.backgroundLogs.set(pid, outer);
        this.log = outer;
        this.stdin = outerStdin;
      }
      this.env.lastExitCode = stageStatus;
      stageCodes.push(stageStatus);
      this.forward(stage, outer, isLast);
      pipeInput = stage.stream(1);
    }
    this.env.setArray('PIPESTATUS', stageCodes.map(String));
    if (this.isPipefail()) {
      const nonZero = stageCodes.filter(c => c !== 0);
      this.env.lastExitCode = nonZero.length > 0 ? nonZero[nonZero.length - 1] : 0;
    }
    if (node.negated) this.env.lastExitCode = this.env.lastExitCode === 0 ? 1 : 0;
  }

  private *visitCommand(node: Command): Effects<void> {
    if ((node.type === 'DoubleBracket' || node.type === 'ArithmeticCommand') && node.position !== undefined) this.currentLine = node.position.line;
    switch (node.type) {
      case 'SimpleCommand': yield* this.visitSimpleCommand(node); break;
      case 'IfClause': yield* this.withRedirections(node.redirections, () => this.visitIf(node)); break;
      case 'ForClause': yield* this.withRedirections(node.redirections, () => this.visitFor(node)); break;
      case 'WhileClause': yield* this.withRedirections(node.redirections, () => this.visitWhile(node)); break;
      case 'UntilClause': yield* this.withRedirections(node.redirections, () => this.visitUntil(node)); break;
      case 'CaseClause': yield* this.withRedirections(node.redirections, () => this.visitCase(node)); break;
      case 'FunctionDef': this.visitFunctionDef(node); break;
      case 'BraceGroup': yield* this.withRedirections(node.redirections, () => this.visitBraceGroup(node)); break;
      case 'Subshell': yield* this.withRedirections(node.redirections, () => this.visitSubshell(node)); break;
      case 'DoubleBracket': yield* this.withRedirections(node.redirections, () => this.visitDoubleBracket(node)); break;
      case 'ArithmeticCommand': yield* this.withRedirections(node.redirections, () => this.visitArithmeticCommand(node)); break;
      case 'CStyleForClause': yield* this.withRedirections(node.redirections, () => this.visitCStyleFor(node)); break;
    }
  }

  // ─── Simple Command ───────────────────────────────────────────

  private *visitSimpleCommand(node: SimpleCommand): Effects<void> {
    const alias = this.aliasSubstitution(node);
    if (alias === null) {
      yield* this.visitPlainCommand(node);
      return;
    }
    const outer = this.aliasesInFlight;
    this.aliasesInFlight = alias.names;
    try {
      const unit = alias.body.commands.at(0);
      const alone = unit !== undefined && alias.body.commands.length === 1 && unit.rest.length === 0 && unit.background !== true
        && unit.first.commands.length === 1 && isPlainPipeline(unit.first) ? unit.first.commands[0] : null;
      if (alone?.type === 'SimpleCommand') yield* this.visitSimpleCommand(alone);
      else yield* this.visitCommandList(alias.body);
    } finally {
      this.aliasesInFlight = outer;
    }
  }

  private *visitPlainCommand(node: SimpleCommand): Effects<void> {
    const outerLastArgument = this.lastArgument;
    this.lastArgument = undefined;
    try {
      yield* this.runSimpleCommand(node);
    } finally {
      const lastArgument = this.lastArgument;
      this.lastArgument = outerLastArgument;
      if (lastArgument !== undefined) this.bindLastArgument(lastArgument);
    }
  }

  private lastArgument: string | undefined = undefined;

  private bindLastArgument(value: string): void {
    if (this.dashDiagnostics) return;
    this.env.set('_', value);
    this.env.unexport('_');
  }

  private procSubCounter = 63;
  private openedPipes: Array<() => void> = [];
  private pendingOutSubs: Array<{ command: string; path: string }> = [];

  private *materializeProcSubs(node: SimpleCommand): Effects<SimpleCommand> {
    const hasProcSub = (w: Word): boolean =>
      w.type === 'ProcessSubstitution'
      || (w.type === 'CompoundWord' && w.parts.some(hasProcSub));
    if (!node.words.some(hasProcSub)
        && !node.redirections.some(r => hasProcSub(r.target))) {
      return node;
    }
    const words: Word[] = [];
    for (const word of node.words) words.push(yield* this.materializeWord(word));
    const redirections: Redirection[] = [];
    for (const redirection of node.redirections) redirections.push({ ...redirection, target: yield* this.materializeWord(redirection.target) });
    return { ...node, words, redirections };
  }

  private *materializeWord(word: Word): Effects<Word> {
    if (word.type === 'ProcessSubstitution') {
      const path = this.openProcSub(word.direction === 'in' ? yield* this.subcommandG(word.command) : '');
      if (word.direction !== 'in') this.pendingOutSubs.push({ command: word.command, path });
      return { type: 'LiteralWord', value: path, position: word.position };
    }
    if (word.type === 'CompoundWord') {
      const parts: Word[] = [];
      for (const part of word.parts) parts.push(yield* this.materializeWord(part));
      return { ...word, parts } as Word;
    }
    return word;
  }

  private openProcSub(content: string): string {
    const fd = this.procSubCounter--;
    if (this.procSubCounter < 20) this.procSubCounter = 63;
    const close = this.io?.openPipe?.(fd, content) ?? null;
    if (close !== null) this.openedPipes.push(close);
    else this.io?.writeFile(`/dev/fd/${fd}`, content, false);
    return `/dev/fd/${fd}`;
  }

  private closePipes(): void {
    for (const close of this.openedPipes.splice(0).reverse()) close();
    this.procSubCounter = 63;
  }

  private childEnvironment(): Record<string, string> {
    const env = this.env.getExported();
    if (this.dashDiagnostics) return inDashTableOrder(env);
    return withParentShellOptions(env, this.env.get('SHELLOPTS'));
  }

  private externalEnvironment(
    name: string, environment: Record<string, string>,
    how: { readonly dropsShellLevel: boolean; readonly namesCommand: boolean; readonly searchPath?: string },
  ): Record<string, string> {
    if (this.dashDiagnostics) return environment;
    const path = this.commandPath(name, how.searchPath);
    if (path === null) return environment;
    if (how.dropsShellLevel) environment.SHLVL = String(shellLevel(this.env.get('SHLVL'), -1).level);
    if (how.namesCommand) environment._ = path;
    return environment;
  }

  private commandPath(name: string, searchPath = this.env.get('PATH')): string | null {
    if (this.dashDiagnostics && searchPath === undefined && !name.includes('/')) return null;
    if (name.includes('/') || searchPath === undefined || searchPath === '') return name;
    return this.io?.executablePath?.(name, searchPath) ?? null;
  }

  private refusesUnreachable(name: string): boolean {
    if (name.includes('/') || isShellBuiltinName(name) || this.io?.executablePath === undefined) return false;
    const searchPath = this.env.get('PATH') ?? '';
    if (this.io.executablePath(name, searchPath === '' ? '.' : searchPath) !== null) return false;
    if (searchPath !== '' && this.io.executablePath(name, BASH_DEFAULT_PATH) === null) return false;
    this.emitError(`bash: ${name}: ${searchPath === '' && !this.dashDiagnostics ? 'No such file or directory' : 'command not found'}`);
    this.env.lastExitCode = 127;
    return true;
  }

  private relativelyFound(name: string): string | null {
    if (name.includes('/') || isShellBuiltinName(name)) return null;
    const searchPath = this.env.get('PATH') ?? '';
    const path = this.io?.executablePath?.(name, searchPath === '' ? '.' : searchPath) ?? null;
    return path === null || path.startsWith('/') ? null : path;
  }

  private programTail(program: Program, fromString: boolean): InPlaceTail | null {
    if (program.resume !== undefined) return null;
    if (this.asyncJob) return soleCommandTail(program.body);
    return fromString ? lastUnitTail(program.body, true) : null;
  }

  private takesShellPlace(node: SimpleCommand): boolean {
    const tail = this.inPlaceTail;
    if (tail === null || tail.command !== node) return false;
    return tail.unconditional || (node.redirections.length === 0 && !this.env.listTraps().some(([signal]) => !TRAPS_KEEPING_EXEC_IN_PLACE.has(signal)));
  }

  private *flushOutSubs(): Effects<void> {
    if (this.pendingOutSubs.length === 0) return;
    const pending = this.pendingOutSubs.splice(0);
    for (const sub of pending) {
      this.log.write(1, yield* this.subcommandG(`${sub.command} < ${sub.path}`));
    }
  }

  private *temporaryValues(prefixes: readonly Assignment[]): Effects<ReadonlyMap<string, string> | null> {
    const names = new Set<string>();
    const undo: Array<() => void> = [];
    try {
      for (const assign of prefixes) {
        const lends = assign.arrayElements === undefined && assign.subscript === undefined && !this.env.isReadonly(assign.name);
        if (lends) undo.push(this.env.lend(assign.name, this.env.get(assign.name), this.env.isExported(assign.name)));
        if ((yield* this.applyCommandAssignments([assign], null, true)) === 'failed') return null;
        if (!lends) continue;
        names.add(assign.name);
        if (!this.dashDiagnostics) this.env.export(assign.name);
      }
      return new Map([...names].map((name) => [name, this.env.get(name) ?? '']));
    } finally {
      for (const restore of undo.reverse()) restore();
    }
  }

  private keepsItsAssignments(name: string): boolean {
    if (!this.dashDiagnostics) return name === 'exit';
    return !this.functions.has(name) && dashBuiltinKind(name) === 'special';
  }

  private *applyCommandAssignments(
    assignments: readonly Assignment[],
    declaration: DeclarationCommand | null,
    runsCommand: boolean,
    words: readonly Word[] = [],
  ): Effects<'applied' | 'refused' | 'failed'> {
    const flags = declaration === null ? null : parseDeclarationFlags(words.slice(1).map(literalText), declaration);
    const scope = flags?.global === true ? this.env.globalScope() : this.env;
    let refused = false;
    for (const assign of assignments) {
      try {
        if (declaration !== null && flags !== null) {
          const inFunction = this.env.getParent() !== null;
          const local = declaration === 'local' || ((declaration === 'declare' || declaration === 'typeset') && inFunction && !flags.global);
          if (declaration === 'local' && !inFunction) throw new Error('bash: local: can only be used in a function');
          const attributes = { ...flags.set, ...flags.clear };
          delete attributes.readonly;
          const kind = flags.kind ?? (assign.arrayElements !== undefined && assign.subscript !== undefined ? 'associative' : undefined);
          scope.declare(assign.name, kind, attributes, local);
          if (flags.nameref && assign.value) {
            const refTarget = yield* this.expandWordG(assign.value);
            if (refTarget) {
              scope.declareNameref(assign.name, refTarget);
              continue;
            }
          }
        }
        yield* this.applyAssignment(assign, declaration !== null, scope);
        if (flags?.set.readonly) scope.declare(assign.name, undefined, { readonly: true }, false);
      } catch (e) {
        if (this.dashDiagnostics && isReadonlyFailure(e)) throw e;
        if (isReadonlyFailure(e) && (declaration !== null || runsCommand)) {
          const named = declaration === 'declare' || declaration === 'typeset' || declaration === 'local';
          this.emitError(named ? e.message.replace(/^bash: /, `bash: ${declaration}: `) : e.message);
          refused = true;
          continue;
        }
        if (e instanceof BashRuntimeError || e instanceof ArithmeticError || this.isLineAbort(e)) throw e;
        if (e instanceof Error) this.emitError(e.message);
        this.env.lastExitCode = 1;
        return 'failed';
      }
    }
    return refused ? 'refused' : 'applied';
  }

  private *runSimpleCommand(rawNode: SimpleCommand): Effects<void> {
    const outer = this.openedPipes;
    const outerCounter = this.procSubCounter;
    this.openedPipes = [];
    try {
      yield* this.runOpenedSimpleCommand(rawNode);
    } finally {
      if (literalHeadName(rawNode) !== 'exec') {
        this.closePipes();
        this.procSubCounter = outerCounter;
      }
      this.openedPipes = outer;
    }
  }

  private *runOpenedSimpleCommand(rawNode: SimpleCommand): Effects<void> {
    this.settleExecRedirect();
    if (rawNode.position !== undefined) this.currentLine = rawNode.position.line;
    yield* this.fireSignalTrap('DEBUG');
    const bareExec = rawNode.words.length === 1 && literalHeadName(rawNode) === 'exec';
    const node = bareExec ? rawNode : yield* this.materializeProcSubs(rawNode);
    this.lastSubstitutionStatus = null;
    if (!this.interactive && isShellOptionEnabled(this.env, 'noexec')) return;

    // Declaration commands (`local`, `declare`, `typeset`, `readonly`,
    // `export`) confine `name=value` arguments to the local scope. We
    // compute the head word once (cheap literal check) and have
    // `applyAssignment` skip the parent-walk by declaring each name
    // local first.
    const named = declarationCommand(literalHeadName(node));
    const declaration = this.dashDiagnostics && named !== null && dashBuiltinKind(named) === undefined ? null : named;
    const prefixes = declaration === null ? node.assignments : node.assignments.filter((assign) => assign.operand !== true);
    const operands = declaration === null ? [] : node.assignments.filter((assign) => assign.operand === true);
    const absorbedDecl = operands.length > 0;
    const assignmentsFirst = node.words.length === 0 || declaration !== null;

    let refused = false;
    if (this.dashDiagnostics && absorbedDecl) {
      const literals = node.words.filter((word) => word.type === 'LiteralWord').map(literalText);
      if (yield* this.answeredByDash([...literals, ...operands.map((assign) => `${assign.name}=`)], true)) return;
    }
    if (assignmentsFirst) {
      const outcome = yield* this.applyCommandAssignments(declaration === null ? prefixes : operands, declaration, node.words.length > 0, node.words);
      if (outcome === 'failed') {
        if (node.words.length === 0) throw new ExitSignal(1);
        return;
      }
      refused = outcome === 'refused';
      if (absorbedDecl && declaration !== null && parseDeclarationFlags(node.words.slice(1).map(literalText), declaration).names.length === 0) {
        const dropped = yield* this.temporaryValues(prefixes);
        if (dropped !== null && this.dashDiagnostics) for (const [name, value] of dropped) this.env.set(name, value);
        yield* this.traceCommand(yield* this.expandWordsG(node.words), node, declaration);
        this.env.lastExitCode = refused ? 1 : 0;
        return;
      }
      if (node.words.length === 0) {
        this.lastArgument = '';
        if (this.dashDiagnostics) yield* this.traceCommand([], node, null);
        yield* this.runBareRedirections(node.redirections);
        return;
      }
    }

    const typed = yield* this.expandWordsG(node.words);
    const args = typed[1] === 'exec' && (typed[0] === 'command' || typed[0] === 'builtin') ? typed.slice(1) : typed;
    if (args.length === 0) {
      this.lastArgument = '';
      if (!assignmentsFirst) yield* this.applyCommandAssignments(prefixes, null, true);
      yield* this.runBareRedirections(node.redirections);
      return;
    }
    const cmdName = args[0];
    this.lastArgument = args[args.length - 1];
    const temporaries = yield* this.temporaryValues(prefixes);
    if (temporaries === null) return;
    yield* this.traceCommand(typed, node, declaration);
    const kept = this.keepsItsAssignments(cmdName);
    if (kept) for (const [name, value] of temporaries) this.env.set(name, value);

    // `exec >> file 2>> errfile` (no command, only redirections) rewires
    // the shell's own stdout/stderr for the rest of the script.
    // `exec cmd …` (a real command follows) is unrelated, not handled here.
    if (cmdName === 'exec' && typed[0] !== 'builtin' && node.redirections.length > 0 && withoutOperands(internalGetopt(args.slice(1), EXEC_OPTIONS))) {
      yield* this.applyExecRedirections(node.redirections);
      return;
    }

    const plan = yield* this.openRedirections(node.redirections);
    if (plan.failed) {
      this.closeUnheldDescriptions();
      this.redirectionRefused();
      return;
    }
    const received = !this.dashDiagnostics && this.functions.has(cmdName);
    const lent = kept || received ? [] : [...temporaries].map(([name, value]) => this.env.lend(name, value, true, declaration === null));
    let backgroundedPid: number | undefined;
    try {
      backgroundedPid = yield* this.runWithPlan(plan, cmdName, () => this.dispatchCommand(args, node, plan, received ? temporaries : undefined));
    } finally {
      for (const restore of lent.reverse()) restore(declaration !== null);
    }
    if (this.killedWriter !== null) {
      this.reportKilledChild(this.killedWriter, node);
      this.killedWriter = null;
    }
    if (refused) this.env.lastExitCode = 1;
    if (backgroundedPid !== undefined) {
      this.io?.labelBackgroundJob?.(backgroundedPid, this.pipelineLabel ?? commandString(node));
      this.bindBackgroundStreams(plan, backgroundedPid);
      this.announceBackground(backgroundedPid);
    }

    yield* this.flushOutSubs();

    // ERR honours the same guarded-context gate as `set -e`.
    if (this.errexitSuppress === 0 && this.env.lastExitCode !== 0) {
      yield* this.fireSignalTrap('ERR');
    }
  }

  private *runBareRedirections(redirections: Redirection[]): Effects<void> {
    if (redirections.length > 0 && this.io) {
      const plan = yield* this.openRedirections(redirections);
      this.closeUnheldDescriptions();
      if (plan.failed) {
        this.redirectionRefused();
        return;
      }
    }
    this.env.lastExitCode = this.lastSubstitutionStatus ?? 0;
  }

  private *dispatchCommand(args: string[], node: SimpleCommand, plan: RedirectPlan, temporaries?: ReadonlyMap<string, string>): Effects<number | undefined> {
    const cmdName = args[0];
    const previousBuiltin = this.memory.lastBuiltin;
    this.memory.lastBuiltin = isShellBuiltinName(cmdName) ? cmdName : null;

    if (this.dashDiagnostics && (yield* this.answeredByDash(args, true))) return undefined;

    const fn = this.functions.get(cmdName);
    if (fn) {
      yield* this.callFunction(fn, args.slice(1), cmdName, temporaries);
      return undefined;
    }
    if (this.refusesOptions(cmdName, args.slice(1))) return undefined;

    const builtin = this.env.isBuiltinDisabled(cmdName) ? null : cmdName;
    if (builtin === 'eval') {
      yield* this.evaluateWords(args.slice(1));
      return undefined;
    }

    if ((builtin === 'source' && !this.dashDiagnostics) || builtin === '.') {
      yield* this.sourceWords(builtin, args.slice(1));
      return undefined;
    }

    if (builtin === 'command') {
      yield* this.runCommandWord(args.slice(1), (this.pendingBackground || this.takesShellPlace(node)) && !this.pipelineStage);
    } else if (builtin === 'exec') {
      yield* this.replaceShellWith(args.slice(1));
    } else if (builtin === 'wait' && !this.dashDiagnostics) {
      yield* this.runWait(args.slice(1));
    } else if (builtin === 'wait' && (yield* this.waitForJobs(args.slice(1)))) {
      return undefined;
    } else if (builtin === 'jobs' && !this.dashDiagnostics && builtinCall('jobs', args.slice(1)).letters.has('x')) {
      return yield* this.runWithJobProcesses(args.slice(1), node, plan);
    } else if (builtin === 'builtin') {
      yield* this.runBuiltinWord(args.slice(1));
    } else if (builtin === 'hash') {
      this.runHash(args.slice(1));
    } else if (cmdName === 'kill' && (yield* this.signalSelf(args.slice(1)))) {
      return undefined;
    } else if (HELD_OUTSIDE_THE_TABLE.has(cmdName) && !this.dashDiagnostics && !this.env.isBuiltinDisabled(cmdName)) {
      yield* this.runHeldBuiltin(cmdName, args.slice(1));
    } else if (cmdName === 'fc' && this.builtinActive('fc')) {
      yield* this.runFixCommand(args.slice(1));
    } else if (this.leavesShell(cmdName)) {
      yield* this.leaveWith(cmdName, args.slice(1), previousBuiltin);
    } else if (this.builtinActive(cmdName)) {
      const aliasesBefore = cmdName === 'alias' ? new Map(this.aliases.list().map((alias) => [alias.name, alias.value])) : null;
      this.lastLineOriented = false;
      yield* this.runBuiltin(cmdName, args.slice(1));
      if (aliasesBefore !== null) {
        for (const alias of this.aliases.list()) {
          if (aliasesBefore.get(alias.name) !== alias.value) this.aliasDefinedOnLine.set(alias.name, this.currentLine);
        }
      }
    } else if (this.env.isRestricted() && cmdName.includes('/')) {
      return this.refuseRestricted(restrictedCommandName(cmdName));
    } else {
      const own = commandName(cmdName) === 'cat' ? this.copiesOfItself(args, plan) : null;
      if (own !== null && own.remaining === null) {
        this.emitResult({ output: '', stderr: own.refusal }, 1);
        this.env.lastExitCode = 1;
        return undefined;
      }
      if (this.env.isBuiltinDisabled(cmdName) && this.commandPath(cmdName) === null) {
        this.emitError(`bash: ${cmdName}: command not found`);
        this.env.lastExitCode = 127;
        return undefined;
      }
      if (this.refusesUnreachable(cmdName)) return undefined;
      const hashed = this.relativelyFound(cmdName) ?? this.locateHashed(cmdName, node);
      if (hashed === null) return undefined;
      const words = own?.remaining ?? (hashed === cmdName ? args : [hashed, ...args.slice(1)]);
      const background = this.pendingBackground || undefined;
      const ignoresInput = this.io?.ignoresStdin?.(words) === true;
      const needs = this.io?.inputNeeds?.(words) ?? EVERYTHING;
      const waited = ignoresInput || background === true ? 'satisfied' : yield* this.awaitInput(this.stdin, needs);
      const stdinText = ignoresInput ? undefined : this.stdin?.readRest();
      const fullArgs = stdinText ? [...words, stdinText] : words;
      this.pendingBackground = false;
      const envSnapshot = this.externalEnvironment(cmdName, this.childEnvironment(), {
        dropsShellLevel: (background === true || this.takesShellPlace(node)) && !this.pipelineStage, namesCommand: true,
      });
      // Stdout specifically (not a `2>`-only redirect, which leaves fd 1
      // attached to the terminal) is what real isatty(STDOUT_FILENO) sees.
      const outputPiped = plan.stdoutRedirected || this.awayFromTerminal.has(1);
      if (background === true) this.io?.redirectNextBackgroundJob?.({ stdout: this.fileBehind(plan, 1), stderr: this.fileBehind(plan, 2) });
      if (cmdName === 'jobs') this.settleJobs(this.commandSource === 'command');
      if (cmdName === 'type') {
        this.io?.presentShell?.({ isDisabled: (name) => this.env.isBuiltinDisabled(name), hashedPath: (name) => this.memory.hashed.under(this.env).use(name) });
      }
      if (cmdName === 'test' || cmdName === '[') this.io?.tellTestFacts?.(this.testFacts(args));
      let result = normalizeResult(yield {
        argv: fullArgs, env: envSnapshot, background, outputPiped,
        stdin: stdinText,
      });
      const excessPid = this.io?.takeFileSizeExcess?.() ?? null;
      if (excessPid !== null && this.lookupTrapInherited('XFSZ') !== '') {
        result = { ...result, stderr: '', interleaved: undefined, chunks: undefined, exitCode: 128 + signalNumber('XFSZ'), killedBy: { signal: 'XFSZ', pid: excessPid } };
      }
      if (cmdName === 'jobs') this.settleJobs(true);
      result = this.withUnreadableInput(result, args);
      if (waited === 'expired') result = { ...result, exitCode: needs.expiredStatus };
      if (this.dashDiagnostics && background !== true && dashBuiltinKind(cmdName) !== undefined) result = { ...result, ...dashChunks(dashWording(cmdName, args.slice(1), result)), interleaved: undefined };
      if (own !== null) result = { ...result, stderr: `${result.stderr ?? ''}${own.refusal}`, interleaved: undefined, chunks: undefined, exitCode: 1 };
      this.lastLineOriented = result.lineOriented;
      if (background !== true && !isShellBuiltinName(cmdName)) this.waitedForeground = true;
      if (cmdName === 'wait') this.showChildrenAwaited();
      result = this.launchFailureOf(result, cmdName);
      this.emitResult(result, result.exitCode, { builtin: isShellBuiltinName(cmdName) ? cmdName : undefined, childShell: isShellProgram(cmdName) });
      this.env.lastExitCode = result.exitCode;
      if (result.killedBy !== undefined) this.reportKilledChild(result.killedBy, node);
      if (waited === 'interrupted') throw new InterruptSignal(INTERRUPTED_EXIT_CODE);
      if (cmdName === 'wait') yield* this.receiveWhileWaiting();
      if (result.backgroundPid !== undefined) {
        this.env.recordBackgroundPid(String(result.backgroundPid));
        this.externalChildren.add(String(result.backgroundPid));
        this.launchedInto(result.backgroundPid);
        if (!isShellProgram(cmdName)) this.backgroundLines.set(result.backgroundPid, this.currentLine);
        return result.backgroundPid;
      }
    }
    return undefined;
  }

  private refusesOptions(name: string, args: readonly string[]): boolean {
    if (this.dashDiagnostics || !isShellBuiltinName(name) || this.env.isBuiltinDisabled(name)) return false;
    if (name === 'caller' && args[0] !== '--help' && this.callFrames.length === 0) return false;
    if (name === 'bind' && !this.interactive) this.emitError('bash: bind: warning: line editing not enabled');
    const refusal = this.withoutJobControl(name, args)
      ? { output: '', stderr: `bash: ${name}: no job control\n`, exitCode: 1 }
      : name === 'local' && args[0] !== '--help' && this.callFrames.length === 0
        ? { output: '', stderr: 'bash: local: can only be used in a function\n', exitCode: 1 }
        : builtinOptionFailure(name, args);
    if (refusal === null) return false;
    this.emitResult(refusal, refusal.exitCode, { builtin: name });
    this.env.lastExitCode = refusal.exitCode;
    return true;
  }

  private withoutJobControl(name: string, args: readonly string[]): boolean {
    return (name === 'fg' || name === 'bg') && args[0] !== '--help' && !this.interactive && !isShellOptionEnabled(this.env, 'monitor');
  }

  private *evaluateWords(words: readonly string[]): Effects<void> {
    const code = (words[0] === '--' && !this.dashDiagnostics ? words.slice(1) : words).join(' ');
    if (code === '' && !this.dashDiagnostics) {
      this.env.lastExitCode = 0;
      return;
    }
    yield* this.underDashCommand('eval', () => this.executeEvalG(this.dashDiagnostics ? code : `${code}\n`, false, this.currentLine + (code.match(/\n/g)?.length ?? 0), `${this.env.get('0')}: eval`));
  }

  private *sourceWords(name: string, words: readonly string[]): Effects<void> {
    const [path, ...rest] = words[0] === '--' && !this.dashDiagnostics ? words.slice(1) : words;
    if (path === undefined) {
      if (this.dashDiagnostics) { this.env.lastExitCode = 0; return; }
      const answer = usageFailure(name, 'filename argument required');
      this.emitResult(answer, answer.exitCode, { builtin: name });
      this.env.lastExitCode = answer.exitCode;
      return;
    }
    if (this.env.isRestricted() && path.includes('/')) {
      this.refuseRestricted(restrictedOperand(name, path));
      return;
    }
    yield* this.executeSource(path, rest, name);
  }

  private locateHashed(name: string, node: SimpleCommand): string | null {
    if (this.dashDiagnostics || name.includes('/') || isShellBuiltinName(name) || !isShellOptionEnabled(this.env, 'hashall')) return name;
    if (node.assignments.some((assignment) => assignment.name === 'PATH')) return name;
    const table = this.memory.hashed.under(this.env);
    const own = this.inForkedShell() || this.pipelineStage;
    const known = own ? table.pathOf(name) : table.use(name);
    if (known !== undefined) {
      const found = this.io?.stat?.(this.absolutePath(known));
      if (found === null) {
        const reason = this.io?.absenceOf?.(this.absolutePath(known)) ?? strerror('ENOENT');
        this.emitError(`bash: ${known}: ${reason}`);
        this.env.lastExitCode = reason === strerror('ENOENT') ? 127 : 126;
        return null;
      }
      return known === this.commandPath(name) ? name : known;
    }
    const path = this.commandPath(name);
    if (path !== null && path !== name && !own) table.remember(name, path, 1);
    return name;
  }

  private stageFeedingAnother: Command | null = null;

  private reportKilledChild(killed: { readonly signal: string; readonly pid: number }, node: SimpleCommand): void {
    const { signal, pid } = killed;
    if (signal === 'INT' || signal === 'PIPE' || node === this.stageFeedingAnother) return;
    const reason = signalDescription(signal);
    if (this.interactive || this.dashDiagnostics || signal === 'TERM' || this.lookupTrapInherited(signal) !== undefined) this.log.write(2, `${reason}\n`, 'never');
    else this.log.write(2, `${this.diagnosticPrefix()}${String(pid).padStart(5)} ${reason.padEnd(24)}${commandString(node)}\n`, 'never');
  }

  private absolutePath(path: string): string {
    return this.io!.resolvePath(path, this.env.get('PWD'));
  }

  private refuseRestricted(message: string): undefined {
    this.emitError(message);
    this.env.lastExitCode = 1;
    return undefined;
  }

  private dashCommandName: string | null = null;

  private *underDashCommand(name: string, run: () => Effects<void>): Effects<void> {
    const outer = this.dashCommandName;
    this.dashCommandName = this.dashDiagnostics ? name : null;
    try {
      yield* run();
    } catch (e) {
      this.locateFailure(e);
      throw e;
    } finally {
      this.dashCommandName = outer;
    }
  }

  private dashCommandPrefix(spoken: string): string {
    if (!this.dashDiagnostics || this.dashCommandName === null) return '';
    const [speaker] = spoken.replace(/^bash: /, '').split(':', 1);
    return dashBuiltinKind(speaker) === undefined ? `${this.dashCommandName}: ` : '';
  }

  private diagnosticPrefix(withLine = true): string {
    if (this.interactive) return `${this.interactiveShellName()}: `;
    const line = this.dashDiagnostics ? this.currentLine : `line ${this.currentLine}`;
    const source = this.diagnosticSource();
    return withLine ? `${source}: ${line}: ` : `${source}: `;
  }

  private interactiveShellName(): string {
    return spokenShellName(this.env.get('0') ?? 'bash');
  }

  private locateFailure(e: unknown): void {
    if (!(e instanceof Error) || this.failurePrefixes.has(e)) return;
    const command = this.dashCommandName === null ? '' : `${this.dashCommandName}: `;
    this.failurePrefixes.set(e, `${this.diagnosticPrefix()}${command}`);
  }

  private emitFailure(e: Error): void {
    const prefix = this.failurePrefixes.get(e);
    if (prefix === undefined) this.emitError(`bash: ${this.failureText(e)}`);
    else this.log.write(2, `${prefix}${this.failureText(e)}\n`, 'never');
  }

  private diagnosticSource(): string {
    const [frame] = this.dashDiagnostics ? [] : this.callFrames;
    if (frame === undefined) return this.env.get('0') ?? 'bash';
    return frame.source === '' ? 'environment' : frame.source;
  }

  private prefixDiagnostics(text: string, bare = false, builtin?: string, childShell = false): string {
    if (childShell) return withTrailingNewline(text);
    const spoken = this.dashDiagnostics ? dashDiagnostic(text, bare) : text;
    const prefix = `${this.diagnosticPrefix()}${this.dashCommandPrefix(spoken)}`;
    return withTrailingNewline(spoken).split(/(?<=\n)/).map((raw) => {
      const named = builtin !== undefined && raw.startsWith(`${builtin}: `) && !raw.startsWith(`${builtin}: usage: `);
      const line = named ? `bash: ${raw}` : raw;
      if (line.startsWith('bash: ') && !/^bash: line \d+: /.test(line)) return (BAD_INTERPRETER.test(line) ? this.diagnosticPrefix(false) : prefix) + line.slice(6);
      return bare && /: (command not found|not found|Permission denied|No such file or directory|Is a directory|Not a directory|Too many levels of symbolic links)\n$/.test(line) ? prefix + line : line;
    }).join('');
  }

  private emitError(text: string): void {
    this.log.write(2, this.prefixDiagnostics(text), 'never');
  }

  private emitResult(
    result: { output: string; prompts?: string; stderr?: string; interleaved?: string; chunks?: ReadonlyArray<{ readonly fd: 1 | 2; readonly text: string; readonly at?: number }>; lineOriented?: boolean },
    exitCode: number,
    source: { builtin?: string; childShell?: boolean } = {},
  ): void {
    const newline: Newline = result.lineOriented === true ? 'always' : result.lineOriented === false ? 'never' : 'terminal';
    if (result.prompts !== undefined) this.log.write(2, result.prompts, 'never');
    if (result.stderr === undefined && (result.chunks === undefined || result.chunks.length === 0)) {
      this.log.write(1, result.output, newline, exitCode !== 0);
      return;
    }
    if (result.chunks !== undefined && result.chunks.length > 0) {
      for (const chunk of result.chunks) {
        this.log.write(chunk.fd, chunk.fd === 2 && this.dashDiagnostics && source.childShell !== true ? this.prefixDiagnostics(chunk.text) : chunk.text, 'never', false, false, chunk.at);
      }
      return;
    }
    if (result.interleaved !== undefined && result.interleaved !== '') {
      const remaining = result.stderr.split('\n').filter((line) => line !== '');
      for (const line of result.interleaved.split(/(?<=\n)/)) {
        const text = line.endsWith('\n') ? line.slice(0, -1) : line;
        const index = remaining.indexOf(text);
        if (index === 0 || (index > 0 && text !== '')) {
          remaining.splice(index, 1);
          this.log.write(2, this.prefixDiagnostics(line, false, source.builtin, source.childShell), 'never');
        } else if (remaining.length > 0 && text.endsWith(remaining[0]) && !result.output.split('\n').includes(text)) {
          const diagnostic = line.slice(text.length - remaining[0].length);
          remaining.shift();
          this.log.write(1, line.slice(0, line.length - diagnostic.length), 'never');
          this.log.write(2, this.prefixDiagnostics(diagnostic, false, source.builtin, source.childShell), 'never');
        } else {
          this.log.write(1, line, newline);
        }
      }
      return;
    }
    this.log.write(1, result.output, newline);
    this.log.write(2, this.prefixDiagnostics(result.stderr, false, source.builtin, source.childShell), 'never');
  }

  private *tracePrefix(): Effects<string> {
    const prompt = this.env.get('PS4') ?? '+ ';
    setShellOption(this.env, 'SHELLOPTS', 'xtrace', false);
    let prefix: string;
    try {
      prefix = this.dashDiagnostics
        ? yield* this.withSubstitutions((run) => expandText(prompt, this.env, run, this.homeFor()))
        : yield* this.withSubstitutions((run) => expandPrompt(prompt, this.env, run, this.homeFor()));
    } finally {
      setShellOption(this.env, 'SHELLOPTS', 'xtrace', true);
    }
    const [first = ''] = prefix;
    return first.repeat(this.dashDiagnostics ? 0 : this.substitutionDepth + this.evaluationDepth) + prefix;
  }

  private get tracing(): boolean {
    return isShellOptionEnabled(this.env, 'xtrace');
  }

  private *trace(text: () => string): Effects<void> {
    if (!this.tracing) return;
    const prefix = yield* this.tracePrefix();
    this.log.write(2, `${prefix}${text()}\n`);
  }

  private *traceCommand(args: readonly string[], node: SimpleCommand, declaration: DeclarationCommand | null): Effects<void> {
    if (!this.tracing) return;
    const shown = this.dashDiagnostics ? (word: string): string => word : tracedWord;
    const before = this.dashAssignments.splice(0);
    const absorbed = declaration === null ? [] : node.assignments.filter((assign) => assign.operand === true);
    if (absorbed.length === 0) {
      yield* this.trace(() => [...before, ...args.map(shown)].join(' '));
      return;
    }
    const literal = node.words.length === args.length;
    const words = [
      ...args.map((arg, index) => ({ at: literal ? node.words[index].position?.offset ?? 0 : 0, text: shown(arg) })),
      ...absorbed.map((assign) => ({
        at: assign.position?.offset ?? 0,
        text: assign.arrayElements !== undefined ? assign.name : shown(this.declaredOperand(assign)),
      })),
    ].sort((left, right) => left.at - right.at);
    yield* this.trace(() => [...before, ...words.map((word) => word.text)].join(' '));
    if (this.dashDiagnostics || (declaration !== 'export' && declaration !== 'readonly')) return;
    for (const assign of absorbed) {
      const text = this.declaredValues.get(assign);
      if (assign.arrayElements === undefined && text !== undefined) yield* this.trace(() => tracedAssignment(assign, text));
    }
  }

  private readonly dashAssignments: string[] = [];
  private readonly declaredValues = new Map<Assignment, string>();

  private declaredOperand(assign: Assignment): string {
    return `${assignmentTarget(assign)}${assign.append ? '+=' : '='}${this.declaredValues.get(assign) ?? ''}`;
  }

  private *traceAssignment(assign: Assignment, value: string, declared: boolean): Effects<void> {
    if (!this.tracing) return;
    if (declared) this.declaredValues.set(assign, value);
    if (declared) return;
    if (this.dashDiagnostics) this.dashAssignments.push(`${assign.name}=${value}`);
    else yield* this.trace(() => tracedAssignment(assign, value));
  }

  private promptSource(): PromptSource | undefined {
    const io = this.io;
    if (io?.promptFacts === undefined || io.wallClock === undefined) return undefined;
    const wall = io.wallClock();
    const clock = { nowMs: () => wall.nowMs(), format: (pattern: string, epochMs: number) => wall.format(pattern, epochMs, this.env.getExported().TZ) };
    return { facts: () => io.promptFacts!(), clock };
  }

  private evaluationDepth = 0;

  private aliasesInFlight: ReadonlySet<string> = new Set();

  private aliasNamed(word: Word | undefined, inFlight: ReadonlySet<string>): ShellAlias | null {
    if (word?.type !== 'LiteralWord' || inFlight.has(word.value)) return null;
    const alias = this.aliases.get(word.value);
    return alias === undefined || this.aliasDefinedOnLine.get(word.value) === this.currentLine ? null : alias;
  }

  private aliasSubstitution(node: SimpleCommand): { readonly body: CommandList; readonly names: ReadonlySet<string> } | null {
    if (this.aliases.size === 0 || node.words.length === 0 || !isShellOptionEnabled(this.env, 'expand_aliases')) return null;
    if (node.position !== undefined) this.currentLine = node.position.line;
    const alias = this.aliasNamed(node.words[0], this.aliasesInFlight);
    if (alias === null) return null;
    const names = new Set(this.aliasesInFlight).add(alias.name);
    let text = alias.value;
    let following = node.words.slice(1);
    for (let last = alias; last.expandsNextWord;) {
      const next = this.aliasNamed(following[0], names);
      if (next === null) break;
      names.add(next.name);
      text += next.value;
      following = following.slice(1);
      last = next;
    }
    const { body, syntaxFailure } = parseScript(text, this.currentLine, 'always', this.dialect);
    if (syntaxFailure !== undefined) {
      this.reportSyntaxFailure(syntaxFailure, this.syntaxLabel());
      return { names, body: { type: 'CommandList', commands: [] } };
    }
    const lastUnit = body.commands.at(-1);
    const lastPipeline = lastUnit === undefined ? undefined : lastUnit.rest.at(-1)?.pipeline ?? lastUnit.first;
    const tail = lastPipeline?.commands.at(-1);
    if (lastPipeline === undefined) {
      return { names, body: { type: 'CommandList', commands: [{ type: 'AndOrList', first: { type: 'Pipeline', commands: [{ ...node, words: following }] }, rest: [] }] } };
    }
    if (tail?.type === 'SimpleCommand') {
      tail.words.push(...following);
      tail.redirections.push(...node.redirections);
    } else if (following.length > 0) {
      throw new BashRuntimeError(`syntax error near unexpected token \`${literalText(following[0])}'`);
    } else if (tail !== undefined && 'redirections' in tail) {
      tail.redirections = [...(tail.redirections ?? []), ...node.redirections];
    }
    const head = body.commands[0].first.commands[0];
    if (head.type === 'SimpleCommand') head.assignments.unshift(...node.assignments);
    return { names, body };
  }

  /**
   * Realise an Assignment node against the live environment. Handles
   * every Bash assignment form: scalar `VAR=val`, scalar append
   * `VAR+=val`, array literal `arr=(a b c)`, and array append
   * `arr+=(d e)`. The append variants concatenate strings / extend
   * arrays rather than replacing them.
   */
  private *applyAssignment(assign: Assignment, declared: boolean, scope: Environment = this.env): Effects<void> {
    const { name } = assign;
    if (assign.arrayElements !== undefined) {
      const elements = yield* this.expandWordsG(assign.arrayElements);
      yield* this.trace(() => tracedList(assign, declared ? elements : null));
      const explicit = elements.map((element) => /^\[([^\]]*)\]=(.*)$/s.exec(element));
      const associative = scope.isAssoc(name) || (elements.length > 0 && explicit.every((match) => match !== null) && !scope.getArray(name) && assign.subscript !== undefined);
      if (scope.isAssoc(name) || associative) {
        if (!scope.isAssoc(name)) scope.declareAssoc(name);
        if (!assign.append) scope.clearAssoc(name);
        for (const match of explicit) if (match !== null) scope.setAssocElement(name, match[1], match[2]);
        return;
      }
      if (!assign.append) scope.setArray(name, []);
      let next = scope.getArrayIndices(name).reduce((largest, index) => Math.max(largest, index + 1), 0);
      elements.forEach((element, position) => {
        const match = explicit[position];
        if (match !== null) {
          next = Number(evaluateArithmetic(match[1], this.env));
          scope.setArrayElement(name, next, match[2]);
        } else {
          scope.setArrayElement(name, next, element);
        }
        next++;
      });
      return;
    }
    const value = assign.value ? yield* this.expandWordG(assign.value) : '';
    yield* this.traceAssignment(assign, value, declared);
    if (assign.subscript !== undefined) {
      const subscript = yield* this.expandTextG(assign.subscript);
      if (scope.isAssoc(name)) {
        scope.setAssocElement(name, subscript, assign.append ? (scope.getAssocElement(name, subscript) ?? '') + value : value);
        return;
      }
      const index = Number(evaluateArithmetic(subscript, this.env));
      const previous = assign.append ? (scope.getArrayElement(name, index) ?? '') : '';
      scope.setArrayElement(name, index, previous + value);
      return;
    }
    if (assign.append) scope.appendScalar(name, value);
    else scope.set(name, value);
    if (isShellOptionEnabled(this.env, 'allexport')) scope.export(name);
  }

  /**
   * The `command` builtin: run an operand skipping function and alias
   * lookup, or — with `-v` / `-V` — describe how it would resolve.
   */
  private *runCommandWord(rest: string[], inPlace = false): Effects<void> {
    const call = builtinCall('command', rest);
    const defaultPath = call.letters.has('p');
    const mode = call.options.filter((option) => option.letter !== 'p').at(-1)?.letter ?? 'run';
    if (defaultPath && this.env.isRestricted()) {
      this.refuseRestricted(restrictedOperand('command', '-p'));
      return;
    }
    const target = call.operands;
    if (target.length === 0) { this.env.lastExitCode = 0; return; }
    const name = target[0];

    if (mode !== 'run') {
      let found = false;
      for (const word of target) {
        const description = yield* this.describeResolution(word, mode === 'V', defaultPath ? CONFSTR_CS_PATH : undefined);
        if (description !== null) {
          this.log.write(1, `${description}\n`);
          found = true;
        } else if (mode === 'V') this.emitError(`bash: command: ${word}: not found`);
      }
      this.env.lastExitCode = found ? 0 : 1;
      return;
    }

    if (this.dashDiagnostics && (yield* this.answeredByDash(target, false))) return;
    if (this.refusesOptions(name, target.slice(1))) return;
    if (yield* this.runHeldBuiltin(name, target.slice(1))) return;
    if (this.leavesShell(name)) {
      yield* this.leaveWith(name, target.slice(1), null);
      return;
    }
    // Execute, skipping function and alias resolution.
    if (this.builtinActive(name)) {
      yield* this.runBuiltin(name, target.slice(1));
      return;
    }
    if (this.env.isRestricted() && name.includes('/')) {
      this.refuseRestricted(restrictedCommandName(name));
      return;
    }
    if (!defaultPath && this.refusesUnreachable(name)) return;
    yield* this.runFile(target, this.externalEnvironment(name, this.childEnvironment(), {
      dropsShellLevel: inPlace, namesCommand: true, searchPath: defaultPath ? CONFSTR_CS_PATH : undefined,
    }));
  }

  private copiesOfItself(args: readonly string[], plan: RedirectPlan): { readonly remaining: string[] | null; readonly refusal: string } | null {
    const target = this.fileBehind(plan, 1);
    if (target === null || this.io?.stat?.(target)?.regular !== true || this.io.readFile(target) === '') return null;
    const operands = args.slice(1).filter((word) => word === '-' || !word.startsWith('-'));
    const inputs = operands.length === 0 ? ['-'] : operands;
    const own = inputs.filter((word) => (word === '-' ? plan.stdinPath === target : this.absolutePath(word) === target));
    if (own.length === 0) return null;
    return {
      remaining: own.length === inputs.length ? null : args.filter((word) => !own.includes(word)),
      refusal: own.map((word) => `cat: ${word}: input file is output file\n`).join(''),
    };
  }

  private withUnreadableInput(result: ExternalCommandResult, argv: readonly string[]): ExternalCommandResult {
    const reason = this.stdin?.failure;
    if (reason === undefined || this.io?.ignoresStdin?.(argv) === true) return result;
    const failure = unreadableInput(argv, reason, result);
    return failure === null ? result : { ...result, ...failure, chunks: undefined };
  }

  private launchFailureOf(result: ExternalCommandResult, program: string): ExternalCommandResult {
    if (result.stderr !== undefined || result.output === '' || (result.exitCode !== 126 && result.exitCode !== 127)) return result;
    const told = result.output.replace(/^(\/[^:]*): command not found/, '$1: No such file or directory');
    return {
      ...result, stderr: this.prefixDiagnostics(told, true, undefined, isShellProgram(program)), interleaved: undefined, chunks: undefined, output: '',
      exitCode: this.dashDiagnostics && UNREACHED_PROGRAM.test(result.output) ? 127 : result.exitCode,
    };
  }

  private *runFile(target: readonly string[], environment: Record<string, string>): Effects<number> {
    const ignoresInput = this.io?.ignoresStdin?.(target) === true;
    if (!ignoresInput && (yield* this.awaitInput(this.stdin, EVERYTHING)) === 'interrupted') throw new InterruptSignal(INTERRUPTED_EXIT_CODE);
    const stdinText = ignoresInput ? undefined : this.stdin?.readRest();
    const result = this.launchFailureOf(this.withUnreadableInput(normalizeResult(yield {
      argv: stdinText ? [...target, stdinText] : [...target], env: environment, stdin: stdinText,
    }), target), target[0]);
    this.emitResult(result, result.exitCode);
    this.env.lastExitCode = result.exitCode;
    return result.exitCode;
  }

  private *replaceShellWith(words: readonly string[]): Effects<void> {
    const parsed = this.dashDiagnostics ? dashExecOperands(words) : internalGetopt(words, EXEC_OPTIONS);
    if (parsed.kind !== 'options') {
      const answer = parsed.kind === 'help' ? helpOptionAnswer('exec') : usageFailure('exec', parsed.message);
      this.emitResult(answer, answer.exitCode, { builtin: 'exec' });
      this.env.lastExitCode = answer.exitCode;
      return;
    }
    const command = parsed.operands;
    if (command.length === 0) {
      this.env.lastExitCode = 0;
      return;
    }
    if (this.env.isRestricted()) {
      this.refuseRestricted(restrictedBuiltin('exec'));
      return;
    }
    const name = command[0];
    const found = name.includes('/') || this.io?.executablePath === undefined ? name : this.commandPath(name);
    if (found === null) {
      const directory = this.io?.stat?.(name)?.type === 'directory';
      this.emitError(directory ? `bash: exec: ${name}: cannot execute: Is a directory` : `bash: exec: ${name}: not found`);
      this.failedExec(directory ? 126 : 127);
      return;
    }
    const refusal = this.execveRefusal(fullPathname(found, this.env.get('PWD') ?? '/'), name.includes('/'));
    if (refusal !== null) {
      if (this.dashDiagnostics) this.emitError(`bash: exec: ${name}: ${refusal.status === 127 ? 'not found' : 'Permission denied'}`);
      else for (const line of refusal.lines) this.emitError(line);
      this.failedExec(refusal.status);
      return;
    }
    const cleanEnvironment = parsed.options.some((option) => option.letter === 'c');
    this.execImage = [...command];
    const argumentZero = argumentZeroOfExec(parsed.options, name);
    if (argumentZero !== null) this.io?.nameNextImage?.(argumentZero);
    const status = yield* this.runFile(command, cleanEnvironment ? {} : this.externalEnvironment(name, this.childEnvironment(), {
      dropsShellLevel: this.parenSubshellDepth === 0, namesCommand: false,
    }));
    this.env.clearTrap('EXIT');
    throw new ExitSignal(status);
  }

  private execveRefusal(path: string, named: boolean): { readonly lines: readonly string[]; readonly status: number } | null {
    const file = this.io?.stat?.(path);
    if (file === undefined || (file === null && !named)) return null;
    const absence = file === null ? this.io?.absenceOf?.(path) ?? strerror('ENOENT') : null;
    if (absence === strerror('ENOENT')) return { lines: [`bash: ${path}: ${absence}`], status: 127 };
    const reason = file === null ? absence : file.type === 'directory' ? 'Is a directory' : file.executable === false ? 'Permission denied' : null;
    if (reason === null) return null;
    return { lines: [`bash: ${path}: ${reason}`, `bash: exec: ${path}: cannot execute: ${reason}`], status: 126 };
  }

  private inSubshell(): boolean {
    return this.inForkedShell();
  }

  private leavesShell(name: string): boolean {
    return (name === 'exit' || name === 'logout' || name === 'return') && this.builtinActive(name);
  }

  private *leaveWith(name: string, words: readonly string[], previousBuiltin: string | null): Effects<void> {
    if (words[0] === '--help') {
      const answer = helpOptionAnswer(name);
      this.emitResult(answer, answer.exitCode, { builtin: name });
      this.env.lastExitCode = answer.exitCode;
      return;
    }
    if (name === 'return') {
      if (this.callFrames.length === 0 && this.sourceDepth === 0) {
        const status = this.statusAskedFor(name, words);
        if (this.dashDiagnostics) throw new ExitSignal(status);
        this.emitError("bash: return: can only `return' from a function or sourced script");
        this.env.lastExitCode = 2;
        return;
      }
      throw new ReturnSignal(this.statusAskedFor(name, words));
    }
    const terminal = this.readsTerminal && !this.inSubshell();
    const login = this.env.isLoginShell() && !this.inSubshell();
    if (name === 'exit' && terminal && this.memory.announcesExit) this.log.write(2, login ? 'logout\n' : 'exit\n');
    if (name === 'logout' && !login) {
      this.emitError("bash: logout: not login shell: use `exit'");
      this.env.lastExitCode = 1;
      return;
    }
    if (terminal && !EXITING_AT_ONCE.has(previousBuiltin ?? '') && this.jobsHoldShell()) return;
    const status = this.statusAskedFor(name, words);
    if (login) yield* this.runLogoutFile();
    throw new ExitSignal(status);
  }

  private statusAskedFor(name: string, words: readonly string[]): number {
    const inherited = name !== 'return' && this.exitTrapStatus !== null ? this.exitTrapStatus : this.env.lastExitCode;
    const { status, complaint } = requestedStatus(name, this.dashDiagnostics ? words.slice(0, 1) : words, inherited);
    if (complaint !== null) this.emitError(complaint);
    return status;
  }

  private jobsHoldShell(): boolean {
    const jobs = this.io?.shellJobs?.();
    if (jobs === undefined) return false;
    const checksRunning = isShellOptionEnabled(this.env, 'checkjobs');
    if (!jobs.stopped && !(checksRunning && jobs.running)) return false;
    this.log.write(2, jobs.stopped ? 'There are stopped jobs.\n' : 'There are running jobs.\n');
    if (checksRunning) this.log.write(1, withTrailingNewline(jobs.listing()));
    this.memory.lastBuiltin = 'exit';
    this.env.lastExitCode = 1;
    return true;
  }

  private *runLogoutFile(): Effects<void> {
    const path = `${this.env.get('HOME') ?? ''}/.bash_logout`;
    if (this.loggedOut || this.io?.stat?.(path)?.type !== 'file') return;
    this.loggedOut = true;
    yield* this.executeSource(path, [], '.');
  }

  private failedExec(status: number): void {
    if (this.inSubshell() || (!this.interactive && !isShellOptionEnabled(this.env, 'execfail'))) throw new ExitSignal(status);
    this.env.lastExitCode = status;
  }

  /**
   * Describe how `name` resolves for `command -v` (terse) / `-V`
   * (verbose). Builtins and functions are answered here; any other name
   * is probed against the external executor, which owns the command
   * registry and the VFS.
   */
  private *describeResolution(name: string, verbose: boolean, searchPath?: string): Effects<string | null> {
    const alias = isShellOptionEnabled(this.env, 'expand_aliases') ? this.aliases.get(name) : undefined;
    if (alias !== undefined) return verbose ? `${name} is aliased to \`${alias.value}'` : alias.format();
    if (SHELL_CATALOG.keyword(name) !== undefined) return verbose ? `${name} is a shell keyword` : name;
    if (this.builtinActive(name)) {
      return verbose ? `${name} is a shell builtin` : name;
    }
    const body = this.functions.get(name);
    if (body !== undefined) {
      return verbose ? `${name} is a function\n${functionDefinition(name, body, { posix: isShellOptionEnabled(this.env, 'posix') }).slice(0, -1)}` : name;
    }
    if (searchPath !== undefined && !name.includes('/')) {
      const path = this.commandPath(name, searchPath);
      return path === null ? null : verbose ? `${name} is ${path}` : path;
    }
    const hashed = this.memory.hashed.under(this.env).use(name);
    if (hashed !== undefined && this.aliases.get(name) === undefined) return verbose ? `${name} is hashed (${hashed})` : hashed;
    const probe = normalizeResult(yield { argv: ['command', verbose ? '-V' : '-v', name], env: this.childEnvironment() });
    const text = probe.output.trim();
    if (probe.exitCode === 0 && text) return text;
    return null;
  }

  /** Apply output redirections to captured output. */
  private bindBackgroundStreams(plan: RedirectPlan, pid: number): void {
    const [output, errors] = [plan.sinks.get(1), plan.sinks.get(2)];
    if (output?.kind === 'file') this.io?.bindBackgroundStdout?.(pid, output.path);
    if (errors?.kind === 'file') this.io?.bindBackgroundStderr?.(pid, errors.path, true);
    if (plan.stdinPath !== undefined) this.io?.holdBackgroundStdin?.(pid, plan.stdinPath);
  }

  // ─── Redirections ─────────────────────────────────────────────

  private *redirectionTarget(redirection: Redirection): Effects<string | null> {
    const word = yield* this.materializeWord(redirection.target);
    if (redirection.op === '<<' || redirection.op === '<<<' || this.dashDiagnostics) return yield* this.expandWordG(word);
    const fields = yield* this.expandWordsG([word]);
    return fields.length === 1 ? fields[0] : null;
  }

  private openingFailure(target: string, reason: string, creates: boolean): string {
    if (!this.dashDiagnostics) return `bash: ${target}: ${reason}`;
    const missing = reason === strerror('ENOENT') || reason === strerror('ENOTDIR');
    return `bash: cannot ${creates ? 'create' : 'open'} ${target}: ${missing ? (creates ? 'Directory nonexistent' : 'No such file') : reason}`;
  }

  private redirectionRefused(): void {
    this.env.lastExitCode = this.dashDiagnostics ? 2 : 1;
  }

  private freeDescriptor(plan: RedirectPlan): number {
    let descriptor = 10;
    while (this.fdInputs.has(descriptor) || this.fdOutputs.has(descriptor) || plan.sinks.has(descriptor) || plan.inputs.has(descriptor)) descriptor++;
    return descriptor;
  }

  private *connect(path: NetworkPath): Effects<ConnectionAttempt> {
    const network = this.io?.network;
    if (network === undefined) return { kind: 'refused', errno: 'ENETUNREACH' };
    let attempt: ConnectionAttempt | 'interrupted' | undefined;
    yield { argv: [], until: async () => { attempt = await network.connectPatiently(path, this.whenInterrupted); } };
    attempt ??= network.connect(path);
    if (attempt === 'interrupted') throw new InterruptSignal(INTERRUPTED_EXIT_CODE);
    if (attempt.kind === 'open') this.memory.connections.add(attempt.connection);
    return attempt;
  }

  private readonly whenInterrupted: WhenInterrupted = (handler) => this.interrupt?.whenRequested?.(handler) ?? (() => undefined);

  private complainThrough(errors: Sink | undefined, complain: () => void): void {
    if (errors === undefined || errors.kind === 'err') return complain();
    const outer = this.log;
    const complaint = new OutputLog();
    this.log = complaint;
    complain();
    this.log = outer;
    this.deliver({ sinks: new Map([[2, errors]]) }, complaint, undefined);
  }

  private reportUnconnected(target: string, attempt: Exclude<ConnectionAttempt, { kind: 'open' }>, errors: Sink | undefined): string {
    if (attempt.kind === 'unresolved') {
      this.complainThrough(errors, () => this.emitError(`bash: ${attempt.name}: ${attempt.reason}`));
      return `bash: ${target}: ${strerror('EINVAL')}`;
    }
    this.complainThrough(errors, () => this.log.write(2, `${this.diagnosticPrefix(false)}connect: ${strerror(attempt.errno)}\n`, 'never'));
    return `bash: ${target}: ${strerror(attempt.errno)}`;
  }

  private *awaitInput(source: StdinSource | null | undefined, needs: InputNeeds): Effects<WaitOutcome> {
    if (!(source instanceof ConnectionSource)) return 'satisfied';
    this.sendCaptured();
    const satisfied = (): boolean => source.finished || needs.enough(needs.byCharacter ? source.available() : source.buffered());
    const network = this.io?.network;
    if (network === undefined || satisfied()) return 'satisfied';
    let outcome: WaitOutcome = needs.limitMs === null ? 'satisfied' : 'expired';
    yield {
      argv: [],
      until: async () => {
        outcome = await network.waitForInput(source.connection, { satisfied, limitMs: needs.limitMs, whenInterrupted: this.whenInterrupted });
      },
    };
    return outcome;
  }

  private sendCaptured(): void {
    const leavesTheMachine = (sinks: ReadonlyMap<number, Sink>): boolean => [...sinks.values()].some((sink) => sink.kind === 'connection');
    if (this.openCaptures.some(({ plan }) => leavesTheMachine(plan.sinks)) || leavesTheMachine(this.fdOutputs)
      || (this.execRedirect !== null && leavesTheMachine(this.execRedirect.targets))) this.deliverCaptured();
  }

  private readonly descriptorsHeldAside: Array<ReadonlyArray<Sink | StdinSource | null | undefined>> = [];

  private holdAside(held: ReadonlyArray<Sink | StdinSource | null | undefined>): () => void {
    this.descriptorsHeldAside.push(held);
    return () => {
      this.descriptorsHeldAside.splice(this.descriptorsHeldAside.indexOf(held), 1);
      this.closeUnheldDescriptions();
    };
  }

  private closeUnheldDescriptions(): void {
    if (this.memory.connections.size === 0 && !this.memory.awaitsFileClosings) return;
    const held = new Set<object>();
    for (const holder of [
      ...this.fdOutputs.values(), ...this.fdInputs.values(), this.stdin, ...this.memory.outputs.values(),
      ...(this.execRedirect?.targets.values() ?? []), ...this.descriptorsHeldAside.flat(),
    ]) {
      if (holder instanceof ConnectionSource) held.add(holder.connection);
      else if (holder && 'kind' in holder && holder.kind === 'connection') held.add(holder.connection);
      else if (holder) held.add(holder);
    }
    this.memory.closeFilesExcept(held);
    for (const connection of [...this.memory.connections]) {
      if (held.has(connection)) continue;
      this.memory.connections.delete(connection);
      connection.close();
    }
  }

  private *openRedirections(
    redirections: Redirection[],
    standard: (stream: 1 | 2) => Sink = (stream) => ({ kind: stream === 1 ? 'out' : 'err' }),
    reachesNetwork = !this.dashDiagnostics,
  ): Effects<RedirectPlan> {
    const plan: RedirectPlan = { sinks: new Map(), inputs: new Map(), kept: new Set(), failed: false, stdoutRedirected: false };
    if (redirections.length === 0) return plan;
    const sinkOf = (fd: number): Sink | undefined => {
      const input = fd === 0 ? inputOf(0) : undefined;
      if (input instanceof ConnectionSource) return { kind: 'connection', connection: input.connection };
      const sink = plan.sinks.get(fd) ?? this.fdOutputs.get(fd) ?? (fd === 1 || fd === 2 ? standard(fd) : undefined);
      return sink?.kind === 'closed' ? undefined : sink;
    };
    const inputOf = (fd: number): StdinSource | null | undefined =>
      fd === 0 ? plan.stdin ?? this.stdin ?? new StdinSource('') : plan.inputs.has(fd) ? plan.inputs.get(fd) : this.fdInputs.get(fd);
    const bindInput = (fd: number, source: StdinSource | null): void => {
      if (fd === 0) plan.stdin = source ?? new StdinSource('', BAD_DESCRIPTOR);
      else plan.inputs.set(fd, source);
    };
    const readers: Array<{ readonly path: string; readonly source: StdinSource }> = [];
    const close = (fd: number): void => {
      bindInput(fd, null);
      if (fd !== 0) plan.sinks.set(fd, { kind: 'closed' });
    };
    const fail = (message: string): RedirectPlan => {
      this.complainThrough(plan.sinks.get(2), () => this.emitError(message));
      plan.failed = true;
      return plan;
    };
    for (const redir of redirections) {
      const written = wordSource(redir.target);
      const target = yield* this.redirectionTarget(redir);
      if (target === null) return fail(`bash: ${written}: ambiguous redirect`);
      const reads = redir.op.startsWith('<');
      const named = redir.descriptorVariable;
      const duplicates = redir.op === '<&' || redir.op === '>&';
      const descriptor = named === undefined ? redir.fd ?? (reads ? 0 : 1)
        : duplicates && target === '-' ? Number(this.env.get(named) ?? NaN) : this.freeDescriptor(plan);
      const mostDescriptors = this.io?.shellLimits?.read('nofile').soft ?? Infinity;
      if (descriptor >= mostDescriptors && !(duplicates && target === '-')) {
        if (named === undefined) return fail(`bash: ${descriptor}: ${BAD_DESCRIPTOR}`);
        this.complainThrough(plan.sinks.get(2), () => this.log.write(2, `${this.diagnosticPrefix(false)}redirection error: cannot duplicate fd: ${strerror('EINVAL')}\n`, 'never'));
        return fail(`bash: ${target}: ${strerror('EINVAL')}`);
      }
      if (named !== undefined && Number.isInteger(descriptor)) {
        plan.kept.add(descriptor);
        if (!duplicates || target !== '-') this.env.set(named, String(descriptor));
      }
      if (redir.op === '<<<' || redir.op === '<<') {
        bindInput(descriptor, new StdinSource(target + '\n'));
        continue;
      }
      const copied = /^(\d+)(-?)$/.exec(target);
      const both = redir.op === '&>' || redir.op === '&>>'
        || (redir.op === '>&' && descriptor === 1 && named === undefined && copied === null && target !== '-' && target !== '');
      if (duplicates && !both) {
        if (target === '-') {
          close(descriptor);
          continue;
        }
        if (copied === null) return fail(`bash: ${written}: ${target === '' ? BAD_DESCRIPTOR : 'ambiguous redirect'}`);
        const source = Number(copied[1]);
        const sink = sinkOf(source);
        const input = inputOf(source) ?? undefined;
        if (sink === undefined && input === undefined) return fail(`bash: ${written}: ${BAD_DESCRIPTOR}`);
        if (input !== undefined) bindInput(descriptor, input);
        if (sink !== undefined && descriptor !== 0) plan.sinks.set(descriptor, sink);
        if (copied[2] === '-' && source !== descriptor) close(source);
        continue;
      }
      if (this.io === null) continue;
      const standardName = /^\/dev\/(?:fd\/(\d+)|std(in|out|err))$/.exec(target);
      if (standardName !== null) {
        const source = standardName[1] === undefined ? ['in', 'out', 'err'].indexOf(standardName[2]) : Number(standardName[1]);
        const input = reads ? inputOf(source) : undefined;
        const sink = reads ? undefined : sinkOf(source);
        if (input) bindInput(descriptor, input);
        if (sink !== undefined) {
          plan.sinks.set(descriptor, sink);
          if (both) plan.sinks.set(2, sink);
        }
        if (input || sink !== undefined) continue;
      }
      const remote = reachesNetwork ? networkPath(target) : null;
      if (remote !== null) {
        if (this.env.isRestricted()) return fail(restrictedRedirection(target));
        const attempt = yield* this.connect(remote);
        if (attempt.kind !== 'open') return fail(this.reportUnconnected(target, attempt, plan.sinks.get(2)));
        const sink: Sink = { kind: 'connection', connection: attempt.connection };
        bindInput(descriptor, ConnectionSource.of(attempt.connection));
        if (descriptor !== 0) plan.sinks.set(descriptor, sink);
        if (both) plan.sinks.set(2, sink);
        continue;
      }
      const path = this.absolutePath(target);
      if (redir.op === '<') {
        const refusal = target === '' ? strerror('ENOENT') : this.io.openRefusal?.(path, 'read') ?? null;
        if (refusal !== null) return fail(this.openingFailure(target, refusal, false));
        const directory = this.io.stat?.(path)?.type === 'directory';
        const content = directory ? '' : this.io.readFile(path);
        if (content === null) return fail(this.openingFailure(target, strerror('ENOENT'), false));
        const opened = new StdinSource(content, directory ? strerror('EISDIR') : undefined, path);
        readers.push({ path, source: opened });
        bindInput(descriptor, opened);
        if (descriptor === 0) plan.stdinPath = path;
        continue;
      }
      if (this.env.isRestricted()) return fail(restrictedRedirection(target));
      const append = redir.op === '>>' || redir.op === '&>>';
      if (target !== '' && (redir.op === '>' || redir.op === '&>' || redir.op === '>&') && isShellOptionEnabled(this.env, 'noclobber')) {
        const existing = this.io.stat?.(path) ?? null;
        if (existing?.type === 'file' && existing.regular !== false) {
          return fail(this.dashDiagnostics ? this.openingFailure(target, strerror('EEXIST'), true) : `bash: ${target}: cannot overwrite existing file`);
        }
      }
      const refusal = target === '' ? strerror('ENOENT') : this.io.openRefusal?.(target.endsWith('/') ? `${path}/` : path, redir.op === '<>' ? 'update' : append ? 'append' : 'write') ?? null;
      if (refusal !== null) return fail(this.openingFailure(target, refusal, true));
      try {
        if (redir.op !== '<>' || this.io.readFile(path) === null) this.io.writeFile(path, '', append || redir.op === '<>');
      } catch (e) {
        return fail(e instanceof Error ? this.redirectFailureText(e, undefined).replace(path, target) : `bash: ${target}: cannot redirect`);
      }
      if (redir.op === '<>') {
        const cursor = new StdinSource(this.io.readFile(path) ?? '');
        bindInput(descriptor, cursor);
        if (descriptor !== 0) plan.sinks.set(descriptor, { kind: 'file', path, cursor });
        continue;
      }
      if (!append) for (const reader of readers) if (reader.path === path) reader.source.truncate();
      const sink: Sink = { kind: 'file', path };
      plan.sinks.set(descriptor, sink);
      if (both) plan.sinks.set(2, sink);
    }
    plan.stdoutRedirected = plan.sinks.has(1) && plan.sinks.get(1)?.kind !== 'out';
    return plan;
  }

  private bindDescriptors(plan: RedirectPlan): () => void {
    const restores: Array<() => void> = [];
    const bind = <V>(table: Map<number, V>, descriptor: number, value: V | null): void => {
      const previous = table.get(descriptor);
      if (value === null) table.delete(descriptor);
      else table.set(descriptor, value);
      if (plan.kept.has(descriptor)) return;
      restores.push(() => {
        if (previous === undefined) table.delete(descriptor);
        else table.set(descriptor, previous);
      });
    };
    for (const [descriptor, sink] of plan.sinks) {
      if (descriptor > 2) bind(this.fdOutputs, descriptor, sink.kind === 'closed' ? null : this.lastingSink(sink));
      else if (sink.kind === 'closed') bind(this.fdOutputs, descriptor, sink);
    }
    for (const [descriptor, source] of plan.inputs) bind(this.fdInputs, descriptor, source);
    return () => restores.reverse().forEach((restore) => restore());
  }

  private lastingSink(sink: Sink): Sink {
    return sink.kind === 'out' ? this.originalOutput(1) : sink.kind === 'err' ? this.originalOutput(2) : sink;
  }

  private awayUnder(plan: RedirectPlan): ReadonlySet<number> {
    const away = new Set(this.awayFromTerminal);
    for (const stream of [1, 2] as const) {
      const sink = plan.sinks.get(stream);
      if (sink === undefined) continue;
      const source = sink.kind === 'out' ? 1 : sink.kind === 'err' ? 2 : sink.kind === 'original' ? sink.stream : null;
      if (source === null || this.awayFromTerminal.has(source)) away.add(stream);
      else away.delete(stream);
    }
    return away;
  }

  private terminalDescriptors(): ReadonlySet<number> {
    return new Set([0, 1, 2].filter((descriptor) => (descriptor === 0 ? this.stdin === null
      : !this.awayFromTerminal.has(descriptor) && this.shellTarget(descriptor === 1 ? 1 : 2).kind === 'original')));
  }

  private *runWithPlan<T>(plan: RedirectPlan, command: string | undefined, body: () => Effects<T>): Effects<T> {
    const savedStdin = this.stdin;
    const savedAway = this.awayFromTerminal;
    this.awayFromTerminal = this.awayUnder(plan);
    if (plan.stdin !== undefined) this.stdin = plan.stdin;
    const outer = this.log;
    const outerRedirect = this.execRedirect;
    const releaseHeld = this.holdAside([
      savedStdin, plan.stdin, ...plan.sinks.values(), ...plan.inputs.values(),
      ...[...plan.sinks.keys()].map((descriptor) => this.fdOutputs.get(descriptor)),
      ...[...plan.inputs.keys()].map((descriptor) => this.fdInputs.get(descriptor)),
    ]);
    const releaseDescriptors = this.bindDescriptors(plan);
    const capture = plan.sinks.has(1) || plan.sinks.has(2) || this.fdOutputs.has(1);
    const inner = capture ? new OutputLog() : null;
    if (inner !== null) this.log = inner;
    const open = inner === null ? null : { plan, captured: inner, outer };
    if (open !== null) this.openCaptures.push(open);
    try {
      return yield* body();
    } finally {
      if (open !== null) this.openCaptures.splice(this.openCaptures.indexOf(open), 1);
      this.stdin = savedStdin;
      this.awayFromTerminal = savedAway;
      releaseDescriptors();
      try {
        if (inner !== null) {
          const lasting = this.execRedirect?.log === inner ? this.execRedirect.targets : null;
          this.settleBackground(inner);
          if (lasting !== null) this.settleExecRedirect();
          this.log = outer;
          this.deliver(plan, inner, command);
          if (lasting !== null) {
            this.execRedirect = outerRedirect;
            for (const [stream, sink] of lasting) if ((sink.kind === 'file' || sink.kind === 'connection') && !plan.sinks.has(stream)) this.redirectShell(stream, sink);
          }
        }
      } finally {
        releaseHeld();
      }
    }
  }

  private *withRedirections(redirections: Redirection[] | undefined, body: () => Effects<void>): Effects<void> {
    if (redirections === undefined || redirections.length === 0 || !this.io) {
      yield* body();
      return;
    }
    const plan = yield* this.openRedirections(redirections);
    if (plan.failed) {
      this.redirectionRefused();
      return;
    }
    yield* this.runWithPlan(plan, undefined, body);
  }

  private fileBehind(plan: RedirectPlan, descriptor: 1 | 2): string | null {
    const sink = plan.sinks.get(descriptor);
    if (sink?.kind === 'file') return sink.path;
    if (sink?.kind === 'original' || this.execRedirect?.log !== this.log) return null;
    const inherited = this.execRedirect.targets.get(sink === undefined ? descriptor : sink.kind === 'out' ? 1 : 2);
    return inherited?.kind === 'file' ? inherited.path : null;
  }

  private writeToFile(sink: Extract<Sink, { kind: 'file' }>, text: string): void {
    if (sink.cursor === undefined) this.io!.writeFile(sink.path, text, true);
    else this.io!.writeFile(sink.path, sink.cursor.overwrite(text), false);
  }

  private sendTo(connection: ShellConnection, text: string, command: string | undefined): void {
    if (text === '') return;
    const errno = connection.send(text);
    if (errno === null) return;
    if (errno === 'EPIPE' && !this.writesItself(command)) {
      this.env.lastExitCode = 128 + signalNumber('PIPE');
      return;
    }
    if (errno === 'EPIPE') this.signalOwnWrite('PIPE');
    this.emitError(this.redirectFailureText(new RedirectWriteError(strerror(errno)), command));
    this.env.lastExitCode = 1;
  }

  private killedWriter: { readonly signal: string; readonly pid: number } | null = null;

  private writesItself(command: string | undefined): boolean {
    return command === undefined || this.functions.has(command) || isShellBuiltinName(command);
  }

  private signalOwnWrite(signal: string): void {
    const handler = this.lookupTrapInherited(signal);
    if (handler === undefined) throw new KilledSignal(signal, 128 + signalNumber(signal));
    if (handler !== '') this.io?.shellSignals?.post(Number(this.env.get('$')), signal, false);
  }

  private writeKills(error: unknown, command: string | undefined): boolean {
    if (!(error instanceof RedirectWriteError) || error.signal === undefined) return false;
    const { name, childPid } = error.signal;
    if (this.writesItself(command)) {
      this.signalOwnWrite(name);
      return false;
    }
    if (this.lookupTrapInherited(name) === '') return false;
    this.killedWriter = { signal: name, pid: childPid };
    this.env.lastExitCode = 128 + signalNumber(name);
    return true;
  }

  private deliver(plan: Pick<RedirectPlan, 'sinks'>, captured: OutputLog, command: string | undefined): void {
    let failure: string | null = null;
    for (const chunk of captured.entries()) {
      const fd = chunk.fd === 2 || (chunk.ambiguous && plan.sinks.has(1) !== plan.sinks.has(2)) ? 2 : 1;
      const sink = plan.sinks.get(fd) ?? this.fdOutputs.get(fd) ?? (fd === 1 ? { kind: 'out' as const } : { kind: 'err' as const });
      switch (sink.kind) {
        case 'out': this.log.write(1, fd === 2 && chunk.ambiguous ? withTrailingNewline(chunk.text) : chunk.text, fd === 2 && chunk.ambiguous ? 'never' : chunk.newline, chunk.ambiguous && chunk.fd === 1); break;
        case 'original': sink.console.log.write(sink.stream, chunk.text, chunk.newline, false, true); break;
        case 'err': this.log.write(2, chunk.fd === 2 ? chunk.text : chunkText(chunk), 'never'); break;
        case 'file':
          try {
            this.writeToFile(sink, chunk.newline === 'always' ? withTrailingNewline(chunk.text) : chunk.text);
          } catch (e) {
            if (this.writeKills(e, command)) return;
            if (e instanceof Error) this.emitError(this.redirectFailureText(e, command));
            this.env.lastExitCode = e instanceof RedirectWriteError && command !== undefined ? standardOutputFailure(command, e.reason).status : 1;
          }
          break;
        case 'connection':
          this.sendTo(sink.connection, chunk.newline === 'always' ? withTrailingNewline(chunk.text) : chunk.text, command);
          break;
        default:
          if (fd === 1 && chunk.text !== '' && command !== undefined) {
            const refused = closedOutput(command, isShellBuiltinName(command));
            if (refused === null) break;
            failure = this.dashDiagnostics && dashBuiltinKind(command) !== undefined ? `bash: ${command}: ${command}: I/O error\n` : refused.text;
            this.env.lastExitCode = refused.exitCode;
          }
      }
    }
    if (failure === null) return;
    const outer = this.log;
    const complaint = new OutputLog();
    this.log = complaint;
    this.emitError(failure);
    this.log = outer;
    this.deliver({ sinks: new Map([...plan.sinks].filter(([descriptor]) => descriptor !== 1)) }, complaint, undefined);
  }

  /**
   * `exec >> file 2>> errfile` — resolve each redirection target and
   * remember it as the shell's own stdout/stderr for the remainder of
   * this script; `runProgram` flushes accumulated output there instead
   * of returning it as terminal text once the script finishes. Higher
   * descriptors (`exec 3>file`, `exec 3<file`, `exec 3>&-`) persist in
   * the descriptor tables.
   */
  private *applyExecRedirections(redirections: Redirection[]): Effects<void> {
    let together: Redirection[] = [];
    for (const redir of redirections) {
      const writer = redir.target.type === 'ProcessSubstitution' && redir.target.direction === 'out'
        && (redir.op === '>' || redir.op === '>>') && (redir.fd ?? 1) === 1 ? redir.target.command : null;
      if (writer !== null) {
        if (!(yield* this.keepRedirections(together))) return;
        together = [];
        this.redirectShell(1, undefined, { pipe: writer, pipedStreams: new Set<1 | 2>([1]) });
      } else if (together.length === 0 && redir.op === '>&' && redir.fd === 2 && wordSource(redir.target) === '1' && this.execRedirect?.pipedStreams.has(1) === true) {
        this.redirectShell(2, undefined, { pipedStreams: new Set<1 | 2>([1, 2]) });
      } else {
        together.push(redir);
      }
    }
    if (yield* this.keepRedirections(together)) this.env.lastExitCode = 0;
  }

  private *keepRedirections(redirections: Redirection[]): Effects<boolean> {
    const plan = yield* this.openRedirections(redirections, (stream) => this.shellTarget(stream));
    if (!plan.failed) this.keepDescriptors(plan);
    this.closeUnheldDescriptions();
    if (!plan.failed) return true;
    this.redirectionRefused();
    if (this.dashDiagnostics) throw new ExitSignal(2);
    return false;
  }

  private keepDescriptors(plan: RedirectPlan): void {
    if (plan.stdin !== undefined) {
      this.stdin = plan.stdin;
      this.showSource(0, plan.stdin);
    }
    for (const [descriptor, opened] of plan.sinks) {
      const sink = opened.kind === 'file' && opened.path === '/dev/tty' ? this.originalOutput(descriptor === 2 ? 2 : 1) : opened;
      if (descriptor <= 2) {
        this.redirectShell(descriptor === 2 ? 2 : 1, sink);
        this.showDescriptor(descriptor, sink);
        if (sink.kind === 'closed') this.fdOutputs.set(descriptor, sink);
        else this.fdOutputs.delete(descriptor);
        continue;
      }
      if (sink.kind === 'closed') {
        this.fdOutputs.delete(descriptor);
        this.io?.releaseShellDescriptor?.(descriptor);
        continue;
      }
      this.fdOutputs.set(descriptor, sink);
      this.showDescriptor(descriptor, sink);
    }
    for (const [descriptor, source] of plan.inputs) {
      if (source === null) {
        this.fdInputs.delete(descriptor);
        if (descriptor > 2) this.io?.releaseShellDescriptor?.(descriptor);
        continue;
      }
      this.fdInputs.set(descriptor, source);
      if (descriptor > 2) this.showSource(descriptor, source);
    }
  }

  private showDescriptor(descriptor: number, sink: Sink): void {
    if (sink.kind === 'file') this.io?.holdShellDescriptor?.(descriptor, sink.path, 'w');
    else if (sink.kind === 'connection') this.io?.holdShellDescriptor?.(descriptor, sink.connection.name, 'rw');
    else if (sink.kind === 'original' && descriptor <= 2) this.io?.releaseShellDescriptor?.(descriptor);
  }

  private showSource(descriptor: number, source: StdinSource | null): void {
    if (source instanceof ConnectionSource) this.io?.holdShellDescriptor?.(descriptor, source.connection.name, 'rw');
    else if (source?.path !== undefined) this.io?.holdShellDescriptor?.(descriptor, source.path, 'r');
  }

  private originalOutput(stream: 1 | 2): Sink {
    const log = this.execRedirect?.log ?? this.log;
    const console: OutputConsole = log === this.memory.console.log ? this.memory.console : { log };
    return { kind: 'original', console, stream };
  }

  private shellTarget(stream: 1 | 2): Sink {
    return this.execRedirect?.targets.get(stream) ?? this.originalOutput(stream);
  }

  private redirectShell(stream: 1 | 2, target: Sink | undefined, pipe?: Partial<Pick<ExecRedirect, 'pipe' | 'pipedStreams'>>): void {
    this.settleExecRedirect();
    const current = this.execRedirect ?? { log: this.log, from: this.log.entries().length, targets: new Map(), pipedStreams: new Set<1 | 2>() };
    const targets = new Map(current.targets);
    if (target === undefined || (target.kind === 'original' && target.stream === stream)) targets.delete(stream);
    else targets.set(stream, target);
    this.execRedirect = { ...current, targets, ...pipe };
    if (current.log === this.memory.console.log) this.memory.outputs = targets;
  }

  private settleExecRedirect(): void {
    const redirect = this.execRedirect;
    if (redirect === null || !this.io) return;
    for (const chunk of redirect.log.takeFrom(redirect.from, new Set(redirect.targets.keys())).entries()) {
      const target = redirect.targets.get(chunk.fd);
      if (target?.kind === 'file') this.writeToFile(target, chunkText(chunk));
      else if (target?.kind === 'connection') this.sendTo(target.connection, chunkText(chunk), undefined);
      else if (target?.kind === 'original') target.console.log.write(target.stream, chunk.text, chunk.newline, false, true);
    }
  }

  private redirectFailureText(error: Error, command: string | undefined): string {
    if (!(error instanceof RedirectWriteError)) return error.message;
    if (command === undefined) return `bash: write error: ${error.reason}`;
    if (this.dashDiagnostics && dashBuiltinKind(command) !== undefined) return `bash: ${command}: ${command}: I/O error`;
    return `${isBuiltin(command) ? 'bash: ' : ''}${standardOutputFailure(command, error.reason).text}`;
  }

  // ─── If ───────────────────────────────────────────────────────

  private *visitIf(node: IfClause): Effects<void> {
    this.errexitSuppress++;
    try { yield* this.visitCommandList(node.condition); }
    finally { this.errexitSuppress--; }
    if (this.env.lastExitCode === 0) {
      yield* this.visitCommandList(node.thenBody);
      return;
    }

    for (const elif of node.elifClauses) {
      this.errexitSuppress++;
      try { yield* this.visitCommandList(elif.condition); }
      finally { this.errexitSuppress--; }
      if (this.env.lastExitCode === 0) {
        yield* this.visitCommandList(elif.body);
        return;
      }
    }

    if (node.elseBody) {
      yield* this.visitCommandList(node.elseBody);
      return;
    }

    // POSIX: "the exit status of if shall be ... zero if no condition
    // tested true."
    this.env.lastExitCode = 0;
  }

  // ─── Loops ────────────────────────────────────────────────────

  private loopIterationCap(synchronousCap: number): number {
    return this.synchronousDepth > 0 ? synchronousCap : Infinity;
  }

  private *loopCheckpoint(iterations: number): Effects<void> {
    if (iterations % LOOP_CHECKPOINT_INTERVAL !== 0) return;
    yield { argv: [], checkpoint: true };
    if (this.interrupt?.requested === true) throw new InterruptSignal(INTERRUPTED_EXIT_CODE);
  }

  private *runLoopBody(body: CommandList): Effects<'continue' | 'break'> {
    this.loopDepth++;
    try {
      yield* this.visitCommandList(body);
    } catch (e) {
      if (e instanceof BreakSignal) {
        if (e.levels > 1) throw new BreakSignal(e.levels - 1);
        return 'break';
      }
      if (e instanceof ContinueSignal) {
        if (e.levels > 1) throw new ContinueSignal(e.levels - 1);
        return 'continue';
      }
      throw e;
    } finally {
      this.loopDepth--;
    }
    return 'continue';
  }

  private *visitFor(node: ForClause): Effects<void> {
    const items = node.words
      ? yield* this.expandWordsG(node.words)
      : this.env.getPositionalArgs();

    if (node.select === true) {
      yield* this.trace(() => tracedLoopHead(node));
      yield* this.runSelect(node, items);
      return;
    }
    let status = 0;
    for (const item of items) {
      if (!this.dashDiagnostics) yield* this.trace(() => tracedLoopHead(node));
      if (this.refusesLoopVariable(node.variable)) return;
      this.env.set(node.variable, item);
      const outcome = yield* this.runLoopBody(node.body);
      status = this.env.lastExitCode;
      if (outcome === 'break') break;
    }
    this.env.lastExitCode = status;
  }

  private refusesLoopVariable(name: string): boolean {
    if (!this.env.isReadonly(name) || this.dashDiagnostics || isShellOptionEnabled(this.env, 'posix')) return false;
    this.emitError(`bash: ${name}: readonly variable`);
    this.env.lastExitCode = 1;
    return true;
  }

  private *runSelect(node: ForClause, items: string[]): Effects<void> {
    let status = 0;
    let showMenu = true;
    for (;;) {
      if (showMenu) this.log.write(2, items.map((item, index) => `${index + 1}) ${item}\n`).join(''));
      this.log.write(2, this.env.get('PS3') ?? '#? ');
      if ((yield* this.awaitInput(this.stdin, builtinInputNeeds('read', []))) === 'interrupted') throw new InterruptSignal(INTERRUPTED_EXIT_CODE);
      const record = this.stdin?.readRecord('\n') ?? null;
      if (record === null) {
        this.log.write(2, '\n');
        break;
      }
      this.env.set('REPLY', record.text);
      if (record.text === '') {
        showMenu = true;
        continue;
      }
      showMenu = false;
      const choice = Number(record.text);
      if (this.refusesLoopVariable(node.variable)) return;
      this.env.set(node.variable, Number.isInteger(choice) && choice >= 1 && choice <= items.length ? items[choice - 1] : '');
      const outcome = yield* this.runLoopBody(node.body);
      status = this.env.lastExitCode;
      if (outcome === 'break') break;
    }
    this.env.lastExitCode = status;
  }

  private *visitWhile(node: WhileClause): Effects<void> {
    yield* this.runConditionLoop(node.condition, node.body, true);
  }

  private *visitUntil(node: UntilClause): Effects<void> {
    yield* this.runConditionLoop(node.condition, node.body, false);
  }

  private *runConditionLoop(condition: CommandList, body: CommandList, whileTrue: boolean): Effects<void> {
    const parkAfterFirst = (this.daemonMode || this.daemonDepth > 0) && isUnconditional(condition, whileTrue);
    let iterations = 0;
    let status = 0;
    while (iterations++ < this.loopIterationCap(SYNCHRONOUS_LOOP_CAP)) {
      yield* this.loopCheckpoint(iterations);
      this.errexitSuppress++;
      try { yield* this.visitCommandList(condition); }
      finally { this.errexitSuppress--; }
      if ((this.env.lastExitCode === 0) !== whileTrue) break;
      if (parkAfterFirst && iterations > 1) throw new DaemonParkSignal(this.log.terminal(), this);
      const outcome = yield* this.runLoopBody(body);
      status = this.env.lastExitCode;
      if (outcome === 'break') break;
    }
    this.env.lastExitCode = status;
  }

  // ─── Case ─────────────────────────────────────────────────────

  private *visitCase(node: CaseClause): Effects<void> {
    if (!this.dashDiagnostics) yield* this.trace(() => tracedCaseHead(node));
    const value = yield* this.expandWordG(node.word);
    const nocase = isShellOptionEnabled(this.env, 'nocasematch');

    let fallthrough = false;
    let ran = false;
    for (const item of node.items) {
      let matched = fallthrough;
      if (!matched) {
        for (const pattern of item.patterns) {
          const pat = yield* this.expandPatternG(pattern);
          if (fnmatch(pat, value, { extglob: true, nocase })) { matched = true; break; }
        }
      }
      if (!matched) continue;
      ran = true;
      if (item.body) yield* this.visitCommandList(item.body);
      const terminator = item.terminator ?? ';;';
      if (terminator === ';&') { fallthrough = true; continue; }
      if (terminator === ';;&') { fallthrough = false; continue; }
      return;
    }
    if (!ran) this.env.lastExitCode = 0;
  }

  // ─── Function Definition ──────────────────────────────────────

  private visitFunctionDef(node: FunctionDef): void {
    if (this.env.isFunctionReadonly(node.name)) {
      this.emitError(`bash: ${node.name}: readonly function\n`);
      this.env.lastExitCode = 1;
      return;
    }
    this.functions.set(node.name, node.body);
    if (this.interactive) this.memory.functionLines.set(node.name, node.position?.line ?? this.currentLine);
    if (isFunctionExported(this.env, node.name)) exportFunction(this.env, node.name, node.body);
    this.functionSources.set(node.name, this.runningSource ?? this.sourceOfTypedFunction());
    this.env.lastExitCode = 0;
  }

  private sourceOfTypedFunction(): string {
    if (this.commandSource === 'command') return '';
    if (this.commandSource === 'stdin') return 'main';
    const script = this.env.get('0') ?? '';
    return script === 'bash' ? '' : script;
  }

  private *callFunction(body: Command, args: string[], name: string, temporaries?: ReadonlyMap<string, string>): Effects<void> {
    // Create a child environment for function scope (supports `local`)
    const savedEnv = this.env;
    this.callFrames.unshift({ name, source: this.functionSources.get(name) ?? '', line: this.currentLine, isFunction: true });
    this.publishCallFrames(savedEnv);
    const childEnv = this.env.createChild();
    if (temporaries !== undefined) childEnv.receive(temporaries);
    this.env = childEnv;
    this.env.setPositionalArgs(args);
    const callerBase = this.functionBase;
    const callerLine = this.currentLine;
    if (this.interactive) this.functionBase = (this.memory.functionLines.get(name) ?? 1) - 1;
    try {
      yield* this.visitCommand(body);
    } catch (e) {
      if (e instanceof ReturnSignal) {
        this.env.lastExitCode = e.exitCode;
      } else {
        this.locateFailure(e);
        throw e;
      }
    } finally {
      yield* this.fireSignalTrap('RETURN');
      this.functionBase = callerBase;
      this.currentLine = callerLine;
      savedEnv.lastExitCode = this.env.lastExitCode;
      childEnv.giveBack();
      this.env = savedEnv;
      this.callFrames.shift();
      this.publishCallFrames(savedEnv);
    }
  }

  private builtinActive(name: string): boolean {
    if (this.dashDiagnostics) return dashBuiltinKind(name) !== undefined && (isBuiltin(name) || name === 'chdir');
    return isBuiltin(name) && !this.env.isBuiltinDisabled(name);
  }

  private *runBuiltinWord(rest: string[]): Effects<void> {
    const [name, ...words] = builtinCall('builtin', rest).operands;
    if (name === undefined) {
      this.env.lastExitCode = 0;
      return;
    }
    if (!isShellBuiltinName(name) || this.env.isBuiltinDisabled(name)) {
      this.emitError(`bash: builtin: ${name}: not a shell builtin`);
      this.env.lastExitCode = 1;
      return;
    }
    if (this.refusesOptions(name, words)) return;
    if (yield* this.runHeldBuiltin(name, words)) return;
    if (this.leavesShell(name)) yield* this.leaveWith(name, words, null);
    else if (this.builtinActive(name)) yield* this.runBuiltin(name, words);
    else yield* this.runFile([name, ...words], this.childEnvironment());
  }

  private *runHeldBuiltin(name: string, words: string[]): Effects<boolean> {
    if (this.dashDiagnostics && name !== 'eval' && name !== '.' && name !== 'command') return false;
    if (name === 'eval') yield* this.evaluateWords(words);
    else if (name === 'source' || name === '.') yield* this.sourceWords(name, words);
    else if (name === 'command') yield* this.runCommandWord(words);
    else if (name === 'builtin') yield* this.runBuiltinWord(words);
    else if (name === 'exec') yield* this.replaceShellWith(words);
    else if (name === 'hash') this.runHash(words);
    else if (name === 'fc') yield* this.runFixCommand(words);
    else if (name === 'complete') this.answerBuiltin(runComplete(words, this.memory.completions));
    else if (name === 'compopt') this.answerBuiltin(runCompopt(words, this.memory.completions, this.completing));
    else if (name === 'bind') this.env.lastExitCode = 0;
    else if (name === 'suspend') this.suspendShell(words);
    else if (name === 'wait') yield* this.runWait(words);
    else if (name === 'kill') return yield* this.signalSelf(words);
    else return false;
    return true;
  }

  private *runBuiltin(name: string, args: string[]): Effects<void> {
    if (name === 'break' || name === 'continue') return this.leaveLoop(name, args);
    if ((name === 'read' || name === 'mapfile' || name === 'readarray') && !this.dashDiagnostics) {
      const needs = builtinInputNeeds(name, args);
      const waited = yield* this.awaitInput(needs.descriptor === 0 ? this.stdin : this.fdInputs.get(needs.descriptor), needs);
      if (waited === 'interrupted') throw new InterruptSignal(INTERRUPTED_EXIT_CODE);
      yield* this.runReadyBuiltin(name, args);
      if (waited === 'expired') this.env.lastExitCode = needs.expiredStatus;
      return;
    }
    yield* this.runReadyBuiltin(name, args);
  }

  private *runReadyBuiltin(name: string, args: string[]): Effects<void> {
    if ((name === 'mapfile' || name === 'readarray') && !this.dashDiagnostics) {
      const run = runMapfile(name, args, this.env, (fd) => (fd === 0 ? this.stdin ?? undefined : this.fdInputs.get(fd)));
      let step = run.next();
      for (; step.done !== true; step = run.next()) {
        yield* this.executeEvalG(`${step.value.command} ${step.value.index} ${singleQuoted(step.value.line)}`, false, this.currentLine);
      }
      this.answerBuiltin(step.value);
      return;
    }
    if (name === 'compgen' && !this.dashDiagnostics) return yield* this.completionsOf(args);
    const shared = executeBuiltin(
      name === 'chdir' && this.dashDiagnostics ? 'cd' : name,
      this.dashDiagnostics ? dashArguments(name, args, (variable) => this.env.get(variable)) : args, this.env, this.functions, this.io ?? undefined,
      this.stdin ?? undefined, this.aliases, (fd) => this.fdInputs.get(fd), this.memory.getopts,
    );
    this.answerBuiltin(this.dashDiagnostics ? dashChunks(dashWording(name, args, shared)) : shared);
  }

  private answerBuiltin(result: Parameters<BashInterpreter['emitResult']>[0] & { readonly exitCode: number }): void {
    this.emitResult({ ...result, lineOriented: false }, result.exitCode);
    this.env.lastExitCode = result.exitCode;
  }

  private suspendShell(words: readonly string[]): void {
    const refusal = builtinCall('suspend', words).operands.length > 0 ? 'too many arguments'
      : !this.interactive && !isShellOptionEnabled(this.env, 'monitor') ? 'cannot suspend: no job control'
        : this.env.isLoginShell() && !builtinCall('suspend', words).letters.has('f') ? 'cannot suspend a login shell' : null;
    if (refusal === 'too many arguments') throw new TopLevelJump(`suspend: ${refusal}`, 1);
    if (refusal !== null) this.emitError(`bash: suspend: ${refusal}`);
    this.env.lastExitCode = refusal === null ? 0 : 1;
  }

  private *completionsOf(args: string[]): Effects<void> {
    const request = compgenSpec(args);
    if ('exitCode' in request) return this.answerBuiltin(request);
    const { spec, word } = request;
    if (spec.functionName !== undefined) this.emitError('bash: compgen: warning: -F option may not work as you expect');
    if (spec.command !== undefined) this.emitError('bash: compgen: warning: -C option may not work as you expect');
    const matches = yield* this.matchesOf(spec, 'compgen', word, '');
    this.answerBuiltin({ output: matches.map((match) => `${match}\n`).join(''), exitCode: matches.length > 0 ? 0 : 1 });
  }

  private *matchesOf(spec: CompletionSpec, command: string, word: string, previous: string): Effects<readonly string[]> {
    let wordlist: string[] = [];
    if (spec.words !== undefined) {
      const [andOr] = parseScript(`: ${spec.words.replace(/\n/g, ' ')}`, 1, 'always', this.dialect).body.commands;
      const [list] = andOr?.first.commands ?? [];
      if (list?.type === 'SimpleCommand') wordlist = (yield* this.expandWordsG(list.words)).slice(1);
    }
    let reply: readonly string[] = [];
    if (spec.functionName !== undefined) {
      const body = this.functions.get(spec.functionName);
      if (body !== undefined) yield* this.callFunction(body, [command, word, previous], spec.functionName);
      else if (this.completing !== null) this.log.write(2, `bash: completion: function \`${spec.functionName}' not found\n`);
      reply = this.env.getArray('COMPREPLY') ?? [];
      this.env.unset('COMPREPLY');
    }
    if (spec.command !== undefined) {
      const words = [command, word, previous].map(singleQuoted).join(' ');
      reply = [...reply, ...(yield* this.subcommandG(`${spec.command} ${words}`)).split('\n').filter(Boolean)];
    }
    return generateCompletions(spec, word, wordlist, reply, {
      env: this.env, functions: this.functions, aliases: this.aliases, keywords: BASH_KEYWORD_NAMES, builtins: BASH_BUILTIN_NAMES,
      names: (source: CompletionSource, prefix) => this.io?.completionNames?.(source, prefix) ?? [],
      glob: (pattern) => this.io?.globExpand?.(pattern, this.env.get('PWD') ?? '/') ?? [],
    });
  }

  private *completeTypedLine(typed: TypedCompletion): Effects<ProgramOutcome> {
    const { spec, command, word, line, words, index } = typed;
    const status = this.env.lastExitCode;
    const described: Readonly<Record<string, string>> = {
      COMP_LINE: line, COMP_POINT: String([...line].length), COMP_TYPE: String(COMPLETION_KEY), COMP_KEY: String(COMPLETION_KEY),
    };
    for (const [name, value] of Object.entries(described)) {
      if (spec.functionName === undefined && spec.command !== undefined) this.env.export(name, value);
      else this.env.set(name, value);
    }
    this.env.setArray('COMP_WORDS', [...words]);
    this.env.set('COMP_CWORD', String(index));
    typed.matches = yield* this.matchesOf(spec, command, word, words[index - 1] ?? '');
    for (const name of [...Object.keys(described), 'COMP_WORDS', 'COMP_CWORD']) this.env.unset(name);
    this.env.lastExitCode = status;
    return { output: this.log.terminal(), exitCode: status, stderr: this.log.stream(2), exited: false, chunks: timedChunks(this.log) };
  }

  private leaveLoop(name: 'break' | 'continue', args: string[]): void {
    this.env.lastExitCode = 0;
    if (this.loopDepth === 0) {
      if (!this.dashDiagnostics) this.emitError(`bash: ${name}: only meaningful in a \`for', \`while', or \`until' loop`);
      return;
    }
    const { signal, complaint } = loopDeparture(name, this.dashDiagnostics ? dashArguments(name, args, (variable) => this.env.get(variable)) : args, this.loopDepth);
    if (complaint !== null) {
      this.emitError(complaint);
      this.env.lastExitCode = 1;
    }
    throw signal;
  }

  private dashShell(): DashShell {
    return {
      aliases: this.aliases,
      positionalCount: this.env.getPositionalArgs().length,
      insideFunction: this.callFrames.length > 0,
      limits: this.io?.shellLimits,
      isReadonly: (name) => this.env.isReadonly(name),
      optionEnabled: (name) => isShellOptionEnabled(this.env, name),
    };
  }

  private *answeredByDash(args: readonly string[], endsShell: boolean): Effects<boolean> {
    const [name, ...rest] = args;
    const kind = dashBuiltinKind(name);
    if (kind !== 'special' && this.functions.has(name)) return false;
    if (kind === undefined) {
      const path = name.includes('/') ? name : this.commandPath(name);
      if (path !== null) {
        if (path !== name) this.memory.hashed.remember(name, path);
        return false;
      }
      this.emitError(`bash: ${name}: not found`);
      this.env.lastExitCode = 127;
      return true;
    }
    const described = name === 'type' || name === 'hash' || (name === 'command' && /^-[pvV]*[vV]/.test(rest[0] ?? ''));
    const answer = dashAnswer(name, rest, this.dashShell()) ?? (described ? yield* this.dashDescription(name, rest) : null);
    if (answer === null) return false;
    this.emitResult({ ...dashChunks(answer), lineOriented: false }, answer.exitCode);
    this.env.lastExitCode = answer.exitCode;
    if (endsShell && kind === 'special' && answer.exitCode === 2 && !this.interactive) throw new ExitSignal(2);
    return true;
  }

  private *dashDescription(name: string, args: readonly string[]): Effects<DashAnswer> {
    const { operands, letters } = dashOptions(name, args);
    if (name === 'hash') {
      if (letters.has('r')) this.memory.hashed.clear();
      else if (operands.length === 0) return { output: this.memory.hashed.entries().map(({ path }) => `${path}\n`).join(''), stderr: '', exitCode: 0 };
      for (const word of operands) {
        const path = this.commandPath(word);
        if (path !== null && dashBuiltinKind(word) === undefined) this.memory.hashed.remember(word, path);
      }
      const missing = operands.filter((word) => dashBuiltinKind(word) === undefined && !this.functions.has(word) && this.commandPath(word) === null);
      return { output: '', stderr: missing.map((word) => `bash: hash: ${word}: not found\n`).join(''), exitCode: missing.length > 0 ? 1 : 0 };
    }
    const verbose = name === 'type' || letters.has('V');
    const words = name === 'type' ? args : operands.slice(0, 1);
    const found = words.map((word) => describeForDash(word, verbose, {
      alias: this.aliases.get(word)?.value, isFunction: this.functions.has(word), path: word.includes('/') && this.io?.stat?.(this.absolutePath(word)) == null ? null : this.commandPath(word),
    }));
    return { output: found.map(({ text }) => text).join(''), stderr: '', exitCode: found.some(({ known }) => !known) ? 127 : 0 };
  }

  private *runFixCommand(rest: string[]): Effects<void> {
    const host = this.io?.historyHost?.((name) => this.env.get(name));
    const result = host === undefined ? { output: '', exitCode: 0 } : runFixCommand(rest, host);
    this.emitResult({ ...result, lineOriented: false }, result.exitCode);
    this.env.lastExitCode = result.exitCode;
    if (result.rerun !== undefined) yield* this.executeEvalG(result.rerun, false, this.currentLine);
  }

  private runHash(rest: string[]): void {
    this.answerBuiltin(runHash(rest, {
      table: this.memory.hashed.under(this.env),
      enabled: isShellOptionEnabled(this.env, 'hashall'),
      restricted: this.env.isRestricted(),
      skipped: (name) => isShellBuiltinName(name) || this.functions.has(name),
      locate: (name) => { const path = this.commandPath(name); return path === name ? null : path; },
      isDirectory: (path) => this.io?.stat?.(this.absolutePath(path))?.type === 'directory',
    }));
  }

  private *signalSelf(rest: string[]): Effects<boolean> {
    const request = parseKill(rest);
    if (request.kind !== 'signal') return false;
    const main = String(this.env.get('$'));
    if (!request.targets.every((operand) => operand === main)) return false;
    this.env.lastExitCode = 0;
    const name = request.signal;
    if (name === null) return true;
    if (this.inForkedShell() && this.io?.shellSignals !== undefined) this.io.shellSignals.post(Number(main), name, this.daemonDepth > 0 || this.asyncJob);
    else yield* this.receive(name);
    return true;
  }

  private inForkedShell(): boolean {
    return this.parenSubshellDepth > 0 || this.substitutionDepth > 0 || this.daemonDepth > 0 || this.pipelineStage || this.asyncJob;
  }

  private *receive(name: string): Effects<boolean> {
    const handler = this.lookupTrapInherited(name);
    if (handler !== undefined && name !== 'KILL' && name !== 'STOP') {
      const status = this.env.lastExitCode;
      if (handler !== '') yield* this.executeEvalG(handler, false, this.currentLine);
      this.env.lastExitCode = status;
      return handler !== '';
    }
    if (this.readsTerminal && !this.inSubshell()) {
      if (name === 'INT') throw new InterruptSignal(INTERRUPTED_EXIT_CODE);
      if (name === 'TERM' || name === 'QUIT') return false;
    }
    if (name === 'KILL') this.env.clearTrap('EXIT');
    if (terminatesByDefault(name)) throw new KilledSignal(name, 128 + signalNumber(name));
    return false;
  }

  private ignoresSignal(name: string): boolean {
    if (name === 'KILL' || name === 'STOP') return false;
    const handler = this.lookupTrapInherited(name);
    if (handler !== undefined) return handler === '';
    return !terminatesByDefault(name) || (this.readsTerminal && (name === 'TERM' || name === 'QUIT'));
  }

  private *receiveSignals(waiting = false): Effects<string | undefined> {
    const box = this.io?.shellSignals;
    if (box === undefined || this.inForkedShell()) return undefined;
    const pid = Number(this.env.get('$'));
    let caught: string | undefined;
    for (let name = box.take(pid, waiting); name !== undefined; name = box.take(pid, waiting)) {
      if (yield* this.receive(name)) caught ??= name;
    }
    return caught;
  }

  private *receiveWhileWaiting(): Effects<boolean> {
    const caught = yield* this.receiveSignals(true);
    if (caught !== undefined) this.env.lastExitCode = 128 + signalNumber(caught);
    this.waitCutShort = caught !== undefined;
    return caught !== undefined;
  }

  // ─── Eval ─────────────────────────────────────────────────────

  private *executeEvalG(code: string, sourced = false, firstLine = 1, label?: string): Effects<void> {
    this.evaluationDepth++;
    try {
      const ast = parseScript(code, firstLine, this.interactive || isShellOptionEnabled(this.env, 'extglob') ? 'always' : 'declared', this.dialect);
      let input = InputLines.of(ast);
      yield* this.visitEchoing(ast.body, input, !sourced);
      const last = yield* this.resumeUnderExtglob(ast, (next) => {
        input = InputLines.of(next);
        return this.visitEchoing(next.body, input, !sourced);
      });
      this.echoInput(input, last.syntaxFailure?.line ?? Infinity, !sourced);
      if (last.syntaxFailure !== undefined) {
        this.reportSyntaxFailure(last.syntaxFailure, label ?? this.syntaxLabel());
        if (last.syntaxFailure.inSubstitution && !this.interactive) throw new ExitSignal(this.commandSource === 'command' ? 127 : 1);
      }
    } catch (e) {
      if (sourced && e instanceof ReturnSignal) {
        this.env.lastExitCode = e.exitCode;
        return;
      }
      if (e instanceof ExitSignal || e instanceof ReturnSignal ||
          e instanceof BreakSignal || e instanceof ContinueSignal ||
          e instanceof BashRuntimeError || e instanceof ArithmeticError || e instanceof DaemonParkSignal || (this.dashDiagnostics && isReadonlyFailure(e))) {
        throw e;
      }
      if (isReadonlyFailure(e)) this.emitError(e.message);
      this.env.lastExitCode = 1;
    } finally {
      this.evaluationDepth--;
    }
  }

  // ─── Source ───────────────────────────────────────────────────

  private fileAlongPath(name: string): string | null {
    for (const directory of (this.env.get('PATH') ?? '').split(':')) {
      const candidate = `${directory === '' ? '.' : directory}/${name}`;
      if (this.io?.stat?.(this.absolutePath(candidate))?.type === 'file') return candidate;
    }
    return null;
  }

  private *executeSource(filePath: string, extraArgs: string[], word: string): Effects<void> {
    if (!this.io) {
      this.env.lastExitCode = 1;
      return;
    }
    const sought = this.dashDiagnostics && !filePath.includes('/') ? this.fileAlongPath(filePath) : filePath;
    if (sought === null) {
      this.emitError(`bash: .: ${filePath}: not found`);
      throw new ExitSignal(2);
    }
    const path = this.absolutePath(sought);
    if (this.io.stat?.(path)?.type === 'directory') {
      this.emitError(`bash: ${word}: ${filePath}: is a directory`);
      this.env.lastExitCode = 1;
      return;
    }
    const refusal = this.io.openRefusal?.(path, 'read') ?? null;
    const content = refusal === null ? this.io.readFile(path) : null;
    if (content === null && this.dashDiagnostics) {
      this.emitError(this.openingFailure(filePath, refusal ?? strerror('ENOENT'), false).replace(/^bash: /, 'bash: .: '));
      throw new ExitSignal(2);
    }
    if (content === null) {
      this.emitError(`bash: ${filePath}: ${refusal ?? strerror('ENOENT')}`);
      this.env.lastExitCode = 1;
      return;
    }
    const saved = extraArgs.length > 0 ? this.env.getPositionalArgs() : null;
    if (saved !== null) this.env.setPositionalArgs(extraArgs);
    this.sourceDepth++;
    const outerSource = this.runningSource;
    this.runningSource = filePath;
    this.callFrames.unshift({ name: 'source', source: filePath, line: this.currentLine, isFunction: false });
    this.publishCallFrames(this.env);
    try {
      yield* this.underDashCommand(filePath, () => this.executeEvalG(content, true, 1, filePath));
    } finally {
      this.callFrames.shift();
      this.runningSource = outerSource;
      this.publishCallFrames(this.env);
      this.sourceDepth--;
      if (saved !== null) this.env.setPositionalArgs(saved);
    }
  }

  // ─── Brace Group & Subshell ───────────────────────────────────

  private forkProcessState(startsJobOfTheShell = false): () => void {
    this.settleExecRedirect();
    const umask = this.io?.getUmask?.();
    const leaveLimits = this.io?.forkLimits?.();
    const leaveJobs = startsJobOfTheShell ? undefined : this.io?.forkJobs?.();
    const [outputs, inputs, stdin, redirect, lasting] = [new Map(this.fdOutputs), new Map(this.fdInputs), this.stdin, this.execRedirect, this.memory.outputs];
    const releaseHeld = this.holdAside([...outputs.values(), ...inputs.values(), stdin, ...lasting.values(), ...(redirect?.targets.values() ?? [])]);
    return () => {
      this.settleExecRedirect();
      leaveJobs?.();
      if (umask !== undefined) this.io?.setUmask?.(umask);
      leaveLimits?.();
      refill(this.fdOutputs, outputs);
      refill(this.fdInputs, inputs);
      this.stdin = stdin;
      this.execRedirect = redirect;
      this.memory.outputs = lasting;
      releaseHeld();
    };
  }

  private announceBackground(pid: number): void {
    if (!this.interactive || !this.announcesJobs) return;
    const text = this.io?.backgroundAnnouncement?.(pid);
    if (text) this.log.write(1, `${text}\n`, 'never');
  }

  private *runBackgroundGroup(group: Subshell | BraceGroup, label: string, loneCommand = false): Effects<void> {
    const io = this.io!;
    const pid = io.beginBackgroundSubshell!(label);
    this.env.recordBackgroundPid(String(pid));
    this.launchedInto(pid);
    const parentEnv = this.env;
    const parentLog = this.log;
    const parentImage = this.execImage;
    const childEnv = parentEnv.createSubshell();
    childEnv.adoptProcess(pid);
    this.env = childEnv;
    this.log = new OutputLog(() => io.elapsedClock?.() ?? 0);
    this.execImage = null;
    let output: readonly BackgroundChunk[] = [];
    let parked = false;
    const endProcess = this.forkProcessState();
    this.daemonDepth++;
    try {
      yield* this.withRedirections(group.redirections, () => this.inChildShell(group, () => this.visitCommandList(group.body)));
    } catch (error) {
      if (error instanceof DaemonParkSignal) parked = true;
      else childEnv.lastExitCode = this.isolatedStatus(error, loneCommand);
    } finally {
      endProcess();
      this.daemonDepth--;
      this.settleBackground(this.log);
      output = timedChunks(this.log);
      this.log = parentLog;
      this.env = parentEnv;
    }
    io.endBackgroundSubshell!(pid, {
      cwd: childEnv.get('PWD') ?? io.resolvePath('.'), image: this.execImage, output, exitCode: childEnv.lastExitCode, parked,
    });
    if (parked || this.execImage !== null) this.externalChildren.add(String(pid));
    else this.jobs.set(String(pid), childEnv.lastExitCode);
    this.execImage = parentImage;
    this.announceBackground(pid);
  }

  private *visitBraceGroup(node: BraceGroup): Effects<void> {
    yield* this.visitCommandList(node.body);
  }

  private *visitSubshell(node: Subshell): Effects<void> {
    // Subshell forks an isolated snapshot — writes never leak back.
    const savedEnv = this.env;
    const childEnv = this.env.createSubshell();
    const endProcess = this.forkProcessState();
    this.env = childEnv;
    let status = 0;
    try {
      try {
        yield* this.inChildShell(node, () => this.visitCommandList(node.body));
        status = childEnv.lastExitCode;
      } catch (e) {
        status = this.isolatedStatus(e);
      }
      childEnv.lastExitCode = status;
      yield* this.fireExitTrap();
    } finally {
      this.env = savedEnv;
      endProcess();
    }
    savedEnv.lastExitCode = status;
  }

  private *inChildShell(group: Subshell | BraceGroup, run: () => Effects<void>): Effects<void> {
    const paren = group.type === 'Subshell';
    const savedTail = this.inPlaceTail;
    const savedPipelineStage = this.pipelineStage;
    this.inPlaceTail = paren ? subshellTail(group.body) : null;
    this.pipelineStage = false;
    if (paren) this.parenSubshellDepth++;
    try {
      yield* run();
    } finally {
      this.inPlaceTail = savedTail;
      this.pipelineStage = savedPipelineStage;
      if (paren) this.parenSubshellDepth--;
    }
  }

  // ─── [[ … ]] Extended Test ────────────────────────────────────

  private *visitDoubleBracket(node: DoubleBracket): Effects<void> {
    const value = yield* this.evalDB(node.expr);
    this.env.lastExitCode = value ? 0 : 1;
  }

  /** Recursive evaluator for the `[[ … ]]` expression tree. */
  private *evalDB(expr: DBExpr, inverted = false): Effects<boolean> {
    switch (expr.kind) {
      case 'or':  return (yield* this.evalDB(expr.left)) || (yield* this.evalDB(expr.right));
      case 'and': return (yield* this.evalDB(expr.left)) && (yield* this.evalDB(expr.right));
      case 'not': return !(yield* this.evalDB(expr.expr, expr.expr.kind !== 'and' && expr.expr.kind !== 'or' && expr.expr.parenthesized !== true));
      case 'lit': {
        const text = yield* this.expandWordG(expr.word);
        yield* this.trace(() => tracedCondition(inverted, ['-n', text]));
        return text !== '';
      }
      case 'unary': {
        const v = yield* this.expandWordG(expr.arg);
        yield* this.trace(() => tracedCondition(inverted, [expr.op, v]));
        return yield* this.dbUnary(expr.op, v);
      }
      case 'binary': {
        const lhs = yield* this.expandWordG(expr.lhs);
        if (expr.op === '=' || expr.op === '==' || expr.op === '!=') {
          const pattern = yield* this.expandPatternG(expr.rhs);
          yield* this.trace(() => tracedCondition(inverted, [lhs, expr.op, pattern]));
          const matched = fnmatch(pattern, lhs, { extglob: true, nocase: isShellOptionEnabled(this.env, 'nocasematch') });
          return expr.op === '!=' ? !matched : matched;
        }
        const expanded = yield* this.expandWordG(expr.rhs);
        const rhs = expr.op === '=~' ? this.buildRegexPattern(expr.rhs, expanded) : expanded;
        yield* this.trace(() => tracedCondition(inverted, [lhs, expr.op, rhs]));
        return yield* this.dbBinary(expr.op, lhs, rhs);
      }
    }
  }

  private *dbUnary(op: string, v: string): Effects<boolean> {
    switch (op) {
      case '-n': return v.length > 0;
      case '-z': return v.length === 0;
      case '-v': return this.variableIsSet(v);
      case '-R': return this.env.describe(v)?.nameref !== undefined;
      case '-o': return isShellOptionEnabled(this.env, v);
    }
    this.io?.tellTestFacts?.(this.testFacts([]));
    const result = normalizeResult(yield { argv: ['test', op, v], env: this.childEnvironment() });
    return result.exitCode === 0;
  }

  private testFacts(args: readonly string[]): TestFacts {
    const operandsOf = (operator: string): string[] => args.slice(1).filter((_, index) => index > 0 && args[index] === operator);
    return {
      terminalDescriptors: this.terminalDescriptors(),
      setVariables: new Set(operandsOf('-v').filter((reference) => this.variableIsSet(reference))),
      references: new Set(operandsOf('-R').filter((name) => this.env.describe(name)?.nameref !== undefined)),
      enabledOptions: new Set(operandsOf('-o').filter((name) => isShellOptionEnabled(this.env, name))),
    };
  }

  private variableIsSet(reference: string): boolean {
    const element = /^([A-Za-z_][A-Za-z0-9_]*)\[(.+)\]$/.exec(reference);
    if (element === null) return /^\w+$/.test(reference) && this.env.get(reference) !== undefined;
    const [, name, subscript] = element;
    if (subscript === '@' || subscript === '*') return this.env.isSet(name);
    if (this.env.isAssoc(name)) return this.env.getAssocElement(name, subscript) !== undefined;
    return this.env.getArrayElement(name, Number(evaluateArithmetic(subscript, this.env))) !== undefined;
  }

  private *dbBinary(op: string, lhs: string, rhs: string): Effects<boolean> {
    switch (op) {
      case '=~': return this.regexMatch(lhs, rhs);
      case '<':  return lhs < rhs;
      case '>':  return lhs > rhs;
      case '-eq':
      case '-ne':
      case '-lt':
      case '-le':
      case '-gt':
      case '-ge': {
        const left = BigInt(evaluateArithmetic(lhs, this.env));
        const right = BigInt(evaluateArithmetic(rhs, this.env));
        switch (op) {
          case '-eq': return left === right;
          case '-ne': return left !== right;
          case '-lt': return left < right;
          case '-le': return left <= right;
          case '-gt': return left > right;
          default: return left >= right;
        }
      }
    }
    const result = normalizeResult(yield { argv: ['test', lhs, op, rhs], env: this.childEnvironment() });
    return result.exitCode === 0;
  }

  /**
   * `=~` matches LHS against RHS as an ERE. Bash treats unquoted RHS
   * as a regex and quoted RHS as a literal; we approximate via the
   * Word AST (LiteralWord → regex, quoted forms → literal).
   */
  private regexMatch(value: string, source: string): boolean {
    try {
      const re = new RegExp(source, isShellOptionEnabled(this.env, 'nocasematch') ? 'i' : '');
      const m = re.exec(value);
      if (!m) return false;
      this.env.setArray('BASH_REMATCH', m.map(g => g ?? ''));
      return true;
    } catch {
      return false;
    }
  }

  private buildRegexPattern(word: Word, expandedWhole: string): string {
    if (word.type === 'SingleQuotedWord' || word.type === 'DoubleQuotedWord') {
      return escapeRegex(expandWord(word, this.env, (cmd) => this.executeSubcommand(cmd)));
    }
    if (word.type === 'CompoundWord') {
      return word.parts
        .map(part => this.buildRegexPattern(part, expandWord(part, this.env, (cmd) => this.executeSubcommand(cmd))))
        .join('');
    }
    return expandedWhole;
  }

  // ─── (( arithmetic command )) ────────────────────────────────

  private *arithmeticG(text: string): Effects<bigint> {
    const expanded = yield* this.withSubstitutions((cmdExec) => expandArithmeticText(text, this.env, cmdExec));
    yield* this.trace(() => `(( ${expanded} ))`);
    return evaluateArithmeticExpression(expanded, this.env);
  }

  private *visitArithmeticCommand(node: ArithmeticCommand): Effects<void> {
    try {
      this.env.lastExitCode = (yield* this.arithmeticG(node.raw ?? node.expression)) !== 0n ? 0 : 1;
    } catch (e) {
      if (!(e instanceof ArithmeticError)) throw e;
      this.emitError(`bash: ((: ${e.message}`);
      this.env.lastExitCode = 1;
    }
  }

  // ─── for ((init; cond; update)) ──────────────────────────────

  private *visitCStyleFor(node: CStyleForClause): Effects<void> {
    yield* this.arithmeticG(node.init);
    let iters = 0;
    while (iters++ < this.loopIterationCap(SYNCHRONOUS_ARITHMETIC_LOOP_CAP)) {
      yield* this.loopCheckpoint(iters);
      if ((yield* this.arithmeticG(node.cond)) === 0n) break;
      this.loopDepth++;
      try {
        yield* this.visitCommandList(node.body);
      } catch (e) {
        if (e instanceof BreakSignal) {
          if (e.levels > 1) throw new BreakSignal(e.levels - 1);
          break;
        }
        if (e instanceof ContinueSignal) {
          if (e.levels > 1) throw new ContinueSignal(e.levels - 1);
        } else { throw e; }
      } finally {
        this.loopDepth--;
      }
      yield* this.arithmeticG(node.update);
    }
  }
}

/**
 * True for the bash "declaration commands" that confine `name=value`
 * arguments to the local scope. `readonly` and `export` are NOT in
 * this list — they keep the parent-walking semantics.
 */
function isLoopCommand(command: Pipeline['commands'][number]): boolean {
  return command.type === 'WhileClause' || command.type === 'UntilClause'
    || command.type === 'CStyleForClause' || (command.type === 'ForClause' && command.select !== true);
}

function timedChunks(log: OutputLog): readonly BackgroundChunk[] {
  return log.entries().map((chunk) => ({ fd: chunk.fd, text: chunkText(chunk), at: chunk.at ?? 0 }));
}

function foregroundGroup(node: AndOrList): BraceGroup {
  return { type: 'BraceGroup', body: { type: 'CommandList', commands: [{ ...node, background: false }] }, redirections: [] };
}

/** True for a bare `true`/`:` (expectTrue) or `false` (!expectTrue) condition
 *  — an unconditional loop head like `while true`/`until false`. */
function isUnconditional(condition: CommandList, expectTrue: boolean): boolean {
  if (condition.commands.length !== 1) return false;
  const andOr = condition.commands[0];
  if (andOr.rest.length !== 0) return false;
  const pipeline = andOr.first;
  if (pipeline.commands.length !== 1 || !isPlainPipeline(pipeline)) return false;
  const cmd = pipeline.commands[0];
  if (cmd.type !== 'SimpleCommand' || cmd.words.length !== 1 || cmd.assignments.length !== 0) return false;
  const w = cmd.words[0];
  if (w.type !== 'LiteralWord') return false;
  return expectTrue ? (w.value === 'true' || w.value === ':') : w.value === 'false';
}

function isShellProgram(name: string): boolean {
  return ['bash', 'sh', 'dash'].includes(name.slice(name.lastIndexOf('/') + 1));
}

const ASSUMED_PROCESSOR_MS = 1;

function isEmptyPipeline(node: Pipeline): boolean {
  const [command] = node.commands;
  return node.commands.length === 1 && command.type === 'SimpleCommand'
    && command.words.length + command.assignments.length + command.redirections.length === 0;
}

function isLoneSimpleCommand(node: AndOrList): boolean {
  return node.rest.length === 0 && node.first.commands.length === 1 && node.first.commands[0].type === 'SimpleCommand';
}

function isReadonlyFailure(e: unknown): e is Error {
  return e instanceof Error && /^bash: .*: readonly variable$/.test(e.message);
}

function declarationCommand(name: string): DeclarationCommand | null {
  return name === 'local' || name === 'declare' || name === 'typeset' || name === 'readonly' || name === 'export' ? name : null;
}

function literalText(word: Word): string {
  return word.type === 'LiteralWord' ? word.value : '';
}

function literalHeadName(node: SimpleCommand): string {
  const head = node.words[0];
  return head && head.type === 'LiteralWord' ? head.value : '';
}


function escapeRegex(s: string): string {
  return s.replace(/[.+*?^${}()|[\]\\]/g, '\\$&');
}

