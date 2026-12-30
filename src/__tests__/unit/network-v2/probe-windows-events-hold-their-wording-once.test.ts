/**
 * An event of a Windows log is held as its fields and a wording shared by the events of its kind, instead of a text of its own:
 * the 2 068 process creation events (4688) of a server of the book each carried 1 580 characters, of which 1 000 never change.
 *
 * Measured on tutoriels/securiser-windows-server-de-zero-a-heros/labs/34-fin-de-la-partie-8.json: the 19 370 events of
 * SRV-ARPEGE weighed 8.4 MB, and the lab goes from 40.3 to 33.2 MB in Node.
 *
 * Discrimination (sources of the parent commit): 3 of the 7 cases fall, the two memory cases and "wevtutil names the user of an
 * event as Get-WinEvent does" (the XML of wevtutil had lost the Security element). Pass either way: the text, the date and the
 * order of the events, the event worded in its own way, the saved form and the events written again after a reopening
 * (non-regression: those are the answers that had to stay).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { PSEventLogProvider } from '@/network/devices/windows/PSEventLogProvider';
import { renderSecurityMessage } from '@/network/devices/windows/eventlog/SecurityEventTemplates';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { heldBy } from '../../support/heldMemory';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const SECURITY = 'Microsoft-Windows-Security-Auditing';
const SCHEDULER = 'Microsoft-Windows-TaskScheduler';
const SCHEDULER_LOG = 'Microsoft-Windows-TaskScheduler/Operational';
const EVENTS = 3_000;
const MEGABYTE = 1_048_576;

const processCreated = (index: number): Record<string, string> => ({
  SubjectUserSid: 'S-1-5-18', SubjectUserName: 'SRV$', SubjectDomainName: 'WORKGROUP', SubjectLogonId: '0x3E7',
  NewProcessId: `0x${(4_096 + index * 4).toString(16)}`, NewProcessName: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', TokenElevationType: '%%1937',
  ProcessId: '0x310', CommandLine: 'pwsh.exe', TargetUserSid: 'S-1-0-0', TargetUserName: '-', TargetDomainName: '-', TargetLogonId: '0x0',
  ParentProcessName: 'C:\\Windows\\System32\\svchost.exe', MandatoryLabel: 'S-1-16-12288',
});
const processText = (index: number): string => renderSecurityMessage(4688, processCreated(index))!;
const taskText = (instance: string): string => `Task Scheduler successfully completed task "\\Watch" ; instance "${instance}" ; action "pwsh.exe" with return code 0.`;

function writeProcesses(log: PSEventLogProvider, count = EVENTS): void {
  for (let index = 0; index < count; index++) log.writeEventLog('Security', SECURITY, 4688, 'SuccessAudit', processText(index), processCreated(index));
}

const written = (log: PSEventLogProvider, name: string, eventId: number) => [...log.getEntriesStructured(name)!].reverse().filter((event) => event.eventId === eventId);

describe('the events of a Windows log', () => {
  let log: PSEventLogProvider;

  beforeEach(() => {
    restoreProductionDefaults();
    log = new PSEventLogProvider();
  });

  it('hold once the wording of the process creations', async () => {
    const { bytes } = await heldBy(() => writeProcesses(log));
    expect(processText(0).length * EVENTS).toBeGreaterThan(4 * MEGABYTE);
    expect(bytes).toBeLessThan(2.5 * MEGABYTE);
  });

  it('hold once a sentence that comes back without fields', async () => {
    const { bytes } = await heldBy(() => {
      for (let index = 0; index < EVENTS; index++) log.writeEventLog('System', 'Policy', 1500, 'Information', ['The Group Policy settings', 'x'.repeat(1_000)].join(' '));
    });
    expect(bytes).toBeLessThan(MEGABYTE);
  });

  it('come back word for word, in order and at their time', () => {
    const start = 1_800_000_000_000;
    let clock = start;
    log.now = () => clock;
    for (let index = 0; index < 40; index++) {
      clock = start + index * 1_000;
      log.writeEventLog('Security', SECURITY, 4688, 'SuccessAudit', processText(index), processCreated(index));
    }
    const events = written(log, 'Security', 4688);
    expect(events.map(({ message }) => message)).toEqual(Array.from({ length: 40 }, (_, index) => processText(index)));
    expect(events.map(({ timeGenerated }) => timeGenerated.getTime())).toEqual(Array.from({ length: 40 }, (_, index) => start + index * 1_000));
    expect(events[39].data).toEqual(processCreated(39));
  });

  it('keep the text of an event worded in its own way', () => {
    const texts = ['{A1-1}', '{A1-2}', '{A1-3}', '{A1-4}', '{A1-5}'].map(taskText);
    const write = (message: string, instance: string): string => log.writeEventLog(SCHEDULER_LOG, SCHEDULER, 201, 'Information', message, { TaskName: '\\Watch', TaskInstanceId: instance, ResultCode: '0' });
    texts.forEach((text, index) => write(text, `{A1-${index + 1}}`));
    write('The task was stopped by the operator.', '{A1-6}');
    write(taskText('{A1-7}').replace('code 0', 'code 1'), '{A1-7}');
    write(taskText('{A1-9}'), '{A1-8}');
    write(taskText('{A1-10}'), '{A1-10}');
    expect(written(log, SCHEDULER_LOG, 201).map(({ message }) => message)).toEqual([
      ...texts, 'The task was stopped by the operator.', taskText('{A1-7}').replace('code 0', 'code 1'), taskText('{A1-9}'), taskText('{A1-10}'),
    ]);
  });

  it('are saved with their whole text', () => {
    writeProcesses(log, 10);
    const saved = JSON.parse(JSON.stringify(log.savedLogs())) as ReturnType<PSEventLogProvider['savedLogs']>;
    const events = saved.logs.find(({ logName }) => logName === 'Security')!.entries.filter(({ eventId }) => eventId === 4688);
    expect(Object.keys(events[9])).toEqual(['index', 'timeGenerated', 'entryType', 'source', 'eventId', 'category', 'message', 'data']);
    expect(events.map(({ message }) => message)).toEqual(Array.from({ length: 10 }, (_, index) => processText(index)));
  });

  it('are the same after a reopening, and the next one follows them', () => {
    writeProcesses(log, 10);
    const reopened = new PSEventLogProvider();
    reopened.restoreLogs(JSON.parse(JSON.stringify(log.savedLogs())) as ReturnType<PSEventLogProvider['savedLogs']>, true);
    const last = written(log, 'Security', 4688)[9].index;
    reopened.writeEventLog('Security', SECURITY, 4688, 'SuccessAudit', processText(10), processCreated(10));
    const events = written(reopened, 'Security', 4688);
    expect(events.map(({ message }) => message)).toEqual(Array.from({ length: 11 }, (_, index) => processText(index)));
    expect(events[10].index).toBeGreaterThan(last);
    expect(reopened.getEntriesStructured('System')!.filter(({ eventId }) => eventId === 6005)).toHaveLength(2);
  });

  it('wevtutil names the user of an event as Get-WinEvent does', async () => {
    const server = new WindowsServer('SRV');
    server.eventLog.writeEventLog('System', 'Policy', 1500, 'Information', 'Applied.', { Kind: 'Machine' }, 'S-1-5-18');
    const shown = await server.executeCommand('wevtutil qe System /q:"*[System[(EventID=1500)]]" /f:xml');
    const cmdlet = await server.executeCommand('powershell -Command "(Get-WinEvent -FilterHashtable @{LogName=\'System\';Id=1500}).ToXml()"');
    expect(cmdlet).toContain("<Security UserID='S-1-5-18'/>");
    expect(shown.trim()).toBe(cmdlet.trim());
  });
});
