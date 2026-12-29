import type { CommandInteractionPlan, InteractionStep } from '@/shell/interaction/CommandInteraction';
import type { CiscoSecurityConfig } from '../security/CiscoSecurityConfig';
import type { KeyFamily } from './KeyFamilies';
import { keyPairFromPem, keyPairToPem } from './KeyPairPem';
import { passphraseProblem, type PemCipher } from './TrustpointPem';

export type StoredFile = { readonly error: string } | { readonly report?: string };

export interface KeyTransferHost {
  security(): CiscoSecurityConfig;
  hostname(): string;
  now(): number;
  write(url: string, text: string): Promise<StoredFile>;
  read(url: string): Promise<{ text: string } | { error: string }>;
}

export interface KeyPairImport {
  readonly label: string;
  readonly exportable: boolean;
  readonly phrase: string;
}

const FINISHED = 'finished';
const STOPPED = 'key_transfer_stopped';

const leaveWhenStopped: InteractionStep = { kind: 'branch', to: (values) => (values.has(STOPPED) ? FINISHED : null) };
const finished: InteractionStep = { kind: 'label', name: FINISHED };
const refusal = (message: string): CommandInteractionPlan => ({ steps: [{ kind: 'output', lines: [message] }] });

const announce = (line: string): InteractionStep => ({ kind: 'run', run: async (rt) => { if (!rt.values.has(STOPPED)) rt.output(line); } });

const askName = (question: string, name: string, storeAs: string): InteractionStep =>
  ({ kind: 'text', prompt: `${question} filename [${name}]? `, allowEmpty: true, defaultValue: name, storeAs });

const besideOf = (url: string, name: string, typed: string): string => `${url.slice(0, url.length - name.length)}${typed}`;

const storeOf = (host: KeyTransferHost) => ({ security: host.security(), hostname: host.hostname() });

function fileNames(family: KeyFamily, url: string, label: string) {
  const at = Math.max(url.lastIndexOf(':'), url.lastIndexOf('/')) + 1;
  const stem = `${url.slice(at) || label}${family.fileSuffix}`;
  const [publicName, privateName] = [`${stem}.pub`, `${stem}.prv`];
  return { publicName, privateName, publicUrl: `${url.slice(0, at)}${publicName}`, privateUrl: `${url.slice(0, at)}${privateName}` };
}

export function exportKeyPairText(family: KeyFamily, host: KeyTransferHost, label: string, cipher: PemCipher, phrase: string): string {
  const exported = keyPairToPem(label, family.find(storeOf(host), label), cipher, phrase);
  if ('error' in exported) return exported.error;
  return [`% Key name: ${label}`, `   Usage: ${family.usage} Key`, '   Key data:', exported.publicPem.trimEnd(), exported.privatePem.trimEnd()].join('\n');
}

export function exportKeyPairPlan(family: KeyFamily, host: KeyTransferHost, label: string, cipher: PemCipher, phrase: string, url: string): CommandInteractionPlan {
  const exported = keyPairToPem(label, family.find(storeOf(host), label), cipher, phrase);
  if ('error' in exported) return refusal(exported.error);
  const names = fileNames(family, url, label);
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
      { kind: 'output', lines: [`% Key name: ${label}`, `   Usage: ${family.usage} Key`] },
      ...save('public', names.publicUrl, names.publicName, exported.publicPem),
      ...save('private', names.privateUrl, names.privateName, exported.privatePem),
      finished,
    ],
  };
}

const store = (family: KeyFamily, host: KeyTransferHost, wanted: KeyPairImport, publicText: string, privateText: string): string => {
  const read = keyPairFromPem(publicText, privateText, wanted.phrase);
  if ('error' in read) return read.error;
  const refused = family.keep(storeOf(host), { label: wanted.label, exportable: wanted.exportable, generatedAtMs: host.now(), privateKey: read.privateKey });
  return refused?.error ?? '% Key pair import succeeded.';
};

export function importKeyPairPlan(family: KeyFamily, host: KeyTransferHost, wanted: KeyPairImport, url: string): CommandInteractionPlan {
  const problem = passphraseProblem(wanted.phrase);
  if (problem) return refusal(problem);
  const names = fileNames(family, url, wanted.label);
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
      ...load('public', family.importing.public, names.publicUrl, names.publicName),
      ...load('private', family.importing.private, names.privateUrl, names.privateName),
      {
        kind: 'run',
        run: async (rt) => {
          if (rt.values.has(STOPPED)) return;
          rt.output(store(family, host, wanted, rt.values.get('public_pem') ?? '', rt.values.get('private_pem') ?? ''));
        },
      },
      finished,
    ],
  };
}

export function importKeyPairPastePlan(family: KeyFamily, host: KeyTransferHost, wanted: KeyPairImport): CommandInteractionPlan {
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
      { kind: 'output', lines: [`% Enter PEM-formatted public ${family.usage} key or certificate.`, '% End with a blank line or "quit" on a line by itself.'] },
      paste('public_pem', true),
      { kind: 'output', lines: [`% Enter PEM-formatted encrypted private ${family.usage} key.`, '% End with "quit" on a line by itself.'] },
      paste('private_pem', false),
      { kind: 'run', run: async (rt) => { rt.output(store(family, host, wanted, rt.values.get('public_pem') ?? '', rt.values.get('private_pem') ?? '')); } },
    ],
  };
}
