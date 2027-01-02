import { ETHERTYPE_ARP, ETHERTYPE_IPV4, IP_PROTO_UDP, type IPv4Packet } from '@/network/core/types';
import type { TappedFrame } from '@/network/hardware/PortTap';

export interface StackCounter { readonly protocol: string; readonly name: string; readonly value: number }

const COUNTED = [['IP', 'IN_PKTS'], ['IP', 'OUT_PKTS'], ['IP', 'TO_ARP'], ['IP', 'TO_UDP'], ['UDP', 'IN_PKTS']] as const;

type CounterName = `${typeof COUNTED[number][0]} ${typeof COUNTED[number][1]}`;

export class AsaStackCounters {
  private readonly values = new Map<CounterName, number>();

  private add(name: CounterName): void { this.values.set(name, (this.values.get(name) ?? 0) + 1); }

  count({ direction, frame }: TappedFrame, isForItself: (packet: IPv4Packet) => boolean): void {
    if (frame.etherType === ETHERTYPE_ARP && direction === 'in') { this.add('IP TO_ARP'); return; }
    if (frame.etherType !== ETHERTYPE_IPV4) return;
    const packet = frame.payload as IPv4Packet;
    if (packet?.type !== 'ipv4' || !isForItself(packet)) return;
    if (direction === 'out') { this.add('IP OUT_PKTS'); return; }
    this.add('IP IN_PKTS');
    if (packet.protocol === IP_PROTO_UDP) { this.add('IP TO_UDP'); this.add('UDP IN_PKTS'); }
  }

  read(): readonly StackCounter[] { return COUNTED.map(([protocol, name]) => ({ protocol, name, value: this.values.get(`${protocol} ${name}`) ?? 0 })); }

  clear(chosen: readonly StackCounter[] = this.read()): void { for (const { protocol, name } of chosen) this.values.delete(`${protocol} ${name}` as CounterName); }
}
