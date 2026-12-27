const HEADER = /^(Building configuration|Current configuration)/;
const BANNER_OPENING = /^banner\s+\S+\s+\^C(?!.*\^C)/;
const BANNER_CLOSING = '^C';

export function ciscoConfigReplayLines(text: string): string[] {
  const out: string[] = ['configure terminal'];
  let atBase = true;
  let interfaceOpen = false;
  let interfaceShut = false;
  let wasIndented = false;
  let insideBanner = false;

  const closeInterface = (): void => {
    if (interfaceOpen && !interfaceShut) out.push('no shutdown');
    interfaceOpen = false;
    interfaceShut = false;
  };
  const toBase = (): void => {
    if (!atBase) out.push('end', 'configure terminal');
    atBase = true;
  };

  for (const raw of text.split('\n')) {
    if (insideBanner) {
      out.push(raw);
      insideBanner = !raw.includes(BANNER_CLOSING);
      continue;
    }
    const line = raw.trim();
    if (!line || HEADER.test(line)) continue;
    if (line === '!') {
      closeInterface();
      toBase();
      wasIndented = false;
      continue;
    }
    const indented = /^\s/.test(raw);
    if (!indented) {
      closeInterface();
      if (wasIndented) toBase();
    }
    out.push(line);
    insideBanner = BANNER_OPENING.test(line);
    if (!indented) {
      atBase = false;
      interfaceOpen = /^interface\s/.test(line);
    } else if (line === 'shutdown') {
      interfaceShut = true;
    }
    wasIndented = indented;
  }
  closeInterface();
  out.push('end');
  return out;
}
