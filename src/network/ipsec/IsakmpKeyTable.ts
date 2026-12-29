import { slotOf, type SecretSlot } from '../core/secrets/SecretVault';
import { secretField, type SharedSecret } from '../core/secrets/SharedSecret';
import { IPAddress, type SubnetMask } from '../core/types';
import { addressMatch, remoteMatches } from './Ikev2Identity';

const ANY_PEER = '0.0.0.0';

export interface IsakmpKeyEntry {
  readonly identity: string;
  readonly byHostname: boolean;
  readonly mask?: SubnetMask;
  key: SharedSecret;
}

const identityOf = ({ byHostname, identity, mask }: IsakmpKeyEntry): string => {
  const prefix = mask?.toCIDR();
  return `${byHostname ? 'hostname' : 'address'} ${identity}${prefix === undefined || prefix === 32 || prefix === 0 ? '' : ` ${mask}`}`;
};

function precision(entry: IsakmpKeyEntry, address: string): number {
  if (entry.identity === ANY_PEER) return 0;
  const network = entry.byHostname || entry.mask === undefined ? null : IPAddress.tryParse(entry.identity);
  if (network === null) return -1;
  const match = addressMatch(network, entry.mask);
  return match.kind === 'address' && remoteMatches(match, { kind: 'address', value: address }) ? match.mask.toCIDR() : -1;
}

export class IsakmpKeyTable implements Iterable<IsakmpKeyEntry> {
  private readonly entries = new Map<string, IsakmpKeyEntry>();

  get size(): number { return this.entries.size; }

  set(entry: IsakmpKeyEntry): void { this.entries.set(identityOf(entry), entry); }

  remove(identity: string): void {
    for (const [name, entry] of this.entries) if (entry.identity === identity) this.entries.delete(name);
  }

  find(candidates: readonly string[]): SharedSecret | undefined {
    const entries = [...this.entries.values()];
    for (const candidate of candidates) {
      const exact = entries.find(({ identity, mask }) => (mask === undefined || mask.toCIDR() === 32) && identity.toLowerCase() === candidate.toLowerCase());
      if (exact) return exact.key;
    }
    const covering = entries.flatMap((entry) => candidates.map((candidate) => ({ entry, bits: precision(entry, candidate) })))
      .filter(({ bits }) => bits >= 0).sort((a, b) => b.bits - a.bits);
    return covering[0]?.entry.key;
  }

  secretSlots(owner: string): SecretSlot[] { return [...this].map((entry) => slotOf(`${owner}:${entry.identity}`, entry, 'key')); }

  globalLines(): string[] { return [...this].map((entry) => `crypto isakmp key ${secretField(entry.key)} ${identityOf(entry)}`); }

  keyringLines(): string[] { return [...this].map((entry) => ` pre-shared-key ${identityOf(entry)} key ${secretField(entry.key)}`); }

  [Symbol.iterator](): Iterator<IsakmpKeyEntry> { return this.entries.values(); }
}
