import { IPAddress, SubnetMask } from '@/network/core/types';
import { strtolWhole } from '@/network/core/CRuntime';
import { inetAton } from '@/network/core/InetAton';
import { getoptDiagnostic, shortOptions, type LongOption } from '../Getopt';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { kernelRouteTable, numericNames, symbolicNames, type KernelRoute, type RouteNamer } from '../../network/KernelRouteTable';
import { ReverseNames } from '../../network/ReverseName';
import { NetToolsExit, resolveOperand, settled, spoken, type NetToolsResult } from './NetToolsHost';
import { INET_ROUTE_USAGE, ROUTE_USAGE } from './NetToolsUsage';
import { NET_TOOLS_VERSION_TEXT, ROUTING_FAMILY_LIST } from './NetToolsVersion';
import { FAMILY_ALIASES, FAMILY_LONG_OPTION_NAMES } from './netstat/NetstatArguments';

const EXIT_BAD_OPTION = 3;
const EXIT_LOOKUP = 6;
const EXIT_SOCKET = 7;
const FAMILY_LETTER = '\u0001';

const LONG_OPTIONS: readonly LongOption[] = [
  ...FAMILY_LONG_OPTION_NAMES.map((name) => ({ name, letter: FAMILY_LETTER, takesArgument: false })),
  { name: 'extend', letter: 'e', takesArgument: false }, { name: 'verbose', letter: 'v', takesArgument: false },
  { name: 'version', letter: 'V', takesArgument: false }, { name: 'numeric', letter: 'n', takesArgument: false },
  { name: 'symbolic', letter: 'N', takesArgument: false }, { name: 'protocol', letter: 'A', takesArgument: true },
  { name: 'cache', letter: 'C', takesArgument: false }, { name: 'fib', letter: 'F', takesArgument: false },
  { name: 'help', letter: 'h', takesArgument: false },
];

interface RouteOptions {
  readonly numeric: boolean;
  readonly extended: number;
  readonly cache: boolean;
  readonly help: boolean;
  readonly family: string | null;
  readonly operands: readonly string[];
}

const badUsage = (complaint = ''): NetToolsExit => new NetToolsExit(EXIT_BAD_OPTION, `${complaint}${INET_ROUTE_USAGE}`);

function parseOptions(args: readonly string[]): RouteOptions {
  const sheltered = args.map((word) => (word === '-net' || word === '-host' ? `#${word.slice(1)}` : word));
  let options = { numeric: false, extended: 1, cache: false, help: false, family: null as string | null };
  const operands: string[] = [];
  const complaints: string[] = [];
  const family = (name: string): string => {
    const known = FAMILY_ALIASES.get(name);
    if (known === undefined) throw new NetToolsExit(1, `Unknown address family \`${name}'.`);
    return known;
  };
  for (const token of shortOptions(sheltered, 'A:eCFhnN64Vv?', LONG_OPTIONS)) {
    if (token.kind === 'operand') operands.push(token.value);
    else if (token.kind !== 'option') {
      complaints.push(getoptDiagnostic('route', token));
      options = { ...options, help: true };
    } else {
      switch (token.letter) {
        case 'n': options = { ...options, numeric: true }; break;
        case 'e': options = { ...options, extended: options.extended + 1 }; break;
        case 'C': options = { ...options, cache: true }; break;
        case 'A': options = { ...options, family: family(token.argument!) }; break;
        case FAMILY_LETTER: options = { ...options, family: family(token.long!) }; break;
        case '6': options = { ...options, family: 'inet6' }; break;
        case '4': options = { ...options, family: 'inet' }; break;
        case 'V': throw new NetToolsExit(0, '', NET_TOOLS_VERSION_TEXT);
        case 'h': case '?': options = { ...options, help: true }; break;
        default: break;
      }
    }
  }
  if (options.help && options.family === null) throw new NetToolsExit(0, [...complaints, ROUTING_FAMILY_LIST].join('\n'), ROUTE_USAGE);
  return { ...options, operands };
}

export function kernelRoutes(ctx: LinuxCommandContext): KernelRoute[] {
  return ctx.net.getRoutingTable().map((route) => ({
    network: route.network.toString(), gateway: route.nextHop?.toString() ?? null, mask: route.mask.toString(),
    prefixLength: route.mask.toCIDR(), metric: route.metric ?? 0, iface: route.iface,
  }));
}

