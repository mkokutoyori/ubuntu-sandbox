/**
 * Measured on the Arpege lab: `no username alice`, saved and reopened, came back
 * with alice (the router constructor seeds the factory cast again), and
 * `no cdp enable` on a router interface was accepted, obeyed and absent from the
 * running configuration, so a saved topology lost it.
 * Before the fix both cases fail; the adm-tech account is the witness.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';

async function type(router: CiscoRouter, ...lines: string[]): Promise<string> {
  let output = '';
  for (const line of lines) output = await router.executeCommand(line);
  return output;
}

async function reopened(router: CiscoRouter): Promise<CiscoRouter> {
  const saved = JSON.parse(JSON.stringify(exportTopology('t', new Map([[router.getId(), router]]), [])));
  EquipmentRegistry.getInstance().clear();
  return [...(await importTopology(saved)).deviceInstances.values()][0] as CiscoRouter;
}

describe('a Cisco router saved and reopened', () => {
  beforeEach(() => { EquipmentRegistry.getInstance().clear(); });

  it('does not find again the accounts its administrator removed', async () => {
    const router = new CiscoRouter('R1');
    await type(router, 'enable', 'configure terminal', 'no username alice', 'no username bob', 'no username carl', 'no username dave', 'username adm-tech privilege 15 secret Une-cle-9', 'end');
    const back = await reopened(router);
    expect(back.getCredentialStore().list().map((account) => account.name)).toEqual(['adm-tech']);
    expect(await type(back, 'enable', 'show running-config | include username')).toMatch(/^username adm-tech privilege 15 secret 5 /);
  });

  it('shows and keeps an interface where CDP is off', async () => {
    const router = new CiscoRouter('R1');
    await type(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/1', 'no cdp enable', 'end');
    expect(await type(router, 'show running-config interface GigabitEthernet0/1')).toMatch(/^ no cdp enable$/m);
    const back = await reopened(router);
    expect(await type(back, 'enable', 'show running-config interface GigabitEthernet0/1')).toMatch(/^ no cdp enable$/m);
  });
});
