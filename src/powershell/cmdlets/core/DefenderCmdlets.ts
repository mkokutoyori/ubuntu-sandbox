import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { PSProviders } from '@/powershell/providers/PSProviders';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import { ZonedDate } from '@/network/core/time/ZonedDate';
import { DETECTION_SOURCE, type MalwareDetection, type ScanKind } from '@/network/devices/windows/defender/DefenderEngine';
import { KNOWN_THREATS } from '@/network/devices/windows/defender/DefenderCatalog';
import {
  choiceNames, DEFENDER_SETTINGS, defenderSetting, minutesAsTime, parseDefenderValue, type DefenderSetting, type DefenderValue,
} from '@/network/devices/windows/defender/DefenderSettings';

type Defender = NonNullable<PSProviders['defender']>;

const PERMISSION_MESSAGE = "You don't have enough permissions to perform the requested operation.";
const EXCLUSIONS_HIDDEN = 'N/A: Must be admin to view exclusions';
const UPDATE_FAILED = 'Virus and spyware definitions update was completed with errors.';
const READ_ONLY_ROWS = [
  'AttackSurfaceReductionRules_Actions', 'AttackSurfaceReductionRules_Ids', 'DisableCpuThrottleOnIdleScans', 'DisableIntrusionPreventionSystem',
  'ThreatIDDefaultAction_Actions', 'ThreatIDDefaultAction_Ids',
];
const isExclusion = (name: string): boolean => name.startsWith('Exclusion');

function requireDefender(ctx: CmdletContext, cmdlet: string): Defender {
  const { defender } = ctx.providers;
  if (!defender) throw new PSRuntimeError(commandNotFoundMessage(cmdlet));
  return defender;
}

function administeredDefender(ctx: CmdletContext, cmdlet: string): Defender | null {
  const defender = requireDefender(ctx, cmdlet);
  if (defender.isAdmin()) return defender;
  ctx.emitError(`${cmdlet}: ${PERMISSION_MESSAGE}`);
  return null;
}

function localTime(ctx: CmdletContext, atMs: number | null): PSValue {
  return atMs === null ? null : ZonedDate.in(atMs, ctx.providers.identity?.timezone) as unknown as PSValue;
}

function presented(setting: DefenderSetting, value: DefenderValue): PSValue {
  if (setting.type.kind === 'time') return minutesAsTime(Number(value));
  return value as PSValue;
}

class GetMpPreferenceCmdlet implements ICmdlet {
  readonly name = 'get-mppreference';
  readonly aliases = [] as const;
  readonly parameters = [] as const;
  readonly displayName = 'Get-MpPreference';

  execute(ctx: CmdletContext): PSValue {
    const { engine, isAdmin, machineId } = requireDefender(ctx, this.displayName);
    const admin = isAdmin();
    const rows: [string, PSValue][] = DEFENDER_SETTINGS.map((setting) =>
      [setting.name, isExclusion(setting.name) && !admin ? [EXCLUSIONS_HIDDEN] : presented(setting, engine.preferences.read(setting.name))]);
    rows.push(['ComputerID', machineId().toUpperCase()], ...READ_ONLY_ROWS.map((name): [string, PSValue] => [name, null]));
    return Object.fromEntries(rows.sort(([left], [right]) => (left.toLowerCase() < right.toLowerCase() ? -1 : 1)));
  }
}

function boundSettings(ctx: CmdletContext, cmdlet: string, settings: readonly DefenderSetting[]): { setting: DefenderSetting; value: DefenderValue }[] {
  return settings.flatMap((setting) => {
    const given = ctx.named[setting.name.toLowerCase()];
    if (given === undefined) return [];
    const value = parseDefenderValue(setting, given);
    if (value !== undefined) return [{ setting, value }];
    const names = choiceNames(setting);
    const hint = names.length === 0 ? '' : ` Specify one of the following enumerator names and try again: ${names.join(', ')}`;
    throw new PSRuntimeError(`${cmdlet}: Cannot process argument transformation on parameter '${setting.name}'. Cannot convert value "${psValueToString(given)}" to the expected type.${hint}`);
  });
}

