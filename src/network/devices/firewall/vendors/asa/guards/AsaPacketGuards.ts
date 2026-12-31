import { IP_PROTO_TCP, type IPv4Packet } from '../../../../../core/types';
import { clampSynMss } from '../../../../../ipsec/TcpMssClamper';
import type { IPv6Packet } from '../../../../../core/types';
import { FRAGMENT_DISCARDS, type FragmentDiscard, type FragmentLimits } from '../../../l3/FragmentReassembly';
import type { MssBounds } from '../../../pipeline/stages/coreStages';

export type ResetDirection = 'resetinbound' | 'resetoutbound';

export interface AsaFragmentSettings {
  readonly size: number;
  readonly chain: number;
  readonly timeout: number;
  readonly reassembly: 'virtual' | 'full';
}

export const DEFAULT_FRAGMENTS: AsaFragmentSettings = Object.freeze({ size: 200, chain: 24, timeout: 5, reassembly: 'virtual' });
export const DEFAULT_MSS: MssBounds = Object.freeze({ ceiling: 1380, floor: 0 });
export const TIMEWAIT_HOLD_SEC = 15;
const RESET_DEFAULTS: Readonly<Record<ResetDirection, boolean>> = Object.freeze({ resetinbound: false, resetoutbound: true });
export const RESET_DIRECTIONS = Object.keys(RESET_DEFAULTS) as readonly ResetDirection[];

export interface FragmentTally { assembled: number; readonly discards: Record<FragmentDiscard, number> }

const freshTally = (): FragmentTally => ({
  assembled: 0, discards: Object.fromEntries(FRAGMENT_DISCARDS.map((cause) => [cause, 0])) as Record<FragmentDiscard, number>,
});

export class AsaPacketGuards {
  readonly reversePath = new Set<string>();
  readonly reversePathDrops = new Map<string, number>();
  readonly withoutProxyArp = new Set<string>();
  mss: MssBounds = DEFAULT_MSS;
  holdsClosed = false;
  resetsOutside = false;
  private readonly resetsEverywhere: Record<ResetDirection, boolean> = { ...RESET_DEFAULTS };
  private readonly resetsOn: Record<ResetDirection, Map<string, boolean>> = { resetinbound: new Map(), resetoutbound: new Map() };
  private readonly fragments = new Map<string, AsaFragmentSettings>();
  private readonly tallies = new Map<string, FragmentTally>();

  countReversePath(nameif: string): void { this.reversePathDrops.set(nameif, (this.reversePathDrops.get(nameif) ?? 0) + 1); }

  fragmentsOn(nameif: string): AsaFragmentSettings { return this.fragments.get(nameif) ?? DEFAULT_FRAGMENTS; }

  setFragments(nameif: string, change: Partial<AsaFragmentSettings>): void { this.fragments.set(nameif, { ...this.fragmentsOn(nameif), ...change }); }

  fragmentLimits(nameif: string): FragmentLimits {
    const { size, chain, timeout, reassembly } = this.fragmentsOn(nameif);
    return { size, chain, timeoutMs: timeout * 1000, coalesces: reassembly === 'full' };
  }

  tally(nameif: string): FragmentTally {
    const known = this.tallies.get(nameif) ?? freshTally();
    this.tallies.set(nameif, known);
    return known;
  }

  forgetTally(nameif: string): void { this.tallies.delete(nameif); }

  setResets(direction: ResetDirection, nameif: string | undefined, on: boolean): void {
    if (nameif === undefined) { this.resetsEverywhere[direction] = on; this.resetsOn[direction].clear(); }
    else if (on === this.resetsEverywhere[direction]) this.resetsOn[direction].delete(nameif);
    else this.resetsOn[direction].set(nameif, on);
  }

  resets(direction: ResetDirection, nameif: string): boolean { return this.resetsOn[direction].get(nameif) ?? this.resetsEverywhere[direction]; }

  answersDenied(nameif: string, ingressLevel: number, egressLevel: number): boolean {
    return (ingressLevel <= egressLevel && this.resets('resetinbound', nameif)) || (ingressLevel >= egressLevel && this.resets('resetoutbound', nameif));
  }

  bounded6(packet: IPv6Packet): IPv6Packet { return clampSynMss(packet, this.mss.ceiling || Number.POSITIVE_INFINITY, this.mss.floor); }

  serviceLines(): string[] {
    return [
      ...RESET_DIRECTIONS.flatMap((direction) => [
        ...(this.resetsEverywhere[direction] === RESET_DEFAULTS[direction] ? [] : [`${this.resetsEverywhere[direction] ? '' : 'no '}service ${direction}`]),
        ...[...this.resetsOn[direction]].map(([nameif, on]) => `${on ? '' : 'no '}service ${direction} interface ${nameif}`),
      ]),
      ...(this.resetsOutside ? ['service resetoutside'] : []),
    ];
  }

  sysoptLines(): string[] {
    return [
      ...(this.holdsClosed ? ['sysopt connection timewait'] : []),
      ...(this.mss.ceiling === DEFAULT_MSS.ceiling ? [] : [`sysopt connection tcpmss ${this.mss.ceiling}`]),
      ...(this.mss.floor === DEFAULT_MSS.floor ? [] : [`sysopt connection tcpmss minimum ${this.mss.floor}`]),
      ...[...this.withoutProxyArp].map((nameif) => `sysopt noproxyarp ${nameif}`),
    ];
  }

  reversePathLines(): string[] { return [...this.reversePath].map((nameif) => `ip verify reverse-path interface ${nameif}`); }

  fragmentLines(): string[] {
    return [...this.fragments].flatMap(([nameif, set]) => [
      ...(['size', 'chain', 'timeout'] as const).filter((key) => set[key] !== DEFAULT_FRAGMENTS[key]).map((key) => `fragment ${key} ${set[key]} ${nameif}`),
      ...(set.reassembly === DEFAULT_FRAGMENTS.reassembly ? [] : [`fragment reassembly ${set.reassembly} ${nameif}`]),
    ]);
  }

  clear(section: 'ip' | 'fragment' | 'service' | 'sysopt'): void {
    if (section === 'ip') this.reversePath.clear();
    if (section === 'fragment') this.fragments.clear();
    if (section === 'sysopt') { this.mss = DEFAULT_MSS; this.holdsClosed = false; this.withoutProxyArp.clear(); }
    if (section !== 'service') return;
    for (const direction of RESET_DIRECTIONS) this.setResets(direction, undefined, RESET_DEFAULTS[direction]);
    this.resetsOutside = false;
  }
}

export const isTcp = (packet: { readonly type?: string }): packet is IPv4Packet => packet.type === 'ipv4' && (packet as IPv4Packet).protocol === IP_PROTO_TCP;
