import { whenReady } from '@/events/Eventual';
import type { LinuxCommandExecutor } from '../../../LinuxCommandExecutor';
import type { OperationResult } from '../../../LinuxServiceManager';
import type { LinuxService } from '../../../service/LinuxService';
import { MANAGE_UNITS, RELOAD_DAEMON, SET_ENVIRONMENT } from '../../../polkit/PolkitPolicies';
import { busError, FAILED, invalidArgument, polkitRefusal, type BusError } from '../../BusError';
import { fullUnitName, unitName } from '../../DependencyGraph';
import type { PropertyDeclaration } from '../../properties/PropertyTables';
import { managerPropertyValue } from '../../properties/ManagerProperties';
import { commandFlags, commandRunsOf, unitPropertyValue, type UnitFacts } from '../../properties/UnitProperties';
import type { PropertyValue } from '../../properties/PropertyPrinter';
import { unitNameIsValid } from '../../UnitName';
import type { BusAnswer, BusCaller, BusInterface, BusMethod, BusService } from '../BusObject';
import { busLabel, busLabelText } from '../BusLabel';
import type { BusValue } from '../BusValue';
import type { BusVtable } from '../BusVtable';
import { SYSTEMD1_MANAGER, SYSTEMD1_SERVICE, SYSTEMD1_SOCKET, SYSTEMD1_TIMER, SYSTEMD1_UNIT } from '../SystemdVtables';

const ROOT = '/org/freedesktop/systemd1';
const UNITS = `${ROOT}/unit/`;
const NO_SUCH_UNIT = 'org.freedesktop.systemd1.NoSuchUnit';
const JOB_MODES = ['fail', 'replace', 'replace-irreversibly', 'isolate', 'flush', 'ignore-dependencies', 'ignore-requirements', 'triggering'];
const UNIT_MANAGER = 'org.freedesktop.systemd1.Manager';
const TYPE_INTERFACES: Readonly<Record<string, readonly [name: string, vtable: BusVtable]>> = {
  service: ['org.freedesktop.systemd1.Service', SYSTEMD1_SERVICE], socket: ['org.freedesktop.systemd1.Socket', SYSTEMD1_SOCKET],
  timer: ['org.freedesktop.systemd1.Timer', SYSTEMD1_TIMER], target: ['org.freedesktop.systemd1.Target', []],
};

type JobVerb = 'start' | 'stop' | 'restart' | 'reload';

const bytesOf = (hexadecimal: string): number[] => (hexadecimal.match(/../g) ?? []).map((byte) => parseInt(byte, 16));

function commandValues(facts: UnitFacts, name: string): BusValue[] {
  const monotonic = (usec: number): number => (usec === 0 ? 0 : Math.max(0, usec - facts.bootUsec));
  return commandRunsOf(facts, name).map(({ command, run }) => [
    command.path, [...command.argv], name.endsWith('Ex') ? commandFlags(command).split(' ').filter(Boolean) : command.ignoreFailure,
    run.startUsec, monotonic(run.startUsec), run.exitUsec, monotonic(run.exitUsec), run.pid, run.code, run.status,
  ]);
}

function typed({ signature }: PropertyDeclaration, value: PropertyValue): BusValue | undefined {
  const text = typeof value === 'object' && 'text' in value ? value.text : value;
  if (signature === 'ay') return typeof text === 'string' ? bytesOf(text) : undefined;
  if (signature === 's' || signature === 'o') return typeof text === 'string' ? text : undefined;
  if (signature === 'b') return typeof text === 'boolean' ? text : undefined;
  if (signature === 'as') return Array.isArray(text) ? [...text as readonly string[]] : undefined;
  return signature.length === 1 && typeof text === 'number' ? text : undefined;
}

function unitProperty(facts: UnitFacts, vtable: BusVtable, name: string): BusValue | undefined {
  const declared = vtable.find((member) => member.kind === 'property' && member.name === name);
  if (declared === undefined) return undefined;
  if (name === 'Job') return [0, '/'];
  if (/^Exec(Condition|Start|StartPre|StartPost|Reload|Stop|StopPost)(Ex)?$/.test(name) && declared.signature.startsWith('a(')) return commandValues(facts, name);
  if (name === 'LoadError') return facts.loadState === 'not-found' ? [NO_SUCH_UNIT, `Unit ${facts.id} not found.`] : ['', ''];
  if (declared.signature.startsWith('a') && declared.signature !== 'as' && declared.signature !== 'ay') return facts.settings.has(name) ? undefined : [];
  return typed(declared, unitPropertyValue(declared, facts));
}

export class ManagerBusService implements BusService {
  readonly name = 'org.freedesktop.systemd1';

  constructor(private readonly executor: LinuxCommandExecutor, private readonly patient: boolean) {}

  private get units() {
    return this.executor.serviceMgr;
  }

  paths(): readonly string[] {
    return [ROOT, `${ROOT}/job`, ...this.units.list().map(({ name }) => this.pathOf(name))];
  }

  interfacesAt(path: string): readonly BusInterface[] | null {
    if (path === ROOT) return [this.managerInterface()];
    if (path === `${ROOT}/job`) return [];
    if (!path.startsWith(UNITS)) return null;
    const id = busLabelText(path.slice(UNITS.length));
    return unitNameIsValid(id) ? this.unitInterfaces(id) : null;
  }

  private pathOf(name: string): string {
    return `${UNITS}${busLabel(fullUnitName(name))}`;
  }

  private authorize(action: string, caller: BusCaller): BusError | null {
    return polkitRefusal(this.executor.askPolkit(action, caller.interactive));
  }

