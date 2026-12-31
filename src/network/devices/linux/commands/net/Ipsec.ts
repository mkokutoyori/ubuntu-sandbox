import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';

const UNIT = 'strongswan-starter';
const VERSION = '5.9.5';
const STARTER_PID = '/var/run/starter.charon.pid';
const STROKE_SOCKET = 'unix:///var/run/charon.ctl';
const LSB_RC_NOT_ALLOWED = 4;
const LSB_RC_NOT_RUNNING = 7;
const STROKE_FAILURE = 255;

interface IpsecResult {
  readonly output: string;
  readonly stderr?: string;
  readonly exitCode: number;
}

const USAGE_BANNER = [
  'ipsec command [arguments]',
  '',
  'Use --help for a list of commands, or refer to the ipsec(8) man page.',
  'See <http://www.strongswan.org> for more general information.',
].join('\n');

const HELP = [
  'ipsec command [arguments]',
  '',
  'Commands:',
  '\tstart|restart [arguments]',
  '\tupdate|reload|stop',
  '\tup|down|route|unroute <connectionname>',
  '\tdown-srcip <start> [<end>]',
  '\tstatus|statusall [<connectionname>]',
  '\tlistalgs|listpubkeys|listcerts [--utc]',
  '\tlistcacerts|listaacerts|listocspcerts [--utc]',
  '\tlistacerts|listgroups|listcainfos [--utc]',
  '\tlistcrls|listocsp|listplugins|listall [--utc]',
  '\tlistcounters|resetcounters [name]',
  '\tleases [<poolname> [<address>]]',
  '\trereadsecrets|rereadcacerts|rereadaacerts',
  '\trereadocspcerts|rereadacerts|rereadcrls|rereadall',
  '\tpurgecerts|purgecrls|purgeike|purgeocsp',
  '\tscepclient|pki',
  '\tstroke',
  '\tversion',
  '',
  'Refer to the ipsec(8) man page for details.',
  'Some commands have their own man pages, e.g. pki(1) or scepclient(8).',
].join('\n');

function result(output: string, exitCode: number, stderr?: string): IpsecResult {
  return stderr === undefined ? { output, exitCode } : { output, stderr, exitCode };
}

function versionCode(ctx: LinuxCommandContext): string {
  return `U${VERSION}/K${ctx.executor.identity.kernel.release}`;
}

function starterRunning(ctx: LinuxCommandContext): boolean {
  return ctx.executor.serviceMgr.isActive(UNIT);
}

function isRoot(ctx: LinuxCommandContext): boolean {
  return ctx.executor.userMgr.currentUid === 0;
}

function strokeRefused(): IpsecResult {
  return result('', STROKE_FAILURE, `failed to connect to stroke socket '${STROKE_SOCKET}'`);
}

function start(ctx: LinuxCommandContext): IpsecResult {
  if (!isRoot(ctx)) return result('', LSB_RC_NOT_ALLOWED, 'permission denied (must be superuser)');
  const banner = `Starting strongSwan ${VERSION} IPsec [starter]...`;
  if (starterRunning(ctx)) {
    return result('', 0, `${banner}\nstarter is already running (${STARTER_PID} exists) -- no fork done`);
  }
  const started = ctx.executor.serviceMgr.start(UNIT);
  if (!started.ok) return result('', 1, started.error ?? banner);
  return result('', 0, banner);
}

function stop(ctx: LinuxCommandContext): IpsecResult {
  if (!starterRunning(ctx)) return result('', 0, 'Stopping strongSwan IPsec failed: starter is not running');
  if (isRoot(ctx)) ctx.executor.serviceMgr.stop(UNIT);
  return result('', 0, 'Stopping strongSwan IPsec...');
}

async function connectionVerb(ctx: LinuxCommandContext, verb: 'up' | 'down', args: string[]): Promise<IpsecResult> {
  if (args.length !== 1) return result(`Usage: ipsec ${verb} <connection name>`, 2);
  const charon = ctx.charon;
  if (charon === undefined || !charon.running) return result('', LSB_RC_NOT_RUNNING);
  if (!isRoot(ctx)) return strokeRefused();
  if (verb === 'down') return result(charon.down(args[0]).join('\n'), 0);
  const peerName = charon.peerNameOf(args[0]);
  const resolvedPeer = peerName === null ? undefined : await ctx.net.resolveHostname(peerName);
  return result((await charon.up(args[0], resolvedPeer)).lines.join('\n'), 0);
}

