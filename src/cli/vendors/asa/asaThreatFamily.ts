import type { CommandSpec, CommandStep } from '../../CommandTable';
import { asaSpec, choice, number, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaThreatHost {
  shun(text: string, present: boolean): string;
  showShuns(what: string | undefined): string;
  clearShuns(statisticsOnly: boolean): string;
  basic(on: boolean): string;
  scanning(text: string | undefined, present: boolean): string;
  rate(threat: string, intervalSec: string | undefined, average: string | undefined, burst: string | undefined, present: boolean): string;
  statistics(text: string | undefined, present: boolean): string;
  showStatistics(text: string): string;
  showRates(threat: string | undefined): string;
  showScanning(which: string | undefined): string;
  showThreatShuns(): string;
  clearRates(): string;
  clearInterceptions(): string;
  clearScanning(): string;
  releaseThreatShuns(address: string | undefined): string;
}

const THREATS = [
  ['acl-drop', 'Denial by access lists'], ['bad-packet-drop', 'Bad packet format'], ['conn-limit-drop', 'Connection limits exceeded'], ['dos-drop', 'DoS attack detected'], ['fw-drop', 'Basic firewall checks failed'],
  ['icmp-drop', 'Suspicious ICMP packets detected'], ['inspect-drop', 'Packets failed application inspection'], ['interface-drop', 'Interface overload'], ['scanning-threat', 'Scanning attack detected'], ['syn-attack', 'Incomplete session detected'],
] as const;
const LARGEST = 2147483647;

export function asaThreatFamily(host: () => AsaThreatHost): CommandSpec[] {
  const kept = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false }) as CommandSpec;
  const show = (id: string, path: readonly CommandStep[], description: string, run: (args: Readonly<Record<string, string | undefined>>) => string): CommandSpec =>
    asaSpec(`show-threat-${id}`, ['show', 'threat-detection', ...path], description, ASA_ENABLED_MODES, run);
  const clear = (id: string, path: readonly CommandStep[], description: string, run: (args: Readonly<Record<string, string | undefined>>) => string): CommandSpec =>
    asaSpec(`clear-threat-${id}`, ['clear', 'threat-detection', ...path], description, ASA_ENABLED_MODES, run);
  return [
    kept(asaSpec('shun', ['shun', rest('text', 'Source address, then the connection to drop, vlan or interface')], 'Block the connections of an attacking host', ASA_ENABLED_MODES, ({ text }) => host().shun(text ?? '', true), ({ text }) => host().shun(text ?? '', false))),
    asaSpec('show-shun', ['show', 'shun', word('what', 'Source address, or statistics', true)], 'Display the shunned hosts', ASA_ENABLED_MODES, ({ what }) => host().showShuns(what)),
    asaSpec('clear-shun', ['clear', 'shun', { ...choice([['statistics', 'Clear the counters only']], 'statistics'), optional: true }], 'Clear the shunned hosts', ASA_ENABLED_MODES, ({ statistics }) => host().clearShuns(statistics !== undefined)),
    asaSpec('threat-basic', ['threat-detection', 'basic-threat'], 'Enable basic threat detection', ['config'], () => host().basic(true), () => host().basic(false)),
    kept(asaSpec('threat-scanning', ['threat-detection', 'scanning-threat', rest('text', 'shun, except and duration', [], true)], 'Enable scanning threat detection', ['config'], ({ text }) => host().scanning(text, true), ({ text }) => host().scanning(text, false))),
    kept(asaSpec('threat-statistics', ['threat-detection', 'statistics', rest('text', 'access-list, host, port or protocol, then number-of-rate', [], true)], 'Enable the traffic statistics', ['config'], ({ text }) => host().statistics(text, true), ({ text }) => host().statistics(text, false))),
    ...THREATS.map(([threat, description]) => kept(asaSpec(`threat-rate-${threat}`, ['threat-detection', 'rate', threat, 'rate-interval', number('interval', 'Average rate interval, in seconds', [600, 2592000]),
      'average-rate', number('average', 'Average rate, in drops per second', [0, LARGEST]), 'burst-rate', number('burst', 'Burst rate, in drops per second', [0, LARGEST])], description, ['config'],
    ({ interval, average, burst }) => host().rate(threat, interval, average, burst, true), ({ interval, average, burst }) => host().rate(threat, interval, average, burst, false)))),
    show('rate', ['rate', { ...choice(THREATS, 'threat'), optional: true }], 'Display the threat rates', ({ threat }) => host().showRates(threat)),
    show('statistics', ['statistics', rest('text', 'min-display-rate, then host, port, protocol or top')], 'Display the traffic statistics', ({ text }) => host().showStatistics(text ?? '')),
    show('scanning', ['scanning-threat', { ...choice([['attacker', 'Attacking hosts'], ['target', 'Targeted hosts']], 'which'), optional: true }], 'Display the attackers and the targets', ({ which }) => host().showScanning(which)),
    show('shun', ['shun'], 'Display the hosts shunned by the detection', () => host().showThreatShuns()),
    clear('statistics', ['statistics', { ...choice([['tcp-intercept', 'Statistics of TCP Intercept']], 'which'), optional: true }], 'Clear the statistics of TCP Intercept', () => host().clearInterceptions()),
    clear('rate', ['rate'], 'Clear the threat rates', () => host().clearRates()),
    clear('scanning', ['scanning-threat'], 'Clear the attackers and the targets', () => host().clearScanning()),
    clear('shun', ['shun', word('address', 'Address to release', true)], 'Release the shunned hosts', ({ address }) => host().releaseThreatShuns(address)),
  ];
}
