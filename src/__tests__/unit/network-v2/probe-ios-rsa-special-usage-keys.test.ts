/*
 * RSA special-usage keys on IOS: one pair to sign, one pair to encrypt, under the same name.
 *
 * Authority: Security Command Reference (official_docs), pages `crypto key generate rsa`, `crypto key import rsa pem` (whose "encryption" example gives the
 * titles and the `-encr` file suffix), `crypto key export ec` (the `-sign` suffix) and `show crypto key mypubkey rsa` (two entries, same key name).
 *
 * Measured before the change: `usage-keys` made a single "Signature" pair, `signature` and `encryption` made a general purpose one, and
 * `crypto key import rsa ... pem` refused the three usage keywords.
 *
 * Discriminated on the commit before the change: every case falls but the "witness".
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { getSecurityConfig } from '@/network/devices/shells/cisco/CiscoSecurityCommands';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { iosDialogue } from './_helpers/iosDialogue';

const PHRASE = 'phrase de passe';
let router: CiscoRouter;

const type = async (...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of lines) last = await router.executeCommand(line);
  return last;
};
const dialogue = (line: string, ...answers: string[]): Promise<string> => iosDialogue(router, line, answers);

async function pairs(label = 'PAIRE'): Promise<Record<string, string>> {
  const shown = await type('do show crypto key mypubkey rsa');
  const blocks = shown.split('% Key pair was generated at').filter((block) => block.includes(`Key name: ${label}\n`));
  return Object.fromEntries(blocks.map((block) => [/Usage: (.*) Key/.exec(block)![1], block.split('Key Data:')[1].trim()]));
}

async function freshRouter(name: string): Promise<void> {
  router = new CiscoRouter(name);
  await type('enable', 'configure terminal', `hostname ${name}`, 'ip domain-name lab.example');
}

beforeEach(async () => {
  restoreProductionDefaults();
  await freshRouter('R1');
});

describe('generation', () => {
  it('witness: a general purpose pair stands alone', async () => {
    await type('crypto key generate rsa general-keys label PAIRE modulus 1024');
    expect(Object.keys(await pairs())).toEqual(['General Purpose']);
  });

  it('usage-keys makes two different pairs of the same name', async () => {
    const shown = await type('crypto key generate rsa usage-keys label PAIRE modulus 1024');
    expect(shown.match(/% Generating 1024 bit RSA keys/g)).toHaveLength(2);
    const made = await pairs();
    expect(Object.keys(made)).toEqual(['Signature', 'Encryption']);
    expect(made.Signature).not.toBe(made.Encryption);
  });

  it('a name holds special-usage keys or a general purpose one, never both', async () => {
    await type('crypto key generate rsa label PAIRE modulus 1024', 'crypto key generate rsa signature label PAIRE modulus 1024');
    expect(Object.keys(await pairs())).toEqual(['Signature']);
    await type('crypto key generate rsa encryption label PAIRE modulus 1024');
    expect(Object.keys(await pairs())).toEqual(['Signature', 'Encryption']);
    await type('crypto key generate rsa general-keys label PAIRE modulus 1024');
    expect(Object.keys(await pairs())).toEqual(['General Purpose']);
  });

  it('an encryption key alone does not start the SSH server, which signs', async () => {
    await type('crypto key generate rsa encryption modulus 1024');
    expect(router.hasSshHostKeys()).toBe(false);
    await type('crypto key generate rsa signature modulus 1024');
    expect(router.hasSshHostKeys()).toBe(true);
  });
});

describe('PEM files', () => {
  it('imports the encryption pair with the texts of the documentation', async () => {
    await type('crypto key generate rsa usage-keys label e modulus 1024 exportable');
    const original = await pairs('e');
    await dialogue(`crypto key export rsa e pem url nvram: 3des ${PHRASE}`, '', '', '', '');
    await type('crypto key zeroize rsa e');
    expect(await dialogue(`crypto key import rsa e pem encryption url nvram:e ${PHRASE}`, '', '')).toBe([
      '% Importing public Encryption key or certificate PEM file...', 'Source filename [e-encr.pub]? ', 'Reading file from nvram:e-encr.pub',
      '% Importing private Encryption key PEM file...', 'Source filename [e-encr.prv]? ', 'Reading file from nvram:e-encr.prv',
      '% Key pair import succeeded.'].join('\n'));
    expect(await pairs('e')).toEqual({ Encryption: original.Encryption });
  });

  it('exports and imports both pairs at once', async () => {
    await type('crypto key generate rsa usage-keys label PAIRE modulus 1024 exportable');
    const original = await pairs();
    const exported = await dialogue(`crypto key export rsa PAIRE pem url nvram: 3des ${PHRASE}`, '', '', '', '');
    expect(exported.match(/Usage: .*|Writing file to .*/g)).toEqual(['Usage: Signature Key', 'Writing file to nvram:PAIRE-sign.pub', 'Writing file to nvram:PAIRE-sign.prv',
      'Usage: Encryption Key', 'Writing file to nvram:PAIRE-encr.pub', 'Writing file to nvram:PAIRE-encr.prv']);
    await type('crypto key zeroize rsa PAIRE');
    expect(await dialogue(`crypto key import rsa PAIRE pem usage-keys url nvram:PAIRE ${PHRASE}`, '', '', '', '')).toMatch(/% Key pair import succeeded\.$/);
    expect(await pairs()).toEqual(original);
  });

  it('pastes a signature pair on another router, and keeps it through an export of the topology', async () => {
    await type('crypto key generate rsa signature label PAIRE modulus 1024 exportable');
    const original = await pairs();
    const text = await type(`crypto key export rsa PAIRE pem terminal 3des ${PHRASE}`);
    const [publicPem, privatePem] = text.split(/(?=-----BEGIN RSA PRIVATE KEY-----)/);
    await freshRouter('R2');
    const shown = await dialogue(`crypto key import rsa PAIRE pem signature terminal ${PHRASE}`,
      ...publicPem.slice(publicPem.indexOf('-----BEGIN')).trim().split('\n'), '', ...privatePem.trim().split('\n'), 'quit');
    expect(shown).toContain('% Enter PEM-formatted public Signature key or certificate.');
    expect(await pairs()).toEqual(original);
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[router.id, router]]) as never, [], { moment: 'timePasses' }))) as TopologyExport;
    router = [...(await importTopology(saved)).deviceInstances.values()][0] as CiscoRouter;
    await type('enable', 'configure terminal');
    expect(await pairs()).toEqual(original);
  });

  it('reads a topology saved before the two usages existed', async () => {
    await type('crypto key generate rsa label PAIRE modulus 1024');
    const text = JSON.stringify(exportTopology('lab', new Map([[router.id, router]]) as never, [], { moment: 'timePasses' }));
    expect(text).toContain('"usage":"general"');
    const restored = await importTopology(JSON.parse(text.replace('"usage":"general"', '"general":true')) as TopologyExport);
    const copy = [...restored.deviceInstances.values()][0] as CiscoRouter;
    expect(getSecurityConfig(copy).cryptoKeys.map(({ usage }) => usage)).toEqual(['general']);
  });
});
