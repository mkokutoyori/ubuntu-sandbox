import { UfwCrash, UfwError, UfwSyntaxError, type PythonFrame } from './UfwErrors';
import { isIpv6Text } from './UfwAddresses';
import { isAnywhere, UfwRule, type RuleSide } from './UfwRule';
import { IPV4_ONLY_PROTOCOLS, parsePortAndProtocol, protocolOfService, pythonInteger, type ServicePortLookup } from './UfwServices';
import { isValidProfileName } from './UfwProfiles';

export type IpVersion = 'v4' | 'v6' | 'both';

export interface UfwRequest {
  action: string;
  dryRun: boolean;
  force: boolean;
  rule?: UfwRule;
  ipVersion?: IpVersion;
  application?: string;
}

type CommandType = 'basic' | 'app' | 'logging' | 'default' | 'status' | 'show' | 'rule' | 'route';

const RULE_COMMANDS = ['allow', 'limit', 'deny', 'reject', 'insert', 'delete', 'prepend'];

const COMMANDS: ReadonlyArray<readonly [CommandType, readonly string[]]> = [
  ['basic', ['enable', 'disable', 'help', '--help', 'version', '--version', 'reload', 'reset']],
  ['app', ['list', 'info', 'default', 'update']],
  ['logging', ['on', 'off', 'low', 'medium', 'high', 'full']],
  ['default', ['allow', 'deny', 'reject']],
  ['status', ['status', 'verbose', 'numbered']],
  ['show', ['raw', 'before-rules', 'user-rules', 'after-rules', 'logging-rules', 'builtins', 'listening', 'added']],
  ['rule', RULE_COMMANDS],
  ['route', RULE_COMMANDS],
];

const RULE_ACTIONS = ['allow', 'deny', 'reject', 'limit'];
const RULE_KEYS = ['proto', 'from', 'to', 'port', 'app', 'in', 'out'];
const NUMERIC_PORTS = /^\d([0-9,:]*\d+)*$/;
const MAX_RULE_WORDS = 13;

const PARSER = '/usr/lib/python3/dist-packages/ufw/parser.py';
const MAIN_FRAMES: readonly PythonFrame[] = [
  { file: '/usr/sbin/ufw', line: 97, within: '<module>', code: 'pr = ufw.frontend.parse_command(args)' },
  { file: '/usr/lib/python3/dist-packages/ufw/frontend.py', line: 81, within: 'parse_command', code: 'pr = p.parse_command(argv[1:])' },
];
const PARSE_FRAME: PythonFrame = { file: PARSER, line: 867, within: 'parse_command', code: 'response = cmd.parse(args)' };

const outOfRange = (...frames: PythonFrame[]): UfwCrash => new UfwCrash([...MAIN_FRAMES, ...frames], 'IndexError: list index out of range');
const syntax = (): UfwSyntaxError => new UfwSyntaxError();
const request = (action: string, more: Partial<UfwRequest> = {}): UfwRequest => ({ action, dryRun: false, force: false, ...more });
const occurrences = (words: readonly string[], word: string): number => words.filter((candidate) => candidate === word).length;
const isDirection = (word: string | undefined): boolean => word?.toLowerCase() === 'in' || word?.toLowerCase() === 'out';
const isLog = (word: string | undefined): boolean => word?.toLowerCase() === 'log' || word?.toLowerCase() === 'log-all';

