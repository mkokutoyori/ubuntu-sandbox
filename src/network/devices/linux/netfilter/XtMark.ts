type Options = Readonly<Record<string, string>>;

interface MaskedMark {
  readonly mark: number;
  readonly mask: number;
}

export interface PacketMarks {
  readonly packet: number;
  readonly connection: number;
}

const ALL_BITS = 0xffffffff;

const unsigned = (text: string): number => Number(text) >>> 0;
const hex = (value: number): string => `0x${(value >>> 0).toString(16)}`;

function setInfo(options: Options): MaskedMark {
  for (const [option, value] of Object.entries(options)) {
    const [first, second] = value.split('/');
    const mark = unsigned(first);
    const mask = second === undefined ? ALL_BITS : unsigned(second);
    switch (option) {
      case '--set-mark': return { mark, mask: (mark | mask) >>> 0 };
      case '--set-xmark': return { mark, mask };
      case '--and-mark': return { mark: 0, mask: ~mark >>> 0 };
      case '--or-mark': return { mark, mask: mark };
      case '--xor-mark': return { mark, mask: 0 };
    }
  }
  return { mark: 0, mask: 0 };
}

const applySet = (current: number, { mark, mask }: MaskedMark): number => ((current & ~mask) ^ mark) >>> 0;

function setListing({ mark, mask }: MaskedMark): string {
  if (mark === 0) return `and ${hex(~mask)}`;
  if (mark === mask) return `or ${hex(mark)}`;
  if (mask === 0) return `xor ${hex(mark)}`;
  return mask === ALL_BITS ? `set ${hex(mark)}` : `xset ${hex(mark)}/${hex(mask)}`;
}

const setSave = ({ mark, mask }: MaskedMark): string => `--set-xmark ${hex(mark)}/${hex(mask)}`;

function maskOption(options: Options, name: '--nfmask' | '--ctmask'): number {
  const written = options[name] ?? options['--mask'];
  return written === undefined ? ALL_BITS : unsigned(written);
}

export const applyMarkTarget = (mark: number, options: Options): number => applySet(mark, setInfo(options));

export function applyConnmarkTarget(marks: PacketMarks, options: Options): PacketMarks {
  const nfmask = maskOption(options, '--nfmask');
  const ctmask = maskOption(options, '--ctmask');
  if ('--save-mark' in options) return { ...marks, connection: ((marks.connection & ~ctmask) ^ (marks.packet & nfmask)) >>> 0 };
  if ('--restore-mark' in options) return { ...marks, packet: ((marks.packet & ~nfmask) ^ (marks.connection & ctmask)) >>> 0 };
  return { ...marks, connection: applySet(marks.connection, setInfo(options)) };
}

export function markTargetListing(target: string, options: Options): string {
  const nfmask = maskOption(options, '--nfmask');
  const ctmask = maskOption(options, '--ctmask');
  const whole = nfmask === ALL_BITS && ctmask === ALL_BITS;
  if ('--save-mark' in options) {
    return `${target} save${whole ? '' : nfmask === ctmask ? ` mask ${hex(nfmask)}` : ` nfmask ${hex(nfmask)} ctmask ~${hex(ctmask)}`}`;
  }
  if ('--restore-mark' in options) {
    return `${target} restore${whole ? '' : nfmask === ctmask ? ` mask ${hex(ctmask)}` : ` ctmask ${hex(ctmask)} nfmask ~${hex(nfmask)}`}`;
  }
  return `${target} ${setListing(setInfo(options))}`;
}

export function markTargetSave(options: Options): string {
  const moved = ['--save-mark', '--restore-mark'].find((option) => option in options);
  return moved === undefined ? setSave(setInfo(options))
    : `${moved} --nfmask ${hex(maskOption(options, '--nfmask'))} --ctmask ${hex(maskOption(options, '--ctmask'))}`;
}

export function markMatchText(value: string): string {
  const [mark, mask] = value.split('/');
  return mask === undefined || unsigned(mask) === ALL_BITS ? hex(unsigned(mark)) : `${hex(unsigned(mark))}/${hex(unsigned(mask))}`;
}

export const isMarkTarget = (target: string): boolean => target === 'MARK' || target === 'CONNMARK';
export const isMarkMatch = (module: string): boolean => module === 'mark' || module === 'connmark';