const LIST_SETTINGS = DEFENDER_SETTINGS.filter(({ type }) => type.kind === 'list');
const namesOf = (settings: readonly DefenderSetting[]): string[] => settings.map(({ name }) => name);

class SetMpPreferenceCmdlet implements ICmdlet {
  readonly name = 'set-mppreference';
  readonly aliases = [] as const;
  readonly parameters = [...namesOf(DEFENDER_SETTINGS), 'Force'];
  readonly displayName = 'Set-MpPreference';

  execute(ctx: CmdletContext): PSValue {
    const wanted = boundSettings(ctx, this.displayName, DEFENDER_SETTINGS);
    const defender = administeredDefender(ctx, this.displayName);
    for (const { setting, value } of defender === null ? [] : wanted) {
      defender!.engine.change(setting.name, (preferences) => preferences.write(setting.name, value), value);
    }
    return null;
  }
}

class AddMpPreferenceCmdlet implements ICmdlet {
  readonly name = 'add-mppreference';
  readonly aliases = [] as const;
  readonly parameters = [...namesOf(LIST_SETTINGS), 'Force'];
  readonly displayName = 'Add-MpPreference';

  execute(ctx: CmdletContext): PSValue {
    const wanted = boundSettings(ctx, this.displayName, LIST_SETTINGS);
    const defender = administeredDefender(ctx, this.displayName);
    for (const { setting, value } of defender === null ? [] : wanted) {
      defender!.engine.change(setting.name, (preferences) => preferences.add(setting.name, value as readonly string[]), value);
    }
    return null;
  }
}

class RemoveMpPreferenceCmdlet implements ICmdlet {
  readonly name = 'remove-mppreference';
  readonly aliases = [] as const;
  readonly parameters = [...namesOf(DEFENDER_SETTINGS), 'Force'];
  readonly displayName = 'Remove-MpPreference';

  execute(ctx: CmdletContext): PSValue {
    const lists = boundSettings(ctx, this.displayName, LIST_SETTINGS);
    const flags = DEFENDER_SETTINGS.filter(({ name, type }) => type.kind !== 'list' && ctx.named[name.toLowerCase()] === true);
    const defender = administeredDefender(ctx, this.displayName);
    if (defender === null) return null;
    for (const { setting, value } of lists) {
      defender.engine.change(setting.name, (preferences) => preferences.remove(setting.name, value as readonly string[]), value);
    }
    for (const { name } of flags) defender.engine.change(name, (preferences) => preferences.reset(name), defenderSetting(name).factory);
    return null;
  }
}

class GetMpComputerStatusCmdlet implements ICmdlet {
  readonly name = 'get-mpcomputerstatus';
  readonly aliases = [] as const;
  readonly parameters = [] as const;
  readonly displayName = 'Get-MpComputerStatus';

