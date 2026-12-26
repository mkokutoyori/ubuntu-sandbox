/**
 * OpenSSL 3.0.13 apps/s_client.c (case PROTO_SMTP / PROTO_LMTP): the client reads the banner, sends "EHLO <name>" ("LHLO" for lmtp,
 * name "mail.example.com" unless -name), looks for STARTTLS, sends "STARTTLS", reads the 220, then runs the TLS handshake on the SAME
 * connection. Any other -starttls protocol is refused here rather than ignored.
 *
 * Measured on the base: -starttls was not a known value flag (the handshake was attempted in clear on port 587);
 * 2 of 4 cases fall (smtp upgrade, unknown protocol). The witness (implicit TLS on 465) and the refusal on 443 pass either way (the clear handshake fails there too).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function lab() {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const server = new LinuxServer('linux-server', 'S', 0, 0);
  const client = new LinuxPC('linux-pc', 'C', 0, 0);
  new Cable('1').connect(server.getPorts()[0], sw.getPorts()[0]);
  new Cable('2').connect(client.getPorts()[0], sw.getPorts()[1]);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  await server.executeCommand("sed -i -E 's/^#((submission|smtps) )/\\1/; s/^#(  -o smtpd_tls)/\\1/' /etc/postfix/master.cf");
  await server.executeCommand('systemctl start postfix');
  return client;
}

describe('openssl s_client -starttls', () => {
  it('witness: implicit TLS on the submissions port completes a handshake', async () => {
    const out = await (await lab()).executeCommand('openssl s_client -connect 10.0.0.1:465 </dev/null 2>&1');
    expect(out).toContain('Server certificate');
  });

  it('smtp: upgrades the session on port 587 and shows the negotiated protocol', async () => {
    const out = await (await lab()).executeCommand('openssl s_client -connect 10.0.0.1:587 -starttls smtp </dev/null 2>&1');
    expect(out).toContain('Server certificate');
    expect(out).toContain('New, TLSv1.3');
    expect(out).not.toContain('500 Syntax error');
  });

  it('refuses STARTTLS on a port whose server does not offer it', async () => {
    const out = await (await lab()).executeCommand('openssl s_client -connect 10.0.0.1:443 -starttls smtp </dev/null 2>&1');
    expect(out).not.toContain('Server certificate');
  });

  it('refuses a -starttls protocol it cannot speak', async () => {
    const out = await (await lab()).executeCommand('openssl s_client -connect 10.0.0.1:587 -starttls gopher </dev/null 2>&1');
    expect(out).toContain('s_client: Value must be one of:\n\tsmtp\n\tpop3');
  });
});
