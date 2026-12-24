const LETTERS = 'BKMGTPE';

export interface SizeStyle {
  readonly spaced?: boolean;
  readonly suffix?: 'one-letter' | 'three-letter';
  readonly twoDecimals?: boolean;
}

export function sizeToHumanString(bytes: number, { spaced = false, suffix = 'one-letter', twoDecimals = false }: SizeStyle = {}): string {
  let unit = 0;
  while (unit < LETTERS.length - 1 && bytes >= 1024 ** (unit + 1)) unit++;
  const divisor = 1024 ** unit;
  let whole = Math.floor(bytes / divisor);
  const thousandths = Math.floor(((bytes % divisor) * 1000) / divisor);
  let fraction = twoDecimals ? Math.floor((thousandths + 5) / 10) : Math.floor((thousandths + 50) / 100) * 10;
  if (fraction === 100) {
    whole++;
    fraction = 0;
  }
  const decimals = fraction === 0 ? '' : `.${String(fraction).padStart(2, '0').replace(/0$/, '')}`;
  const letter = LETTERS[unit];
  return `${whole}${decimals}${spaced ? ' ' : ''}${letter}${suffix === 'three-letter' && letter !== 'B' ? 'iB' : ''}`;
}
