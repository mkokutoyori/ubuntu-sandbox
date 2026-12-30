import type { CommandSpec } from '@/cli/CommandTable';
import type { Router } from '../../Router';
import { DEFAULT_GRACE_PERIOD_SEC } from '../../../ospf/GracefulRestart';
import type { OspfRestartConfiguration } from '../../router/RouterOSPFIntegration';
import type { CiscoShellContext } from './CiscoConfigCommands';
import { CliInvalidInput } from '../cli/CliDiagnostic';

export const MAX_RESTART_INTERVAL_SEC = 1800;

const helperChange = (
  restart: OspfRestartConfiguration | undefined, change: OspfRestartConfiguration['helper'],
): OspfRestartConfiguration => ({ ...restart, helper: { ...restart?.helper, ...change } });

export function nonStopForwardingSpecs(ctx: CiscoShellContext): CommandSpec[] {
  const base = { modes: ['config-router-ospf'], minPrivilege: 15 };
  const extra = () => ctx.r()._getOSPFExtraConfig();
  const settle = (): string => { ctx.r().getOspfIntegration().tuneRestart(); return ''; };
  const ietf = (periodSec: number | undefined): string => { extra().restart = { ...extra().restart, periodSec }; return settle(); };
  const ietfHelper = (change: OspfRestartConfiguration['helper']): string => { extra().restart = helperChange(extra().restart, change); return settle(); };
  const cisco = (change: Partial<NonNullable<ReturnType<typeof extra>['ciscoNsf']>>): string => {
    extra().ciscoNsf = { enabled: false, enforceGlobal: false, helperDisabled: false, ...extra().ciscoNsf, ...change };
    return '';
  };
  const spec = (id: string, path: CommandSpec['path'], description: string, run: CommandSpec['run'], undo: () => string): CommandSpec => ({
    ...base, id: `ospf-nsf-${id}`, path: ['nsf', ...path], description, undoDescription: description, undoOmitsArguments: true, run, undo,
  });
  return [
    spec('cisco', ['cisco'], 'Cisco Non-stop forwarding', () => cisco({ enabled: true }), () => cisco({ enabled: false, enforceGlobal: false })),
    spec('cisco-enforce-global', ['cisco', 'enforce', 'global'], 'Cancel NSF restart when non-NSF-aware neighbors are detected on any interface',
      () => cisco({ enabled: true, enforceGlobal: true }), () => cisco({ enforceGlobal: false })),
    spec('cisco-helper', ['cisco', 'helper'], 'Cisco NSF helper support', () => cisco({ helperDisabled: false }), () => cisco({ helperDisabled: true })),
    spec('cisco-helper-disable', ['cisco', 'helper', 'disable'], 'Disable Cisco NSF helper support',
      () => cisco({ helperDisabled: true }), () => cisco({ helperDisabled: false })),
    spec('ietf', ['ietf'], 'IETF Non-stop forwarding', () => ietf(extra().restart?.periodSec ?? DEFAULT_GRACE_PERIOD_SEC), () => ietf(undefined)),
    spec('ietf-restart-interval', ['ietf', 'restart-interval', {
      name: 'seconds', type: 'INT', description: 'Seconds', range: [1, MAX_RESTART_INTERVAL_SEC],
    }], 'Graceful restart interval', (_session, args) => ietf(Number(args.seconds)), () => ietf(DEFAULT_GRACE_PERIOD_SEC)),
    spec('ietf-helper', ['ietf', 'helper'], 'IETF NSF helper support', () => ietfHelper({ enabled: true }), () => ietfHelper({ enabled: false })),
    spec('ietf-helper-disable', ['ietf', 'helper', 'disable'], 'Disable IETF NSF helper support',
      () => ietfHelper({ enabled: false }), () => ietfHelper({ enabled: true })),
    spec('ietf-helper-strict', ['ietf', 'helper', 'strict-lsa-checking'], 'Enable helper strict LSA checking',
      () => ietfHelper({ strictLsaChecking: true }), () => ietfHelper({ strictLsaChecking: false })),
  ];
}

