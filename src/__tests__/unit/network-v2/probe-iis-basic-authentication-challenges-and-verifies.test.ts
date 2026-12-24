/**
 * Probe — IIS authentication (Set/Get-WebConfigurationProperty on
 * anonymousAuthentication / basicAuthentication, per site and per location).
 * Authority: official Microsoft IIS documentation for the 401 challenge
 * (WWW-Authenticate: Basic realm) and the default-document directory rule.
 * Discriminated with `git stash push -q -- src/network src/powershell`:
 * 6 of 6 cases fall on the base (cmdlets absent, no 401, no directory default document).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

const FILTER_BASIC = 'system.webServer/security/authentication/basicAuthentication';
const FILTER_ANONYMOUS = 'system.webServer/security/authentication/anonymousAuthentication';

async function lab() {
  const server = new WindowsServer('SRV1');
  const client = new LinuxPC('linux-pc', 'CLIENT1');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  new Cable('c1').connect(server.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(client.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress('192.168.90.10'), mask);
  client.getPorts()[0].configureIP(new IPAddress('192.168.90.30'), mask);
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string) => (await shell.processLine(line)).output.join('\n');
  await ps('Install-WindowsFeature -Name Web-Server');
  await ps('New-Item -ItemType Directory -Path C:\\inetpub\\wwwroot\\secure -Force');
  await ps('Set-Content -Path C:\\inetpub\\wwwroot\\secure\\index.htm -Value "classified"');
  await ps('net user Administrator Sup3rSecret!');
  const curl = (args: string) => client.executeCommand(`curl -s ${args} http://192.168.90.10/secure/`);
  return { ps, curl };
}

async function secureWithBasic(ps: (line: string) => Promise<string>) {
  await ps(`Set-WebConfigurationProperty -Filter ${FILTER_ANONYMOUS} -PSPath "IIS:\\Sites\\Default Web Site" -Location secure -Name enabled -Value $false`);
  await ps(`Set-WebConfigurationProperty -Filter ${FILTER_BASIC} -PSPath "IIS:\\Sites\\Default Web Site" -Location secure -Name enabled -Value $true`);
}

describe('IIS Basic authentication', () => {
  it('witness: with anonymous access the directory answers its default document', async () => {
    const { curl } = await lab();
    expect(await curl('')).toContain('classified');
  });

  it('answers 401 with a Basic challenge once anonymous access is off', async () => {
    const { ps, curl } = await lab();
    await secureWithBasic(ps);
    const headers = await curl('-i');
    expect(headers).toMatch(/401 Unauthorized/);
    expect(headers).toMatch(/WWW-Authenticate: Basic realm="192\.168\.90\.10"/i);
    expect(headers).not.toContain('classified');
  });

  it('accepts the account password and serves the page', async () => {
    const { ps, curl } = await lab();
    await secureWithBasic(ps);
    expect(await curl('-u Administrator:Sup3rSecret!')).toContain('classified');
  });

  it('refuses a wrong password and an unknown account', async () => {
    const { ps, curl } = await lab();
    await secureWithBasic(ps);
    expect(await curl('-i -u Administrator:wrong')).toMatch(/401 Unauthorized/);
    expect(await curl('-i -u nobody:Sup3rSecret!')).toMatch(/401 Unauthorized/);
  });

  it('reads the setting back with Get-WebConfigurationProperty', async () => {
    const { ps } = await lab();
    await secureWithBasic(ps);
    const read = (filter: string) => ps(`Get-WebConfigurationProperty -Filter ${filter} -PSPath "IIS:\\Sites\\Default Web Site" -Location secure -Name enabled`);
    expect(await read(FILTER_BASIC)).toMatch(/True/);
    expect(await read(FILTER_ANONYMOUS)).toMatch(/False/);
  });

  it('refuses an unknown site', async () => {
    const { ps } = await lab();
    const out = await ps(`Set-WebConfigurationProperty -Filter ${FILTER_BASIC} -PSPath "IIS:\\Sites\\Nope" -Name enabled -Value $true`);
    expect(out).toMatch(/does not exist/);
  });
});
