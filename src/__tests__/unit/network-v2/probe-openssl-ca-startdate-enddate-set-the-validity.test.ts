/**
 * OpenSSL 3.0.13 apps/ca.c: `-startdate` and `-enddate` (YYMMDDHHMMSSZ or YYYYMMDDHHMMSSZ) set notBefore and notAfter (set_cert_times); an
 * enddate wins over -days, the "certified until" line then carries no "(N days)" part; a malformed value stops the command with the
 * "start date is invalid ..." / "end date is invalid ..." sentences.
 *
 * Measured on the base: both options were ignored, the certificate got now + 365 days (3 of 4 cases fall); the witness (-days 30 still gives 30
 * days) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { CA_COMMAND } from './_caConfiguration';

beforeEach(() => { EquipmentRegistry.getInstance().clear(); });

const CA = '/etc/ssl/CA';

async function lab(): Promise<LinuxServer> {
  const srv = new LinuxServer('linux-server', 'CA1'); srv.powerOn();
  await srv.executeCommand(`mkdir -p ${CA}`);
  await srv.executeCommand(`openssl req -x509 -newkey rsa:1024 -keyout ${CA}/ca.key -out ${CA}/ca.crt -days 3650 -nodes -subj "/CN=Lab CA"`);
  await srv.executeCommand('openssl req -new -newkey rsa:1024 -nodes -keyout /tmp/w.key -out /tmp/w.csr -subj "/CN=w.lab"');
  return srv;
}

const sign = (srv: LinuxServer, period: string): Promise<string> =>
  srv.executeCommand(`${CA_COMMAND} -batch -cert ${CA}/ca.crt -keyfile ${CA}/ca.key -in /tmp/w.csr -out /tmp/w.crt ${period} 2>&1`);

describe('openssl ca validity', () => {
  it('witness: -days 30 gives a certificate valid 30 days', async () => {
    const srv = await lab();
    expect(await sign(srv, '-days 30')).toContain('(30 days)');
  });

  it('-startdate and -enddate set both bounds', async () => {
    const srv = await lab();
    const trace = await sign(srv, '-startdate 20200101000000Z -enddate 20200201000000Z');
    expect(trace).toContain('Certificate is to be certified until Feb  1 00:00:00 2020 GMT');
    expect(trace).not.toContain('days)');
    const dates = await srv.executeCommand('openssl x509 -in /tmp/w.crt -noout -startdate -enddate');
    expect(dates).toContain('notBefore=Jan  1 00:00:00 2020 GMT');
    expect(dates).toContain('notAfter=Feb  1 00:00:00 2020 GMT');
  });

  it('accepts the two-digit year form', async () => {
    const srv = await lab();
    await sign(srv, '-startdate 250101000000Z -enddate 250201000000Z');
    expect(await srv.executeCommand('openssl x509 -in /tmp/w.crt -noout -enddate')).toContain('notAfter=Feb  1 00:00:00 2025 GMT');
  });

  it('refuses a malformed date with the tool sentences', async () => {
    const srv = await lab();
    expect(await sign(srv, '-startdate yesterday')).toContain('start date is invalid, it should be YYMMDDHHMMSSZ or YYYYMMDDHHMMSSZ');
    expect(await sign(srv, '-enddate 2020')).toContain('end date is invalid, it should be YYMMDDHHMMSSZ or YYYYMMDDHHMMSSZ');
  });
});
