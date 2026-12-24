import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { WG_CONFIG_DIRECTORY, WG_QUICK_BINARY } from '@/network/wireguard/WireGuardFiles';

const PROGRAM = 'wg-quick';
const VERBS = ['up', 'down', 'save', 'strip'] as const;
type Verb = (typeof VERBS)[number];

const INTERFACE_NAME = /^[a-zA-Z0-9_=+.-]{1,15}$/;
const DEFAULT_TABLE = 51820;
const WIREGUARD_OVERHEAD = 80;
const ETHERNET_MTU = 1500;

const USAGE = [
  `Usage: ${PROGRAM} [ up | down | save | strip ] [ CONFIG_FILE | INTERFACE ]`,
  '',
  '  CONFIG_FILE is a configuration file, whose filename is the interface name',
  '  followed by `.conf\'. Otherwise, INTERFACE is an interface name, with',
  '  configuration found at /etc/wireguard/INTERFACE.conf. It is to be readable',
  "  by wg(8)'s `setconf' sub-command, with the exception of the following additions",
  `  to the [Interface] section, which are handled by ${PROGRAM}:`,
  '',
  '  - Address: may be specified one or more times and contains one or more',
  '    IP addresses (with an optional CIDR mask) to be set for the interface.',
  '  - DNS: an optional DNS server to use while the device is up.',
  '  - MTU: an optional MTU for the interface; if unspecified, auto-calculated.',
  '  - Table: an optional routing table to which routes will be added; if',
  "    unspecified or `auto', the default table is used. If `off', no routes",
  '    are added.',
  '  - PreUp, PostUp, PreDown, PostDown: script snippets which will be executed',
  '    by bash(1) at the corresponding phases of the link, most commonly used',
  "    to configure DNS. The string `%i' is expanded to INTERFACE.",
  "  - SaveConfig: if set to `true', the configuration is saved from the current",
  '    state of the interface upon shutdown.',
  '',
  'See wg-quick(8) for more info and examples.',
].join('\n');

interface TunnelConfig {
  readonly file: string;
  readonly name: string;
  readonly addresses: string[];
  readonly dns: string[];
  readonly searchDomains: string[];
  readonly hooks: Record<'preup' | 'postup' | 'predown' | 'postdown', string[]>;
  mtu: string;
  table: string;
  saves: boolean;
  wireguard: string;
}

class Stopped extends Error {
  constructor(readonly status: number) { super(); }
}

