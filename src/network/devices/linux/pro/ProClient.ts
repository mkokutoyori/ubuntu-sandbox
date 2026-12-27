import { emit, outputOf, type ToolOutput } from '../kerberos/Krb5ToolOutput';
import { helpOf, parseProArguments, type ProRequest } from './ProArguments';
import { PRO_SERVICES } from './ProTexts';
import { pythonJson, pythonYaml, type DumpedValue } from './PythonDump';

export interface ProPackage {
  readonly name: string;
  readonly version: string;
  readonly component: 'main' | 'universe' | null;
}

export interface ProUpdate {
  readonly name: string;
  readonly version: string;
  readonly security: boolean;
}

export interface ProHost {
  readonly uid: number;
  readonly version: string;
  readonly outputIsPiped: boolean;
  readonly nowMs: number;
  userCode(): string;
  read(path: string): string | null;
  write(path: string, content: string, mode: number): void;
  installed(): readonly ProPackage[];
  updates(): readonly ProUpdate[];
  aptRefreshedAtMs(): number | null;
}

type Run = Extract<ProRequest, { kind: 'run' }>;

const PRO_HOME = 'https://ubuntu.com/pro';
const DASHBOARD = `${PRO_HOME}/dashboard`;
const UNATTACHED = `This machine is not attached to an Ubuntu Pro subscription.\nSee ${PRO_HOME}`;
const CLOUD_IMAGES = 'https://canonical-ubuntu-pro-client.readthedocs-hosted.com/en/latest/explanations/what_are_ubuntu_pro_cloud_instances.html';
const CONFIG_PATH = '/etc/ubuntu-advantage/uaclient.conf';
const USER_CONFIG_PATH = '/var/lib/ubuntu-advantage/user-config.json';
const SECURITY_URL = 'https://ubuntu.com/security';
const VULNERABILITY_URL = 'https://security-metadata.canonical.com/oval/';
const NAME_NOT_KNOWN = '[Errno -2] Name or service not known';
const STANDARD_SUPPORT_YEAR = 2027;
const EXPANDED_SUPPORT_YEAR = 2032;
const DAY_MS = 86_400_000;
const LIST_WIDTH = 80;
const REBOOT_REQUIRED = '/var/run/reboot-required';

class ProError extends Error {
  constructor(message: string, readonly code: string, readonly info: Readonly<Record<string, string>> | null = null, readonly status = 1) { super(message); }
}

class Finished extends Error {
  constructor(readonly status: number) { super(`exit ${status}`); }
}

const CONFIG_DEFAULTS: Readonly<Record<string, string | number | boolean | null>> = {
  http_proxy: null, https_proxy: null, apt_http_proxy: null, apt_https_proxy: null, ua_apt_http_proxy: null, ua_apt_https_proxy: null,
  global_apt_http_proxy: null, global_apt_https_proxy: null, update_messaging_timer: 21600, metering_timer: 14400, apt_news: true,
  apt_news_url: 'https://motd.ubuntu.com/aptnews.json', vulnerability_data_url_prefix: VULNERABILITY_URL, lxd_guest_attach: 'off',
};
const CONFIG_KEYS = Object.keys(CONFIG_DEFAULTS);
const pythonValue = (value: string | number | boolean | null): string => (value === null ? 'None' : value === true ? 'True' : value === false ? 'False' : String(value));
const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

function packageList(names: readonly string[]): string {
  const lines: string[] = [];
  let line = ' ';
  for (const name of names) {
    if (line !== ' ' && line.length + 1 + name.length > LIST_WIDTH) {
      lines.push(line);
      line = ' ';
    }
    line += ` ${name}`;
  }
  return `${[...lines, line].join('\n')}\n\n`;
}

export class ProClient {
  readonly output: ToolOutput = outputOf();

  constructor(private readonly host: ProHost, private readonly args: readonly string[]) {}

  run(): ToolOutput {
    const args = this.args[0] === 'version' ? ['--version', ...this.args.slice(1)] : this.args;
    const request = parseProArguments(args.length === 0 ? ['--help'] : args);
    if (request.kind === 'help') this.say(`${request.text}\n`);
    else if (request.kind === 'version') this.say(`${this.host.version}\n`);
    else if (request.kind === 'refused') {
      this.complain(request.text);
      this.output.exitCode = 2;
    } else this.execute(request);
    return this.output;
  }

