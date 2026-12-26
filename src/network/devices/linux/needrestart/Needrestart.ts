import { emit, outputOf, type ToolOutput } from '../kerberos/Krb5ToolOutput';
import { checkKernel, imagesToScan, KERNEL_ABI_UPGRADE, KERNEL_CURRENT, KERNEL_UNKNOWN, KERNEL_VERSION_UPGRADE, type KernelDisk, type KernelVerdict } from './KernelCheck';
import { ConfigSyntaxError, defaultConfig, readConfig, type ConfigFiles, type OverrideRule, type RestartMode } from './NeedrestartConfig';
import { LICENSE, USAGE, VERSION } from './NeedrestartTexts';
import { DebconfUi, naturally, SilentUi, StdioUi, type NeedrestartDialogue, type NeedrestartUi } from './NeedrestartUi';

export interface ScannedProcess {
  readonly pid: number;
  readonly ppid: number;
  readonly uid: number;
  readonly name: string;
}

export interface NeedrestartHost extends ConfigFiles {
  readonly uid: number;
  readonly terminal: boolean;
  readonly columns: number;
  readonly environment: Readonly<Record<string, string>>;
  readonly kernel: { readonly release: string; readonly version: string };
  readonly disk: KernelDisk;
  isDirectory(path: string): boolean;
  isExecutable(path: string): boolean;
  processes(): readonly ScannedProcess[];
  executableLink(pid: number): string | null;
  maps(pid: number): string;
  inodeAt(path: string): number | null;
  run(words: readonly string[]): { readonly output: string; readonly status: number };
}

const CONFIG = '/etc/needrestart/needrestart.conf';
const OPTIONS_WITH_VALUE = 'crmftu';
const FLAGS = 'vnbklpqw';
const DELETED = / \(deleted\)$/;
const STDIO = 'NeedRestart::UI::stdio';
const DEBCONF = 'NeedRestart::UI::Debconf';
const MANAGER = 'systemd-manager';
const NO_SUCH_FILE = 2;

const byLowerCase = (a: string, b: string): number => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0);

class Finished extends Error {
  constructor(readonly status: number) { super(`exit ${status}`); }
}

interface Nagios {
  text: string;
  status: number;
  value: string;
}

const NAGIOS_STATES = ['OK', 'WARN', 'CRIT', 'UNKN'];
const NAGIOS_DEFAULTS: Readonly<Record<string, number>> = { services: 1, kernel: 2, ucode: 2, sessions: 2, containers: 1 };
const unknownState = (): Nagios => ({ text: 'unknown', status: 3, value: 'U' });
const severity = ({ text, status }: Nagios): string => `${text}${status === 1 ? ' (!)' : status === 2 ? ' (!!)' : ''}`;

export class Needrestart {
  readonly output: ToolOutput = outputOf();

  private readonly options = new Map<string, string>();
  private readonly config = defaultConfig();
  private readonly restarts = new Set<string>();
  private readonly hints: string[] = [];
  private mode: RestartMode = 'i';
  private uiMode = 'a';
  private verbosity = 1;
  private ui: NeedrestartUi = new SilentUi();
  private combined: string[] = [];

  constructor(private readonly host: NeedrestartHost, private readonly args: readonly string[]) {}

  *run(): NeedrestartDialogue<void> {
    try {
      yield* this.body();
    } catch (error) {
      if (error instanceof Finished) this.output.exitCode = error.status;
      else if (error instanceof ConfigSyntaxError) this.fail(error.message);
      else throw error;
    }
  }

  private say(text: string): void { emit(this.output, 'stdout', text); }
  private complain(text: string): void { emit(this.output, 'stderr', text); }
  private debug(text: string, prefix = '[main]'): void { if (this.verbosity > 1) this.complain(`${prefix} ${text}\n`); }
  private fail(text: string): void { this.complain(text); this.output.exitCode = 255; }
  private die(text: string, status = 255): never { this.complain(text); throw new Finished(status); }
  private has(option: string): boolean { return this.options.has(option); }
  private scalar(name: string): string { return this.config.scalars.get(name) ?? ''; }
  private isOn(name: string): boolean { return !['', '0'].includes(this.scalar(name)); }
  private lists(name: string, text: string): boolean { return (this.config.lists.get(name) ?? []).some((pattern) => pattern.test(text)); }

