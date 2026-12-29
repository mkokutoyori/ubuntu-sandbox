import type { CommandInteractionPlan, InteractionStep } from '@/shell/interaction/CommandInteraction';
import { IPAddress } from '@/network/core/types';
import type { PkiTrustpoint } from '../security/CiscoSecurityConfig';
import { configuredAddress, serialAnnouncement, subjectAnnouncements, type EnrollmentAnswers } from './EnrollmentRequest';
import {
  enrollmentProblem, issueSelfSigned, pendingTransactionOf, requestText, submitEnrollment, type TrustpointEnrollmentHost,
} from './TrustpointEnrollment';

const CHALLENGE_NOTICE = [
  '% Create a challenge password. You will need to verbally provide this',
  '   password to the CA Administrator in order to revoke your certificate.',
  '   For security reasons your password will not be saved in the configuration.',
  '   Please make a note of it.',
  '',
];

const saidYes = (values: ReadonlyMap<string, string>, name: string): boolean => /^\s*y/i.test(values.get(name) ?? '');

const yesOrNo = (prompt: string, storeAs: string, defaultValue?: 'yes' | 'no'): InteractionStep => ({
  kind: 'text', prompt, storeAs, allowEmpty: true, ...(defaultValue ? { defaultValue } : {}),
  validate: (answer) => (/^\s*(?:y|yes|n|no)\s*$/i.test(answer) ? { valid: true } : { valid: false, errorMessage: "% Please answer 'yes' or 'no'." }),
});

const print = (lines: () => readonly string[]): InteractionStep => ({ kind: 'run', run: async (rt) => { rt.output(lines().join('\n')); } });
const label = (name: string): InteractionStep => ({ kind: 'label', name });

function passwordSteps(): InteractionStep[] {
  return [
    label('challenge'),
    { kind: 'password', prompt: 'Password: ', storeAs: 'challenge' },
    { kind: 'password', prompt: 'Re-enter password: ', storeAs: 'challenge_again' },
    {
      kind: 'run',
      run: async (rt) => { if (rt.values.get('challenge') !== rt.values.get('challenge_again')) rt.output('% Passwords do not match'); },
    },
    { kind: 'branch', to: (values) => (values.get('challenge') === values.get('challenge_again') ? null : 'challenge') },
  ];
}

function serialSteps(host: TrustpointEnrollmentHost, trustpoint: PkiTrustpoint): InteractionStep[] {
  if (trustpoint.serialNumber === 'none') return [];
  if (trustpoint.serialNumber !== undefined) return [print(() => [serialAnnouncement(host)])];
  return [
    yesOrNo('% Include the router serial number in the subject name? [yes/no]: ', 'serial'),
    { kind: 'run', run: async (rt) => { if (saidYes(rt.values, 'serial')) rt.output(serialAnnouncement(host)); } },
  ];
}

function addressSteps(host: TrustpointEnrollmentHost, trustpoint: PkiTrustpoint): InteractionStep[] {
  if (trustpoint.ipAddress === 'none') return [];
  if (trustpoint.ipAddress !== undefined) {
    return [print(() => {
      const address = configuredAddress(host, trustpoint);
      return [address ? `% The IP address in the certificate is ${address}` : '% Skipping IP address'];
    })];
  }
  return [
    yesOrNo('% Include an IP address in the subject name? [no]: ', 'with_address', 'no'),
    { kind: 'branch', to: (values) => (saidYes(values, 'with_address') ? null : 'address_done') },
    {
      kind: 'text', prompt: 'Enter Interface name or IP Address[]: ', storeAs: 'address', allowEmpty: true,
      validate: (typed) => (typed.trim() === '' || typedAddress(host, typed)
        ? { valid: true } : { valid: false, errorMessage: '% Bad interface or address. Try again.' }),
    },
    { kind: 'run', run: async (rt) => { if ((rt.values.get('address') ?? '').trim() === '') rt.output('% Skipping IP address'); } },
    label('address_done'),
  ];
}

function typedAddress(host: TrustpointEnrollmentHost, typed: string): IPAddress | null {
  return IPAddress.tryParse(typed.trim()) ?? host.interfaceAddress(typed.trim());
}

function answersFrom(host: TrustpointEnrollmentHost, values: ReadonlyMap<string, string>): EnrollmentAnswers {
  const address = saidYes(values, 'with_address') ? typedAddress(host, values.get('address') ?? '') : null;
  return {
    serialNumber: saidYes(values, 'serial'),
    ...(address ? { address } : {}),
    ...(values.get('challenge') ? { password: values.get('challenge') } : {}),
  };
}

function terminalSteps(host: TrustpointEnrollmentHost, trustpoint: PkiTrustpoint): InteractionStep[] {
  let shown = '';
  return [
    yesOrNo('Display Certificate Request to terminal? [yes/no]: ', 'display'),
    { kind: 'branch', to: (values) => (saidYes(values, 'display') ? null : 'finished') },
    { kind: 'run', run: async (rt) => { shown = requestText(host, trustpoint, answersFrom(host, rt.values)); } },
    label('display'),
    print(() => [shown, '']),
    yesOrNo('Redisplay enrollment request? [yes/no]: ', 'redisplay'),
    { kind: 'branch', to: (values) => (saidYes(values, 'redisplay') ? 'display' : null) },
    label('finished'),
  ];
}

const whenAccepted = (prompt: string, act: (values: ReadonlyMap<string, string>) => Promise<string>): InteractionStep[] => [
  yesOrNo(prompt, 'accepted'),
  { kind: 'run', run: async (rt) => { if (saidYes(rt.values, 'accepted')) rt.output(await act(rt.values)); } },
];

export function enrollmentPlan(host: TrustpointEnrollmentHost, name: string): CommandInteractionPlan | null {
  if (enrollmentProblem(host, name) !== null) return null;
  const trustpoint = host.security().pkiTrustpoints.get(name)!;
  if (pendingTransactionOf(trustpoint) !== null) return null;
  const questions = [...serialSteps(host, trustpoint), ...addressSteps(host, trustpoint)];
  const announce = print(() => subjectAnnouncements(host, trustpoint));
  if (trustpoint.source === 'selfsigned') {
    return {
      steps: [
        ...questions,
        ...whenAccepted('Generate Self Signed Router Certificate? [yes/no]: ', async (values) => issueSelfSigned(host, trustpoint, answersFrom(host, values))),
      ],
    };
  }
  if (trustpoint.source === 'terminal') {
    return {
      steps: [{ kind: 'output', lines: ['% Start certificate enrollment .. ', ''] }, announce, ...questions, ...terminalSteps(host, trustpoint)],
    };
  }
  return {
    steps: [
      { kind: 'output', lines: ['%', '% Start certificate enrollment .. '] },
      ...(trustpoint.password === undefined ? [{ kind: 'output' as const, lines: CHALLENGE_NOTICE }, ...passwordSteps()] : []),
      { kind: 'output', lines: [''] },
      announce,
      ...questions,
      ...whenAccepted('Request certificate from CA? [yes/no]: ', (values) => submitEnrollment(host, trustpoint, answersFrom(host, values))),
    ],
  };
}
