/*
 * Probe: Send-SyslogMessage -Verbose prints the messages of Posh-SYSLOG 4.1.5 in the order its blocks run.
 *
 * Authority: the module source shipped with every Windows machine (src/network/devices/windows/modules/Posh-SYSLOG/4.1.5).
 * public/Send-SyslogMessage.ps1: Begin writes 'Selected Transport is UDP|TCP', connects, then, without -Hostname,
 * 'No Hostname value provided, Detecting correct HOSTNAME value...' and the message of the rule Get-SyslogHostname.ps1 took;
 * Process writes the Facility/Severity numbers, the PRI, the APP-NAME line when -ApplicationName is absent, the format line
 * (with the source's own "Maxmimum"), 'Message attempting to send is:', the two shortening lines past 1024/2048 bytes,
 * for TCP 'Framing method is:' and the line of the framing branch (which prints the UNFRAMED message), and
 * Send-UDPMessage.ps1 / Send-TCPMessage.ps1 write the datagram as ASCII; End writes 'Cleaning up the UDP client object',
 * or for TCP the writer line of Send-SyslogMessage, the writer and stream lines of Disconnect-TCPWriter.ps1 and the
 * client line. A connection refused in Begin throws before any cleanup line: End never runs.
 *
 * Discrimination (git stash push -u of everything but this probe and src/__tests__/support/poshSyslog.ts): the base had an
 * invented cmdlet that wrote no Verbose line at all, so every case that expects a VERBOSE line falls there (8 of 9; the
 * octet-count case falls since it demands the datagram line, which it found vacuously empty in a first draft). The case
 * without -Verbose passes either way: it is the WITNESS that the stream stays silent unless asked.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { poshSyslogLab, runPosh, type PoshShell } from '@/__tests__/support/poshSyslog';
import type { LinuxServer } from '@/network/devices/LinuxServer';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.clear();
});

const RFC5424_STAMP = String.raw`\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}[+-]\d\d:\d\d`;
const RFC3164_STAMP = String.raw`[A-Z][a-z]{2} [ \d]\d \d\d:\d\d:\d\d`;

const verboseLines = (output: string): string[] =>
  output.split('\n').filter(line => line.startsWith('VERBOSE: ')).map(line => line.slice('VERBOSE: '.length));

function expectLines(actual: string[], expected: (string | RegExp)[]): void {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((line, index) => {
    if (typeof line === 'string') expect(actual[index]).toBe(line);
    else expect(actual[index]).toMatch(line);
  });
}

let shell: PoshShell;
let collector: LinuxServer;

beforeEach(async () => {
  ({ shell, collector } = await poshSyslogLab());
});

describe('Send-SyslogMessage -Verbose', () => {
  it('UDP without -Hostname or -ApplicationName: transport, hostname detection, PRI, APP-NAME, format, message, datagram, cleanup', async () => {
    const lines = verboseLines(await runPosh(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message "disk full" -Severity Warning -Facility local4 -Verbose'));
    expectLines(lines, [
      'Selected Transport is UDP',
      'No Hostname value provided, Detecting correct HOSTNAME value...',
      'A statically assigned IP was detected as the source for the route to 10.0.0.10, so the static IP (10.0.0.10) will be used as the HOSTNAME value.',
      'Syslog Facility value is 20, Severity value is 4',
      'Priority (PRI) is 164',
      'No APP-NAME value was provided by caller, using previously detected value: PowerShell',
      'Using RFC 5424 message format. Maxmimum length of 2048 bytes.',
      new RegExp(`^Message attempting to send is: <164>1 ${RFC5424_STAMP} 10\\.0\\.0\\.10 PowerShell \\d+ - - disk full$`),
      new RegExp(`^<164>1 ${RFC5424_STAMP} 10\\.0\\.0\\.10 PowerShell \\d+ - - disk full$`),
      'Cleaning up the UDP client object',
    ]);
  }, 60_000);

  it('TCP with octet counting: the framing line shows the unframed message, the datagram carries the count, four cleanup lines', async () => {
    const lines = verboseLines(await runPosh(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message "over tcp" -Severity Informational -Facility user -Transport TCP -Hostname SRV -ApplicationName app -Verbose'));
    const message = new RegExp(`<14>1 ${RFC5424_STAMP} SRV app \\d+ - - over tcp$`);
    expectLines(lines, [
      'Selected Transport is TCP',
      'Syslog Facility value is 1, Severity value is 6',
      'Priority (PRI) is 14',
      'Using RFC 5424 message format. Maxmimum length of 2048 bytes.',
      new RegExp(`^Message attempting to send is: ${message.source}`),
      'Framing method is: Octet-Counting',
      new RegExp(`^Octet-Counting - Framed message is: ${message.source}`),
      new RegExp(`^\\d+ ${message.source}`),
      'Cleaning up the TCP writer object',
      'Cleaning up the TCP writer object',
      'Cleaning up the TCP stream object',
      'Cleaning up the TCP client object',
    ]);
  }, 60_000);

  it('the octet count is the byte length of the message it frames', async () => {
    const lines = verboseLines(await runPosh(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message "count me" -Severity Informational -Facility user -Transport TCP -Hostname SRV -ApplicationName app -Verbose'));
    const datagram = lines.find(line => /^\d+ </.test(line)) ?? '';
    expect(datagram).not.toBe('');
    const [count, ...rest] = datagram.split(' ');
    expect(Number(count)).toBe(rest.join(' ').length);
    expect(await collector.executeCommand('grep -c "count me" /var/log/syslog')).toBe('1');
  }, 60_000);

  it('Non-Transparent-Framing and None print their own branch line', async () => {
    const nonTransparent = verboseLines(await runPosh(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message nt -Severity Notice -Facility user -Transport TCP -FramingMethod Non-Transparent-Framing -Hostname SRV -ApplicationName app -Verbose'));
    expect(nonTransparent[5]).toBe('Framing method is: Non-Transparent-Framing');
    expect(nonTransparent[6]).toMatch(new RegExp(`^Non-Transparent-Framing - Framed message is: <13>1 ${RFC5424_STAMP} SRV app \\d+ - - nt$`));
    const none = verboseLines(await runPosh(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message none -Severity Notice -Facility user -Transport TCP -FramingMethod None -Hostname SRV -ApplicationName app -Verbose'));
    expect(none[5]).toBe('Framing method is: None');
    expect(none[6]).toBe("No change to the message for framing type 'none'");
    expect(none[7]).toMatch(new RegExp(`^<13>1 ${RFC5424_STAMP} SRV app \\d+ - - none$`));
  }, 60_000);

  it('-RFC3164 prints the BSD format line and a BSD message', async () => {
    const lines = verboseLines(await runPosh(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message bsd -Severity Error -Facility auth -RFC3164 -Hostname SRV -ApplicationName app -Verbose'));
    expect(lines[3]).toBe('Using RFC 3164 message format. Maxmimum length of 1024 bytes (section 4.1)');
    expect(lines[4]).toMatch(new RegExp(`^Message attempting to send is: <35>${RFC3164_STAMP} SRV app bsd$`));
  }, 60_000);

  it('a message longer than the format allows is announced, shortened and sent shortened', async () => {
    const lines = verboseLines(await runPosh(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message ("x" * 3000) -Severity Error -Facility auth -RFC3164 -Hostname SRV -ApplicationName app -Verbose'));
    expect(lines[5]).toBe('Message was too long and was shortened to 1024 characters');
    expect(lines[6].startsWith('Shortened message is: <35>')).toBe(true);
    expect(lines[6].length - 'Shortened message is: '.length).toBe(1024);
    expect(lines[7]).toHaveLength(1024);
  }, 60_000);

  it('$VerbosePreference = Continue shows the same lines without -Verbose', async () => {
    const lines = verboseLines(await runPosh(shell, '$VerbosePreference = "Continue"; Send-SyslogMessage -Server 10.0.0.50 -Message pref -Severity Error -Facility auth -Hostname SRV -ApplicationName app'));
    expect(lines[0]).toBe('Selected Transport is UDP');
    expect(lines.at(-1)).toBe('Cleaning up the UDP client object');
  }, 60_000);

  it('without -Verbose nothing is printed', async () => {
    expect(await runPosh(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message quiet -Severity Error -Facility auth')).toBe('');
  }, 60_000);

  it('a refused TCP connection stops in Begin: the transport line, then the error, and no cleanup line', async () => {
    await collector.executeCommand('systemctl stop rsyslog');
    const output = await runPosh(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message nobody -Severity Informational -Facility user -Transport TCP -Verbose');
    expect(verboseLines(output)).toEqual(['Selected Transport is TCP']);
    expect(output).toContain('actively refused');
  }, 60_000);
});
