/*
 * A Windows host emits syslog with Send-SyslogMessage, the function of the Posh-SYSLOG 4.1.5 module, over real frames:
 * UDP datagrams and TCP streams cross the switch to a Linux rsyslog collector, are parsed by the ported engine (RFC 5424
 * and RFC 3164, octet-counted framing) and land in the collector's files. Windows Event Log entries written through either
 * interface are read back by Get-WinEvent and forwarded by the same command.
 *
 * The authority is the module itself (src/network/devices/windows/modules/Posh-SYSLOG/4.1.5): Server, Message, Severity and
 * Facility are mandatory, Severity and Facility are the Syslog_Severity and Syslog_Facility enums (an unknown name is an
 * argument transformation error, not a validation error), and Get-SyslogHostname sends the static IP of the adapter as
 * HOSTNAME when neither the adapter nor the machine has a DNS suffix. The simulator ships the module in
 * the shared folder of $env:PSModulePath of every Windows machine.
 *
 * The previous version of this file encoded the cmdlet the simulator had invented: no module to install, Severity and
 * Facility optional, the machine name as HOSTNAME and a ValidateSet refusal for an unknown severity. On that commit's
 * successor (the module port) 5 of the 6 cases fell for those reasons, and were rewritten here against the source. The case
 * that passes either way is the WITNESS for the Event Log: eventcreate read back by wevtutil, which proves the store is
 * shared and that the forwarded entry of the eventcreate case is not an artefact of the lab.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { poshSyslogLab as lab, runPosh as run } from '@/__tests__/support/poshSyslog';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.clear();
});

describe('Send-SyslogMessage over the wire', () => {
  it('an RFC 5424 datagram is filed by the collector under the static address of the adapter', async () => {
    const { collector, shell } = await lab();
    const framesIn = (): number => collector.getPorts()[0].getCounters().framesIn;
    const before = framesIn();
    const out = await run(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message "disk almost full" -Severity Warning -Facility local4 -ApplicationName backup');
    expect(out).toBe('');
    expect(framesIn()).toBeGreaterThan(before);
    expect(await collector.executeCommand('grep "disk almost full" /var/log/syslog')).toMatch(/ 10\.0\.0\.10 backup\[\d+\] disk almost full$/m);
  }, 60_000);

  it('-RFC3164 sends the BSD format; the priority decides which file the rule keeps', async () => {
    const { collector, shell } = await lab();
    await run(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message "login failed" -Severity Error -Facility auth -ApplicationName winlogon -RFC3164');
    expect(await collector.executeCommand('cat /var/log/auth.log')).toMatch(/ 10\.0\.0\.10 winlogon login failed$/m);
    expect(await collector.executeCommand('grep -c "login failed" /var/log/syslog')).toBe('0');
  }, 60_000);

  it('TCP with octet counting reaches imtcp; a closed port is an error, not a silent success', async () => {
    const { collector, shell } = await lab();
    expect(await run(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message "over tcp" -Severity Informational -Facility user -Transport TCP')).toBe('');
    expect(await collector.executeCommand('grep "over tcp" /var/log/syslog')).toContain('over tcp');
    await collector.executeCommand('systemctl stop rsyslog');
    expect(await run(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message "nobody home" -Severity Informational -Facility user -Transport TCP')).toContain('actively refused');
  }, 60_000);

  it('an unknown severity is an argument transformation error of the Syslog_Severity enum', async () => {
    const { shell } = await lab();
    const out = await run(shell, 'Send-SyslogMessage -Server 10.0.0.50 -Message x -Severity Loud -Facility user');
    expect(out).toContain("Cannot process argument transformation on parameter 'Severity'.");
    expect(out).toContain('"Syslog_Severity"');
  }, 60_000);
});

describe('the Event Log is one store behind two interfaces', () => {
  it('an entry written by eventcreate (cmd) is forwarded by the pipeline', async () => {
    const { windows, collector, shell } = await lab();
    await windows.executeCommand('eventcreate /T WARNING /ID 501 /L APPLICATION /SO LabApp /D "queue depth above threshold"');
    const forwarded = await run(shell, 'Get-WinEvent -LogName Application -MaxEvents 5 | Where-Object { $_.Id -eq 501 } | ForEach-Object { Send-SyslogMessage -Server 10.0.0.50 -Message $_.Message -ApplicationName LabApp -Severity Warning -Facility user }');
    expect(forwarded).toBe('');
    expect(await collector.executeCommand('grep "queue depth above threshold" /var/log/syslog')).toContain('10.0.0.10 LabApp');
  }, 60_000);

  it('an entry written by eventcreate (PowerShell) is read back by wevtutil (cmd)', async () => {
    const { windows, shell } = await lab();
    await run(shell, 'eventcreate /l Application /so LabTool /id 777 /t INFORMATION /d "nightly job done"');
    expect(await windows.executeCommand('wevtutil qe Application /c:5 /rd:true /f:text')).toContain('nightly job done');
  }, 60_000);
});
