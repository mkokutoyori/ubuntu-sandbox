import { it } from 'vitest';
import { appendFileSync } from 'fs';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
it('t', async () => {
  const pc = new LinuxServer('linux-server','S',0,0); pc.powerOn(); await pc.executeCommand('ip addr add 192.0.2.9/24 dev eth0');
  for (const c of ["printf '[Unit]\\nDescription=N\\n[Service]\\nExecStart=/bin/sleep 100\\n[Install]\\nWantedBy=multi-user.target\\n' > /etc/systemd/system/neuf.service", "systemctl status neuf", "systemctl is-enabled neuf", "systemctl start neuf; echo $?", "systemctl enable neuf; echo $?", "systemctl is-enabled rien; echo $?", "systemctl status rien; echo $?", "sed -i s/100/200/ /etc/systemd/system/neuf.service", "systemctl restart neuf", "systemctl status neuf", "systemctl show -p NeedDaemonReload neuf", "rm /etc/systemd/system/neuf.service", "systemctl status neuf"]) { appendFileSync('/tmp/q.txt', '$ '+c+'\n'+await pc.executeCommand(c)+'\n'); await new Promise(r=>setTimeout(r,10)); }
});
