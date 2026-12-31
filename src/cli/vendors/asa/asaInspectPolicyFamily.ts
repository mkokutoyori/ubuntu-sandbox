import type { EnumValue } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import { asaSpec, number, rest, word, type AsaArgs } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

type Application = 'esmtp' | 'ftp' | 'http';

export type AsaParameterSwitch = 'mask-banner' | 'mask-syst-reply';

export interface AsaTypedAction { readonly closes?: 'drop-connection' | 'reset'; readonly masks?: boolean; readonly logs?: boolean; readonly rate?: number }

export interface AsaInspectPolicyHost {
  regex(name: string, text: string): string;
  forgetRegex(name: string): string;
  testRegex(text: string): string;
  openPatternClass(name: string): string;
  removePatternClass(name: string): string;
  matchPattern(name: string, present: boolean): string;
  openInspectClass(application: Application, text: string): string;
  removeInspectClass(application: Application, text: string): string;
  matchInClass(text: string, present: boolean): string;
  describe(text: string | undefined): string;
  openMap(application: Application, name: string): string;
  removeMap(application: Application, name: string): string;
  openParameters(): string;
  matchInMap(text: string, present: boolean): string;
  classInMap(name: string, present: boolean): string;
  act(action: AsaTypedAction, present: boolean): string;
  bodyMaximum(text: string | undefined): string;
  spoofServer(text: string | undefined): string;
  protocolViolation(text: string | undefined): string;
  specialCharacter(text: string | undefined): string;
  mailRelay(text: string | undefined): string;
  allowTls(text: string | undefined, present: boolean): string;
  switchParameter(which: AsaParameterSwitch, on: boolean): string;
}

const LONGEST_RATE = 4294967295;
const APPLICATIONS: readonly Application[] = ['esmtp', 'ftp', 'http'];
const CLASS_APPLICATIONS: readonly Application[] = ['ftp', 'http'];
const LABEL: Readonly<Record<Application, string>> = { esmtp: 'ESMTP', ftp: 'FTP', http: 'HTTP' };

const keywords = (rows: readonly (readonly [string, string])[]): readonly EnumValue[] => rows.map(([keyword, description]) => ({ keyword, description }));

const NEGATION = [['not', 'Negate this match result']] as const;
const CRITERIA: Readonly<Record<Application, readonly EnumValue[]>> = {
  http: keywords([...NEGATION, ['req-resp', 'Match a request and its response'], ['request', 'Match an HTTP request'], ['response', 'Match an HTTP response']]),
  ftp: keywords([
    ...NEGATION, ['filename', 'Match a file name for FTP transfer'], ['filetype', 'Match a file type for FTP transfer'], ['request-command', 'Match an FTP request command'],
    ['server', 'Match an FTP server'], ['username', 'Match an FTP user name'],
  ]),
  esmtp: keywords([
    ...NEGATION, ['body', 'Match the length of the message body'], ['cmd', 'Match an ESMTP command'], ['ehlo-reply-parameter', 'Match an EHLO reply parameter'], ['header', 'Match the message header'],
    ['invalid-recipients', 'Match the number of invalid recipients'], ['mime', 'Match the MIME parts'], ['sender-address', 'Match the address of the sender'],
  ]),
};

const PARAMETER_ACTIONS = keywords([['action', 'Action to take']]);
const MODES = (applications: readonly Application[], ...suffixes: readonly string[]): readonly string[] => applications.flatMap((application) => suffixes.map((suffix) => `config-pmap-${application}${suffix}`));

