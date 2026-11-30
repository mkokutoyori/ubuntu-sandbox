import { it } from 'vitest';
import { createDevice } from '@/network/devices/DeviceFactory';
import { appendFileSync } from 'fs';
it('x', async () => {
  const fw = createDevice('firewall-fortinet', 500, 0) as any;
  for (const l of ['config user local','edit "vpnuser"','set type password','set passwd Abcd1234!x','set two-factor email','next','end','show user local vpnuser','diagnose vpn ssl list','diagnose vpn ssl tunnel disconnect','diagnose vpn ssl ?','config vpn ssl web portal','edit "full-access"','set ?']) appendFileSync('/tmp/zz.out', '> '+l+'\n'+await fw.executeCommand(l)+'\n');
});
