const CISCO_INTERFACE_ABBREVIATIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^TenGigabitEthernet/i, 'Te'],
  [/^FortyGigabitEthernet/i, 'Fo'],
  [/^GigabitEthernet/i, 'Gi'],
  [/^FastEthernet/i, 'Fa'],
  [/^Ethernet/i, 'Et'],
  [/^Serial/i, 'Se'],
  [/^Loopback/i, 'Lo'],
  [/^Port-channel/i, 'Po'],
  [/^Vlan/i, 'Vl'],
];

export function ciscoShortInterfaceName(name: string): string {
  for (const [re, abbr] of CISCO_INTERFACE_ABBREVIATIONS) {
    if (re.test(name)) return name.replace(re, abbr);
  }
  return name;
}
