/**
 * ICmdlet — Command pattern interface for PowerShell cmdlets.
 *
 * Every cmdlet is a self-contained class that implements this interface.
 * The CmdletRegistry maps names and aliases to ICmdlet instances at startup.
 * Adding a new cmdlet never requires modifying existing code (Open/Closed Principle).
 */

import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { CmdletContext } from './CmdletContext';

/** Where a parameter's completions come from. `path` defers to the shell, which alone knows the session's current directory. */
export type ParameterValueKind =
  | 'path'
  | 'directory'
  | 'interfaceAlias'
  | 'interfaceIndex'
  | 'addressFamily'
  | 'serviceName'
  | 'processName'
  | 'localUser'
  | 'firewallProfile';

export interface ICmdlet {
  /** Canonical lowercase name (e.g. 'get-content'). */
  readonly name: string;

  /**
   * Additional names that resolve to this cmdlet (all lowercase).
   * e.g. ['cat', 'type', 'gc'] for get-content.
   */
  readonly aliases: readonly string[];

  /**
   * Canonical PascalCase display name surfaced by `Get-Command` (e.g.
   * `Get-ChildItem` for the registry key `get-childitem`). Cmdlets with
   * compound nouns or unusual casing (PSDrive, NetIPAddress, CimInstance,
   * ...) should declare this so the discovery view stays consistent
   * without a central naming dictionary. When omitted, Get-Command falls
   * back to a simple per-segment capitalize-first algorithm.
   */
  readonly displayName?: string;

  /** Optional one-line summary surfaced by `Get-Help <Name>` / `Get-Command`. */
  readonly description?: string;

  readonly relaysBlockOutput?: boolean;

  /**
   * Declares that each pipeline item's properties bind to this cmdlet's
   * own parameters by name, the way a real cmdlet's
   * `ValueFromPipelineByPropertyName` does — `Import-Csv x.csv |
   * New-ADUser` runs the cmdlet once per row. A cmdlet that reads
   * `ctx.pipeInput` itself must NOT declare it: the runtime would fan the
   * pipeline out before the body ever saw it.
   */
  readonly nativeProgram?: true;
  readonly outsideSearchPath?: true;
  readonly pipelineByPropertyName?: true;
  readonly pipelineByValue?: string;

  /** Optional source/module label surfaced by `Get-Command` ("Source"). */
  readonly module?: string;
  readonly requiresInstalledModule?: true;

  /**
   * Declared parameter names (without the leading dash, canonical case)
   * for `-<Tab>` completion — e.g. ['Name', 'Id', 'IncludeUserName'].
   * Open/closed: a cmdlet opts in by declaring this; the shell always
   * layers PowerShell's common parameters on top, so omitting it just
   * means only the common parameters complete.
   */
  readonly parameters?: readonly string[];
  readonly dynamicParameters?: readonly string[];
  readonly closedParameterSet?: true;
  readonly parameterAliases?: Readonly<Record<string, string>>;
  /**
   * What a given parameter's VALUE is drawn from, so `-InterfaceAlias <Tab>`
   * offers this machine's adapters instead of falling through to file names.
   * Open/closed like `parameters`: a cmdlet opts in, and a parameter with no
   * kind keeps the shell's default behaviour.
   */
  readonly parameterValues?: Readonly<Record<string, ParameterValueKind>>;

  /** Parameters (canonical case) that PowerShell 7 does not have and that are refused with the binding error. */
  readonly absentParameters?: readonly string[];

  /**
   * Parameters (canonical case) that take no value. The parser cannot know it and hands
   * the next word to the switch; the dispatcher gives that word back to the positionals.
   */
  readonly reportsExitCode?: boolean;

  readonly switchParameters?: readonly string[];

  readonly booleanParameters?: readonly string[];

  readonly supportsShouldProcess?: true;

  whatIfTarget?(ctx: CmdletContext): string;

  /**
   * Execute the cmdlet and return a value (or null/void).
   * To write multiple values to the output stream, call ctx.emit() for each.
   * The return value is treated as the pipeline output of this cmdlet.
   */
  execute(ctx: CmdletContext): PSValue;
}
