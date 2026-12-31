import type { AsaFileHost } from '@/cli/vendors/asa/asaFileFamily';
import { fileTextByteLength } from '@/crypto/encoding';
import { parseTftpUrl, tftpGet, tftpSend } from '@/network/devices/shells/cisco/CiscoTftpCopy';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';

const ABSENT = 'No such file or directory';
const COPY_SECONDS = '0.210';

const CONFIGURATIONS = ['running-config', 'startup-config'];

const configurationNamed = (typed: string): string => CONFIGURATIONS.find((name) => name.startsWith(typed.toLowerCase())) ?? typed;

export interface AsaFileShell {
  readonly mergeStartup: () => string;
  readonly later: (run: Promise<string>) => string;
  readonly runningText: () => string;
  readonly writeMemory: () => string;
  readonly captureText: (name: string) => string;
}

export class AsaFileCommands implements AsaFileHost {
  private directory = '';

  constructor(private readonly fw: AsaFirewall, private readonly shell: AsaFileShell) {}

  private get flash() { return this.fw.flash(); }

  private failure(what: string, path: string, why: string): string { return `%Error ${what} disk0:/${path} (${why})`; }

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
    const pattern = new RegExp(`^${path.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join(recursive ? '.*' : '[^/]*')}$`);
    const doomed = this.flash.files.list().filter(({ name, directory }) => directory !== true && pattern.test(name));
    if (doomed.length === 0) return this.failure('deleting', path, ABSENT);
    for (const { name } of doomed) this.flash.files.remove(name);
    return '';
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
    const url = parseTftpUrl(typed);
    if (url !== null) return this.shell.later(tftpGet(this.fw.getUdpEndpoint(), url).then((got) => ('erreur' in got ? got.erreur : got.texte)));
    const path = this.path(typed);
    if (path === undefined) return ASA_INVALID_INPUT;
    return this.flash.files.read(path) ?? this.failure('opening', path, ABSENT);
  }

  copy(text: string): string {
    const words = AsaFileCommands.words(text);
    const [from, to] = [configurationNamed(words.take()), configurationNamed(words.take())];
    words.finish();
    if (from === 'running-config' && to === 'startup-config') return this.shell.writeMemory();
    if (from === 'startup-config' && to === 'running-config') return this.shell.mergeStartup();
    const url = parseTftpUrl(from);
    if (url !== null) {
      if (parseTftpUrl(to) !== null) return ASA_INVALID_INPUT;
      return this.shell.later(tftpGet(this.fw.getUdpEndpoint(), url).then((got) => ('erreur' in got ? got.erreur : `${got.trace}${this.store(got.texte, to)}`)));
    }
    const content = this.contentOf(from);
    return content === undefined ? ASA_INVALID_INPUT : content.startsWith('%Error') ? content : this.store(content, to);
  }

  private contentOf(source: string): string | undefined {
    if (source === 'running-config' || source === 'system:running-config') return this.shell.runningText();
    if (source === 'startup-config') return this.fw.runningState().startupConfiguration ?? this.failure('opening', 'startup-config', ABSENT);
    if (source.startsWith('capture:')) return this.shell.captureText(source.slice('capture:'.length).replace(/^\//, ''));
    const path = this.path(source);
    return path === undefined ? undefined : this.flash.files.read(path) ?? this.failure('opening', path, ABSENT);
  }

  private store(content: string, target: string): string {
    const done = `\n${fileTextByteLength(content)} bytes copied in ${COPY_SECONDS} secs`;
    const url = parseTftpUrl(target);
    if (url !== null) return this.shell.later(tftpSend(this.fw.getUdpEndpoint(), url, content).then((sent) => ('error' in sent ? sent.error : `!${done}`)));
    if (target === 'running-config') { this.fw.mergeConfiguration(content); return done; }
    if (target === 'startup-config') { this.fw.keepSavedConfiguration(content); return done; }
    const path = this.path(target);
    if (path === undefined || path === '') return ASA_INVALID_INPUT;
    return this.fw.storeFile(path, content) ? done : this.failure('writing', path, this.flash.holds(path) ? 'No space left on device' : ABSENT);
  }
}
