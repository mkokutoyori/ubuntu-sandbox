import { RunningDialog, ToolExit, type Dialogue } from '../apparmor/utils/PromptDialog';
import { emit, outputOf, type ToolOutput } from '../kerberos/Krb5ToolOutput';
import { UfwBackend, type UfwConsole, type UfwMachine } from './UfwBackend';
import { commandOf, UfwCommandLine, type IpVersion, type UfwRequest } from './UfwCommandLine';
import { UfwCrash, UfwError, UfwSyntaxError } from './UfwErrors';
import { UFW_HELP } from './UfwHelp';
import { listeningReport } from './UfwListening';
import { isValidProfileName, portsOfProfile, verifyProfile } from './UfwProfiles';
import type { UfwRule } from './UfwRule';

const UFW_VERSION = '0.36.1';
const TEXT_WIDTH = 75;
const RELOCATIONS = ['--rootdir=', '--datadir='];

function wrapped(text: string): string {
  return text.split(' ').reduce((line, word) => {
    const column = line.length - line.lastIndexOf('\n') - 1;
    return `${line}${column + word.split('\n', 1)[0].length >= TEXT_WIDTH ? '\n' : ' '}${word}`;
  });
}

export class UfwProgram implements UfwConsole {
  readonly out: ToolOutput = outputOf();
  private backend!: UfwBackend;
  private readonly warned = new Set<string>();

  constructor(private readonly machine: UfwMachine, private readonly args: readonly string[]) {}

  say(text: string): void { emit(this.out, 'stdout', text); }

  complain(text: string): void { emit(this.out, 'stderr', text); }

  warn(message: string): void { this.complain(`WARN: ${message}\n`); }

  private fail(message: string): never {
    this.complain(`ERROR: ${message}\n`);
    throw new ToolExit(1);
  }

  *run(): Dialogue<void> {
    try {
      const request = this.request();
      if (request === null) return;
      this.backend = new UfwBackend(this.machine, this, request.dryRun);
      const answer = yield* this.act(request);
      if (answer !== '') this.say(`${answer}\n`);
    } catch (error) {
      if (error instanceof UfwCrash) {
        this.complain(`${error.traceback}\n`);
        throw new ToolExit(1);
      }
      if (error instanceof UfwError) this.fail(error.message);
      throw error;
    }
  }

  questionBeforeActing(): string | null {
    let request: UfwRequest;
    try {
      request = new UfwCommandLine(this.machine.services).parse(this.args);
    } catch {
      return null;
    }
    const asks = !request.force && (/^(?:reset|delete-\d+)$/.test(request.action) || (request.action === 'enable' && this.machine.isUnderSsh()));
    if (!asks) return null;
    const running = new RunningDialog(this, this.run());
    const { question, output } = running.start();
    running.abandon();
    return question?.kind === 'line' ? `${output.combined}${question.prompt}` : null;
  }

  private request(): UfwRequest | null {
    const empty = RELOCATIONS.find((option) => this.args.some((arg) => arg.startsWith(option) && arg.split('=').length !== 2));
    if (empty !== undefined) this.fail(`${empty.slice(0, -1)} is empty`);
    const words = this.args.filter((arg) => !RELOCATIONS.some((option) => arg.startsWith(option)));
    try {
      const request = new UfwCommandLine(this.machine.services).parse(words);
      if (request.action === 'help' || request.action === '--help') this.say(`${UFW_HELP}\n`);
      else if (request.action === 'version' || request.action === '--version') this.say(`ufw ${UFW_VERSION}\nCopyright 2008-2021 Canonical Ltd.\n`);
      else return request;
      return null;
    } catch (error) {
      if (error instanceof UfwCrash) this.complain('ERROR: Invalid syntax\n');
      if (!(error instanceof UfwSyntaxError)) throw error;
      this.complain('ERROR: Invalid syntax\n');
      this.say(`${UFW_HELP}\n`);
      throw new ToolExit(1);
    }
  }

