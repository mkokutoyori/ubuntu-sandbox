import type { AsaFileHost } from '@/cli/vendors/asa/asaFileFamily';
import { fileTextByteLength } from '@/crypto/encoding';
import { CliIncomplete, CliInvalidInput } from '@/network/devices/shells/cli/CliDiagnostic';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { CommandInteractionPlan } from '@/shell/interaction/CommandInteraction';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { ABSENT, AsaCopy, confirmation, flashFailure, question, type CopyRequest } from '../files/AsaCopy';
import type { RemoteFile } from '../files/AsaFileUrl';

export const FILE_VERBS = ['copy', 'delete', 'mkdir', 'rmdir', 'rename'] as const;
export type FileVerb = typeof FILE_VERBS[number];

const NAME_PROMPTS = { delete: 'Delete filename', mkdir: 'Create directory filename', rmdir: 'Remove directory filename' };

export interface AsaFileShell {
  readonly mergeStartup: () => string;
  readonly later: (run: Promise<string>) => string;
  readonly runningText: () => string;
  readonly writeMemory: () => string;
  readonly captureText: (name: string) => string;
}

export class AsaFileCommands implements AsaFileHost {
  private directory = '';

  private readonly transfers: AsaCopy;

  constructor(private readonly fw: AsaFirewall, private readonly shell: AsaFileShell) {
    this.transfers = new AsaCopy(fw, { ...shell, directory: () => this.directory });
  }

  private get flash() { return this.fw.flash(); }

  private failure(what: string, path: string, why: string): string { return flashFailure(what, path, why); }

  private path(typed: string): string | undefined { return this.flash.resolve(typed, this.directory); }

  private static words(text: string | undefined): WordCursor {
    const words = WordCursor.of(text);
    while (words.accept('/noconfirm') || words.accept('/all') || words.accept('/ascii') || words.accept('/noverify')) continue;
    return words;
  }

  dir(text: string | undefined): string {
    const words = AsaFileCommands.words(text);
    const recursive = words.accept('/recursive');
    const path = words.done() ? this.directory : this.path(words.take());
    words.finish();
    if (path === undefined) return ASA_INVALID_INPUT;
    if (!this.flash.isDirectory(path)) return this.failure('opening', path, ABSENT);
    return this.flash.renderDirectory(path, recursive);
  }

  passiveTransfers(on: boolean): string { this.fw.runningState().ftpPassive = on; return ''; }

  showFlash(): string { return this.flash.renderFlash(); }

  pwd(): string { return `disk0:/${this.directory === '' ? '' : `${this.directory}/`}`; }

  cd(text: string | undefined): string {
    const path = text === undefined ? '' : this.path(text.trim());
    if (path === undefined) return ASA_INVALID_INPUT;
    if (!this.flash.isDirectory(path)) return this.failure('opening', path, ABSENT);
    this.directory = path;
    return '';
  }

  mkdir(text: string): string {
    const path = this.path(AsaFileCommands.words(text).take());
    if (path === undefined) return ASA_INVALID_INPUT;
    if (!this.flash.holds(path)) return this.failure('creating', path, ABSENT);
    if (this.flash.files.exists(path)) return this.failure('creating', path, 'File exists');
    this.flash.files.makeDirectory(path);
    return `Created dir disk0:/${path}`;
  }

  rmdir(text: string): string {
    const path = this.path(AsaFileCommands.words(text).take());
    if (path === undefined) return ASA_INVALID_INPUT;
    const outcome = this.flash.files.removeDirectory(path);
    if (outcome === 'absent') return this.failure('removing', path, ABSENT);
    return outcome === 'ok' ? '' : this.failure('removing', path, 'Directory not empty');
  }

  remove(text: string): string {
    const words = AsaFileCommands.words(text);
    const recursive = words.accept('/recursive');
    const typed = words.take();
    words.finish();
    const path = this.path(typed);
    if (path === undefined) return ASA_INVALID_INPUT;
    const doomed = this.matching(path, recursive);
    if (doomed.length === 0) return this.failure('deleting', path, ABSENT);
    for (const name of doomed) this.flash.files.remove(name);
    return '';
  }

  private matching(path: string, recursive: boolean): readonly string[] {
    const pattern = new RegExp(`^${path.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join(recursive ? '.*' : '[^/]*')}$`);
    return this.flash.files.list().filter(({ name, directory }) => directory !== true && pattern.test(name)).map(({ name }) => name);
  }

  rename(text: string): string {
    const words = AsaFileCommands.words(text);
    const [from, to] = [this.path(words.take()), this.path(words.take())];
    words.finish();
    if (from === undefined || to === undefined) return ASA_INVALID_INPUT;
    return this.flash.holds(to) && this.flash.files.rename(from, to) ? '' : this.failure('renaming', from, this.flash.files.exists(to) ? 'File exists' : ABSENT);
  }

  more(text: string): string {
    const typed = AsaFileCommands.words(text).take();
    const end = this.transfers.end(typed);
    if (end?.kind === 'remote') return this.shell.later(this.transfers.contentAt(end.file, end.file.password).then((got) => ('refusal' in got ? got.refusal : got.content)));
    const path = this.path(typed);
    if (path === undefined) return ASA_INVALID_INPUT;
    return this.flash.files.read(path) ?? this.failure('opening', path, ABSENT);
  }

  copy(text: string): string {
    const request = this.transfers.parse(text);
    return request === undefined ? ASA_INVALID_INPUT : this.answered(this.transfers.copied(request, typedPassword(request)));
  }

  verify(text: string): string { return this.answered(this.transfers.verified(text)); }

