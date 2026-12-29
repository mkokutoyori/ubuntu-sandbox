import type { EthernetFrame } from '../../../core/types';
import { makeVlanTag } from './VlanTag';

export interface VlanSubInterface {
  readonly parent: string;
  readonly vid: number | null;
}

export interface VlanEgress {
  readonly parent: string;
  readonly frame: EthernetFrame;
}

export interface VlanIngress {
  readonly iface: string;
  readonly frame: EthernetFrame;
}

export class VlanSubInterfaceTable {
  private readonly byName = new Map<string, VlanSubInterface>();

  register(name: string, parent: string, vid: number | null): void {
    this.byName.set(name, { parent, vid });
  }

  unregister(name: string): boolean {
    return this.byName.delete(name);
  }

  get(name: string): VlanSubInterface | undefined {
    return this.byName.get(name);
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  names(): readonly string[] {
    return [...this.byName.keys()];
  }

  egress(name: string, frame: EthernetFrame): VlanEgress | undefined {
    const sub = this.byName.get(name);
    if (sub === undefined || sub.vid === null) return undefined;
    return { parent: sub.parent, frame: { ...frame, dot1q: makeVlanTag({ vid: sub.vid }) } };
  }

  claimant(parent: string, frame: EthernetFrame): string | undefined {
    const tag = frame.dot1q;
    if (tag === undefined) return undefined;
    for (const [name, sub] of this.byName) {
      if (sub.parent === parent && sub.vid === tag.vid) return name;
    }
    return undefined;
  }

  ingress(parent: string, frame: EthernetFrame): VlanIngress | undefined {
    const iface = this.claimant(parent, frame);
    if (iface === undefined) return undefined;
    const { dot1q: _tag, ...untagged } = frame;
    return { iface, frame: untagged };
  }
}