  private *confirmed(prompt: string): Dialogue<boolean> {
    const lines = prompt.split('\n');
    const question = lines.pop() ?? '';
    if (lines.length > 0) this.say(`${lines.join('\n')}\n`);
    const answer = (yield { kind: 'line', prompt: question, initial: '', printed: true }).toLowerCase().trim();
    return answer === 'y' || answer === 'yes';
  }

  private *act(request: UfwRequest): Dialogue<string> {
    const { action, rule, application } = request;
    if (application !== undefined) return this.applicationAction(action, application);
    if (rule !== undefined) return this.ruleAction(rule, request.ipVersion ?? 'both');
    const [verb, ...details] = action.split('-');
    switch (verb) {
      case 'enable': {
        const disrupts = !request.force && this.machine.isUnderSsh();
        if (disrupts && !(yield* this.confirmed('Command may disrupt existing ssh connections. Proceed with operation (y|n)? '))) return 'Aborted';
        return this.setEnabled(true);
      }
      case 'disable': return this.setEnabled(false);
      case 'reload':
        if (!this.backend.isEnabled) return 'Firewall not enabled (skipping reload)';
        this.setEnabled(false);
        this.setEnabled(true);
        return 'Firewall reloaded';
      case 'reset': return yield* this.reset(request.force);
      case 'delete': return yield* this.deleteNumbered(details[0], request.force);
      case 'default': return this.setDefaultPolicy(details[0], details[1]);
      case 'logging': return this.backend.setLogLevel(action.split('_')[1] ?? details[0]);
      case 'status': return this.backend.status(details[0] === 'verbose' || details[0] === 'numbered' ? details[0] : 'plain');
      default: return this.report(details[0]);
    }
  }

  private report(name: string): string {
    if (name === 'listening') return listeningReport(this.machine, this.backend);
    if (name !== 'added') return this.backend.runningRules(name);
    const added = this.backend.allRules.map((rule) => `${rule.forward ? 'route ' : ''}${commandOf(rule)}`);
    const heading = "Added user rules (see 'ufw status' for running firewall):";
    return [heading, ...(added.length === 0 ? ['(None)'] : [...new Set(added)].map((command) => `ufw ${command}`))].join('\n');
  }

  private setEnabled(enabled: boolean): string {
    const changes = enabled !== this.backend.isEnabled;
    if (changes) this.backend.setEnabled(enabled);
    if (!enabled) {
      this.backend.stop();
      return 'Firewall stopped and disabled on system startup';
    }
    try {
      this.backend.start();
    } catch (error) {
      if (!(error instanceof UfwError)) throw error;
      if (changes) {
        this.backend.setEnabled(false);
        throw error;
      }
    }
    return 'Firewall is active and enabled on system startup';
  }

  private setDefaultPolicy(policy: string, direction: string): string {
    const answer = this.backend.setDefaultPolicy(policy, direction);
    if (this.backend.isEnabled) {
      this.backend.stop();
      this.backend.start();
    }
    return answer;
  }

  private *reset(force: boolean): Dialogue<string> {
    if (!force) {
      const disrupts = this.machine.isUnderSsh() ? 'This may disrupt existing ssh connections. ' : '';
      const prompt = wrapped(`Resetting all rules to installed defaults. ${disrupts}Proceed with operation (y|n)? `);
      if (!(yield* this.confirmed(prompt))) return 'Aborted';
    }
    if (this.backend.isEnabled) this.setEnabled(false);
    return this.backend.reset();
  }

  private *deleteNumbered(text: string, force: boolean): Dialogue<string> {
    if (text === '') throw new UfwError("Could not find rule ''");
    const number = Number(text);
    const rule = number < 1 || number > this.backend.allRules.length ? undefined : this.backend.ruleNumbered(number);
    if (rule === undefined) throw new UfwError(`Could not find rule '${number}'`);
    rule.remove = true;
    const shown = `${rule.forward ? 'route ' : ''}${commandOf(rule)}`;
    if (!force && !(yield* this.confirmed(`Deleting:\n ${shown}\nProceed with operation (y|n)? `))) return 'Aborted';
    return this.setRule(rule, rule.v6 ? 'v6' : 'v4');
  }

