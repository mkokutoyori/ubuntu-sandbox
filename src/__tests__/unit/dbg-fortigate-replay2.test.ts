import { it } from 'vitest';
import { writeFileSync } from 'fs';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import '../unit/new_firewall/fortigateBatteryHarness';
it('replay2', async () => {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const command of ['config system sdwan','set status enable','config zone','edit "WAN_ZONE"','next','end','show system sdwan','config firewall policy','edit 1','set srcintf "port1"','next','end', 'show firewall policy', 'config system interface', 'edit "dmzx"', 'set ip 10.9.9.1 255.255.255.0', 'next', 'end', 'show system interface dmzx']) {
    out.push(`${fgt.getPrompt()} ${command}\n${await fgt.executeCommand(command)}`);
  }
  writeFileSync('/tmp/dbg-replay2.txt', out.join('\n---\n'));
});
