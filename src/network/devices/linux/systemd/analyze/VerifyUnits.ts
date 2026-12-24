import { strerror } from '@/network/core/Errno';
import type { VerifiedUnit } from '../../LinuxServiceManager';
import { unitNameIsValid } from '../UnitName';
import type { ExecPhase } from '../ServiceSettings';
import type { AnalyzeOutcome } from './AnalyzeListings';

export interface VerificationHost {
  load(id: string, directories: readonly string[]): VerifiedUnit;
  triggeredBy(unit: VerifiedUnit): string | null;
  absolute(path: string): string;
  executable(path: string): { readonly path: string } | { readonly error: string };
  hasManualPage(name: string): boolean;
}

const PHASES: readonly ExecPhase[] = ['condition', 'startPre', 'start', 'startPost', 'reload', 'stop', 'stopPost'];
const MANUAL_PAGE_MISSING = 16;
const TEST_INSTANCE = 'i';
const MANUAL = 'man:';
const LOAD_REFUSALS: Readonly<Record<Exclude<VerifiedUnit['state'], 'loaded'>, string>> = {
  'not-found': 'not found.', masked: 'is masked.', 'bad-setting': 'has a bad unit file setting.',
};

function loadRefusal({ id, state }: VerifiedUnit): string | null {
  return state === 'loaded' ? null : `Unit ${id} ${LOAD_REFUSALS[state]}`;
}

const manualPageName = (page: string): string => page.replace(/\([^()]*\)$/, '');

class Verification {
  private readonly loaded = new Map<string, VerifiedUnit>();
  private failed = false;
  private readonly lines: string[] = [];

  constructor(private readonly host: VerificationHost, private readonly directories: readonly string[], private readonly checksManual: boolean) {}

  run(files: readonly string[]): AnalyzeOutcome {
    const units: VerifiedUnit[] = [];
    for (const file of files) {
      const id = this.unitIdOf(file);
      if (id === null) {
        this.refuse(`Failed to prepare filename ${file}: ${strerror('EINVAL')}`);
        continue;
      }
      const unit = this.load(id);
      const refusal = loadRefusal(unit);
      if (refusal === null) units.push(unit);
      else this.refuse(refusal);
    }
    for (const unit of units) this.verify(unit);
    return { output: '', exitCode: this.failed ? 1 : 0, ...(this.lines.length === 0 ? {} : { stderr: this.lines.join('\n') }) };
  }

  private refuse(line: string): void {
    this.failed = true;
    this.lines.push(line);
  }

  private unitIdOf(file: string): string | null {
    const name = this.host.absolute(file).replace(/^.*\//, '');
    if (!unitNameIsValid(name)) return null;
    return unitNameIsValid(name, { template: true }) ? name.replace('@.', `@${TEST_INSTANCE}.`) : name;
  }

  private load(id: string): VerifiedUnit {
    const known = this.loaded.get(id);
    if (known !== undefined) return known;
    const loaded = this.host.load(id, this.directories);
    this.loaded.set(id, loaded);
    this.lines.push(...loaded.messages);
    const { unit } = loaded;
    if (unit === null) return loaded;
    const triggered = this.host.triggeredBy(loaded);
    for (const other of [unit.requires, unit.bindsTo, unit.wants, unit.partOf, unit.conflicts, unit.before, unit.after, triggered ?? []].flat()) this.load(other);
    return loaded;
  }

  private startRefusal(unit: VerifiedUnit, pulled = new Set<string>()): string | null {
    const refusal = loadRefusal(unit);
    if (refusal !== null || unit.unit === null || pulled.has(unit.id)) return refusal;
    pulled.add(unit.id);
    for (const id of [...unit.unit.requires, ...unit.unit.bindsTo]) {
      const missing = this.startRefusal(this.load(id), pulled);
      if (missing !== null) return missing;
    }
    for (const id of unit.unit.wants) {
      const wanted = this.load(id);
      const ignored = this.startRefusal(wanted, pulled);
      if (ignored !== null && wanted.state === 'bad-setting') this.lines.push(`${wanted.id}: Cannot add dependency job, ignoring: ${ignored}`);
    }
    return null;
  }

  private verify(verified: VerifiedUnit): void {
    const { id, unit } = verified;
    const refusal = this.startRefusal(verified);
    if (refusal !== null) this.refuse(`${id}: Failed to create ${id}/start: ${refusal}`);
    if (unit === null) return;
    const service = id.endsWith('.socket') ? this.host.triggeredBy(verified) : null;
    if (service !== null && this.load(service).state !== 'loaded') this.refuse(`${id}: service ${service} not loaded, socket cannot be started.`);
    for (const phase of PHASES) {
      const command = unit.settings?.commands[phase][0];
      if (command === undefined || command.ignoreFailure) continue;
      const found = this.host.executable(command.path);
      if ('error' in found) this.refuse(`${id}: Command ${command.path} is not executable: ${found.error}`);
    }
    if (!this.checksManual) return;
    for (const page of unit.documentation.filter((entry) => entry.startsWith(MANUAL)).map((entry) => entry.slice(MANUAL.length))) {
      if (!this.host.hasManualPage(manualPageName(page))) this.refuse(`${id}: Command 'man ${page}' failed with code ${MANUAL_PAGE_MISSING}`);
    }
  }
}

export function verifyUnits(files: readonly string[], host: VerificationHost, checksManual: boolean): AnalyzeOutcome {
  const directories = [...new Set(files.map((file) => host.absolute(file).replace(/\/[^/]*$/, '') || '/'))];
  return new Verification(host, directories, checksManual).run(files);
}
