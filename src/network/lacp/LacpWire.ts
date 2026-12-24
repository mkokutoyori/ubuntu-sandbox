import { MACAddress } from '@/network/core/types';
import type { LacpActorInfo, LacpFrame, MarkerFrame } from './types';

const ACTOR_TLV = 0x01;
const PARTNER_TLV = 0x02;
const COLLECTOR_TLV = 0x03;
const ACTOR_PARTNER_VALUE_BYTES = 18;
const ACTOR_PARTNER_PAD_BYTES = 3;
const COLLECTOR_PAD_BYTES = 12;
const MARKER_PAD_BYTES = 2;
const LACP_TERMINATOR_PAD_BYTES = 50;
const MARKER_TERMINATOR_PAD_BYTES = 90;

function u16(value: number): number[] {
  return [(value >> 8) & 0xff, value & 0xff];
}

function u32(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function zeros(count: number): number[] {
  return new Array<number>(count).fill(0);
}

function actorPartnerTlv(type: number, info: LacpActorInfo): number[] {
  return [
    type, ACTOR_PARTNER_VALUE_BYTES + 2,
    ...u16(info.systemPriority), ...new MACAddress(info.systemId).getOctets(),
    ...u16(info.key), ...u16(info.portPriority), ...u16(info.portNumber),
    info.state & 0xff, ...zeros(ACTOR_PARTNER_PAD_BYTES),
  ];
}

export function lacpduBytes(frame: LacpFrame): number[] {
  return [
    frame.subtype, frame.version,
    ...actorPartnerTlv(ACTOR_TLV, frame.actor),
    ...actorPartnerTlv(PARTNER_TLV, frame.partner),
    COLLECTOR_TLV, 2 + 2 + COLLECTOR_PAD_BYTES, ...u16(frame.collectorMaxDelay), ...zeros(COLLECTOR_PAD_BYTES),
    0, 0, ...zeros(LACP_TERMINATOR_PAD_BYTES),
  ];
}

export function markerPduBytes(frame: MarkerFrame): number[] {
  return [
    frame.subtype, frame.version,
    frame.tlvType, frame.markerLength,
    ...u16(frame.requesterPort), ...new MACAddress(frame.requesterSystem).getOctets(),
    ...u32(frame.requesterTransactionId), ...zeros(MARKER_PAD_BYTES),
    0, 0, ...zeros(MARKER_TERMINATOR_PAD_BYTES),
  ];
}

export function slowProtocolBytes(frame: LacpFrame | MarkerFrame): number[] {
  return frame.type === 'lacp' ? lacpduBytes(frame) : markerPduBytes(frame);
}