  private readOptions(): void {
    const words = [...this.args];
    let understood = true;
    while (words.length > 0) {
      const word = words[0];
      if (word === '--') break;
      if (word === '--help' || word === '--version') {
        this.say(LICENSE);
        if (word === '--help') this.say(USAGE);
        throw new Finished(0);
      }
      if (!/^-./.test(word)) break;
      words.shift();
      for (let at = 1; at < word.length; at++) {
        const letter = word[at];
        if (OPTIONS_WITH_VALUE.includes(letter)) {
          this.options.set(letter, word.slice(at + 1) || (words.shift() ?? ''));
          break;
        }
        if (FLAGS.includes(letter)) this.options.set(letter, '1');
        else {
          this.complain(`Unknown option: ${letter}\n`);
          understood = false;
        }
      }
    }
    if (understood) return;
    this.say(USAGE);
    throw new Finished(1);
  }

  private configure(): void {
    const { host } = this;
    const file = this.options.get('c') ?? CONFIG;
    const readable = host.read(file) !== null;
    const batch = this.has('b');
    if (!readable && !batch) this.die(`ERROR: Could not read config file '${file}'!\n`, NO_SUCH_FILE);
    if (this.has('q')) this.config.scalars.set('verbosity', '0');
    else if (this.has('v')) this.config.scalars.set('verbosity', '2');
    this.verbosity = Number(this.scalar('verbosity'));
    const evaluating = (path: string): void => { this.verbosity = Number(this.scalar('verbosity')); this.debug(`eval ${path}`); };
    evaluating(file);
    if (readable) readConfig(host, file, this.config, evaluating);
    this.verbosity = Number(this.scalar('verbosity'));
    if (this.verbosity > 1) this.config.scalars.set('ui', STDIO);
    if (!host.isDirectory(this.scalar('hook_d')) && !batch) this.die(`Hook directory '${this.scalar('hook_d')}' is invalid!\n`);
    const noninteractive = this.noninteractive();
    const mode = this.options.get('r') ?? host.environment.NEEDRESTART_MODE ?? this.scalar('restart');
    if (!/^[lia]$/.test(mode)) this.die(`ERROR: Unknown restart option '${mode}'!\n`);
    const terminal = host.terminal && !(mode === 'i' && noninteractive);
    this.uiMode = this.options.get('m') ?? this.scalar('ui_mode');
    if (!/^[ea]$/.test(this.uiMode)) this.die(`ERROR: Unknown UI mode '${this.uiMode}'!\n`);
    this.mode = (!terminal && mode === 'i') || this.uiMode === 'e' ? 'l' : mode as RestartMode;
    if (this.has('p')) this.options.set('b', '1');
    this.debug(`needrestart v${VERSION}`);
    if (host.uid !== 0 && this.has('p')) {
      this.say('UNKN - This plugin needs to be run as root!\n');
      throw new Finished(3);
    }
    this.debug(`running in ${host.uid === 0 ? 'root' : 'user'} mode`);
    this.ui = this.chooseUi(terminal, noninteractive);
    if (this.has('k') || this.has('l') || this.has('w')) return;
    this.options.set('l', '1');
    if (host.uid !== 0) return;
    this.options.set('k', '1');
    if (this.isOn('ucodehints')) this.options.set('w', '1');
  }

  private noninteractive(): boolean { return (this.options.get('f') ?? this.host.environment.DEBIAN_FRONTEND) === 'noninteractive'; }