  execute(ctx: CmdletContext): PSValue {
    const { engine, machineId } = requireDefender(ctx, this.displayName);
    const { platform, engine: engineVersion } = engine.platform;
    const { enabled, realTimeProtection, preferences } = engine;
    const updatedAt = localTime(ctx, engine.definitionsUpdatedAtMs);
    const age = engine.ageInDays(engine.definitionsUpdatedAtMs);
    const signatures = (product: string): Record<string, PSValue> => ({
      [`${product}SignatureAge`]: age, [`${product}SignatureLastUpdated`]: updatedAt, [`${product}SignatureVersion`]: engine.definitions,
    });
    const scan = (kind: 'FullScan' | 'QuickScan'): Record<string, PSValue> => {
      const last = engine.lastScan(kind);
      return { [`${kind}Age`]: engine.ageInDays(last?.endMs ?? null), [`${kind}EndTime`]: localTime(ctx, last?.endMs ?? null), [`${kind}StartTime`]: localTime(ctx, last?.startMs ?? null) };
    };
    return {
      AMEngineVersion: engineVersion, AMProductVersion: platform, AMRunningMode: enabled ? 'Normal' : 'Not running', AMServiceEnabled: enabled, AMServiceVersion: platform,
      AntispywareEnabled: enabled, ...signatures('Antispyware'), AntivirusEnabled: enabled, ...signatures('Antivirus'),
      BehaviorMonitorEnabled: realTimeProtection && !preferences.flag('DisableBehaviorMonitoring'),
      ComputerID: machineId().toUpperCase(), ComputerState: 0, DefenderSignaturesOutOfDate: engine.definitionsOutOfDate,
      ...scan('FullScan'),
      IoavProtectionEnabled: realTimeProtection && !preferences.flag('DisableIOAVProtection'), IsTamperProtected: engine.tamperProtected,
      LastFullScanSource: engine.lastScan('FullScan')?.sourceId ?? 0, LastQuickScanSource: engine.lastScan('QuickScan')?.sourceId ?? 0,
      NISEnabled: realTimeProtection, NISEngineVersion: engineVersion, ...signatures('NIS'), OnAccessProtectionEnabled: realTimeProtection,
      ...scan('QuickScan'), RealTimeProtectionEnabled: realTimeProtection, RealTimeScanDirection: preferences.number('RealTimeScanDirection'),
    };
  }
}

function threatFilter(ctx: CmdletContext): (id: number) => boolean {
  const given = ctx.named['threatid'];
  const wanted = given === undefined ? [] : ([] as PSValue[]).concat(given).map(Number);
  return (id) => wanted.length === 0 || wanted.includes(id);
}

class GetMpThreatCmdlet implements ICmdlet {
  readonly name = 'get-mpthreat';
  readonly aliases = [] as const;
  readonly parameters = ['ThreatID'] as const;
  readonly displayName = 'Get-MpThreat';

  execute(ctx: CmdletContext): PSValue {
    const { engine } = requireDefender(ctx, this.displayName);
    const accepts = threatFilter(ctx);
    return engine.detectedThreats().filter(({ threat }) => accepts(threat.id)).map(({ threat, detections }) => ({
      CategoryID: threat.categoryId, DidThreatExecute: false, IsActive: detections.some((detection) => engine.isActive(detection)),
      Resources: detections.filter((detection) => engine.isActive(detection)).map(resourceOf), RollupStatus: 1, SchemaVersion: '1.0.0.0',
      SeverityID: threat.severity.id, ThreatID: threat.id, ThreatName: threat.name, TypeID: 0, PSComputerName: null,
    }));
  }
}

const resourceOf = (detection: MalwareDetection): string => `file:_${detection.path}`;

class GetMpThreatDetectionCmdlet implements ICmdlet {
  readonly name = 'get-mpthreatdetection';
  readonly aliases = [] as const;
  readonly parameters = ['ThreatID'] as const;
  readonly displayName = 'Get-MpThreatDetection';

  execute(ctx: CmdletContext): PSValue {
    const { engine } = requireDefender(ctx, this.displayName);
    const accepts = threatFilter(ctx);
    return engine.detections().filter(({ threatId }) => accepts(threatId)).map((detection) => ({
      ActionSuccess: true, AdditionalActionsBitMask: 0, AMProductVersion: detection.productVersion, CleaningActionID: detection.actionId,
      CurrentThreatExecutionStatusID: detection.sourceId === DETECTION_SOURCE.realTime.id ? 1 : 0, DetectionID: detection.detectionId,
      DetectionSourceTypeID: detection.sourceId, DomainUser: detection.user, InitialDetectionTime: localTime(ctx, detection.detectedAtMs),
      LastThreatStatusChangeTime: localTime(ctx, detection.changedAtMs), ProcessName: detection.process,
      RemediationTime: localTime(ctx, detection.remediatedAtMs), Resources: [resourceOf(detection)], ThreatID: detection.threatId,
      ThreatStatusErrorCode: 0, ThreatStatusID: detection.statusId, PSComputerName: null,
    }));
  }
}

