import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { SMTP_PORT, SMTP_SUBMISSION_PORT, SMTP_SUBMISSION_TLS_PORT } from '@/network/smtp/SmtpServer';
import { SmtpClientSession } from '@/network/smtp/SmtpClientSession';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.clear();
});

function buildTopology() {
  const pc = new LinuxPC('linux-pc', 'PC1');
  const srv = new LinuxServer('linux-server', 'MAIL1');
  pc.configureInterface('eth0', new IPAddress('10.0.1.2'), new SubnetMask('255.255.255.0'));
  srv.configureInterface('eth0', new IPAddress('10.0.1.10'), new SubnetMask('255.255.255.0'));
  new Cable('c1').connect(pc.getPort('eth0')!, srv.getPort('eth0')!);
  return { pc, srv };
}

const ports = (srv: LinuxServer): number[] => srv.getTcpStack().listListeners().map((listener) => listener.localPort);

async function withEveryService(srv: LinuxServer): Promise<void> {
  await srv.executeCommand("sed -i -E 's/^#((submission|smtps) )/\\1/; s/^#(  -o smtpd_tls)/\\1/' /etc/postfix/master.cf; systemctl start postfix");
}

describe('LinuxServer can host a real SMTP service (§2.1.16/P17)', () => {
  it('does not listen on any SMTP port until the service is started', () => {
    const { srv } = buildTopology();
    for (const port of [SMTP_PORT, SMTP_SUBMISSION_PORT, SMTP_SUBMISSION_TLS_PORT]) expect(ports(srv)).not.toContain(port);
  });

  it('listens on the services of master.cf', async () => {
    const { srv } = buildTopology();
    await withEveryService(srv);
    expect(ports(srv)).toEqual(expect.arrayContaining([SMTP_PORT, SMTP_SUBMISSION_PORT, SMTP_SUBMISSION_TLS_PORT]));
  });

  it('a real client can complete a full SMTP transaction against port 25', async () => {
    const { pc, srv } = buildTopology();
    await srv.executeCommand('systemctl start postfix');
    const client = new SmtpClientSession(pc.getTcpStack(), '10.0.1.10', '10.0.1.2');
    client.connect();
    client.sendCommand({ verb: 'EHLO', argument: 'client.example.org' });
    client.sendCommand({ verb: 'MAIL', argument: 'FROM:<alice@example.org>' });
    client.sendCommand({ verb: 'RCPT', argument: 'TO:<root@localhost>' });
    client.sendCommand({ verb: 'DATA' });
    const final = client.sendDataBody('Subject: hi\r\n\r\nBody');
    expect(final?.code).toBe(250);
  });

  it('port 587 (submission) requires STARTTLS before MAIL FROM', async () => {
    const { pc, srv } = buildTopology();
    await withEveryService(srv);
    const client = new SmtpClientSession(pc.getTcpStack(), '10.0.1.10', '10.0.1.2', SMTP_SUBMISSION_PORT);
    client.connect();
    client.sendCommand({ verb: 'EHLO', argument: 'client.example.org' });
    const r = client.sendCommand({ verb: 'MAIL', argument: 'FROM:<alice@example.org>' });
    expect(r?.code).toBe(530);
  });

  it('port 465 (smtps) refuses a plaintext handshake (implicit TLS, never a clear banner)', async () => {
    const { pc, srv } = buildTopology();
    await withEveryService(srv);
    const client = new SmtpClientSession(pc.getTcpStack(), '10.0.1.10', '10.0.1.2', SMTP_SUBMISSION_TLS_PORT);
    expect(client.connect()).toBeNull();
  });
});
