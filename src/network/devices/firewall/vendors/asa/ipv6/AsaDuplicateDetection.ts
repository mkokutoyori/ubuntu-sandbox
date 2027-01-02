import type { IPv6Address, MACAddress } from '../../../../../core/types';

export type WithheldState = 'TENTATIVE' | 'DUPLICATE';
export type AddressState = 'UNIQUE' | WithheldState;

export interface WithheldAddress { readonly address: IPv6Address; readonly length: number; readonly state: WithheldState }

interface Check { sent: number; state: AddressState; stop?: () => void }

export interface DuplicateDetectionDeps {
  usable(iface: string): boolean;
  attempts(iface: string): number;
  intervalMs(iface: string): number;
  holderOf(iface: string, address: IPv6Address): MACAddress | undefined;
  after(milliseconds: number, run: () => void): () => void;
  conflicted(iface: string, address: IPv6Address, holder: MACAddress): void;
  settled(iface: string): void;
}

const keyOf = (address: IPv6Address): string => address.withScopeId(null).toString();

export class AsaDuplicateDetection {
  private readonly checks = new Map<string, Map<string, Check>>();

  constructor(private readonly deps: DuplicateDetectionDeps) {}

  stateOf(iface: string, address: IPv6Address): AddressState {
    if (this.deps.attempts(iface) === 0 || !this.deps.usable(iface)) return 'UNIQUE';
    const here = this.checks.get(iface) ?? new Map<string, Check>();
    this.checks.set(iface, here);
    const known = here.get(keyOf(address));
    if (known !== undefined) return known.state;
    const check: Check = { sent: 0, state: 'TENTATIVE' };
    here.set(keyOf(address), check);
    this.solicit(iface, address, check);
    return check.state;
  }

  tests(iface: string, address: IPv6Address): boolean { return this.checks.get(iface)?.get(keyOf(address))?.state === 'TENTATIVE'; }

  contested(iface: string, address: IPv6Address, holder: MACAddress): void {
    const check = this.checks.get(iface)?.get(keyOf(address));
    if (check?.state !== 'TENTATIVE') return;
    this.refuse(iface, address, check, holder);
    this.deps.settled(iface);
  }

  retain(iface: string, addresses: readonly IPv6Address[]): void {
    const wanted = new Set(addresses.map(keyOf));
    for (const [key, check] of this.checks.get(iface) ?? []) {
      if (wanted.has(key)) continue;
      check.stop?.();
      this.checks.get(iface)!.delete(key);
    }
  }

  forget(iface: string): void { this.retain(iface, []); }

  private refuse(iface: string, address: IPv6Address, check: Check, holder: MACAddress): void {
    check.stop?.();
    check.state = 'DUPLICATE';
    this.deps.conflicted(iface, address, holder);
  }

  private solicit(iface: string, address: IPv6Address, check: Check): void {
    check.sent++;
    const holder = this.deps.holderOf(iface, address);
    if (holder !== undefined) this.refuse(iface, address, check, holder);
    else if (check.sent >= this.deps.attempts(iface)) check.state = 'UNIQUE';
    else {
      check.stop = this.deps.after(this.deps.intervalMs(iface), () => {
        this.solicit(iface, address, check);
        if (check.state !== 'TENTATIVE') this.deps.settled(iface);
      });
    }
  }
}