export const hexOf = (text: string): string => [...new TextEncoder().encode(text)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

export class UfwCommandLine {
  constructor(private readonly services: ServicePortLookup) {}

  parse(given: readonly string[]): UfwRequest {
    const words = [...given];
    if (words.length > 1) {
      const at = words[0].toLowerCase() === '--dry-run' ? 1 : 0;
      if (RULE_COMMANDS.includes(words[at].toLowerCase())) words.splice(at, 0, 'rule');
    }
    if (words.length < 1 || (words.includes('--dry-run') && words.length < 2)) throw new UfwError('not enough args');
    return this.parseCommand(words);
  }

  private parseCommand(words: string[]): UfwRequest {
    const dryRun = words[0].toLowerCase() === '--dry-run';
    if (dryRun) words.shift();
    const force = words.length > 0 && ['--force', '-f'].includes(words[0].toLowerCase());
    if (force) words.shift();
    if (words.length === 0) throw outOfRange({ file: PARSER, line: 843, within: 'parse_command', code: 'tmp = args[0].lower()' });
    const first = words[0].toLowerCase();
    const second = words[1]?.toLowerCase();
    const named = COMMANDS.find(([type, commands]) => type === first && second !== undefined && commands.includes(second));
    const found = named ?? COMMANDS.find(([type, commands]) => type !== 'route' && commands.includes(first));
    if (found === undefined) throw syntax();
    return { ...this.parseAs(found[0], words), dryRun, force };
  }

  private parseAs(type: CommandType, words: string[]): UfwRequest {
    switch (type) {
      case 'basic':
        if (words.length !== 1) throw syntax();
        return request(words[0].toLowerCase());
      case 'app': return this.application(words);
      case 'logging': return this.logging(words);
      case 'default': return this.defaultPolicy(words);
      case 'status': return this.status(words);
      case 'show': return this.show(words);
      case 'rule': return this.rule(words, [PARSE_FRAME]);
      case 'route': return this.route(words);
    }
  }

  private application(words: string[]): UfwRequest {
    if (words[0] !== 'app') throw syntax();
    words.shift();
    let action = words[0].toLowerCase();
    let application = '';
    if (action === 'info' || action === 'update') {
      const addsNew = words.length >= 3 && words[1] === '--add-new';
      if (addsNew) words.splice(1, 1);
      if (words.length < 2) throw syntax();
      application = words[1].replace(/^[[\]']+|[[\]']+$/g, '');
      if (addsNew) action += '-with-new';
    }
    if (action === 'list' && words.length !== 1) throw syntax();
    if (action === 'default') {
      const policy = words[1]?.toLowerCase();
      if (!['allow', 'deny', 'reject', 'skip'].includes(policy)) throw syntax();
      action = `default-${policy}`;
    }
    return request(action, { application });
  }

  private logging(words: readonly string[]): UfwRequest {
    const level = words[1]?.toLowerCase();
    if (level === 'off' || level === 'on') return request(`logging-${level}`);
    if (!['low', 'medium', 'high', 'full'].includes(level)) throw syntax();
    return request(`logging-on_${level}`);
  }

  private defaultPolicy(words: readonly string[]): UfwRequest {
    const [, policy, chain] = words.map((word) => word.toLowerCase());
    if (words.length < 2) throw syntax();
    let direction = 'incoming';
    if (chain !== undefined) {
      if (['incoming', 'input'].includes(chain)) direction = 'incoming';
      else if (['outgoing', 'output'].includes(chain)) direction = 'outgoing';
      else if (['routed', 'forward'].includes(chain)) direction = 'routed';
      else throw syntax();
    }
    if (!['deny', 'allow', 'reject'].includes(policy)) throw syntax();
    return request(`default-${policy}-${direction}`);
  }

  private status(words: readonly string[]): UfwRequest {
    const detail = words[1]?.toLowerCase();
    if (detail === undefined) return request('status');
    if (detail !== 'verbose' && detail !== 'numbered') throw syntax();
    return request(`status-${detail}`);
  }

  private show(words: readonly string[]): UfwRequest {
    const report = words[1]?.toLowerCase();
    if (!COMMANDS.some(([type, commands]) => type === 'show' && commands.includes(report))) throw syntax();
    return request(`show-${report.replace(/-rules$/, '')}`);
  }

  private route(words: string[]): UfwRequest {
    const deleted = words.indexOf('delete');
    if (deleted >= 0) {
      const target = words[deleted + 1];
      if (target === undefined) throw outOfRange(PARSE_FRAME, { file: PARSER, line: 551, within: 'parse', code: 'int(argv[idx + 1])' });
      if (pythonInteger(target) !== null) throw new UfwError("'route delete NUM' unsupported. Use 'delete NUM' instead.");
    }
    const line = words.join(' ');
    let rest = words;
    let second: { readonly direction: 'in' | 'out'; readonly name: string } | null = null;
    if (line.includes(' in on ') && line.includes(' out on ')) {
      const direction = words.indexOf('in') > words.indexOf('out') ? 'in' : 'out';
      const at = words.indexOf(direction);
      second = { direction, name: words[at + 2] };
      rest = [...words.slice(0, at), ...words.slice(at + 3)];
    } else if (!/ (in|out) on /.test(line) && !/ app (in|out) /.test(line) && (line.includes(' in ') || line.includes(' out '))) {
      throw new UfwError('Invalid interface clause for route rule');
    }
    rest[0] = 'rule';
    const parsed = this.rule(rest, [PARSE_FRAME, { file: PARSER, line: 591, within: 'parse', code: 'r = UFWCommandRule.parse(self, rule_argv)' }]);
    if (parsed.rule !== undefined) {
      parsed.rule.forward = true;
      if (second !== null) parsed.rule.setInterface(second.direction, second.name);
    }
    return parsed;
  }

  private rule(words: string[], frames: readonly PythonFrame[]): UfwRequest {
    if (words[0]?.toLowerCase() === 'rule') words.shift();
    let remove = false;
    let position: string | number = '';
    const command = words[0]?.toLowerCase();
    if (command === 'delete' && words.length > 1) {
      remove = true;
      words.shift();
      const number = pythonInteger(words[0]);
      if (number !== null) return request(`delete-${number}`);
    } else if (command === 'insert') {
      if (words.length < 4) throw syntax();
      position = words[1];
      if (position === '0' || position === '-1') throw new UfwError(`Cannot insert rule at position '${position}'`);
      words.splice(0, 2);
    } else if (command === 'prepend') {
      position = -1;
      words.shift();
      if (words.length === 0) throw outOfRange(...frames, { file: PARSER, line: 122, within: 'parse', code: 'action = argv[0]' });
    }
    const action = words[0] ?? '';
    if (!RULE_ACTIONS.includes(action) || words.length < 2) throw syntax();
    const { direction, logtype } = this.takeModifiers(words);
    if (words.includes('log')) throw new UfwError("Option 'log' not allowed here");
    if (words.includes('log-all')) throw new UfwError("Option 'log-all' not allowed here");
    const comment = this.takeComment(words);
    if (words.length < 2 || words.length > MAX_RULE_WORDS) throw syntax();
    const rule = new UfwRule(logtype === '' ? action : `${action}_${logtype}`, 'any', this.services, { direction, comment: hexOf(comment) });
    if (remove) rule.remove = true;
    else if (position !== '') rule.setPosition(position);
    const { ipVersion, named } = words.length === 2 ? this.shortForm(rule, words[1]) : this.fullForm(rule, words);
    this.settleProtocol(rule, named);
    const version = IPV4_ONLY_PROTOCOLS.includes(rule.protocol) && ipVersion === 'both' ? 'v4' : ipVersion;
    rule.verify(version);
    return request(action, { rule, ipVersion: version });
  }

  private takeModifiers(words: string[]): { direction: string; logtype: string } {
    let direction = 'in';
    if (isDirection(words[1])) direction = words[1].toLowerCase();
    if (words.length > 2 && words[2] !== 'on' && isDirection(words[1])) words.splice(1, 1);
    let hasInterface = false;
    if (words.length > 1 && (words.includes('in') || words.includes('out'))) {
      if (!isDirection(words[1]) || words[2]?.toLowerCase() !== 'on') throw new UfwError('Invalid interface clause');
      words.splice(2, 1);
      hasInterface = true;
    }
    const at = hasInterface && words.length > 3 && isLog(words[3]) ? 3 : words.length > 2 && isLog(words[1]) ? 1 : 0;
    const logtype = at > 0 ? words.splice(at, 1)[0].toLowerCase() : '';
    return { direction, logtype };
  }

  private takeComment(words: string[]): string {
    const at = words.indexOf('comment');
    if (at < 0) return '';
    if (at === words.length - 1) throw new UfwError("Option 'comment' missing required argument");
    const comment = words[at + 1];
    if (comment.includes("'")) throw syntax();
    words.splice(at, 2);
    return comment;
  }

  private shortForm(rule: UfwRule, target: string): { ipVersion: IpVersion; named: Partial<Record<RuleSide, string>> } {
    if (isValidProfileName(target) && protocolOfService(target, this.services) === null) {
      rule.dapp = target;
      rule.setPort(target);
      return { ipVersion: 'both', named: {} };
    }
    let port: string;
    let protocol: string;
    try {
      [port, protocol] = parsePortAndProtocol(target);
    } catch (error) {
      if (error instanceof UfwSyntaxError) throw new UfwError(error.message);
      throw error;
    }
    const isName = !NUMERIC_PORTS.test(port);
    if (isName && /[,:]/.test(port)) throw new UfwError('Port ranges must be numeric');
    try {
      rule.setProtocol(protocol);
      rule.setPort(port);
    } catch (error) {
      if (error instanceof UfwError) throw new UfwError('Bad port');
      throw error;
    }
    return { ipVersion: 'both', named: isName ? { dst: port } : {} };
  }

  private fullForm(rule: UfwRule, words: readonly string[]): { ipVersion: IpVersion; named: Partial<Record<RuleSide, string>> } {
    if (words.length % 2 === 0) throw new UfwError('Wrong number of arguments');
    if (!['from', 'to', 'in', 'out'].some((word) => words.includes(word))) throw new UfwError("Need 'to' or 'from' clause");
    const isRepeated = ['to', 'from', 'proto', 'in', 'out'].some((word) => occurrences(words, word) > 1)
      || occurrences(words, 'port') > 2 || occurrences(words, 'app') > 2 || (words.includes('app') && words.includes('proto'));
    if (isRepeated) throw new UfwError('Improper rule syntax');
    const versions: Record<RuleSide, IpVersion> = { src: 'both', dst: 'both' };
    const named: Partial<Record<RuleSide, string>> = {};
    let side: RuleSide | null = null;
    words.forEach((word, index) => {
      if (index % 2 !== 0 && !RULE_KEYS.includes(word)) throw new UfwError(`Invalid token '${word}'`);
      const value = words[index + 1];
      if (value === undefined && RULE_KEYS.includes(word)) throw new UfwError(`Invalid '${word === 'app' ? 'port' : word}' clause`);
      switch (word) {
        case 'proto': rule.setProtocol(value); break;
        case 'in': case 'out': rule.setInterface(word, value); break;
        case 'from': case 'to': {
          side = word === 'from' ? 'src' : 'dst';
          const address = value.toLowerCase();
          versions[side] = address === 'any' ? 'both' : isIpv6Text(address) ? 'v6' : 'v4';
          if (side === 'src') rule.setSource(address === 'any' ? '0.0.0.0/0' : address);
          else rule.setDestination(address === 'any' ? '0.0.0.0/0' : address);
          break;
        }
        case 'port': case 'app':
          if (side === null) throw new UfwError(`Need 'from' or 'to' with '${word}'`);
          if (word === 'app') rule[side === 'src' ? 'sapp' : 'dapp'] = value;
          else if (!NUMERIC_PORTS.test(value)) {
            if (/[,:]/.test(value)) throw new UfwError('Port ranges must be numeric');
            named[side] = value;
          }
          rule.setPort(value, side);
          break;
        default: break;
      }
    });
    const { src, dst } = versions;
    if (src !== 'both' && dst !== 'both' && src !== dst) throw new UfwError("Mixed IP versions for 'from' and 'to'");
    return { ipVersion: src === 'both' ? dst : src, named };
  }

  private settleProtocol(rule: UfwRule, named: Partial<Record<RuleSide, string>>): void {
    const protocolOf = (name: string): string => {
      const protocol = protocolOfService(name, this.services);
      if (protocol === null) throw new UfwError('Could not find protocol');
      return protocol;
    };
    if (!named.dst && !named.src) return;
    let protocol = named.dst ? protocolOf(named.dst) : '';
    if (named.src) {
      const source = protocolOf(named.src);
      if (protocol === '' || protocol === 'any' || protocol === source) protocol = source;
      else if (source !== 'any') throw new UfwError('Protocol mismatch (from/to)');
    }
    if (rule.protocol === 'any') rule.setProtocol(protocol);
    else if (protocol !== 'any' && rule.protocol !== protocol) {
      throw new UfwError(`Protocol mismatch with specified protocol ${rule.protocol}`);
    }
  }
}

const quotedProfile = (name: string): string => (name.includes(' ') ? `'${name}'` : name);

export function commandOf(rule: UfwRule): string {
  const words: string[] = [rule.action];
  const isShort = isAnywhere(rule.dst) && isAnywhere(rule.src) && rule.sport === 'any' && rule.sapp === ''
    && rule.interfaceIn === '' && rule.interfaceOut === '' && rule.dport !== 'any';
  if (isShort) {
    if (rule.direction === 'out') words.push('out');
    if (rule.logtype !== '') words.push(rule.logtype);
    words.push(rule.dapp !== '' ? quotedProfile(rule.dapp) : `${rule.dport}${rule.protocol === 'any' ? '' : `/${rule.protocol}`}`);
  } else {
    if (rule.interfaceIn !== '') words.push('in on', rule.interfaceIn);
    if (rule.interfaceOut !== '') words.push('out on', rule.interfaceOut);
    else if (rule.direction === 'out') words.push('out');
    if (rule.logtype !== '') words.push(rule.logtype);
    const sides = [['from', rule.src, rule.sport, rule.sapp], ['to', rule.dst, rule.dport, rule.dapp]];
    let hasSide = false;
    for (const [label, address, port, app] of sides) {
      if (isAnywhere(address) && port === 'any' && app === '') continue;
      hasSide = true;
      words.push(label, isAnywhere(address) ? 'any' : address);
      if (app !== '') words.push('app', quotedProfile(app));
      else if (port !== 'any') words.push('port', port);
    }
    if (!hasSide && rule.interfaceIn === '' && rule.interfaceOut === '') words.push('to any');
    if (rule.protocol !== 'any' && !rule.isApplicationRule) words.push('proto', rule.protocol);
  }
  if (rule.comment !== '') words.push('comment', `'${rule.decodedComment()}'`);
  return words.join(' ');
}