  private chooseUi(terminal: boolean, noninteractive: boolean): NeedrestartUi {
    const { host } = this;
    const available = host.uid === 0 ? [DEBCONF, STDIO] : [STDIO];
    const asked = this.options.get('u');
    if (asked === '?') {
      this.complain(`${['Available UI packages:', ...available].join('\n\t')}\n`);
      throw new Finished(0);
    }
    if (this.has('b')) return new SilentUi();
    const wanted = asked ?? (this.config.scalars.get('ui') || undefined);
    const screen = {
      columns: host.columns, terminal: host.terminal, out: (text: string) => this.say(text), err: (text: string) => this.complain(text),
    };
    const chosen = !terminal ? STDIO : wanted !== undefined && available.includes(wanted) ? wanted : available[0];
    this.debug(`Using UI '${chosen}'...`);
    return chosen === STDIO ? new StdioUi(screen, this.verbosity, !noninteractive) : new DebconfUi(screen, this.verbosity, !noninteractive);
  }

  private *body(): NeedrestartDialogue<void> {
    this.readOptions();
    this.configure();
    const { host } = this;
    const detects = (kind: string): boolean => host.run(['/usr/bin/systemd-detect-virt', `--${kind}`, '--quiet']).status === 0;
    const [virtual, contained] = [detects('vm'), detects('container')];
    this.debug('systemd detected');
    if (virtual) this.debug('vm detected');
    if (contained) this.debug('container detected');
    const [batch, nagios] = [this.has('b'), this.has('p')];
    if (batch && !nagios) this.say(`NEEDRESTART-VER: ${VERSION}\n`);
    const [kernel, microcode, services, containers, sessions] = [unknownState(), unknownState(), unknownState(), unknownState(), unknownState()];
    if (this.has('l')) this.scan();
    for (const service of [...this.restarts]) {
      if (!this.lists('blacklist_rc', service)) continue;
      this.debug(`${service} is blacklisted -> ignored`);
      this.restarts.delete(service);
    }
    if (contained) {
      this.debug('inside container, skipping kernel checks');
      this.options.delete('k');
    }
    if (contained || virtual) {
      this.debug('inside container or vm, skipping microcode checks');
      this.options.delete('w');
    }
    if (this.has('k') && (this.isOn('kernelhints') || batch)) yield* this.reportKernel(kernel);
    if (this.has('w')) this.reportMicrocode();
    if (this.has('l') && host.uid === 0) {
      yield* this.reportServices(services);
      this.reportNone('No containers need to be restarted.', containers);
      this.reportNone('No user sessions are running outdated binaries.', sessions);
      this.reportNone('No VM guests are running outdated hypervisor (qemu) binaries on this host.', unknownState());
    }
    const last = this.hints.pop();
    if (last !== undefined) yield* this.ui.announceHint(`${this.hints.length > 0 ? `${this.hints.join(', ')} and ` : ''}${last}`);
    if (nagios) this.reportNagios({ kernel, microcode, services, containers, sessions });
  }

  private isObsolete(pid: number, executable: string): boolean {
    if (DELETED.test(executable)) {
      this.debug(`#${pid} uses obsolete binary ${executable.replace(DELETED, '')}`);
      return true;
    }
    if (this.lists('blacklist', executable)) return false;
    for (const line of this.host.maps(pid).split('\n')) {
      const { mode, inode, path } = /^\S+\s+(?<mode>\S+)\s+\S+\s+\S+\s+(?<inode>\d+)\s+(?<path>.+)$/.exec(line)?.groups ?? {};
      if (path === undefined || inode === '0' || !mode.includes('x') || this.lists('blacklist_mappings', path)) continue;
      if (DELETED.test(path)) {
        this.debug(`#${pid} uses deleted ${path.replace(DELETED, '')}`);
        return true;
      }
      if (this.scalar('skip_mapfiles') === '1') continue;
      const onDisk = this.host.inodeAt(path);
      if (onDisk === null ? this.scalar('skip_mapfiles') === '0' : onDisk !== Number(inode)) {
        this.debug(`#${pid} uses ${onDisk === null ? 'non-existing' : 'obsolete'} ${path}`);
        return true;
      }
    }
    return false;
  }

