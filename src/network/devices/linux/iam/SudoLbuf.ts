const DEFAULT_COLUMNS = 80;

export function sudoLbufLines(line: string, indent: number, cols = DEFAULT_COLUMNS): string[] {
  if (cols <= indent + 20) return [line];
  const out: string[] = [];
  let cp: number | null = 0;
  let have = cols;
  while (cp !== null && cp < line.length) {
    let ep: number | null = null;
    let need = line.length - cp;
    if (need > have) {
      const window = line.slice(cp, cp + have);
      const lastSpace = window.lastIndexOf(' ');
      if (lastSpace >= 0) ep = cp + lastSpace;
      else {
        const nextSpace = line.indexOf(' ', cp + have);
        ep = nextSpace >= 0 && nextSpace < line.length ? nextSpace : null;
      }
      if (ep !== null) need = ep - cp;
    }
    out.push(`${cp === 0 ? '' : ' '.repeat(indent)}${line.slice(cp, cp + need)}`);
    cp = ep;
    if (cp !== null) {
      have = cols - indent;
      while (cp < line.length && (line[cp] === ' ' || line[cp] === '\t')) cp++;
    }
  }
  return out;
}
