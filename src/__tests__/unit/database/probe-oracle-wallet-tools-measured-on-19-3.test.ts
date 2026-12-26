/**
 * orapki, mkstore and the password store of sqlplus, measured on Oracle 19.3 (Oracle PKI Tool and Oracle Secret Store Tool
 * 19.0.0.0.0, Version 19.3.0.0.0).
 * Captured there: the banner of both tools, the password rule (PKI-01002), an existing wallet (PKI-02001), the wrong password
 * (CipherException), a trusted certificate already present (PKI-04003), the layout of `wallet display` with the entries of the secret
 * store, the numbering of -listCredential (highest first, the first free number is taken again), and what sqlplus /@alias answers:
 * the stored logon, ORA-01017 without WALLET_LOCATION, without SQLNET.WALLET_OVERRIDE or for another connect string, ORA-12578 when
 * the wallet cannot be opened. The files on disk hold no readable password.
 * Discriminated against the code before the change: all 5 cases fall (the texts were invented, the files were JSON in clear, there
 * was no mkstore and no /@alias).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const ADMIN = '/u01/app/oracle/product/19c/dbhome_1/network/admin';
const SERVER = '192.168.60.10';
const PASSWORD = 'Coffre-Fort-26';
const WALLET = '/root/coffre';
const SECRET = 'Mot-De-Passe-26';

async function machine(name: string) {
  const host = new LinuxServer('linux-server', name);
  return { host, run: (command: string): Promise<string> => host.executeCommand(command) };
}

const body = (output: string): string[] => output.trimEnd().split('\n').slice(4);

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
});

describe('orapki', () => {
  it('creates a sealed wallet and refuses in its own words', async () => {
    const { run } = await machine('srv-appli');
    const created = await run(`orapki wallet create -wallet ${WALLET} -pwd ${PASSWORD} -auto_login`);
    expect(created.trimEnd().split('\n')).toEqual([
      'Oracle PKI Tool Release 19.0.0.0.0 - Production', 'Version 19.3.0.0.0',
      'Copyright (c) 2004, 2019, Oracle and/or its affiliates. All rights reserved.', '', 'Operation is successfully completed.',
    ]);
    expect(await run(`ls -l ${WALLET}`)).toMatch(/-rw-------\s.*cwallet\.sso\n-rw-------.*\s0 .*cwallet\.sso\.lck\n-rw-------.*ewallet\.p12\n/);
    expect(await run(`cat ${WALLET}/ewallet.p12`)).not.toMatch(/oracle-wallet|passwordDigest/);
    expect(body(await run(`orapki wallet create -wallet ${WALLET} -pwd ${PASSWORD}`))).toEqual([`PKI-02001: A wallet already exists at: ${WALLET}`]);
    expect(body(await run('orapki wallet create -wallet /root/autre -pwd court'))[0]).toMatch(/^PKI-01002: Invalid password\. Passwords must have a minimum length/);
    expect(body(await run('orapki wallet create -wallet /root/absent/dossier -pwd ' + PASSWORD))).toEqual(['Unable to save wallet at /root/absent/dossier']);
    expect(body(await run(`orapki wallet display -wallet ${WALLET} -pwd Faux-Mot-26`))).toEqual(['oracle.security.crypto.core.CipherException: Invalid padding string (or incorrect password)']);
    expect(body(await run(`orapki wallet display -wallet ${WALLET}`))).toEqual(['Requested Certificates: ', 'User Certificates:', 'Trusted Certificates:'].map((line) => expect.stringContaining(line.trim())));
  });

  it('signs a request with another wallet and shows the chain', async () => {
    const { run } = await machine('srv-ora');
    await run(`orapki wallet create -wallet /root/ca -pwd ${PASSWORD} -auto_login`);
    await run(`orapki wallet add -wallet /root/ca -dn CN=ca-hotel -keysize 1024 -self_signed -validity 3650 -pwd ${PASSWORD}`);
    await run(`orapki wallet create -wallet ${WALLET} -pwd ${PASSWORD}`);
    expect(body(await run(`orapki wallet add -wallet ${WALLET} -dn CN=x -pwd ${PASSWORD}`))).toEqual(['PKI-07010: A key size must be specified when creating an RSA key']);
    expect(body(await run(`orapki wallet add -wallet ${WALLET} -dn CN=x -keysize 1000 -pwd ${PASSWORD}`))).toEqual(['PKI-07008: Keysize must be 512 or 768 or 1024 or 2048 or 4096 or 8192 or 16384']);
    await run(`orapki wallet add -wallet ${WALLET} -dn "CN=srv-ora, O=Hotel" -keysize 1024 -pwd ${PASSWORD}`);
    await run(`orapki wallet export -wallet ${WALLET} -dn "CN=srv-ora, O=Hotel" -request /root/d.csr -pwd ${PASSWORD}`);
    expect(body(await run('orapki cert create -wallet /root/ca -request /root/d.csr -cert /root/d.crt -validity 365'))).toEqual(['Operation is successfully completed.']);
    await run('orapki wallet export -wallet /root/ca -dn CN=ca-hotel -cert /root/ca.crt');
    await run(`orapki wallet add -wallet ${WALLET} -trusted_cert -cert /root/ca.crt -pwd ${PASSWORD}`);
    expect(body(await run(`orapki wallet add -wallet ${WALLET} -trusted_cert -cert /root/ca.crt -pwd ${PASSWORD}`))).toEqual([
      'Could not install trusted cert at/root/ca.crt', 'PKI-04003: The trusted certificate is already present in the wallet.',
    ]);
    expect(body(await run(`orapki wallet add -wallet ${WALLET} -user_cert -cert /root/d.crt -pwd ${PASSWORD}`))).toEqual(['Operation is successfully completed.']);
    expect(body(await run(`orapki wallet display -wallet ${WALLET} -pwd ${PASSWORD}`))).toEqual([
      'Requested Certificates: ', 'User Certificates:', 'Subject:        CN=srv-ora,O=Hotel', 'Trusted Certificates: ', 'Subject:        CN=ca-hotel',
    ]);
  });
});

describe('mkstore', () => {
  it('keeps logons by connect string and numbers them like the real tool', async () => {
    const { run } = await machine('srv-appli');
    const store = async (rest: string, typed = PASSWORD): Promise<string[]> => body(await run(`printf '${typed}\\n' | mkstore -wrl ${WALLET} ${rest}`));
    expect(await store('-create', `${PASSWORD}\\n${PASSWORD}`)).toEqual(['Enter password:   ', 'Enter password again:'].map((line) => expect.stringContaining(line.trim())));
    for (const alias of ['a', 'b', 'c']) await store(`-createCredential ${alias} u ${SECRET}`);
    await store('-deleteCredential a');
    await store(`-createCredential d u ${SECRET}`);
    expect((await store('-listCredential')).slice(1)).toEqual(['List credential (index: connect_string username)', '3: c u', '2: b u', '1: d u']);
    expect((await store(`-createCredential b u ${SECRET}`)).slice(1)).toEqual(['Secret Store error occurred: oracle.security.pki.OracleSecretStoreException: Credential already exists']);
    expect((await store('-viewEntry oracle.security.client.password1')).slice(1)).toEqual([`oracle.security.client.password1 = ${SECRET}`]);
    expect((await store('-list', 'Faux-Mot-26')).slice(1)).toEqual(['oracle.security.crypto.core.CipherException: Invalid padding string (or incorrect password)']);
    expect(await run(`cat ${WALLET}/*`)).not.toContain(SECRET);
  });

  it('asks for the password at the keyboard', async () => {
    const { host, run } = await machine('srv-appli');
    await run(`orapki wallet create -wallet ${WALLET} -pwd ${PASSWORD}`);
    const plan = host.interactionPlanFor(`mkstore -wrl ${WALLET} -createCredential hotel appli`);
    expect(plan?.steps.flatMap((step) => (step.kind === 'password' ? [step.prompt] : []))).toEqual([
      'Enter your secret/Password:   ', 'Re-enter your secret/Password:   ', 'Enter wallet password:   ',
    ]);
  });
});

describe('sqlplus /@alias', () => {
  it('logs on with the stored password, and only with a wallet that is declared', async () => {
    const fabric = new GenericSwitch('switch-generic', 'SW', 8);
    const server = await machine('srv-ora');
    const client = await machine('srv-appli');
    for (const [{ host, run }, address, port] of [[server, SERVER, 1], [client, '192.168.60.20', 2]] as const) {
      new Cable(`c${port}`).connect(host.getPort('eth0')!, fabric.getPort(`eth${port}`)!);
      await run(`sudo ip addr add ${address}/24 dev eth0`);
      await run('sudo ip link set eth0 up');
    }
    await server.run(`printf 'CREATE USER appli IDENTIFIED BY "${SECRET}";\\nGRANT CREATE SESSION TO appli;\\n' | sqlplus -s / as sysdba`);
    await client.run(`mkdir -p ${ADMIN}`);
    await client.run(`printf 'HOTEL =\\n  (DESCRIPTION =\\n    (ADDRESS = (PROTOCOL = TCP)(HOST = ${SERVER})(PORT = 1521))\\n    (CONNECT_DATA = (SERVICE_NAME = ORCL))\\n  )\\nAUTRE =\\n  (DESCRIPTION =\\n    (ADDRESS = (PROTOCOL = TCP)(HOST = ${SERVER})(PORT = 1521))\\n    (CONNECT_DATA = (SERVICE_NAME = ORCL))\\n  )\\n' > ${ADMIN}/tnsnames.ora`);
    await client.run(`printf '${PASSWORD}\\n${PASSWORD}\\n' | mkstore -wrl ${WALLET} -create`);
    await client.run(`printf '${PASSWORD}\\n' | mkstore -wrl ${WALLET} -createCredential hotel appli ${SECRET}`);
    const declare = (...lines: string[]): Promise<string> => client.run(`printf '%s\\n' 'NAMES.DIRECTORY_PATH = (TNSNAMES)' ${lines.map((line) => `'${line}'`).join(' ')} > ${ADMIN}/sqlnet.ora`);
    const logon = async (alias: string): Promise<string> => /ORA-\d+|USER is "\w+"/.exec(await client.run(`echo 'SHOW USER' | sqlplus -L -s /@${alias}`))?.[0] ?? '';
    const location = (directory: string): string => `WALLET_LOCATION = (SOURCE = (METHOD = FILE)(METHOD_DATA = (DIRECTORY = ${directory})))`;
    await declare();
    expect(await logon('hotel'), 'nothing declared').toBe('ORA-01017');
    await declare(location(WALLET));
    expect(await logon('hotel'), 'no override').toBe('ORA-01017');
    await declare(location(WALLET), 'SQLNET.WALLET_OVERRIDE = TRUE');
    expect(await logon('hotel')).toBe('USER is "APPLI"');
    expect(await logon('autre'), 'another connect string').toBe('ORA-01017');
    await declare(location('/root/nulle-part'), 'SQLNET.WALLET_OVERRIDE = TRUE');
    expect(await logon('hotel'), 'no wallet there').toBe('ORA-12578');
  });
});
