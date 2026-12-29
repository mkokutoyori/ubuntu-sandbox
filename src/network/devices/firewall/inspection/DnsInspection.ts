import { decodeDnsMessage } from '../../../dns/wire/DnsMessageCodec';
import { findOpt } from '../../../dns/wire/EdnsOptRecord';
import type { DnsMessage } from '../../../dns/wire/DnsMessage';
import type { FlowDirection } from '../session/TcpStateMachine';

export type DnsLengthLimit = number | 'auto';

export interface DnsInspectionSettings {
  readonly maximum?: number;
  readonly clientMaximum?: DnsLengthLimit;
  readonly serverMaximum?: DnsLengthLimit;
  readonly guard: boolean;
  readonly enforcesProtocol: boolean;
  readonly rewritesNat: boolean;
}

export interface AdvertisedDnsLengths { client: number | undefined; server: number | undefined }

export function dnsMessageId(message: Uint8Array): number { return (message[0] << 8) | message[1]; }

function decoded(message: Uint8Array): DnsMessage | undefined {
  try {
    return decodeDnsMessage(message);
  } catch {
    return undefined;
  }
}

export function refusesDnsMessage(
  settings: DnsInspectionSettings, message: Uint8Array, advertised: AdvertisedDnsLengths, direction: FlowDirection,
): boolean {
  const parsed = decoded(message);
  if (parsed === undefined && settings.enforcesProtocol) return true;
  const receiver = direction === 's2c' ? 'client' : 'server';
  const own = parsed === undefined ? undefined : findOpt(parsed)?.data.udpPayloadSize;
  if (own !== undefined) advertised[direction === 's2c' ? 'server' : 'client'] = own;

  const directed = receiver === 'client' ? settings.clientMaximum : settings.serverMaximum;
  const limit = directed === 'auto' ? advertised[receiver] ?? settings.maximum : directed ?? settings.maximum;
  return limit !== undefined && message.length > limit;
}