  private ruleAction(rule: UfwRule, version: IpVersion): string {
    for (const side of ['dapp', 'sapp'] as const) {
      if (rule[side] === '') continue;
      try {
        const known = this.backend.profileNamed(rule[side]);
        if (known === rule[side]) continue;
        rule[side] = known;
        rule.setPort(known, 'dst');
      } catch (error) {
        if (!(error instanceof UfwError) || !rule.remove) throw error;
        if (!isValidProfileName(rule[side])) throw new UfwError('Invalid profile name');
      }
    }
    return this.setRule(rule, version);
  }

  private setRule(rule: UfwRule, version: IpVersion): string {
    let rules = [rule];
    if (rule.isApplicationRule && rule.remove) {
      const present = this.backend.rulesOfSystem(rule, version === 'v6');
      if (present.length === 0 && !this.backend.dryRun) {
        const missing = 'Could not delete non-existent rule';
        return { v4: missing, v6: `${missing} (v6)`, both: `${missing}\n${missing} (v6)` }[version];
      }
      rules = present.map((known) => {
        const removed = known.copy();
        removed.remove = true;
        removed.setAction(rule.action);
        removed.setLogtype(rule.logtype);
        return removed;
      });
    } else if (rule.isApplicationRule) {
      rules = this.backend.rulesOfTemplate(rule);
      if (rule.position !== 0) rules.reverse();
    }
    const [v4Rules, v6Rules] = [this.backend.countOf(false), this.backend.countOf(true)];
    let answer = '';
    for (const [index, each] of rules.entries()) {
      if (each.position > v4Rules + v6Rules) throw new UfwError(`Invalid position '${each.position}'`);
      try {
        answer = this.setOne(each, version, index, v4Rules, v6Rules);
      } catch (error) {
        if (!(error instanceof UfwError)) throw error;
        if (rules.length === 1) throw error;
        this.backOut(rules, index, version, error.message);
      }
      if (each.updated && !this.warned.has('normalized')) {
        this.warned.add('normalized');
        this.warn('Rule changed after normalization');
      }
    }
    return answer;
  }

  private setOne(rule: UfwRule, version: IpVersion, index: number, v4Rules: number, v6Rules: number): string {
    const prepended = (known: number): number => (index === 0 && known === 0 ? 0 : 1);
    const invalid = (): UfwError => new UfwError(`Invalid position '${rule.position}'`);
    if (!this.backend.usesIpv6) {
      if (rule.position === -1) rule.setPosition(prepended(v4Rules));
      if (version === 'v6') throw new UfwError('IPv6 support not enabled');
      rule.setV6(false);
      return this.backend.setRule(rule);
    }
    if (version === 'v4') {
      if (rule.position === -1) rule.setPosition(prepended(v4Rules));
      else if (rule.position > v4Rules) throw invalid();
      rule.setV6(false);
      return this.backend.setRule(rule);
    }
    if (version === 'v6') {
      if (rule.position === -1) rule.setPosition(prepended(v6Rules));
      else if (rule.position > v4Rules) rule.setPosition(rule.position - v4Rules);
      else if (rule.position !== 0) throw invalid();
      rule.setV6(true);
      return this.backend.setRule(rule);
    }
    return this.setInBothFamilies(rule, index, v4Rules, prepended(v4Rules), prepended(v6Rules));
  }

