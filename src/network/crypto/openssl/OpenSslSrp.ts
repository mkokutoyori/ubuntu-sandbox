import { beToBig } from '@/crypto/rsa';
import { fromSrpBase64, srpGroup, srpVerifier, toSrpBase64, type SrpGroup } from '@/crypto/srp';
import { readTable, saveTable, type TextTable } from './CertificateIndex';
import { CommandSession, resultOf } from './CommandSession';
import { configString, missingConfigValue, readConfiguration, type ConfigFile } from './OpenSslConfig';
import { OPENSSL_DEFAULT_CONFIG } from './OpenSslConfigFile';
import { printErrors, UI_INTERRUPTED, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { passPhraseFailure, passPhraseSource } from './OpenSslKeys';
import { parseCommandLine, type CommandLine } from './OpenSslOptions';
import { SRP_OPTIONS } from './UtilityOptionTables';

const ACTIONS = ['add', 'delete', 'modify', 'list'] as const;
type Action = typeof ACTIONS[number];

const BASE_SECTION = 'srp';
const SALT_LENGTH = 20;
const [TYPE, VERIFIER, SALT, USER, GROUP, INFORMATION] = [0, 1, 2, 3, 4, 5];
const GROUP_TYPE = 'I';
const ABSENT = '<NULL>';

const SHORTEST_PASS_PHRASE = 4;
const TOO_SHORT: QueuedError = {
  code: 0x14000065, library: 'UI routines', routine: 'UI_set_result_ex', reason: 'result too small', file: '../crypto/ui/ui_lib.c', line: 884,
  data: 'You must type in 4 to 1023 characters',
};

interface ChosenGroup { readonly generator: string | null; readonly prime: string | null }
interface Verifier { readonly group: string; readonly salt: string; readonly verifier: string }

function parametersOf({ generator, prime }: ChosenGroup): (Pick<SrpGroup, 'prime' | 'generator'> & { readonly name: string }) | null {
  if (prime === null) {
    const known = srpGroup(generator);
    return known === undefined ? null : { ...known, name: known.id };
  }
  const [n, g] = [fromSrpBase64(prime), fromSrpBase64(generator ?? '')];
  return n === null || g === null ? null : { prime: beToBig(n), generator: beToBig(g), name: '*' };
}

function createdVerifier(user: string, passPhrase: string, group: ChosenGroup, salt: Uint8Array | null): Verifier | null {
  const parameters = parametersOf(group);
  if (parameters === null || salt === null) return null;
  return { group: parameters.name, salt: toSrpBase64(salt), verifier: toSrpBase64(srpVerifier(user, passPhrase, salt, parameters)) };
}

class SrpCommand extends CommandSession {
  private readonly level: number;
  private table: TextTable = { rows: [], uniqueSubject: true };
  private failures = 0;
  private changed = false;
  private readonly uninformed = new Set<readonly string[]>();
  private readonly pending: QueuedError[] = [];
  private group: ChosenGroup = { generator: null, prime: null };

  constructor(private readonly host: OpenSslHost, private readonly line: CommandLine) {
    super();
    this.level = line.values('verbose').length;
  }

  run(): OpenSslResult {
    const action = this.action();
    const { line, host } = this;
    if (line.has('srpvfile') && line.has('config')) return this.end('-srpvfile and -configfile cannot be specified together.');
    if (action === null) return this.usage('Exactly one of the options -add, -delete, -modify -list must be specified.');
    if (action !== 'list' && line.rest.length === 0) return this.usage('Need at least one user.');
    if ((line.has('passin') || line.has('passout')) && line.rest.length !== 1) return this.usage('-passin, -passout arguments only valid with one user.');
    const [current, chosen] = [this.passPhrase('passin'), this.passPhrase('passout')];
    const path = line.value('srpvfile') ?? this.configuredFile();
    this.detail(1, `Trying to read SRP verifier file "${path}"`);
    const read = readTable(host, path, true);
    if (read.ok === false) return this.end(read.error.replace(/^\n/, ''));
    this.table = read.value;
    this.chooseGroup();
    this.detail(2, 'Starting user processing');
    this.process(action, current, chosen);
    this.detail(1, 'User procession done.');
    if (this.changed) this.update(path);
    return this.finish(this.failures === 0 ? 0 : 1);
  }

  private action(): Action | null {
    const given = this.line.inOrder().filter(([name]) => (ACTIONS as readonly string[]).includes(name));
    if (given.length > 1) this.usage(`${this.line.prog}: Only one of -add/-delete/-modify/-list`);
    return (given[0]?.[0] as Action | undefined) ?? null;
  }

  private detail(level: number, ...texts: readonly string[]): void {
    if (this.level >= level) this.say(...texts);
  }

  private finish(status: number, queue: readonly QueuedError[] = []): OpenSslResult {
    if (this.failures > 0) this.detail(1, `User errors ${this.failures}.`);
    this.detail(1, `SRP terminating with code ${status}.`);
    const errors = [...this.pending, ...queue];
    if (status !== 0 && errors.length > 0) this.say(printErrors(this.host, errors));
    return { output: '', stderr: this.messages.join('\n'), exitCode: status };
  }

  private end(message: string, queue: readonly QueuedError[] = []): never {
    this.say(message);
    const { stderr } = this.finish(1, queue);
    this.messages.splice(0, this.messages.length, stderr);
    return this.refuse('');
  }

  private usage(message: string): never {
    return this.end(`${message}\n${this.line.prog}: Use -help for summary.`);
  }

  private passPhrase(option: 'passin' | 'passout'): string | null {
    const given = this.line.value(option);
    const read = passPhraseSource(this.host, given);
    return read.ok === false ? this.end(passPhraseFailure(this.host, given!, 'Error getting passwords', read.error)) : read.value;
  }

  private configuredFile(): string {
    const path = this.line.value('config') ?? OPENSSL_DEFAULT_CONFIG;
    this.detail(1, `Using configuration from ${path}`);
    const read = readConfiguration(this.host, 'srp', path);
    if (read.ok === false) return this.end(read.error);
    let section = this.line.value('name');
    if (section === undefined) {
      this.detail(1, `trying to read default_srp in ${BASE_SECTION}`);
      section = this.setting(read.value, BASE_SECTION, 'default_srp');
    }
    this.detail(1, `trying to read srpvfile in section "${section}"`);
    return this.setting(read.value, section, 'srpvfile');
  }

  private setting(config: ConfigFile, section: string, name: string): string {
    return configString(config, section, name) ?? this.end(`variable lookup failed for ${section}::${name}`, [missingConfigValue(section, name)]);
  }

  private chooseGroup(): void {
    const { rows } = this.table;
    const requested = this.line.value('gn') ?? null;
    const groups = rows.filter((row) => row[TYPE][0] === GROUP_TYPE);
    if (this.level > 1) groups.forEach((row) => this.show('g N entry', row));
    this.detail(1, 'Database initialised');
    const row = requested === null ? undefined : groups.find((candidate) => candidate[USER] === requested);
    if (row !== undefined) {
      if (this.level > 1) this.show('Default g and N', row);
      this.group = { generator: row[SALT], prime: row[VERIFIER] };
      return;
    }
    if (groups.length > 0 && rows.indexOf(groups[groups.length - 1]) > 0 && srpGroup(requested) === undefined) this.end(`No g and N value for index "${requested}"`);
    this.detail(1, 'Database has no g N information.');
  }

  private show(title: string, row: readonly string[]): void {
    const shown = this.uninformed.has(row) ? [...row.slice(0, INFORMATION), ABSENT] : row;
    this.say(`${title} "${row[USER]}"`, ...shown.map((field, index) => `  ${index} = "${field}"`));
  }

  private showUser(row: readonly string[]): void {
    if (row[TYPE][0] === GROUP_TYPE) return;
    this.show('User entry', row);
    const group = this.groupRow(row[GROUP]);
    if (group !== undefined) this.show('g N entry', group);
  }

  private groupRow(name: string): string[] | undefined {
    return this.table.rows.find((row) => row[TYPE][0] === GROUP_TYPE && row[USER] === name);
  }

  private process(action: Action, current: string | null, chosen: string | null): void {
    if (action === 'list') this.listEveryone();
    for (const user of this.line.rest) {
      this.detail(2, `Processing user "${user}"`);
      const row = this.table.rows.find((candidate) => candidate[TYPE][0] !== GROUP_TYPE && candidate[USER] === user);
      if (row !== undefined && (this.level > 0 || action === 'list')) this.showUser(row);
      if (action === 'list' && row === undefined) this.fault(`user "${user}" does not exist, ignored. t`);
      else if (action === 'add') this.add(user, row, chosen);
      else if (action === 'modify') this.modify(user, row, current, chosen);
      else if (action === 'delete') this.revoke(user, row);
    }
  }

  private listEveryone(): void {
    this.say('List all users');
    this.table.rows.forEach((row) => this.showUser(row));
  }

  private fault(message: string): void {
    this.say(message);
    this.failures++;
  }

  private add(user: string, row: string[] | undefined, passPhrase: string | null): void {
    this.changed = true;
    if (row !== undefined) {
      this.say(`user "${user}" reactivated.`);
      row[TYPE] = 'V';
      return;
    }
    const group = this.group.prime === null ? { generator: this.line.value('gn') ?? null, prime: null } : this.group;
    const made = this.created(user, passPhrase, group, 'operation abandoned .');
    const added = ['v', made.verifier, made.salt, user, made.group, this.line.value('userinfo') ?? ''];
    if (!this.line.has('userinfo')) this.uninformed.add(added);
    this.table.rows.push(added);
  }

  private modify(user: string, row: string[] | undefined, current: string | null, chosen: string | null): void {
    if (row === undefined) return this.fault(`user "${user}" does not exist, operation ignored.`);
    if (row[TYPE][0] === 'v') return this.fault(`user "${user}" already updated, operation ignored.`);
    if (row[TYPE][0] === 'V') {
      this.detail(1, `Verifying password for user "${user}"`);
      if (!this.verified(user, row, current)) this.abandon(`Invalid password for user "${user}", operation abandoned.`);
    }
    this.detail(1, `Password for user "${user}" ok.`);
    const made = this.created(user, chosen, this.group, 'operation abandoned.');
    [row[TYPE], row[VERIFIER], row[SALT], row[GROUP]] = ['v', made.verifier, made.salt, made.group];
    row[INFORMATION] = this.line.value('userinfo') ?? row[INFORMATION];
    this.changed = true;
  }

  private revoke(user: string, row: string[] | undefined): void {
    if (row === undefined) return this.fault(`user "${user}" does not exist, operation ignored. t`);
    this.say(`user "${user}" revoked. t`);
    row[TYPE] = 'R';
    this.changed = true;
  }

  private abandon(message: string): never {
    this.failures++;
    return this.end(message);
  }

  private typed(user: string, passPhrase: string | null, entries: number): string | null {
    if (passPhrase !== null && passPhrase.length < SHORTEST_PASS_PHRASE) this.pending.push(...Array.from({ length: entries }, () => TOO_SHORT));
    if (passPhrase === null) this.say(`Enter pass phrase for ${user}:`, 'User interface error', printErrors(this.host, [UI_INTERRUPTED]));
    return passPhrase === null || passPhrase.length < SHORTEST_PASS_PHRASE ? null : passPhrase;
  }

  private verified(user: string, row: readonly string[], current: string | null): boolean {
    const passPhrase = this.typed(user, current, 1);
    if (passPhrase === null) return false;
    const group: ChosenGroup = this.groupRow(row[GROUP]) === undefined ? { generator: row[GROUP], prime: null } : { generator: row[SALT], prime: row[VERIFIER] };
    this.detail(1, 'Validating', `   user="${user}"`, ` srp_verifier="${row[VERIFIER]}"`, ` srp_usersalt="${row[SALT]}"`, ` g="${group.generator ?? ABSENT}"`, ` N="${group.prime ?? ABSENT}"`);
    this.detail(2, `Pass ${passPhrase}`);
    const made = createdVerifier(user, passPhrase, group, fromSrpBase64(row[SALT]));
    if (made === null) this.say('Internal error validating SRP verifier');
    return made?.verifier === row[VERIFIER];
  }

  private created(user: string, given: string | null, group: ChosenGroup, outcome: string): Verifier {
    const passPhrase = this.typed(user, given, 2);
    let made: Verifier | null = null;
    if (passPhrase !== null) {
      this.detail(1, 'Creating', ` user="${user}"`, ` g="${group.generator ?? ABSENT}"`, ` N="${group.prime ?? ABSENT}"`);
      made = createdVerifier(user, passPhrase, group, this.host.randomBytes(SALT_LENGTH));
      if (made === null) this.say('Internal error creating SRP verifier');
      this.detail(2, `gNid=${made?.group ?? ABSENT} salt ="${made?.salt ?? ABSENT}"`, ` verifier ="${made?.verifier ?? ABSENT}"`);
    }
    return made ?? this.abandon(`Cannot create srp verifier for user "${user}", ${outcome}`);
  }

  private update(path: string): void {
    for (const row of this.table.rows) {
      if (row[TYPE][0] !== 'v') continue;
      row[TYPE] = 'V';
      if (this.level > 0) this.showUser(row);
    }
    this.detail(1, 'Trying to update srpvfile.');
    const refusal = saveTable(this.host, path, this.table);
    if (refusal !== null) this.end(refusal);
    this.detail(1, 'Temporary srpvfile created.', 'srpvfile updated.');
  }
}

export function runSrp(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(SRP_OPTIONS, argv);
  return parsed.ok === false ? parsed.result : resultOf(() => new SrpCommand(host, parsed.line).run());
}
