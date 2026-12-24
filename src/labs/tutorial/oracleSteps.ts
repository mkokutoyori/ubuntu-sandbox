import type { StepKind, TutorialStep } from './engine';

export type StepExtra = Pick<TutorialStep, 'forbids' | 'capture' | 'head' | 'tail' | 'shows' | 'advanceMs' | 'untilUtcClock' | 'powerSwitch' | 'keepBanner' | 'typed' | 'logon' | 'window' | 'leavesWaiting'>;

type ShellBuilder = (id: string, device: string, input: string, expects: readonly RegExp[], extra?: StepExtra) => TutorialStep;
type LogonBuilder = (id: string, device: string, user: string, logon: string, input: string, expects: readonly RegExp[], extra?: StepExtra) => TutorialStep;
type ClientBuilder = (id: string, input: string, expects: readonly RegExp[], extra?: StepExtra, device?: string) => TutorialStep;

export interface OracleStepBuilders {
  readonly root: ShellBuilder;
  readonly oracle: ShellBuilder;
  readonly sql: ClientBuilder;
  readonly rman: ClientBuilder;
  readonly logon: LogonBuilder;
}

function step(kind: StepKind, id: string, device: string, user: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep {
  return { id, device, user, kind, input, expects, ...extra };
}

export function oracleStepBuilders(databaseServer: string): OracleStepBuilders {
  return {
    root: (id, device, input, expects, extra) => step('shell', id, device, 'root', input, expects, extra),
    oracle: (id, device, input, expects, extra) => step('shell', id, device, 'oracle', input, expects, extra),
    sql: (id, input, expects, extra, device = databaseServer) => step('sql', id, device, 'oracle', input, expects, extra),
    logon: (id, device, user, logon, input, expects, extra) => step('sql', id, device, user, input, expects, { ...extra, logon }),
    rman: (id, input, expects, extra, device = databaseServer) => step('rman', id, device, 'oracle', input, expects, extra),
  };
}
