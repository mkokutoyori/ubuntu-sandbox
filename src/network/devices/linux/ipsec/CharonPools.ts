import { IPAddress } from '../../../core/types';

interface Lease {
  readonly identity: string;
  readonly address: IPAddress;
  online: number;
}

const ADDRESS_COLUMN = 15;

export class AddressPool {
  private readonly leases: Lease[] = [];

  private constructor(readonly name: string, private readonly base: number, readonly size: number) {}

  static parse(name: string): AddressPool | null {
    const range = /^(\S+)-(\S+)$/.exec(name);
    if (range !== null) {
      const from = IPAddress.tryParse(range[1])?.toUint32();
      const to = IPAddress.tryParse(range[2])?.toUint32();
      return from === undefined || to === undefined || to < from ? null : new AddressPool(name, from, to - from + 1);
    }
    const [address, bits] = name.split('/');
    const base = IPAddress.tryParse(address)?.toUint32();
    const prefix = bits === undefined ? 32 : Number(bits);
    if (base === undefined || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
    const total = 2 ** (32 - prefix);
    const network = base - (base % total);
    if (total <= 2) return new AddressPool(name, base, total - (base - network));
    const first = Math.max(base, network + 1);
    return new AddressPool(name, first, network + total - 1 - first);
  }

  acquire(identity: string): IPAddress | null {
    const known = this.leases.find(lease => lease.identity === identity && lease.online === 0);
    if (known !== undefined) {
      known.online++;
      return known.address;
    }
    const address = this.leases.length < this.size
      ? IPAddress.fromUint32(this.base + this.leases.length) : this.reclaimed();
    if (address === null) return null;
    this.leases.push({ identity, address, online: 1 });
    return address;
  }

  private reclaimed(): IPAddress | null {
    const index = this.leases.findIndex(lease => lease.online === 0);
    return index === -1 ? null : this.leases.splice(index, 1)[0].address;
  }

  release(identity: string, address: IPAddress): void {
    const lease = this.leases.find(candidate => candidate.identity === identity && candidate.address.equals(address));
    if (lease !== undefined && lease.online > 0) lease.online--;
  }

  get online(): number {
    return this.leases.filter(lease => lease.online > 0).length;
  }

  get offline(): number {
    return this.leases.length - this.online;
  }

  listing(address: IPAddress | null): string[] {
    const shown = this.leases.filter(lease => address === null || lease.address.equals(address));
    const rows = shown.map(lease =>
      `  ${lease.address.toString().padStart(ADDRESS_COLUMN)}   ${lease.online > 0 ? 'online' : 'offline'}   '${lease.identity}'`);
    return [
      `Leases in pool '${this.name}', usage: ${this.leases.length}/${this.size}, ${this.online} online`,
      ...(rows.length > 0 ? rows : ['  no matching leases found']),
    ];
  }
}
