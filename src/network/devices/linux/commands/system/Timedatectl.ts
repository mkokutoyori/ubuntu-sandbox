/**
 * PRD-NTP-Tutoriel.md §4 / lot N3 — `timedatectl`.
 *
 * Sur une machine sans AUCUN demon de temps, la commande affirmait :
 *
 *     System clock synchronized: yes
 *                   NTP service: active
 *
 * Deux faits que rien ne soutenait. Elle ecrivait aussi le decalage
 * `(UTC, +0000)` EN DUR quel que soit le fuseau, et
 * `set-timezone Africa/Douala` etait accepte sans rien changer :
 * `list-timezones` ne rendait rien, `/etc/localtime` n'existait pas.
 *
 * Les deux affirmations sont desormais LUES : la synchronisation vient
 * de l'agent NTP, le service de l'unite `chrony`.
 */
import type { LinuxCommand } from '../LinuxCommand';
import { parseTimestamp, systemdClock } from '../../systemd/SystemdTime';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import {
  trouverTimezone, listerTimezones, formatOffset, abreviationA, decalageA,
} from '../../time/TimezoneDatabase';

const JOURS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function estampille(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${JOURS[d.getUTCDay()]} ${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-`
    + `${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

/** Le rapport de statut, monte sur ce que la machine sait vraiment. */
function statut(ctx: LinuxCommandContext): string {
  const nomZone = ctx.executor.identity.timezone;
  const maintenant = ctx.executor.simulatedDate().getTime();
  const offsetMin = decalageA(nomZone, maintenant);
  const abbr = abreviationA(nomZone, maintenant);
  const utc = new Date(maintenant);
  const local = new Date(maintenant + offsetMin * 60_000);
  const agent = ctx.executor.ntpAgent?.();
  const chrony = ctx.executor.chronyService;
  // `NTP service` est l'etat du DEMON, `System clock synchronized` celui
  // de l'horloge : les deux peuvent differer, et c'est precisement le
  // cas qu'un depannage cherche (service actif, horloge non synchrone).
  const serviceActif = chrony?.isRunning() ?? false;
  const synchro = serviceActif && (agent?.isSynced() ?? false);
  return [
    `               Local time: ${estampille(local)} ${abbr}`,
    `           Universal time: ${estampille(utc)} UTC`,
    `                 RTC time: ${estampille(utc)}`,
    `                Time zone: ${nomZone} (${abbr}, ${formatOffset(offsetMin)})`,
    `System clock synchronized: ${synchro ? 'yes' : 'no'}`,
    `              NTP service: ${serviceActif ? 'active' : 'inactive'}`,
    `          RTC in local TZ: no`,
  ].join('\n');
}

export const timedatectlCommand: LinuxCommand = {
  name: 'timedatectl',
  needsNetworkContext: true,
  binaryPath: '/usr/bin/timedatectl',
  usage: 'timedatectl [status|show|list-timezones|set-time TIME|set-timezone ZONE|set-ntp BOOL]',
  run: (ctx, argv) => reply(ctx, argv).output,
  runWithStatus: async (ctx, argv) => reply(ctx, argv),
  runWithStatusSync: (ctx, argv) => reply(ctx, argv),
};

function reply(ctx: LinuxCommandContext, argv: string[]): { output: string; exitCode: number } {
  const answer = answerTo(ctx, argv);
  return typeof answer === 'string' ? { output: answer, exitCode: 0 } : { output: answer.failure, exitCode: 1 };
}

function answerTo(ctx: LinuxCommandContext, argv: string[]): string | { readonly failure: string } {
  const refusal = ctx.executor.polkitRefusal('timedatectl', argv);
  if (refusal !== null) return { failure: refusal };
  const sous = (argv[0] ?? 'status').toLowerCase();
  switch (sous) {
    case 'status': return statut(ctx);
    case 'list-timezones': return listerTimezones().join('\n');
    case 'set-timezone': {
      const demande = argv[1];
      if (!demande) return { failure: 'Too few arguments.' };
      const zone = trouverTimezone(demande);
      // Un nom inconnu est REFUSE : il l'etait deja par le vrai
      // `timedatectl`, et l'accepter revenait a laisser croire que le
      // fuseau avait change.
      if (!zone) return { failure: `Failed to set time zone: Invalid or not installed time zone '${demande}'` };
      ctx.executor.identity.setTimezone(zone.nom);
      ctx.executor.serviceMgr.rearmTimers();
      // Les deux fichiers que systemd ecrit vraiment : sans eux,
      // `cat /etc/timezone` contredirait `timedatectl` sur la meme
      // machine.
      ctx.executor.vfs.writeFile('/etc/timezone', `${zone.nom}\n`, 0, 0, 0o022);
      ctx.executor.vfs.writeFile('/etc/localtime',
        `TZif2 ${zone.nom} ${formatOffset(decalageA(zone.nom, ctx.executor.simulatedDate().getTime()))}\n`,
        0, 0, 0o022);
      return '';
    }
    case 'set-time': {
      if (argv[1] === undefined) return { failure: 'Too few arguments.' };
      const nowMs = ctx.executor.simulatedDate().getTime();
      const wanted = parseTimestamp(argv[1], nowMs * 1000, systemdClock(ctx.executor.identity.timezone));
      if (wanted === null) return { failure: `Failed to parse time specification '${argv[1]}': Invalid argument` };
      if (ctx.executor.chronyService?.isRunning() === true) return { failure: 'Failed to set time: Automatic time synchronization is enabled' };
      ctx.executor.setSystemTime(Math.floor(wanted / 1000));
      return '';
    }
    case 'set-ntp': {
      if (argv[1] === undefined) return { failure: 'Too few arguments.' };
      const on = /^(1|y|yes|t|true|on)$/i.test(argv[1]);
      if (!on && !/^(0|n|no|f|false|off)$/i.test(argv[1])) return { failure: `Failed to parse NTP setting '${argv[1]}': Invalid argument` };
      const r = on
        ? ctx.executor.serviceMgr.start('chrony')
        : ctx.executor.serviceMgr.stop('chrony');
      return r.ok ? '' : { failure: `Failed to set ntp: ${r.error ?? ''}` };
    }
    case 'show': {
      const nomZone = ctx.executor.identity.timezone;
      const agent = ctx.executor.ntpAgent?.();
      const actif = ctx.executor.chronyService?.isRunning() ?? false;
      return [
        `Timezone=${nomZone}`,
        `LocalRTC=no`,
        `CanNTP=yes`,
        `NTP=${actif ? 'yes' : 'no'}`,
        `NTPSynchronized=${actif && (agent?.isSynced() ?? false) ? 'yes' : 'no'}`,
        `TimeUSec=${ctx.executor.simulatedDate().getTime() * 1000}`,
        `TimezoneOffset=${decalageA(nomZone, ctx.executor.simulatedDate().getTime())}`,
      ].join('\n');
    }
    default:
      return { failure: `Unknown command verb ${sous}.` };
  }
}
