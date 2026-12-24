/*
 * `ip address show up` et `ip link show up` : ip/ipaddress.c d'iproute2 v5.15.0 (filter.up, lignes 998, 1685 et 2097) n'affiche que les
 * interfaces qui portent IFF_UP. MESURE avant correctif : le mot etait reconnu puis ignore, l'interface eteinte restait affichee, et la
 * forme breve prenait `up` pour un nom d'interface et n'affichait rien.
 * Avant correctif (git stash), 5 des 6 cas tombent ; passe dans les deux etats : le TEMOIN sans filtre.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV-UP');
  server.powerOn();
  await run('ip link set eth0 up');
  await run('ip link set eth1 down');
});

describe('the up filter of ip', () => {
  it.each(['ip address show up', 'ip -br address show up', 'ip link show up', 'ip -br link show up'])('%s', async (command) => {
    const shown = await run(command);
    expect(shown).toMatch(/\beth0\b/);
    expect(shown).not.toMatch(/\beth1\b/);
  });

  it('says nothing of a named interface that is down', async () => {
    expect((await run('ip link show dev eth1 up')).trim()).toBe('');
    expect(await run('ip link show dev eth0 up')).toMatch(/\beth0\b/);
  });

  it('WITNESS: without the filter both are shown', async () => {
    expect(await run('ip -br address')).toMatch(/\beth0\b[\s\S]*\beth1\b/);
  });
});
