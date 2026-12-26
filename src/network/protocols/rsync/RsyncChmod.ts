import { applyMode, compileMode } from '@/network/devices/linux/ChmodMode';
import { RERR, RsyncExit } from './RsyncErrors';

export function parseChmod(text: string, permissions: number, isDirectory: boolean, umask: number): number {
  return text.split(',').reduce((mode, clause) => {
    const scoped = /^([DF])(.*)$/.exec(clause);
    const change = compileMode(scoped?.[2] ?? clause);
    if (change === null) throw new RsyncExit(RERR.SYNTAX, 'main.c(1795)', [`rsync: Invalid argument passed to --chmod (${text})`]);
    return scoped !== null && (scoped[1] === 'D') !== isDirectory ? mode : applyMode(change, mode, isDirectory, umask);
  }, permissions);
}