  private jobPath(): string {
    return `${ROOT}/job/${Math.max(1, this.units.jobCounts().installed)}`;
  }

  private job(verb: JobVerb, id: string, mode: string, caller: BusCaller): ReturnType<BusMethod> {
    if (!JOB_MODES.includes(mode)) return invalidArgument(`Job mode ${mode} invalid`);
    if (!unitNameIsValid(id)) return invalidArgument(`Unit name ${id} is not valid.`);
    const refusal = this.authorize(MANAGE_UNITS, caller);
    if (refusal !== null) return refusal;
    if (this.units.status(unitName(id)) === null) return busError(NO_SUCH_UNIT, `Unit ${id} not found.`);
    if (this.executor.rehearsesPolkit) return ['/'];
    const queued = ({ error, verbatim }: OperationResult): BusAnswer => (error !== undefined && verbatim !== true ? busError(FAILED, error) : [this.jobPath()]);
    return this.patient ? whenReady(this.units.patiently(verb, unitName(id)), queued) : queued(this.units[verb](unitName(id)));
  }

  private known(id: string, answer: (unit: LinuxService) => BusAnswer): BusAnswer {
    const unit = unitNameIsValid(id) ? this.units.status(unitName(id)) : null;
    return unit === null ? busError(NO_SUCH_UNIT, `Unit ${id} not loaded.`) : answer(unit);
  }

  private managerInterface(): BusInterface {
    const { units, executor } = this;
    const facts = units.inspector().managerFacts();
    const onUnit = (verb: JobVerb): BusMethod => ([id, mode], caller) => this.job(verb, id as string, mode as string, caller);
    const environment = (change: (words: readonly string[]) => boolean): BusMethod => ([words], caller) => {
      const refusal = this.authorize(SET_ENVIRONMENT, caller);
      if (refusal !== null) return refusal;
      return executor.rehearsesPolkit || change(words as string[]) ? [] : invalidArgument('Invalid environment assignments');
    };
    return {
      name: UNIT_MANAGER, vtable: SYSTEMD1_MANAGER,
      read: (name) => {
        const declared = SYSTEMD1_MANAGER.find((member) => member.kind === 'property' && member.name === name);
        return declared === undefined ? undefined : typed(declared, managerPropertyValue(declared, facts));
      },
      methods: {
        GetUnit: ([id]) => this.known(id as string, ({ name }) => [this.pathOf(name)]),
        LoadUnit: ([id]) => (unitNameIsValid(id as string) ? [this.pathOf(id as string)] : invalidArgument(`Unit name ${id} is not valid.`)),
        GetUnitByPID: ([pid]) => {
          const unit = executor.processMgr.get(pid as number)?.serviceName;
          return unit === undefined || unit === '' ? busError('org.freedesktop.systemd1.NoUnitForPID', `PID ${pid} does not belong to any loaded unit.`) : [this.pathOf(unit)];
        },
        StartUnit: onUnit('start'), StopUnit: onUnit('stop'), RestartUnit: onUnit('restart'), ReloadUnit: onUnit('reload'),
        ListUnits: () => [units.list().map((unit) => {
          const { loadState, id } = units.inspector().facts(unit.name, 'pretty');
          return [id, unit.description, loadState, unit.state, unit.subState(), '', this.pathOf(unit.name), 0, '', '/'];
        })],
        ListUnitFiles: () => [units.unitFilesOnDisk().map(({ id, state }) => [units.unitPath(unitName(id)) ?? id, state])],
        GetUnitFileState: ([id]) => {
          const state = units.unitFileState(id as string);
          return state === null ? busError('org.freedesktop.DBus.Error.FileNotFound', 'No such file or directory') : [state];
        },
        GetDefaultTarget: () => [units.defaultTarget()],
        ResetFailedUnit: ([id], caller) => {
          const refusal = this.authorize(MANAGE_UNITS, caller);
          return refusal ?? this.known(id as string, ({ name }) => { if (!executor.rehearsesPolkit) units.resetFailed(name); return []; });
        },
        ResetFailed: (_, caller) => {
          const refusal = this.authorize(MANAGE_UNITS, caller);
          if (refusal === null && !executor.rehearsesPolkit) units.resetFailed();
          return refusal ?? [];
        },
        Reload: (_, caller) => {
          const refusal = this.authorize(RELOAD_DAEMON, caller);
          if (refusal === null && !executor.rehearsesPolkit) units.daemonReload();
          return refusal ?? [];
        },
        SetEnvironment: environment((words) => units.environment.set(words)),
        UnsetEnvironment: environment((words) => units.environment.unset(words)),
      },
    };
  }

  private unitInterfaces(id: string): readonly BusInterface[] {
    const facts = this.units.inspector().facts(unitName(id), 'pretty');
    const [name, vtable] = TYPE_INTERFACES[facts.type] ?? TYPE_INTERFACES.service;
    const onThis = (verb: JobVerb): BusMethod => ([mode], caller) => this.job(verb, facts.id, mode as string, caller);
    return [
      {
        name: 'org.freedesktop.systemd1.Unit', vtable: SYSTEMD1_UNIT, read: (property) => unitProperty(facts, SYSTEMD1_UNIT, property),
        methods: {
          Start: onThis('start'), Stop: onThis('stop'), Restart: onThis('restart'), Reload: onThis('reload'),
          ResetFailed: (_, caller) => {
            const refusal = this.authorize(MANAGE_UNITS, caller);
            if (refusal === null && !this.executor.rehearsesPolkit) this.units.resetFailed(unitName(id));
            return refusal ?? [];
          },
        },
      },
      { name, vtable, read: (property) => unitProperty(facts, vtable, property), methods: {} },
    ];
  }
}