const quoted = (word: string): string => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`);
const familyOf = (address: string): '-4' | '-6' => (address.includes(':') ? '-6' : '-4');

class WgQuick {
  private readonly messages: string[] = [];
  private dnsWasSet = false;
  private firewallWasSet = false;

  constructor(private readonly ctx: LinuxCommandContext) {}

  run(verb: Verb, operand: string): { output: string; exitCode: number; stderr: string } {
    let output = '';
    let exitCode = 0;
    try {
      const config = this.parse(operand);
      if (verb === 'up') this.up(config);
      else if (verb === 'down') this.down(config);
      else if (verb === 'save') this.save(config);
      else output = `${config.wireguard}\n`;
    } catch (stop) {
      if (!(stop instanceof Stopped)) throw stop;
      exitCode = stop.status;
    }
    return { output, exitCode, stderr: this.messages.map((line) => `${line}\n`).join('') };
  }

  private die(message: string): never {
    this.messages.push(`${PROGRAM}: ${message}`);
    throw new Stopped(1);
  }

  private query(command: string): string {
    return this.ctx.executor.executeChild(command).stdout ?? '';
  }

  private cmd(argv: readonly string[], shown: readonly string[] = argv, script = argv.map(quoted).join(' ')): void {
    this.messages.push(`[#] ${shown.join(' ')}`);
    const ran = this.ctx.executor.executeChild(script);
    const said = ran.output.replace(/\n$/, '').replace(/^bash: line \d+:/, `${WG_QUICK_BINARY}: line 32:`);
    if (said !== '') this.messages.push(said);
    if (ran.status !== 0) throw new Stopped(ran.status);
  }

  private parse(operand: string): TunnelConfig {
    const vfs = this.ctx.executor.vfs;
    const written = INTERFACE_NAME.test(operand) ? `${WG_CONFIG_DIRECTORY}/${operand}.conf` : operand;
    const file = vfs.normalizePath(written, this.ctx.executor.getCwd());
    const content = vfs.readFile(file);
    if (content === null) this.die(`\`${written}' does not exist`);
    const name = /(^|\/)([a-zA-Z0-9_=+.-]{1,15})\.conf$/.exec(written)?.[2];
    if (name === undefined) this.die('The config file must be a valid interface name, followed by .conf');
    const bitsOf = (path: string): number => vfs.resolveInode(path)?.permissions ?? 0;
    if ((bitsOf(file) & bitsOf(file.slice(0, file.lastIndexOf('/')) || '/') & 0o007) !== 0) this.messages.push(`Warning: \`${file}' is world accessible`);
    const config: TunnelConfig = {
      file, name, addresses: [], dns: [], searchDomains: [], hooks: { preup: [], postup: [], predown: [], postdown: [] },
      mtu: '', table: '', saves: false, wireguard: '',
    };
    let inInterface = false;
    for (const line of content.replace(/\n$/, '').split('\n')) {
      const stripped = line.replace(/#.*$/, '');
      const equals = stripped.indexOf('=');
      const key = (equals < 0 ? stripped : stripped.slice(0, equals)).trim().toLowerCase();
      const value = (equals < 0 ? stripped : stripped.slice(equals + 1)).trim();
      if (key.startsWith('[')) inInterface = key === '[interface]';
      if (inInterface && this.takesSetting(config, key, value)) continue;
      config.wireguard += `${line}\n`;
    }
    return config;
  }

  private takesSetting(config: TunnelConfig, key: string, value: string): boolean {
    const words = value.replace(/,/g, ' ').split(/\s+/).filter((word) => word !== '');
    switch (key) {
      case 'address': config.addresses.push(...words); return true;
      case 'mtu': config.mtu = value; return true;
      case 'dns': for (const word of words) (/^[0-9.]+$|^.*:.*$/.test(word) ? config.dns : config.searchDomains).push(word); return true;
      case 'table': config.table = value; return true;
      case 'preup': case 'postup': case 'predown': case 'postdown': config.hooks[key].push(value); return true;
      case 'saveconfig':
        if (!/^(true|false)$/i.test(value)) this.die(`\`${value}' is neither true nor false`);
        config.saves = value.toLowerCase() === 'true';
        return true;
      default: return false;
    }
  }

  private hooks(config: TunnelConfig, hooks: readonly string[]): void {
    for (const hook of hooks) {
      const command = hook.replace(/%i/g, config.name);
      this.cmd([command], [command], `(${command})`);
    }
  }

  private up(config: TunnelConfig): void {
    if (this.query(`ip link show dev ${quoted(config.name)} 2>/dev/null`) !== '') this.die(`\`${config.name}' already exists`);
    try {
      this.hooks(config, config.hooks.preup);
      this.cmd(['ip', 'link', 'add', config.name, 'type', 'wireguard']);
      this.cmd([], ['wg', 'setconf', config.name, '/dev/fd/63'], `wg setconf ${quoted(config.name)} <(printf '%s' ${quoted(config.wireguard)})`);
      for (const address of config.addresses) this.cmd(['ip', familyOf(address), 'address', 'add', address, 'dev', config.name]);
      this.cmd(['ip', 'link', 'set', 'mtu', String(config.mtu || this.tunnelMtu(config)), 'up', 'dev', config.name]);
      this.setDns(config);
      for (const route of this.allowedRoutes(config)) this.addRoute(config, route);
      this.hooks(config, config.hooks.postup);
    } catch (stop) {
      if (stop instanceof Stopped) this.deleteInterface(config);
      throw stop;
    }
  }

  private allowedRoutes(config: TunnelConfig): string[] {
    const listed = this.query(`wg show ${quoted(config.name)} allowed-ips`).split('\n').flatMap((line) => line.split(/\s+/).slice(1));
    return listed.filter((route) => /^[0-9a-z:.]+\/[0-9]+$/.test(route)).sort((a, b) => Number(b.split('/')[1]) - Number(a.split('/')[1]) || (a < b ? 1 : -1));
  }

  private tunnelMtu(config: TunnelConfig): number {
    const mtuBehind = (route: string): number => {
      const direct = /mtu ([0-9]+)/.exec(route);
      const device = /dev ([^ ]+)/.exec(route);
      const found = direct ?? (device === null ? null : /mtu ([0-9]+)/.exec(this.query(`ip link show dev ${quoted(device[1])}`)));
      return found === null ? 0 : Number(found[1]);
    };
    const endpoints = this.query(`wg show ${quoted(config.name)} endpoints`).split('\n').map((line) => /\t\[?([a-z0-9:.]+)\]?:[0-9]+$/.exec(line)?.[1]);
    const outer = Math.max(0, ...endpoints.filter((address) => address !== undefined).map((address) => mtuBehind(this.query(`ip route get ${address}`))));
    return (outer || mtuBehind(this.query('ip route show default').split('\n')[0]) || ETHERNET_MTU) - WIREGUARD_OVERHEAD;
  }

  private setDns(config: TunnelConfig): void {
    if (config.dns.length === 0) return;
    const lines = [...config.dns.map((server) => `nameserver ${server}`), ...(config.searchDomains.length === 0 ? [] : [`search ${config.searchDomains.join(' ')}`])];
    const argv = ['resolvconf', '-a', config.name, '-m', '0', '-x'];
    this.cmd(argv, argv, `printf '%s\\n' ${lines.map(quoted).join(' ')} | ${argv.map(quoted).join(' ')}`);
    this.dnsWasSet = true;
  }

  private addRoute(config: TunnelConfig, route: string): void {
    if (config.table === 'off') return;
    const family = familyOf(route);
    if (config.table !== '' && config.table !== 'auto') this.cmd(['ip', family, 'route', 'add', route, 'dev', config.name, 'table', config.table]);
    else if (route.endsWith('/0')) this.addDefault(config, route);
    else if (this.query(`ip ${family} route show dev ${quoted(config.name)} match ${route} 2>/dev/null`).trim() === '') {
      this.cmd(['ip', family, 'route', 'add', route, 'dev', config.name]);
    }
  }

  private markOf(config: TunnelConfig): number | null {
    const mark = this.query(`wg show ${quoted(config.name)} fwmark`).trim();
    return mark === '' || mark === 'off' ? null : Number(mark);
  }

  private addDefault(config: TunnelConfig, route: string): void {
    let table = this.markOf(config);
    if (table === null) {
      table = DEFAULT_TABLE;
      while (this.query(`ip -4 route show table ${table} 2>/dev/null`).trim() !== '' || this.query(`ip -6 route show table ${table} 2>/dev/null`).trim() !== '') table++;
      this.cmd(['wg', 'set', config.name, 'fwmark', String(table)]);
    }
    const family = familyOf(route);
    this.cmd(['ip', family, 'route', 'add', route, 'dev', config.name, 'table', String(table)]);
    this.cmd(['ip', family, 'rule', 'add', 'not', 'fwmark', String(table), 'table', String(table)]);
    this.cmd(['ip', family, 'rule', 'add', 'table', 'main', 'suppress_prefixlength', '0']);
    if (family === '-4') this.cmd(['sysctl', '-q', 'net.ipv4.conf.all.src_valid_mark=1']);
    const marker = `-m comment --comment "wg-quick(8) rule for ${config.name}"`;
    const guards = [...this.query(`ip -o ${family} addr show dev ${quoted(config.name)} 2>/dev/null`).matchAll(/inet6? ([0-9a-f:.]+)\/[0-9]+/g)]
      .map(([, address]) => `-I PREROUTING ! -i ${config.name} -d ${address} -m addrtype ! --src-type LOCAL -j DROP ${marker}`);
    const rules = [
      '*raw', ...guards, 'COMMIT', '*mangle', `-I POSTROUTING -m mark --mark ${table} -p udp -j CONNMARK --save-mark ${marker}`,
      `-I PREROUTING -p udp -j CONNMARK --restore-mark ${marker}`, 'COMMIT',
    ];
    const restore = `${family === '-4' ? 'iptables' : 'ip6tables'}-restore`;
    this.cmd([restore, '-n'], [restore, '-n'], `printf '%s\\n' ${rules.map(quoted).join(' ')} | ${restore} -n`);
    this.firewallWasSet = true;
  }

  private deleteInterface(config: TunnelConfig): void {
    const lenient = (step: () => void): void => {
      try { step(); } catch (stop) { if (!(stop instanceof Stopped)) throw stop; }
    };
    if (this.dnsWasSet) lenient(() => this.unsetDns(config));
    if (this.firewallWasSet) lenient(() => this.removeFirewall(config));
    const mark = config.table === '' || config.table === 'auto' ? this.markOf(config) : null;
    if (mark !== null && /\/0(\s|$)/.test(this.query(`wg show ${quoted(config.name)} allowed-ips`))) {
      for (const family of ['-4', '-6']) {
        while (this.query(`ip ${family} rule show 2>/dev/null`).includes(`lookup ${mark}`)) this.cmd(['ip', family, 'rule', 'delete', 'table', String(mark)]);
        while (this.query(`ip ${family} rule show 2>/dev/null`).includes('from all lookup main suppress_prefixlength 0')) {
          this.cmd(['ip', family, 'rule', 'delete', 'table', 'main', 'suppress_prefixlength', '0']);
        }
      }
    }
    this.cmd(['ip', 'link', 'delete', 'dev', config.name]);
  }

  private unsetDns(config: TunnelConfig): void {
    if (config.dns.length > 0) this.cmd(['resolvconf', '-d', config.name, '-f']);
  }

  private removeFirewall(config: TunnelConfig): void {
    for (const iptables of ['iptables', 'ip6tables']) {
      const kept = this.query(`${iptables}-save 2>/dev/null`).split('\n')
        .filter((line) => line.startsWith('*') || line === 'COMMIT' || (line.startsWith('-A ') && line.includes(`-m comment --comment "wg-quick(8) rule for ${config.name}"`)));
      if (!kept.some((line) => line.startsWith('-A'))) continue;
      const restore = `${iptables}-restore`;
      this.cmd([restore, '-n'], [restore, '-n'], `printf '%s\\n' ${kept.map((line) => quoted(line.replace(/^-A/, '-D'))).join(' ')} | ${restore} -n`);
    }
  }

  private requireInterface(config: TunnelConfig): void {
    if (!this.query('wg show interfaces').split(/\s+/).includes(config.name)) this.die(`\`${config.name}' is not a WireGuard interface`);
  }

  private down(config: TunnelConfig): void {
    this.requireInterface(config);
    this.hooks(config, config.hooks.predown);
    if (config.saves) this.save(config);
    this.deleteInterface(config);
    this.unsetDns(config);
    this.removeFirewall(config);
    this.hooks(config, config.hooks.postdown);
  }

  private save(config: TunnelConfig): void {
    this.requireInterface(config);
    const addresses = (/^\S+\s+[A-Z]+\s+(.+)$/m.exec(this.query(`ip -all -brief address show dev ${quoted(config.name)}`))?.[1] ?? '').trim().split(/\s+/);
    const own = [
      '[Interface]', ...addresses.filter((address) => address !== '').map((address) => `Address = ${address}`),
      ...config.dns.map((server) => `DNS = ${server}`),
      ...(config.mtu === '' ? [] : [`MTU = ${config.mtu}`]), ...(config.table === '' ? [] : [`Table = ${config.table}`]),
      ...(config.saves ? ['SaveConfig = true'] : []),
      ...config.hooks.preup.map((hook) => `PreUp = ${hook}`), ...config.hooks.postup.map((hook) => `PostUp = ${hook}`),
      ...config.hooks.predown.map((hook) => `PreDown = ${hook}`), ...config.hooks.postdown.map((hook) => `PostDown = ${hook}`),
    ].map((line) => `${line}\n`).join('');
    this.messages.push(`[#] wg showconf ${config.name}`);
    const current = this.query(`wg showconf ${quoted(config.name)}`).replace(/\n+$/, '');
    this.ctx.executor.vfs.writeFile(config.file, `${current.replace('[Interface]\n', own)}\n`, 0, 0, 0o077);
    this.ctx.executor.vfs.chmod(config.file, 0o600);
  }
}

