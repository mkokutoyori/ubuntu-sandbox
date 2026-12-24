const HEADER = /^(Building configuration|Current configuration)/;

export function ciscoConfigReplayLines(text: string): string[] {
  const out: string[] = ['configure terminal'];
  let atBase = true;
  let interfaceOpen = false;
  let interfaceShut = false;
  let wasIndented = false;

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
