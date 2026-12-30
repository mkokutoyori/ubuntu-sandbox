import type { IPAddress } from '../core/types';

export interface CryptoPeer {
  readonly address?: IPAddress;
  readonly hostname?: string;
  isDefault?: boolean;
}

interface ListedPeer extends CryptoPeer { address?: IPAddress }

const nameOf = (peer: CryptoPeer): string => peer.hostname ?? String(peer.address);

export class CryptoPeerList {
  private readonly listed: ListedPeer[] = [];
  private current: ListedPeer | undefined;

  add(peer: CryptoPeer): void {
    const known = this.listed.find((candidate) => nameOf(candidate) === nameOf(peer));
    if (known === undefined) this.listed.push({ ...peer });
    else Object.assign(known, peer);
  }

  remove(name: string): void {
    const index = this.listed.findIndex((peer) => nameOf(peer) === name);
    if (index < 0) return;
    if (this.listed[index] === this.current) this.current = undefined;
    this.listed.splice(index, 1);
  }

  addresses(): string[] {
    return this.listed.flatMap((peer) => (peer.address === undefined ? [] : [peer.address.toString()]));
  }

  inTrialOrder(): string[] {
    const from = Math.max(0, this.listed.indexOf(this.current ?? this.listed[0]));
    return [...this.listed.slice(from), ...this.listed.slice(0, from)].flatMap((peer) => (peer.address === undefined ? [] : [peer.address.toString()]));
  }

  hostnames(): string[] {
    return this.listed.flatMap((peer) => peer.hostname ?? []);
  }

  hostnameOf(address: string): string | undefined {
    return this.at(address)?.hostname;
  }

  resolved(hostname: string, address: IPAddress | undefined): void {
    const peer = this.listed.find((candidate) => candidate.hostname === hostname);
    if (peer !== undefined) peer.address = address;
  }

  heardFrom(address: string): void {
    this.current = this.at(address) ?? this.current;
  }

  silent(address: string, wasEstablished: boolean): void {
    const peer = this.at(address);
    if (peer === undefined || peer !== (this.current ?? this.listed[0])) return;
    const next = this.listed[(this.listed.indexOf(peer) + 1) % this.listed.length];
    this.current = (wasEstablished ? this.listed.find((candidate) => candidate.isDefault) : undefined) ?? next;
  }

  configLines(): string[] {
    return this.listed.map((peer) => ` set peer ${nameOf(peer)}${peer.hostname === undefined ? '' : ' dynamic'}${peer.isDefault ? ' default' : ''}`);
  }

  private at(address: string): ListedPeer | undefined {
    return this.listed.find((peer) => peer.address?.toString() === address);
  }
}
