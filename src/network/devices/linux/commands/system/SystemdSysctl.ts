import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import type { LongOption } from '../Getopt';
import { discoverDropIns } from '../../systemd/ConfigFiles';
import { KernelVariables } from '../../kernel/KernelVariables';
import { catConfigurationFiles, configurationDirectories, parseProgram, programRefusal, reportedResult, searchedFile, type ProgramResult } from './SystemdProgram';

const PROGRAM = 'systemd-sysctl';
const DIRECTORIES = configurationDirectories('sysctl.d');

const HELP = [
  `${PROGRAM} [OPTIONS...] [CONFIGURATION FILE...]`, '', 'Applies kernel sysctl settings.', '',
  '  -h --help             Show this help', '     --version          Show package version', '     --cat-config       Show configuration files',
  '     --prefix=PATH      Only apply rules with the specified prefix', '     --no-pager         Do not pipe output into a pager', '',
  'See the systemd-sysctl.service(8) man page for details.',
].join('\n');

const OPTIONS: readonly LongOption[] = [
  { name: 'cat-config', letter: '', takesArgument: false }, { name: 'prefix', letter: '', takesArgument: true }, { name: 'no-pager', letter: '', takesArgument: false },
];

function applyKernelVariables({ executor }: LinuxCommandContext, args: readonly string[]): ProgramResult {
  const { vfs, userMgr } = executor;
  const request = parseProgram(PROGRAM, HELP, args, OPTIONS);
  if ('exitCode' in request) return request;
  if (request.given.has('cat-config') && request.files.length > 0) return programRefusal('Positional arguments are not allowed with --cat-config');
  const discovered = discoverDropIns(vfs, DIRECTORIES).map(({ path }) => path);
  if (request.given.has('cat-config')) return catConfigurationFiles(vfs, discovered);
  const reported: string[] = [];
  const variables = new KernelVariables(vfs, userMgr.currentUid === 0, request.given.get('prefix') ?? [], (line) => reported.push(line));
  let unopened = false;
  for (const typed of request.files.length === 0 ? discovered : request.files) {
    const path = searchedFile(vfs, typed, executor.getCwd(), DIRECTORIES);
    const text = path === null ? null : vfs.readFile(path);
    if (path !== null && text !== null) { variables.read(path, text); continue; }
    if (request.files.length === 0) continue;
    reported.push(`Failed to open file '${typed}', ignoring: No such file or directory`);
    unopened = true;
  }
  variables.apply();
  return reportedResult('', reported, unopened || variables.failed);
}

export const systemdSysctlCommand: LinuxCommand = {
  name: PROGRAM,
  package: 'systemd',
  binaryPath: '/lib/systemd/systemd-sysctl',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: `${PROGRAM} [OPTIONS...] [CONFIGURATION FILE...]`,
  help: 'Configure kernel parameters at boot.',
  run: (ctx, args) => applyKernelVariables(ctx, args).output,
  runWithStatusSync: applyKernelVariables,
};
