/*
 * Sonde — `show running-config` relit les temporisateurs BFD d'interface la ou le moteur les range.
 *
 * Mesure AVANT : `bfd interval` etait declare sur le socle (qui range les temporisateurs dans `BfdAgent`, ce que les sessions lisent)
 * ET sur le trie herite (qui rangeait `bfdInterval`, `bfdMinRx`, `bfdMultiplier` dans `pendingIfConfig`, seul store que la
 * running-config relevait). La ligne tapee via le socle n'y figurait donc pas, et deux ecritures du meme fait coexistaient. Le trie ne
 * garde plus que `bfd template` ; la running-config lit l'agent.
 *
 * TROIS cas sur quatre tombent avant : la ligne tapee via le socle est absente de la running-config (cas 2 et 3, ce dernier aussi pour les valeurs par defaut
 * 1000 et 3) et le cas 4 la compare a ce que les sessions evaluent (`MinTxInt`). Le temoin, qui passe avant et apres, est le routeur auquel on n'a rien tape.
 */
import { describe, it, expect } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';

async function lab(commands: string[]): Promise<{ run: (c: string) => Promise<string> }> {
  const r = new CiscoRouter('R1', 0, 0) as unknown as { executeCommand(c: string): Promise<string>; powerOn(): void };
  r.powerOn();
  for (const c of ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown',
    ...commands, 'end']) await r.executeCommand(c);
  return { run: (c) => r.executeCommand(c) };
}

describe('BFD interface timers in the running configuration', () => {
  it('witness: an interface without the command renders no bfd interval line', async () => {
    const out = await (await lab([])).run('show running-config');
    expect(out).not.toContain('bfd interval');
  });

  it('renders the three timers the agent holds', async () => {
    const out = await (await lab(['bfd interval 300 min_rx 400 multiplier 5'])).run('show running-config');
    expect(out).toContain(' bfd interval 300 min_rx 400 multiplier 5');
  });

  it('renders the defaults the socle applies when min_rx and multiplier are left out', async () => {
    const out = await (await lab(['bfd interval 300'])).run('show running-config');
    expect(out).toContain(' bfd interval 300 min_rx 1000 multiplier 3');
  });

  it('shows the line the sessions evaluate', async () => {
    const router = await lab(['bfd neighbor 10.0.0.2', 'bfd interval 300 min_rx 400 multiplier 5']);
    expect(await router.run('show running-config')).toContain(' bfd interval 300 min_rx 400 multiplier 5');
    expect(await router.run('show bfd neighbors details')).toMatch(/MinTxInt: 300000\b/);
  });
});
