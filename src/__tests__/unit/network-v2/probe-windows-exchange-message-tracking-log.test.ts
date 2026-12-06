/**
 * Exchange message tracking log, from Microsoft Learn (Exchange Server 2019): "Message tracking" (exchange/mail-flow/transport-logs/message-tracking), "Configure message
 * tracking" and "Get-MessageTrackingLog". Measured before the change: the simulator had no Get-MessageTrackingLog, Get-TransportService or Set-TransportService, and an accepted
 * message left nothing behind but the mailbox item. 7 of 8 cases fall before the change (git stash); the witness (the message reaches the mailbox) passes either way.
 * What the page gives and the probe pins: the file MSGTRK<yyyyMMdd>-<n>.log under TransportRoles\Logs\MessageTracking, the #Software/#Version/#Log-Type/#Date/#Fields header,
 * the CSV rows, a RECEIVE (source SMTP) then a DELIVER (source STOREDRIVER) per local recipient, the cmdlet's filters and its default of 1000 results, and the defaults of the
 * six MessageTrackingLog* settings (10 MB per file, 1000 MB per directory, 30 days, subject logging on). The page names the delivery file MSGTRKMD in one place and MSGTRMD in
 * another; the simulator writes the Transport service file only (MSGTRK). Not modelled and left in TODO.md: SEND, FAIL and DSN, EXPAND, the approval and submission files, the
 * Mailbox Transport services, and the build number written after #Version (the pages give the format 15.01.nnnn.nnn, not a value).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetExchangeOrganizations } from '@/network/devices/windows/server/exchange/ExchangeOrganization';
import { SmtpClientSession } from '@/network/smtp/SmtpClientSession';
import { SMTP_PORT } from '@/network/smtp/SmtpServer';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  resetExchangeOrganizations();
});

const ps = (d: WindowsServer) => PowerShellSubShell.create(d).subShell;
const run = async (sh: ReturnType<typeof ps>, l: string) => (await sh.processLine(l)).output.join('\n');
const DIRECTORY = 'C:\\Program Files\\Microsoft\\Exchange Server\\V15\\TransportRoles\\Logs\\MessageTracking';

async function lab() {
  const dc = new WindowsServer('DC01');
  dc.configureInterface('eth0', new IPAddress('10.0.3.10'), new SubnetMask('255.255.255.0'));
  dc.setCurrentUser('Administrator');
  await run(ps(dc), 'Install-WindowsFeature -Name AD-Domain-Services -IncludeManagementTools');
  await run(ps(dc), 'Install-ADDSForest -DomainName "mandeng.lan" -DomainNetBiosName "MANDENG" -SafeModeAdministratorPassword (ConvertTo-SecureString "DSRM@Mandeng2025!" -AsPlainText -Force) -Force:$true');
  await run(ps(dc), 'Install-ExchangeServer -Roles Mailbox -OrganizationName "Mandeng"');
  await run(ps(dc), 'New-Mailbox -Name bob -Password (ConvertTo-SecureString "P@ssw0rd1!" -AsPlainText -Force)');
  const client = new LinuxPC('linux-pc', 'CLIENT1');
  client.configureInterface('eth0', new IPAddress('10.0.3.2'), new SubnetMask('255.255.255.0'));
  new Cable('c1').connect(client.getPort('eth0')!, dc.getPort('eth0')!);
  return { dc, client };
}

function sendMail(client: LinuxPC, to: string, subject: string) {
  const smtp = new SmtpClientSession(client.getTcpStack(), '10.0.3.10', '10.0.3.2', SMTP_PORT);
  smtp.connect();
  smtp.sendCommand({ verb: 'EHLO', argument: 'client.mandeng.lan' });
  smtp.sendCommand({ verb: 'MAIL', argument: 'FROM:<alice@mandeng.lan>' });
  smtp.sendCommand({ verb: 'RCPT', argument: `TO:<${to}>` });
  smtp.sendCommand({ verb: 'DATA' });
  return smtp.sendDataBody(`Subject: ${subject}\r\n\r\nhello`);
}

function logFiles(dc: WindowsServer, directory = DIRECTORY): string[] {
  return dc.getFileSystem().listDirectory(directory).map(e => e.name).filter(n => /^MSGTRK/i.test(n)).sort();
}

describe('message tracking log of an Exchange Mailbox server', () => {
  it('WITNESS: the message reaches the mailbox', async () => {
    const { dc, client } = await lab();
    expect(sendMail(client, 'bob@mandeng.lan', 'Lunch')?.code).toBe(250);
    expect(dc.getMailboxStore()!.get('bob')!.folders.Inbox).toHaveLength(1);
  });

  it('Get-MessageTrackingLog returns RECEIVE then DELIVER for a delivered message', async () => {
    const { dc, client } = await lab();
    sendMail(client, 'bob@mandeng.lan', 'Lunch');
    const out = await run(ps(dc), 'Get-MessageTrackingLog | Select-Object EventId, Source, Sender, MessageSubject | Format-Table -HideTableHeaders');
    const lines = out.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    expect(lines[0]).toMatch(/^RECEIVE\s+SMTP\s+alice@mandeng\.lan\s+Lunch$/);
    expect(lines[1]).toMatch(/^DELIVER\s+STOREDRIVER\s+alice@mandeng\.lan\s+Lunch$/);
  });

  it('the properties follow the page: dashes removed, date-time is Timestamp, recipient-address is Recipients, sender-address is Sender', async () => {
    const { dc, client } = await lab();
    sendMail(client, 'bob@mandeng.lan', 'Lunch');
    const out = await run(ps(dc), 'Get-MessageTrackingLog -EventId RECEIVE | Format-List *');
    for (const property of ['Timestamp', 'ClientIp', 'ServerHostname', 'ConnectorId', 'InternalMessageId', 'MessageId', 'NetworkMessageId', 'Recipients', 'RecipientStatus', 'TotalBytes', 'Sender', 'ReturnPath', 'Directionality']) {
      expect(out).toMatch(new RegExp(`^${property}\\s*:`, 'm'));
    }
    expect(out).toMatch(/Recipients\s*:\s*\{bob@mandeng\.lan\}/);
    expect(out).toMatch(/ClientIp\s*:\s*10\.0\.3\.2/);
  });

  it('the filters of the page: Sender, Recipients, MessageSubject (partial), EventId and ResultSize', async () => {
    const { dc, client } = await lab();
    sendMail(client, 'bob@mandeng.lan', 'Seattle trip');
    sendMail(client, 'bob@mandeng.lan', 'Other');
    const count = async (parameters: string) => Number(await run(ps(dc), `@(Get-MessageTrackingLog ${parameters}).Count`));
    expect(await count('')).toBe(4);
    expect(await count('-EventId DELIVER')).toBe(2);
    expect(await count('-Sender alice@mandeng.lan')).toBe(4);
    expect(await count('-Sender nobody@mandeng.lan')).toBe(0);
    expect(await count('-Recipients bob@mandeng.lan')).toBe(4);
    expect(await count('-MessageSubject sea')).toBe(2);
    expect(await count('-ResultSize 3')).toBe(3);
  });

  it('a file MSGTRK<yyyyMMdd>-1.log carries the header of the page and the CSV rows', async () => {
    const { dc, client } = await lab();
    sendMail(client, 'bob@mandeng.lan', 'Lunch');
    const files = logFiles(dc);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^MSGTRK\d{8}-1\.log$/);
    const text = dc.getFileSystem().readFile(`${DIRECTORY}\\${files[0]}`).content ?? '';
    const lines = text.split('\r\n');
    expect(lines[0]).toBe('#Software: Microsoft Exchange Server');
    expect(lines[1]).toMatch(/^#Version: 15\.01\.\d{4}\.\d{3}$/);
    expect(lines[2]).toBe('#Log-Type: Message Tracking Log');
    expect(lines[3]).toMatch(/^#Date: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(lines[4]).toBe('#Fields: date-time,client-ip,client-hostname,server-ip,server-hostname,source-context,connector-id,source,event-id,internal-message-id,message-id,network-message-id,recipient-address,recipient-status,total-bytes,recipient-count,related-recipient-address,reference,message-subject,sender-address,return-path,message-info,directionality,tenant-id,original-client-ip,original-server-ip,custom-data,transport-traffic-type,log-id,schema-version');
    expect(lines[5].split(',')[7]).toBe('SMTP');
    expect(lines[5].split(',')[8]).toBe('RECEIVE');
    expect(lines[6].split(',')[7]).toBe('STOREDRIVER');
    expect(lines[6].split(',')[8]).toBe('DELIVER');
  });

  it('Get-TransportService shows the six MessageTrackingLog settings with the defaults of the page', async () => {
    const { dc } = await lab();
    const out = await run(ps(dc), 'Get-TransportService | Format-List MessageTrackingLog*');
    expect(out).toMatch(/MessageTrackingLogEnabled\s*:\s*True/);
    expect(out).toMatch(/MessageTrackingLogMaxAge\s*:\s*30\.00:00:00/);
    expect(out).toMatch(/MessageTrackingLogMaxDirectorySize\s*:\s*1000 MB/);
    expect(out).toMatch(/MessageTrackingLogMaxFileSize\s*:\s*10 MB/);
    expect(out).toContain('MessageTrackingLogPath');
    expect(out).toContain(DIRECTORY);
    expect(out).toMatch(/MessageTrackingLogSubjectLoggingEnabled\s*:\s*True/);
  });

  it('MessageTrackingLogEnabled and MessageTrackingLogSubjectLoggingEnabled decide what is written', async () => {
    const { dc, client } = await lab();
    await run(ps(dc), 'Set-TransportService -Identity DC01 -MessageTrackingLogSubjectLoggingEnabled $false');
    sendMail(client, 'bob@mandeng.lan', 'Secret subject');
    expect(await run(ps(dc), '(Get-MessageTrackingLog -EventId RECEIVE).MessageSubject')).toBe('');
    await run(ps(dc), 'Set-TransportService -Identity DC01 -MessageTrackingLogEnabled $false');
    sendMail(client, 'bob@mandeng.lan', 'Not logged');
    expect(Number(await run(ps(dc), '@(Get-MessageTrackingLog).Count'))).toBe(2);
  });

  it('MessageTrackingLogMaxFileSize opens the next instance and MessageTrackingLogPath moves the files', async () => {
    const { dc, client } = await lab();
    await run(ps(dc), 'Set-TransportService -Identity DC01 -MessageTrackingLogMaxFileSize 1KB');
    for (let i = 0; i < 4; i++) sendMail(client, 'bob@mandeng.lan', `Message ${i}`);
    const files = logFiles(dc);
    expect(files.length).toBeGreaterThan(1);
    expect(files.map(f => f.replace(/^MSGTRK\d{8}-/, ''))).toContain('2.log');
    await run(ps(dc), 'Set-TransportService -Identity DC01 -MessageTrackingLogMaxFileSize 10MB');
    await run(ps(dc), 'Set-TransportService -Identity DC01 -MessageTrackingLogPath "C:\\MsgTrk"');
    sendMail(client, 'bob@mandeng.lan', 'Elsewhere');
    expect(logFiles(dc, 'C:\\MsgTrk')).toHaveLength(1);
  });
});