  private scan(): void {
    const { host } = this;
    const candidates = new Map<number, string>();
    this.ui.scanning('Scanning processes...');
    const processes = host.processes();
    for (const { pid, ppid, uid } of processes) {
      if (host.uid !== 0 && uid !== host.uid) continue;
      const link = host.executableLink(pid);
      if (link === null || !this.isObsolete(pid, link) || this.lists('blacklist', link.replace(DELETED, ''))) continue;
      if (ppid === pid || ppid <= 1 || host.uid !== 0) {
        if (host.uid === 0) this.debug(`#${pid} is not a child`);
        candidates.set(pid, link);
        continue;
      }
      this.debug(`#${pid} is a child of #${ppid}`);
      const parent = host.executableLink(ppid);
      if (parent !== null && !candidates.has(ppid)) candidates.set(ppid, parent);
    }
    if (candidates.size === 0) return;
    if (host.uid !== 0) {
      this.reportOwnProcesses(processes.filter(({ pid }) => candidates.has(pid)));
      return;
    }
    this.ui.scanning('Scanning candidates...');
    for (const [pid, link] of [...candidates].sort(([a], [b]) => a - b)) {
      const executable = link.replace(DELETED, '');
      this.debug(`#${pid} exe => ${executable}`);
      if (!this.lists('blacklist', executable)) this.attribute(pid, executable);
    }
  }

  private attribute(pid: number, executable: string): void {
    const { host } = this;
    if (pid === 1 && /^(\/usr)?\/lib\/systemd\/systemd/.test(executable)) {
      this.debug(`#${pid} is systemd manager`);
      this.restarts.add(MANAGER);
      return;
    }
    this.debug('trying systemctl status');
    const unit = /([^\s]+\.service)( |$)/.exec(host.run(['systemctl', '-n', '0', '--full', 'status', String(pid)]).output.split('\n')[0])?.[1];
    if (unit !== undefined) {
      this.debug(`#${pid} is ${unit}`);
      this.restarts.add(unit);
      this.restarts.delete(unit.replace(/\.service$/, ''));
      return;
    }
    const owners = host.run(['dpkg-query', '--search', executable]).output.split('\n').flatMap((line) => (
      line.endsWith(`: ${executable}`) ? line.slice(0, line.indexOf(': ')).split(', ') : []));
    for (const owner of owners) {
      this.debug(`#${pid} package: ${owner}`);
      const scripts = host.run(['dpkg-query', '--listfiles', owner]).output.split('\n')
        .flatMap((path) => (path.startsWith('/etc/init.d/') && host.isExecutable(path) ? [path.slice('/etc/init.d/'.length)] : []));
      for (const script of scripts) {
        if (this.restarts.has(`${script}.service`)) this.debug(`#${pid} rc.d script ${script} seems to be superseded by ${script}.service`);
        else this.restarts.add(script);
      }
    }
  }

  private reportOwnProcesses(processes: readonly ScannedProcess[]): void {
    const pidsByName = new Map<string, number[]>();
    for (const { pid, name } of processes) pidsByName.set(name, [...(pidsByName.get(name) ?? []), pid]);
    const names = [...pidsByName.keys()].sort(naturally);
    if (this.has('b')) {
      for (const name of names) this.say(`NEEDRESTART-PID: ${name}=${pidsByName.get(name)!.join(',')}\n`);
      return;
    }
    this.ui.notice('Your outdated processes:');
    this.ui.notice(names.map((name) => `${name}[${pidsByName.get(name)!.join(', ')}]`).join(', '));
  }

  private nagiosStatus(kind: string): number { return Number(this.config.scalars.get(`nagios-status.${kind}`) ?? NAGIOS_DEFAULTS[kind]); }

