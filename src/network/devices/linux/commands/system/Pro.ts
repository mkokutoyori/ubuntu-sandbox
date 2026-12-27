import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import type { ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { countUpdates } from './AptCheck';
import { packageHostOf } from './Apt';
import { pendingUpgrades } from '../../packages/AptUpgrade';
import { JAMMY_ARCHIVE } from '../../packages/JammyArchive';
import { packageRecords } from '../../packages/PackageState';
import { ProClient, type ProHost } from '../../pro/ProClient';

const PROGRAM = 'pro';
const PACKAGE = 'ubuntu-pro-client';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
const CODE_LENGTH = 6;
const PACKAGE_CACHE = '/var/lib/apt/periodic/update-success-stamp';

function hostOf(ctx: LinuxCommandContext): ProHost {
  const { executor } = ctx;
  const { vfs, userMgr } = executor;
  const packages = packageHostOf(ctx);
  const records = packageRecords(packages).filter((record) => record.state === 'installed');
  return {
    uid: userMgr.currentUid,
    version: records.find((record) => record.entry.name === PACKAGE)?.version ?? '',
    outputIsPiped: ctx.outputPiped === true,
    nowMs: executor.serviceMgr.nowUsec() / 1000,
    userCode: () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join(''),
    read: (path) => vfs.readFile(vfs.normalizePath(path, executor.getCwd())),
    write: (path, content, mode) => {
      const target = vfs.normalizePath(path, executor.getCwd());
      vfs.mkdirp(target.slice(0, target.lastIndexOf('/')) || '/', 0o755, 0, 0);
      vfs.writeFile(target, content, userMgr.currentUid, userMgr.currentGid, 0o022);
      vfs.chmod(target, mode);
    },
    installed: () => records.map(({ entry, version }) => ({ name: entry.name, version, component: JAMMY_ARCHIVE[entry.name]?.component ?? null })),
    updates: () => pendingUpgrades(packages, records).map((upgrade) => ({
      name: upgrade.record.entry.name, version: upgrade.candidate.version, security: countUpdates(packages, [upgrade.record]).security > 0,
    })),
    aptRefreshedAtMs: () => vfs.resolveInode(PACKAGE_CACHE)?.mtime ?? null,
  };
}

const withoutLastNewline = (text: string): string => text.replace(/\n$/, '');

function answered({ stdout, stderr, combined, exitCode }: ToolOutput): { output: string; stderr: string; interleaved: string; exitCode: number } {
  return { output: withoutLastNewline(stdout), stderr: withoutLastNewline(stderr), interleaved: withoutLastNewline(combined), exitCode };
}

const client = (name: string): LinuxCommand => ({
  name,
  package: PACKAGE,
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 1,
  usage: 'pro <command> [<args>]',
  help: 'Manage Ubuntu Pro services from Canonical.',
  run: (ctx, args) => withoutLastNewline(new ProClient(hostOf(ctx), args).run().combined),
  runWithStatusSync: (ctx, args) => answered(new ProClient(hostOf(ctx), args).run()),
});

export const ubuntuAdvantageCommand = client('ubuntu-advantage');
export const uaCommand = client('ua');
export const proCommand = client(PROGRAM);

const REPLACED = "This command has been replaced with 'pro security-status'.\n";

export const ubuntuSecurityStatusCommand: LinuxCommand = {
  name: 'ubuntu-security-status',
  package: 'update-manager-core',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 1,
  usage: 'ubuntu-security-status [--thirdparty] [--unavailable]',
  help: 'Display information about security support for installed packages.',
  run: (ctx) => withoutLastNewline(REPLACED + new ProClient(hostOf(ctx), ['security-status']).run().combined),
  runWithStatusSync: (ctx) => {
    const shown = new ProClient(hostOf(ctx), ['security-status']).run();
    return answered({ ...shown, stdout: REPLACED + shown.stdout, combined: REPLACED + shown.combined, exitCode: 0 });
  },
};