export function asaInspectPolicyFamily(host: () => AsaInspectPolicyHost): CommandSpec[] {
  const text = (args: AsaArgs): string => args.text ?? '';
  const named = (args: AsaArgs): string => args.name ?? '';
  const spec = (...given: Parameters<typeof asaSpec>): CommandSpec => ({ ...asaSpec(...given), undoOmitsArguments: false }) as CommandSpec;
  const lenient = (...given: Parameters<typeof asaSpec>): CommandSpec => asaSpec(...given);

  const action = (keyword: string, description: string, typed: AsaTypedAction, applications: readonly Application[]): CommandSpec[] => {
    const modes = MODES(applications, '-c');
    const [alone, logged] = [typed, { ...typed, logs: true }];
    const plain = spec(`inspect-action-${keyword}`, [keyword], description, modes, () => host().act(alone, true), () => host().act(alone, false));
    return keyword === 'log' ? [plain] : [plain, spec(`inspect-action-${keyword}-log`, [keyword, 'log'], 'Generate a log', modes, () => host().act(logged, true), () => host().act(logged, false))];
  };
  const toggle = (which: AsaParameterSwitch, description: string, applications: readonly Application[]): CommandSpec => (
    spec(`inspect-${which}`, [which], description, MODES(applications, '-p'), () => host().switchParameter(which, true), () => host().switchParameter(which, false)));
  const parameter = (application: Application, keyword: string, description: string, argument: CommandStep, apply: (typed: string | undefined) => string): CommandSpec => (
    lenient(`inspect-${application}-${keyword}`, [keyword, argument], description, MODES([application], '-p'), (args) => apply(text(args)), () => apply(undefined)));

  return [
    lenient('regex', ['regex', word('name', 'Name of the regular expression'), rest('text', 'Regular expression')], 'Define a regular expression', ['config'],
      (args) => host().regex(named(args), text(args)), (args) => host().forgetRegex(named(args))),
    asaSpec('test-regex', ['test', 'regex', rest('text', 'Input text, then the regular expression')], 'Test a regular expression', ASA_ENABLED_MODES, (args) => host().testRegex(text(args))),
    spec('class-map-regex', ['class-map', 'type', 'regex', 'match-any', word('name', 'Name of the class map')], 'Configure a class map of regular expressions', ['config'],
      (args) => host().openPatternClass(named(args)), (args) => host().removePatternClass(named(args))),
    spec('class-map-regex-match', ['match', 'regex', word('name', 'Name of the regular expression')], 'Match a regular expression', ['config-cmap-regex'],
      (args) => host().matchPattern(named(args), true), (args) => host().matchPattern(named(args), false)),
    ...CLASS_APPLICATIONS.flatMap((application) => [
      spec(`class-map-inspect-${application}`, ['class-map', 'type', 'inspect', application, rest('text', 'Name of the class map', keywords([
        ['match-all', 'Match all the criteria of the class map'], ['match-any', 'Match one of the criteria of the class map'],
      ]))], `Configure a class map of type ${LABEL[application]}`, ['config'], (args) => host().openInspectClass(application, text(args)), (args) => host().removeInspectClass(application, text(args))),
      spec(`class-map-inspect-${application}-match`, ['match', rest('text', 'Traffic to match', CRITERIA[application])], 'Configure a match criterion', [`config-cmap-${application}`],
        (args) => host().matchInClass(text(args), true), (args) => host().matchInClass(text(args), false)),
    ]),
    lenient('inspect-description', ['description', rest('text', 'Description of this map')], 'Specify a description', ['config-cmap-regex', ...CLASS_APPLICATIONS.map((each) => `config-cmap-${each}`), ...MODES(APPLICATIONS, '')],
      (args) => host().describe(text(args)), () => host().describe(undefined)),
    ...APPLICATIONS.flatMap((application) => [
      spec(`policy-map-inspect-${application}`, ['policy-map', 'type', 'inspect', application, word('name', 'Name of the inspection policy map')], `Configure a policy map of type ${LABEL[application]}`, ['config'],
        (args) => host().openMap(application, named(args)), (args) => host().removeMap(application, named(args))),
      spec(`policy-map-inspect-${application}-match`, ['match', rest('text', 'Traffic to match', CRITERIA[application])], 'Specify a match criterion and its action', MODES([application], '', '-c', '-p'),
        (args) => host().matchInMap(text(args), true), (args) => host().matchInMap(text(args), false)),
    ]),
    spec('policy-map-inspect-parameters', ['parameters'], 'Configure the parameters of the inspection', MODES(APPLICATIONS, '', '-c', '-p'), () => host().openParameters()),
    spec('policy-map-inspect-class', ['class', word('name', 'Name of the class map')], 'Specify an inspection class map', MODES(CLASS_APPLICATIONS, '', '-c', '-p'),
      (args) => host().classInMap(named(args), true), (args) => host().classInMap(named(args), false)),
    ...action('drop-connection', 'Drop the packet and close the connection', { closes: 'drop-connection' }, ['esmtp', 'http']),
    ...action('reset', 'Drop the packet, close the connection and send a TCP reset', { closes: 'reset' }, APPLICATIONS),
    ...action('mask', 'Mask the part of the packet that matches', { masks: true }, ['esmtp']),
    ...action('log', 'Generate a log', { logs: true }, ['esmtp', 'http']),
    spec('inspect-action-rate-limit', ['rate-limit', number('rate', 'Messages per second', [1, LONGEST_RATE])], 'Limit the rate of messages', MODES(['esmtp'], '-c'),
      (args) => host().act({ rate: Number(args.rate) }, true), (args) => host().act({ rate: Number(args.rate) }, false)),
    parameter('http', 'body-match-maximum', 'Maximum number of characters searched in a body', number('text', 'Number of characters', [1, LONGEST_RATE]), (typed) => host().bodyMaximum(typed)),
    parameter('http', 'protocol-violation', 'Action when a protocol violation occurs', rest('text', 'action, then drop-connection, reset or log', PARAMETER_ACTIONS), (typed) => host().protocolViolation(typed)),
    parameter('http', 'spoof-server', 'Substitute a string for the server header field', rest('text', 'String to substitute'), (typed) => host().spoofServer(typed)),
    parameter('esmtp', 'special-character', 'Action when a special character is in an address', rest('text', 'action, then drop-connection or log', PARAMETER_ACTIONS), (typed) => host().specialCharacter(typed)),
    parameter('esmtp', 'mail-relay', 'Local domain for mail relay', rest('text', 'Domain name, then action'), (typed) => host().mailRelay(typed)),
    spec('inspect-allow-tls', ['allow-tls', rest('text', 'Log the encrypted sessions', PARAMETER_ACTIONS, true)], 'Allow TLS sessions', MODES(['esmtp'], '-p'),
      (args) => host().allowTls(args.text, true), (args) => host().allowTls(args.text, false)),
    toggle('mask-banner', 'Obfuscate the server banner', ['esmtp', 'ftp']),
    toggle('mask-syst-reply', 'Hide the server response of a SYST command', ['ftp']),
  ];
}
