import type { FragmentLimits } from './AsaFragments';
import { DEFAULT_HISTORY_DAYS } from './AsaLoginHistory';
import { AsaResets } from './AsaResets';

export type AliasMode = 'exec' | 'configure' | 'interface';
export interface CommandAlias { readonly mode: AliasMode; readonly alias: string; readonly original: string }

export type QuotaKind = 'aggregate' | 'ssh' | 'telnet' | 'user';
export const DEFAULT_AGGREGATE_QUOTA = 15;
export const DEFAULT_QUOTA = 5;

export const DEFAULT_ALIASES: readonly CommandAlias[] = ([['h', 'help'], ['lo', 'logout'], ['p', 'ping'], ['s', 'show']] as const).map(([alias, original]) => ({ mode: 'exec', alias, original }));
export const DEFAULT_MAXIMUM_SEGMENT = 1380;
export const DEFAULT_ARP_TIMEOUT_SEC = 14_400;

export class AsaHousekeeping {
  readonly aliases: CommandAlias[] = [];
  maximumSegment = DEFAULT_MAXIMUM_SEGMENT;
  minimumSegment = 0;
  arpTimeoutSec = DEFAULT_ARP_TIMEOUT_SEC;
  readonly fragments = new Map<string, Partial<FragmentLimits>>();
  readonly macAddresses = new Map<string, string>();
  readonly resets = new AsaResets();
  loginHistoryDays: number | null = DEFAULT_HISTORY_DAYS;
  readonly quotas = new Map<QuotaKind, number>();

  quota(kind: QuotaKind): number { return this.quotas.get(kind) ?? (kind === 'aggregate' ? DEFAULT_AGGREGATE_QUOTA : DEFAULT_QUOTA); }

  expand(line: string, mode: AliasMode | undefined): string {
    const [typed] = line.split(/\s+/, 1);
    const held = [...this.aliases, ...DEFAULT_ALIASES].find((each) => each.mode === mode && each.alias === typed.toLowerCase());
    return held === undefined ? line : `${held.original}${line.slice(typed.length)}`;
  }

  shownAliases(prefix: string, mode: AliasMode | undefined): readonly string[] {
    return [...this.aliases, ...DEFAULT_ALIASES].filter((each) => each.mode === mode && each.alias.startsWith(prefix)).map(({ alias, original }) => `*${alias}=${original}`);
  }
}
