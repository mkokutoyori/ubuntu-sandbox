import { it } from 'vitest';
import { createDevice } from '@/network/devices/DeviceFactory';
import { appendFileSync } from 'fs';
it('x', async () => {
  const sw = createDevice('switch-cisco', 0, 0) as any;
  for (const l of ['enable','configure terminal','mac address-table static 03bf.0a0a.0a64 vlan 1 interface FastEthernet0/2 FastEthernet0/3','mac address-table static 0000.1111.2222 vlan 1 interface FastEthernet0/2','mac address-table static 0000.1111.2222 vlan 1 interface ?','end','show mac address-table static']) appendFileSync('/tmp/zz.out', '> '+l+'\n'+await sw.executeCommand(l)+'\n');
});