  private *reportKernel(nagios: Nagios): NeedrestartDialogue<void> {
    const { host, ui } = this;
    const { release } = host.kernel;
    const images = imagesToScan(host.disk, new RegExp(this.config.scalars.get('kernelfilter') ?? '.'));
    ui.scanning('Scanning linux images...');
    const verdict = checkKernel(host.disk, images, host.kernel, (text) => this.debug(text, '[Kernel/Linux]'));
    if (this.has('p')) {
      Object.assign(nagios, this.kernelForNagios(verdict, release));
      return;
    }
    if (this.has('b')) {
      this.say(`NEEDRESTART-KCUR: ${release}\n`);
      if (verdict.expected !== null) this.say(`NEEDRESTART-KEXP: ${verdict.expected}\n`);
      this.say(`NEEDRESTART-KSTA: ${verdict.result}\n`);
      return;
    }
    const easy = this.uiMode === 'e';
    if (verdict.expected === null) {
      ui.gap();
      ui.notice('Failed to retrieve available kernel versions.');
    } else if (verdict.result === KERNEL_CURRENT) {
      if (easy) return;
      ui.gap();
      ui.notice('Running kernel seems to be up-to-date.');
    } else {
      const abiOnly = verdict.result === KERNEL_ABI_UPGRADE;
      if (easy) this.hints.push('an outdated kernel image');
      if (Number(this.scalar('kernelhints')) >= 0) {
        yield* ui.announceKernel({ running: release, expected: verdict.expected, abiOnly });
        return;
      }
      ui.gap();
      ui.notice(abiOnly ? `The currently running kernel version is ${release} and there is an ABI compatible upgrade pending.`
        : `The currently running kernel version is ${release} which is not the expected kernel version ${verdict.expected}.`);
    }
  }

  private kernelForNagios({ result, expected }: KernelVerdict, release: string): Nagios {
    if (result === KERNEL_UNKNOWN) return { ...unknownState(), text: release };
    const status = result === KERNEL_CURRENT ? 0 : this.nagiosStatus('kernel');
    const text = result === KERNEL_VERSION_UPGRADE ? `${release}!=${expected}` : release;
    return { text: severity({ text, status, value: '' }), status, value: result === KERNEL_CURRENT ? '0' : result === KERNEL_ABI_UPGRADE ? '1' : '2' };
  }

  private reportMicrocode(): void {
    if (this.has('b')) {
      if (!this.has('p')) this.say('NEEDRESTART-UCSTA: 0\n');
      return;
    }
    this.ui.gap();
    this.ui.notice('Failed to check for processor microcode upgrades.');
  }

  private reportNone(text: string, nagios: Nagios): void {
    this.ui.gap();
    if (this.uiMode !== 'e') this.ui.notice(text);
    Object.assign(nagios, { text: 'none', status: 0, value: '0' });
  }

  private refusesRestart(service: string): boolean {
    const refused = this.host.run(['systemctl', 'show', '--property=RefuseManualStop', service]).output.startsWith('RefuseManualStop=yes');
    if (refused) this.debug(`systemd refuses restarts of ${service}`);
    return refused;
  }

  private restartCommand(service: string, combines: boolean): string[] {
    const own = `${this.scalar('restart_d')}/${service}`;
    if (this.host.isExecutable(own)) {
      this.debug(`using restart.d file ${service}`);
      return [own];
    }
    const unit = service.endsWith('.service') ? service : `${service}.service`;
    if (!combines && !this.isOn('systemctl_combine')) return ['systemctl', 'restart', unit];
    this.combined.push(unit);
    return [];
  }

  private showCommand(words: readonly string[], runs: boolean): void {
    if (words.length === 0) return;
    this.ui.command(` ${words.join(' ')}`);
    if (!runs) return;
    const { output } = this.host.run(words);
    if (output !== '') this.say(output.endsWith('\n') ? output : `${output}\n`);
  }