  private setInBothFamilies(rule: UfwRule, index: number, knownV4: number, firstV4: number, firstV6: number): string {
    const asked = rule.position;
    let v4Rules = knownV4;
    rule.setV6(false);
    if (asked === -1) rule.setPosition(firstV4);
    else if (!rule.remove && asked > v4Rules) rule.setPosition(this.backend.positionInOtherFamily(asked - v4Rules + index, true));
    const answer = this.backend.setRule(rule);
    if (!rule.remove && asked > 0) {
      v4Rules = this.backend.countOf(false);
      rule.setPosition(asked + 1);
    }
    rule.setV6(true);
    if (asked === -1) rule.setPosition(firstV6);
    else if (!rule.remove && rule.position > 0 && rule.position <= v4Rules) {
      const position = this.backend.positionInOtherFamily(rule.position, false);
      rule.setPosition(position > 0 ? position - index : 0);
    }
    if (!rule.remove && rule.position > v4Rules && asked !== -1) rule.setPosition(rule.position - v4Rules);
    return `${answer === '' ? '' : `${answer}\n`}${this.backend.setRule(rule)}`;
  }

  private backOut(rules: readonly UfwRule[], failed: number, version: IpVersion, message: string): never {
    let isUndone = true;
    for (let index = failed; index >= 0; index--) {
      if (failed === 0) break;
      const undone = rules[index].copy();
      undone.remove = true;
      try {
        this.setRule(undone, version);
      } catch (error) {
        if (!(error instanceof UfwError)) throw error;
        isUndone = false;
        this.warn(`Could not back out rule '${rules[failed].format()}'`);
      }
    }
    const outcome = isUndone ? ' Attempted rules successfully unapplied.' : ' Some rules could not be unapplied.';
    throw new UfwError(`${message}\nError applying application rules.${outcome}`);
  }

  private applicationAction(action: string, name: string): string {
    const [verb, policy] = action.split('-');
    switch (verb) {
      case 'default': return this.backend.setDefaultApplicationPolicy(policy);
      case 'list': return ['Available applications:', ...[...this.backend.profiles.keys()].sort().map((known) => `  ${known}`)].join('\n');
      case 'info': return this.applicationInfo(name);
      default: {
        const updated = this.updateApplication(name);
        const added = action === 'update-with-new' ? this.addApplication(name) : '';
        return `${updated}${updated !== '' && added !== '' ? '\n' : ''}${added}`;
      }
    }
  }

  private applicationInfo(asked: string): string {
    if (asked !== 'all' && !isValidProfileName(asked)) throw new UfwError('Invalid profile name');
    const names = asked === 'all' ? [...this.backend.profiles.keys()].sort() : [asked];
    return wrapped(names.map((name) => {
      const profile = this.backend.profiles.get(name);
      if (profile === undefined) throw new UfwError(`Could not find profile '${name}'`);
      verifyProfile(name, profile, this.machine.services);
      const ports = portsOfProfile(profile);
      const heading = ports.length > 1 || ports[0].includes(',') ? 'Ports:' : 'Port:';
      return [
        `Profile: ${name}`, `Title: ${profile.get('title') ?? ''}`, `Description: ${profile.get('description') ?? ''}`, '',
        heading, ...ports.map((port) => `  ${port}`),
      ].join('\n');
    }).join('\n\n--\n\n'));
  }

  private updateApplication(name: string): string {
    const names = name === 'all' ? [...this.backend.profiles.keys()].sort() : [name];
    let report = '';
    let reloads = false;
    for (const each of names) {
      const { message, found } = this.backend.updateApplicationRules(each);
      if (message !== '') report += `${message}\n`;
      if (found) reloads = true;
    }
    if (!reloads || !this.backend.isEnabled) return report;
    if (this.machine.isUnderSsh()) return `${report}Skipped reloading firewall`;
    this.backend.reloadUserRules();
    return `${report}Firewall reloaded`;
  }

  private addApplication(name: string): string {
    if (name === 'all') throw new UfwError("Cannot specify 'all' with '--add-new'");
    const preset = this.backend.applicationPolicy;
    if (preset === 'skip') return '';
    const policy = { accept: 'allow', drop: 'deny', reject: 'reject' }[preset ?? ''];
    if (policy === undefined) throw new UfwError(`Unknown policy '${preset}'`);
    const { rule, ipVersion = 'both' } = new UfwCommandLine(this.machine.services).parse([policy, name]);
    return rule === undefined ? '' : this.ruleAction(rule, ipVersion);
  }
}
