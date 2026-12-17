/*
 * Probe: Invoke-WebRequest -OutFile saves the response body to the file and writes nothing to the pipeline, unless -PassThru is also
 * given. Authority: the PowerShell source, src/Microsoft.PowerShell.Commands.Utility/commands/utility/WebCmdlet/Common/
 * WebRequestPSCmdlet.Common.cs (`ShouldSaveToOutFile => !string.IsNullOrEmpty(OutFile)`, `ShouldWriteToPipeline =>
 * !ShouldSaveToOutFile || PassThru`).
 * Measured before the change: the cmdlet did not declare -OutFile or -PassThru, ignored them, printed the response object and wrote
 * no file, so `Import-Certificate -FilePath` on the downloaded file answered "Cannot find path". 3 of 4 cases fall (git stash); the
 * witness (no -OutFile: the response object reaches the pipeline) passes either way.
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

type Shell = ReturnType<typeof PowerShellSubShell.create>['subShell'];
const run = async (sh: Shell, line: string) => (await sh.processLine(line)).output.join('\n').trim();

async function lab(): Promise<Shell> {
  const server = new LinuxServer('linux-server', 'WEB', 0, 0);
  const client = new WindowsPC('windows-pc', 'CLI', 0, 0);
  server.powerOn(); client.powerOn();
  new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  for (const line of [
    `printf 'server {\\n listen 80;\\n location / { return 200 "contenu-du-fichier"; }\\n}\\n' > /etc/nginx/conf.d/lab.conf`,
    'rm -f /etc/nginx/sites-enabled/default',
    'systemctl restart nginx',
  ]) await server.executeCommand(line);
  return PowerShellSubShell.create(client).subShell;
}

describe('Invoke-WebRequest -OutFile', () => {
  it('saves the body to the file', async () => {
    const shell = await lab();
    await run(shell, 'Invoke-WebRequest -Uri http://10.0.0.2/ca.crt -OutFile C:\\Users\\Public\\ca.crt');
    expect(await run(shell, 'Get-Content C:\\Users\\Public\\ca.crt')).toBe('contenu-du-fichier');
  });

  it('writes nothing to the pipeline', async () => {
    const shell = await lab();
    expect(await run(shell, 'Invoke-WebRequest -Uri http://10.0.0.2/ca.crt -OutFile C:\\Users\\Public\\ca.crt')).toBe('');
  });

  it('with -PassThru, saves the file and also returns the response', async () => {
    const shell = await lab();
    const status = await run(shell, '(Invoke-WebRequest -Uri http://10.0.0.2/ca.crt -OutFile C:\\Users\\Public\\ca.crt -PassThru).StatusCode');
    expect(status).toBe('200');
    expect(await run(shell, 'Get-Content C:\\Users\\Public\\ca.crt')).toBe('contenu-du-fichier');
  });

  it('witness: without -OutFile the response object reaches the pipeline', async () => {
    const shell = await lab();
    expect(await run(shell, '(Invoke-WebRequest -Uri http://10.0.0.2/).Content')).toBe('contenu-du-fichier');
  });
});
