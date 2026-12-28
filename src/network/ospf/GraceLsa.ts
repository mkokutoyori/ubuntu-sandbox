import { ipv4ToBytes, u16, u32 } from '../core/WireBytes';
import type { GraceLSA, GracefulRestartReason, LSA, LSAHeader } from './types';

export const OSPFV2_LSA_OPAQUE_LINK = 9;
export const OSPFV3_LSA_GRACE = 0x000b;
export const GRACE_OPAQUE_ID = '3.0.0.0';

const TLV_GRACE_PERIOD = 1;
const TLV_RESTART_REASON = 2;
const TLV_INTERFACE_ADDRESS = 3;

export function isGraceLsa(lsa: LSA): lsa is GraceLSA;
export function isGraceLsa(lsa: LSAHeader): boolean;
export function isGraceLsa(lsa: LSAHeader): boolean {
  return lsa.lsType === OSPFV3_LSA_GRACE || (lsa.lsType === OSPFV2_LSA_OPAQUE_LINK && lsa.linkStateId === GRACE_OPAQUE_ID);
}

export function graceTlvBytes(lsa: GraceLSA): number[] {
  return [
    ...u16(TLV_GRACE_PERIOD), ...u16(4), ...u32(lsa.gracePeriodSec),
    ...u16(TLV_RESTART_REASON), ...u16(1), lsa.reason, 0, 0, 0,
    ...(lsa.interfaceAddress === undefined ? [] : [...u16(TLV_INTERFACE_ADDRESS), ...u16(4), ...ipv4ToBytes(lsa.interfaceAddress)]),
  ];
}

export function graceTlvsOf(value: { number(width: number): number; skip(width: number): void; readonly remaining: number }): Pick<GraceLSA, 'gracePeriodSec' | 'reason'> {
  let gracePeriodSec = 0;
  let reason: GracefulRestartReason = 0;
  while (value.remaining > 0) {
    const type = value.number(2);
    const length = value.number(2);
    const content = value.number(length);
    if (type === TLV_GRACE_PERIOD) gracePeriodSec = content;
    if (type === TLV_RESTART_REASON) reason = content as GracefulRestartReason;
    const padding = (4 - (length % 4)) % 4;
    if (padding > 0) value.skip(padding);
  }
  return { gracePeriodSec, reason };
}
