import { md5 } from '@/crypto/hash/md5';
import { sha512 } from '@/crypto/hash/sha512';
import { bytesToHex, fileTextByteLength, fileTextToBytes } from '@/crypto/encoding';
import { serializeCaptureFile } from '@/network/devices/linux/network/tcpdump/CaptureFileFormat';
import { traceTransfert } from '@/network/devices/shells/cisco/CiscoTftpCopy';
import type { CommandInteractionPlan, InteractionRuntime, InteractionStep } from '@/shell/interaction/CommandInteraction';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { fileNameOf, isRemoteUrl, parseRemoteFile, shownUrl, typedUrl, type RemoteFile } from './AsaFileUrl';

export type CopyEnd =
  | { readonly kind: 'running-config' }
  | { readonly kind: 'startup-config' }
  | { readonly kind: 'capture'; readonly name: string }
  | { readonly kind: 'flash'; readonly path: string }
  | { readonly kind: 'remote'; readonly file: RemoteFile };

export interface CopyRequest { readonly unasked: boolean; readonly raw: boolean; readonly from: CopyEnd; readonly to: CopyEnd }

export interface AsaCopyShell {
  readonly directory: () => string;
  readonly runningText: () => string;
  readonly writeMemory: () => string;
  readonly mergeStartup: () => string;
  readonly captureText: (name: string) => string;
}

type Contents = { readonly content: string } | { readonly refusal: string };

export const ABSENT = 'No such file or directory';
export const COPY_SECONDS = '0.210';
const CONFIGURATIONS = ['running-config', 'startup-config'] as const;
const UNKNOWN_HOST = '?Invalid host address or name\n%Error parsing filename (No such device)';
const LONGEST_CAPTURE_ON_DISK = 62;
const ASKS_USER = ['scp', 'smb'];
const TYPED_PASSWORD_SHOWN = '******';
const EXISTS = ['%Warning:There is a file already existing with this name'];

export class AsaCopy {
  constructor(private readonly fw: AsaFirewall, private readonly shell: AsaCopyShell) {}

  private get flash() { return this.fw.flash(); }

  parse(text: string): CopyRequest | undefined {
    const words = WordCursor.of(text);
    let [unasked, raw, nameif] = [false, false, undefined as string | undefined];
    while (!words.done()) {
      if (words.accept('/noconfirm')) unasked = true;
      else if (words.accept('/pcap')) raw = true;
      else if (words.after(2) !== undefined && this.fw.portNamed(words.peek()!) !== undefined) nameif = words.take();
      else if (!words.accept('/noverify')) break;
    }
    const [from, to] = [this.end(words.take(), nameif), this.end(words.take(), nameif)];
    words.finish();
    if (from === undefined || to === undefined || to.kind === 'capture') return undefined;
    if (from.kind === 'remote' && to.kind === 'remote') return undefined;
    if (nameif !== undefined && from.kind !== 'remote' && to.kind !== 'remote') return undefined;
    return raw && from.kind !== 'capture' ? undefined : { unasked, raw, from, to };
  }

