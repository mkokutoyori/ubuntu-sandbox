import type { CommandInteractionPlan, InteractionStep } from '@/shell/interaction/CommandInteraction';
import type { CiscoSecurityConfig } from '../security/CiscoSecurityConfig';
import { exportedFamilies, type KeyAlgorithm, type KeyFamily } from './KeyFamilies';
import { keyPairFromPem, keyPairToPem } from './KeyPairPem';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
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

function exportedPairs(algorithm: KeyAlgorithm, host: KeyTransferHost, label: string, cipher: PemCipher, phrase: string) {
  const pairs: Array<{ readonly family: KeyFamily; readonly publicPem: string; readonly privatePem: string }> = [];
  for (const family of exportedFamilies(algorithm, storeOf(host), label)) {
    const exported = keyPairToPem(label, family.find(storeOf(host), label), cipher, phrase);
    if ('error' in exported) return exported;
    pairs.push({ family, ...exported });
  }
  return { pairs };
}

const title = (label: string, family: KeyFamily): string[] => [`% Key name: ${label}`, `   Usage: ${family.usage} Key`];

export function exportKeyPairText(algorithm: KeyAlgorithm, host: KeyTransferHost, label: string, cipher: PemCipher, phrase: string): string {
  const exported = exportedPairs(algorithm, host, label, cipher, phrase);
  if ('error' in exported) return exported.error;
  return exported.pairs.flatMap(({ family, publicPem, privatePem }) => [...title(label, family), '   Key data:', publicPem.trimEnd(), privatePem.trimEnd()]).join('\n');
}

export function exportKeyPairPlan(algorithm: KeyAlgorithm, host: KeyTransferHost, label: string, cipher: PemCipher, phrase: string, url: string): CommandInteractionPlan {
  const exported = exportedPairs(algorithm, host, label, cipher, phrase);
  if ('error' in exported) return refusal(exported.error);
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
      ...exported.pairs.flatMap(({ family, publicPem, privatePem }): InteractionStep[] => {
        const names = fileNames(family, url, label);
        return [
          ...title(label, family).map(announce),
          ...save('public', names.publicUrl, names.publicName, publicPem),
          ...save('private', names.privateUrl, names.privateName, privatePem),
        ];
      }),
      finished,
    ],
  };
}

const pemOf = (family: KeyFamily, kind: 'public' | 'private'): string => `${family.usage}_${kind}_pem`;

function store(families: readonly KeyFamily[], host: KeyTransferHost, wanted: KeyPairImport, values: ReadonlyMap<string, string>): string {
  const read: Array<{ readonly family: KeyFamily; readonly privateKey: PkiPrivateKey }> = [];
  for (const family of families) {
    const pair = keyPairFromPem(values.get(pemOf(family, 'public')) ?? '', values.get(pemOf(family, 'private')) ?? '', wanted.phrase);
    if ('error' in pair) return pair.error;
    read.push({ family, privateKey: pair.privateKey });
  }
  for (const { family, privateKey } of read) {
    const refused = family.keep(storeOf(host), { label: wanted.label, exportable: wanted.exportable, generatedAtMs: host.now(), privateKey });
    if (refused) return refused.error;
  }
  return '% Key pair import succeeded.';
}

export function importKeyPairPlan(families: readonly KeyFamily[], host: KeyTransferHost, wanted: KeyPairImport, url: string): CommandInteractionPlan {
  const problem = passphraseProblem(wanted.phrase);
  if (problem) return refusal(problem);
  const load = (family: KeyFamily, kind: 'public' | 'private', target: string, name: string): InteractionStep[] => [
    announce(family.importing[kind]),
    askName('Source', name, `${kind}_name`),
    {
      kind: 'run',
      run: async (rt) => {
        if (rt.values.has(STOPPED)) return;
        const source = besideOf(target, name, rt.values.get(`${kind}_name`) || name);
        rt.output(`Reading file from ${source}`);
        const read = await host.read(source);
        if ('error' in read) { rt.output(read.error); rt.values.set(STOPPED, kind); return; }
        rt.values.set(pemOf(family, kind), read.text);
      },
    },
    leaveWhenStopped,
  ];
  return {
    steps: [
      ...families.flatMap((family) => {
        const names = fileNames(family, url, wanted.label);
        return [...load(family, 'public', names.publicUrl, names.publicName), ...load(family, 'private', names.privateUrl, names.privateName)];
      }),
      { kind: 'run', run: async (rt) => { if (!rt.values.has(STOPPED)) rt.output(store(families, host, wanted, rt.values)); } },
      finished,
    ],
  };
}

export function importKeyPairPastePlan(families: readonly KeyFamily[], host: KeyTransferHost, wanted: KeyPairImport): CommandInteractionPlan {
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
      ...families.flatMap((family): InteractionStep[] => [
        { kind: 'output', lines: [`% Enter PEM-formatted public ${family.usage} key or certificate.`, '% End with a blank line or "quit" on a line by itself.'] },
        paste(pemOf(family, 'public'), true),
        { kind: 'output', lines: [`% Enter PEM-formatted encrypted private ${family.usage} key.`, '% End with "quit" on a line by itself.'] },
        paste(pemOf(family, 'private'), false),
      ]),
      { kind: 'run', run: async (rt) => { rt.output(store(families, host, wanted, rt.values)); } },
    ],
  };
}
