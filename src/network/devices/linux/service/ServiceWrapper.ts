export interface ServiceWrapperHost {
  hasInitScript(name: string): boolean;
  canReload(unit: string): boolean;
  socketsTriggering(unit: string): readonly string[];
}

export type ServiceInvocation =
  | { readonly argv: readonly string[] }
  | { readonly stderr: string; readonly exitCode: number };

const INIT_DIRECTORY = '/etc/init.d';
const USAGE = 'Usage: service < option > | --status-all | [ service_name [ command | --full-restart ] ]';
const VERSION = 'service ver. 1.62';

export const initScriptPath = (name: string): string => `${INIT_DIRECTORY}/${name}`;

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