function trapVerb(ctx: LinuxCommandContext, verb: 'route' | 'unroute', args: string[]): IpsecResult {
  if (args.length !== 1) return result(`Usage: ipsec ${verb} <connection name>`, 2);
  const charon = ctx.charon;
  if (charon === undefined || !charon.running) return result('', LSB_RC_NOT_RUNNING);
  if (!isRoot(ctx)) return strokeRefused();
  return result((verb === 'route' ? charon.route(args[0]) : charon.unroute(args[0])).join('\n'), 0);
}

function statusVerb(ctx: LinuxCommandContext, all: boolean, args: string[]): IpsecResult {
  const charon = ctx.charon;
  const exitCode = starterRunning(ctx) ? 0 : 3;
  if (charon === undefined || !charon.running) return result('', exitCode);
  if (!isRoot(ctx)) return { ...strokeRefused(), exitCode };
  return result(charon.status(all, args[0]), exitCode);
}

function signalStarter(ctx: LinuxCommandContext, action: 'Reloading' | 'Updating'): IpsecResult {
  if (!starterRunning(ctx)) return result('', LSB_RC_NOT_RUNNING, `${action} strongSwan IPsec failed: starter is not running`);
  if (isRoot(ctx)) ctx.charon?.reload();
  return result('', 0, `${action} strongSwan IPsec configuration...`);
}

export const ipsecCommand: LinuxCommand = {
  name: 'ipsec',
  package: 'strongswan',
  needsNetworkContext: true,
  binaryPath: '/usr/sbin/ipsec',
  usage: 'ipsec command [arguments]',
  run(ctx: LinuxCommandContext, argv: string[]): string {
    return ipsecCommand.runWithStatus!(ctx, argv) as unknown as string;
  },
  runWithStatus(ctx: LinuxCommandContext, argv: string[]) {
    const verb = argv[0] ?? '';
    const args = argv.slice(1);
    const answer = (value: IpsecResult) => Promise.resolve(value);
    switch (verb) {
      case '': return answer(result(USAGE_BANNER, 0));
      case '--help': return answer(result(HELP, 0));
      case '--versioncode': return answer(result(versionCode(ctx), 0));
      case '--directory': return answer(result('/usr/lib/ipsec', 0));
      case '--confdir': return answer(result('/etc', 0));
      case '--piddir': return answer(result('/var/run', 0));
      case 'version':
      case '--version':
        return answer(result([
          `${ctx.executor.identity.kernel.sysname} strongSwan ${versionCode(ctx)}`,
          'University of Applied Sciences Rapperswil, Switzerland',
          "See 'ipsec --copyright' for copyright information.",
        ].join('\n'), 0));
      case 'start': return answer(start(ctx));
      case 'stop': return answer(stop(ctx));
      case 'restart': {
        const stopped = stop(ctx);
        const started = start(ctx);
        return answer(result('', started.exitCode, [stopped.stderr, started.stderr].filter(Boolean).join('\n')));
      }
      case 'reload': return answer(signalStarter(ctx, 'Reloading'));
      case 'rereadsecrets':
      case 'rereadcacerts':
      case 'rereadaacerts':
      case 'rereadocspcerts':
      case 'rereadacerts':
      case 'rereadcrls':
      case 'rereadall':
      case 'secrets':
      case 'purgeike':
      case 'purgecrls':
      case 'purgecerts':
      case 'purgeocsp': {
        const charon = ctx.charon;
        if (charon === undefined || !charon.running) return answer(result('', LSB_RC_NOT_RUNNING));
        if (!isRoot(ctx)) return answer(strokeRefused());
        if (verb === 'rereadsecrets' || verb === 'rereadall' || verb === 'secrets') charon.rereadSecrets();
        if (verb === 'rereadcacerts' || verb === 'rereadall') charon.rereadCaCerts();
        return answer(result('', 0));
      }
      case 'listcerts':
      case 'listcacerts':
      case 'leases': {
        const charon = ctx.charon;
        if (charon === undefined || !charon.running) return answer(result('', LSB_RC_NOT_RUNNING));
        if (!isRoot(ctx)) return answer(strokeRefused());
        if (verb === 'leases') return answer(result(charon.leases(args[0], args[1]), 0));
        return answer(result(charon.listCertificates(verb === 'listcerts' ? 'end-entity' : 'ca'), 0));
      }
      case 'update': return answer(signalStarter(ctx, 'Updating'));
      case 'up':
      case 'down':
        return connectionVerb(ctx, verb, args);
      case 'route':
      case 'unroute':
        return answer(trapVerb(ctx, verb, args));
      case 'status': return answer(statusVerb(ctx, false, args));
      case 'statusall': return answer(statusVerb(ctx, true, args));
      default:
        return answer(result('', 2, `/usr/sbin/ipsec: unknown command \`${verb}' (\`ipsec --help' for list)`));
    }
  },
};
