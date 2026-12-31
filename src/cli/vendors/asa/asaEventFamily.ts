import type { CommandSpec } from '../../CommandTable';
import { asaSpec, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaEventHost {
  applet(name: string, present: boolean): string;
  describe(text: string | undefined): string;
  event(text: string, present: boolean): string;
  action(id: string, text: string | undefined): string;
  output(text: string, present: boolean): string;
  run(name: string): string;
  show(): string;
}

const MODE = ['config-applet'] as const;

export function asaEventFamily(host: () => AsaEventHost): CommandSpec[] {
  const both = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false }) as CommandSpec;
  const name = word('name', 'Name of the applet, up to 32 characters');
  return [
    both(asaSpec('event-applet', ['event', 'manager', 'applet', name], 'Create or edit an event manager applet', ['config', ...MODE], (args) => host().applet(args.name ?? '', true), (args) => host().applet(args.name ?? '', false))),
    asaSpec('event-run', ['event', 'manager', 'run', name], 'Run an event manager applet', ASA_ENABLED_MODES, (args) => host().run(args.name ?? '')),
    asaSpec('applet-description', ['description', rest('text', 'Description of the applet')], 'Describe the applet', MODE, ({ text }) => host().describe(text), () => host().describe(undefined)),
    ...(['none', 'syslog', 'timer'] as const).map((kind) => both(asaSpec(`applet-event-${kind}`, ['event', kind, rest('text', kind === 'timer' ? 'watchdog, countdown or absolute, then time' : 'id and message numbers', [], kind === 'none')],
      `Trigger the applet: ${kind}`, MODE, ({ text }) => host().event(`${kind} ${text ?? ''}`, true), ({ text }) => host().event(`${kind} ${text ?? ''}`, false)))),
    asaSpec('applet-action', ['action', word('id', 'Action ID'), rest('text', 'cli command and the command in quotes', [], true)], 'Configure an action of the applet', MODE,
      ({ id, text }) => host().action(id ?? '', text ?? ''), ({ id }) => host().action(id ?? '', undefined)),
    both(asaSpec('applet-output', ['output', rest('text', 'none, console or file')], 'Configure where the output of the actions goes', MODE, ({ text }) => host().output(text ?? '', true), ({ text }) => host().output(text ?? '', false))),
    asaSpec('show-event-manager', ['show', 'event', 'manager'], 'Display the event manager applets', ASA_ENABLED_MODES, () => host().show()),
  ];
}
