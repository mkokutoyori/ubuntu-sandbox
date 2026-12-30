import type { ArgumentSpec } from '@/cli/ArgumentTypes';
import type { CommandSpec } from '@/cli/CommandTable';
import type { SharedSecret } from '@/network/core/secrets/SharedSecret';
import { EAP_CREDENTIALS_TIMEOUT_S, EAP_METHOD } from '@/network/ipsec/Ikev2Eap';
import type { IKEv2Profile } from '@/network/ipsec/IPSecTypes';
import type { EapPasswordType } from '@/network/radius/EapPasswordMethod';

export interface AuthenticationSelection {
  profile(): IKEv2Profile | null;
  sealAlert(secret: SharedSecret): string;
}

const BASE = { modes: ['config-ikev2-profile'], minPrivilege: 15 };
const word = (name: string, description: string): ArgumentSpec => ({ name, type: 'WORD', description });

const SIGNATURES = [
  { keyword: 'rsa-sig', description: 'Rivest-Shamir-Adleman Signature' },
  { keyword: 'ecdsa-sig', description: 'Elliptic Curve Digital Signature Algorithm' },
] as const;

const EAP_METHODS: ReadonlyArray<{ readonly keyword: string | null; readonly type?: EapPasswordType; readonly description: string }> = [
  { keyword: null, description: 'Extensible Authentication Protocol' },
  { keyword: 'gtc', type: 'gtc', description: 'Use EAP-GTC to verify the credentials' },
  { keyword: 'md5', type: 'md5-challenge', description: 'Use EAP-MD5 to verify the credentials' },
  { keyword: 'mschapv2', type: 'mschapv2', description: 'Use EAP-MSCHAPv2 to verify the credentials' },
];

const SECRETS = [
  { id: '', path: [], description: 'The UNENCRYPTED (cleartext) password', sealed: false },
  { id: '-clear', path: ['0'], description: 'Specifies an UNENCRYPTED password will follow', sealed: false },
  { id: '-sealed', path: ['6'], description: 'Specifies an ENCRYPTED password will follow', sealed: true },
] as const;

type Side = 'local' | 'remote';

export function ikev2AuthenticationSpecs(selection: AuthenticationSelection): CommandSpec[] {
  const change = (apply: (profile: IKEv2Profile) => string | void): string => {
    const profile = selection.profile();
    return (profile === null ? undefined : apply(profile)) || '';
  };
  const choose = (profile: IKEv2Profile, side: Side, method: string): void => {
    if (side === 'remote') {
      profile.authRemote = [...new Set([...profile.authRemote, method])];
      return;
    }
    if (profile.authLocal !== method) { delete profile.localKey; delete profile.localEap; }
    profile.authLocal = method;
  };
  const forget = (profile: IKEv2Profile, side: Side, method: string | null): void => {
    if (method === null || method === 'pre-share') delete profile[side === 'local' ? 'localKey' : 'remoteKey'];
    if (side === 'remote') {
      if (method === null || method === EAP_METHOD) delete profile.remoteEap;
      profile.authRemote = method === null ? [] : profile.authRemote.filter((known) => known !== method);
      return;
    }
    if (method !== null && profile.authLocal !== method) return;
    delete profile.localEap;
    profile.authLocal = '';
  };
  const spec = (id: string, side: Side, path: CommandSpec['path'], description: string, method: string,
    store?: (profile: IKEv2Profile, args: Record<string, string>) => string | void): CommandSpec => ({
    ...BASE, id: `ikev2-profile-authentication-${side}-${id}`, path: ['authentication', side, ...path], description, undoOmitsArguments: true,
    run: (_session, args) => change((profile) => {
      choose(profile, side, method);
      return store?.(profile, args as Record<string, string>);
    }),
    undo: () => change((profile) => forget(profile, side, method)),
  });
  const secretOf = (text: string, sealed: boolean): SharedSecret => (sealed ? { type: 6, cipher: text } : text);

  const either = (side: Side): CommandSpec[] => [
    ...SIGNATURES.map(({ keyword, description }) => spec(keyword, side, [keyword], description, keyword)),
    spec('pre-share', side, ['pre-share'], 'Pre-Shared Key', 'pre-share'),
    ...SECRETS.map((form) => spec(`pre-share-key${form.id}`, side, ['pre-share', 'key', ...form.path, word('key', 'The pre-shared key')], form.id === '' ? 'Pre-Shared Key' : form.description, 'pre-share',
      (profile, { key }) => {
        const secret = secretOf(key, form.sealed);
        profile[side === 'local' ? 'localKey' : 'remoteKey'] = secret;
        return selection.sealAlert(secret);
      })),
    {
      ...BASE, id: `ikev2-profile-authentication-${side}-none`, path: ['authentication', side], description: `Set ${side} authentication method`,
      existsOnlyNegated: true, run: () => '% Incomplete command.', undo: () => change((profile) => forget(profile, side, null)),
    },
  ];

  const localEap = EAP_METHODS.flatMap(({ keyword, type, description }): CommandSpec[] => {
    const method = [EAP_METHOD, ...(keyword === null ? [] : [keyword])];
    const names = [[], ['username', word('username', 'EAP user name')]] as const;
    return names.flatMap((name) => [
      spec(`eap-${keyword ?? 'any'}${name.length}`, 'local', [...method, ...name], description, EAP_METHOD,
        (profile, { username }) => { profile.localEap = { method: type, username }; }),
      ...SECRETS.map((form) => spec(`eap-${keyword ?? 'any'}${name.length}-password${form.id}`, 'local',
        [...method, ...name, 'password', ...form.path, word('password', 'EAP password')], form.id === '' ? description : form.description, EAP_METHOD,
        (profile, { username, password }) => {
          const secret = secretOf(password, form.sealed);
          profile.localEap = { method: type, username, password: secret };
          return selection.sealAlert(secret);
        })),
    ]);
  });

  const { least, most } = EAP_CREDENTIALS_TIMEOUT_S;
  return [
    ...either('local'), ...either('remote'), ...localEap,
    spec('eap', 'remote', [EAP_METHOD], 'Extensible Authentication Protocol', EAP_METHOD, (profile) => { profile.remoteEap ??= {}; }),
    spec('eap-query', 'remote', [EAP_METHOD, 'query-identity'], 'Query EAP identity from the peer', EAP_METHOD,
      (profile) => { profile.remoteEap = { ...profile.remoteEap, queryIdentity: true }; }),
    spec('eap-timeout', 'remote', [EAP_METHOD, 'timeout', { name: 'seconds', type: 'INT', range: [least, most], description: 'Time to wait for the next IKE_AUTH request, in seconds' }],
      'Set the time to wait for the EAP credentials', EAP_METHOD, (profile, { seconds }) => { profile.remoteEap = { ...profile.remoteEap, timeoutSeconds: Number(seconds) }; }),
    {
      ...BASE, id: 'ikev2-profile-aaa-authentication-eap', path: ['aaa', 'authentication', EAP_METHOD, word('list', 'AAA authentication list name')],
      description: 'Specify the AAA authentication list for EAP', undoOmitsArguments: true,
      run: (_session, { list }) => change((profile) => { profile.eapAuthenticationList = list; }),
      undo: () => change((profile) => { delete profile.eapAuthenticationList; }),
    },
    {
      id: 'crypto-eap-credentials', path: ['crypto', EAP_METHOD, 'credentials', word('profile', 'Name of the IKEv2 profile')],
      description: 'Enter the EAP credentials asked for by a peer', modes: ['privileged'], minPrivilege: 15,
      run: () => '% The user name and password are asked interactively on a console or a terminal',
    },
  ];
}
