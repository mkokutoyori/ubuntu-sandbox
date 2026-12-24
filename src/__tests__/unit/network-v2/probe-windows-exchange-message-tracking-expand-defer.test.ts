/*
 * EXPAND and DEFER in the Exchange message tracking log, from Microsoft Learn "Message tracking" (Exchange Server 2019): EXPAND is "a distribution group was expanded" and its
 * related-recipient-address carries the other recipients; DEFER is "message delivery was delayed". Measured before the change: a message to a distribution group delivered to every member
 * and logged one DELIVER per recipient it could not name (the address of the members was lost with the group), and a relay attempt that the next hop could not take left the message
 * in the queue with no trace. 3 of 4 cases fall before the change (git stash); the witness (the group message reaches every member mailbox) passes either way.
 * Inferences, not sourced and listed in TODO.md: EXPAND comes from source RESOLVER; DEFER from source DNS when no mail exchanger could be resolved or reached, SMTP otherwise; its
 * recipient-status carries the reason the queue recorded.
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

async function buildLab(partner: 'accepts' | 'defers') {
  const dc = new WindowsServer('DC01');
  const dns = new WindowsServer('DNS1');
  const partnerHost = new LinuxPC('linux-pc', 'PARTNER1');
  const client = new LinuxPC('linux-pc', 'CLIENT1');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  const mask = new SubnetMask('255.255.255.0');
  new Cable('c1').connect(dc.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(dns.getPorts()[0], sw.getPorts()[1]);
  new Cable('c3').connect(partnerHost.getPorts()[0], sw.getPorts()[2]);
  new Cable('c4').connect(client.getPorts()[0], sw.getPorts()[3]);
  dc.getPorts()[0].configureIP(new IPAddress('192.168.80.10'), mask);
  dns.getPorts()[0].configureIP(new IPAddress('192.168.80.5'), mask);
  partnerHost.getPorts()[0].configureIP(new IPAddress('192.168.80.30'), mask);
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
  await run(ps(dc), 'New-Mailbox -Name carol -Password (ConvertTo-SecureString "P@ssw0rd1!" -AsPlainText -Force)');
  await run(ps(dc), 'New-ADGroup -Name Team -GroupScope Global -GroupCategory Distribution');
  await run(ps(dc), 'New-DistributionGroup -Name Team');
  await run(ps(dc), 'Add-DistributionGroupMember -Identity Team -Member bob');
  await run(ps(dc), 'Add-DistributionGroupMember -Identity Team -Member carol');
  await run(ps(dc), 'New-ReceiveConnector -Name MainReceive -Bindings "0.0.0.0:25"');
  await run(ps(dc), 'New-SendConnector -Name Internet -AddressSpaces "*"');
  await run(ps(dc), 'New-TransportRule -Name Audit -BlindCopyTo "archive@partner.example"');
  const accepted: SmtpAcceptedMessage[] = [];
  if (partner === 'accepts') {
    new SmtpServer(partnerHost.getTcpStack(), { hostname: 'mail.partner.example' }, SMTP_PORT, { onMessageAccepted: (d) => accepted.push(d) }).start();
  }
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

describe('EXPAND and DEFER in the message tracking log', () => {
  it('WITNESS: a message to the group reaches every member mailbox', async () => {
    const { dc, client } = await buildLab('accepts');
    sendMail(client, 'team@mandeng.lan');
    expect(dc.getMailboxStore()!.get('bob')!.folders.Inbox).toHaveLength(1);
    expect(dc.getMailboxStore()!.get('carol')!.folders.Inbox).toHaveLength(1);
  });

  it('a group message is logged EXPAND from RESOLVER with the members in related-recipient-address', async () => {
    const { dc, client } = await buildLab('accepts');
    sendMail(client, 'team@mandeng.lan');
    expect(await events(dc)).toContain('EXPAND/RESOLVER');
    expect(await run(ps(dc), '(Get-MessageTrackingLog -EventId EXPAND).Recipients')).toBe('team@mandeng.lan');
    const related = await run(ps(dc), '(Get-MessageTrackingLog -EventId EXPAND).RelatedRecipientAddress');
    expect(related.split(';').sort()).toEqual(['bob@mandeng.lan', 'carol@mandeng.lan']);
  });

  it('each member gets a DELIVER naming its own address after the EXPAND', async () => {
    const { dc, client } = await buildLab('accepts');
    sendMail(client, 'team@mandeng.lan');
    const seen = await events(dc);
    expect(seen.indexOf('EXPAND/RESOLVER')).toBeLessThan(seen.indexOf('DELIVER/STOREDRIVER'));
    const delivered = (await run(ps(dc), '(Get-MessageTrackingLog -EventId DELIVER).Recipients')).split('\n').map(l => l.trim()).sort();
    expect(delivered).toEqual(['bob@mandeng.lan', 'carol@mandeng.lan']);
  });

  it('a relay the next hop cannot take is logged DEFER and the message stays queued', async () => {
    const { dc, client } = await buildLab('defers');
    sendMail(client, 'bob@mandeng.lan');
    await run(ps(dc), 'Retry-Queue -Identity partner.example');
    await dc.getDeliveryQueue()!.tick();
    const seen = await events(dc);
    expect(seen.some(e => e.startsWith('DEFER/'))).toBe(true);
    expect(await run(ps(dc), '(Get-MessageTrackingLog -EventId DEFER).Recipients')).toBe('archive@partner.example');
    expect(await run(ps(dc), 'Get-Queue')).toContain('partner.example');
  });
});
