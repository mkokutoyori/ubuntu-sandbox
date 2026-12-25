/**
 * AbstractShell — the Template-Method base class every concrete shell
 * extends.
 *
 * Why a base class? Almost every shell, regardless of vendor, has the
 * same surface for the things a terminal driver needs:
 *   - prompt rendering
 *   - history (Up/Down arrows)
 *   - vendor-neutral key actions (Ctrl+C cancels, Ctrl+L clears,
 *     Ctrl+D ends the shell)
 *   - lifecycle hooks (activate/pause/resume/deactivate/dispose)
 *
 * What changes between shells is ONLY the actual command dispatch and
 * the prompt string — those are abstract here. Tab-completion and
 * special-line recognition (`exit`, `clear`, …) have sane defaults the
 * subclass can override.
 *
 * Design pattern: **Template Method** — `processLine` orchestrates the
 * pipeline (history → exit gate → clear-screen gate → dispatch) and
 * delegates the variable bit (`dispatch`) to subclasses. Same for
 * `classifyKey`.
 */

import { oracleWantedBy } from '@/adapters/oracle/OraclePlatform';
import type { Equipment } from '@/network';
import type {
  IShell, ShellConnection, ShellKeyEvent, ShellLineResult, ShellSpecialAction,
} from './IShell';
import { ShellContext } from './ShellContext';
import { ShellFactory } from './ShellFactory';
import { nextLineId } from '@/terminal/sessions/TerminalSession';
import { parseAnsiToSegments } from '@/terminal/core/OutputFormatter';
import type { RichOutputLine, LineType } from '@/terminal/core/types';
import {
  PromiseInputBroker, NULL_INPUT_HOST,
  type InputBroker, type InputHost,
} from './input';

export interface AbstractShellOptions {
  readonly device: Equipment;
  readonly user: string;
  readonly context: ShellContext;
  /** Optional parent shell — set when this shell is nested under another. */
  readonly parent?: IShell | null;
  /**
   * How this shell is being driven. Defaults to `console` when omitted,
   * which matches the pre-existing behaviour of every legacy spawn site.
   */
  readonly connection?: ShellConnection;
}

export function launchEnvironment(opts: AbstractShellOptions): (name: string) => string | undefined {
  if (opts.context.env.size > 0) return (name) => opts.context.env.get(name);
  const device = opts.device as { editorEnvironmentVariable?: (name: string) => string | null };
  return (name) => device.editorEnvironmentVariable?.(name) ?? undefined;
}

export abstract class AbstractShell implements IShell {
  /** Stable identifier — `bash`, `cmd`, `powershell`, … */
  abstract readonly kind: string;

  readonly device: Equipment;
  readonly user: string;
  readonly context: ShellContext;
  readonly connection: ShellConnection;
  protected parent: IShell | null;

  /** Words that, when typed alone, unwind this shell — defaults are POSIX. */
  protected exitWords: ReadonlySet<string> = new Set(['exit', 'logout']);

  /**
   * Aliases for "wipe the screen now" — empty by default. Each vendor
   * subclass declares the words IT recognises, so cmd does not accept
   * the bash `clear` and bash does not accept the cmd `cls`. Real shells
   * are strict about this; the simulator must mirror it.
   */
  protected clearWords: ReadonlySet<string> = new Set();
  protected eofEndsSession = true;
  protected passesTypedLines = false;

  /** Whether this shell has been disposed (idempotency guard). */
  private _disposed = false;

  /** True between `activate()` and `deactivate()`. */
  private _active = false;

  private _broker: PromiseInputBroker = new PromiseInputBroker(NULL_INPUT_HOST);

  constructor(opts: AbstractShellOptions) {
    this.device = opts.device;
    this.user = opts.user;
    this.context = opts.context;
    this.parent = opts.parent ?? null;
    this.connection = opts.connection ?? 'console';
  }

  setInputHost(host: InputHost): void {
    this._broker.rebindHost(host);
  }

  get input(): InputBroker { return this._broker; }

  // ─── Required hooks ────────────────────────────────────────────────

  abstract getPrompt(): string;

  /**
   * Vendor-specific dispatch. Receives the raw trimmed line (already
   * non-empty, not an exit word, not a clear word). Returns the
   * vendor's output and optionally a child shell to push.
   */
  protected abstract dispatch(line: string): Promise<ShellLineResult> | ShellLineResult;

  protected awaitsMoreInput(): boolean { return false; }

  // ─── Defaultable hooks ─────────────────────────────────────────────

  /** Lines printed when this shell is activated. Default: none. */
  getActivationBanner(): readonly string[] { return []; }

  /** Lines printed when this shell is deactivated. Default: none. */
  getDeactivationBanner(): readonly string[] { return []; }

