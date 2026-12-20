/**
 * `pmap` — la carte mémoire d'un processus.
 *
 * `OSProcess` porte `vsize` et `rss` pour de vrai, et `ps`/`top` les
 * affichent déjà ; le total de `pmap` en découle donc directement et ne
 * peut pas contredire ce que `ps -o vsz` annonce pour le même PID — c'est
 * la propriété qui compte, et c'est ce que le test vérifie.
 *
 * Ce qui est honnête de dire : le **découpage** en segments n'a pas de
 * source : aucun chargeur ELF, aucune allocation réelle. Les lignes rendues sont donc la
 * disposition qu'a *tout* processus ELF sous Linux — texte, rodata,
 * données, tas, pile, vdso — dimensionnée pour totaliser exactement le
 * `vsize` du processus. Ce n'est pas une mesure, c'est une décomposition
 * cohérente d'une mesure : le total est vrai, la répartition est une
 * illustration. En inventer une qui ne totalise PAS le vsize aurait été
 * la vraie faute.
 *
 * Les trois faits que `pmap` donne et qui sont, eux, entièrement réels :
 * le PID existe ou non (sortie 42 s'il n'existe pas, relevée sur le vrai
 * binaire), la ligne d'en-tête porte la ligne de commande complète, et le
 * total correspond au processus.
 */

import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { addressRegions, chooseAddressLayout } from '../../process/AddressSpace';

function hex12(n: number): string {
  return n.toString(16).padStart(12, '0');
}

export function runPmap(ctx: LinuxCommandContext, args: string[]): { output: string; exitCode: number } {
  const extended = args.includes('-x') || args.includes('--extended');
  const pids = args.filter((a) => !a.startsWith('-'));
  if (pids.length === 0) {
    return { output: 'Usage:\n pmap [options] PID [PID ...]', exitCode: 1 };
  }

  const out: string[] = [];
  let failed = false;
  for (const raw of pids) {
    const pid = parseInt(raw, 10);
    const proc = Number.isNaN(pid) ? undefined : ctx.executor.processMgr.get(pid);
    if (!proc) { failed = true; continue; }

    out.push(`${pid}:   ${proc.command}`);
    if (extended) out.push('Address           Kbytes     RSS   Dirty Mode  Mapping');

    const totalKib = proc.vsize ?? 0;
    const rssKib = proc.rss ?? 0;
    const exe = (proc.exe ?? proc.comm ?? 'a.out').split('/').pop() ?? 'a.out';
    for (const region of addressRegions(totalKib, proc.addressLayout ?? chooseAddressLayout(2))) {
      const mode = `${region.mode}--`;
      const mapping = region.kind === 'exe' ? exe
        : region.kind === 'lib' ? 'libc.so.6'
          : region.kind === 'stack' ? '  [ stack ]' : '  [ anon ]';
      if (extended) {
        const rss = Math.round(rssKib * region.share);
        out.push(`${hex12(region.start)} ${padToWidth(String(region.kib), 7, 'right')} ${padToWidth(String(rss), 7, 'right')} `
          + `${padToWidth(String(mode.includes('w') ? rss : 0), 7, 'right')} ${mode} ${mapping}`);
      } else {
        out.push(`${hex12(region.start)} ${padToWidth(String(region.kib), 6, 'right')}K ${mode} ${mapping}`);
      }
    }

    out.push(extended
      ? `----------------  ------  ------  ------\ntotal kB         ${padToWidth(String(totalKib), 7, 'right')} ${padToWidth(String(rssKib), 7, 'right')}       0`
      : ` total ${padToWidth(String(totalKib), 16, 'right')}K`);
  }

  // Sortie 42 quand aucun PID n'a pu être lu — relevée sur le vrai binaire.
  return { output: out.join('\n'), exitCode: failed && out.length === 0 ? 42 : 0 };
}

export const pmapCommand: LinuxCommand = {
  name: 'pmap',
  needsNetworkContext: true,
  usage: 'pmap [-x] PID [PID ...]',
  manSection: 1,
  help: 'Report memory map of a process.',
  options: [
    { flag: '-x', aliases: ['--extended'], dest: 'extended', description: 'Show the extended format' },
  ],
  run(ctx, args) { return runPmap(ctx, args).output; },
  runWithStatusSync(ctx, args) { return runPmap(ctx, args); },
};
