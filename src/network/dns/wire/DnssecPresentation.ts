import { RRType } from './RRType';
import { RR_TYPE_NAMES } from './RRTypeNames';
import type { DnskeyRecordData, DsRecordData, NsecRecordData, ResourceRecordData, RrsigRecordData } from './ResourceRecord';

const DIG_GROUP_CHARACTERS = 56;

function absoluteName(name: string): string {
  return name.endsWith('.') ? name : `${name}.`;
}

function grouped(text: string): string {
  const groups: string[] = [];
  for (let index = 0; index < text.length; index += DIG_GROUP_CHARACTERS) groups.push(text.slice(index, index + DIG_GROUP_CHARACTERS));
  return groups.join(' ');
}

function typeText(type: number): string {
  return RR_TYPE_NAMES[type] ?? `TYPE${type}`;
}

export function dnssecTimestamp(epochSeconds: number): string {
  const date = new Date(epochSeconds * 1000);
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
  return `${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
}

export function dnssecRdataToPresentation(data: ResourceRecordData): string | null {
  switch (data.type) {
    case RRType.DNSKEY: {
      const key = data as DnskeyRecordData;
      return `${key.flags} ${key.protocol} ${key.algorithm} ${grouped(key.publicKey)}`;
    }
    case RRType.DS: {
      const ds = data as DsRecordData;
      return `${ds.keyTag} ${ds.algorithm} ${ds.digestType} ${grouped(ds.digest.toUpperCase())}`;
    }
    case RRType.RRSIG: {
      const sig = data as RrsigRecordData;
      return `${typeText(sig.typeCovered)} ${sig.algorithm} ${sig.labels} ${sig.originalTtl} ${dnssecTimestamp(sig.expiration)} ${dnssecTimestamp(sig.inception)} ${sig.keyTag} ${absoluteName(sig.signerName)} ${grouped(sig.signature)}`;
    }
    case RRType.NSEC: {
      const nsec = data as NsecRecordData;
      return [absoluteName(nsec.nextDomainName), ...[...nsec.types].sort((a, b) => a - b).map(typeText)].join(' ');
    }
    default:
      return null;
  }
}
