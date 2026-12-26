const MIB_SUBTREES: Readonly<Record<string, string>> = Object.freeze({
  iso: '1',
  internet: '1.3.6.1',
  mib_2: '1.3.6.1.2.1',
  'mib-2': '1.3.6.1.2.1',
  system: '1.3.6.1.2.1.1',
  interfaces: '1.3.6.1.2.1.2',
  snmpvacmmib: '1.3.6.1.6.3.16',
  snmpusmmib: '1.3.6.1.6.3.15',
  snmpcommunitymib: '1.3.6.1.6.3.18',
});

export function mibSubtreeOid(token: string): string | null {
  if (/^\d+(\.\d+)*$/.test(token)) return token;
  return MIB_SUBTREES[token.toLowerCase()] ?? null;
}