  configureNet(text: string | undefined): string {
    const words = WordCursor.of(text);
    const nameif = words.after(1) !== undefined || (words.peek() !== undefined && !words.peek()!.includes(':')) ? words.take() : undefined;
    if (nameif !== undefined && this.fw.portNamed(nameif) === undefined) return ASA_INVALID_INPUT;
    const file = this.netFile(words.done() ? undefined : words.take(), nameif);
    words.finish();
    return file === undefined ? ASA_INVALID_INPUT : this.answered(this.transfers.copied({ unasked: true, raw: false, from: { kind: 'remote', file }, to: { kind: 'running-config' } }));
  }

  writeNet(text: string | undefined): string {
    const words = WordCursor.of(text);
    const file = this.netFile(words.done() ? undefined : words.take());
    words.finish();
    return file === undefined ? ASA_INVALID_INPUT : this.answered(this.transfers.copied({ unasked: true, raw: false, from: { kind: 'running-config' }, to: { kind: 'remote', file } }));
  }

  private netFile(typed: string | undefined, nameif?: string): RemoteFile | undefined {
    const standard = this.fw.runningState().tftpServer;
    const [, bracketed = '', name = ''] = typed === undefined ? [] : /^(\[[^\]]+\]|[^:[\]]*):(.*)$/.exec(typed) ?? [];
    if (typed !== undefined && !typed.includes(':')) return undefined;
    const typedHost = bracketed.replace(/^\[|\]$/g, '');
    const host = typedHost || standard?.host;
    if (host === undefined) return undefined;
    const base = standard?.path ?? '';
    const path = name === '' ? base : name.startsWith('/') || base === '' ? name.replace(/^\//, '') : `${base.replace(/\/$/, '')}/${name}`;
    const through = nameif ?? (standard?.nameif);
    return { scheme: 'tftp', host, path, ...(through === undefined ? {} : { nameif: through }) };
  }

  tftpServer(text: string): string {
    const words = WordCursor.of(text);
    const nameif = words.require((word) => (this.fw.portNamed(word) === undefined ? undefined : word));
    const host = words.take();
    const path = words.done() ? '' : words.take();
    words.finish();
    this.fw.runningState().tftpServer = { nameif, host, path };
    return '';
  }

  forgetTftpServer(): string { this.fw.runningState().tftpServer = undefined; return ''; }

  fileInformation(text: string): string {
    const path = this.path(text.trim());
    if (path === undefined) return ASA_INVALID_INPUT;
    const content = this.flash.files.read(path);
    if (content === null) return this.failure('opening', path, ABSENT);
    return [`disk0:/${path}:`, `  type is ${/[^\t\n\r -~]/.test(content) ? 'binary' : 'ascii text'}`, `  file size is ${fileTextByteLength(content)} bytes`].join('\n');
  }

  fileSystems(): string {
    const { files } = this.flash;
    return ['File Systems:', '', '   Size(b)     Free(b)    Type Flags Prefixes', `* ${padToWidth(String(files.capacityBytes()), 12)}${padToWidth(String(files.freeBytes()), 12)}disk    rw     disk0: flash:`].join('\n');
  }

  fileDescriptors(): string { return 'No open file descriptors'; }

  private answered(outcome: string | Promise<string>): string { return typeof outcome === 'string' ? outcome : this.shell.later(outcome); }

  dialogue(verb: FileVerb, text: string): CommandInteractionPlan | null {
    const unasked = /(^| )\/noconfirm( |$)/.test(text);
    try {
      if (verb === 'copy') {
        const request = this.transfers.parse(text);
        return request === undefined ? null : this.transfers.dialogue(request);
      }
      return unasked ? null : this.confirmed(verb, text);
    } catch (refused) {
      if (refused instanceof CliIncomplete || refused instanceof CliInvalidInput) return null;
      throw refused;
    }
  }

  private confirmed(verb: Exclude<FileVerb, 'copy'>, text: string): CommandInteractionPlan | null {
    const words = AsaFileCommands.words(text);
    const recursive = verb === 'delete' && words.accept('/recursive');
    const names = [words.take(), ...(verb === 'rename' ? [words.take()] : [])];
    if (!words.done() || names.some((name) => this.path(name) === undefined)) return null;
    const asks = verb === 'rename' ? ['Source filename', 'Destination filename'] : [NAME_PROMPTS[verb]];
    const doomed = (): string | undefined => {
      const [first] = this.matching(this.path(names[0]) ?? '', recursive);
      return first === undefined ? undefined : `Delete disk0:/${first}? [confirm]`;
    };
    const commands = (): string => `${verb} /noconfirm ${recursive ? '/recursive ' : ''}${names.map((name) => `disk0:/${this.path(name)}`).join(' ')}`;
    return {
      steps: [
        ...names.flatMap((_, at) => question(() => `${asks[at]} [${names[at].replace(/^(?:disk0|flash):\/?/i, '')}]? `, (typed) => { if (this.path(typed) !== undefined) names[at] = typed; })),
        ...(verb === 'delete' ? [
          { kind: 'branch' as const, to: () => (doomed() === undefined ? 'removes' : null) },
          { kind: 'output' as const, lines: [''] },
          ...confirmation(() => doomed() ?? '', 'confirmed'),
          { kind: 'label' as const, name: 'removes' },
        ] : []),
        { kind: 'run', run: async (rt) => { const said = await rt.exec(commands()); if (said !== '') rt.output(said); } },
        { kind: 'label', name: 'over' },
      ],
    };
  }
}

function typedPassword({ from, to }: CopyRequest): string | undefined {
  const file = from.kind === 'remote' ? from.file : to.kind === 'remote' ? to.file : undefined;
  return file?.scheme === 'ftp' ? undefined : file?.password;
}
