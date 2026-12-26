import { fullUnitName } from './DependencyGraph';

export const SYSV_INSTALL_PATH = '/lib/systemd/systemd-sysv-install';
const SYNCHRONIZED_VERBS: ReadonlySet<string> = new Set(['enable', 'disable', 'is-enabled']);
const TRUE_WORDS: ReadonlySet<string> = new Set(['1', 'yes', 'y', 'true', 't', 'on']);

export interface SysvHost {
  hasNativeUnit(id: string): boolean;
  hasInitScript(name: string): boolean;
  execute(argv: readonly string[]): { readonly output: string; readonly status: number };
}

export interface SysvSynchronization {
  readonly stdout: readonly string[];
  readonly stderr: readonly string[];
  readonly nativeUnits: readonly string[];
  readonly enabled: boolean;
  readonly failed: boolean;
}

export function isSynchronizedVerb(verb: string, environment: Readonly<Record<string, string>>): boolean {
  return SYNCHRONIZED_VERBS.has(verb) && !TRUE_WORDS.has((environment.SYSTEMCTL_SKIP_SYSV ?? '').toLowerCase());
}

export function synchronizeSysvScripts(verb: string, units: readonly string[], quiet: boolean, host: SysvHost): SysvSynchronization {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const nativeUnits: string[] = [];
  let enabled = false;
  for (const unit of units) {
    const id = fullUnitName(unit);
    const name = id.replace(/\.service$/, '');
    if (!id.endsWith('.service') || id.startsWith('/') || !host.hasInitScript(name)) { nativeUnits.push(unit); continue; }
    const native = host.hasNativeUnit(id);
    if (native) nativeUnits.push(unit);
    if (native && verb === 'is-enabled') continue;
    const argv = [SYSV_INSTALL_PATH, verb, name];
    if (!quiet) {
      stderr.push(native
        ? `Synchronizing state of ${id} with SysV service script with ${SYSV_INSTALL_PATH}.`
        : `${id} is not a native service, redirecting to systemd-sysv-install.`, `Executing: ${argv.join(' ')}`);
    }
    const run = host.execute(argv);
    if (run.output !== '') stderr.push(run.output.replace(/\n$/, ''));
    if (verb === 'is-enabled') {
      enabled ||= run.status === 0;
      if (!quiet) stdout.push(run.status === 0 ? 'enabled' : 'disabled');
    } else if (run.status !== 0) {
      return { stdout, stderr, nativeUnits, enabled, failed: true };
    }
  }
  return { stdout, stderr, nativeUnits, enabled, failed: false };
}
