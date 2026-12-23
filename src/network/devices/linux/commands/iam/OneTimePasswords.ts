import { kernelHostname } from '../../KernelHostname';
import { systemRandom } from '@/crypto/random';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { createTemporarySecret } from '../../otp/SecretFile';
import { GoogleAuthenticatorEnrolment, type EnrolmentHost } from '../../otp/GoogleAuthenticator';
import { runOathtool } from '../../otp/Oathtool';

type Executor = LinuxCommandContext['executor'];

export function enrolmentHost(executor: Executor, onTerminal: boolean): EnrolmentHost {
  const { userMgr } = executor;
  const account = userMgr.getUser(userMgr.currentUser);
  const directory = executor.getCwd();
  const actor = { uid: userMgr.currentUid, gid: userMgr.currentGid };
  return {
    user: userMgr.currentUser, home: account?.home ?? null, hostname: kernelHostname(executor.vfs), onTerminal, random: systemRandom,
    nowMs: () => executor.simulatedDate().getTime(),
    writeSecret: (path, content) => createTemporarySecret(executor.vfs, executor.vfs.normalizePath(path, directory), content, actor),
  };
}

function enrolFromInput(ctx: LinuxCommandContext, args: readonly string[], stdin: string | undefined): { output: string; stderr: string; exitCode: number } {
  const enrolment = new GoogleAuthenticatorEnrolment(args, enrolmentHost(ctx.executor, false));
  const answers = stdin === undefined || stdin === '' ? [] : stdin.replace(/\n$/, '').split('\n');
  let output = '';
  let stderr = '';
  for (;;) {
    const screen = enrolment.takeScreen();
    output += screen.text;
    stderr += screen.diagnostic;
    if (enrolment.prompt === null) return { output, stderr, exitCode: enrolment.exitCode };
    output += enrolment.prompt;
    enrolment.answer(answers.shift() ?? null);
  }
}

const merged = (ran: { output: string; stderr: string }): string => ran.output + ran.stderr;

export const googleAuthenticatorCommand: LinuxCommand = {
  name: 'google-authenticator',
  package: 'libpam-google-authenticator',
  needsNetworkContext: true,
  readsStdin: true,
  binaryPath: '/usr/bin/google-authenticator',
  ownsHelpOption: true,
  manSection: 1,
  usage: 'google-authenticator [<options>]',
  help: 'Initialize one-time passcodes for the current user.',
  run: (ctx, args, stdin) => merged(enrolFromInput(ctx, args, stdin)),
  runWithStatusSync: (ctx, args, stdin) => enrolFromInput(ctx, args, stdin),
};

function oathtool(ctx: LinuxCommandContext, args: string[], stdin: string | undefined): { output: string; stderr: string; exitCode: number } {
  const { vfs } = ctx.executor;
  return runOathtool(args, {
    nowMs: ctx.executor.simulatedDate().getTime(), timezone: ctx.executor.identity.timezone, input: stdin ?? '',
    readFile: (name) => {
      const path = vfs.normalizePath(name, ctx.executor.getCwd());
      const reason = ctx.executor.readRefusal(path, ctx.executor.userMgr.currentUid, ctx.executor.userMgr.currentGid);
      return reason === null ? { content: vfs.readFile(path) ?? '' } : { reason };
    },
  });
}

export const oathtoolCommand: LinuxCommand = {
  name: 'oathtool',
  package: 'oathtool',
  needsNetworkContext: true,
  readsStdin: true,
  binaryPath: '/usr/bin/oathtool',
  ownsHelpOption: true,
  manSection: 1,
  usage: 'oathtool [OPTIONS]... [KEY [OTP]]...',
  help: 'Generate and validate OATH one-time passwords.',
  run: (ctx, args, stdin) => merged(oathtool(ctx, args, stdin)),
  runWithStatusSync: (ctx, args, stdin) => oathtool(ctx, args, stdin),
};
