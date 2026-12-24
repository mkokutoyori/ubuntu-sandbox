/**
 * PSCmdletRegistry — Plugin registry for ICmdlet implementations.
 *
 * Maps canonical cmdlet names and aliases → ICmdlet instances.
 * Lookup is always case-insensitive (PowerShell convention).
 *
 * Usage:
 *   const registry = new CmdletRegistry();
 *   registry.register(new WriteHostCmdlet());
 *   registry.registerAll(coreCmdlets());
 *   const cmdlet = registry.resolve('Write-Host'); // case-insensitive
 */

import type { ICmdlet } from '@/powershell/cmdlets/ICmdlet';

export class CmdletRegistry {
  /** name/alias (lowercase) → ICmdlet */
  private readonly map = new Map<string, ICmdlet>();

  constructor(
    private readonly parent: CmdletRegistry | null = null,
    private readonly available: (cmdlet: ICmdlet) => boolean = () => true,
  ) {}

  restrictedTo(available: (cmdlet: ICmdlet) => boolean): CmdletRegistry {
    return new CmdletRegistry(this, available);
  }

  /** Register a single cmdlet (and all its aliases). */
  register(cmdlet: ICmdlet): void {
    this.map.set(cmdlet.name.toLowerCase(), cmdlet);
    for (const alias of cmdlet.aliases) {
      this.map.set(alias.toLowerCase(), cmdlet);
    }
  }

  unregister(cmdlet: ICmdlet): void {
    this.map.delete(cmdlet.name.toLowerCase());
    for (const alias of cmdlet.aliases) this.map.delete(alias.toLowerCase());
  }

  /** Register multiple cmdlets at once. */
  registerAll(cmdlets: ICmdlet[]): void {
    for (const cmdlet of cmdlets) this.register(cmdlet);
  }

  /**
   * Resolve a cmdlet by name or alias (case-insensitive).
   * Returns null if not found, so callers can fall through to native dispatch.
   */
  resolve(name: string): ICmdlet | null {
    const found = this.lookUp(name);
    return found?.outsideSearchPath === true ? null : found;
  }

  private lookUp(name: string): ICmdlet | null {
    const found = this.map.get(name.toLowerCase()) ?? this.parent?.lookUp(name) ?? null;
    return found !== null && this.available(found) ? found : null;
  }

  resolveProgram(stem: string): ICmdlet | null {
    const cmdlet = this.lookUp(stem);
    return cmdlet?.nativeProgram === true ? cmdlet : null;
  }

  /** All registered canonical names (sorted, for Get-Command output). */
  list(): string[] {
    return this.cmdlets().map(cmdlet => cmdlet.name).sort();
  }

  /** All registered cmdlet instances (deduped, for Get-Alias / Get-Command). */
  cmdlets(): ICmdlet[] {
    const seen = new Set<string>();
    const out: ICmdlet[] = [];
    for (const cmdlet of [...this.map.values(), ...(this.parent?.cmdlets() ?? [])]) {
      if (!seen.has(cmdlet.name)) {
        seen.add(cmdlet.name);
        if (this.available(cmdlet) && cmdlet.outsideSearchPath !== true) out.push(cmdlet);
      }
    }
    return out;
  }

  /** Total number of registered cmdlet entries (names + aliases). */
  get size(): number {
    return this.map.size + (this.parent?.size ?? 0);
  }
}
