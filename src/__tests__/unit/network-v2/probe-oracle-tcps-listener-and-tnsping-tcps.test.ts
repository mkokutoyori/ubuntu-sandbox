/*
 * Probe: Oracle TCPS. The listener served TCP only and there was no `orapki`. Now: `orapki wallet create|add|display|export` and
 * `wallet add -trusted_cert` follow the syntax of the Oracle Database Security Guide (read through a search engine, because
 * docs.oracle.com is unreachable; no orapki output exists to port, since the public Oracle images ship no oraclepki.jar, so the
 * printed output of `wallet display` is a layout of mine and the banner of a real orapki is not reproduced). A listener.ora that declares
 * `(PROTOCOL=TCPS)(PORT=2484)` and a WALLET_LOCATION whose auto-login wallet holds a user certificate makes `lsnrctl reload` open a TLS
 * endpoint on that port: the Oracle Net session runs inside a TLS server channel that presents the wallet certificate. A client reaches it
 * with `tcps://host:2484/service` and trusts the server through the wallet its sqlnet.ora names (the DBA exports the server certificate
 * and adds it as trusted, the real procedure). A client with no wallet gets ORA-28759, one that does not trust the certificate gets
 * ORA-29024, and the plain TCP form against the TCPS port is refused: a listener serves each protocol on its own port.
 *
 * Measured before the change: 4 of 6 cases fall (no orapki, no TCPS endpoint, no tcps:// form); the witness (the plain 1521 listener
 * still answers tnsping) and the refusal of the plain form on the TCPS port (nothing listens there on the base) pass either way.
 *
 * Not built, in TODO.md: SSL_CLIENT_AUTHENTICATION (mutual TLS), the orapki banner and error texts, CA-signed wallet certificates
 * (`-cert_req`, `-sign_cert`), password-protected wallets for the listener (only auto-login wallets are read), and sqlplus over tcps://.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import '../new_firewall/fortigateBatteryHarness';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); EquipmentRegistry.resetInstance();
});

const WALLET = '/u01/app/oracle/wallet';
const CLIENT_WALLET = '/home/user/wallet';

const LISTENER_TCPS = `printf 'LISTENER_TCPS =\\n  (DESCRIPTION =\\n    (ADDRESS = (PROTOCOL = TCPS)(HOST = 10.10.10.10)(PORT = 2484))\\n  )\\nWALLET_LOCATION =\\n  (SOURCE =\\n    (METHOD = FILE)\\n    (METHOD_DATA =\\n      (DIRECTORY = ${WALLET})\\n    )\\n  )\\n' >> /u01/app/oracle/product/19c/dbhome_1/network/admin/listener.ora`;

async function lab(options: { serverWallet?: boolean; clientTrusts?: boolean; clientWallet?: boolean } = {}) {
  const { serverWallet = true, clientTrusts = true, clientWallet = true } = options;
  const server = new LinuxServer('linux-server', 'DB', 0, 0);
  const client = new LinuxPC('linux-pc', 'PC', 0, 0);
  server.powerOn(); client.powerOn();
  new Cable('c').connect(client.getPort('eth0')!, server.getPort('eth0')!);
  await client.executeCommand('ip link set eth0 up');
  await client.executeCommand('ip addr add 10.10.10.20/24 dev eth0');
  await server.executeCommand('ip link set eth0 up');
  await server.executeCommand('ip addr add 10.10.10.10/24 dev eth0');
  if (serverWallet) {
    await server.executeCommand(`orapki wallet create -wallet ${WALLET} -auto_login -pwd WalletPasswd123`);
    await server.executeCommand(`orapki wallet add -wallet ${WALLET} -dn "CN=db.corp.local" -keysize 2048 -self_signed -validity 365 -pwd WalletPasswd123`);
    await server.executeCommand(`orapki wallet export -wallet ${WALLET} -dn "CN=db.corp.local" -cert /tmp/server.crt`);
    await server.executeCommand('lsnrctl status');
    await server.executeCommand(LISTENER_TCPS);
    await server.executeCommand('lsnrctl reload');
  }
  if (clientWallet) {
    await client.executeCommand(`orapki wallet create -wallet ${CLIENT_WALLET} -auto_login -pwd ClientPasswd123`);
    if (clientTrusts && serverWallet) {
      const certificate = await server.executeCommand('cat /tmp/server.crt');
      await client.executeCommand(`printf '%s\\n' '${certificate.replace(/'/g, '')}' > /tmp/server.crt`);
      await client.executeCommand(`orapki wallet add -wallet ${CLIENT_WALLET} -trusted_cert -cert /tmp/server.crt -pwd ClientPasswd123`);
    }
    await client.executeCommand('sudo mkdir -p /u01/app/oracle/product/19c/dbhome_1/network/admin');
    await client.executeCommand(`printf 'WALLET_LOCATION = (SOURCE = (METHOD = FILE)(METHOD_DATA = (DIRECTORY = ${CLIENT_WALLET})))\\n' | sudo tee /u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora`);
  }
  return { server, client };
}

describe('Oracle TCPS', () => {
  it('witness: the plain TCP listener answers tnsping', async () => {
    const { client } = await lab();
    expect(await client.executeCommand('tnsping 10.10.10.10:1521/ORCL')).toContain('OK');
  });

  it('orapki builds a wallet whose display lists the self-signed certificate', async () => {
    const { server } = await lab();
    expect(await server.executeCommand(`orapki wallet display -wallet ${WALLET}`)).toContain('Subject:        CN=db.corp.local');
  });

  it('a client that trusts the server certificate reaches the TCPS endpoint with tcps://', async () => {
    const { client } = await lab();
    expect(await client.executeCommand('tnsping tcps://10.10.10.10:2484/ORCL')).toContain('OK');
  });

  it('the plain TCP form against the TCPS port is refused', async () => {
    const { client } = await lab();
    const out = await client.executeCommand('tnsping 10.10.10.10:2484/ORCL');
    expect(out).not.toContain('OK');
  });

  it('a client whose wallet does not trust the certificate gets ORA-29024', async () => {
    const { client } = await lab({ clientTrusts: false });
    expect(await client.executeCommand('tnsping tcps://10.10.10.10:2484/ORCL')).toContain('ORA-29024');
  });

  it('a client with no wallet configured gets ORA-28759', async () => {
    const { client } = await lab({ clientWallet: false });
    expect(await client.executeCommand('tnsping tcps://10.10.10.10:2484/ORCL')).toContain('ORA-28759');
  });
});
