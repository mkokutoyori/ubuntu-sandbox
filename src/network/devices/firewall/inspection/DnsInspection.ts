import { decodeDnsMessage, encodeDnsMessage } from '../../../dns/wire/DnsMessageCodec';
import { RRType } from '../../../dns/wire/RRType';
import { findOpt } from '../../../dns/wire/EdnsOptRecord';
import type { DnsMessage } from '../../../dns/wire/DnsMessage';
import type { ResourceRecord, ResourceRecordData } from '../../../dns/wire/ResourceRecord';
import { IPAddress } from '../../../core/types';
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

export function dnsMessageFault(
  settings: DnsInspectionSettings, message: Uint8Array, advertised: AdvertisedDnsLengths, direction: FlowDirection,
): 'dns-malformed' | 'dns-too-long' | undefined {
  const parsed = decoded(message);
  if (parsed === undefined && settings.enforcesProtocol) return 'dns-malformed';
  const receiver = direction === 's2c' ? 'client' : 'server';
  const own = parsed === undefined ? undefined : findOpt(parsed)?.data.udpPayloadSize;
  if (own !== undefined) advertised[direction === 's2c' ? 'server' : 'client'] = own;

  const directed = receiver === 'client' ? settings.clientMaximum : settings.serverMaximum;
  const limit = directed === 'auto' ? advertised[receiver] ?? settings.maximum : directed ?? settings.maximum;
  return limit !== undefined && message.length > limit ? 'dns-too-long' : undefined;
}

export function translateDnsAddresses(message: Uint8Array, translate: (address: string) => string | undefined): Uint8Array | undefined {
  const parsed = decoded(message);
  if (parsed === undefined) return undefined;
  let changed = false;
  const rewritten = (record: ResourceRecord<ResourceRecordData>): ResourceRecord<ResourceRecordData> => {
    const { data } = record;
    if (data.type !== RRType.A) return record;
    const address = translate(data.address.toString());
    if (address === undefined || address === data.address.toString()) return record;
    changed = true;
    return { ...record, data: { ...data, address: new IPAddress(address) } };
  };
  const translated = { ...parsed, answers: parsed.answers.map(rewritten), additionals: parsed.additionals.map(rewritten) };
  return changed ? encodeDnsMessage(translated) : undefined;
}
