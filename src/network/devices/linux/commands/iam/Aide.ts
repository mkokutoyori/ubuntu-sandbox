import { aclAccountNames } from '../../acl/AclHost';
import { runAide, type AideOutput } from '../../aide/Aide';
import { kernelHostname } from '../../KernelHostname';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';

type Ran = { output: string; stderr: string; exitCode: number; chunks: AideOutput['chunks'] };

function aide({ executor }: LinuxCommandContext, args: readonly string[], stdin: string | undefined): Ran {
  const { userMgr, vfs } = executor;
  const { chunks, exitCode } = runAide(args, {
    vfs, names: aclAccountNames(userMgr), uid: userMgr.currentUid, gid: userMgr.currentGid, cwd: executor.getCwd(), home: userMgr.getUser(userMgr.currentUser)?.home ?? null,
    hostname: kernelHostname(vfs), timezone: executor.identity.timezone, input: stdin ?? '',
    nowMs: () => executor.simulatedDate().getTime(),
    readRefusal: (path) => executor.fileAccess().readRefusal(path),
    writeRefusal: (path) => executor.writeRefusal(path),
    runProgram: (path, environment) => executor.runExecutable(path, environment),
    syslog: (facility, message) => executor.logMgr.logDaemon('aide', message, undefined, undefined, 'notice', facility),
    auditIntegrityFailure: (message) => executor.recordUserMessage('ANOM_RBAC_INTEGRITY_FAIL', message, 'aide'),
  });
  const written = (fd: 1 | 2): string => chunks.filter((chunk) => chunk.fd === fd).map((chunk) => chunk.text).join('');
  return { output: written(1), stderr: written(2), exitCode, chunks };
}

export const aideCommand: LinuxCommand = {
  name: 'aide',
  package: 'aide',
  needsNetworkContext: true,
  readsStdin: true,
  binaryPath: '/usr/bin/aide',
  ownsHelpOption: true,
  manSection: 1,
  usage: 'aide [parameters] command',
  help: 'Advanced Intrusion Detection Environment, a utility for checking file integrity.',
  run: (ctx, args, stdin) => aide(ctx, args, stdin).chunks.map((chunk) => chunk.text).join(''),
  runWithStatusSync: (ctx, args, stdin) => aide(ctx, args, stdin),
};
