/**
 * PSEnvironment — Lexical scope chain for PowerShell variables.
 *
 * PowerShell scoping rules:
 *   - Read walks up the parent chain (child sees parent variables).
 *   - Write creates or updates in the current scope only (no implicit parent mutation).
 *   - Explicit scope modifiers ($global:, $script:, $local:) are resolved here.
 *   - $env: variables are stored in a dedicated env map on the root scope.
 */

import { asHashtable } from './PSHashtable';

export type PSValue =
  | null
  | undefined
  | boolean
  | number
  | string
  | PSValue[]
  // A recursive Record<string, PSValue> trips TS's circular-alias check
  // (mapped-type instantiation, unlike arrays/functions, isn't deferred) -
  // an inline index signature is structurally identical and legal here.
  | { [key: string]: PSValue }
  | ((...args: PSValue[]) => PSValue)
  | object;

export class PSEnvironment {
  private readonly vars = new Map<string, PSValue>();
  private readonly spelled = new Map<string, string>();
  private readonly parent: PSEnvironment | null;
  private readonly constraints = new Map<string, string[]>();
  private readonly emptyResults = new Set<string>();

  constructor(parent: PSEnvironment | null = null) {
    this.parent = parent;
  }

  // ─── Scope Factory ──────────────────────────────────────────────────────

  /** Creates a child scope for function/block invocation. */
  createChild(): PSEnvironment {
    return new PSEnvironment(this);
  }

  private scriptScopeMarker = false;

  markScriptScope(): void {
    this.scriptScopeMarker = true;
  }

  scriptScope(): PSEnvironment {
    if (this.scriptScopeMarker || this.parent === null) return this;
    return this.parent.scriptScope();
  }

  /** Returns the root (global) scope. */
  root(): PSEnvironment {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let scope: PSEnvironment = this;
    while (scope.parent !== null) scope = scope.parent;
    return scope;
  }

  // ─── Read ────────────────────────────────────────────────────────────────

  /**
   * Reads a variable.  Walks up parent scopes.
   * Returns `undefined` when not found (PowerShell returns $null for unset
   * variables but we keep undefined so callers can distinguish "not set").
   */
  get(name: string): PSValue {
    const key = name.toLowerCase();
    if (this.vars.has(key)) return this.vars.get(key)!;
    if (this.parent !== null) return this.parent.get(key);
    return undefined;
  }

  setEmptyResult(name: string): void {
    this.set(name, null);
    this.emptyResults.add(name.toLowerCase());
  }

  holdsEmptyResult(name: string): boolean {
    const key = name.toLowerCase();
    if (this.vars.has(key)) return this.emptyResults.has(key);
    return this.parent !== null && this.parent.holdsEmptyResult(key);
  }

  /** Reads from the global scope regardless of current depth. */
  getGlobal(name: string): PSValue {
    return this.root().get(name);
  }

  // ─── Write ───────────────────────────────────────────────────────────────

  /**
   * Writes to the current scope.
   * This matches PowerShell's default behaviour: assignments create a
   * local copy and never mutate parent scopes.
   */
  set(name: string, value: PSValue): void {
    const key = name.toLowerCase();
    this.vars.set(key, value);
    this.emptyResults.delete(key);
    if (!this.spelled.has(key)) this.spelled.set(key, name);
  }

  /** Writes to the global (root) scope. */
  setGlobal(name: string, value: PSValue): void {
    this.root().set(name, value);
  }

  /**
   * Updates an existing variable in the nearest scope that owns it.
   * If the variable doesn't exist anywhere, creates it in the current scope.
   * Used for `+=`, `-=`, `++`, `--` and other in-place modifications.
   */
  update(name: string, value: PSValue): void {
    const key = name.toLowerCase();
    // Walk up to find owning scope
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let scope: PSEnvironment | null = this;
    while (scope !== null) {
      if (scope.vars.has(key)) {
        scope.vars.set(key, value);
        scope.emptyResults.delete(key);
        return;
      }
      scope = scope.parent;
    }
    // Not found anywhere — create in current scope
    this.set(name, value);
  }

  constrain(name: string, typeNames: string[]): void {
    this.constraints.set(name.toLowerCase(), typeNames);
  }

  constraintOf(name: string): string[] | undefined {
    const key = name.toLowerCase();
    const found = this.constraints.get(key);
    if (found !== undefined) return found;
    if (this.vars.has(key)) return undefined;
    return this.parent?.constraintOf(key);
  }

  /** Removes a variable from the current scope (mimics Remove-Variable). */
  delete(name: string): void {
    const key = name.toLowerCase();
    this.vars.delete(key);
    this.spelled.delete(key);
  }

