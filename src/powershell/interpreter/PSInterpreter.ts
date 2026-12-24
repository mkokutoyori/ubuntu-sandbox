/**
 * PSInterpreter — Thin facade over PSRuntime.
 *
 * Preserves the exact public API used by tests and PowerShellSubShell:
 *   - new PSInterpreter()              — standalone, no device (NULL_PROVIDERS)
 *   - new PSInterpreter(providers)     — device-backed (WindowsPSProviders)
 *   - interp.execute(code): string
 *   - interp.executeInteractive(code): string
 *   - interp.getVariable(name): PSValue
 *   - interp.setVariable(name, value): void
 *   - interp.testPathHook
 *   - interp.envVarHook
 *
 * Internally delegates to PSRuntime. Providers are optional so the
 * standalone interpreter (no Windows device) keeps working unchanged.
 */

import { PSRuntime, PSRuntimeError, type RemoteScript, type RemoteStreamItem } from '@/powershell/runtime/PSRuntime';
import { CmdletRegistry }            from '@/powershell/runtime/PSCmdletRegistry';
import { nullProviders }            from '@/powershell/providers/NullProviders';
import type { PSProviders }          from '@/powershell/providers/PSProviders';
import { registerCoreCmdlets }       from '@/powershell/cmdlets/core/index';
import type { PSValue }              from '@/powershell/runtime/PSEnvironment';
import { AwaitedWork, type NativeResult } from '@/powershell/nativeAsync';
import type { ParameterValueKind } from '@/powershell/cmdlets/ICmdlet';

// Re-export PSRuntimeError so existing imports like
// `import { PSRuntimeError } from '@/powershell/interpreter/PSInterpreter'`
// continue to work without change.
export { PSRuntimeError };

// Lazy singletons: one registry per Windows edition, shared across all
// PSInterpreter instances of that edition (avoids re-registering on every
// `new PSInterpreter()`). Standalone interpreters (no device) get the full
// set so language-level tests keep every cmdlet available.
let _sharedRegistry: CmdletRegistry | null = null;
let _clientRegistry: CmdletRegistry | null = null;
function getSharedRegistry(): CmdletRegistry {
  if (!_sharedRegistry) {
    _sharedRegistry = new CmdletRegistry();
    registerCoreCmdlets(_sharedRegistry);
  }
  return _sharedRegistry;
}
function getClientRegistry(): CmdletRegistry {
  if (!_clientRegistry) {
    _clientRegistry = new CmdletRegistry();
    registerCoreCmdlets(_clientRegistry, { includeServerCmdlets: false });
  }
  return _clientRegistry;
}

export function createClientCmdletOverlay(): CmdletRegistry {
  return new CmdletRegistry(getClientRegistry());
}

export interface PSInterpreterOptions {
  /** The device's own registry overlay (client edition): modules added to it reach every interpreter of that device. */
  registry?: CmdletRegistry;
  /** Windows edition of the hosting device — 'client' hides Server-only cmdlets. */
  edition?: 'client' | 'server';
}

export class PSInterpreter {
  private readonly runtime: PSRuntime;

  private readonly registry: CmdletRegistry;

  constructor(providers: PSProviders = nullProviders(), opts: PSInterpreterOptions = {}) {
    this.registry = opts.edition === 'client' ? opts.registry ?? createClientCmdletOverlay() : getSharedRegistry();
    this.runtime = new PSRuntime(this.registry, providers, undefined);
    // Register a stub script for dot-sourcing tests
    this.runtime.registerScript('script.ps1', '$someVarFromScript = "dotSourced"');
  }

  /** Register a simulated script file for dot-sourcing (`. "path.ps1"`). */
  registerScript(path: string, content: string): void {
    this.runtime.registerScript(path, content);
  }

  typedCommandName(lowerName: string): string { return this.runtime.typedCommandName(lowerName); }

  // ── Public API (unchanged) ─────────────────────────────────────────────────

  execute(code: string): string {
    return this.runtime.execute(code);
  }

  executeInteractive(code: string): string {
    return this.runtime.executeInteractive(code);
  }

  beginProcess(code: string, fromFile: boolean): void { this.runtime.beginProcess(code, fromFile); }

  processExitCode(failure: unknown): number { return this.runtime.processExitCode(failure); }

  beginInteractive(code: string): void { this.runtime.beginInteractive(code); }

  resumeInteractive(): string { return this.runtime.resumeInteractive(); }

  describeFailure(error: unknown): string { return this.runtime.describeFailure(error); }

  provideNativeResult(result: NativeResult): void { this.runtime.provideNativeResult(result); }

  awaitsBareCommand(): boolean { return this.runtime.awaitsBareCommand(); }

  shownBeforeFailure(): string { return this.runtime.shownBeforeFailure(); }

  stopPipeline(): string {
    return this.runtime.stopPipeline();
  }

  async settleAwaited(step: unknown): Promise<boolean> {
    if (!(step instanceof AwaitedWork)) return false;
    this.runtime.provideAwaited(step.key, await step.work());
    return true;
  }

  getVariable(name: string): PSValue {
    return this.runtime.getVariable(name);
  }

  setVariable(name: string, value: PSValue): void {
    this.runtime.setVariable(name, value);
  }

  adoptUserProfile(path: string): void { this.runtime.adoptUserProfile(path); }

  beginInvocation(request: RemoteScript): void { this.runtime.beginInvocation(request); }

  resumeInvocation(): RemoteStreamItem[] { return this.runtime.resumeInvocation(); }

  foreignLocation(): string | null {
    return this.runtime.locations.foreign;
  }

  hasUserPrompt(): boolean {
    return this.runtime.hasUserPrompt();
  }

  userPrompt(): string {
    return this.runtime.userPrompt();
  }

  /** All completable command names + aliases (for Tab completion). */
  listCommandNames(): string[] {
    return this.runtime.listCommandNames();
  }

  /** Variable names currently in scope (for `$x<Tab>`). */
  listVariableNames(): string[] {
    return this.runtime.listVariableNames();
  }

  /** Declared parameters for a cmdlet/alias (for `-<Tab>`). */
  getParameterValueKind(command: string, parameter: string): ParameterValueKind | null {
    return this.runtime.getParameterValueKind(command, parameter);
  }

  getParameterValues(kind: ParameterValueKind): string[] {
    return this.runtime.getParameterValues(kind);
  }

  getPositionalValueKind(command: string): ParameterValueKind | null {
    return this.runtime.getPositionalValueKind(command);
  }

  getCommandParameters(name: string): string[] {
    return this.runtime.getCommandParameters(name);
  }

  // ── Hooks (forwarded to the runtime) ──────────────────────────────────────

  expandInterpolation(raw: string): string {
    return this.runtime.expandInterpolation(raw);
  }

  get testPathHook(): ((path: string) => boolean) | null {
    return this.runtime.testPathHook;
  }
  set testPathHook(fn: ((path: string) => boolean) | null) {
    this.runtime.testPathHook = fn;
  }

  get envVarHook(): ((name: string) => string | null) | null {
    return this.runtime.envVarHook;
  }
  set envVarHook(fn: ((name: string) => string | null) | null) {
    this.runtime.envVarHook = fn;
  }

  get historyHook(): (() => readonly string[]) | null {
    return this.runtime.historyHook;
  }
  set historyHook(fn: (() => readonly string[]) | null) {
    this.runtime.historyHook = fn;
  }
}