  /**
   * Tab-completion candidates. Default delegates to the underlying
   * device's `getCompletions(line)` if present — concrete subclasses can
   * override to enrich with shell-specific candidates (cmdlets, etc.).
   */
  getCompletions(line: string): readonly string[] {
    const dev = this.device as unknown as { getCompletions?: (p: string) => string[] };
    return dev.getCompletions ? dev.getCompletions(line) : [];
  }

  // ─── Lifecycle ─────────────────────────────────────────────────────

  activate(): void { this._active = true; this.onActivate(); }
  pause(): void { this.onPause(); }
  resume(): void { this.onResume(); }

  consumeResumeOutput(): readonly string[] { return []; }

  protected openOsShell(): IShell | null {
    const kind = this.device.getOSType() === 'windows' ? 'cmd' : 'bash';
    return ShellFactory.tryCreateChild(kind, { device: this.device, user: this.user, parent: this });
  }
  deactivate(): void { this._active = false; this.onDeactivate(); }
  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this.onDispose();
  }

  /** Subclass extension points — default no-ops. */
  protected onActivate(): void {}
  protected onPause(): void {}
  protected onResume(): void {}
  protected onDeactivate(): void {}
  protected onDispose(): void {}

  get isActive(): boolean { return this._active; }
  get isDisposed(): boolean { return this._disposed; }

  // ─── Template-method pipeline ──────────────────────────────────────

  /**
   * Process a line by walking the standard pipeline:
   *   1. History push (non-empty, non-duplicate)
   *   2. Empty → just a fresh prompt
   *   3. Exit word → unwind
   *   4. Clear word → wipe screen, no dispatch
   *   5. Otherwise → vendor dispatch
   */
  async processLine(line: string): Promise<ShellLineResult> {
    const trimmed = line.trim();
    const continuing = this.awaitsMoreInput();

    this.context.pushHistory(trimmed);

    if (!trimmed && !continuing) return { output: [] };

    const lower = trimmed.toLowerCase();

    if (!continuing && this.exitWords.has(lower)) {
      return { output: this.getDeactivationBanner().slice(), exit: true };
    }

    if (!continuing && this.clearWords.has(lower)) {
      return { output: [], clearScreen: true };
    }

    const oracle = oracleWantedBy(trimmed);
    if (oracle !== null) await oracle;

    const result = await this.dispatch(this.passesTypedLines ? line.replace(/\r?\n$/, '') : trimmed);
    // Normalise the readonly contract — never mutate the caller's array.
    const output = result.output ?? [];
    // Default styling: every shell emits pre-parsed segments so cross-
    // vendor display works without the host terminal guessing. Subclasses
    // can override by returning their own `styledOutput`; ANSI-emitting
    // shells like bash do this for finer control. For plain-text shells
    // (sqlplus, rman, sftp, cmd, powershell, IOS, VRP) we synthesize a
    // single-segment line per output row so an SSH push to a foreign
    // host terminal renders correctly anyway.
    const styledOutput = result.styledOutput ?? this.synthesizeStyledOutput(output);
    return {
      output,
      styledOutput,
      childShell: result.childShell,
      exit: result.exit,
      clearScreen: result.clearScreen,
      suppressPrompt: result.suppressPrompt,
      pendingInput: result.pendingInput,
      exitCode: result.exitCode,
    };
  }

  /**
   * Convert a plain-string output buffer into pre-styled RichOutputLines.
   * ANSI escapes (if any) are parsed; otherwise a single neutral segment
   * is produced per line. Subclasses that need vendor-specific colouring
   * (PowerShell ps-header, Cisco error highlighting, …) should override
   * `dispatch` and populate `styledOutput` themselves.
   */
  protected synthesizeStyledOutput(
    output: readonly string[],
    lineType: LineType = 'output',
  ): RichOutputLine[] {
    return output.map((line) => ({
      id: nextLineId(),
      segments: parseAnsiToSegments(line),
      lineType,
    }));
  }

  /**
   * Map a keystroke to a vendor-neutral action. Subclasses extend
   * `extraKeyMappings` to add their own (e.g. Cisco's `Ctrl+Z` ⇒ end).
   */
  classifyKey(e: ShellKeyEvent): ShellSpecialAction {
    if (e.ctrlKey && e.key === 'c') return { kind: 'cancel' };
    if (e.ctrlKey && e.key === 'l') return { kind: 'clear-screen' };
    if (e.ctrlKey && e.key === 'd') return this.eofEndsSession ? { kind: 'eof' } : { kind: 'none' };
    if (e.key === 'ArrowUp') return { kind: 'history-prev' };
    if (e.key === 'ArrowDown') return { kind: 'history-next' };
    return this.extraKeyMappings(e);
  }

  /** Hook for vendor-specific extra key mappings. Default: nothing. */
  protected extraKeyMappings(_e: ShellKeyEvent): ShellSpecialAction {
    return { kind: 'none' };
  }
}
