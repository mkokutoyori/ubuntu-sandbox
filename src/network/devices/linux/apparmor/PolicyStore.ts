import { PolicyParser } from './PolicyParser';
import type { IncludedFile, PolicySource } from './PolicyLexer';
import type { PolicyDocument, PolicyProfile } from './PolicyModel';
import { SecurityProfile, compilePolicy } from './SecurityProfile';

export const POLICY_DIRECTORY = '/etc/apparmor.d';

export interface PolicyFilesystem {
  read(path: string): string | null;
  isDirectory(path: string): boolean;
  list(path: string): readonly string[];
}

const SILENTLY_IGNORED = ['.dpkg-new', '.dpkg-old', '.dpkg-dist', '.dpkg-bak', '.dpkg-remove', '.pacsave', '.pacnew'];
const SAID_IGNORED = ['.rpmnew', '.rpmsave', '.orig', '.rej', '~'];

export function ignoredPolicyFile(name: string): 'silently' | 'aloud' | null {
  if (name === '' || name.startsWith('.') || name === 'README') return 'silently';
  if (SILENTLY_IGNORED.some((suffix) => name.endsWith(suffix))) return 'silently';
  return SAID_IGNORED.some((suffix) => name.endsWith(suffix)) ? 'aloud' : null;
}

const joined = (directory: string, name: string): string => `${directory.replace(/\/$/, '')}/${name}`;

class SearchedPolicySource implements PolicySource {
  constructor(private readonly files: PolicyFilesystem, private readonly directories: readonly string[]) {}

  private locate(filename: string, searched: boolean): string | null {
    const candidates = searched ? this.directories.map((directory) => joined(directory, filename)) : [filename];
    return candidates.find((path) => this.files.isDirectory(path) || this.files.read(path) !== null) ?? null;
  }

  open(filename: string, searched: boolean): readonly IncludedFile[] | null {
    const path = this.locate(filename, searched);
    if (path === null) return null;
    if (!this.files.isDirectory(path)) return [{ path, content: this.files.read(path) ?? '' }];
    return [...this.files.list(path)].sort().filter((name) => ignoredPolicyFile(name) === null).map((name) => joined(path, name))
      .filter((file) => !this.files.isDirectory(file)).map((file) => ({ path: file, content: this.files.read(file) ?? '' }));
  }

  describe(filename: string): string { return filename; }
}

export interface CompiledPolicy {
  readonly document: PolicyDocument;
  readonly profiles: readonly { readonly profile: SecurityProfile; readonly fingerprint: () => string }[];
}

interface RememberedPolicy {
  readonly key: string;
  readonly text: string;
  readonly answers: readonly (readonly [question: string, answer: string | null])[];
  readonly policy: CompiledPolicy;
}

const REMEMBERED_POLICIES = 64;
const remembered: RememberedPolicy[] = [];

class RecordingFilesystem implements PolicyFilesystem {
  readonly answers: (readonly [string, string | null])[] = [];

  constructor(private readonly files: PolicyFilesystem) {}

  private noted<T>(question: string, answer: T, text: string | null): T {
    this.answers.push([question, text]);
    return answer;
  }

  read(path: string): string | null {
    const answer = this.files.read(path);
    return this.noted(`r${path}`, answer, answer);
  }

  isDirectory(path: string): boolean {
    const answer = this.files.isDirectory(path);
    return this.noted(`d${path}`, answer, String(answer));
  }

  list(path: string): readonly string[] {
    const answer = this.files.list(path);
    return this.noted(`l${path}`, answer, answer.join('/'));
  }
}

function answerNow(files: PolicyFilesystem, question: string): string | null {
  const path = question.slice(1);
  if (question.startsWith('r')) return files.read(path);
  return question.startsWith('d') ? String(files.isDirectory(path)) : files.list(path).join('/');
}

const spelled = (_key: string, value: unknown): unknown => (value instanceof Set ? [...value].sort() : value instanceof Map ? [...value] : value);

function fingerprintOf(profile: PolicyProfile, { variables, aliases }: PolicyDocument): string {
  const text = JSON.stringify(profile, spelled);
  return JSON.stringify([text, text.includes('@{') ? [...variables] : [], aliases]);
}

export interface PolicyRequest {
  readonly text: string;
  readonly path: string | null;
  readonly directories: readonly string[];
  readonly forceComplain: boolean;
}

export function readPolicy(files: PolicyFilesystem, request: PolicyRequest): PolicyDocument {
  return new PolicyParser({ text: request.text, path: request.path, forceComplain: request.forceComplain, source: new SearchedPolicySource(files, request.directories) }).parse();
}

export function compiledPolicyOf(files: PolicyFilesystem, request: PolicyRequest): CompiledPolicy {
  const key = JSON.stringify([request.path, request.directories, request.forceComplain]);
  const known = remembered.find((entry) => entry.key === key && entry.text === request.text
    && entry.answers.every(([question, answer]) => answerNow(files, question) === answer));
  if (known !== undefined) return known.policy;
  const recording = new RecordingFilesystem(files);
  const document = readPolicy(recording, request);
  const profiles = compilePolicy(document);
  const policy: CompiledPolicy = {
    document, profiles: profiles.map((profile, at) => ({ profile, fingerprint: () => fingerprintOf(document.profiles[at], document) })),
  };
  remembered.unshift({ key, text: request.text, answers: recording.answers, policy });
  remembered.length = Math.min(remembered.length, REMEMBERED_POLICIES);
  return policy;
}