async function showTable(ctx: LinuxCommandContext, options: RouteOptions): Promise<string> {
  const routes = kernelRoutes(ctx);
  let names: RouteNamer = numericNames;
  if (!options.numeric) {
    const reverse = new ReverseNames(ctx.executor.nss);
    await reverse.learn(routes.flatMap((route) => [...(route.gateway === null ? [] : [route.gateway]), ...(route.prefixLength === 32 ? [route.network] : [])]));
    names = symbolicNames(ctx.executor.nss, (address) => reverse.nameOf(address));
  }
  return kernelRouteTable(routes, options.extended === 1 ? 'metric' : options.extended === 2 ? 'socket' : 'everything', names);
}

interface RouteRequest {
  readonly network: IPAddress;
  readonly mask: SubnetMask | null;
  readonly host: boolean;
  readonly gateway: IPAddress | null;
  readonly device: string | null;
  readonly metric: number | null;
  readonly reject: boolean;
  readonly unmodelled: boolean;
}

function maskFrom(address: IPAddress, typed: string): SubnetMask {
  try {
    return new SubnetMask(address.toString());
  } catch {
    throw badUsage(`route: bogus netmask ${typed}\n`);
  }
}

async function parseRequest(ctx: LinuxCommandContext, words: readonly string[]): Promise<RouteRequest> {
  const kind = words[0] === '#net' ? 'net' : words[0] === '#host' ? 'host' : null;
  const rest = [...words.slice(kind === null ? 0 : 1)];
  const typed = rest.shift();
  if (typed === undefined) throw badUsage();
  const [target, length] = typed.split('/', 2);
  const prefix = length === undefined ? null : strtolWhole(length, 0);
  if (length !== undefined && (prefix === null || prefix < 0 || prefix > 32)) throw badUsage();
  let mask = prefix === null ? null : SubnetMask.fromCIDR(prefix);
  let maskText = `/${prefix}`;
  const network = target === 'default' ? new IPAddress('0.0.0.0') : await resolveOperand(ctx, target, EXIT_LOOKUP);
  const host = kind === 'host' || (kind === null && target !== 'default');
  let gateway: IPAddress | null = null;
  let device: string | null = null;
  let metric: number | null = null;
  let reject = false;
  let unmodelled = false;
  const operand = (): string => {
    const value = rest.shift();
    if (value === undefined) throw badUsage();
    return value;
  };
  while (rest.length > 0) {
    const word = rest.shift()!;
    if (word === 'metric') {
      const value = operand();
      if (!/^\d/.test(value)) throw badUsage();
      metric = Number.parseInt(value, 10);
    } else if (word === 'netmask') {
      if (mask !== null || rest.length === 0) throw badUsage();
      maskText = operand();
      mask = maskFrom(await resolveOperand(ctx, maskText, EXIT_LOOKUP), maskText);
    } else if (word === 'gw' || word === 'gateway') {
      if (gateway !== null) throw badUsage();
      const value = operand();
      if (value === 'default') throw badUsage(`route: ${value}: cannot use a NETWORK as gateway!\n`);
      gateway = await resolveOperand(ctx, value, EXIT_LOOKUP);
    } else if (word === 'mss' || word === 'mtu') {
      const value = Number.parseInt(operand(), 10) || 0;
      if (value < 64 || value > 65536) throw badUsage('route: Invalid MSS/MTU.\n');
      unmodelled = true;
    } else if (word === 'window') {
      if ((Number.parseInt(operand(), 10) || 0) < 128) throw badUsage('route: Invalid window.\n');
      unmodelled = true;
    } else if (word === 'irtt') {
      operand();
      unmodelled = true;
    } else if (word === 'reject') reject = true;
    else if (word === 'mod' || word === 'dyn' || word === 'reinstate') unmodelled = true;
    else if (word === 'device' || word === 'dev') {
      if (device !== null || rest.length === 0) throw badUsage();
      device = operand();
    } else if (device !== null || rest.length > 0) throw badUsage();
    else device = word;
  }
  if (mask !== null) {
    if (host && mask.toCIDR() !== 32) {
      const wildcard = (~inetAton(mask.toString())!.toUint32()) >>> 0;
      throw badUsage(`route: netmask ${wildcard.toString(16).padStart(8, '0')} doesn't make sense with host route\n`);
    }
    if (!network.networkAddress(mask).equals(network)) throw badUsage("route: netmask doesn't match route address\n");
  }
  return { network, mask, host, gateway, device, metric, reject, unmodelled };
}

const kernelRefusal = (call: string, reason: string): NetToolsExit => new NetToolsExit(EXIT_SOCKET, `${call}: ${reason}`);

function classfulMask(network: IPAddress): SubnetMask {
  const [first] = network.getOctets();
  if (network.toString() === '0.0.0.0') return SubnetMask.fromCIDR(0);
  return SubnetMask.fromCIDR(first < 128 ? 8 : first < 192 ? 16 : 24);
}