  private say(text: string): void { emit(this.output, 'stdout', text); }
  private complain(text: string): void { emit(this.output, 'stderr', text); }

  private execute(request: Run): void {
    const format = request.options.get('--format');
    const structured = ['attach', 'detach', 'enable', 'disable', 'status'].includes(request.verb) && (format === 'json' || format === 'yaml') ? format : null;
    if (this.host.outputIsPiped && ['status', 'security-status'].includes(request.verb) && format !== 'json' && format !== 'yaml') {
      this.complain(`WARNING: this output is intended to be human readable, and subject to change.\nIn scripts, prefer using machine readable data from the \`pro api\` command,\nor use \`pro ${request.verb} --format json\`.\n\n`);
    }
    try {
      this.actions[request.verb](request);
    } catch (error) {
      if (error instanceof Finished) {
        this.output.exitCode = error.status;
        return;
      }
      if (!(error instanceof ProError)) throw error;
      this.output.exitCode = error.status;
      if (structured === null) this.complain(`${error.message}\n`);
      else this.reportFailure(request.verb, error, structured);
    }
  }

  private reportFailure(verb: string, error: ProError, format: 'json' | 'yaml'): void {
    const entry: DumpedValue = {
      type: 'system', service: null, message: error.message, message_code: error.code, ...(error.info === null ? {} : { additional_info: error.info }),
    };
    if (verb !== 'status') {
      this.say(`${pythonJson({ _schema_version: '0.1', result: 'failure', processed_services: [], failed_services: [], errors: [entry], warnings: [], needs_reboot: false })}\n`);
      return;
    }
    const failure: DumpedValue = { environment_vars: [], errors: [entry], result: 'failure', services: [], warnings: [] };
    this.say(format === 'json' ? `${pythonJson(failure)}\n` : `${pythonYaml(failure)}\n`);
  }

  private needsRoot(): void { if (this.host.uid !== 0) throw new ProError('This command must be run as root (try using sudo).', 'nonroot-user'); }
  private needsAttachment(): never { throw new ProError(UNATTACHED, 'unattached'); }
  private unreachable(url: string): never { throw new ProError(`Failed to connect to ${url}\n${NAME_NOT_KNOWN}\n`, 'connectivity-error'); }

  private readonly actions: Readonly<Record<string, (request: Run) => void>> = {
    status: (request) => this.status(request),
    help: ({ operands: [service], options }) => this.help(service, options.get('--format') === 'json'),
    'security-status': ({ options }) => this.securityStatus(options),
    attach: (request) => this.attach(request),
    'auto-attach': () => {
      this.needsRoot();
      throw new ProError(`Auto-attach image support is not available on this image\nSee: ${CLOUD_IMAGES}`, 'auto-attach-image-not-viable');
    },
    detach: ({ options }) => {
      this.needsAssumeYes(options);
      this.needsRoot();
      this.needsAttachment();
    },
    enable: ({ operands, options }) => this.changeServices('enable', operands, options),
    disable: ({ operands, options }) => this.changeServices('disable', operands, options),
    refresh: ({ operands: [target] }) => this.refresh(target),
    system: () => this.say(`${helpOf('system')}\n`),
    'system reboot-required': () => this.say(`${this.rebootRequired()}\n`),
    config: () => this.say(`${helpOf('config')}\n`),
    'config show': ({ operands: [key] }) => this.showConfig(key),
    'config set': ({ operands: [pair] }) => this.setConfig(pair),
    'config unset': ({ operands: [key] }) => this.unsetConfig(key),
    fix: ({ operands: [issue], options }) => this.fix(issue, options.has('--dry-run')),
    cve: ({ operands: [issue] }) => {
      this.needsIssue(issue, 'cve', /^cve-\d{4}-\d{4,7}$/i);
      this.unreachable(`${VULNERABILITY_URL}com.ubuntu.jammy.pro-client.json.xz`);
    },
    cves: ({ options }) => {
      if (options.has('--fixable') && options.has('--unfixable')) throw new ProError('Error: Cannot use unfixable together with fixable.', 'invalid-option-combination');
      this.unreachable(`${VULNERABILITY_URL}com.ubuntu.jammy.pro-client.json.xz`);
    },
    'collect-logs': ({ options }) => this.collectLogs(options.get('--output') ?? 'pro_logs.tar.gz'),
    api: (request) => this.api(request),
  };

