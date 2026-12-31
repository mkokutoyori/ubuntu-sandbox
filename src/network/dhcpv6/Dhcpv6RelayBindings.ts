import { DHCPV6_HOP_COUNT_LIMIT, type DHCPv6Packet } from './DHCPv6Packet';
import type { DHCPv6MessageType } from './types';

const DEFAULT_BINDING_SECONDS = 60;
const MOST_BINDINGS = 1000;

export interface Dhcpv6RelayDestination {
  readonly address: string;
  readonly iface?: string;
}

export interface Dhcpv6RelayBinding {
  readonly client: string;
  readonly iface: string;
  readonly duid: string;
  readonly expiresAt: number;
}

export type Dhcpv6RelayError = 'hop-limit' | 'binding-creation' | 'binding-lookup' | 'no-route';

const keyOf = (client: string, iface: string): string => `${client.split('%')[0].toLowerCase()}|${iface}`;

function innermost(message: DHCPv6Packet): DHCPv6Packet {
  return message.relayedMessage === null ? message : innermost(message.relayedMessage);
}

export class Dhcpv6RelayBindings {
  private readonly held = new Map<string, Dhcpv6RelayBinding>();
  private readonly messages = new Map<DHCPv6MessageType, number>();
  private readonly failures = new Map<Dhcpv6RelayError, number>();
  private createdCount = 0;
  private most = 0;
  timeoutSeconds = DEFAULT_BINDING_SECONDS;

  constructor(private readonly now: () => number) {}

  static readonly defaultTimeoutSeconds = DEFAULT_BINDING_SECONDS;

  accepts(message: DHCPv6Packet, client: string, iface: string): boolean {
    this.count(message.msgType);
    if (message.msgType === 'RELAY-FORW' && message.hopCount >= DHCPV6_HOP_COUNT_LIMIT) return this.fail('hop-limit');
    const key = keyOf(client, iface);
    const known = this.current().has(key);
    if (!known && this.held.size >= MOST_BINDINGS) return this.fail('binding-creation');
    if (!known) this.createdCount++;
    this.held.set(key, { client: client.split('%')[0], iface, duid: innermost(message).clientDuid ?? '', expiresAt: this.now() + this.timeoutSeconds * 1000 });
    this.most = Math.max(this.most, this.held.size);
    return true;
  }

  forwarded(): void { this.count('RELAY-FORW'); }

  unroutable(): void { this.fail('no-route'); }

  admits(reply: DHCPv6Packet): boolean {
    this.count('RELAY-REPL');
    const { relayedMessage, interfaceId, peerAddress } = reply;
    if (relayedMessage === null || interfaceId === null || !this.current().has(keyOf(peerAddress, interfaceId))) return this.fail('binding-lookup');
    this.count(relayedMessage.msgType);
    return true;
  }

  bindings(): readonly Dhcpv6RelayBinding[] { return [...this.current().values()]; }

  remainingSeconds({ expiresAt }: Dhcpv6RelayBinding): number { return Math.max(0, Math.ceil((expiresAt - this.now()) / 1000)); }

  mostUsed(): number { return this.most; }

  created(): number { return this.createdCount; }

  relayed(type: DHCPv6MessageType): number { return this.messages.get(type) ?? 0; }

  errors(kind: Dhcpv6RelayError): number { return this.failures.get(kind) ?? 0; }

  clearBindings(client?: string): void {
    for (const [key, binding] of this.held) if (client === undefined || binding.client.toLowerCase() === client.toLowerCase()) this.held.delete(key);
  }

  clearStatistics(): void {
    this.messages.clear();
    this.failures.clear();
    this.createdCount = 0;
  }

  private current(): Map<string, Dhcpv6RelayBinding> {
    const now = this.now();
    for (const [key, { expiresAt }] of this.held) if (expiresAt <= now) this.held.delete(key);
    return this.held;
  }

  private count(type: DHCPv6MessageType): void { this.messages.set(type, (this.messages.get(type) ?? 0) + 1); }

  private fail(kind: Dhcpv6RelayError): false {
    this.failures.set(kind, (this.failures.get(kind) ?? 0) + 1);
    return false;
  }
}
