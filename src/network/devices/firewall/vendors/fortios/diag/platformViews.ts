import { md5Hex } from '@/crypto/hash/md5';

const NEVER_UPDATED = 'Wed Dec 31 16:00:00 1969';

export function renderAutoUpdateStatus(now: string): string {
  return [
    `FDN availability:  unavailable at ${now}`,
    `                   last successful time: ${NEVER_UPDATED}`,
    'Scheduled update: enable', 'Virus definitions update: enable', 'IPS definitions update: enable', 'Web proxy tunneling: disable',
    'DLP Signature status:', '\tDLP signature json file not found.',
  ].join('\n');
}

function spaced(digest: string): string {
  return (digest.match(/../g) ?? []).join(' ');
}

export function renderConfigurationChecksums(kind: string, digest: string): string {
  const block = ['global', 'root', 'all'].map(part => `${part}: ${spaced(md5Hex(`${kind}:${part}:${digest}`))}`);
  return ['debugzone', ...block, '', 'checksum', ...block].join('\n');
}

export const PACKET_SIZE_BANDS: readonly (readonly [number, number])[] = [
  [0, 63], [64, 127], [128, 255], [256, 383], [384, 511], [512, 767], [768, 1023], [1024, 1279], [1280, 1500],
];

export function renderPacketDistribution(sizes: ReadonlyMap<number, number>): string {
  const within = (low: number, high: number): number => [...sizes].reduce((total, [size, packets]) => (size >= low && size <= high ? total + packets : total), 0);
  return [
    'getting packet distribution statistics...',
    ...PACKET_SIZE_BANDS.map(([low, high]) => `${low} bytes - ${high} bytes: ${within(low, high)} packets`),
    ` > 1500 bytes: ${within(1501, Number.POSITIVE_INFINITY)} packets`,
  ].join('\n');
}