  private status({ options }: Run): void {
    if (options.has('--simulate-with-token')) throw new ProError(`Invalid token. See ${DASHBOARD}`, 'attach-invalid-token');
    const all = options.has('--all');
    const services = PRO_SERVICES.filter((service) => all || service.available);
    const format = options.get('--format') ?? 'tabular';
    if (format !== 'tabular') {
      const content = this.statusContent(services);
      this.say(format === 'json' ? `${pythonJson(content)}\n` : `${pythonYaml(content)}\n`);
      return;
    }
    const row = (name: string, available: string, description: string): string => `${name.padEnd(17)}${available.padEnd(11)}${description}\n`;
    this.say(row('SERVICE', 'AVAILABLE', 'DESCRIPTION') + services.map((service) => row(service.name, service.available ? 'yes' : 'no', service.description)).join('')
      + (all ? '' : "\nFor a list of all Ubuntu Pro services, run 'pro status --all'\n") + `\n${UNATTACHED}\n`);
  }

  private statusContent(services: typeof PRO_SERVICES): DumpedValue {
    const settings = this.userConfig();
    return {
      _doc: 'Content provided in json response is currently considered Experimental and may change', _schema_version: '0.1', version: this.host.version,
      machine_id: null, attached: false, effective: null, expires: null, origin: null,
      services: services.map(({ name, description, available }) => ({ name, description, description_override: null, available: available ? 'yes' : 'no' })),
      execution_status: 'inactive', execution_details: 'No Ubuntu Pro operations are running', features: {}, notices: [],
      contract: { id: '', name: '', created_at: '', products: [], tech_support_level: 'n/a' },
      account: { name: '', id: '', created_at: '', external_account_ids: [] }, simulated: false,
      config_path: CONFIG_PATH,
      config: {
        contract_url: 'https://contracts.canonical.com', data_dir: '/var/lib/ubuntu-advantage', log_file: '/var/log/ubuntu-advantage.log', log_level: 'debug',
        security_url: SECURITY_URL, ua_config: settings,
      },
      environment_vars: [], result: 'success', errors: [], warnings: [],
    };
  }

  private help(service: string | undefined, json: boolean): void {
    if (service === undefined) {
      this.say(`${helpOf('')}\n`);
      return;
    }
    const known = PRO_SERVICES.find(({ name }) => name === service);
    if (known === undefined) throw new ProError(`No help available for '${service}'`, 'no-help-content');
    const answer = { name: service, available: known.available ? 'yes' : 'no', help: known.help };
    this.say(json ? `${pythonJson(answer, false)}\n` : Object.entries(answer).map(([key, value]) => `${key[0].toUpperCase()}${key.slice(1)}:\n${value}\n\n`).join(''));
  }

  private counts(): { readonly all: readonly ProPackage[]; readonly main: number; readonly universe: number; readonly unknown: number } {
    const all = this.host.installed();
    const from = (component: ProPackage['component']): number => all.filter((entry) => entry.component === component).length;
    return { all, main: from('main'), universe: from('universe'), unknown: from(null) };
  }

  private summary(shown: 'all' | 'esm-infra' | 'esm-apps' | 'third-party' | 'unknown'): void {
    const { all, main, universe, unknown } = this.counts();
    const offset = ' '.repeat(String(all.length).length + 1);
    const line = (kind: typeof shown, count: number, one: string, many: string, always = false): string => (
      (shown === 'all' && (count > 0 || always)) || shown === kind ? `${offset}${count} ${plural(count, one, many)}\n` : '');
    const archive = (kind: 'esm-infra' | 'esm-apps', count: number, repository: string): string => line(
      kind, count, `package from Ubuntu ${repository} repository`, `packages from Ubuntu ${repository} repository`, kind === 'esm-infra');
    this.say(`${all.length} packages installed:\n${archive('esm-infra', main, 'Main/Restricted')}${archive('esm-apps', universe, 'Universe/Multiverse')}`
      + `${line('third-party', 0, 'package from a third party', 'packages from third parties')}`
      + `${line('unknown', unknown, 'package no longer available for download', 'packages no longer available for download')}\n`);
  }

