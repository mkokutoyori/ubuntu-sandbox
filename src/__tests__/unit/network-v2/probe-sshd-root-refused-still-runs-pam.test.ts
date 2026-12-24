/**
 * Un `root` refuse par PermitRootLogin passe quand meme par PAM, avec un faux mot de passe,
 * comme le fait OpenSSH 8.9p1 (tag V_8_9_P1, lu dans un clone hors du depot) :
 * auth-passwd.c `auth_password` met `ok = 0` pour un uid 0 quand `permit_root_login !=
 * PERMIT_YES`, puis appelle tout de meme `sshpam_auth_passwd` ; auth-pam.c
 * `sshpam_auth_passwd` remplace alors le mot de passe par `fake_password(password)`. pam_unix
 * echoue donc et ecrit `authentication failure; ... user=root`, juste avant le « Failed
 * password for root » de sshd, meme quand le mot de passe tape est le bon.
 *
 * MESURE DE DEPART (lab du livre Syslog, SRV-WEB en `prohibit-password` d'origine) : un
 * `sshpass -p 123456 ssh root@srv-web` ne laissait que « Failed password for root ... » ; le
 * garde-fou de `SshServerHandler` refusait root avant toute transaction PAM.
 *
 * Discrimination (`git stash`) : 2 cas sur 4 tombent avant le correctif (mauvais mot de passe
 * et bon mot de passe sous prohibit-password). Passent des deux cotes : le TEMOIN, root
 * entre avec PermitRootLogin yes (le lab a bien un mot de passe root), et la NON-REGRESSION,
 * un mauvais mot de passe sous PermitRootLogin yes ecrit deja la ligne pam_unix.
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { GenericSwitch } from '@/network/devices/GenericSwitch';

async function lab(permitRootLogin?: 'yes') {
  const srv = new LinuxPC('linux-pc', 'SRV');
  const cli = new LinuxPC('linux-pc', 'CLI');
  const sw = new GenericSwitch('switch-generic', 'SW1', 8, 0, 0);
  new Cable('c1').connect(srv.getPort('eth0')!, sw.getPort('eth0')!);
  new Cable('c2').connect(cli.getPort('eth0')!, sw.getPort('eth1')!);
  const mask = new SubnetMask('255.255.255.0');
  srv.configureInterface('eth0', new IPAddress('10.0.0.1'), mask);
  cli.configureInterface('eth0', new IPAddress('10.0.0.2'), mask);
  await srv.executeCommand('echo "root:toor" | sudo chpasswd');
  if (permitRootLogin !== undefined) {
    await srv.executeCommand(`sudo sed -i 's/^#\\?PermitRootLogin .*/PermitRootLogin ${permitRootLogin}/' /etc/ssh/sshd_config`);
  }
  await srv.executeCommand('sudo systemctl restart ssh');
  return {
    login: (password: string) => cli.executeCommand(`sshpass -p ${password} ssh -o StrictHostKeyChecking=no root@10.0.0.1 whoami`),
    sshdLines: async () => String(await srv.executeCommand('sudo cat /var/log/auth.log')).split('\n')
      .filter((line) => / sshd\[\d+\]: /.test(line)).map((line) => line.replace(/^.* sshd\[\d+\]: /, '')),
  };
}

const PAM_FAILURE = 'pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=10.0.0.2  user=root';
const FAILED_FOR_ROOT = /^Failed password for root from 10\.0\.0\.2 port \d+ ssh2$/;

function pamBeforeFailed(lines: string[]): [number, number] {
  return [lines.indexOf(PAM_FAILURE), lines.findIndex((line) => FAILED_FOR_ROOT.test(line))];
}

describe('a root refused by PermitRootLogin still goes through PAM with a fake password', () => {
  it('WITNESS: with PermitRootLogin yes, root logs in with its password', async () => {
    const { login } = await lab('yes');
    expect(String(await login('toor')).split('\n')).toContain('root');
  });

  it('NON-REGRESSION: with PermitRootLogin yes, a wrong password leaves the pam_unix line', async () => {
    const { login, sshdLines } = await lab('yes');
    await login('123456');
    const [pam, failed] = pamBeforeFailed(await sshdLines());
    expect(pam).toBeGreaterThanOrEqual(0);
    expect(failed).toBeGreaterThan(pam);
  });

  it('prohibit-password: a wrong password leaves pam_unix user=root before "Failed password for root"', async () => {
    const { login, sshdLines } = await lab();
    await login('123456');
    const [pam, failed] = pamBeforeFailed(await sshdLines());
    expect(pam).toBeGreaterThanOrEqual(0);
    expect(failed).toBeGreaterThan(pam);
  });

  it('prohibit-password: even the right password fails in PAM, and root stays out', async () => {
    const { login, sshdLines } = await lab();
    expect(String(await login('toor')).split('\n')).not.toContain('root');
    const [pam, failed] = pamBeforeFailed(await sshdLines());
    expect(pam).toBeGreaterThanOrEqual(0);
    expect(failed).toBeGreaterThan(pam);
  });
});
