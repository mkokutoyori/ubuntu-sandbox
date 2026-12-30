import type { CommandHandler, CommandSpec } from '@/cli/CommandTable';
import type { ArgumentSpec } from '@/cli/ArgumentTypes';
import {
  AAA_USERNAME_FIELDS, CERTIFICATE_LENIENCIES, type AaaUsernameField, type CertificateLeniency,
} from '../../router/pki/PeerCertificatePolicy';
import type { PkiTrustpoint } from '../../router/security/CiscoSecurityConfig';

const LABEL: ArgumentSpec = { name: 'map', type: 'WORD', description: 'Certificate map label' };

const LENIENCY_DESCRIPTIONS: Readonly<Record<CertificateLeniency, string>> = {
  'allow expired-certificate': 'Ignore expired certificates',
  'skip revocation-check': 'Skip the revocation check of the matching certificates',
  'skip authorization-check': 'Skip the AAA check of the matching certificates',
};

export function trustpointPeerPolicySpecs(trustpoint: () => PkiTrustpoint | undefined): CommandSpec[] {
  const base = { modes: ['config-ca-trustpoint'], minPrivilege: 15 };

  const match = (leniency?: CertificateLeniency): CommandSpec => {
    const change = (keep: boolean): CommandHandler => (_session, args) => {
      const entry = trustpoint();
      if (entry === undefined) return '';
      const label = args.map as string;
      const others = (entry.certificateMatches ?? []).filter((known) => known.label !== label || known.leniency !== leniency);
      entry.certificateMatches = keep ? [...others, { label, ...(leniency === undefined ? {} : { leniency }) }] : others;
      return '';
    };
    return {
      ...base, id: `trustpoint-match-certificate${leniency === undefined ? '' : `-${leniency.replace(/ /g, '-')}`}`,
      path: ['match', 'certificate', LABEL, ...(leniency?.split(' ') ?? [])],
      description: leniency === undefined ? 'Match certificate attributes' : LENIENCY_DESCRIPTIONS[leniency], run: change(true), undo: change(false),
    };
  };

  const setting = (id: string, path: CommandSpec['path'], description: string, apply: (entry: PkiTrustpoint, args: Record<string, string>) => void,
    forget: (entry: PkiTrustpoint) => void): CommandSpec => ({
    ...base, id, path, description, undoOmitsArguments: true,
    run: (_session, args) => { const entry = trustpoint(); if (entry) apply(entry, args as Record<string, string>); return ''; },
    undo: () => { const entry = trustpoint(); if (entry) forget(entry); return ''; },
  });

  return [
    match(), ...CERTIFICATE_LENIENCIES.map((leniency) => match(leniency)),
    setting('trustpoint-authorization-list', ['authorization', 'list', { name: 'list', type: 'WORD', description: 'AAA authorization list name' }],
      'AAA authorization list', (entry, { list }) => { entry.authorizationList = list; }, (entry) => { delete entry.authorizationList; }),
    setting('trustpoint-authorization-username', ['authorization', 'username', 'subjectname', {
      name: 'field', type: 'ENUM', description: 'Certificate field the AAA username is built from',
      values: Object.entries(AAA_USERNAME_FIELDS).map(([keyword, description]) => ({ keyword, description })),
    }], 'Subject name fields the AAA username is built from',
    (entry, { field }) => { entry.authorizationUsername = field as AaaUsernameField; }, (entry) => { delete entry.authorizationUsername; }),
  ];
}