  private advertise(service: string, repository: string): void {
    this.say(`Ubuntu Pro with '${service}' enabled provides security updates for\n${repository} packages until ${EXPANDED_SUPPORT_YEAR}.\n\n`);
  }

  private securityStatus(options: ReadonlyMap<string, string>): void {
    const format = options.get('--format') ?? 'text';
    if (format !== 'text') {
      const content = this.securityContent();
      this.say(format === 'json' ? `${pythonJson(content)}\n` : `${pythonYaml(content)}\n`);
    } else if (options.has('--thirdparty')) {
      this.summary('third-party');
      this.say('You have no packages installed from a third party.\n');
    } else if (options.has('--unavailable')) this.listUnavailable();
    else if (options.has('--esm-infra')) {
      this.summary('esm-infra');
      this.say(`This machine is receiving security patching for Ubuntu Main/Restricted\nrepository until ${STANDARD_SUPPORT_YEAR}.\n\n`);
      this.advertise('esm-infra', 'Main/Restricted');
      this.say("Run 'pro help esm-infra' to learn more\n\n");
    } else if (options.has('--esm-apps')) {
      this.summary('esm-apps');
      this.advertise('esm-apps', 'Universe/Multiverse');
      this.say("Run 'pro help esm-apps' to learn more\n\n");
      const covered = this.host.installed().filter(({ component }) => component === 'universe').map(({ name }) => name).sort();
      if (covered.length > 0) this.say(`Installed packages covered by esm-apps:\n${packageList(covered)}`);
    } else this.securityOverview();
  }

  private listUnavailable(): void {
    this.summary('unknown');
    const names = this.host.installed().filter(({ component }) => component === null).map(({ name }) => name);
    if (names.length === 0) {
      this.say('You have no packages installed that are no longer available.\n');
      return;
    }
    this.say('Packages that are not available for download may be left over from a\nprevious release of Ubuntu, may have been installed directly from a\n.deb file, or are from a source which has been disabled.\n\n'
      + `Packages:\n${packageList(names)}For example, run:\n    apt-cache show ${names[0]}\nto learn more about that package.\n`);
  }

  private securityOverview(): void {
    this.summary('all');
    this.say('To get more information about the packages, run\n    pro security-status --help\nfor a list of available options.\n\n');
    const refreshed = this.host.aptRefreshedAtMs();
    const days = refreshed === null ? null : Math.floor((this.host.nowMs - refreshed) / DAY_MS);
    if (days === null || days > 0) {
      this.say(`${days === null ? 'The system apt cache may be outdated.' : `The system apt information was updated ${days} day(s) ago.`}`
        + ' Make sure to run\n    sudo apt update\nto get the latest package information from apt.\n\n');
    }
    this.say(`This machine is receiving security patching for Ubuntu Main/Restricted\nrepository until ${STANDARD_SUPPORT_YEAR}.\nThis machine is NOT attached to an Ubuntu Pro subscription.\n\n`);
    this.advertise('esm-infra', 'Main/Restricted');
    if (this.counts().universe > 0) this.advertise('esm-apps', 'Universe/Multiverse');
    this.say(`Try Ubuntu Pro with a free personal subscription on up to 5 machines.\nLearn more at ${PRO_HOME}\n\n`);
  }

  private securityContent(): DumpedValue {
    const { all, main, universe, unknown } = this.counts();
    const updates = this.host.updates().filter(({ security }) => security);
    return {
      _schema_version: '0.1',
      summary: {
        ua: { attached: false, enabled_services: [], entitled_services: [] }, num_installed_packages: all.length, num_main_packages: main, num_restricted_packages: 0,
        num_universe_packages: universe, num_multiverse_packages: 0, num_third_party_packages: 0, num_unknown_packages: unknown, num_esm_infra_packages: 0, num_esm_apps_packages: 0,
        num_esm_infra_updates: 0, num_esm_apps_updates: 0, num_standard_security_updates: updates.length, reboot_required: this.rebootRequired(),
      },
      packages: updates.map(({ name, version }) => ({ package: name, version, service_name: 'standard-security', status: 'upgrade_available', origin: 'security.ubuntu.com' })),
      livepatch: { fixed_cves: [] },
    };
  }

