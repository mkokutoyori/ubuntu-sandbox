import type { SelectionParameters } from '../../../ntp/ChronySelection';
import { globPaths, hasMagic, GlobAborted, type GlobFileSystem } from '../fs/Glob';
import { scanfDouble, scanfInt, scanfUnsigned, scanfUnsignedLong, strtod, utf8 } from '@/network/core/CRuntime';
import { inetPton4, inetPton6 } from '@/network/core/InetAton';
import {
  chronySelectOption, chronyWordCount, normalizeChronyLine, parseChronyAllowDeny, parseChronyLocal,
  parseChronyRefid, parseChronySourceLine, splitChronyWord, type ChronyAccessTarget, type ChronySource,
} from './ChronyCmdParse';

export const CHRONY_VERSION = '4.5';
export const CHRONYD_FEATURES = '+CMDMON +NTP +REFCLOCK +RTC +PRIVDROP +SCFILTER +SIGND +ASYNCDNS +NTS +SECHASH +IPV6 -DEBUG';

export function scanDoubles(text: string, count: number): number[] | null {
  const values: number[] = [];
  let rest = text;
  for (let i = 0; i < count; i++) {
    const scanned = strtod(rest);
    if (scanned === null) return null;
    values.push(scanned.value);
    rest = rest.slice(scanned.consumed);
  }
  return values;
}

export function scanDouble(text: string): number | null {
  return scanDoubles(text, 1)?.[0] ?? null;
}

export interface ChronyAccessDirective {
  readonly kind: 'allow' | 'deny' | 'cmdallow' | 'cmddeny';
  readonly target: ChronyAccessTarget;
  readonly includingChildren: boolean;
}

export interface ChronyRateLimit {
  readonly interval: number;
  readonly burst: number;
  readonly leak: number;
}

export interface ChronyMakestep {
  readonly seuilSec: number;
  readonly limite: number;
}

export interface ChronyNtsConf {
  readonly serverCerts: readonly string[];
  readonly serverKeys: readonly string[];
  readonly port: number;
  readonly processes: number;
  readonly maxConnections: number;
  readonly dumpDir: string;
  readonly ntpServer: string | null;
  readonly rotateSeconds: number;
  readonly refreshSeconds: number;
  readonly trustedCerts: readonly { readonly set: number; readonly path: string }[];
  readonly systemCerts: boolean;
}

export interface ChronyConf {
  readonly sources: readonly ChronySource[];
  readonly makestep: ChronyMakestep | null;
  readonly access: readonly ChronyAccessDirective[];
  readonly ratelimit: ChronyRateLimit | null;
  readonly driftfile: string;
  readonly leapsectz: string;
  readonly logdir: string;
  readonly logs: readonly string[];
  readonly keyfile: string;
  readonly rtcsync: boolean;
  readonly manual: boolean;
  readonly localStratum: number | null;
  readonly maxdistanceSec: number | null;
  readonly ntpPort: number;
  readonly acquisitionPort: number;
  readonly commandPort: number;
  readonly bindCommandAddresses: readonly string[];
  readonly commandRateLimit: ChronyRateLimit | null;
  readonly smooth: { maxFrequencyPpm: number; maxWanderPpm: number; leapOnly: boolean } | null;
  readonly localDistance: number;
  readonly localOrphan: boolean;
  readonly selection: Partial<SelectionParameters>;
  readonly maxUpdateSkewPpm: number | null;
  readonly maxSlewRatePpm: number | null;
  readonly maxChange: { offset: number; delay: number; ignore: number } | null;
  readonly logChangeSec: number;
  readonly nts: ChronyNtsConf;
  readonly sourceDirs: readonly string[];
  readonly acceptesSansEffet: readonly string[];
  readonly warnings: readonly string[];
  readonly fatal: string | null;
}

export interface ChronyConfFiles {
  readFile(path: string): string | null;
  readonly glob: GlobFileSystem;
}

export interface ChronyConfOptions {
  readonly file?: string;
  readonly files?: ChronyConfFiles;
}

const MAX_LINE_LENGTH = 2048;
const MAX_INCLUDE_LEVEL = 10;
const MAX_CONF_DIRS = 10;
const NTP_MAX_STRATUM = 16;
const NO_LONGER_SUPPORTED = new Set(['commandkey', 'generatecommandkey', 'linux_freq_scale', 'linux_hz']);
const LOG_NAMES = new Set(['rawmeasurements', 'measurements', 'selection', 'statistics', 'tracking', 'rtc', 'refclocks', 'tempcomp']);