  end(typed: string, nameif?: string): CopyEnd | undefined {
    const word = typed.replace(/^system:\/?(?=running-config$)/, '');
    const configuration = CONFIGURATIONS.find((name) => name.startsWith(word.toLowerCase()));
    if (configuration !== undefined) return { kind: configuration };
    if (/^capture:/i.test(typed)) return { kind: 'capture', name: typed.slice('capture:'.length).replace(/^\//, '') };
    if (isRemoteUrl(typed)) {
      const file = parseRemoteFile(typed, this.fw.runningState().tftpServer);
      if (file === undefined || (file.nameif !== undefined && this.fw.portNamed(file.nameif) === undefined)) return undefined;
      return { kind: 'remote', file: nameif === undefined || file.nameif !== undefined ? file : { ...file, nameif } };
    }
    const path = this.flash.resolve(typed, this.shell.directory());
    return path === undefined ? undefined : { kind: 'flash', path };
  }

  copied({ raw, from, to: asked }: CopyRequest, password?: string): string | Promise<string> {
    if (from.kind === 'running-config' && asked.kind === 'startup-config') return this.shell.writeMemory();
    if (from.kind === 'startup-config' && asked.kind === 'running-config') return this.shell.mergeStartup();
    const to = asked.kind === 'flash' && asked.path === '' ? { ...asked, path: fileNameOf(nameOf(from)) } : asked;
    if (from.kind === 'remote') return this.fetched(from.file, to, password);
    const source = this.contentOf(from, raw);
    if ('refusal' in source) return source.refusal;
    const { content } = source;
    if (from.kind === 'capture' && to.kind === 'flash' && from.name.length > LONGEST_CAPTURE_ON_DISK) return ASA_INVALID_INPUT;
    const checksum = from.kind === 'running-config' ? `\nCryptochecksum: ${cryptochecksum(content)}\n` : '';
    if (to.kind !== 'remote') return `${checksum}${this.stored(content, to)}`;
    return this.sent(to.file, content, password).then((sent) => (sent.startsWith('%') || sent.startsWith('?') ? sent : `${checksum}${sent}`));
  }

  async contentAt(file: RemoteFile, password?: string): Promise<Contents> {
    if (file.host === '') return { refusal: UNKNOWN_HOST };
    const got = await this.fw.remoteFiles().read(file, password);
    return 'failure' in got ? { refusal: this.refusal(file, got.failure) } : got;
  }

  contentOf(from: CopyEnd, raw = false): Contents {
    if (from.kind === 'running-config') return { content: this.shell.runningText() };
    if (from.kind === 'startup-config') {
      const content = this.fw.runningState().startupConfiguration;
      return content === null ? { refusal: flashFailure('opening', 'startup-config', ABSENT) } : { content };
    }
    if (from.kind === 'capture') {
      const captures = this.fw.captures();
      if (raw && !captures.names().includes(from.name)) return { refusal: ASA_INVALID_INPUT };
      const content = raw ? serializeCaptureFile(captures.frames(from.name).map(({ frame }) => frame)) : this.shell.captureText(from.name);
      return content.startsWith('ERROR') || content === ASA_INVALID_INPUT ? { refusal: content } : { content };
    }
    if (from.kind === 'remote') return { refusal: ASA_INVALID_INPUT };
    const content = this.flash.files.read(from.path);
    return content === null || content === undefined ? { refusal: flashFailure('opening', from.path, ABSENT) } : { content };
  }

  private refusal(file: RemoteFile, why: string): string {
    return why === 'Unknown host' ? UNKNOWN_HOST : `%Error opening ${shownUrl(file)} (${why})`;
  }

  private async fetched(file: RemoteFile, to: CopyEnd, password: string | undefined): Promise<string> {
    const got = await this.contentAt(file, password);
    if ('refusal' in got) return got.refusal;
    const { content } = got;
    const marks = traceTransfert(fileTextByteLength(content));
    const stored = this.stored(content, to);
    if (REFUSAL.test(stored)) return stored;
    const written = to.kind === 'flash' ? `\nWriting file disk0:/${to.path}...\n${marks}` : '';
    return `Accessing ${shownUrl(file)}...\n${marks}${written}${stored}`;
  }

  private async sent(file: RemoteFile, content: string, password: string | undefined): Promise<string> {
    if (file.host === '') return UNKNOWN_HOST;
    const outcome = await this.fw.remoteFiles().write(file, password, content);
    if ('failure' in outcome) return this.refusal(file, outcome.failure);
    return `${traceTransfert(outcome.bytes)}${copiedLine(outcome.bytes)}`;
  }

  private stored(content: string, to: CopyEnd): string {
    const done = copiedLine(fileTextByteLength(content));
    if (to.kind === 'running-config') { this.fw.mergeConfiguration(content); return done; }
    if (to.kind === 'startup-config') { this.fw.keepSavedConfiguration(content); return done; }
    if (to.kind !== 'flash' || to.path === '') return ASA_INVALID_INPUT;
    return this.fw.storeFile(to.path, content) ? done : flashFailure('writing', to.path, this.flash.holds(to.path) ? 'No space left on device' : ABSENT);
  }

  verified(text: string): string | Promise<string> {
    const words = WordCursor.of(text);
    const algorithm = words.accept('/md5') ? 'MD5' : words.accept('/sha-512') ? 'SHA-512' : undefined;
    if (algorithm === undefined && words.accept('/signature') && words.accept('running')) { words.finish(); return ASA_INVALID_INPUT; }
    const from = this.end(words.take());
    const expected = algorithm === undefined ? undefined : words.done() ? undefined : words.take().toLowerCase();
    words.finish();
    if (from === undefined || from.kind === 'capture' || from.kind === 'startup-config') return ASA_INVALID_INPUT;
    if (algorithm === undefined) {
      if (from.kind !== 'flash') return ASA_INVALID_INPUT;
      const held = this.contentOf(from);
      return 'refusal' in held ? held.refusal : `%ERROR: Signature algorithm not supported for file disk0:/${from.path}.`;
    }
    const place = from.kind === 'remote' ? shownUrl(from.file) : from.kind === 'flash' ? `disk0:/${from.path}` : 'system:/running-config';
    const report = (held: Contents): string => {
      if ('refusal' in held) return held.refusal;
      const bytes = fileTextToBytes(held.content);
      const computed = bytesToHex(algorithm === 'MD5' ? md5(bytes) : sha512(bytes));
      const marks = `${traceTransfert(bytes.length)}Done!`;
      if (expected === undefined) return `${marks}\nverify /${algorithm} (${place}) = ${computed}`;
      if (expected === computed) return `${marks}\nVerified (${place}) = ${computed}`;
      return `${marks}\n%Error verifying ${place}\nComputed signature  = ${computed}\nSubmitted signature = ${expected}`;
    };
    return from.kind === 'remote' ? this.contentAt(from.file, from.file.password).then(report) : report(this.contentOf(from));
  }

  dialogue(request: CopyRequest): CommandInteractionPlan | null {
    const { unasked } = request;
    const direction = request.from.kind === 'remote' ? 'Source' : 'Destination';
    const remote = request.from.kind === 'remote' ? request.from.file : request.to.kind === 'remote' ? request.to.file : undefined;
    const wantsPassword = remote !== undefined && (remote.scheme === 'ftp' ? remote.user !== undefined : ASKS_USER.includes(remote.scheme) && remote.password === undefined);
    if (unasked && remote?.scheme !== 'scp' && !wantsPassword) return null;
    const draft = { from: request.from, to: request.to, password: remote?.scheme === 'ftp' ? undefined : remote?.password };
    const update = (change: Partial<RemoteFile>): void => {
      if (draft.from.kind === 'remote') draft.from = { kind: 'remote', file: { ...draft.from.file, ...change } };
      else if (draft.to.kind === 'remote') draft.to = { kind: 'remote', file: { ...draft.to.file, ...change } };
    };
    const current = (): RemoteFile => (draft.from.kind === 'remote' ? draft.from.file : (draft.to as { file: RemoteFile }).file);
    const password = remote === undefined || !(wantsPassword || remote.user !== undefined) ? []
      : question(() => `${direction} password [${draft.password === undefined ? '' : TYPED_PASSWORD_SHOWN}]? `, (typed) => { draft.password = typed; });
    const server = remote === undefined ? [] : [
      ...question(() => `Address or name of remote host [${current().host}]? `, (host) => { update({ host }); }),
      ...(remote.user === undefined && !ASKS_USER.includes(remote.scheme) ? [] : question(() => `${direction} username [${current().user ?? ''}]? `, (user) => { update({ user }); })),
      ...password,
    ];
    const sourceName = request.from.kind === 'startup-config' ? [] : question(() => `Source filename [${nameOf(draft.from)}]? `, (typed) => { draft.from = this.renamed(draft.from, typed); });
    const destinationName = request.from.kind === 'running-config' && request.to.kind === 'startup-config' ? [] : question(
      () => { if (nameOf(draft.to) === '') draft.to = this.renamed(draft.to, fileNameOf(nameOf(draft.from))); return `Destination filename [${nameOf(draft.to)}]? `; },
      (typed) => { draft.to = this.renamed(draft.to, typed); },
    );
    const asked = unasked ? password : request.from.kind === 'remote' ? [...server, ...sourceName, ...destinationName] : [...sourceName, ...server, ...destinationName];
    const overwrites = (): boolean => !unasked && draft.to.kind === 'flash' && this.flash.files.get(draft.to.path) !== null && this.flash.files.get(draft.to.path) !== undefined;
    return {
      steps: [
        ...(remote?.scheme === 'scp' ? this.hostKeyQuestion(remote) : []),
        ...asked,
        { kind: 'branch', to: () => (overwrites() ? null : 'copies') },
        { kind: 'output', lines: EXISTS },
        ...confirmation(() => 'Do you want to over write? [confirm]', 'overwrite'),
        { kind: 'label', name: 'copies' },
        { kind: 'run', run: async (rt) => { rt.output(await this.completed(rt, { ...request, from: draft.from, to: draft.to }, draft.password)); } },
        { kind: 'label', name: 'over' },
      ],
    };
  }

  private async completed(rt: InteractionRuntime, request: CopyRequest, password: string | undefined): Promise<string> {
    const { from, to } = request;
    const local = from.kind !== 'remote' && to.kind !== 'remote';
    return local && to.kind !== 'flash' ? rt.exec(`copy ${typedEnd(from)} ${typedEnd(to)}`) : this.copied(request, password);
  }

  private renamed(end: CopyEnd, typed: string): CopyEnd {
    if (end.kind === 'remote') return { kind: 'remote', file: { ...end.file, path: typed } };
    if (end.kind === 'capture') return { kind: 'capture', name: typed };
    return this.end(typed) ?? end;
  }

  private hostKeyQuestion(file: RemoteFile): InteractionStep[] {
    let label: string | undefined;
    return [
      { kind: 'run', run: async (rt) => {
        const key = file.host === '' ? null : await this.fw.remoteFiles().unknownKey(file);
        if (key === null) return;
        label = key.label;
        rt.output(`The authenticity of host '${file.host} (${key.address})' can't be established.\n${label} key fingerprint is ${key.fingerprint}.`);
      } },
      { kind: 'branch', to: () => (label === undefined ? 'known' : null) },
      { kind: 'text', prompt: 'Are you sure you want to continue connecting (yes/no)? ', storeAs: 'trusted', allowEmpty: true,
        validate: (answer) => (/^(yes|no)$/i.test(answer.trim()) ? { valid: true } : { valid: false, errorMessage: "Please type 'yes' or 'no': " }) },
      { kind: 'run', run: async (rt) => {
        if (!/^yes$/i.test((rt.values.get('trusted') ?? '').trim())) return;
        await this.fw.remoteFiles().acceptKey(file);
        rt.output(`Warning: Permanently added '${file.host}' (${label}) to the list of known hosts.`);
      } },
      { kind: 'branch', to: (values) => (/^yes$/i.test((values.get('trusted') ?? '').trim()) ? null : 'over') },
      { kind: 'label', name: 'known' },
    ];
  }
}

const REFUSAL = /^(%|ERROR)/;

export function flashFailure(what: string, path: string, why: string): string { return `%Error ${what} disk0:/${path} (${why})`; }

export function copiedLine(bytes: number): string { return `\n${bytes} bytes copied in ${COPY_SECONDS} secs`; }

export function cryptochecksum(text: string): string { return bytesToHex(md5(fileTextToBytes(text))).match(/.{8}/g)!.join(' '); }

function nameOf(end: CopyEnd): string {
  if (end.kind === 'remote') return end.file.path;
  if (end.kind === 'flash') return end.path;
  return end.kind === 'capture' ? end.name : end.kind;
}

function typedEnd(end: CopyEnd): string {
  if (end.kind === 'remote') return typedUrl(end.file);
  if (end.kind === 'flash') return `disk0:/${end.path}`;
  return end.kind === 'capture' ? `capture:${end.name}` : end.kind;
}

export function question(prompt: () => string, take: (typed: string) => void): InteractionStep[] {
  return [
    { kind: 'output', lines: [''] },
    { kind: 'text', get prompt(): string { return prompt(); }, storeAs: 'answer', allowEmpty: true },
    { kind: 'run', run: async ({ values }) => { const typed = (values.get('answer') ?? '').trim(); if (typed !== '') take(typed); } },
  ];
}

export function confirmation(prompt: () => string, storeAs: string): InteractionStep[] {
  return [
    { kind: 'text', get prompt(): string { return prompt(); }, storeAs, allowEmpty: true },
    { kind: 'branch', to: (values) => (/^(y|yes)?$/i.test((values.get(storeAs) ?? '').trim()) ? null : 'over') },
  ];
}
