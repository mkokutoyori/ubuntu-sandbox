/*
 * `crypto key export rsa` and `crypto key import rsa` move an RSA key pair between two routers.
 *
 * Authority: Cisco IOS Security Command Reference A to C (official_docs), pages `crypto key export rsa pem` and `crypto key import rsa pem`, whose
 * example is reproduced line by line; the texts typed on the terminal follow the `crypto pki import pem` pages.
 *
 * Measured before the change: both commands were refused, although `crypto key generate rsa ... exportable` promised them.
 *
 * Discriminated on the commit before the change: every case falls but the "witness", which only generates a pair.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { pemToCsr, certToPem } from '@/network/pki/pem';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { simulationNowMs } from '@/network/core/SystemClock';
import { isInteractionPlanner } from '@/shell/interaction/CommandInteraction';
import { InteractionPlanRunner } from '@/shell/interaction/InteractionPlanRunner';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { paste } from './_helpers/manualPki';

const PHRASE = 'phrase de passe';

let router: CiscoRouter;

const type = async (...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of lines) last = await router.executeCommand(line);
  return last;
};

async function dialogue(line: string, ...answers: string[]): Promise<string> {
  const shell = router.getShell() as unknown;
  const plan = isInteractionPlanner(shell) ? shell.interactionPlanFor(line, { mode: 'config', device: router }) : null;
  if (!plan) return 'NO-PLAN';
  const runner = new InteractionPlanRunner(plan, (command) => router.executeCommand(command));
  let progress = await runner.start();
  const screen = [...progress.lines];
  while (progress.pending !== undefined) {
    const answer = answers.shift();
    if (answer === undefined) throw new Error(`no answer left for "${progress.pending.promptText}"\n${screen.join('\n')}`);
    screen.push(`${progress.pending.promptText}${progress.pending.kind === 'password' ? '' : answer}`);
    progress = await runner.provide(answer);
    screen.push(...progress.lines);
  }
  expect(answers).toEqual([]);
  return screen.join('\n');
}

const keyData = async (label: string): Promise<string> => {
  const shown = await type('end', 'show crypto key mypubkey rsa');
  await type('configure terminal');
  return shown.split('% Key pair was generated at').find((block) => block.includes(`Key name: ${label}\n`))?.split('Key Data')[1].trim() ?? '';
};
const generate = () => type('crypto key generate rsa label MYCS modulus 1024 exportable');

beforeEach(async () => {
  restoreProductionDefaults();
  router = new CiscoRouter('R1');
  await type('enable', 'configure terminal', 'hostname R1', 'ip domain-name lab.example');
});

describe('crypto key export rsa', () => {
  it('witness: the pair exists', async () => {
    await generate();
    expect(await keyData('MYCS')).toMatch(/^:?\s*30819F30/);
  });

  it('writes two files, as in the documentation', async () => {
    await generate();
    expect(await dialogue(`crypto key export rsa MYCS pem url nvram: 3des ${PHRASE}`, '', '')).toBe([
      '% Key name: MYCS', '   Usage: General Purpose Key',
      'Exporting public key...', 'Destination filename [MYCS.pub]? ', 'Writing file to nvram:MYCS.pub',
      'Exporting private key...', 'Destination filename [MYCS.prv]? ', 'Writing file to nvram:MYCS.prv'].join('\n'));
  });

  it('shows an encrypted key on the terminal', async () => {
    await generate();
    const shown = await type(`crypto key export rsa MYCS pem terminal des ${PHRASE}`);
    expect(shown).toContain('-----BEGIN PUBLIC KEY-----');
    expect(shown).toMatch(/-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: DES-CBC,/);
  });

  it('keeps a pair that was not made exportable', async () => {
    await type('crypto key generate rsa label FERMEE modulus 1024');
    expect(await type(`crypto key export rsa FERMEE pem terminal 3des ${PHRASE}`)).toBe('% Key pair FERMEE is not exportable');
    expect(await type(`crypto key export rsa ABSENTE pem terminal 3des ${PHRASE}`)).toBe('% Key pair ABSENTE does not exist');
  });
});

describe('crypto key import rsa', () => {
  it('reads the two files under another name, no longer exportable', async () => {
    await generate();
    await dialogue(`crypto key export rsa MYCS pem url nvram: 3des ${PHRASE}`, '', '');
    expect(await dialogue(`crypto key import rsa MYCS2 pem url nvram:MYCS ${PHRASE}`, '', '')).toBe([
      '% Importing public key or certificate PEM file...', 'Source filename [MYCS.pub]? ', 'Reading file from nvram:MYCS.pub',
      '% Importing private key PEM file...', 'Source filename [MYCS.prv]? ', 'Reading file from nvram:MYCS.prv', '% Key pair import succeeded.'].join('\n'));
    expect(await keyData('MYCS2')).toBe(await keyData('MYCS'));
    expect(await type(`crypto key export rsa MYCS2 pem terminal 3des ${PHRASE}`)).toBe('% Key pair MYCS2 is not exportable');
  });

  it('is the same key on another router, and signs its certificate request', async () => {
    await generate();
    const [, publicPem, privatePem] = /(-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----)\s*(-----BEGIN RSA[\s\S]*)/
      .exec(await type(`crypto key export rsa MYCS pem terminal 3des ${PHRASE}`))!;
    const original = await keyData('MYCS');
    router = new CiscoRouter('R2');
    await type('enable', 'configure terminal', 'hostname R2', 'ip domain-name lab.example');
    expect(await dialogue(`crypto key import rsa VENUE pem terminal exportable ${PHRASE}`, ...publicPem.split('\n'), '', ...privatePem.trim().split('\n'), 'quit'))
      .toMatch(/% Key pair import succeeded\.$/);
    expect(await keyData('VENUE')).toBe(original);

    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[router.id, router]]) as never, [], { moment: 'timePasses' }))) as TopologyExport;
    router = [...(await importTopology(saved)).deviceInstances.values()][0] as CiscoRouter;
    await type('enable', 'configure terminal');
    expect(await keyData('VENUE')).toBe(original);

    await type('crypto pki trustpoint TP', 'enrollment terminal', 'revocation-check none', 'rsakeypair VENUE', 'exit');
    await paste(router, 'crypto pki authenticate TP', certToPem(CertificateAuthority.generate('CN=Racine', { now: simulationNowMs() }).rootCertificate));
    const request = pemToCsr(/-----BEGIN CERTIFICATE REQUEST-----[\s\S]*?-----END CERTIFICATE REQUEST-----/.exec(await type('crypto pki enroll TP'))![0])!;
    expect(original.replace(/[^0-9A-F]/g, '')).toContain(request.publicKey.material.split(':')[1].toUpperCase());
  });

  it('refuses an elliptic pair', async () => {
    await type('crypto key generate ec keysize 256 exportable label COURBE');
    await dialogue(`crypto key export ec COURBE pem url nvram: 3des ${PHRASE}`, '', '');
    expect(await dialogue(`crypto key import rsa FAUX pem url nvram:COURBE-sign ${PHRASE}`, '', '')).toMatch(/% The private key is not an RSA key$/);
  });
});