const DEFAULT_NTS: ChronyNtsConf = {
  serverCerts: [], serverKeys: [], port: 4460, processes: 1, maxConnections: 100, dumpDir: '', ntpServer: null,
  rotateSeconds: 604800, refreshSeconds: 2419200, trustedCerts: [], systemCerts: true,
};

class ChronyConfFatal extends Error {}

function fgetsLines(text: string): string[] {
  const pieces = text.split('\n');
  const lines = pieces.map((piece, index) => (index < pieces.length - 1 ? `${piece}\n` : piece));
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function splitWords(line: string): string[] {
  return line.split(/[ \t\n\v\f\r]+/).filter((word) => word !== '');
}

function isIpAddress(text: string): boolean {
  return inetPton4(text) !== null || inetPton6(text) !== null;
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function searchChronyDirs(line: string, suffix: string, fs: GlobFileSystem): string[] | null {
  const dirs = splitWords(line);
  if (dirs.length < 1 || dirs.length > MAX_CONF_DIRS) return null;
  const found: string[] = [];
  for (const dir of dirs) {
    const matches = globPaths(fs, `${dir}/*${suffix}`);
    found.push(...(hasMagic(dir) ? matches : matches.map((path) => `${dir}/${basename(path)}`)));
  }
  const names = [...new Set(found.map(basename))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const chosen: string[] = [];
  for (const name of names) {
    const locations = found.filter((path) => basename(path) === name);
    for (const dir of dirs) {
      const hit = locations.find((path) => path.startsWith(dir) && dir.length + 1 + name.length === path.length);
      if (hit !== undefined) {
        chosen.push(hit);
        break;
      }
    }
  }
  return chosen;
}

export function readChronySourceFile(text: string): ChronySource[] {
  const sources: ChronySource[] = [];
  for (const line of fgetsLines(text)) {
    if (!line.endsWith('\n')) break;
    const normalized = normalizeChronyLine(line);
    if (normalized === '') continue;
    const [command, rest] = splitChronyWord(normalized);
    const genre = command.toLowerCase();
    if (genre !== 'server' && genre !== 'pool' && genre !== 'peer') continue;
    const source = parseChronySourceLine(genre, rest);
    if (source !== null) sources.push(source);
  }
  return sources;
}

class ChronyConfReader {
  readonly sources: ChronySource[] = [];
  readonly access: ChronyAccessDirective[] = [];
  readonly logs: string[] = [];
  readonly acceptesSansEffet: string[] = [];
  readonly warnings: string[] = [];
  readonly sourceDirs: string[] = [];
  readonly selection: Partial<SelectionParameters> = {};
  ratelimit: ChronyRateLimit | null = null;
  commandRateLimit: ChronyRateLimit | null = null;
  makestep: ChronyMakestep | null = null;
  driftfile = '';
  leapsectz = '';
  logdir = '';
  keyfile = '';
  rtcsync = false;
  manual = false;
  localStratum: number | null = null;
  localDistance = 1.0;
  localOrphan = false;
  maxdistanceSec: number | null = null;
  ntpPort = 123;
  acquisitionPort = -1;
  commandPort = 323;
  bindCommandAddress: string | null = null;
  smooth: ChronyConf['smooth'] = null;
  maxUpdateSkewPpm: number | null = null;
  maxSlewRatePpm: number | null = null;
  maxChange: ChronyConf['maxChange'] = null;
  logChangeSec = 1.0;
  readonly serverCerts: string[] = [];
  readonly serverKeys: string[] = [];
  readonly trustedCerts: { set: number; path: string }[] = [];
  readonly nts = { ...DEFAULT_NTS };

  private file: string | null = null;
  private lineNumber = 0;
  private command = '';
  private includeLevel = 0;

  constructor(private readonly files: ChronyConfFiles | null) {}

  readText(text: string, file: string | null): void {
    this.includeLevel++;
    if (this.includeLevel > MAX_INCLUDE_LEVEL) throw new ChronyConfFatal('Maximum include level reached');
    fgetsLines(text).forEach((line, index) => this.parseLine(file, index + 1, line));
    this.includeLevel--;
  }

  private readFile(path: string): void {
    if (this.files === null) return;
    if (this.files.glob.isDirectory(path)) {
      this.readText('', path);
      return;
    }
    const text = this.files.readFile(path);
    if (text === null) throw new ChronyConfFatal(`Could not open ${path} : No such file or directory`);
    this.readText(text, path);
  }

  private parseLine(file: string | null, lineNumber: number, line: string): void {
    this.file = file;
    this.lineNumber = lineNumber;
    if (utf8(line).length >= MAX_LINE_LENGTH) this.otherParseError('String too long');
    const normalized = normalizeChronyLine(line);
    if (normalized === '') return;
    const [command, rest] = splitChronyWord(normalized);
    this.command = command;
    const name = command.toLowerCase();
    const handler = this.handlers[name];
    if (handler !== undefined) handler(rest, normalized);
    else if (NO_LONGER_SUPPORTED.has(name)) this.warnings.push(`${command} directive is no longer supported`);
    else this.otherParseError('Invalid directive');
  }

  private where(): string {
    return this.file === null ? '' : ` in file ${this.file}`;
  }

  private commandParseError(): never {
    throw new ChronyConfFatal(`Could not parse ${this.command} directive at line ${this.lineNumber}${this.where()}`);
  }

  private otherParseError(message: string): never {
    throw new ChronyConfFatal(`${message} at line ${this.lineNumber}${this.where()}`);
  }

  private checkNumberOfArgs(line: string, expected: number): void {
    const missing = expected - chronyWordCount(line);
    if (missing === 0) return;
    throw new ChronyConfFatal(
      `${missing > 0 ? 'Missing' : 'Too many'} arguments for ${this.command} directive at line ${this.lineNumber}${this.where()}`,
    );
  }

  private parseInt(line: string): number {
    this.checkNumberOfArgs(line, 1);
    return scanfInt(line)?.value ?? this.commandParseError();
  }

  private parseDouble(line: string): number {
    this.checkNumberOfArgs(line, 1);
    return scanfDouble(line)?.value ?? this.commandParseError();
  }

  private parseNull(line: string): void {
    this.checkNumberOfArgs(line, 0);
  }

  private parseString(line: string): string {
    this.checkNumberOfArgs(line, 1);
    return line;
  }

  private parseRateLimit(line: string, defaults: ChronyRateLimit): ChronyRateLimit {
    let { interval, burst, leak } = defaults;
    let rest = line;
    while (rest !== '') {
      const [option, afterOption] = splitChronyWord(rest);
      const scanned = scanfInt(afterOption);
      if (scanned === null) this.commandParseError();
      rest = afterOption.slice(scanned.consumed);
      const name = option.toLowerCase();
      if (name === 'interval') interval = scanned.value;
      else if (name === 'burst') burst = scanned.value;
      else if (name === 'leak') leak = scanned.value;
      else this.commandParseError();
    }
    return { interval, burst, leak };
  }

  private parseSource(genre: ChronySource['genre'], line: string): void {
    const source = parseChronySourceLine(genre, line);
    if (source === null) this.commandParseError();
    this.sources.push(source);
  }

  private parseAllowDeny(kind: ChronyAccessDirective['kind'], line: string): void {
    const parsed = parseChronyAllowDeny(line);
    if (parsed === null) this.commandParseError();
    this.access.push({ kind, target: parsed.target, includingChildren: parsed.all });
  }

  private parseLog(line: string): void {
    let rest = line;
    for (;;) {
      const [name, afterName] = splitChronyWord(rest);
      rest = afterName;
      if (name === '') return;
      if (!LOG_NAMES.has(name)) this.otherParseError('Invalid log parameter');
      this.logs.push(name);
    }
  }

  private parseRefclock(line: string): void {
    const [, afterName] = splitChronyWord(line);
    if (line === '' || afterName === '') this.commandParseError();
    let [, rest] = splitChronyWord(afterName);
    while (rest !== '') {
      const [option, afterOption] = splitChronyWord(rest);
      rest = afterOption;
      const name = option.toLowerCase();
      let consumed = 0;
      if (name === 'refid' || name === 'lock') {
        consumed = parseChronyRefid(rest).length;
        if (consumed === 0) this.commandParseError();
      } else if (['poll', 'dpoll', 'filter', 'rate', 'minsamples', 'maxlockage', 'maxsamples'].includes(name)) {
        consumed = scanfInt(rest)?.consumed ?? this.commandParseError();
      } else if (name === 'stratum') {
        const scanned = scanfInt(rest);
        if (scanned === null || scanned.value >= NTP_MAX_STRATUM || scanned.value < 0) this.commandParseError();
        consumed = scanned.consumed;
      } else if (['offset', 'delay', 'precision', 'maxdispersion', 'width'].includes(name)) {
        consumed = scanfDouble(rest)?.consumed ?? this.commandParseError();
      } else if (name !== 'local' && name !== 'pps' && name !== 'tai' && chronySelectOption(option) === null) {
        this.otherParseError('Invalid refclock option');
      }
      rest = rest.slice(consumed);
    }
  }

  private parseHwtimestamp(line: string): void {
    if (line === '') this.commandParseError();
    let [, rest] = splitChronyWord(line);
    while (rest !== '') {
      const [option, afterOption] = splitChronyWord(rest);
      rest = afterOption;
      const name = option.toLowerCase();
      let consumed = 0;
      if (['maxsamples', 'minpoll', 'maxpoll', 'minsamples'].includes(name)) {
        consumed = scanfInt(rest)?.consumed ?? this.commandParseError();
      } else if (['precision', 'rxcomp', 'txcomp'].includes(name)) {
        consumed = scanfDouble(rest)?.consumed ?? this.commandParseError();
      } else if (name === 'rxfilter') {
        const filter = /^[ \t\n\v\f\r]*([^ \t\n\v\f\r]{1,4})/.exec(rest);
        if (filter === null || !['none', 'ntp', 'ptp', 'all'].includes(filter[1].toLowerCase())) this.commandParseError();
        consumed = filter[0].length;
      } else if (name !== 'nocrossts') {
        this.commandParseError();
      }
      rest = rest.slice(consumed);
    }
  }

  private parseBroadcast(line: string): void {
    const [interval, afterInterval] = splitChronyWord(line);
    if (scanfInt(interval) === null) this.commandParseError();
    const [address, afterAddress] = splitChronyWord(afterInterval);
    if (!isIpAddress(address)) this.commandParseError();
    const [port, afterPort] = splitChronyWord(afterAddress);
    if (port !== '' && (scanfInt(port) === null || afterPort !== '')) this.commandParseError();
  }

  private parseSmoothtime(line: string): void {
    if (chronyWordCount(line) !== 3) this.checkNumberOfArgs(line, 2);
    const frequency = scanfDouble(line);
    const wander = frequency === null ? null : scanfDouble(line.slice(frequency.consumed));
    if (frequency === null || wander === null) this.commandParseError();
    const [, afterFrequency] = splitChronyWord(line);
    const [, option] = splitChronyWord(afterFrequency);
    let leapOnly = false;
    if (option !== '') {
      if (option.toLowerCase() !== 'leaponly') this.commandParseError();
      leapOnly = true;
    }
    this.smooth = frequency.value > 0 && wander.value > 0
      ? { maxFrequencyPpm: frequency.value, maxWanderPpm: wander.value, leapOnly }
      : null;
  }

  private parseTempcomp(line: string): void {
    const pointForm = chronyWordCount(line) === 3;
    if (!pointForm) this.checkNumberOfArgs(line, 6);
    const [sensor, afterSensor] = splitChronyWord(line);
    if (sensor === '') this.commandParseError();
    let rest = afterSensor;
    for (let i = 0; i < (pointForm ? 1 : 5); i++) {
      const scanned = scanfDouble(rest);
      if (scanned === null) this.commandParseError();
      rest = rest.slice(scanned.consumed);
    }
  }

  private parseNtsTrustedCerts(line: string): void {
    if (chronyWordCount(line) === 2) {
      const [setWord, path] = splitChronyWord(line);
      const set = scanfUnsigned(setWord);
      if (set === null) this.commandParseError();
      this.trustedCerts.push({ set: set.value, path });
    } else {
      this.checkNumberOfArgs(line, 1);
      this.trustedCerts.push({ set: 0, path: line });
    }
  }

  private parseBindAddress(line: string): void {
    this.checkNumberOfArgs(line, 1);
    if (!isIpAddress(line)) this.commandParseError();
  }

  private parseBindCommandAddress(line: string, normalized: string): void {
    this.checkNumberOfArgs(line, 1);
    if (line.startsWith('/')) {
      this.acceptesSansEffet.push(normalized);
    } else if (inetPton4(line) !== null) {
      this.bindCommandAddress = line;
    } else if (inetPton6(line) !== null) {
      this.acceptesSansEffet.push(normalized);
    } else {
      this.commandParseError();
    }
  }

  private parseKeyword(line: string, keywords: readonly string[]): void {
    if (!keywords.includes(line.toLowerCase())) this.commandParseError();
  }

  private parseInitstepslew(line: string): void {
    if (scanfDouble(splitChronyWord(line)[0]) === null) this.commandParseError();
  }

  private parseConfdir(line: string): void {
    const count = splitWords(line).length;
    if (count < 1 || count > MAX_CONF_DIRS) this.commandParseError();
    if (this.files === null) return;
    for (const path of searchChronyDirs(line, '.conf', this.files.glob) ?? []) this.readFile(path);
  }

  private parseInclude(line: string): void {
    this.checkNumberOfArgs(line, 1);
    if (this.files === null) return;
    let paths: string[];
    try {
      paths = globPaths(this.files.glob, line, { abortOnUnreadable: true });
    } catch (error) {
      if (error instanceof GlobAborted) throw new ChronyConfFatal(`Could not search for files matching ${line}`);
      throw error;
    }
    if (paths.length === 0 && !hasMagic(line)) paths = [line];
    for (const path of paths) this.readFile(path);
  }

  private unapplied(parse: (line: string) => unknown): (line: string, normalized: string) => void {
    return (line, normalized) => {
      parse(line);
      this.acceptesSansEffet.push(normalized);
    };
  }

  private readonly handlers: Readonly<Record<string, (line: string, normalized: string) => void>> = {
    acquisitionport: (l) => { this.acquisitionPort = this.parseInt(l); },
    allow: (l) => this.parseAllowDeny('allow', l),
    authselectmode: this.unapplied((l) => this.parseKeyword(l, ['require', 'prefer', 'mix', 'ignore'])),
    bindacqaddress: this.unapplied((l) => this.parseBindAddress(l)),
    bindacqdevice: this.unapplied((l) => this.parseString(l)),
    bindaddress: this.unapplied((l) => this.parseBindAddress(l)),
    bindcmdaddress: (l, n) => this.parseBindCommandAddress(l, n),
    bindcmddevice: this.unapplied((l) => this.parseString(l)),
    binddevice: this.unapplied((l) => this.parseString(l)),
    broadcast: this.unapplied((l) => this.parseBroadcast(l)),
    clientloglimit: this.unapplied((l) => {
      this.checkNumberOfArgs(l, 1);
      if (scanfUnsignedLong(l) === null) this.commandParseError();
    }),
    clockprecision: this.unapplied((l) => this.parseDouble(l)),
    cmdallow: (l) => this.parseAllowDeny('cmdallow', l),
    cmddeny: (l) => this.parseAllowDeny('cmddeny', l),
    cmdport: (l) => { this.commandPort = this.parseInt(l) & 0xffff; },
    cmdratelimit: (l) => { this.commandRateLimit = this.parseRateLimit(l, { interval: -4, burst: 8, leak: 2 }); },
    combinelimit: (l) => { this.selection.combineLimit = this.parseDouble(l); },
    confdir: (l) => this.parseConfdir(l),
    corrtimeratio: this.unapplied((l) => this.parseDouble(l)),
    deny: (l) => this.parseAllowDeny('deny', l),
    driftfile: (l) => { this.driftfile = this.parseString(l); },
    dscp: this.unapplied((l) => this.parseInt(l)),
    dumpdir: this.unapplied((l) => this.parseString(l)),
    dumponexit: () => undefined,
    fallbackdrift: this.unapplied((l) => {
      this.checkNumberOfArgs(l, 2);
      const min = scanfInt(l);
      if (min === null || scanfInt(l.slice(min.consumed)) === null) this.commandParseError();
    }),
    hwclockfile: this.unapplied((l) => this.parseString(l)),
    hwtimestamp: this.unapplied((l) => this.parseHwtimestamp(l)),
    hwtstimeout: this.unapplied((l) => this.parseDouble(l)),
    include: (l) => this.parseInclude(l),
    initstepslew: this.unapplied((l) => this.parseInitstepslew(l)),
    keyfile: (l) => { this.keyfile = this.parseString(l); },
    leapsecmode: this.unapplied((l) => this.parseKeyword(l, ['system', 'slew', 'step', 'ignore'])),
    leapsectz: (l) => { this.leapsectz = this.parseString(l); },
    local: (l) => {
      const local = parseChronyLocal(l);
      if (local === null) this.commandParseError();
      this.localStratum = local.stratum;
      this.localDistance = local.distance;
      this.localOrphan = local.orphan;
    },
    lock_all: this.unapplied((l) => this.parseNull(l)),
    log: (l) => this.parseLog(l),
    logbanner: this.unapplied((l) => this.parseInt(l)),
    logchange: (l) => { this.logChangeSec = this.parseDouble(l); },
    logdir: (l) => { this.logdir = this.parseString(l); },
    mailonchange: this.unapplied((l) => {
      this.checkNumberOfArgs(l, 2);
      if (scanfDouble(splitChronyWord(l)[1]) === null) this.commandParseError();
    }),
    makestep: (l) => {
      this.checkNumberOfArgs(l, 2);
      const threshold = scanfDouble(l);
      const limit = threshold === null ? null : scanfInt(l.slice(threshold.consumed));
      if (threshold === null || limit === null) this.commandParseError();
      this.makestep = { seuilSec: threshold.value, limite: limit.value };
    },
    manual: (l) => { this.parseNull(l); this.manual = true; },
    maxchange: (l) => {
      this.checkNumberOfArgs(l, 3);
      const offset = scanfDouble(l);
      const delay = offset === null ? null : scanfInt(l.slice(offset.consumed));
      const ignore = offset === null || delay === null ? null : scanfInt(l.slice(offset.consumed + delay.consumed));
      if (offset === null || delay === null || ignore === null) this.commandParseError();
      this.maxChange = { offset: offset.value, delay: delay.value, ignore: ignore.value };
    },
    maxclockerror: (l) => { this.selection.maxClockError = this.parseDouble(l) * 1e-6; },
    maxdistance: (l) => {
      this.maxdistanceSec = this.parseDouble(l);
      this.selection.maxDistance = this.maxdistanceSec;
    },
    maxdrift: this.unapplied((l) => this.parseDouble(l)),
    maxjitter: (l) => { this.selection.maxJitter = this.parseDouble(l); },
    maxntsconnections: (l) => { this.nts.maxConnections = this.parseInt(l); },
    maxsamples: this.unapplied((l) => this.parseInt(l)),
    maxslewrate: (l) => { this.maxSlewRatePpm = this.parseDouble(l); },
    maxupdateskew: (l) => { this.maxUpdateSkewPpm = this.parseDouble(l); },
    minsamples: this.unapplied((l) => this.parseInt(l)),
    minsources: (l) => { this.selection.minSources = this.parseInt(l); },
    nocerttimecheck: this.unapplied((l) => this.parseInt(l)),
    noclientlog: this.unapplied((l) => this.parseNull(l)),
    nosystemcert: (l) => { this.parseNull(l); this.nts.systemCerts = false; },
    ntpsigndsocket: this.unapplied((l) => this.parseString(l)),
    ntsratelimit: this.unapplied((l) => this.parseRateLimit(l, { interval: 6, burst: 8, leak: 2 })),
    ntscachedir: (l) => { this.nts.dumpDir = this.parseString(l); },
    ntsdumpdir: (l) => { this.nts.dumpDir = this.parseString(l); },
    ntsntpserver: (l) => { this.nts.ntpServer = this.parseString(l); },
    ntsport: (l) => { this.nts.port = this.parseInt(l) & 0xffff; },
    ntsprocesses: (l) => { this.nts.processes = this.parseInt(l); },
    ntsrefresh: (l) => { this.nts.refreshSeconds = this.parseInt(l); },
    ntsrotate: (l) => { this.nts.rotateSeconds = this.parseInt(l); },
    ntsservercert: (l) => { this.serverCerts.push(this.parseString(l)); },
    ntsserverkey: (l) => { this.serverKeys.push(this.parseString(l)); },
    ntstrustedcerts: (l) => this.parseNtsTrustedCerts(l),
    peer: (l) => this.parseSource('peer', l),
    pidfile: this.unapplied((l) => this.parseString(l)),
    pool: (l) => this.parseSource('pool', l),
    port: (l) => { this.ntpPort = this.parseInt(l) & 0xffff; },
    ptpport: this.unapplied((l) => this.parseInt(l)),
    ratelimit: (l) => { this.ratelimit = this.parseRateLimit(l, { interval: 3, burst: 8, leak: 2 }); },
    refclock: this.unapplied((l) => this.parseRefclock(l)),
    refresh: this.unapplied((l) => this.parseInt(l)),
    reselectdist: (l) => { this.selection.reselectDistance = this.parseDouble(l); },
    rtcautotrim: this.unapplied((l) => this.parseDouble(l)),
    rtcdevice: this.unapplied((l) => this.parseString(l)),
    rtcfile: this.unapplied((l) => this.parseString(l)),
    rtconutc: this.unapplied((l) => this.parseNull(l)),
    rtcsync: (l) => { this.parseNull(l); this.rtcsync = true; },
    sched_priority: this.unapplied((l) => this.parseInt(l)),
    server: (l) => this.parseSource('server', l),
    smoothtime: (l) => this.parseSmoothtime(l),
    sourcedir: (l) => { this.sourceDirs.push(l); },
    stratumweight: (l) => { this.selection.stratumWeight = this.parseDouble(l); },
    tempcomp: this.unapplied((l) => this.parseTempcomp(l)),
    user: this.unapplied((l) => this.parseString(l)),
  };
}

export function parseChronyConf(text: string, options: ChronyConfOptions = {}): ChronyConf {
  const reader = new ChronyConfReader(options.files ?? null);
  let fatal: string | null = null;
  try {
    reader.readText(text, options.file ?? null);
  } catch (error) {
    if (!(error instanceof ChronyConfFatal)) throw error;
    fatal = error.message;
  }
  return {
    sources: reader.sources,
    makestep: reader.makestep,
    access: reader.access,
    ratelimit: reader.ratelimit,
    driftfile: reader.driftfile,
    leapsectz: reader.leapsectz,
    logdir: reader.logdir,
    logs: reader.logs,
    keyfile: reader.keyfile,
    rtcsync: reader.rtcsync,
    manual: reader.manual,
    localStratum: reader.localStratum,
    maxdistanceSec: reader.maxdistanceSec,
    ntpPort: reader.ntpPort,
    acquisitionPort: reader.acquisitionPort,
    commandPort: reader.commandPort,
    bindCommandAddresses: reader.bindCommandAddress === null ? [] : [reader.bindCommandAddress],
    commandRateLimit: reader.commandRateLimit,
    smooth: reader.smooth,
    localDistance: reader.localDistance,
    localOrphan: reader.localOrphan,
    selection: reader.selection,
    maxUpdateSkewPpm: reader.maxUpdateSkewPpm,
    maxSlewRatePpm: reader.maxSlewRatePpm,
    maxChange: reader.maxChange,
    logChangeSec: reader.logChangeSec,
    nts: { ...reader.nts, serverCerts: reader.serverCerts, serverKeys: reader.serverKeys, trustedCerts: reader.trustedCerts },
    sourceDirs: reader.sourceDirs,
    acceptesSansEffet: reader.acceptesSansEffet,
    warnings: reader.warnings,
    fatal,
  };
}

export const CHRONY_CONF_DEBIAN = `# Welcome to the chrony configuration file. See chrony.conf(5) for more
# information about usable directives.

# Use Debian vendor zone.
pool 2.debian.pool.ntp.org iburst

# Use time sources from DHCP.
sourcedir /run/chrony-dhcp

# Use NTP sources found in /etc/chrony/sources.d.
sourcedir /etc/chrony/sources.d

# This directive specify the location of the file containing ID/key pairs for
# NTP authentication.
keyfile /etc/chrony/chrony.keys

# This directive specify the file into which chronyd will store the rate
# information.
driftfile /var/lib/chrony/chrony.drift

# Uncomment the following line to turn logging on.
#log tracking measurements statistics

# Log files location.
logdir /var/log/chrony

# Stop bad estimates upsetting machine clock.
maxupdateskew 100.0

# This directive enables kernel synchronisation (every 11 minutes) of the
# real-time clock. Note that it can't be used along with the 'rtcfile'
# directive.
rtcsync

# Step the system clock instead of slewing it if the adjustment is larger than
# one second, but only in the first three clock updates.
makestep 1 3
`;
