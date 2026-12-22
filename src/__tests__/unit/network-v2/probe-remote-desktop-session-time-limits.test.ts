/**
 * Probe — the time limits of Remote Desktop sessions, set by policy.
 *
 * Measured before the change: MaxDisconnectionTime, MaxIdleTime, MaxConnectionTime and fResetBroken were stored in the
 * registry and never read; a disconnected session lived for ever.
 *
 * Authority: Microsoft Learn, "Troubleshoot unexpected RDS session locks or disconnections" (policy key, REG_DWORD names,
 * milliseconds, taken into account at the next connection) and policy CSP ADMX_TerminalServer (a disconnected session is
 * deleted, an active one is disconnected, or ended with "End session when time limits are reached"; the console is exempt).
 * The two-minute warning is not sent: the simulated client has no window to show it in.
 *
 * Discrimination: 4 of the 5 cases fail before the change; the witness (no policy) passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

const POLICY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Terminal Services';
const PASSWORD = 'Bureau-Distant-2024!';
const MINUTE = 60_000;

async function buildLab() {
  const server = new WindowsServer('SRV1');
  const client = new WindowsPC('windows-pc', 'PC1');
  new Cable('c1').connect(server.getPorts()[0], client.getPorts()[0]);
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress('192.168.95.10'), mask);
  client.getPorts()[0].configureIP(new IPAddress('192.168.95.20'), mask);
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server as never).subShell;
  const srv = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');
  await srv('Set-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections -Value 0');
  await srv(`net user alice ${PASSWORD}`);
  await srv('net localgroup "Remote Desktop Users" alice /add');
  await srv(`New-Item "${POLICY}" -Force`);
  const limit = (name: string, value: number): Promise<string> => srv(`Set-ItemProperty "${POLICY}" -Name ${name} -Value ${value}`);
  const enter = (): void => {
    const connection = client.openRdpDesktop('192.168.95.10', 3389, 'alice', PASSWORD);
    if (connection === null || 'stage' in connection) throw new Error('no session');
  };
  const states = (): string[] => server.rdp.sessions.list().map((session) => session.state);
  return { server, srv, limit, enter, states };
}

describe('Remote Desktop session time limits', () => {
  beforeEach(() => restoreProductionDefaults());

  it('disconnects an idle session, then deletes the disconnected one', async () => {
    const { server, limit, enter, states } = await buildLab();
    await limit('MaxIdleTime', 15 * MINUTE);
    await limit('MaxDisconnectionTime', 60 * MINUTE);
    enter();
    server.advanceTime(14 * MINUTE);
    expect(states()).toEqual(['Active']);
    server.advanceTime(2 * MINUTE);
    expect(states()).toEqual(['Disconnected']);
    server.advanceTime(61 * MINUTE);
    expect(states()).toEqual([]);
  });

  it('ends the session at the limit when fResetBroken asks for it', async () => {
    const { server, limit, enter, states } = await buildLab();
    await limit('MaxIdleTime', 15 * MINUTE);
    await limit('fResetBroken', 1);
    enter();
    server.advanceTime(16 * MINUTE);
    expect(states()).toEqual([]);
  });

  it('bounds an active session whatever its user types', async () => {
    const { server, limit, enter, states } = await buildLab();
    await limit('MaxConnectionTime', 30 * MINUTE);
    enter();
    server.advanceTime(20 * MINUTE);
    server.rdp.sessions.list().forEach((session) => server.rdp.sessions.touch(session.sessionId));
    server.advanceTime(11 * MINUTE);
    expect(states()).toEqual(['Disconnected']);
  });

  it('applies to the sessions opened after the policy, not to those already there', async () => {
    const { server, limit, enter, states } = await buildLab();
    enter();
    await limit('MaxIdleTime', 15 * MINUTE);
    server.advanceTime(16 * MINUTE);
    expect(states()).toEqual(['Active']);
    enter();
    server.advanceTime(16 * MINUTE);
    expect(states()).toContain('Disconnected');
  });

  it('witness: without a policy a session has no limit', async () => {
    const { server, enter, states } = await buildLab();
    enter();
    server.advanceTime(600 * MINUTE);
    expect(states()).toEqual(['Active']);
  });
});
