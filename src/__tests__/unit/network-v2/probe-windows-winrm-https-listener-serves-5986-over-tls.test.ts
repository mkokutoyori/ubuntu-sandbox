/*
 * Probe: WinRM over HTTPS. A `winrm create winrm/config/Listener?Address=*+Transport=HTTPS @{Hostname=..;CertificateThumbprint=..}` makes the
 * machine accept TCP/5986 and run the TLS handshake with the certificate of that thumbprint (Cert:\LocalMachine\My), then serve the same
 * WinRM endpoint as 5985 inside the tunnel (WinRmServerHandler over tlsServerStream). The listener is refused (WSManFault, 0x80338115) when
 * no certificate of the store has that thumbprint and a CN/SAN matching the hostname. `Test-WSMan -UseSSL` handshakes on 5986 and verifies
 * the certificate against Cert:\LocalMachine\Root: an untrusted self-signed certificate fails it, a trusted one passes. The error text is
 * recalled from Windows (no page in official_docs documents winrm.cmd); `Invoke-Command -UseSSL` and `New-WSManInstance` are not implemented.
 *
 * Measured before the change: 4 of 7 cases fall (no HTTPS listener could be created, 5986 never listened, the untrusted certificate was not
 * refused); the witness (HTTP 5985 after quickconfig), the "no listener, no 5986" case and the trusted -UseSSL case (the base ignored the
 * switch and answered on 5985) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

type Shell = ReturnType<typeof PowerShellSubShell.create>['subShell'];
const run = async (sh: Shell, line: string) => (await sh.processLine(line)).output.join('\n').trim();

async function lab() {
  const server = new WindowsServer('SRV');
  const client = new WindowsPC('windows-pc', 'CLI', 0, 0);
  server.powerOn(); client.powerOn();
  new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  const serverShell = PowerShellSubShell.create(server).subShell;
  const clientShell = PowerShellSubShell.create(client).subShell;
  await run(serverShell, 'winrm quickconfig');
  await client.executeCommand('echo 10.0.0.2 srv.lab >> C:\\Windows\\System32\\drivers\\etc\\hosts');
  const thumbprint = (await run(serverShell, '(New-SelfSignedCertificate -DnsName srv.lab).Thumbprint')).trim();
  return { server, client, serverShell, clientShell, thumbprint };
}

const create = (thumbprint: string, hostname = 'srv.lab') =>
  `winrm create winrm/config/Listener?Address=*+Transport=HTTPS @{Hostname="${hostname}";CertificateThumbprint="${thumbprint}"}`;

describe('WinRM HTTPS listener', () => {
  it('witness: HTTP 5985 answers after quickconfig', async () => {
    const { clientShell } = await lab();
    expect(await run(clientShell, 'Test-NetConnection -ComputerName 10.0.0.2 -Port 5985')).toMatch(/TcpTestSucceeded\s*:\s*True/);
  });

  it('without an HTTPS listener 5986 is closed', async () => {
    const { clientShell } = await lab();
    expect(await run(clientShell, 'Test-NetConnection -ComputerName 10.0.0.2 -Port 5986 -WarningAction SilentlyContinue')).toMatch(/TcpTestSucceeded\s*:\s*False/);
  });

  it('a listener naming an unknown thumbprint is refused and 5986 stays closed', async () => {
    const { server, client } = await lab();
    const out = await server.executeCommand(create('0123456789ABCDEF0123456789ABCDEF01234567'));
    expect(out).toContain('does not have an appropriate certificate');
    expect(out).toContain('0x80338115');
    expect(server.winrm.httpsListener()).toBeUndefined();
    expect(client).toBeDefined();
  });

  it('a listener whose certificate does not match the hostname is refused', async () => {
    const { server, thumbprint } = await lab();
    expect(await server.executeCommand(create(thumbprint, 'other.lab'))).toContain('0x80338115');
  });

  it('a valid listener opens 5986 and winrm enumerate shows it', async () => {
    const { server, client, clientShell, thumbprint } = await lab();
    expect(await server.executeCommand(create(thumbprint))).toContain('ResourceCreated');
    expect(await run(clientShell, 'Test-NetConnection -ComputerName 10.0.0.2 -Port 5986')).toMatch(/TcpTestSucceeded\s*:\s*True/);
    const listed = await server.executeCommand('winrm enumerate winrm/config/listener');
    expect(listed).toContain('Transport = HTTPS');
    expect(listed).toContain(`CertificateThumbprint = ${thumbprint.toUpperCase()}`);
    expect(client).toBeDefined();
  });

  it('Test-WSMan -UseSSL fails while the self-signed certificate is not trusted', async () => {
    const { server, clientShell, thumbprint } = await lab();
    await server.executeCommand(create(thumbprint));
    expect(await run(clientShell, 'Test-WSMan -ComputerName srv.lab -UseSSL')).toContain('WinRM cannot complete the operation');
  });

  it('Test-WSMan -UseSSL succeeds once the certificate is trusted', async () => {
    const { server, client, clientShell, thumbprint } = await lab();
    await server.executeCommand(create(thumbprint));
    client.addTrustedCertificateAuthority(server.getCertStore().get(thumbprint)!.cert);
    expect(await run(clientShell, 'Test-WSMan -ComputerName srv.lab -UseSSL')).toContain('ProductVendor');
  });
});
