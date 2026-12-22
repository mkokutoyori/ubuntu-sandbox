export function sizeBytes(match: RegExpExecArray | null): number | undefined {
  if (match === null) return undefined;
  const unit = match[2]?.toUpperCase();
  return Number(match[1]) * (unit === 'T' ? 1024 ** 4 : unit === 'G' ? 1024 ** 3 : unit === 'M' ? 1024 ** 2 : unit === 'K' ? 1024 : 1);
}

export function channelRateBytes(text: string | undefined): number | undefined {
  return sizeBytes(/\bRATE\s+(\d+)\s*([KMG])?/i.exec(text ?? ''));
}

export function maxPieceSizeBytes(text: string | undefined): number | undefined {
  return sizeBytes(/\bMAXPIECESIZE\s+(\d+)\s*([KMG])?/i.exec(text ?? ''));
}