class GetMpThreatCatalogCmdlet implements ICmdlet {
  readonly name = 'get-mpthreatcatalog';
  readonly aliases = [] as const;
  readonly parameters = ['ThreatID'] as const;
  readonly displayName = 'Get-MpThreatCatalog';

  execute(ctx: CmdletContext): PSValue {
    requireDefender(ctx, this.displayName);
    const accepts = threatFilter(ctx);
    return KNOWN_THREATS.filter(({ id }) => accepts(id)).map((threat) => ({
      CategoryID: threat.categoryId, SeverityID: threat.severity.id, ThreatID: threat.id, ThreatName: threat.name, TypeID: 0, PSComputerName: null,
    }));
  }
}

class RemoveMpThreatCmdlet implements ICmdlet {
  readonly name = 'remove-mpthreat';
  readonly aliases = [] as const;
  readonly parameters = [] as const;
  readonly displayName = 'Remove-MpThreat';

  execute(ctx: CmdletContext): PSValue {
    administeredDefender(ctx, this.displayName)?.engine.removeActiveThreats();
    return null;
  }
}

const SCAN_TYPES: readonly ScanKind[] = ['FullScan', 'QuickScan', 'CustomScan'];

class StartMpScanCmdlet implements ICmdlet {
  readonly name = 'start-mpscan';
  readonly aliases = [] as const;
  readonly parameters = ['ScanPath', 'ScanType'] as const;
  readonly displayName = 'Start-MpScan';

  execute(ctx: CmdletContext): PSValue {
    const { engine } = requireDefender(ctx, this.displayName);
    const path = psValueToString(ctx.named['scanpath'] ?? '');
    const given = psValueToString(ctx.named['scantype'] ?? (path === '' ? 'QuickScan' : 'CustomScan'));
    const kind = SCAN_TYPES.find((name) => name.toLowerCase() === given.toLowerCase());
    if (kind === undefined) {
      throw new PSRuntimeError(`${this.displayName}: Cannot process argument transformation on parameter 'ScanType'. Cannot convert value "${given}" to the expected type. Specify one of the following enumerator names and try again: ${SCAN_TYPES.join(', ')}`);
    }
    const files = ctx.providers.filesystem!;
    engine.scan(kind, path === '' ? null : files.normalizePath(path, files.getCwd()));
    return null;
  }
}

const UPDATE_SOURCES = ['InternalDefinitionUpdateServer', 'MicrosoftUpdateServer', 'MMPC', 'FileShares'];

class UpdateMpSignatureCmdlet implements ICmdlet {
  readonly name = 'update-mpsignature';
  readonly aliases = [] as const;
  readonly parameters = ['UpdateSource'] as const;
  readonly displayName = 'Update-MpSignature';

  execute(ctx: CmdletContext): PSValue {
    const given = ctx.named['updatesource'];
    const source = given === undefined ? null : UPDATE_SOURCES.find((name) => name.toLowerCase() === psValueToString(given).toLowerCase());
    if (source === undefined) {
      throw new PSRuntimeError(`${this.displayName}: Cannot process argument transformation on parameter 'UpdateSource'. Cannot convert value "${psValueToString(given!)}" to the expected type. Specify one of the following enumerator names and try again: ${UPDATE_SOURCES.join(', ')}`);
    }
    if (requireDefender(ctx, this.displayName).engine.updateDefinitions(source) !== null) ctx.emitError(`${this.displayName}: ${UPDATE_FAILED}`);
    return null;
  }
}

export const DEFENDER_CMDLETS: ReadonlyArray<new () => ICmdlet> = [
  GetMpPreferenceCmdlet, SetMpPreferenceCmdlet, AddMpPreferenceCmdlet, RemoveMpPreferenceCmdlet, GetMpComputerStatusCmdlet,
  GetMpThreatCmdlet, GetMpThreatDetectionCmdlet, GetMpThreatCatalogCmdlet, RemoveMpThreatCmdlet, StartMpScanCmdlet, UpdateMpSignatureCmdlet,
];
