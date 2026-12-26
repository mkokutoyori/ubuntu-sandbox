/*
 * Mesure : une ligne « 0 7 * * * » partait a 07:00:58, a la phase ou la machine avait demarre, et le courriel de cron
 * signait « Cron <root@Server1> » d'une machine renommee, le nom etant lu une fois au demarrage du demon. Debian cron
 * (cron.c) dort jusqu'a une seconde apres le debut de la minute suivante et do_command.c appelle gethostname() a chaque courriel.
 * Les 2 cas tombent sur l'arbre parent.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { LinuxServer } from '@/network/devices/LinuxServer';

let clock: VirtualTimeScheduler;
beforeEach(() => { clock = new VirtualTimeScheduler(); __setDefaultScheduler(clock); });

describe('cron keeps the minute and the name of the machine', () => {
  it('starts a job one second into the minute', async () => {
    const server = new LinuxServer('linux-server', 's');
    clock.advance(37_000);
    await server.executeCommand("echo '* * * * * root date +\\%S >> /tmp/seconds' > /etc/cron.d/seconds");
    for (let minute = 0; minute < 3; minute++) clock.advance(60_000);
    expect((await server.executeCommand('cat /tmp/seconds')).trim().split('\n')).toEqual(['01', '01', '01']);
  });

  it('signs its mail with the current host name', async () => {
    const server = new LinuxServer('linux-server', 's');
    await server.executeCommand('hostnamectl set-hostname tilleul; systemctl start postfix');
    await server.executeCommand("echo '* * * * * root echo bonjour' > /etc/cron.d/hello");
    for (let minute = 0; minute < 2; minute++) clock.advance(60_000);
    expect(await server.executeCommand('grep ^Subject: /var/mail/root | uniq')).toBe('Subject: Cron <root@tilleul> echo bonjour');
  });
});
