/**
 * `openssl ca` (OpenSSL 3.0.2, apps/ca.c ca_main): the CA key named by `private_key` in the configuration is loaded like the one of
 * -keyfile, so an encrypted one is asked for on the terminal, after the line that names the configuration.
 *
 * Discriminated on d47860df0: 3 of 4 cases fall (only -keyfile was looked at, the command then stopped on "unable to load CA private key").
 * The witness, a clear key which asks nothing but the two confirmations, passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { prepareAuthority } from './_caConfiguration';
import { play } from './_opensslPlan';

let server: LinuxServer;
const ANNOUNCEMENT = 'Using configuration from ca.cnf';
const SIGNING = 'openssl ca -config ca.cnf -cert ca.pem -in r.csr -out r.pem';

async function authority(protection: string): Promise<void> {
  await prepareAuthority(server, '/root/ac');
  for (const line of [
    'openssl genrsa -out clair.key 1024', `openssl pkey -in clair.key ${protection} -out ca.key`, 'openssl req -x509 -key clair.key -out ca.pem -subj /CN=Racine -days 300',
    'openssl req -new -key clair.key -subj /CN=poste -out r.csr', "sed -i 's/^policy=p$/policy=p\\nprivate_key=ca.key/' ca.cnf",
  ]) await server.executeCommand(line);
}

beforeEach(() => {
  EquipmentRegistry.getInstance().clear();
  server = new LinuxServer('linux-server', 'AC');
  server.powerOn();
});

describe('openssl ca and the pass phrase of its configured key', () => {
  it('WITNESS: a clear key asks only for the confirmations', async () => {
    await authority('');
    expect((await play(server, SIGNING, ['y', 'y']))?.prompts).toEqual(['Sign the certificate? [y/n]:', '1 out of 1 certificate requests certified, commit? [y/n]']);
  });

  it('asks for it before signing', async () => {
    await authority('-aes256 -passout pass:secret');
    const played = await play(server, SIGNING, ['secret', 'y', 'y']);
    expect(played?.prompts).toEqual(['Enter pass phrase for ca.key:', 'Sign the certificate? [y/n]:', '1 out of 1 certificate requests certified, commit? [y/n]']);
    expect(played?.output[0]).toBe(ANNOUNCEMENT);
    expect(played?.output.join('\n').split(ANNOUNCEMENT)).toHaveLength(2);
    expect(await server.executeCommand('openssl x509 -in r.pem -noout -subject')).toBe('subject=CN = poste\n');
  });

  it('asks for it before publishing the list', async () => {
    await authority('-aes256 -passout pass:secret');
    const played = await play(server, 'openssl ca -config ca.cnf -cert ca.pem -gencrl -out l.pem', ['secret']);
    expect(played).toMatchObject({ prompts: ['Enter pass phrase for ca.key:'], output: [ANNOUNCEMENT] });
    expect(await server.executeCommand('openssl crl -in l.pem -noout -issuer')).toBe('issuer=CN = Racine\n');
  });

  it('refuses a wrong one', async () => {
    await authority('-aes256 -passout pass:secret');
    const played = await play(server, 'openssl ca -config ca.cnf -cert ca.pem -gencrl -out l.pem', ['faux']);
    expect(played?.output.join('\n')).toMatch(/Could not read CA private key from ca\.key[\s\S]*bad decrypt/);
  });
});
