/**
 * Probe: the RPC servers a Windows machine always runs listen on the dynamic range, each under its own process.
 *
 * References (rule 8): Microsoft Learn "Service overview and network port requirements for Windows" (RPC, randomly allocated high TCP ports
 * 49152-65535) and a `netstat -abno` posted on Microsoft Q&A (question 2385255): 49664 lsass.exe, 49665 "Can not obtain ownership information",
 * 49666 EventLog in svchost.exe, 49667 Schedule in svchost.exe, 49668 spoolsv.exe, 49669 without a name again, each on 0.0.0.0 and [::].
 * The two nameless rows are taken for wininit.exe and services.exe. C706 chapter 12: a server that does not offer the interface answers the bind
 * with a rejected context.
 *
 * Simplification stated in TODO.md: the numbers are fixed across restarts.
 *
 * Measured before the change: a workstation listened on 22, 135, 139 and 445 only.
 *
 * Discrimination: against the commit of the endpoint mapper, 6 of 7 cases fall. The WITNESS passes either way: SMB and the mapper answer.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { NDR_TRANSFER_SYNTAX, RpcContextResult, RpcPduType, decodeRpcPdu, encodeRpcPdu } from '@/network/dcerpc/RpcPdu';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

const TARGET = '10.0.0.7';
const RPC_PORTS = [49664, 49665, 49666, 49667, 49668, 49669];

let windows: WindowsPC;
let linux: LinuxPC;
let ps: (line: string) => Promise<string>;

beforeEach(() => {
  restoreProductionDefaults();
  windows = new WindowsPC('windows-pc', 'PC1');
  linux = new LinuxPC('linux-pc', 'NIX');
  const hub = new GenericSwitch('switch-generic', 'SW1');
  [windows, linux].forEach((device, index) => {
    new Cable(`c${index}`).connect(device.getPorts()[0], hub.getPorts()[index]);
    device.getPorts()[0].configureIP(new IPAddress(`10.0.0.${7 + index}`), new SubnetMask('255.255.255.0'));
  });
  windows.setCurrentUser('Administrator');
  const sub = PowerShellSubShell.create(windows).subShell;
  ps = async (line) => (await sub.processLine(line)).output.join('\n');
});

const dynamicPorts = async (): Promise<number[]> =>
  (await ps('Get-NetTCPConnection -State Listen | Where-Object LocalPort -ge 49152 | ForEach-Object { "$($_.LocalAddress) $($_.LocalPort)" }'))
    .split('\n').filter((row) => row.startsWith('0.0.0.0 ')).map((row) => Number(row.split(' ')[1])).sort((a, b) => a - b);

const answers = (port: number): boolean => {
  const socket = linux.getTcpStack().connectNow(TARGET, port);
  socket?.close();
  return socket !== null;
};

describe('the RPC listeners of a Windows machine', () => {
  it('WITNESS: the machine is reachable, SMB and the mapper answer, a port nobody holds does not', () => {
    expect([445, 135, 49700].map(answers)).toEqual([true, true, false]);
  });

  it('six ports are open, on both families', async () => {
    expect(await dynamicPorts()).toEqual(RPC_PORTS);
    const netstat = await windows.executeCommand('netstat -an');
    for (const port of RPC_PORTS) {
      expect(netstat).toMatch(new RegExp(`0\\.0\\.0\\.0:${port}\\s+0\\.0\\.0\\.0:0\\s+LISTENING`));
      expect(netstat).toMatch(new RegExp(`\\[::\\]:${port}\\s+\\[::\\]:0\\s+LISTENING`));
    }
    expect(RPC_PORTS.map(answers)).toEqual(RPC_PORTS.map(() => true));
  });

  it('each belongs to the process of its service', async () => {
    const owners: string[] = [];
    for (const port of RPC_PORTS) {
      owners.push(await ps(`(Get-Process -Id (Get-NetTCPConnection -State Listen -LocalPort ${port})[0].OwningProcess).ProcessName`));
    }
    expect(owners).toEqual(['lsass', 'wininit', 'svchost', 'svchost', 'spoolsv', 'services']);
  });

  it('netstat -b names what the real one names, and says of the two protected processes that it cannot', async () => {
    const rows = (await windows.executeCommand('netstat -abno')).split('\n');
    const under = (port: number): string[] => {
      const at = rows.findIndex((row) => row.includes(`0.0.0.0:${port} `));
      const next = rows.slice(at + 1).findIndex((row) => /^\s+(TCP|UDP)\s/.test(row));
      return rows.slice(at + 1, at + 1 + next).map((row) => row.trim());
    };
    expect(RPC_PORTS.map(under)).toEqual([
      ['[lsass.exe]'], ['Can not obtain ownership information'], ['EventLog', '[svchost.exe]'], ['Schedule', '[svchost.exe]'],
      ['[spoolsv.exe]'], ['Can not obtain ownership information'],
    ]);
  });

  it('a port closes with its service and comes back with the same number, whatever the order', async () => {
    await ps('Stop-Service Spooler -Force');
    await ps('Stop-Service Schedule -Force');
    expect(await dynamicPorts()).toEqual([49664, 49665, 49666, 49669]);
    expect(answers(49667)).toBe(false);
    await ps('Start-Service Schedule');
    expect(await dynamicPorts()).toEqual([49664, 49665, 49666, 49667, 49669]);
    await ps('Start-Service Spooler');
    expect(await dynamicPorts()).toEqual(RPC_PORTS);
  });

  it('a restart of the machine finds the same list', async () => {
    windows.powerOff();
    expect(answers(49664)).toBe(false);
    windows.powerOn();
    expect(await dynamicPorts()).toEqual(RPC_PORTS);
  });

  it('a bind to an interface nobody serves is answered with a rejection, not with silence', () => {
    const socket = linux.getTcpStack().connectNow(TARGET, 49668)!;
    const received: Uint8Array[] = [];
    socket.onData((data) => { if (data instanceof Uint8Array) received.push(data); });
    socket.send(encodeRpcPdu({
      type: RpcPduType.BIND, callId: 7, transferSyntax: NDR_TRANSFER_SYNTAX,
      abstractSyntax: { uuid: '12345678-1234-abcd-ef00-0123456789ab', major: 1, minor: 0 },
    }));
    expect(received.map(decodeRpcPdu)).toEqual([
      { type: RpcPduType.BIND_ACK, callId: 7, secondaryAddress: '49668', result: RpcContextResult.PROVIDER_REJECTION },
    ]);
  });
});
