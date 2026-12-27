import { SHADOW_TOOLS, type ShadowToolName } from '../../shadow/ShadowTools';
import { vipwUsage, type VipwProgram } from '../../shadow/Vipw';
import type { LinuxCommand, LinuxCommandOption } from '../LinuxCommand';

const OPTION_LINE = /^ {2}(?:(-\w), | {4})(--[\w-]+)(?: ([A-Z][A-Z_,.-]*))?(?: +(.*))?$/;
const CONTINUED_LINE = /^ {32}(\S.*)$/;

function optionsIn(usage: string): LinuxCommandOption[] {
  const options: { flag: string; aliases: string[]; dest: string; takesArg: boolean; argName?: string; description: string }[] = [];
  for (const line of usage.split('\n')) {
    const more = CONTINUED_LINE.exec(line);
    const last = options[options.length - 1];
    if (more !== null && last !== undefined) {
      last.description = `${last.description} ${more[1]}`.trim();
      continue;
    }
    const match = OPTION_LINE.exec(line);
    if (match === null) continue;
    const [, short, long, argName, description = ''] = match;
    options.push({
      flag: short ?? long, aliases: short === undefined ? [] : [long], dest: long.slice(2), takesArg: argName !== undefined,
      ...(argName === undefined ? {} : { argName }), description,
    });
  }
  return options;
}

const documented = (name: string, usage: string): Pick<LinuxCommand, 'name' | 'needsNetworkContext' | 'ownsHelpOption' | 'usage' | 'options'> => ({
  name, needsNetworkContext: false, ownsHelpOption: true, usage: usage.split('\n')[0].replace(/^Usage: /, ''), options: optionsIn(usage),
});

function databaseEditor(name: VipwProgram): LinuxCommand {
  return {
    ...documented(name, vipwUsage(name)),
    run: (ctx, args) => ctx.executor.runVipw(name, args).output,
    runWithStatusSync: (ctx, args) => ctx.executor.runVipw(name, args),
  };
}

function shadowToolCommand(name: ShadowToolName): LinuxCommand {
  return {
    ...documented(name, SHADOW_TOOLS[name].usage),
    run: (ctx, args, input) => ctx.executor.runShadowTool(name, args, input).output,
    runWithStatus: (ctx, args, input) => Promise.resolve(ctx.executor.runShadowTool(name, args, input)),
  };
}

export const useraddCommand = shadowToolCommand('useradd');
export const usermodCommand = shadowToolCommand('usermod');
export const userdelCommand = shadowToolCommand('userdel');
export const groupaddCommand = shadowToolCommand('groupadd');
export const groupmodCommand = shadowToolCommand('groupmod');
export const groupdelCommand = shadowToolCommand('groupdel');
export const gpasswdCommand = shadowToolCommand('gpasswd');
export const passwdCommand = shadowToolCommand('passwd');
export const chageCommand = shadowToolCommand('chage');
export const chfnCommand = shadowToolCommand('chfn');
export const chshCommand = shadowToolCommand('chsh');
export const groupmemsCommand = shadowToolCommand('groupmems');
export const chgpasswdCommand = shadowToolCommand('chgpasswd');
export const newusersCommand = shadowToolCommand('newusers');
export const pwckCommand = shadowToolCommand('pwck');
export const grpckCommand = shadowToolCommand('grpck');
export const pwconvCommand = shadowToolCommand('pwconv');
export const pwunconvCommand = shadowToolCommand('pwunconv');
export const grpconvCommand = shadowToolCommand('grpconv');
export const grpunconvCommand = shadowToolCommand('grpunconv');
export const cppwCommand = shadowToolCommand('cppw');
export const cpgrCommand = shadowToolCommand('cpgr');
export const newuidmapCommand = shadowToolCommand('newuidmap');
export const newgidmapCommand = shadowToolCommand('newgidmap');
export const vipwCommand = databaseEditor('vipw');
export const vigrCommand = databaseEditor('vigr');
