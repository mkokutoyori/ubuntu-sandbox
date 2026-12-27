import { Streams, type CoreutilsRun } from '../coreutils/CoreutilsKit';
import { INIT_DIRECTORY, initScriptPath } from './RcLinks';

export interface ServiceWrapperHost {
  hasInitScript(name: string): boolean;
  canReload(unit: string): boolean;
  socketsTriggering(unit: string): readonly string[];
}

export type ServiceInvocation =
  | { readonly argv: readonly string[] }
  | { readonly stderr: string; readonly exitCode: number };

const USAGE = 'Usage: service < option > | --status-all | [ service_name [ command | --full-restart ] ]';
const VERSION = 'service ver. 1.62';

const SKIPPED_SCRIPT = /^(functions|halt|killall|single|linuxconf|kudzu|skeleton|README|.*\.dpkg-dist|.*\.dpkg-old|rc|rcS|reboot|bootclean\.sh)$/;
const STATUS_ENVIRONMENT = 'env -i LANG="$LANG" LC_ALL="$LC_ALL" PATH="$PATH" TERM="$TERM"';

export interface StatusAllHost {
  expand(pattern: string): readonly string[];
  isExecutable(path: string): boolean;
  run(command: string): { readonly output: string; readonly status: number };
}

export function serviceStatusAll(host: StatusAllHost): CoreutilsRun {
  const streams = new Streams();
  for (const path of host.expand(`${INIT_DIRECTORY}/*`)) {
    const name = path.slice(INIT_DIRECTORY.length + 1);
    if (SKIPPED_SCRIPT.test(name) || !host.isExecutable(path)) continue;
    const { output, status } = host.run(`${STATUS_ENVIRONMENT} ${path} status 2>&1`);
    if (/usage:/i.test(output)) streams.diagnostic(` [ ? ]  ${name}`);
    else streams.stdout(` [ ${status === 0 && output.trim() !== '' ? '+' : '-'} ]  ${name}\n`);
  }
  return streams.result();
}

function optionAnswer(word: string): ServiceInvocation | null {
  if (word === '-h' || word.startsWith('--h')) return { stderr: USAGE, exitCode: 0 };
  return word === '--version' || word === '-V' ? { stderr: VERSION, exitCode: 0 } : null;
}

export function serviceInvocation(args: readonly string[], host: ServiceWrapperHost): ServiceInvocation {
  if (args.length === 0) return { stderr: USAGE, exitCode: 1 };
  for (const word of args) {
    const answer = optionAnswer(word);
    if (answer !== null) return answer;
  }
  const [name, asked = '', ...options] = args;
  const action = asked === '--full-restart' && options.length === 0 ? 'restart' : asked;
  const unit = `${name.replace(/\.sh$/, '')}.service`;
  const viaInitScript = (): ServiceInvocation => (host.hasInitScript(name)
    ? { argv: [initScriptPath(name), ...(action === '' ? [] : [action]), ...options] }
    : { stderr: `${name}: unrecognized service`, exitCode: 1 });
  switch (action) {
    case 'restart':
    case 'status':
    case 'try-restart':
      return { argv: ['systemctl', action, unit] };
    case 'start':
    case 'stop':
      return { argv: ['systemctl', action, ...host.socketsTriggering(unit), unit] };
    case 'reload':
      return host.canReload(unit) || !host.hasInitScript(name) ? { argv: ['systemctl', 'reload', unit] } : viaInitScript();
    case 'force-stop':
      return { argv: ['systemctl', '--signal=KILL', 'kill', unit] };
    case 'force-reload':
      return { argv: ['systemctl', host.canReload(unit) ? 'reload' : 'restart', unit] };
    default:
      return viaInitScript();
  }
}
