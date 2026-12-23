/*
 * Probe: orapki CA-signed wallet certificates. `wallet add -dn ... -keysize N` without -self_signed stores a certificate request in
 * the wallet (Requested Certificates), `wallet export -request` writes it as a PEM request, `cert create -wallet CA -request R -cert C
 * -validity D` signs it with the user certificate of the CA wallet, `wallet add -trusted_cert` installs the CA, and `wallet add
 * -user_cert` matches the signed certificate to its pending request and moves it to the user certificates. The syntax follows the
 * Oracle Database Security Guide (read through search summaries; docs.oracle.com is unreachable and no real orapki output exists, so
 * the display layout is mine). A client that trusts only the CA reaches a listener whose certificate the CA signed.
 *
 * Measured before the change: 5 of 5 cases fall (the base has no request, no cert create, no -user_cert); none passes either way.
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
const CA_WALLET = '/home/user/ca';
const CLIENT_WALLET = '/home/user/wallet';
const HOME = '/u01/app/oracle/product/19c/dbhome_1';
const LISTENER_TCPS = `printf 'LISTENER_TCPS =\\n  (DESCRIPTION =\\n    (ADDRESS = (PROTOCOL = TCPS)(HOST = 10.10.10.10)(PORT = 2484))\\n  )\\nWALLET_LOCATION =\\n  (SOURCE =\\n    (METHOD = FILE)\\n    (METHOD_DATA =\\n      (DIRECTORY = ${WALLET})\\n    )\\n  )\\n' >> ${HOME}/network/admin/listener.ora`;

async function copy(from: LinuxPC | LinuxServer, to: LinuxPC | LinuxServer, path: string): Promise<void> {
  const text = await from.executeCommand(`cat ${path}`);
  await to.executeCommand(`printf '%s\\n' '${text.replace(/'/g, '')}' > ${path}`);
}

async function signedLab(trustCa: boolean) {
  const server = new LinuxServer('linux-server', 'DB', 0, 0);
  const client = new LinuxPC('linux-pc', 'PC', 0, 0);
  server.powerOn(); client.powerOn();
  new Cable('c').connect(client.getPort('eth0')!, server.getPort('eth0')!);
  await client.executeCommand('sudo ip link set eth0 up');
  await client.executeCommand('sudo ip addr add 10.10.10.20/24 dev eth0');
  await server.executeCommand('sudo ip link set eth0 up');
  await server.executeCommand('sudo ip addr add 10.10.10.10/24 dev eth0');
  await client.executeCommand(`orapki wallet create -wallet ${CA_WALLET} -pwd CaPasswd1234`);
  await client.executeCommand(`orapki wallet add -wallet ${CA_WALLET} -dn "CN=Corp Root CA" -keysize 2048 -self_signed -validity 3650 -pwd CaPasswd1234`);
  await client.executeCommand(`orapki wallet export -wallet ${CA_WALLET} -dn "CN=Corp Root CA" -cert /tmp/ca.crt -pwd CaPasswd1234`);
  await server.executeCommand(`orapki wallet create -wallet ${WALLET} -auto_login -pwd WalletPasswd123`);
  await server.executeCommand(`orapki wallet add -wallet ${WALLET} -dn "CN=db.corp.local" -keysize 2048 -pwd WalletPasswd123`);
  const pending = await server.executeCommand(`orapki wallet display -wallet ${WALLET} -pwd WalletPasswd123`);
  await server.executeCommand(`orapki wallet export -wallet ${WALLET} -dn "CN=db.corp.local" -request /tmp/server.csr`);
  await copy(server, client, '/tmp/server.csr');
  const signing = await client.executeCommand(`orapki cert create -wallet ${CA_WALLET} -request /tmp/server.csr -cert /tmp/server.crt -validity 365 -pwd CaPasswd1234`);
  await copy(client, server, '/tmp/server.crt');
  await copy(client, server, '/tmp/ca.crt');
  await server.executeCommand(`orapki wallet add -wallet ${WALLET} -trusted_cert -cert /tmp/ca.crt -pwd WalletPasswd123`);
  const imported = await server.executeCommand(`orapki wallet add -wallet ${WALLET} -user_cert -cert /tmp/server.crt -pwd WalletPasswd123`);
  const shown = await server.executeCommand(`orapki wallet display -wallet ${WALLET} -pwd WalletPasswd123`);
  await server.executeCommand('lsnrctl status');
  await server.executeCommand(LISTENER_TCPS);
  await server.executeCommand('lsnrctl reload');
  await client.executeCommand(`orapki wallet create -wallet ${CLIENT_WALLET} -auto_login -pwd ClientPasswd123`);
  if (trustCa) await client.executeCommand(`orapki wallet add -wallet ${CLIENT_WALLET} -trusted_cert -cert /tmp/ca.crt -pwd ClientPasswd123`);
  await client.executeCommand(`sudo mkdir -p ${HOME}/network/admin`);
  await client.executeCommand(`printf 'WALLET_LOCATION = (SOURCE = (METHOD = FILE)(METHOD_DATA = (DIRECTORY = ${CLIENT_WALLET})))\\n' | sudo tee ${HOME}/network/admin/sqlnet.ora`);
  return { server, client, pending, signing, imported, shown };
}

describe('orapki CA-signed wallet certificates', () => {
  it('a certificate request without -self_signed is listed as requested, not as a user certificate', async () => {
    const { pending } = await signedLab(true);
    expect(pending).toMatch(/Requested Certificates:\s*\n\s*Subject:\s+CN=db\.corp\.local/);
  });

  it('cert create signs the request and writes no error', async () => {
    const { signing } = await signedLab(true);
    expect(signing).not.toMatch(/orapki:/);
  });

  it('the signed certificate imports as the user certificate and the request disappears', async () => {
    const { imported, shown } = await signedLab(true);
    expect(imported).not.toMatch(/orapki:/);
    expect(shown).toMatch(/User Certificates:\s*\n\s*Subject:\s+CN=db\.corp\.local/);
    expect(shown).not.toMatch(/Requested Certificates:\s*\n\s*Subject:/);
  });

  it('a client trusting only the CA reaches the listener whose certificate the CA signed', async () => {
    const { client } = await signedLab(true);
    expect(await client.executeCommand('tnsping tcps://10.10.10.10:2484/ORCL')).toContain('OK');
  });

  it('a client that does not trust the CA is refused with ORA-29024', async () => {
    const { client } = await signedLab(false);
    expect(await client.executeCommand('tnsping tcps://10.10.10.10:2484/ORCL')).toContain('ORA-29024');
  });
});