const isVerb = (word: string): word is Verb => (VERBS as readonly string[]).includes(word);

function run(ctx: LinuxCommandContext, args: string[]): { output: string; exitCode: number; stderr?: string } {
  if (args.length === 1 && ['--help', '-h', 'help'].includes(args[0])) return { output: '', stderr: `${USAGE}\n`, exitCode: 0 };
  const [verb = '', operand] = args;
  if (args.length !== 2 || !isVerb(verb)) return { output: '', stderr: `${USAGE}\n`, exitCode: 1 };
  if (ctx.executor.userMgr.currentUid !== 0) {
    const prompt = `${PROGRAM} must be run as root. Please enter the password for %u to continue: `;
    const ran = ctx.executor.executeChild(`sudo -p ${quoted(prompt)} -- ${WG_QUICK_BINARY} ${args.map(quoted).join(' ')}`);
    return { output: ran.stdout ?? '', stderr: ran.stderr ?? '', exitCode: ran.status };
  }
  return new WgQuick(ctx).run(verb, operand);
}

export const wgQuickCommand: LinuxCommand = {
  name: PROGRAM,
  package: 'wireguard-tools',
  needsNetworkContext: true,
  binaryPath: WG_QUICK_BINARY,
  manSection: 8,
  ownsHelpOption: true,
  usage: 'wg-quick [ up | down | save | strip ] [ CONFIG_FILE | INTERFACE ]',
  help: 'Set up a WireGuard interface simply.',
  helpText: USAGE,
  run(ctx: LinuxCommandContext, args: string[]): string {
    const outcome = run(ctx, args);
    return [outcome.output, outcome.stderr ?? ''].filter((text) => text !== '').join('');
  },
  runWithStatusSync: (ctx, args) => run(ctx, args),
};
