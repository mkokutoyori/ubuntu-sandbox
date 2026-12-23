/**
 * Scénario 4 — /etc/sudoers.d/ : inclusion de fichiers multiples et ordre
 * de priorité.
 *
 * `/etc/sudoers` référence `#includedir /etc/sudoers.d` ; les fichiers y
 * sont inclus par ordre alphabétique, avec permissions 440 obligatoires
 * (celles créées par `visudo -f` le sont automatiquement). Une ligne
 * en erreur est signalée et ignorée, les autres comptent (file.c,
 * error_recovery) ; un fichier inscriptible par tous est ignore (fail-safe,
 * pas fatal), un fichier en 644 est lu : sudo 1.9.9 (lib/util/secure_path.c)
 * ne regarde que le proprietaire et le droit d'ecriture, et `visudo -c`
 * (check_file) seul reclame le mode 0440 ; les extensions `.bak` sont
 * ignorées silencieusement, comme le vrai `#includedir`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

function key(k: string): KeyEvent {
  return { key: k, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };
}
const flush = () => new Promise<void>((r) => setTimeout(r, 5));

let srv: LinuxServer;
let session: LinuxTerminalSession;

beforeEach(() => {
  EquipmentRegistry.resetInstance();
  srv = new LinuxServer('linux-server', 'srv1', 0, 0);
  srv.powerOn();
  session = new LinuxTerminalSession('term-1', srv);
});

async function run(cmd: string): Promise<string> {
  return srv.executeCommand(cmd);
}

async function type(cmd: string): Promise<void> {
  session.setInput(cmd);
  session.handleKey(key('Enter'));
  await flush();
}

async function visudoFCreate(path: string, content: string): Promise<void> {
  await type(`visudo -f ${path}`);
  const mode = session.inputMode as { absolutePath: string };
  session.editorSave(content, mode.absolutePath);
  session.editorExit(true);
  await flush();
}

describe('Scénario 4 — /etc/sudoers.d/ : inclusion multiple et priorité', () => {
  it('/etc/sudoers référence @includedir /etc/sudoers.d, comme le fichier de sudo 1.9.9 sur jammy', async () => {
    const out = await run("grep -E 'includedir|#include' /etc/sudoers");
    expect(out).toMatch(/^@includedir \/etc\/sudoers\.d$/m);
  });

  describe('création via visudo -f : permissions 440 automatiques', () => {
    it('un fichier créé via visudo -f est automatiquement root:root 0440', async () => {
      await visudoFCreate('/etc/sudoers.d/01-reseau', 'opuser ALL=(root) ALL\n');
      const out = await run('stat -c "%a %U:%G" /etc/sudoers.d/01-reseau');
      expect(out.trim()).toBe('440 root:root');
    });

    it('trois fichiers 01-reseau/02-audit/03-devops sont tous créés 440 root:root', async () => {
      await visudoFCreate('/etc/sudoers.d/01-reseau', 'netuser ALL=(root) /sbin/ip\n');
      await visudoFCreate('/etc/sudoers.d/02-audit', 'audituser ALL=(root) /usr/sbin/ss\n');
      await visudoFCreate('/etc/sudoers.d/03-devops', 'devopsuser ALL=(root) ALL\n');
      for (const f of ['01-reseau', '02-audit', '03-devops']) {
        const out = await run(`stat -c "%a %U:%G" /etc/sudoers.d/${f}`);
        expect(out.trim()).toBe('440 root:root');
      }
    });
  });

  describe('ordre alphabétique : dernière règle qui matche l\'emporte', () => {
    beforeEach(async () => {
      await run('useradd -m -s /bin/bash opuser');
      await visudoFCreate('/etc/sudoers.d/01-reseau', 'opuser ALL=(root) ALL\n');
      await visudoFCreate('/etc/sudoers.d/02-audit', 'opuser ALL=(root) !/bin/rm\n');
    });

    it('02-audit (après 01-reseau) restreint rm malgré le ALL de 01-reseau', async () => {
      const out = await run('su - opuser --session-command "sudo rm /tmp/x"');
      expect(out).toMatch(/Sorry, user opuser is not allowed to execute/);
    });

    it('02-audit ne touche pas aux autres commandes — toujours autorisées via 01-reseau', async () => {
      const out = await run('su - opuser --session-command "sudo cat /etc/hostname"');
      expect(out).not.toMatch(/Sorry, user opuser is not allowed to execute/);
    });

    it('renommer pour inverser l\'ordre alphabétique inverse l\'effet (00 avant 01)', async () => {
      // 02-audit (restriction) devient 00-audit : traité *avant* 01-reseau,
      // qui redonne ensuite ALL — la restriction est donc annulée.
      await run('mv /etc/sudoers.d/02-audit /etc/sudoers.d/00-audit');
      const out = await run('su - opuser --session-command "sudo rm /tmp/x"');
      expect(out).not.toMatch(/Sorry, user opuser is not allowed to execute/);
    });
  });

  describe('fichier syntaxiquement invalide : signalé, et sans effet sur les autres règles', () => {
    beforeEach(async () => {
      await run('useradd -m -s /bin/bash opuser');
      await run('useradd -m -s /bin/bash otheruser');
      await visudoFCreate('/etc/sudoers.d/01-reseau', 'opuser ALL=(root) ALL\n');
    });

    it('avant le fichier invalide, opuser a bien accès', async () => {
      const out = await run('su - opuser --session-command "sudo whoami"');
      expect(out.trim()).toBe('root');
    });

    it('un 99-invalide syntaxiquement cassé est signalé, opuser garde son accès et personne n\'en gagne', async () => {
      await run("echo 'opuser ALL ALL' > /etc/sudoers.d/99-invalide");
      await run('chmod 440 /etc/sudoers.d/99-invalide');

      const opuserOut = await run('su - opuser --session-command "sudo whoami"');
      expect(opuserOut).toMatch(/\/etc\/sudoers\.d\/99-invalide:1:\d+: syntax error[\s\S]*\nroot$/);

      const otherOut = await run('su - otheruser --session-command "sudo whoami"');
      expect(otherOut).toMatch(/is not in the sudoers file/);
    });

    it('visudo -c (sans -f) rapporte la ligne fautive du fichier en cause et exit non nul', async () => {
      await run("echo 'opuser ALL ALL' > /etc/sudoers.d/99-invalide");
      await run('chmod 440 /etc/sudoers.d/99-invalide');
      const out = await run('visudo -c; echo "EXIT:$?"');
      expect(out).toMatch(/\/etc\/sudoers\.d\/99-invalide:1:\d+: syntax error/);
      expect(out).not.toContain('EXIT:0');
    });

    it('après suppression du fichier invalide, plus rien n\'est signalé', async () => {
      await run("echo 'opuser ALL ALL' > /etc/sudoers.d/99-invalide");
      await run('chmod 440 /etc/sudoers.d/99-invalide');
      expect(await run('su - opuser --session-command "sudo whoami"')).toMatch(/syntax error/);

      await run('rm /etc/sudoers.d/99-invalide');
      expect((await run('su - opuser --session-command "sudo whoami"')).trim()).toBe('root');
    });
  });

  describe('permissions trop larges : ce que sudo refuse, ce que visudo signale', () => {
    beforeEach(async () => {
      await run('useradd -m -s /bin/bash opuser');
      await run('useradd -m -s /bin/bash laxuser');
      await visudoFCreate('/etc/sudoers.d/01-reseau', 'opuser ALL=(root) ALL\n');
      await run("echo 'laxuser ALL=(root) ALL' > /etc/sudoers.d/02-lax");
      await run('chmod 644 /etc/sudoers.d/02-lax');
    });

    it('le fichier 644 est lu', async () => {
      expect(await run('sudo -l -U laxuser')).toContain('(root) ALL');
    });

    it('le fichier inscriptible par tous est ignoré : laxuser n\'obtient pas l\'accès qu\'il y décrit', async () => {
      await run('chmod 666 /etc/sudoers.d/02-lax');
      const out = await run('su - laxuser --session-command "sudo whoami"');
      expect(out).toMatch(/is not in the sudoers file/);
    });

    it('les autres fichiers de la chaîne (0440) restent pleinement actifs', async () => {
      const out = await run('su - opuser --session-command "sudo whoami"');
      expect(out.trim()).toBe('root');
    });

    it('visudo -c (sans -f) signale explicitement le fichier aux permissions trop larges', async () => {
      const out = await run('visudo -c');
      expect(out).toContain('/etc/sudoers.d/02-lax: bad permissions, should be mode 0440');
    });

    it('visudo -c (sans -f) rend alors 1', async () => {
      const out = await run('visudo -c; echo "EXIT:$?"');
      expect(out).toContain('EXIT:1');
    });
  });

  describe('extension .bak : ignorée silencieusement, comme le vrai #includedir', () => {
    it('un fichier nommé "*.bak" dans sudoers.d n\'est jamais pris en compte, même syntaxiquement invalide', async () => {
      await run('useradd -m -s /bin/bash opuser');
      await visudoFCreate('/etc/sudoers.d/01-reseau', 'opuser ALL=(root) ALL\n');
      await run("echo 'this is not valid sudoers at all' > /etc/sudoers.d/01-reseau.bak");
      await run('chmod 440 /etc/sudoers.d/01-reseau.bak');

      // Le .bak cassé ne doit ni bloquer sudo (fail-closed) ni apparaître
      // dans les commandes autorisées.
      const out = await run('su - opuser --session-command "sudo whoami"');
      expect(out.trim()).toBe('root');
    });

    it('visudo -c (sans -f) ne rapporte aucun statut pour le fichier .bak', async () => {
      await run("echo 'garbage' > /etc/sudoers.d/whatever.bak");
      await run('chmod 440 /etc/sudoers.d/whatever.bak');
      const out = await run('visudo -c');
      expect(out).not.toContain('whatever.bak');
    });
  });
});
