/*
 * MEASURED: `telnet localhost 22` showed the key exchange packet of a server that had not read the client's
 * identification, /var/log/nginx belonged to root, and the kernel log wrote `e1000 ... (PCI:33MHz:32-bit) link up`, which no driver writes, with no MAC address.
 * AUTHORITY: openssh-portable V_8_9_P1 (kex.c, kex_exchange_identification before kex_setup), nginx-common 1.18.0-6ubuntu14 (postinst), linux v5.15 (drivers/net/ethernet/intel/e1000/e1000_main.c,
 * fs/ext4/super.c), telnet of inetutils.
 * DISCRIMINATION: git stash push -- src/network: every case falls except the WITNESS.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

function machine(): (command: string) => Promise<string> {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  return async (command) => (await server.executeCommand(command)).trimEnd();
}

describe('sshd', () => {
  it('WITNESS: has a listening sshd', async () => {
    expect(await machine()('ss -Hltn "sport = :22" | wc -l')).toBe('2');
  });

  it('shows the banner of sshd alone to a client that says nothing', async () => {
    expect(await machine()('nc -w 1 localhost 22 < /dev/null | xxd -p')).toBe(Buffer.from('SSH-2.0-OpenSSH_8.9p1 Ubuntu-3ubuntu0.6\r\n').toString('hex').replace(/(.{60})/g, '$1\n'));
  });
});

describe('what the packages and the kernel leave', () => {
  it('gives the logs of nginx to www-data, readable by adm', async () => {
    expect(await machine()('stat -c "%n %a %U %G" /var/log/nginx /var/log/nginx/access.log /var/log/nginx/error.log')).toBe(
      '/var/log/nginx 755 root adm\n/var/log/nginx/access.log 640 www-data adm\n/var/log/nginx/error.log 640 www-data adm');
  });

  it('writes the lines of the e1000 driver with the address of the card', async () => {
    const run = machine();
    const mac = await run('cat /sys/class/net/eth0/address');
    expect((await run('dmesg | grep e1000')).split('\n').map((line) => line.replace(/^\[ *[\d.]+\] /, ''))).toEqual([
      'e1000: Intel(R) PRO/1000 Network Driver', 'e1000: Copyright (c) 1999-2006 Intel Corporation.', `e1000 0000:00:03.0 eth0: (PCI:33MHz:32-bit) ${mac}`,
      'e1000 0000:00:03.0 eth0: Intel(R) PRO/1000 Network Connection',
    ]);
    expect(await run('dmesg | grep -c "Quota mode: none."')).toBe('2');
  });
});