export function nonStopForwardingLines(router: Router): string[] {
  const { ciscoNsf, restart } = router._getOSPFExtraConfig();
  return [
    ...(ciscoNsf?.enabled ? [`nsf cisco${ciscoNsf.enforceGlobal ? ' enforce global' : ''}`] : []),
    ...(ciscoNsf?.helperDisabled ? ['nsf cisco helper disable'] : []),
    ...(restart?.periodSec === undefined ? [] : [`nsf ietf${intervalWords(restart.periodSec)}`]),
    ...helperWords(restart).map((word) => `nsf ietf helper ${word}`),
  ];
}

export function ospfv3RestartLines(restart: OspfRestartConfiguration | undefined): string[] {
  return [
    ...(restart?.periodSec === undefined ? [] : [`graceful-restart${intervalWords(restart.periodSec)}`]),
    ...helperWords(restart).map((word) => `graceful-restart helper ${word}`),
  ];
}

const intervalWords = (seconds: number): string => (seconds === DEFAULT_GRACE_PERIOD_SEC ? '' : ` restart-interval ${seconds}`);

const helperWords = (restart: OspfRestartConfiguration | undefined): string[] => [
  ...(restart?.helper?.enabled === false ? ['disable'] : []), ...(restart?.helper?.strictLsaChecking ? ['strict-lsa-checking'] : []),
];

export function configureOspfv3Restart(ctx: CiscoShellContext, args: readonly string[], wanted: boolean): string {
  const settings = ctx.r()._getOSPFExtraConfig().v3;
  const [word, value] = args.map((arg) => arg.toLowerCase());
  const settle = (restart: OspfRestartConfiguration): string => {
    settings.restart = restart;
    ctx.r().getOspfIntegration().tuneRestart();
    return '';
  };
  if (word === undefined) return settle({ ...settings.restart, periodSec: wanted ? settings.restart?.periodSec ?? DEFAULT_GRACE_PERIOD_SEC : undefined });
  if (word === 'restart-interval') {
    return settle({ ...settings.restart, periodSec: wanted ? Number(value) : DEFAULT_GRACE_PERIOD_SEC });
  }
  if (word !== 'helper') throw new CliInvalidInput({ token: args[0] });
  if (value === 'strict-lsa-checking') return settle(helperChange(settings.restart, { strictLsaChecking: wanted }));
  return settle(helperChange(settings.restart, { enabled: value === 'disable' ? !wanted : wanted }));
}

const helperSupport = (family: string, enabled: boolean): string => ` ${family} helper support ${enabled ? 'enabled' : 'disabled'}`;

export function showIpOspfNsf(router: Router): string {
  const engine = router._getOSPFEngineInternal();
  if (!engine) return '';
  const { ciscoNsf, restart } = router._getOSPFExtraConfig();
  return [
    `Routing Process "ospf ${engine.getProcessId()}"`,
    ...(ciscoNsf?.enabled || restart?.periodSec !== undefined ? [' Non-Stop Forwarding enabled'] : []),
    helperSupport('IETF NSF', engine.gracefulRestart().helperPolicy().enabled),
    helperSupport('Cisco NSF', !ciscoNsf?.helperDisabled),
    ' OSPF restart state is NO_RESTART',
  ].join('\n');
}

export function showIpv6OspfGracefulRestart(router: Router): string {
  const engine = router._getOSPFv3EngineInternal();
  if (!engine) return '';
  const { restart } = router._getOSPFExtraConfig().v3;
  return [
    `Routing Process "ospf ${engine.getProcessId()}"`,
    ...(restart?.periodSec === undefined ? [] : [' Graceful Restart enabled', `    restart-interval limit: ${restart.periodSec} sec`]),
    helperSupport('Graceful Restart', engine.gracefulRestart().helperPolicy().enabled),
    ' OSPF restart state : NO_RESTART',
  ].join('\n');
}