  private rebootRequired(): string { return this.host.read(REBOOT_REQUIRED) === null ? 'no' : 'yes'; }

  private attach({ operands: [token], options }: Run): void {
    this.needsRoot();
    const file = options.get('--attach-config');
    if (token !== undefined && file !== undefined) {
      throw new ProError('Do not pass the TOKEN arg if you are using --attach-config.\nInclude the token in the attach-config file instead.\n    ', 'attach-token-xor-config');
    }
    if (file !== undefined) {
      const content = this.host.read(file);
      if (content === null) {
        this.complain(`${helpOf('attach').split('\n\n')[0]}\npro attach: error: argument --attach-config: can't open '${file}': [Errno 2] No such file or directory: '${file}'\n`);
        throw new Finished(2);
      }
      if (!/^token:\s*\S/m.test(content)) {
        throw new ProError(`Error while reading ${file}:\nGot value with incorrect type for field "token":\nExpected value with type StringDataValue but got type: null`, 'attach-config-read-error');
      }
    } else if (token === undefined) {
      if (options.get('--format') === 'json') throw new ProError('This attach flow does not support --format with value: json', 'magic-attach-invalid-param');
      this.say(`Initiating attach operation...\n\nPlease sign in to your Ubuntu Pro account at this link:\n${PRO_HOME}/attach\nAnd provide the following code: \x1b[1m${this.host.userCode()}\x1b[0m\n`);
      this.say('Failed to perform attach...\n');
      throw new ProError('The magic attach token is invalid, has expired or never existed', 'magic-attach-token-error');
    }
    throw new ProError(`Invalid token. See ${DASHBOARD}`, 'attach-invalid-token');
  }

  private needsAssumeYes(options: ReadonlyMap<string, string>): void {
    if (options.get('--format') === 'json' && !options.has('--assume-yes')) {
      throw new ProError('json formatted response requires --assume-yes flag.', 'json-format-require-assume-yes');
    }
  }

  private changeServices(operation: 'enable' | 'disable', names: readonly string[], options: ReadonlyMap<string, string>): void {
    this.needsAssumeYes(options);
    this.needsRoot();
    const isKnown = (name: string): boolean => name === 'cis' || PRO_SERVICES.some((service) => service.name === name);
    const [known, unknown] = [names.filter(isKnown), names.filter((name) => !isKnown(name))].map((list) => list.join(', '));
    const invalid = `Cannot ${operation} unknown service '${unknown}'.\n`;
    const valid = `Cannot ${operation} services when unattached - nothing to do.\nTo use '${known}' you need an Ubuntu Pro subscription.\n`
      + `Personal and community subscriptions are available at no charge.\nSee ${PRO_HOME}`;
    if (known !== '' && unknown !== '') {
      throw new ProError(`${invalid}\n${valid}`, 'mixed-services-failure-unattached', { operation, valid_service: known, invalid_service: unknown, service_msg: '' });
    }
    if (known !== '') throw new ProError(valid, 'valid-service-failure-unattached', { operation, valid_service: known });
    throw new ProError(invalid.trimEnd(), 'invalid-service-or-failure', { operation, invalid_service: unknown, service_msg: '' });
  }

  private refresh(target: string | undefined): void {
    this.needsRoot();
    if (target === undefined || target === 'config') this.say('Successfully processed your pro configuration.\n');
    if (target === undefined || target === 'contract') this.needsAttachment();
    if (target === 'messages') this.say('Successfully updated Ubuntu Pro related APT and MOTD messages.\n');
  }

