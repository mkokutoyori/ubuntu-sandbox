/*
 * Probe: `1..3 | ForEach-Object { Invoke-WebRequest … }` made ONE request: a statement that waits for a reply is replayed, and the replies were
 * kept by the text of the request, so the second identical request was answered with the first reply without touching the wire. Each occurrence now
 * has its own reply. The request also presented itself as `curl/8.5.0`; PSUserAgent.cs (PowerShell v7.6.0) builds
 * `Mozilla/5.0 (Windows NT 10.0; <OSDescription>; <culture>) PowerShell/<version>`, -UserAgent replaces it, and $PSCulture/$PSUICulture exist.
 *
 * Before the change 4 of 6 cases fall; the two witnesses (one request leaves one line in the web server's log; a side effect between two
 * identical requests still gives an answer) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function lab() {
  const server = new LinuxServer('linux-server', 'WEB', 0, 0);
  const client = new WindowsPC('windows-pc', 'CLI', 0, 0);
  server.powerOn(); client.powerOn();
  new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  await server.executeCommand('systemctl restart nginx');
  const { subShell } = PowerShellSubShell.create(client);
  const type = async (line: string) => (await subShell.processLine(line)).output.join('\n').trim();
  const visits = async () => (await server.executeCommand('cat /var/log/nginx/access.log')).split('\n').filter(line => line.startsWith('10.0.0.1 '));
  return { type, visits, client };
}

describe('Invoke-WebRequest repeats and names itself', () => {
  it('witness: one request, one visit', async () => {
    const { type, visits } = await lab();
    await type('Invoke-WebRequest http://10.0.0.2/ | Out-Null');
    expect(await visits()).toHaveLength(1);
  });

  it('three identical requests in one statement are three visits', async () => {
    const { type, visits } = await lab();
    expect(await type('1..3 | ForEach-Object { (Invoke-WebRequest http://10.0.0.2/).StatusCode }')).toBe('200\n200\n200');
    expect(await visits()).toHaveLength(3);
  });

  it('witness: a file written between two identical requests does not lose the second answer', async () => {
    const { type } = await lab();
    expect(await type('1..2 | ForEach-Object { (Invoke-WebRequest http://10.0.0.2/).StatusCode; Add-Content C:\\Users\\User\\n.txt x }')).toBe('200\n200');
  });

  it('presents PowerShell, not curl', async () => {
    const { type, visits } = await lab();
    await type('Invoke-WebRequest http://10.0.0.2/ | Out-Null');
    expect((await visits())[0]).toMatch(/"Mozilla\/5\.0 \(Windows NT 10\.0; Microsoft Windows 10\.0\.\d+; en-US\) PowerShell\/7\.6\.0"$/);
  });

  it('-UserAgent replaces it', async () => {
    const { type, visits } = await lab();
    await type('Invoke-WebRequest http://10.0.0.2/ -UserAgent Cafetiere/1.0 | Out-Null');
    expect((await visits())[0]).toMatch(/"Cafetiere\/1\.0"$/);
  });

  it('$PSCulture and $PSUICulture name the culture', async () => {
    const { type, client } = await lab();
    expect(await type('"$PSCulture $PSUICulture"')).toBe('en-US en-US');
    await type('Set-Culture fr-FR');
    const session = PowerShellSubShell.create(client).subShell;
    expect((await session.processLine('"$PSCulture $PSUICulture"')).output.join('')).toBe('fr-FR en-US');
  });
});
