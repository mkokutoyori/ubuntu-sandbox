export interface SpecifierHost {
  hostName(): string;
  kernelRelease(): string;
  machineId(): string;
  bootId(): string;
}

function unescapeUnitName(text: string): string {
  return text.replace(/-|\\x([0-9a-f]{2})/g, (whole, hex: string | undefined) => (hex === undefined ? '/' : String.fromCharCode(parseInt(hex, 16))));
}

function partsOf(id: string): { prefix: string; instance: string; stem: string } {
  const stem = id.slice(0, id.lastIndexOf('.'));
  const at = stem.indexOf('@');
  return at < 0 ? { stem, prefix: stem, instance: '' } : { stem, prefix: stem.slice(0, at), instance: stem.slice(at + 1) };
}

export function unitSpecifiers(id: string, host: SpecifierHost | null): (text: string) => string {
  const { prefix, instance, stem } = partsOf(id);
  const lastComponent = prefix.slice(prefix.lastIndexOf('-') + 1);
  const lookups: Readonly<Record<string, () => string>> = {
    '%': () => '%',
    i: () => instance, I: () => unescapeUnitName(instance),
    j: () => lastComponent, J: () => unescapeUnitName(lastComponent),
    n: () => id, N: () => stem,
    p: () => prefix, P: () => unescapeUnitName(prefix),
    f: () => `/${unescapeUnitName(instance === '' ? prefix : instance).replace(/^\/+/, '')}`,
    C: () => '/var/cache', E: () => '/etc', L: () => '/var/log', S: () => '/var/lib', t: () => '/run',
    T: () => '/tmp', V: () => '/var/tmp',
    h: () => '/root', s: () => '/bin/bash', u: () => 'root', U: () => '0', g: () => 'root', G: () => '0',
    H: () => host?.hostName() ?? '', l: () => (host?.hostName() ?? '').split('.')[0],
    v: () => host?.kernelRelease() ?? '', m: () => host?.machineId() ?? '', b: () => host?.bootId() ?? '',
    a: () => 'x86-64', o: () => 'ubuntu', w: () => '22.04',
  };
  return (text) => text.replace(/%([A-Za-z0-9%])/g, (whole, letter: string) => lookups[letter]?.() ?? whole);
}
