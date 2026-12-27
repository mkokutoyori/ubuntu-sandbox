import { IPAddress, type IPv4Packet } from '../core/types';
import { decodePacket, encodePacket } from '../ipsec/packetCodec';
import {
  IPCP_OPTION, LCP_OPTION, PPP_CODE, PPP_PROTOCOL, decodeControlPacket, decodePppFrame, encodePppFrame, joinBytes,
  uint16Bytes, uint32Bytes, type PppFrame, type PppOption,
} from './PppPackets';
import { PppNegotiation, type OptionVerdict } from './PppNegotiation';

const MAGIC_NUMBER_BYTES = 4;
const VJ_COMPRESSION = Uint8Array.of(0x00, 0x2d, 0x0f, 0x01);
const ACCEPT: OptionVerdict = { kind: 'accept' };
const REJECT: OptionVerdict = { kind: 'reject' };

export interface PppLinkPorts {
  readonly transmit: (frame: Uint8Array) => void;
  readonly receiveIpv4: (packet: IPv4Packet) => void;
  readonly opened: (localAddress: IPAddress) => void;
  readonly closed: () => void;
  readonly magicNumber: () => number;
}

export type PppRole =
  | { readonly kind: 'client'; readonly mru: number; readonly asksPeerDns: boolean; readonly learntDns?: (servers: readonly IPAddress[]) => void }
  | { readonly kind: 'gateway'; readonly mru: number; readonly assigns: IPAddress; readonly dnsServers: readonly IPAddress[] };

function addressBytes(address: IPAddress): Uint8Array { return Uint8Array.from(address.getOctets()); }

function addressOf(value: Uint8Array): IPAddress | null { return IPAddress.tryParse([...value].join('.')); }

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

export class PppLink {
  private readonly lcp: PppNegotiation;
  private readonly ipcp: PppNegotiation;
  private readonly refusedOptions = new Set<number>();
  private readonly magic: number;
  private localAddress = new IPAddress('0.0.0.0');
  private readonly dns = new Map<number, IPAddress>();
  private finished = false;

  constructor(private readonly role: PppRole, private readonly ports: PppLinkPorts) {
    this.magic = ports.magicNumber();
    this.lcp = new PppNegotiation((information) => this.emit(PPP_PROTOCOL.lcp, information), {
      wanted: () => this.linkOptions().filter(({ type }) => !this.refusedOptions.has(type)),
      judge: ({ type }) => (type === LCP_OPTION.mru || type === LCP_OPTION.asyncMap || type === LCP_OPTION.magicNumber ? ACCEPT : REJECT),
      suggested: () => undefined,
      rejected: ({ type }) => { this.refusedOptions.add(type); },
      opened: () => { this.ipcp.open(); },
    });
    this.ipcp = new PppNegotiation((information) => this.emit(PPP_PROTOCOL.ipcp, information), role.kind === 'client'
      ? this.clientAddressing(role) : this.gatewayAddressing(role));
  }

  get isUp(): boolean { return this.ipcp.isOpen && !this.finished; }

  open(): void { this.lcp.open(); }

  sendIpv4(packet: IPv4Packet): boolean {
    if (!this.isUp) return false;
    this.emit(PPP_PROTOCOL.ipv4, encodePacket(packet));
    return true;
  }

  receive(bytes: Uint8Array): void {
    const frame = decodePppFrame(bytes);
    if (frame === null || this.finished) return;
    if (frame.protocol === PPP_PROTOCOL.ipv4) {
      if (this.isUp) this.ports.receiveIpv4(decodePacket(frame.information));
      return;
    }
    if (frame.protocol === PPP_PROTOCOL.lcp) this.receiveLinkControl(frame);
    else if (!this.lcp.isOpen) return;
    else if (frame.protocol === PPP_PROTOCOL.ipcp) this.receiveAddressControl(frame);
    else this.lcp.send(PPP_CODE.protocolReject, joinBytes(uint16Bytes(frame.protocol), frame.information));
  }

  terminate(): void {
    if (this.finished) return;
    this.lcp.send(PPP_CODE.terminateRequest, new Uint8Array(0));
    this.finish();
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.ipcp.close();
    this.lcp.close();
    this.ports.closed();
  }

  private emit(protocol: number, information: Uint8Array): void {
    this.ports.transmit(encodePppFrame({ protocol, information }));
  }

  private receiveLinkControl(frame: PppFrame): void {
    const packet = decodeControlPacket(frame.information);
    if (packet === null || this.lcp.receive(packet)) return;
    if (packet.code === PPP_CODE.echoRequest) {
      if (!this.lcp.isOpen) return;
      this.lcp.send(PPP_CODE.echoReply, joinBytes(uint32Bytes(this.magic), packet.data.subarray(MAGIC_NUMBER_BYTES)), packet.id);
      return;
    }
    if (packet.code === PPP_CODE.terminateRequest) {
      this.lcp.send(PPP_CODE.terminateAck, new Uint8Array(0), packet.id);
      this.finish();
    }
  }

  private receiveAddressControl(frame: PppFrame): void {
    const packet = decodeControlPacket(frame.information);
    if (packet !== null) this.ipcp.receive(packet);
  }

  private linkOptions(): readonly PppOption[] {
    return [
      { type: LCP_OPTION.mru, value: uint16Bytes(this.role.mru) },
      { type: LCP_OPTION.asyncMap, value: uint32Bytes(0) },
      { type: LCP_OPTION.magicNumber, value: uint32Bytes(this.magic) },
    ];
  }

  private clientAddressing(role: Extract<PppRole, { kind: 'client' }>) {
    const refused = new Set<number>();
    const dnsTypes = role.asksPeerDns ? [IPCP_OPTION.primaryDns, IPCP_OPTION.secondaryDns] : [];
    return {
      wanted: () => [
        { type: IPCP_OPTION.compression, value: VJ_COMPRESSION },
        { type: IPCP_OPTION.address, value: addressBytes(this.localAddress) },
        ...dnsTypes.map((type) => ({ type, value: addressBytes(this.dns.get(type) ?? new IPAddress('0.0.0.0')) })),
      ].filter(({ type }) => !refused.has(type)),
      judge: ({ type }: PppOption) => (type === IPCP_OPTION.address ? ACCEPT : REJECT),
      suggested: ({ type, value }: PppOption) => {
        const address = addressOf(value);
        if (address === null) return;
        if (type === IPCP_OPTION.address) this.localAddress = address;
        else this.dns.set(type, address);
      },
      rejected: ({ type }: PppOption) => { refused.add(type); },
      opened: () => {
        role.learntDns?.(dnsTypes.flatMap((type) => this.dns.get(type) ?? []));
        this.ports.opened(this.localAddress);
      },
    };
  }

  private gatewayAddressing(role: Extract<PppRole, { kind: 'gateway' }>) {
    const offered = new Map<number, IPAddress>([
      [IPCP_OPTION.address, role.assigns],
      ...role.dnsServers.slice(0, 2).map((server, index): [number, IPAddress] => [
        index === 0 ? IPCP_OPTION.primaryDns : IPCP_OPTION.secondaryDns, server,
      ]),
    ]);
    return {
      wanted: () => [],
      judge: ({ type, value }: PppOption): OptionVerdict => {
        const offer = offered.get(type);
        if (offer === undefined) return REJECT;
        const expected = addressBytes(offer);
        return sameBytes(value, expected) ? ACCEPT : { kind: 'suggest', value: expected };
      },
      suggested: () => undefined,
      rejected: () => undefined,
      opened: () => { this.ports.opened(role.assigns); },
    };
  }
}
