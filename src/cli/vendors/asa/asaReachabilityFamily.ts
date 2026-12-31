import type { ArgumentSpec } from '../../ArgumentTypes';
import type { CommandSpec } from '../../CommandTable';
import { asaSpec, number, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

type SlaSetting = 'frequency' | 'timeout' | 'threshold' | 'num-packets' | 'request-data-size' | 'tos';

export interface AsaReachabilityHost {
  operation(id: string, present: boolean): string;
  echo(target: string, nameif: string): string;
  removeEcho(): string;
  setting(which: SlaSetting, value: string | undefined): string;
  schedule(text: string, present: boolean): string;
  track(id: string, operation: string, present: boolean): string;
  showTracks(id: string | undefined): string;
  showConfiguration(id: string | undefined): string;
  showState(id: string | undefined): string;
}

const SLA = 'config-sla-monitor';
const ECHO = 'config-sla-monitor-echo';
const LAST_OPERATION = 2147483647;
const LAST_TRACK = 500;

const SETTINGS: ReadonlyArray<readonly [SlaSetting, string, readonly [number, number]]> = [
  ['frequency', 'Frequency of the operation, in seconds', [1, 604800]],
  ['timeout', 'Timeout of the operation, in milliseconds', [0, 604800000]],
  ['threshold', 'Operation threshold, in milliseconds', [0, LAST_OPERATION]],
  ['num-packets', 'Number of packets of an operation', [1, 100]],
  ['request-data-size', 'Size of the request payload', [28, 16384]],
  ['tos', 'Type of service', [0, 255]],
];

export function asaReachabilityFamily(host: () => AsaReachabilityHost): CommandSpec[] {
  const id = (optional = false): ArgumentSpec => ({ ...number('id', 'Entry number', [1, LAST_OPERATION]), optional }) as ArgumentSpec;
  const track = (optional = false): ArgumentSpec => ({ ...number('id', 'Tracked object', [1, LAST_TRACK]), optional }) as ArgumentSpec;
  const both = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false }) as CommandSpec;
  return [
    both(asaSpec('sla-monitor', ['sla', 'monitor', id()], 'Configure an SLA operation', ['config', SLA, ECHO], (args) => host().operation(args.id ?? '', true), (args) => host().operation(args.id ?? '', false))),
    both(asaSpec('sla-monitor-schedule', ['sla', 'monitor', 'schedule', rest('text', 'Entry number, life, start time, ageout')], 'Schedule an SLA operation', ['config', SLA, ECHO],
      ({ text }) => host().schedule(text ?? '', true), ({ text }) => host().schedule(text ?? '', false))),
    both(asaSpec('sla-type-echo', ['type', 'echo', 'protocol', 'ipIcmpEcho', word('target', 'Address or name of the target'), 'interface', word('nameif', 'Interface that sends the requests')], 'Echo operation', [SLA, ECHO],
      ({ target, nameif }) => host().echo(target ?? '', nameif ?? ''), () => host().removeEcho())),
    ...SETTINGS.map(([which, description, range]) => asaSpec(`sla-${which}`, [which, number('value', description, range)], description, [ECHO], ({ value }) => host().setting(which, value), () => host().setting(which, undefined))),
    both(asaSpec('track-rtr', ['track', track(), 'rtr', number('sla', 'Entry number', [1, LAST_OPERATION]), 'reachability'], 'Track the reachability of an SLA operation', ['config'],
      (args) => host().track(args.id ?? '', args.sla ?? '', true), (args) => host().track(args.id ?? '', args.sla ?? '', false))),
    asaSpec('show-track', ['show', 'track', track(true)], 'Display the tracked objects', ASA_ENABLED_MODES, (args) => host().showTracks(args.id)),
    asaSpec('show-sla-configuration', ['show', 'sla', 'monitor', 'configuration', id(true)], 'Display the configuration of the SLA operations', ASA_ENABLED_MODES, (args) => host().showConfiguration(args.id)),
    asaSpec('show-sla-state', ['show', 'sla', 'monitor', 'operational-state', id(true)], 'Display the state of the SLA operations', ASA_ENABLED_MODES, (args) => host().showState(args.id)),
  ];
}
