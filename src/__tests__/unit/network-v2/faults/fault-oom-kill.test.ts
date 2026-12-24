/**
 * §F5.9 — le OOM killer emporte un service qui dépasse `MemoryMax=`.
 *
 * Le PRD borne lui-même le modèle : « au niveau déclaratif […] **pas de
 * comptabilité mémoire réelle** ». Ce qui est comparé est donc le RSS que
 * le service déclare déjà — celui que `systemctl status` affiche et que
 * `ps` montre — au plafond qu'un opérateur pose avec une VRAIE commande,
 * `systemctl set-property`. Aucune allocation n'est simulée : on abaisse le
 * plafond sous la taille connue du démon, et la panne se produit.
 *
 * La ligne du noyau est celle de mm/oom_kill.c (Linux 5.15) : elle porte
 * le nom du PROCESSUS (`sshd`) et se lit avec `journalctl -k` ; sous
 * l'unité, systemd 249 écrit la sienne (cgroup.c, unit_check_oom).
 *
 * Deux points de fidélité :
 *
 *   - **L'ordre.** Le service DÉMARRE, puis le noyau le tue. Ce n'est pas
 *     un démarrage refusé : sur un vrai système le processus a existé, et
 *     c'est pourquoi `Main PID` porte un pid mort plutôt que rien.
 *   - **`Restart=on-failure`** de ssh.service relance le service tué, qui
 *     est retué, jusqu'à la limite de cinq démarrages en dix secondes ;
 *     l'unité garde alors le résultat `oom-kill` (service.c,
 *     service_enter_dead ne remplace un résultat que s'il vaut `success`).
 *   - **`oom-kill` est un résultat systemd distinct**, pas `exit-code` ni
 *     `signal` : c'est ce mot qui envoie l'opérateur regarder la mémoire
 *     plutôt que la configuration.
 *
 * C'est aussi ici qu'`ENOMEM` trouve sa place, laissée ouverte en §F5.8 :
 * la mémoire épuisée et la table des processus pleine (`EAGAIN`) sont deux
 * pannes différentes, et le simulateur ne les confond pas.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { stripAnsi } from '@/terminal/core/OutputFormatter';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => { EquipmentRegistry.getInstance().clear(); });

function box(): LinuxServer {
  const srv = new LinuxServer('linux-server', 'SRV');
  srv.powerOn();
  return srv;
}

describe('`MemoryMax=` se lit comme systemd le lit', () => {
  const memoryMax = async (value: string): Promise<string> => {
    const srv = box();
    await srv.executeCommand(`systemctl set-property cron MemoryMax=${value}`);
    return (await srv.executeCommand('systemctl show -P MemoryMax cron')).trim();
  };

  it('un nombre nu est en octets, les suffixes K/M/G sont des puissances de 1024', async () => {
    expect(await memoryMax('8388608')).toBe('8388608');
    expect(await memoryMax('4096K')).toBe('4194304');
    expect(await memoryMax('8M')).toBe('8388608');
    expect(await memoryMax('1G')).toBe('1073741824');
  });

  it('`infinity` et l\'absence de valeur ne posent aucun plafond', async () => {
    expect(await memoryMax('infinity')).toBe('infinity');
    expect((await box().executeCommand('systemctl show -P MemoryMax cron')).trim()).toBe('infinity');
  });
});

describe('§F5.9 — le plafond dépassé fait tuer le service', () => {
  it('le service passe `failed` avec le résultat `oom-kill`', async () => {
    const srv = box();
    await srv.executeCommand('systemctl set-property ssh MemoryMax=1M');

    await srv.executeCommand('systemctl restart ssh');
    expect(await srv.executeCommand('systemctl status ssh')).toContain('activating (auto-restart) (Result: oom-kill)');

    await srv.executeCommand('sleep 5');

    expect((await srv.executeCommand('systemctl is-active ssh')).trim()).toBe('failed');
    const status = await srv.executeCommand('systemctl status ssh');
    // `oom-kill` et pas `exit-code` : la cause est distincte.
    expect(stripAnsi(status)).toContain('Active: failed (Result: oom-kill)');
    expect(status).toContain('code=killed, signal=KILL');
  });

  it('le journal porte la ligne du noyau, avec le nom du processus', async () => {
    const srv = box();
    await srv.executeCommand('systemctl set-property ssh MemoryMax=1M');
    await srv.executeCommand('systemctl restart ssh');

    expect(await srv.executeCommand('journalctl -k -n 5')).toMatch(/kernel: Memory cgroup out of memory: Killed process \d+ \(sshd\) total-vm:\d+kB, anon-rss:/);
    expect(await srv.executeCommand('journalctl -u ssh -n 10')).toContain('ssh.service: A process of this unit has been killed by the OOM killer.');
  });

  it('le processus est bien mort — pas seulement déclaré mort', async () => {
    const srv = box();
    await srv.executeCommand('systemctl set-property ssh MemoryMax=1M');
    await srv.executeCommand('systemctl restart ssh');

    expect(await srv.executeCommand('ps aux')).not.toContain('/usr/sbin/sshd -D');
  });
});

describe('§F5.9 — la réparation compte autant que la panne', () => {
  it('relever le plafond fait repartir le service', async () => {
    const srv = box();
    await srv.executeCommand('systemctl set-property ssh MemoryMax=1M');
    await srv.executeCommand('systemctl restart ssh; sleep 5');
    expect((await srv.executeCommand('systemctl is-active ssh')).trim()).toBe('failed');

    await srv.executeCommand('systemctl set-property ssh MemoryMax=infinity; systemctl reset-failed ssh');

    expect(await srv.executeCommand('systemctl restart ssh')).toBe('');
    expect((await srv.executeCommand('systemctl is-active ssh')).trim()).toBe('active');
  });
});

describe('une machine intacte ne voit jamais rien de tout cela', () => {
  it('sans plafond posé, les services démarrent normalement', async () => {
    const srv = box();

    expect((await srv.executeCommand('systemctl is-active ssh')).trim()).toBe('active');
    expect(await srv.executeCommand('systemctl status ssh')).not.toContain('oom-kill');
    expect(await srv.executeCommand('journalctl -u ssh -n 20')).not.toContain('OOM killer');
  });
});
