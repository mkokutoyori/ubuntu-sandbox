/**
 * Probe: a client that gave up its connection does not connect later, when the port opens.
 *
 * Reference (rule 8): RFC 9293 section 3.10.4, CLOSE call in SYN-SENT: "Delete the TCB". An application that failed to connect closes its
 * socket, so its SYN stops being retransmitted.
 *
 * Measured before the change, in chapter 15 of the Windows Server book: `mstsc` refused by the firewall in chapter 11 left its socket in
 * SYN-SENT; the SYN sent again after the firewall was repaired opened a connection that nobody used, and `netstat` on the server showed it
 * ESTABLISHED for the rest of the book.
 *
 * Discrimination (git show of the base files): the seven dial cases fall; the WITNESS passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import type { TcpStack } from '@/network/tcp/TcpStack';
import { dialRdp } from '@/network/devices/windows/server/rdp/RdpClient';
import { dialSmbShare, requestShareEnum } from '@/network/devices/windows/server/smb/SmbClient';
import { dialLdap } from '@/network/devices/windows/server/ad/ldap/LdapClient';
import { dialKdc } from '@/network/kerberos/KerberosClient';
import { queryRemoteReplicationStatus } from '@/network/devices/windows/server/ad/replication/ReplicationSession';
import { syncWithWsus } from '@/network/devices/windows/server/wsus/WsusRole';

const SERVER = '10.0.0.1';
const WINDOW_OF_RETRANSMISSION_MS = 20_000;

let clock: VirtualTimeScheduler;
let server: WindowsServer;
let client: WindowsServer;
let onServer: (line: string) => Promise<string>;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  server = new WindowsServer('windows-server', 'SRV');
  client = new WindowsServer('windows-server', 'CLI');
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const mask = new SubnetMask('255.255.255.0');
  [server, client].forEach((device, index) => {
    device.powerOn();
    new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]);
    device.getPorts()[0].configureIP(new IPAddress(index === 0 ? SERVER : '10.0.0.2'), mask);
  });
  server.setCurrentUser('Administrator');
  const { subShell } = PowerShellSubShell.create(server);
  onServer = async (line) => (await subShell.processLine(line)).output.join('\n');
});

const listen = (port: number): void => {
  server.getTcpStack().listen(port, { onAccept: () => undefined, reuseAddress: true } as never, SERVER);
};
const accepted = async (port: number): Promise<string> =>
  onServer(`netstat -an | Select-String "${SERVER}:${port} .*ESTABLISHED"`);

const CREDENTIALS = { username: 'x', password: 'y' };
const DIALS: ReadonlyArray<readonly [string, number, (tcpStack: TcpStack) => unknown]> = [
  ['Remote Desktop', 3389, (tcpStack) => dialRdp(tcpStack, SERVER, 'x', 'y', { verifier: { verify: () => ({ ok: true }) } } as never)],
  ['an SMB session', 445, (tcpStack) => dialSmbShare({ tcpStack, targetIp: SERVER, share: 'X', ...CREDENTIALS } as never)],
  ['the list of SMB shares', 445, (tcpStack) => requestShareEnum({ tcpStack, targetIp: SERVER, ...CREDENTIALS } as never)],
  ['LDAP', 389, (tcpStack) => dialLdap(tcpStack, SERVER)],
  ['a KDC', 88, (tcpStack) => dialKdc(tcpStack, SERVER)],
  ['a replication partner', 135, (tcpStack) => queryRemoteReplicationStatus(tcpStack, SERVER)],
  ['WSUS', 8530, (tcpStack) => syncWithWsus(tcpStack, SERVER, 8530, {} as never)],
];

describe('a dial dropped by the firewall', () => {
  it('WITNESS: once the port is open, a new connection is accepted', async () => {
    listen(8530);
    await onServer('New-NetFirewallRule -Name open -DisplayName open -Direction Inbound -Protocol TCP -LocalPort 8530 -Action Allow');
    expect(client.getTcpStack().connect(SERVER, 8530)?.state).toBe('established');
    expect(await accepted(8530)).toContain('ESTABLISHED');
  });

  for (const [name, port, dial] of DIALS) {
    it(`${name} stays failed after the firewall opens`, async () => {
      listen(port);
      await onServer(`New-NetFirewallRule -Name shut -DisplayName shut -Direction Inbound -Protocol TCP -LocalPort ${port} -Action Block`);
      dial(client.getTcpStack());
      await onServer('Remove-NetFirewallRule -Name shut');
      await onServer(`New-NetFirewallRule -Name open -DisplayName open -Direction Inbound -Protocol TCP -LocalPort ${port} -Action Allow`);
      clock.advance(WINDOW_OF_RETRANSMISSION_MS);
      expect((await accepted(port)).trim()).toBe('');
    });
  }
});
