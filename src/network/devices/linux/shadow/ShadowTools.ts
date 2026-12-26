import type { ShadowToolHost, ShadowToolResult, ToolInput } from './AccountSession';
import { CHGPASSWD_USAGE, NEWUSERS_USAGE, runChgpasswd, runNewusers } from './BatchTools';
import { CHAGE_USAGE, runChage } from './Chage';
import { GRPCK_USAGE, PWCK_USAGE, runGrpck, runPwck } from './Checks';
import { CPPW_USAGE, runCppw } from './Cppw';
import { GPASSWD_USAGE, runGpasswd } from './Gpasswd';
import { GROUPADD_USAGE, GROUPDEL_USAGE, GROUPMOD_USAGE, runGroupadd, runGroupdel, runGroupmod } from './GroupTools';
import { GROUPMEMS_USAGE, runGroupmems } from './Groupmems';
import { idMapUsage, runIdMap } from './IdMapping';
import { CHFN_USAGE, CHSH_USAGE, runChfn, runChsh } from './Identity';
import { PASSWD_USAGE, runPasswd, type PasswordDialogueRequest } from './Passwd';
import { conversionUsage, runConversion, type ConversionProgram } from './ShadowConversion';
import { runUseradd, USERADD_USAGE } from './Useradd';
import { runUserdel, USERDEL_USAGE } from './Userdel';
import { runUsermod, USERMOD_USAGE } from './Usermod';

export interface ShadowToolRun {
  readonly args: readonly string[];
  readonly input: ToolInput;
  readonly stdin: string;
  readonly changePassword: (request: PasswordDialogueRequest) => ShadowToolResult;
}

export interface ShadowTool {
  readonly usage: string;
  readonly run: (host: ShadowToolHost, run: ShadowToolRun) => ShadowToolResult;
}

const conversion = (program: ConversionProgram): ShadowTool => ({ usage: conversionUsage(program), run: (host, { args }) => runConversion(program, host, args) });

export const SHADOW_TOOLS = {
  useradd: { usage: USERADD_USAGE, run: (host, { args }) => runUseradd(host, args) },
  usermod: { usage: USERMOD_USAGE, run: (host, { args }) => runUsermod(host, args) },
  userdel: { usage: USERDEL_USAGE, run: (host, { args }) => runUserdel(host, args) },
  groupadd: { usage: GROUPADD_USAGE, run: (host, { args }) => runGroupadd(host, args) },
  groupmod: { usage: GROUPMOD_USAGE, run: (host, { args }) => runGroupmod(host, args) },
  groupdel: { usage: GROUPDEL_USAGE, run: (host, { args }) => runGroupdel(host, args) },
  gpasswd: { usage: GPASSWD_USAGE, run: (host, { args, input }) => runGpasswd(host, args, input) },
  passwd: { usage: PASSWD_USAGE, run: (host, { args, changePassword }) => runPasswd(host, args, changePassword) },
  chage: { usage: CHAGE_USAGE, run: (host, { args, input }) => runChage(host, args, input) },
  chfn: { usage: CHFN_USAGE, run: (host, { args, input }) => runChfn(host, args, input) },
  chsh: { usage: CHSH_USAGE, run: (host, { args, input }) => runChsh(host, args, input) },
  groupmems: { usage: GROUPMEMS_USAGE, run: (host, { args, input }) => runGroupmems(host, args, input) },
  chgpasswd: { usage: CHGPASSWD_USAGE, run: (host, { args, stdin }) => runChgpasswd(host, args, stdin) },
  newusers: { usage: NEWUSERS_USAGE, run: (host, { args, stdin }) => runNewusers(host, args, stdin) },
  pwck: { usage: PWCK_USAGE, run: (host, { args, input }) => runPwck(host, args, input) },
  grpck: { usage: GRPCK_USAGE, run: (host, { args, input }) => runGrpck(host, args, input) },
  pwconv: conversion('pwconv'),
  pwunconv: conversion('pwunconv'),
  grpconv: conversion('grpconv'),
  grpunconv: conversion('grpunconv'),
  cppw: { usage: CPPW_USAGE, run: (host, { args }) => runCppw('cppw', host, args) },
  cpgr: { usage: CPPW_USAGE, run: (host, { args }) => runCppw('cpgr', host, args) },
  newuidmap: { usage: idMapUsage('newuidmap'), run: (host, { args }) => runIdMap('newuidmap', host, args) },
  newgidmap: { usage: idMapUsage('newgidmap'), run: (host, { args }) => runIdMap('newgidmap', host, args) },
} satisfies Readonly<Record<string, ShadowTool>>;

export type ShadowToolName = keyof typeof SHADOW_TOOLS;

export const ASKING_TOOLS = ['chage', 'gpasswd', 'chfn', 'chsh', 'groupmems', 'pwck', 'grpck'] as const satisfies readonly ShadowToolName[];
export type AskingTool = (typeof ASKING_TOOLS)[number];

export const isShadowTool = (name: string): name is ShadowToolName => Object.prototype.hasOwnProperty.call(SHADOW_TOOLS, name);