  private showCombined(runs: boolean): void {
    if (this.combined.length > 0) this.showCommand(['systemctl', 'restart', ...this.combined], runs);
    this.combined = [];
  }

  private showLeftovers(deferred: readonly string[], refused: readonly string[], combines: boolean, spaced: boolean): void {
    if (deferred.length > 0) {
      if (spaced) this.ui.gap();
      this.ui.notice('Service restarts being deferred:');
      for (const service of [...deferred].sort()) this.showCommand(this.restartCommand(service, combines), false);
      this.showCombined(false);
    }
    if (refused.length > 0) {
      if (spaced) this.ui.gap();
      this.ui.notice('Service restarts being refused by systemd:');
      for (const service of [...refused].sort()) this.ui.command(` ${service}`);
    }
  }

  private *reportServices(nagios: Nagios): NeedrestartDialogue<void> {
    if (this.restarts.size === 0) {
      this.reportNone('No services need to be restarted.', nagios);
      return;
    }
    const { ui } = this;
    ui.gap();
    const services = [...this.restarts].sort(byLowerCase);
    const overrides: readonly OverrideRule[] = this.config.overrides.get('override_rc') ?? [];
    const answersNo = this.isOn('defno') || this.has('n');
    if (this.uiMode === 'e' && this.mode !== 'i') {
      this.hints.push('outdated binaries');
      return;
    }
    if (this.has('b')) {
      const state = { text: String(services.length), status: this.nagiosStatus('services'), value: String(services.length) };
      Object.assign(nagios, { ...state, text: severity(state) });
      if (!this.has('p')) for (const service of services) this.say(`NEEDRESTART-SVC: ${service}\n`);
      return;
    }
    const refused = services.filter((service) => this.refusesRestart(service));
    const restartable = services.filter((service) => !refused.includes(service));
    if (this.mode === 'i') {
      const deferred = new Set(restartable);
      ui.notice('Restarting services...');
      yield* ui.chooseServices({ heading: 'Services to be restarted:', answersNo, services: restartable, overrides }, (service) => {
        deferred.delete(service);
        this.showCommand(this.restartCommand(service, true), true);
      });
      this.showCombined(true);
      this.showLeftovers([...deferred], refused, false, false);
      return;
    }
    const runs = this.mode === 'a';
    ui.notice(runs ? 'Restarting services...' : 'Services to be restarted:');
    const deferred: string[] = [];
    for (const service of restartable) {
      const wanted = overrides.find((rule) => rule.pattern.test(service))?.restart ?? !answersNo;
      if (wanted) this.showCommand(this.restartCommand(service, runs), runs);
      else deferred.push(service);
    }
    this.showCombined(runs);
    this.showLeftovers(deferred, refused, false, true);
  }

  private reportNagios(states: Readonly<Record<'kernel' | 'microcode' | 'services' | 'containers' | 'sessions', Nagios>>): void {
    const rows: Array<readonly [asked: boolean, name: string, state: Nagios, thresholds: string]> = [
      [this.has('k'), 'Kernel', states.kernel, '0;;0;2'], [this.has('w'), 'Microcode', states.microcode, '0;;0;1'],
      [this.has('l'), 'Services', states.services, ';0;0'], [this.has('l'), 'Containers', states.containers, ';0;0'], [this.has('l'), 'Sessions', states.sessions, '0;;0'],
    ];
    const shown = rows.filter(([asked]) => asked);
    const worst = Math.max(...shown.map(([, , state]) => state.status));
    this.say(`${NAGIOS_STATES[worst]} - ${shown.map(([, name, state]) => `${name}: ${state.text}`).join(', ')}|`
      + `${shown.filter(([, , state]) => state.status !== 3).map(([, name, state, thresholds]) => `${name}=${state.value};${thresholds}`).join(' ')}\n`);
    if (this.restarts.size > 0) this.say(`Services:${[...this.restarts].sort().map((service) => `\n- ${service}`).join('')}\n`);
    throw new Finished(worst);
  }
}