  private userConfig(): Record<string, string | number | boolean | null> {
    const settings = { ...CONFIG_DEFAULTS };
    try {
      for (const [key, value] of Object.entries(JSON.parse(this.host.read(USER_CONFIG_PATH) ?? '{}') as Record<string, string | number | boolean | null>)) {
        if (value !== null && key in settings) settings[key] = value;
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    return settings;
  }

  private showConfig(key: string | undefined): void {
    const settings = this.userConfig();
    if (key === undefined) {
      const width = Math.max(...CONFIG_KEYS.map((name) => name.length)) + 1;
      this.say(CONFIG_KEYS.map((name) => `${name.padEnd(width)} ${pythonValue(settings[name])}\n`).join(''));
      return;
    }
    if (!CONFIG_KEYS.includes(key)) throw new ProError(`\n'${key}' must be one of: ${CONFIG_KEYS.join(', ')}`, 'invalid-arg-choice');
    this.say(`${key} ${pythonValue(settings[key])}\n`);
  }

  private refuseConfig(verb: 'set' | 'unset', message: string, code: string): never {
    this.say(`${helpOf(`config ${verb}`)}\n`);
    throw new ProError(message, code);
  }

  private storeConfig(key: string, value: string | number | boolean | null): void {
    const stored = { ...this.userConfig(), [key]: value };
    const changed = Object.fromEntries(Object.entries(stored).filter(([name, one]) => one !== null && one !== CONFIG_DEFAULTS[name]));
    this.host.write(USER_CONFIG_PATH, pythonJson(changed), 0o600);
  }

  private setConfig(pair: string): void {
    this.needsRoot();
    const [key, value, ...rest] = pair.split('=');
    if (value === undefined || rest.length > 0) this.refuseConfig('set', `\nExpected <key>=<value> but found: ${pair}`, 'generic-invalid-format');
    if (!CONFIG_KEYS.includes(key)) this.refuseConfig('set', `\n<key> must be one of: ${CONFIG_KEYS.join(', ')}`, 'invalid-arg-choice');
    if (value.trim() === '') this.refuseConfig('set', `Empty value provided for ${key}.`, 'empty-value');
    if (key.includes('proxy')) {
      if (key.startsWith('apt_')) this.say(`Warning: ${key} has been renamed to global_${key}.\n`);
      if (!/^https?:\/\/[^/\s:]+(:\d+)?\/?$/.test(value)) throw new ProError(`"${value}" is not a valid url. Not setting as proxy.`, 'proxy-invalid-url');
      throw new ProError(`"${value}" is not working. Not setting as proxy.`, 'proxy-not-working');
    }
    if (key === 'apt_news') {
      if (!/^(true|false)$/i.test(value)) throw new ProError('\n<value> must be one of: true, false', 'invalid-arg-choice');
      this.storeConfig(key, value.toLowerCase() === 'true');
    } else if (key.endsWith('_timer')) {
      if (!/^\+?\d+$/.test(value)) {
        this.say(`${helpOf('config set')}\n\n`);
        throw new ProError(`Cannot set ${key} to ${value}: <value> for interval must be a positive integer.`, 'invalid-posint-config-value');
      }
      this.storeConfig(key, Number(value));
    } else if (key === 'lxd_guest_attach') this.needsAttachment();
    else this.storeConfig(key, value);
  }

  private unsetConfig(key: string): void {
    this.needsRoot();
    if (!CONFIG_KEYS.includes(key)) this.refuseConfig('unset', `\n<key> must be one of: ${CONFIG_KEYS.join(', ')}`, 'invalid-arg-choice');
    if (/^apt_https?_proxy$/.test(key)) this.say(`Warning: ${key} has been renamed to global_${key}.\n`);
    this.storeConfig(key, null);
  }

  private needsIssue(issue: string, command: string, pattern: RegExp): void {
    if (pattern.test(issue)) return;
    throw new ProError(`Error: issue "${issue}" is not recognized.\nUsage: "pro ${command} CVE-yyyy-nnnn" or "pro ${command} USN-nnnn"`, 'invalid-security-issue-id-format');
  }

  private fix(issue: string, dryRun: boolean): void {
    this.needsIssue(issue, 'fix', /^(cve-\d{4}-\d{4,7}|usn-\d{4}(-\d{1,2})?|lsn-\d{4}-\d{1,2})$/i);
    if (dryRun) this.say('\x1b[1mWARNING: The option --dry-run is being used.\nNo packages will be installed when running this command.\x1b[0m\n');
    const name = issue.toUpperCase();
    this.unreachable(`${SECURITY_URL}/${name.startsWith('CVE') ? 'cves' : 'notices'}/${name}.json`);
  }

  private collectLogs(path: string): void {
    this.host.write(path, ['pro-status', 'pro-journal', 'uaclient.conf'].map((name) => `${name}\n`).join(''), 0o600);
  }

  private api({ operands: [endpoint], options, words }: Run): void {
    const data = options.get('--data') ?? '';
    if (words.length > 0 && data !== '') throw new ProError('Cannot provide both --args and --data at the same time', 'api-error-args-and-data-together');
    const answer = (body: DumpedValue, failure: { readonly title: string; readonly code: string } | null): void => {
      this.say(`${pythonJson({
        _schema_version: 'v1', data: body, errors: failure === null ? [] : [{ ...failure, meta: {} }], result: failure === null ? 'success' : 'failure', version: this.host.version, warnings: [],
      })}\n`);
      if (failure !== null) this.output.exitCode = 1;
    };
    const refuse = (title: string, code: string): void => answer({ meta: { environment_vars: [] } }, { title, code });
    const attributes = this.endpoints[endpoint];
    if (attributes === undefined) refuse(`'${endpoint}' is not a valid endpoint`, 'api-invalid-endpoint');
    else if (words.length > 0 || data !== '') refuse(`${endpoint} accepts no arguments`, 'api-no-argument-for-endpoint');
    else answer({ attributes: attributes.of(), meta: { environment_vars: [] }, type: attributes.type }, null);
  }

  private readonly endpoints: Readonly<Record<string, { readonly type: string; of(): DumpedValue }>> = {
    'u.pro.version.v1': { type: 'Version', of: () => ({ installed_version: this.host.version }) },
    'u.pro.status.is_attached.v1': {
      type: 'IsAttached', of: () => ({ contract_remaining_days: 0, contract_status: null, is_attached: false, is_attached_and_contract_valid: false }),
    },
    'u.pro.status.enabled_services.v1': { type: 'EnabledServices', of: () => ({ enabled_services: [] }) },
    'u.pro.packages.summary.v1': {
      type: 'PackageSummary',
      of: () => {
        const { all, main, universe, unknown } = this.counts();
        return {
          summary: {
            num_installed_packages: all.length, num_esm_apps_packages: 0, num_esm_infra_packages: 0, num_main_packages: main, num_multiverse_packages: 0, num_restricted_packages: 0,
            num_third_party_packages: 0, num_universe_packages: universe, num_unknown_packages: unknown,
          },
        };
      },
    },
    'u.pro.packages.updates.v1': {
      type: 'PackageUpdates',
      of: () => {
        const updates = this.host.updates();
        const security = updates.filter((update) => update.security).length;
        return {
          summary: { num_updates: updates.length, num_esm_apps_updates: 0, num_esm_infra_updates: 0, num_standard_security_updates: security, num_standard_updates: updates.length - security },
          updates: updates.map((update) => ({
            origin: update.security ? 'security.ubuntu.com' : 'archive.ubuntu.com', package: update.name, provided_by: update.security ? 'standard-security' : 'standard-updates',
            status: 'upgrade_available', version: update.version,
          })),
        };
      },
    },
    'u.pro.security.status.reboot_required.v1': {
      type: 'RebootRequired',
      of: () => {
        const required = this.rebootRequired();
        const names = [...new Set((this.host.read(`${REBOOT_REQUIRED}.pkgs`) ?? '').split('\n').filter((name) => name !== ''))].sort();
        const isKernel = (name: string): boolean => /^(linux-image-|linux-base$)/.test(name);
        return {
          livepatch_enabled: false, livepatch_enabled_and_kernel_patched: false, livepatch_state: null, livepatch_support: null, reboot_required: required,
          reboot_required_packages: required === 'no' ? { kernel_packages: null, standard_packages: null }
            : { kernel_packages: names.filter(isKernel), standard_packages: names.filter((name) => !isKernel(name)) },
        };
      },
    },
    'u.security.package_manifest.v1': {
      type: 'PackageManifest', of: () => ({ package_manifest: this.host.installed().map(({ name, version }) => `${name}\t${version}\n`).join('') }),
    },
  };
}
