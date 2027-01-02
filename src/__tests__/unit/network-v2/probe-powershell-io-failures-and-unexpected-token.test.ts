/*
 * 1. A write that a mapped drive refuses. `Set-Content` printed the bare
 *    system message, without the name of the cmdlet nor an error record.
 *    Capture of a share that does not answer (stackoverflow.com, "Set-Content :
 *    The network name cannot be found."): `CategoryInfo : WriteError:
 *    (\\...:String) [Set-Content], IOException`, `FullyQualifiedErrorId :
 *    GetContentWriterIOError,Microsoft.PowerShell.Commands.SetContentCommand`;
 *    the same identifier for Add-Content. The suffix ` : '<path>'.` is the one
 *    .NET 10 adds (Win32Marshal.cs, tag v10.0.0).
 * 2. `Write-Output )` named the class of the token. Captures
 *    (stackoverflow.com, tag powershell): `Unexpected token ')' in expression
 *    or statement.`, `~` as long as the token, `FullyQualifiedErrorId :
 *    UnexpectedToken`.
 *
 * DISCRIMINATION: on the code of d1db45531, 6 of 7 cases fall; the one that
 * passes on both sides is the witness, the write before the session is cut.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask, MACAddress } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => { resetCounters(); MACAddress.resetCounter(); });

type Shell = (line: string) => Promise<string>;

function shellOf(device: WindowsPC): Shell {
  const sub = PowerShellSubShell.create(device).subShell;
  return async (line) => (await sub.processLine(line)).output.join('\n').trim();
}

async function mappedDrive(): Promise<{ station: Shell; cut: () => Promise<void> }> {
  const host = new WindowsServer('SRV1');
  const pc = new WindowsPC('windows-pc', 'POSTE');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  for (const device of [host, pc, sw]) device.powerOn();
  new Cable('c1').connect(host.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(pc.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  host.getPorts()[0].configureIP(new IPAddress('10.0.0.10'), mask);
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.40'), mask);
  host.setCurrentUser('Administrator');
  const server = shellOf(host);
  const station = shellOf(pc);
  await server('New-LocalUser -Name marie -Password (ConvertTo-SecureString "Trois-cafes-sans-sucre!" -AsPlainText -Force)');
  await server('New-Item -ItemType Directory -Path C:\\Compta');
  await server('icacls C:\\Compta /grant "marie:(OI)(CI)M"');
  await server('New-SmbShare -Name Compta -Path C:\\Compta -ChangeAccess marie');
  await station('net use Z: \\\\10.0.0.10\\Compta /user:marie Trois-cafes-sans-sucre!');
  return {
    station,
    cut: async () => {
      await server('net user marie Nouveau-mot-de-passe-1');
      await server('Close-SmbSession -ClientComputerName 10.0.0.40 -Force');
    },
  };
}

const REFUSED = 'The user name or password is incorrect.';

describe('a write to a mapped drive that no longer answers', () => {
  it('WITNESS: the write goes through before the session is cut', async () => {
    const { station } = await mappedDrive();
    await station('Set-Content Z:\\clients.csv x');
    expect(await station('Get-Content Z:\\clients.csv')).toBe('x');
  }, 60_000);

  it('Set-Content names itself and the path, with the record of an IOException', async () => {
    const { station, cut } = await mappedDrive();
    await cut();
    expect(await station('Set-Content Z:\\clients.csv x')).toBe(`Set-Content: ${REFUSED} : 'Z:\\clients.csv'.`);
    expect(await station('$Error[0].FullyQualifiedErrorId')).toBe('GetContentWriterIOError,Microsoft.PowerShell.Commands.SetContentCommand');
    expect(await station('$Error[0].CategoryInfo.Category')).toBe('WriteError');
    expect(await station('$Error[0].Exception.GetType().FullName')).toBe('System.IO.IOException');
  }, 60_000);

  it('Add-Content fails alike', async () => {
    const { station, cut } = await mappedDrive();
    await cut();
    expect(await station('Add-Content Z:\\clients.csv x')).toBe(`Add-Content: ${REFUSED} : 'Z:\\clients.csv'.`);
    expect(await station('$Error[0].FullyQualifiedErrorId')).toBe('GetContentWriterIOError,Microsoft.PowerShell.Commands.AddContentCommand');
  }, 60_000);

  it('New-Item for a file', async () => {
    const { station, cut } = await mappedDrive();
    await cut();
    expect(await station('New-Item -ItemType File Z:\\nouveau.txt')).toBe(`New-Item: ${REFUSED} : 'Z:\\nouveau.txt'.`);
  }, 60_000);
});

describe('a token that no statement expects', () => {
  it('a closing parenthesis', async () => {
    const ps = shellOf(new WindowsPC('windows-pc', 'PC'));
    expect((await ps('Write-Output )')).split('\n')).toEqual([
      'ParserError:', 'Line |', '   1 | Write-Output )', '     |              ~', "     | Unexpected token ')' in expression or statement.",
    ]);
  });

  it('a closing brace', async () => {
    const ps = shellOf(new WindowsPC('windows-pc', 'PC'));
    expect(await ps('} else {')).toContain("Unexpected token '}' in expression or statement.");
  });

  it('the identifier of the error', async () => {
    const ps = shellOf(new WindowsPC('windows-pc', 'PC'));
    expect(await ps("try { Invoke-Expression 'Write-Output )' } catch { $_.FullyQualifiedErrorId }"))
      .toBe('UnexpectedToken,Microsoft.PowerShell.Commands.InvokeExpressionCommand');
  });
});
