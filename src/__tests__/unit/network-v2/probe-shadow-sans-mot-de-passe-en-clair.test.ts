/**
 * shadow(5) / crypt(3) : /etc/shadow ne porte plus le mot de passe, mais le hash que demande la ligne pam_unix de common-password (yescrypt), que l'authentification recalcule ; un ancien « $6$simulated$… » est converti à la lecture.
 * Mesure de départ : chpasswd écrivait « $6$simulated$<clair> ». 4 des 5 cas d'origine tombent avant (le cas du sel d'usine fixe a été ajouté après qu'un sel aléatoire eut fait écrire /etc/shadow par la persistance) ; le témoin (la connexion avec le bon mot de passe) passe dans les deux états.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { cryptWith, sha512Crypt } from '@/crypto/passwords';

describe('/etc/shadow sans clair', () => {
  let pc: LinuxPC;
  beforeEach(() => { pc = new LinuxPC('linux-pc', 'PC1'); });

  it('chpasswd écrit un hash yescrypt et son sel', async () => {
    await pc.executeCommand('echo user:Secret123 | sudo chpasswd');
    expect(await pc.executeCommand('sudo grep ^user: /etc/shadow')).toMatch(/^user:\$y\$j9T\$[./0-9A-Za-z]{22}\$[./0-9A-Za-z]{43}:/);
  });
  it('le clair n\'apparaît nulle part dans le fichier', async () => {
    await pc.executeCommand('echo user:Secret123 | sudo chpasswd');
    expect(await pc.executeCommand('sudo cat /etc/shadow')).not.toContain('Secret123');
  });
  it('le hash est recalculable avec le sel du fichier', async () => {
    await pc.executeCommand('echo user:Secret123 | sudo chpasswd');
    const line = await pc.executeCommand('sudo grep ^user: /etc/shadow');
    const setting = /^user:(\$y\$[^$]+\$[^$]+)\$/.exec(line)![1];
    expect(line.split(':')[1]).toBe(cryptWith('Secret123', setting));
  });
  it('un hash collé à la main authentifie', async () => {
    const pasted = sha512Crypt('collé', 'aaaaaaaaaaaaaaaa');
    await pc.executeCommand(`sudo sed -i 's|^user:[^:]*:|user:${pasted.replace(/\$/g, '\\$')}:|' /etc/shadow`);
    expect(pc.checkPassword('user', 'collé')).toBe(true);
    expect(pc.checkPassword('user', 'autre')).toBe(false);
  });
  it('deux machines neuves portent le même /etc/shadow (le sel d\'usine est fixe)', async () => {
    const other = new LinuxPC('linux-pc', 'PC2');
    expect(await other.executeCommand('sudo cat /etc/shadow')).toBe(await pc.executeCommand('sudo cat /etc/shadow'));
  });
  it('témoin : le bon mot de passe ouvre, le mauvais non', async () => {
    await pc.executeCommand('echo user:Secret123 | sudo chpasswd');
    expect(pc.checkPassword('user', 'Secret123')).toBe(true);
    expect(pc.checkPassword('user', 'secret123')).toBe(false);
  });
});
