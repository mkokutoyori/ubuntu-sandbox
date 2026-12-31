import { addressTextWithoutScope, IPAddress } from '../../../../../core/types';
import { ipToUint32 } from '../../../../../core/ip';
import type { DialAddress } from '../../../../../tcp/dial';
import type { SnmpStations } from '../../../mgmt/FirewallSnmp';
import { addressBounds, type AsaAddress } from '../acl/AsaAddress';

export type AsaSnmpVersion = '1' | '2c' | '3';
export type AsaSnmpRole = 'poll' | 'trap';

export interface AsaSnmpTerms {
  readonly only?: AsaSnmpRole;
  readonly community?: string;
  readonly version: AsaSnmpVersion;
  readonly user?: string;
  readonly userList?: string;
  readonly udpPort: number;
}

export interface AsaSnmpHost extends AsaSnmpTerms { readonly kind: 'host'; readonly nameif: string; readonly address: DialAddress }

export interface AsaSnmpHostGroup extends AsaSnmpTerms { readonly kind: 'host-group'; readonly nameif: string; readonly object: string; readonly only: AsaSnmpRole }

export type AsaSnmpEntry = AsaSnmpHost | AsaSnmpHostGroup;

export const MOST_HOSTS = 4000;
const SMALLEST_NETWORK_WITH_BROADCAST = 4;

function isSameStation(one: DialAddress, other: DialAddress): boolean { return addressTextWithoutScope(one) === addressTextWithoutScope(other); }

function memberBounds(body: AsaAddress | undefined): readonly [number, number] | null {
  if (body?.kind === 'range') {
    const [first, last] = [IPAddress.tryParse(body.first), IPAddress.tryParse(body.last)];
    return first === null || last === null || first.toUint32() > last.toUint32() ? null : [first.toUint32(), last.toUint32()];
  }
  if (body?.kind === 'host') return IPAddress.tryParse(body.address) === null ? null : [ipToUint32(body.address), ipToUint32(body.address)];
  if (body?.kind !== 'subnet') return null;
  const [first, last] = addressBounds(body);
  return last - first + 1 < SMALLEST_NETWORK_WITH_BROADCAST ? [first, last] : [first + 1, last - 1];
}

export class AsaSnmpStations {
  private readonly entries: AsaSnmpEntry[] = [];

  constructor(private readonly networkBody: (object: string) => AsaAddress | undefined) {}

  all(): readonly AsaSnmpEntry[] { return this.entries; }

  hosts(): readonly AsaSnmpHost[] { return this.entries.filter((entry): entry is AsaSnmpHost => entry.kind === 'host'); }

  groups(): readonly AsaSnmpHostGroup[] { return this.entries.filter((entry): entry is AsaSnmpHostGroup => entry.kind === 'host-group'); }

  hostAt(nameif: string, address: DialAddress): AsaSnmpHost | undefined {
    return this.hosts().find((host) => host.nameif === nameif && isSameStation(host.address, address));
  }

  groupAt(nameif: string, object: string): AsaSnmpHostGroup | undefined {
    return this.groups().find((group) => group.nameif === nameif && group.object === object);
  }

  isGroupable(object: string): boolean { return memberBounds(this.networkBody(object)) !== null; }

  fitsWith(entry: AsaSnmpEntry, replaced: AsaSnmpEntry | undefined): boolean {
    const counted = [...this.entries.filter((known) => known !== replaced), entry];
    const spans = counted.map((each) => this.sizeOf(each));
    if (spans.some((size) => size > MOST_HOSTS)) return false;
    return new Set(counted.flatMap((each) => this.membersOf(each).map((address) => `${each.nameif} ${address}`))).size <= MOST_HOSTS;
  }

  put(entry: AsaSnmpEntry, replaced: AsaSnmpEntry | undefined): void {
    if (replaced !== undefined) this.remove(replaced);
    this.entries.push(entry);
  }

  remove(entry: AsaSnmpEntry): void { this.entries.splice(this.entries.indexOf(entry), 1); }

  clear(): void { this.entries.length = 0; }

  clearGroups(): void { for (const group of this.groups()) this.remove(group); }

  governing(nameif: string | undefined, address: DialAddress, role: AsaSnmpRole): AsaSnmpEntry | undefined {
    const concerned = this.entries.filter((entry) => entry.nameif === nameif && this.contains(entry, address));
    const lastGroup = concerned.filter(({ kind }) => kind === 'host-group').at(-1);
    return concerned.filter((entry) => (entry.kind === 'host' || entry === lastGroup) && (entry.only ?? role) === role).at(-1);
  }

  notified(entry: AsaSnmpEntry): readonly DialAddress[] {
    if (entry.only === 'poll') return [];
    return this.membersOf(entry).filter((address) => this.governing(entry.nameif, address, 'trap') === entry);
  }

  stationsOf(entry: AsaSnmpEntry, nameifOf: (port: string) => string | undefined): SnmpStations {
    const notified = (): readonly DialAddress[] => this.notified(entry);
    return {
      get destinations() { return notified(); },
      covers: (sender, inPort) => this.governing(nameifOf(inPort), sender, 'poll') === entry,
    };
  }

  private membersOf(entry: AsaSnmpEntry): readonly DialAddress[] {
    if (entry.kind === 'host') return [entry.address];
    const bounds = memberBounds(this.networkBody(entry.object));
    if (bounds === null) return [];
    return Array.from({ length: bounds[1] - bounds[0] + 1 }, (_, offset) => IPAddress.fromUint32(bounds[0] + offset));
  }

  private sizeOf(entry: AsaSnmpEntry): number {
    if (entry.kind === 'host') return 1;
    const bounds = memberBounds(this.networkBody(entry.object));
    return bounds === null ? 0 : bounds[1] - bounds[0] + 1;
  }

  private contains(entry: AsaSnmpEntry, address: DialAddress): boolean {
    if (entry.kind === 'host') return isSameStation(entry.address, address);
    const bounds = memberBounds(this.networkBody(entry.object));
    if (bounds === null || !(address instanceof IPAddress)) return false;
    return address.toUint32() >= bounds[0] && address.toUint32() <= bounds[1];
  }
}
