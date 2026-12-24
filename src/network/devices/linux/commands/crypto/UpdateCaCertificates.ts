import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';

export const updateCaCertificatesCommand: LinuxCommand = {
  name: 'update-ca-certificates',
  package: 'ca-certificates',
  needsNetworkContext: true,
  binaryPath: '/usr/sbin/update-ca-certificates',
  manSection: 8,
  usage: 'update-ca-certificates [--fresh] [--verbose]',
  help: 'Update /etc/ssl/certs and ca-certificates.crt.',
  options: [
    { flag: '--fresh', description: 'Remove symlinks before rebuilding.' },
    { flag: '--verbose', description: 'Be verbose.' },
  ],

  run(ctx: LinuxCommandContext, args: string[]): string {
    const r = this.runWithStatusSync!(ctx, args);
    return r.stderr ? `${r.output}${r.output ? '\n' : ''}${r.stderr}` : r.output;
  },

  runWithStatusSync(ctx: LinuxCommandContext, args: string[]) {
    if (args.some((word) => word === '--help' || word === '-h')) return { output: '/usr/sbin/update-ca-certificates: [--verbose] [--fresh]', exitCode: 0, stderr: '' };
    const { stdout, stderr } = ctx.updateTrustStore({
      verbose: args.includes('--verbose') || args.includes('-v'), fresh: args.includes('--fresh') || args.includes('-f'),
    });
    return { output: stdout.join('\n'), exitCode: 0, stderr: stderr.join('\n') };
  },
};
