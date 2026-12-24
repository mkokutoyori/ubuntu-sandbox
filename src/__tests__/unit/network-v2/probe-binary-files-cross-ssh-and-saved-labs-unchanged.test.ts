/*
 * Probe — bytes that are not text survive a trip through ssh and through an exported lab, and a remote command keeps its two
 * output streams apart.
 *
 * Measured first (PC1 and SRV on one cable): `cat archive.tgz | ssh alice@srv 'cat > recu.tgz'` wrote a file with another
 * sha256, because the channel re-encoded the text of the pipe as UTF-8; `ssh srv 'cat f' > g` came back with one newline too
 * many; `ssh srv 'echo un; echo deux >&2' > sortie` put `deux` in the local file; a lab holding a compressed archive grew
 * several times over once exported.
 *
 * Authority: RFC 4254 section 5.2 (channel data is a byte string, SSH_EXTENDED_DATA_STDERR carries the standard error) and
 * sshd(8), which runs the command with the login shell and `-c`, hence bash's `bash: line 1:`.
 *
 * Discrimination (the probe run on commit 1a619634e): 5 of the 6 cases fall. The one that passes either way is the WITNESS:
 * text with accents crossed the same pipe intact, so the lab, the login and the redirection are sound.
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import type { Equipment } from '@/network';
import { exportTopology, importTopology } from '@/store/topologySerializer';

async function lab() {
  const pc = new LinuxPC('linux-pc', 'PC1', 0, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 0, 0);
  pc.powerOn();
  srv.powerOn();
  const mask = new SubnetMask('255.255.255.0');
  new Cable('c').connect(pc.getPorts()[0], srv.getPorts()[0]);
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  srv.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  await srv.executeCommand(`sh -c 'useradd -m -s /bin/bash alice; echo "alice:secret" | chpasswd'`);
  await pc.executeCommand('tar czf archive.tgz /etc/services /etc/ssh/ssh_config /etc/passwd');
  return { pc, srv, digest: (await pc.executeCommand('sha256sum archive.tgz')).split(' ')[0] };
}

const SSH = 'sshpass -p secret ssh -o StrictHostKeyChecking=accept-new alice@10.0.0.2';

describe('bytes that are not text', () => {
  it('reach the standard input of a remote command unchanged', async () => {
    const { pc, srv, digest } = await lab();
    await pc.executeCommand(`cat archive.tgz | ${SSH} 'cat > recu.tgz'`);
    expect(await srv.executeCommand('sha256sum /home/alice/recu.tgz')).toMatch(new RegExp(`^${digest} `));
  });

  it('come back from its standard output unchanged', async () => {
    const { pc, digest } = await lab();
    await pc.executeCommand(`sshpass -p secret scp -q -o StrictHostKeyChecking=accept-new archive.tgz alice@10.0.0.2:envoi.tgz`);
    await pc.executeCommand(`${SSH} 'cat envoi.tgz' > retour.tgz`);
    expect(await pc.executeCommand('sha256sum retour.tgz')).toMatch(new RegExp(`^${digest} `));
  });

  it('survive an exported topology, which writes them without growing them', async () => {
    const srv = new LinuxServer('linux-server', 'SRV', 0, 0);
    srv.powerOn();
    await srv.executeCommand('head -c 150000 /dev/urandom > /root/hasard; head -c 100000 /dev/zero > /root/zeros; cat /root/hasard /root/zeros /root/hasard > /root/melange');
    const before = await srv.executeCommand('sha256sum /root/hasard /root/melange');
    for (const options of [{}, { moment: 'frozen' }] as const) {
      const text = JSON.stringify(exportTopology('essai', new Map<string, Equipment>([[srv.id, srv]]), [], options));
      expect(text.length).toBeLessThan(1_200_000);
      const { deviceInstances } = await importTopology(JSON.parse(text));
      const [copy] = [...deviceInstances.values()] as LinuxServer[];
      expect(await copy.executeCommand('sha256sum /root/hasard /root/melange')).toBe(before);
    }
  });

  it('text with accents is unchanged as well', async () => {
    const { pc, srv } = await lab();
    await pc.executeCommand(`echo 'été, Ωmega, 🐈' | ${SSH} 'cat > note'`);
    expect(await srv.executeCommand('cat /home/alice/note')).toBe('été, Ωmega, 🐈');
  });

  it('a remote command keeps its two streams apart, in the order they were written', async () => {
    const { pc } = await lab();
    await pc.executeCommand(`${SSH} 'echo un; echo deux >&2; printf trois' > sortie 2> erreurs`);
    expect(await pc.executeCommand('od -An -c sortie')).toMatch(/u\s+n\s+\\n\s+t\s+r\s+o\s+i\s+s$/);
    expect((await pc.executeCommand('grep -v Warning erreurs')).trim()).toBe('deux');
    expect(await pc.executeCommand(`${SSH} 'echo un; echo deux >&2; echo trois' 2>&1`)).toBe('un\ndeux\ntrois');
  });

  it('a command the remote shell does not know is refused as bash -c refuses it', async () => {
    const { pc } = await lab();
    expect(await pc.executeCommand(`${SSH} nimporte 2>&1; echo $?`)).toMatch(/bash: line 1: nimporte: command not found\n127$/);
  });
});
