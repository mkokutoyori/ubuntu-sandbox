/**
 * SEND, FAIL and DSN in the Exchange message tracking log, from Microsoft Learn "Message tracking" (Exchange Server 2019): SEND is "a message was sent by SMTP between
 * transport services", FAIL is "message delivery failed" (sources SMTP, DNS, QUEUE, ROUTING), DSN is "a delivery status notification was generated" (source DSN), and the
 * Reference field of a FAIL/SEND carries the Message-Id of the DSN while the Reference of the DSN carries the Message-Id of the original message. Measured before the change:
 * the relay queue was built without onDelivered/onExpired, so a relayed message left no SEND, a bounce left no FAIL, and nothing ever told the sender: buildDsnForFailedDelivery
 * (smtp/dsn.ts, RFC 3464) had no caller. 4 of 5 cases fall before the change (git stash); the witness (the relay reaches the partner) passes either way.
 * Inferences, not sourced and listed in TODO.md: a refusal by the remote server is a FAIL from source SMTP and an expiry in the queue one from source QUEUE (the page lists both sources,
 * not which event gives which); a local recipient that cannot be delivered is a FAIL from RESOLVER (not found, 5.1.1) or STOREDRIVER (mailbox full, 5.2.2); the status codes are RFC 3463.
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
import { resetExchangeOrganizations } from '@/network/devices/windows/server/exchange/ExchangeOrganization';
import { SmtpClientSession } from '@/network/smtp/SmtpClientSession';
import { SmtpServer, SMTP_PORT, type SmtpAcceptedMessage } from '@/network/smtp/SmtpServer';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  resetExchangeOrganizations();
});

const ps = (d: WindowsServer) => PowerShellSubShell.create(d).subShell;
const run = async (sh: ReturnType<typeof ps>, l: string) => (await sh.processLine(l)).output.join('\n');

async function buildLab(partnerRejects: boolean) {
  const dc = new WindowsServer('DC01');
  const dns = new WindowsServer('DNS1');
  const partner = new LinuxPC('linux-pc', 'PARTNER1');
  const client = new LinuxPC('linux-pc', 'CLIENT1');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  const mask = new SubnetMask('255.255.255.0');
  new Cable('c1').connect(dc.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(dns.getPorts()[0], sw.getPorts()[1]);
  new Cable('c3').connect(partner.getPorts()[0], sw.getPorts()[2]);
  new Cable('c4').connect(client.getPorts()[0], sw.getPorts()[3]);
  dc.getPorts()[0].configureIP(new IPAddress('192.168.80.10'), mask);
  dns.getPorts()[0].configureIP(new IPAddress('192.168.80.5'), mask);
  partner.getPorts()[0].configureIP(new IPAddress('192.168.80.30'), mask);
  client.getPorts()[0].configureIP(new IPAddress('192.168.80.2'), mask);
  dc.setCurrentUser('Administrator');
  dns.setCurrentUser('Administrator');
  await run(ps(dns), 'Install-WindowsFeature DNS');
  await run(ps(dns), 'Add-DnsServerPrimaryZone -Name partner.example');
  await run(ps(dns), 'Add-DnsServerResourceRecordA -ZoneName partner.example -Name mail -IPv4Address 192.168.80.30');
  await run(ps(dns), 'Add-DnsServerResourceRecordMX -ZoneName partner.example -Name "@" -MailExchange mail.partner.example -Preference 10');
  await run(ps(dc), 'Install-WindowsFeature -Name AD-Domain-Services -IncludeManagementTools');
  await run(ps(dc), 'Install-ADDSForest -DomainName "mandeng.lan" -DomainNetBiosName "MANDENG" -SafeModeAdministratorPassword (ConvertTo-SecureString "DSRM@Mandeng2025!" -AsPlainText -Force) -Force:$true');
  await run(ps(dc), 'Set-DnsClientServerAddress -InterfaceAlias eth0 -ServerAddresses "192.168.80.5"');
  await run(ps(dc), 'Install-ExchangeServer -Roles Mailbox -OrganizationName "Mandeng"');
  await run(ps(dc), 'New-Mailbox -Name bob -Password (ConvertTo-SecureString "P@ssw0rd1!" -AsPlainText -Force)');
  await run(ps(dc), 'New-Mailbox -Name alice -Password (ConvertTo-SecureString "P@ssw0rd1!" -AsPlainText -Force)');
  await run(ps(dc), 'New-ReceiveConnector -Name MainReceive -Bindings "0.0.0.0:25"');
  await run(ps(dc), 'New-SendConnector -Name Internet -AddressSpaces "*"');
  await run(ps(dc), 'New-TransportRule -Name Audit -BlindCopyTo "archive@partner.example"');
  const accepted: SmtpAcceptedMessage[] = [];
  new SmtpServer(partner.getTcpStack(), { hostname: 'mail.partner.example' }, SMTP_PORT, {
    onMessageAccepted: (d) => accepted.push(d),
    beforeMessageAccepted: partnerRejects ? () => ({ reject: 'Mailbox policy refuses this message' }) : undefined,
  }).start();
  return { dc, client, accepted };
}

function sendMail(client: LinuxPC, to: string) {
  const smtp = new SmtpClientSession(client.getTcpStack(), '192.168.80.10', '192.168.80.2', SMTP_PORT);
  smtp.connect();
  smtp.sendCommand({ verb: 'EHLO', argument: 'client.mandeng.lan' });
  smtp.sendCommand({ verb: 'MAIL', argument: 'FROM:<alice@mandeng.lan>' });
  smtp.sendCommand({ verb: 'RCPT', argument: `TO:<${to}>` });
  smtp.sendCommand({ verb: 'DATA' });
  return smtp.sendDataBody('Subject: Quarterly\r\n\r\nHello.');
}

const events = async (dc: WindowsServer) => (await run(ps(dc), 'Get-MessageTrackingLog | ForEach-Object { $_.EventId + "/" + $_.Source }')).split('\n').map(l => l.trim()).filter(l => l.length > 0);

describe('SEND, FAIL and DSN in the message tracking log', () => {
  it('WITNESS: the relay reaches the partner server', async () => {
    const { dc, client, accepted } = await buildLab(false);
    sendMail(client, 'bob@mandeng.lan');
    await run(ps(dc), 'Retry-Queue -Identity partner.example');
    await dc.getDeliveryQueue()!.tick();
    expect(accepted).toHaveLength(1);
  });

  it('a relayed message is logged SEND from source SMTP for the external recipient', async () => {
    const { dc, client } = await buildLab(false);
    sendMail(client, 'bob@mandeng.lan');
    await run(ps(dc), 'Retry-Queue -Identity partner.example');
    await dc.getDeliveryQueue()!.tick();
    expect(Number(await run(ps(dc), '@(Get-MessageTrackingLog -EventId SEND -Recipients archive@partner.example).Count'))).toBe(1);
    expect(await run(ps(dc), '(Get-MessageTrackingLog -EventId SEND).Source')).toBe('SMTP');
  });

  it('a recipient the partner refuses is a FAIL from source SMTP, then a DSN, and the DSN lands in the sender mailbox', async () => {
    const { dc, client } = await buildLab(true);
    sendMail(client, 'bob@mandeng.lan');
    await run(ps(dc), 'Retry-Queue -Identity partner.example');
    await dc.getDeliveryQueue()!.tick();
    const seen = await events(dc);
    expect(seen).toContain('FAIL/SMTP');
    expect(seen).toContain('DSN/DSN');
    expect(seen.indexOf('FAIL/SMTP')).toBeLessThan(seen.indexOf('DSN/DSN'));
    const alice = dc.getMailboxStore()!.get('alice')!.folders.Inbox;
    expect(alice.some(item => /Delivery Status Notification/i.test(item.subject))).toBe(true);
  });

  it('the Reference of the FAIL is the Message-Id of the DSN, and the Reference of the DSN is the Message-Id of the original', async () => {
    const { dc, client } = await buildLab(true);
    sendMail(client, 'bob@mandeng.lan');
    await run(ps(dc), 'Retry-Queue -Identity partner.example');
    await dc.getDeliveryQueue()!.tick();
    const fail = await run(ps(dc), '(Get-MessageTrackingLog -EventId FAIL).Reference');
    const dsnMessageId = await run(ps(dc), '(Get-MessageTrackingLog -EventId DSN).MessageId');
    const dsnReference = await run(ps(dc), '(Get-MessageTrackingLog -EventId DSN).Reference');
    const originalMessageId = await run(ps(dc), '(Get-MessageTrackingLog -EventId RECEIVE).MessageId');
    expect(fail).toBe(dsnMessageId);
    expect(dsnReference).toBe(originalMessageId);
    expect(fail).toMatch(/^<[0-9a-f]{32}@DC01\.mandeng\.lan>$/);
  });

  it('a local recipient that does not exist is a FAIL from RESOLVER and the sender gets a DSN', async () => {
    const { dc, client } = await buildLab(false);
    const reply = sendMail(client, 'ghost@mandeng.lan');
    expect(reply?.code).toBe(250);
    const seen = await events(dc);
    expect(seen).toContain('FAIL/RESOLVER');
    expect(seen).toContain('DSN/DSN');
    expect(dc.getMailboxStore()!.get('alice')!.folders.Inbox.some(item => /Delivery Status Notification/i.test(item.subject))).toBe(true);
  });
});
