import type { ArgumentSpec } from '@/cli/ArgumentTypes';
import type { CommandSpec } from '@/cli/CommandTable';
import { MASTER_KEY_MIN_LENGTH, type SecretVault } from '@/network/core/secrets/SecretVault';
import { isSealed, type SharedSecret } from '@/network/core/secrets/SharedSecret';
import type { CommandInteractionPlan, InteractionStep } from '@/shell/interaction/CommandInteraction';
import { CliInvalidInput } from '../cli/CliDiagnostic';
import { getSecurityConfig } from './CiscoSecurityCommands';

export interface MasterKeyHost {
  vault(): SecretVault;
  trace(line: string): void;
}

const NEW_KEY_TRACE = 'TYPE6_PASS: New Master key configured, encrypting the keys with the new master key';
const CHANGED_KEY_TRACE = 'TYPE6_PASS: Master key change heralded, re-encrypting the keys with the new master key';
const MISSING_MASTER_KEY = "Can not encrypt password. Please configure a configuration-key with 'key config-key'";
const OLD_KEY = 'Old key: ';
const NEW_KEY = 'New key: ';

const SET_COMMAND = /^key\s+config-k\S*\s+password-e\S*(?:\s+(\S.*))?$/i;
const FORGET_COMMAND = /^no\s+key\s+config-k\S*\s+password-e\S*(?:\s+\S.*)?$/i;

const TEXT: ArgumentSpec = { name: 'text', type: 'REST', literal: 'LINE', optional: true, description: 'The config-key' };

export function sealAlert(device: object, secret: SharedSecret): string {
  return isSealed(secret) && secret.type === 6 && getSecurityConfig(device).secrets.reveal(secret) === null
    ? `${secret.cipher} is incompatible with the configured master key.` : '';
}

export function masterKeyNotice(device: object): string {
  return getSecurityConfig(device).secrets.lacksMasterKey ? `${MISSING_MASTER_KEY}\n` : '';
}

const acceptable = (key: string): boolean => key.length >= MASTER_KEY_MIN_LENGTH;

function install({ vault, trace }: MasterKeyHost, key: string, reencrypt: boolean): void {
  const known = vault().hasMasterKey;
  vault().changeMasterKey(key, reencrypt);
  if (vault().logging) trace(known ? CHANGED_KEY_TRACE : NEW_KEY_TRACE);
}

export function masterKeySpecs(host: () => MasterKeyHost): CommandSpec[] {
  const config = { modes: ['config'], minPrivilege: 15 };
  return [
    {
      ...config, id: 'master-key', path: ['key', 'config-key', 'password-encryption', TEXT], description: 'Set the password encryption key',
      run: (_session, { text }) => {
        const { vault } = host();
        if (text !== undefined && !acceptable(text)) throw new CliInvalidInput({ token: text });
        if (vault().hasMasterKey) return OLD_KEY;
        if (text === undefined) return NEW_KEY;
        install(host(), text, false);
        return '';
      },
      undo: () => { host().vault().forgetMasterKey(); return ''; },
    },
    {
      ...config, id: 'password-encryption-aes', path: ['password', 'encryption', 'aes'], description: 'Encrypt stored keys with the AES cipher',
      run: () => { host().vault().enableAes(true); return ''; },
      undo: () => { host().vault().enableAes(false); return ''; },
    },
    {
      id: 'password-logging', path: ['password', 'logging'], description: 'Log the operations on type 6 passwords', modes: ['config', 'privileged'], minPrivilege: 15,
      run: () => { host().vault().logging = true; return ''; },
      undo: () => { host().vault().logging = false; return ''; },
    },
  ];
}

const label = (name: string): InteractionStep => ({ kind: 'label', name });
const branch = (to: (values: ReadonlyMap<string, string>) => string | null): InteractionStep => ({ kind: 'branch', to });
const saidYes = (answer: string | undefined): boolean => /^\s*y/i.test(answer ?? '');
const question = (prompt: string, storeAs: string): InteractionStep => ({ kind: 'text', prompt, storeAs, allowEmpty: true });

function forgetPlan(host: MasterKeyHost): CommandInteractionPlan {
  return {
    steps: [
      { kind: 'output', lines: ['WARNING: All type 6 encrypted keys will become unusable'] },
      question('Continue with master key deletion ? [yes/no]: ', 'delete'),
      { kind: 'run', run: async ({ values }) => { if (saidYes(values.get('delete'))) host.vault().forgetMasterKey(); } },
    ],
  };
}

export function masterKeyPlan(line: string, host: MasterKeyHost): CommandInteractionPlan | null {
  if (FORGET_COMMAND.test(line)) return forgetPlan(host);
  const command = SET_COMMAND.exec(line);
  const typed = command?.[1];
  if (command === null || (typed !== undefined && !acceptable(typed))) return null;
  const { vault } = host;
  const knowsOld = (values: ReadonlyMap<string, string>): boolean => vault().holds(values.get('old') ?? '');
  return {
    steps: [
      ...(vault().hasMasterKey ? [
        { kind: 'password', prompt: OLD_KEY, storeAs: 'old' } as const,
        branch((values) => (knowsOld(values) ? 'new' : null)),
        question('Do you want to proceed without providing old key? [yes/no]: ', 'without_old'),
        branch((values) => (saidYes(values.get('without_old')) ? 'new' : 'end')),
      ] : []),
      label('new'),
      ...(typed === undefined ? [
        { kind: 'password', prompt: NEW_KEY, storeAs: 'new' } as const,
        { kind: 'password', prompt: 'Confirm key: ', storeAs: 'again' } as const,
        branch((values) => (acceptable(values.get('new') ?? '') && values.get('new') === values.get('again') ? null : 'new')),
      ] : []),
      { kind: 'run', run: async ({ values }) => { install(host, typed ?? values.get('new') ?? '', knowsOld(values)); } },
      label('end'),
    ],
  };
}
