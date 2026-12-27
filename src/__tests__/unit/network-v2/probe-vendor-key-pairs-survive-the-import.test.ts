/*
 * The RSA key pairs of a router are not a configuration line: neither IOS nor VRP shows them in the running configuration. Lab: the checkpoint
 * 04-fin-partie-4.json of the IPsec book, whose gateways are administered over SSH.
 *
 * Measured before the fix: an exported topology lost the pair, so that the reopened router refused SSH, `crypto key generate rsa` had to be typed
 * again, and the `ip ssh version 2` of the saved configuration was dropped by the replay, which refuses it without a key.
 *
 * Discriminated on mandeng before this change (the running configuration line already removed): 2 of 4 cases fall, SSH on IOS and on VRP. The two
 * that pass either way are the witness, SSH before the export, and the public key of IOS, which the saved PKI state already carried.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resolve } from 'path';
import type { Equipment } from '@/network';
import { runTutorial } from '@/labs/tutorial/engine';
import { ios, linux, vrp } from '@/labs/tutorial/deviceSteps';
import { BOOK_OPENS_AT } from '@/labs/ipsecZeroToHero/plan';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { useNetworkStore } from '@/store/networkStore';
import { openBookAt, openedLikeTheImportButton } from '../../support/tutorialBook';

const LAB = resolve(process.cwd(), 'tutoriels/ipsec-de-zero-a-heros/labs/04-fin-partie-4.json');
const PASSWORD = 'Tamis-Fin-7719-Bluteau';
const OLD_IOS = '-o KexAlgorithms=+diffie-hellman-group14-sha1 -o HostKeyAlgorithms=+ssh-rsa -o StrictHostKeyChecking=no';

let devices: Map<string, Equipment>;

type Line = readonly [typeof ios, string, string];

async function play(...lines: readonly Line[]): Promise<string[]> {
  const steps = lines.map(([kind, device, input], index) => kind(`s${index}`, device, input, [], { advanceMs: 1_000 }));
  return (await runTutorial(devices, steps)).records.map((record) => record.output);
}

async function reopened(): Promise<void> {
  const { deviceInstances, connections } = useNetworkStore.getState();
  const saved = JSON.parse(JSON.stringify(exportTopology('lab', deviceInstances, connections, { moment: 'timePasses' }))) as TopologyExport;
  const result = await importTopology(saved);
  expect(result.warnings).toEqual([]);
  useNetworkStore.getState().replaceTopology(result.deviceInstances, result.connections);
  devices = new Map([...useNetworkStore.getState().deviceInstances.values()].map((device) => [device.getName(), device]));
}

const KEYS: readonly Line[] = [
  [ios, 'R-KERMARIC', 'enable\nconfigure terminal\ncrypto key generate rsa modulus 2048\nip ssh version 2\nend'],
  [vrp, 'R-ANCELIN', 'system-view\nrsa local-key-pair create\nquit'],
];
const SSH: readonly Line[] = [
  [linux, 'SRV-ERP', `sshpass -p ${PASSWORD} ssh -o StrictHostKeyChecking=no ${OLD_IOS} gerant@10.20.0.1 "show ip ssh"`],
  [linux, 'SRV-ERP', `sshpass -p ${PASSWORD} ssh -o StrictHostKeyChecking=no gerant@10.30.0.1 "display ike peer brief"`],
];

beforeEach(async () => {
  openBookAt(BOOK_OPENS_AT);
  devices = (await openedLikeTheImportButton(LAB)).devices;
  await play(...KEYS);
});

describe('the RSA key pairs of a reopened router', () => {
  it('witness: SSH answers on both routers before the export', async () => {
    const [cisco, huawei] = await play(...SSH);
    expect(cisco).toContain('SSH Enabled - version 2.0');
    expect(huawei).toContain('TREVAL');
  }, 60_000);

  it('IOS accepts SSH after the import, still in version 2', async () => {
    await reopened();
    expect((await play(SSH[0]))[0]).toContain('SSH Enabled - version 2.0');
  }, 60_000);

  it('IOS shows the very same public key', async () => {
    const show: Line = [ios, 'R-KERMARIC', 'enable\nshow crypto key mypubkey rsa'];
    const [before] = await play(show);
    await reopened();
    expect(before).toContain('Key Data');
    expect((await play(show))[0]).toBe(before);
  }, 60_000);

  it('VRP accepts SSH after the import', async () => {
    await reopened();
    expect((await play(SSH[1]))[0]).toContain('TREVAL');
  }, 60_000);
});
