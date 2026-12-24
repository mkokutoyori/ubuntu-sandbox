import { IAM_PATHS } from '../fs/IamPaths';
import { GROUPADD_USAGE, GROUPDEL_USAGE, GROUPMOD_USAGE } from './ShadowUsage';
import {
  E_BAD_ARG, E_BUSY, E_GRP_UPDATE, E_ID_IN_USE, E_NAME_IN_USE, E_NOTFOUND, E_SUCCESS, E_USAGE, GROUP_FILES,
  isValidAccountName, letter, parseUsableId, type ShadowRun, type ShadowTool,
} from './ShadowToolKit';

const COMMON = [letter('help', 'h', 0), letter('root', 'R'), letter('prefix', 'P')];

function groupId(run: ShadowRun, value: string): number {
  return parseUsableId(value) ?? run.fail(E_BAD_ARG, `invalid group ID '${value}'`);
}

function onlyOperand(run: ShadowRun, operands: readonly string[]): string {
  return operands.length === 1 ? operands[0] : run.usage(E_USAGE);
}

function groupadd(run: ShadowRun, argv: string[]): void {
  const { accounts } = run.host;
  const given = new Set<string>();
  let wanted: number | undefined;
  let password: string | undefined;
  const long = [
    ...COMMON, letter('force', 'f', 0), letter('gid', 'g'), letter('key', 'K'), letter('non-unique', 'o', 0), letter('password', 'p'), letter('system', 'r', 0),
  ];
  const operands = run.parse(argv, 'fg:hK:op:rR:P:', long, (option, value) => {
    switch (option) {
      case 'g': wanted = groupId(run, value); break;
      case 'h': run.usage(E_SUCCESS); break;
      case 'K': run.define(value); break;
      case 'p': password = value; break;
      case 'f': case 'o': case 'r': case 'R': case 'P': break;
      default: run.usage(E_USAGE);
    }
    given.add(option);
  });
  const name = onlyOperand(run, operands);
  if (given.has('o') && !given.has('g')) run.usage(E_USAGE);
  if (!isValidAccountName(name)) run.fail(E_BAD_ARG, `'${name}' is not a valid group name`);
  if (accounts.getGroup(name) !== undefined) {
    if (given.has('f')) run.exit(E_SUCCESS);
    run.fail(E_NAME_IN_USE, `group '${name}' already exists`);
  }
  if (wanted !== undefined && !given.has('o') && accounts.getGroupByGid(wanted) !== undefined) {
    if (!given.has('f')) run.fail(E_ID_IN_USE, `GID '${wanted}' already exists`);
    wanted = undefined;
  }
  run.lock(GROUP_FILES);
  const system = given.has('r');
  const gid = wanted ?? run.newId('GID', system) ?? run.exit(E_ID_IN_USE);
  accounts.createGroup('groupadd', { name, gid, password, system });
}

function groupdel(run: ShadowRun, argv: string[]): void {
  const { accounts } = run.host;
  let force = false;
  const operands = run.parse(argv, 'fhR:P:', [...COMMON, letter('force', 'f', 0)], (option) => {
    if (option === 'h') run.usage(E_SUCCESS);
    if (!'fRP'.includes(option)) run.usage(E_USAGE);
    force ||= option === 'f';
  });
  const name = onlyOperand(run, operands);
  const group = accounts.getGroup(name) ?? run.fail(E_NOTFOUND, `group '${name}' does not exist`);
  const owner = force ? undefined : accounts.getAllUsers().find((user) => user.gid === group.gid);
  if (owner !== undefined) run.fail(E_BUSY, `cannot remove the primary group of user '${owner.username}'`);
  run.lock(GROUP_FILES);
  accounts.groupdel(name);
}

function groupmod(run: ShadowRun, argv: string[]): void {
  const { accounts } = run.host;
  let gid: number | undefined;
  let renamed: string | undefined;
  let password: string | undefined;
  let nonUnique = false;
  const long = [...COMMON, letter('gid', 'g'), letter('new-name', 'n'), letter('non-unique', 'o', 0), letter('password', 'p')];
  const operands = run.parse(argv, 'g:hn:op:R:P:', long, (option, value) => {
    switch (option) {
      case 'g': gid = groupId(run, value); break;
      case 'h': run.usage(E_SUCCESS); break;
      case 'n': renamed = value; break;
      case 'o': nonUnique = true; break;
      case 'p': password = value; break;
      case 'R': case 'P': break;
      default: run.usage(E_USAGE);
    }
  });
  if (nonUnique && gid === undefined) run.usage(E_USAGE);
  const name = onlyOperand(run, operands);
  const group = accounts.getGroup(name) ?? run.fail(E_NOTFOUND, `group '${name}' does not exist`);
  if (gid === group.gid) gid = undefined;
  if (gid !== undefined && !nonUnique && accounts.getGroupByGid(gid) !== undefined) run.fail(E_ID_IN_USE, `GID '${gid}' already exists`);
  if (renamed === name) renamed = undefined;
  if (renamed !== undefined) {
    if (!isValidAccountName(renamed)) run.fail(E_BAD_ARG, `invalid group name '${renamed}'`);
    if (accounts.getGroup(renamed) !== undefined) run.fail(E_NAME_IN_USE, `group '${renamed}' already exists`);
  }
  run.lock([...GROUP_FILES, ...(gid === undefined ? [] : [[IAM_PATHS.passwd, E_GRP_UPDATE]] as const)]);
  accounts.groupmod(name, { g: gid, n: renamed, p: password });
}

const tool = (program: string, usage: string, main: ShadowTool['main']): ShadowTool => ({ program, usage, main, rootOption: '-R', takesPrefix: true });

export const groupaddTool = tool('groupadd', GROUPADD_USAGE, groupadd);
export const groupdelTool = tool('groupdel', GROUPDEL_USAGE, groupdel);
export const groupmodTool = tool('groupmod', GROUPMOD_USAGE, groupmod);
