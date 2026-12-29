import type { CommandInteractionPlan, InteractionStep } from '@/shell/interaction/CommandInteraction';
import type { CiscoSecurityConfig } from '../security/CiscoSecurityConfig';
import { exportEcKey, importEcKey, keyFileNames, withEcKey } from './EcKeyPairs';
import { passphraseProblem, type PemCipher } from './TrustpointPem';

export type StoredFile = { readonly error: string } | { readonly report?: string };

export interface EcKeyTransferHost {
  security(): CiscoSecurityConfig;
  now(): number;
  write(url: string, text: string): Promise<StoredFile>;
  read(url: string): Promise<{ text: string } | { error: string }>;
}

export interface EcKeyImport {
  readonly label: string;
  readonly exportable: boolean;
  readonly phrase: string;
}

const FINISHED = 'finished';
const STOPPED = 'ec_transfer_stopped';

const leaveWhenStopped: InteractionStep = { kind: 'branch', to: (values) => (values.has(STOPPED) ? FINISHED : null) };
const finished: InteractionStep = { kind: 'label', name: FINISHED };
const refusal = (message: string): CommandInteractionPlan => ({ steps: [{ kind: 'output', lines: [message] }] });

const announce = (line: string): InteractionStep => ({ kind: 'run', run: async (rt) => { if (!rt.values.has(STOPPED)) rt.output(line); } });

const askName = (question: string, name: string, storeAs: string): InteractionStep =>
  ({ kind: 'text', prompt: `${question} filename [${name}]? `, allowEmpty: true, defaultValue: name, storeAs });

const besideOf = (url: string, name: string, typed: string): string => `${url.slice(0, url.length - name.length)}${typed}`;

export function exportEcKeyText(host: EcKeyTransferHost, label: string, cipher: PemCipher, phrase: string): string {
  const exported = exportEcKey(host.security().ecKeys, label, cipher, phrase);
  if ('error' in exported) return exported.error;
  return [`% Key name: ${label}`, '   Usage: Signature Key', '   Key data:', exported.publicPem.trimEnd(), exported.privatePem.trimEnd()].join('\n');
}

export function exportEcKeyPlan(host: EcKeyTransferHost, label: string, cipher: PemCipher, phrase: string, url: string): CommandInteractionPlan {
  const exported = exportEcKey(host.security().ecKeys, label, cipher, phrase);
  if ('error' in exported) return refusal(exported.error);
  const names = keyFileNames(url, label);
  const save = (kind: 'public' | 'private', target: string, name: string, text: string): InteractionStep[] => [
    announce(`Exporting ${kind} key...`),
    askName('Destination', name, `${kind}_name`),
    {
      kind: 'run',
      run: async (rt) => {
        if (rt.values.has(STOPPED)) return;
        const destination = besideOf(target, name, rt.values.get(`${kind}_name`) || name);
        rt.output(`Writing file to ${destination}`);
        const stored = await host.write(destination, text);
        if ('error' in stored) { rt.output(stored.error); rt.values.set(STOPPED, kind); }
      },
    },
    leaveWhenStopped,
  ];
  return {
    steps: [
      { kind: 'output', lines: [`% Key name: ${label}`, '   Usage: Signature Key'] },
      ...save('public', names.publicUrl, names.publicName, exported.publicPem),
      ...save('private', names.privateUrl, names.privateName, exported.privatePem),
      finished,
    ],
  };
}

const store = (host: EcKeyTransferHost, wanted: EcKeyImport, publicText: string, privateText: string): string => {
  const imported = importEcKey(wanted.label, publicText, privateText, wanted.phrase, wanted.exportable, host.now());
  if ('error' in imported) return imported.error;
  const security = host.security();
  security.ecKeys = withEcKey(security.ecKeys, imported.key);
  return '% Key pair import succeeded.';
};

export function importEcKeyPlan(host: EcKeyTransferHost, wanted: EcKeyImport, url: string): CommandInteractionPlan {
  const problem = passphraseProblem(wanted.phrase);
  if (problem) return refusal(problem);
  const names = keyFileNames(url, wanted.label);
  const load = (kind: 'public' | 'private', title: string, target: string, name: string): InteractionStep[] => [
    announce(title),
    askName('Source', name, `${kind}_name`),
    {
      kind: 'run',
      run: async (rt) => {
        if (rt.values.has(STOPPED)) return;
        const source = besideOf(target, name, rt.values.get(`${kind}_name`) || name);
        rt.output(`Reading file from ${source}`);
        const read = await host.read(source);
        if ('error' in read) { rt.output(read.error); rt.values.set(STOPPED, kind); return; }
        rt.values.set(`${kind}_pem`, read.text);
      },
    },
    leaveWhenStopped,
  ];
  return {
    steps: [
      ...load('public', '% Importing public Signature key or certificate PEM file...', names.publicUrl, names.publicName),
      ...load('private', '% Importing private Signature key PEM file...', names.privateUrl, names.privateName),
      {
        kind: 'run',
        run: async (rt) => {
          if (rt.values.has(STOPPED)) return;
          rt.output(store(host, wanted, rt.values.get('public_pem') ?? '', rt.values.get('private_pem') ?? ''));
        },
      },
      finished,
    ],
  };
}

export function importEcKeyPastePlan(host: EcKeyTransferHost, wanted: EcKeyImport): CommandInteractionPlan {
  const problem = passphraseProblem(wanted.phrase);
  if (problem) return refusal(problem);
  const paste = (storeAs: string, endsOnBlank: boolean): InteractionStep => ({
    kind: 'collect', prompt: '', storeAs,
    accept: (line, accumulated) => {
      const blank = endsOnBlank && line.trim() === '' && accumulated.some((entry) => entry.includes('-----END'));
      return line.trim() === 'quit' || blank ? { done: true, body: accumulated.join('\n') } : { done: false };
    },
  });
  return {
    steps: [
      { kind: 'output', lines: ['% Enter PEM-formatted public Signature key or certificate.', '% End with a blank line or "quit" on a line by itself.'] },
      paste('public_pem', true),
      { kind: 'output', lines: ['% Enter PEM-formatted encrypted private Signature key.', '% End with "quit" on a line by itself.'] },
      paste('private_pem', false),
      { kind: 'run', run: async (rt) => { rt.output(store(host, wanted, rt.values.get('public_pem') ?? '', rt.values.get('private_pem') ?? '')); } },
    ],
  };
}