  /** Removes a variable from whichever scope owns it. */
  deleteInScope(name: string): void {
    const key = name.toLowerCase();
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let scope: PSEnvironment | null = this;
    while (scope !== null) {
      if (scope.vars.has(key)) { scope.vars.delete(key); scope.spelled.delete(key); return; }
      scope = scope.parent;
    }
  }

  // ─── Existence Check ─────────────────────────────────────────────────────

  has(name: string): boolean {
    const key = name.toLowerCase();
    if (this.vars.has(key)) return true;
    if (this.parent !== null) return this.parent.has(key);
    return false;
  }

  private spellings(): Map<string, string> {
    const seen = this.parent?.spellings() ?? new Map<string, string>();
    for (const key of this.vars.keys()) seen.set(key, this.spelled.get(key) ?? key);
    return seen;
  }

  names(): string[] {
    return [...this.spellings().values()];
  }

  // ─── Snapshot (for debugging / testing) ─────────────────────────────────

  /** Returns all variables visible from this scope (current + ancestors). */
  snapshot(): Record<string, PSValue> {
    const result: Record<string, PSValue> = this.parent ? this.parent.snapshot() : {};
    for (const [k, v] of this.vars) result[k] = v;
    return result;
  }
}

// ─── Built-in Variable Initialiser ───────────────────────────────────────────

export const POWERSHELL_PROCESS_ID = 1234;
export const POWERSHELL_HOME = 'C:\\Program Files\\PowerShell\\7';
export const POWERSHELL_HOST_APPLICATION = `${POWERSHELL_HOME}\\pwsh.exe`;

const CLIENT_RELEASE = '10.0.22631';

export function psVersionTable(release = CLIENT_RELEASE): Record<string, PSValue> {
  const version = {
    Major: 7, Minor: 6, Patch: 0, PreReleaseLabel: null, BuildLabel: null,
    toString() { return '7.6.0'; },
  } as unknown as PSValue;
  return asHashtable({
    PSVersion: version,
    PSEdition: 'Core',
    GitCommitId: '7.6.0',
    PSCompatibleVersions: ['1.0', '2.0', '3.0', '4.0', '5.0', '5.1', '6.0', '7.0'],
    SerializationVersion: '1.1.0.1',
    PSRemotingProtocolVersion: '2.3',
    WSManStackVersion: '3.0',
    Platform: 'Win32NT',
    OS: `Microsoft Windows ${release}`,
  } as Record<string, PSValue>);
}

export function seedProfilePaths(env: PSEnvironment, userProfile: string): void {
  env.set('HOME', userProfile);
  env.set('PROFILE', `${userProfile}\\Documents\\PowerShell\\Microsoft.PowerShell_profile.ps1`);
}

/** Seeds the global scope with PowerShell built-in automatic variables. */
export function seedBuiltins(env: PSEnvironment, userProfile = 'C:\\Users\\User'): void {
  env.set('true',  true);
  env.set('false', false);
  env.set('null',  null);

  env.set('PSVersionTable', psVersionTable());
  env.set('IsWindows', true);
  env.set('IsLinux', false);
  env.set('IsMacOS', false);
  env.set('IsCoreCLR', true);
  env.set('PSUICulture', 'en-US');

  env.set('PSScriptRoot', '');
  env.set('PSCommandPath', '');
  env.set('MyInvocation', {} as Record<string, PSValue>);
  env.set('args', [] as PSValue[]);
  env.set('input', null);

  // $? — last command success status
  env.set('?', true);

  // $LASTEXITCODE — exit code of last native command
  env.set('LASTEXITCODE', 0);

  // $Error — accumulates error records
  env.set('Error', [] as PSValue[]);

  // Preference variables — default values of PowerShell 7
  env.set('ErrorActionPreference', 'Continue');
  env.set('VerbosePreference',     'SilentlyContinue');
  env.set('DebugPreference',       'SilentlyContinue');
  env.set('WarningPreference',     'Continue');
  env.set('ConfirmPreference',     'High');
  env.set('WhatIfPreference',      false);
  env.set('InformationPreference', 'SilentlyContinue');
  env.set('ProgressPreference',    'Continue');

  // Automatic path variables (generic defaults; host overrides via envVarHook)
  seedProfilePaths(env, userProfile);
  env.set('PSHOME',  POWERSHELL_HOME);

  // Process / context automatic variables
  env.set('PID', POWERSHELL_PROCESS_ID as PSValue);
  env.set('ExecutionContext', { SessionState: { Path: { CurrentLocation: { Path: 'C:\\' } } } } as unknown as PSValue);
  env.set('MyInvocation', { MyCommand: { Name: '<ScriptBlock>' } } as unknown as PSValue);
  env.set('PWD', { Path: 'C:\\', ProviderPath: 'C:\\', Provider: 'FileSystem' } as unknown as PSValue);
}