function addRoute(ctx: LinuxCommandContext, request: RouteRequest): void {
  const refused = (reason: string): NetToolsExit => kernelRefusal('SIOCADDRT', reason);
  if (!ctx.executor.holdsCapability('CAP_NET_ADMIN')) throw refused('Operation not permitted');
  if (request.reject || request.unmodelled) throw refused('Operation not supported');
  const mask = request.mask ?? (request.host ? SubnetMask.fromCIDR(32) : request.network.toString() === '0.0.0.0' ? SubnetMask.fromCIDR(0) : null);
  if (mask === null) throw refused('Invalid argument');
  if (request.device !== null && !ctx.net.getPorts().has(request.device)) throw refused('No such device');
  if (request.gateway === null && request.device === null) throw refused('No such device');
  const metric = request.metric ?? 0;
  const known = ctx.net.getRoutingTable().some((route) => route.type !== 'connected' && route.network.equals(request.network)
    && route.mask.toCIDR() === mask.toCIDR() && route.metric === metric);
  if (known) throw refused('File exists');
  if (request.gateway === null) {
    if (!ctx.net.addDeviceRoute(request.network, mask, request.device!, metric)) throw refused('No such device');
    return;
  }
  if (!ctx.net.gatewayReachable(request.gateway, request.device ?? undefined)) throw refused('Network is unreachable');
  if (mask.toCIDR() === 0) ctx.net.addDefaultRouteEntry(request.gateway, metric, 'add');
  else ctx.net.addStaticRoute(request.network, mask, request.gateway, metric);
}

function deleteRoute(ctx: LinuxCommandContext, request: RouteRequest): void {
  if (!ctx.executor.holdsCapability('CAP_NET_ADMIN')) throw kernelRefusal('SIOCDELRT', 'Operation not permitted');
  const mask = request.mask ?? (request.host ? SubnetMask.fromCIDR(32) : classfulMask(request.network));
  const filter = {
    ...(request.gateway === null ? {} : { nextHop: request.gateway }),
    ...(request.device === null ? {} : { iface: request.device }),
    ...(request.metric === null ? {} : { metric: request.metric }),
  };
  const gone = (mask.toCIDR() === 0 && ctx.net.removeDefaultRouteEntry(filter)) || ctx.net.removeRoute(request.network, mask, filter);
  if (!gone) throw kernelRefusal('SIOCDELRT', 'No such process');
}

async function route(ctx: LinuxCommandContext, args: readonly string[]): Promise<string> {
  const options = parseOptions(args);
  const [action, ...words] = options.operands;
  const verb = action === 'delete' ? 'del' : action;
  if (options.family !== null && options.family !== 'inet') throw new NetToolsExit(1, `route: address family ${options.family} is not implemented in this simulator`);
  if (!options.help && verb === undefined) return showTable(ctx, options);
  if (!options.help && verb !== 'add' && verb !== 'del' && verb !== 'flush') throw new NetToolsExit(EXIT_BAD_OPTION, `${ROUTE_USAGE}\n${ROUTING_FAMILY_LIST}`);
  if (verb === 'flush') throw badUsage("Flushing `inet' routing table not supported\n");
  if (options.cache) throw badUsage("Modifying `inet' routing cache not supported\n");
  if (options.help || words.length === 0) return INET_ROUTE_USAGE;
  const request = await parseRequest(ctx, words);
  (verb === 'add' ? addRoute : deleteRoute)(ctx, request);
  return '';
}

export const routeCommand: LinuxCommand = {
  name: 'route',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: 'route [-n] | route add/del [-net|-host] target [netmask Nm] [gw Gw] [dev If] [metric M]',
  help: 'Show / manipulate the IP routing table.',
  options: [
    { flag: '-n', description: 'Show numerical addresses instead of trying to resolve names.', takesArg: false },
  ],

  complete(_ctx: LinuxCommandContext, args: string[]): string[] {
    const partial = args[args.length - 1] ?? '';
    if (args.length <= 1) {
      return ['-n', 'add', 'del'].filter(w => w.startsWith(partial));
    }
    if (args.length === 2 && (args[0] === 'add' || args[0] === 'del')) {
      return ['default', '-net', '-host'].filter(w => w.startsWith(partial));
    }
    return [];
  },

  async run(ctx: LinuxCommandContext, args: string[]): Promise<string> { return spoken(await settled(() => route(ctx, args))); },
  runWithStatus: (ctx: LinuxCommandContext, args: string[]): Promise<NetToolsResult> => settled(() => route(ctx, args)),
};
