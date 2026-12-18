/**
 * Sonde : l'invite qu'un livre imprime devant une commande est celle que la
 * machine affichait a ce moment-la, pas une invite reconstituee par le
 * moteur de tutoriel.
 *
 * Mesure avant le correctif : `render.ts` inventait l'invite d'un shell
 * (`[root@<machine en minuscules> ~]# `, la forme de Red Hat, pour toute
 * commande et tout utilisateur sauf `oracle`, quel que soit le repertoire
 * courant) et celle de PowerShell (`PS C:\Users\Administrator> `), et
 * `consolePrompts.ts` rejouait a cote du shell IOS un second suivi des
 * modes (avec une espace apres `#` qu'IOS n'ecrit pas, et `config-if` pour
 * une sous-interface). La machine annonce `root@SRV-A:~# ` (BashPrompt,
 * Ubuntu), suit `cd`, distingue `$` de `#`, et IOS dit `(config-subif)`.
 *
 * Discrimination (`git stash`) : 5 des 6 cas tombent avant le correctif.
 * Passe des deux cotes : le TEMOIN, les sorties des commandes elles-memes
 * (`/var/log`, `alice`, `C:\Users\User`), qui prouvent que le lab a bien
 * execute ce que la sonde lit.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { WindowsPC } from '@/network/devices/WindowsPC';
import type { Equipment } from '@/network/equipment/Equipment';
import { runTutorial } from '@/labs/tutorial/engine';
import { renderTutorial } from '@/labs/tutorial/render';

let rendered: string[];

beforeAll(async () => {
  const server = new LinuxServer('linux-server', 'SRV-A', 0, 0);
  const router = new CiscoRouter('R1', 0, 0);
  const pc = new WindowsPC('windows-pc', 'PC-B', 0, 0);
  await server.executeCommand('useradd -m alice');
  const devices = new Map<string, Equipment>([['SRV-A', server], ['R1', router], ['PC-B', pc]]);
  const run = await runTutorial(devices, [
    { id: 'root-shell', device: 'SRV-A', kind: 'shell', input: 'cd /var/log\npwd', expects: [] },
    { id: 'user-shell', device: 'SRV-A', kind: 'shell', user: 'alice', input: 'whoami', expects: [] },
    { id: 'ios', device: 'R1', kind: 'ios', input: 'enable\nconfigure terminal\ninterface GigabitEthernet0/0.10\nencapsulation dot1Q 10\nend', expects: [] },
    { id: 'powershell', device: 'PC-B', kind: 'powershell', input: 'Get-Location', expects: [] },
  ]);
  rendered = renderTutorial('{{step:root-shell}}\n{{step:user-shell}}\n{{step:ios}}\n{{step:powershell}}', run).split('\n');
}, 120_000);

describe('le livre imprime l\'invite de la machine', () => {
  it('root dans son repertoire personnel : l\'invite d\'Ubuntu', () => {
    expect(rendered).toContain('root@SRV-A:~# cd /var/log');
  });

  it('apres `cd`, l\'invite montre le nouveau repertoire', () => {
    expect(rendered).toContain('root@SRV-A:/var/log# pwd');
  });

  it('un utilisateur ordinaire a son nom et un `$`', () => {
    expect(rendered).toContain('alice@SRV-A:~$ whoami');
  });

  it('IOS : aucune espace apres l\'invite, et le mode de la sous-interface', () => {
    expect(rendered).toContain('R1>enable');
    expect(rendered).toContain('R1(config)#interface GigabitEthernet0/0.10');
    expect(rendered).toContain('R1(config-subif)#encapsulation dot1Q 10');
  });

  it('PowerShell : le repertoire courant du shell', () => {
    expect(rendered).toContain('PS C:\\Users\\User> Get-Location');
  });

  it('TEMOIN : les sorties des commandes sont celles de la machine', () => {
    expect(rendered).toContain('/var/log');
    expect(rendered).toContain('alice');
    expect(rendered).toContain('C:\\Users\\User');
  });
});
