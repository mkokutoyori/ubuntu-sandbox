import { runCurl } from '@/network/http/curl/CurlEngine';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { listenForInterruption } from '../CommandInterruption';
import { commandCurlHost } from '../net/Curl';
import { parseOptparse } from '../Optparse';
import { countUpdates } from './AptCheck';
import { packageHostOf } from './Apt';

const PROGRAM = 'do-release-upgrade';
export const CHECK_NEW_RELEASE = 'check-new-release';
const VERSION = '22.04.21';
const RELEASE_AVAILABLE = 0;
const NO_RELEASE_AVAILABLE = 1;
const META_RELEASE_CONFIGURATION = '/etc/update-manager/meta-release';
const PROMPT_CONFIGURATION = '/etc/update-manager/release-upgrades';
const CACHE_DIRECTORY = '/var/lib/update-manager';
const REBOOT_PACKAGES = '/var/run/reboot-required.pkgs';
const CURL_HTTP_ERROR = 22;

const HELP = `Usage: do-release-upgrade [options]

Options:
  -h, --help            show this help message and exit
  -V, --version         Show version and exit
  -d, --devel-release   If using the latest supported release, upgrade to the
                        development release
  --data-dir=DATA_DIR   Directory that contains the data files
  -p, --proposed        Try upgrading to the latest release using the upgrader
                        from $distro-proposed
  -m MODE, --mode=MODE  Run in a special upgrade mode. Currently 'desktop' for
                        regular upgrades of a desktop system and 'server' for
                        server systems are supported.
  -f FRONTEND, --frontend=FRONTEND
                        Run the specified frontend
  -c, --check-dist-upgrade-only
                        Check only if a new distribution release is available
                        and report the result via the exit code
  --allow-third-party   Try the upgrade with third party mirrors and
                        repositories enabled instead of commenting them out.
  -q, --quiet${' '.repeat(11)}
  -e ENV, --env=ENV     A comma-separated list of environment variables (e.g.
                        VAR1=VALUE1,VAR2=VALUE2) that should be set during the
                        upgrade.
`;

const OPTIONS = [
  { long: 'version', letter: 'V' }, { long: 'devel-release', letter: 'd' }, { long: 'data-dir', takesValue: true }, { long: 'proposed', letter: 'p' },
  { long: 'mode', letter: 'm', takesValue: true }, { long: 'frontend', letter: 'f', takesValue: true }, { long: 'check-dist-upgrade-only', letter: 'c' },
  { long: 'allow-third-party' }, { long: 'quiet', letter: 'q' }, { long: 'env', letter: 'e', takesValue: true },
] as const;

interface Release { readonly name: string; readonly version: string; readonly dateMs: number; readonly supported: boolean; readonly broken: string | null }
interface ReleaseNews { readonly prompt: string | null; readonly newer: Release | null; readonly unsupported: boolean; readonly complaint: string | null }

function iniValues(text: string | null, section: string): ReadonlyMap<string, string> {
  const values = new Map<string, string>();
  let within = '';
  for (const line of (text ?? '').split('\n').map((raw) => raw.trim())) {
    const header = /^\[(.+)\]$/.exec(line);
    if (header !== null) within = header[1];
    const pair = /^([^=:#;]+?)\s*[=:]\s*(.*)$/.exec(line);
    if (header === null && pair !== null && within === section) values.set(pair[1].toUpperCase(), pair[2]);
  }
  return values;
}

function releasesIn(text: string): Release[] | null {
  const releases: Release[] = [];
  for (const paragraph of text.split(/\n\s*\n/).filter((block) => block.trim() !== '')) {
    const fields = new Map(paragraph.split('\n').flatMap((line) => {
      const field = /^([\w-]+):\s*(.*)$/.exec(line);
      return field === null ? [] : [[field[1], field[2]] as const];
    }));
    const [name, version, date, supported] = ['Dist', 'Version', 'Date', 'Supported'].map((key) => fields.get(key));
    if (name === undefined || version === undefined || date === undefined || supported === undefined) return null;
    releases.push({ name, version, dateMs: Date.parse(date), supported: Number(supported) !== 0, broken: fields.get('UpgradeBroken') ?? null });
  }
  return releases;
}

function cacheFileFor(ctx: LinuxCommandContext, uri: string): string {
  const { executor } = ctx;
  const name = uri.slice(uri.lastIndexOf('/') + 1);
  const shared = `${CACHE_DIRECTORY}/${name}`;
  if (executor.writeRefusal(shared) === null) return shared;
  const home = executor.environmentOfCommand().HOME ?? '/';
  const directory = `${executor.environmentOfCommand().XDG_CACHE_HOME ?? `${home}/.cache`}/update-manager-core`;
  executor.vfs.mkdirp(directory, 0o755, executor.userMgr.currentUid, executor.userMgr.currentGid);
  return `${directory}/${name}`;
}

async function metaRelease(ctx: LinuxCommandContext, uri: string): Promise<{ readonly text: string | null; readonly complaint: string | null }> {
  const { vfs, userMgr } = ctx.executor;
  const cache = cacheFileFor(ctx, uri);
  const known = vfs.readFile(cache);
  const conditional = known === null || known === '' ? [] : ['-H', `If-Modified-Since: ${new Date(vfs.resolveInode(cache)!.mtime).toUTCString()}`];
  const interruption = listenForInterruption(ctx);
  try {
    const { output, exitCode } = await runCurl(
      commandCurlHost(ctx, interruption.signal),
      ['-s', '-f', '-L', '--max-time', '20', '-H', 'Cache-Control: No-Cache', '-H', 'Pragma: no-cache', ...conditional, uri],
    );
    if (exitCode === CURL_HTTP_ERROR) return { text: null, complaint: null };
    if (exitCode !== 0) return { text: null, complaint: `Failed to connect to ${uri}. Check your Internet connection or proxy settings` };
    if (output === '') return { text: known, complaint: null };
    vfs.writeFile(cache, output, userMgr.currentUid, userMgr.currentGid, 0o022);
    return { text: output, complaint: null };
  } finally {
    interruption.release();
  }
}

async function releaseNews(ctx: LinuxCommandContext, development: boolean, proposed: boolean): Promise<ReleaseNews> {
  const { vfs } = ctx.executor;
  const uris = iniValues(vfs.readFile(META_RELEASE_CONFIGURATION), 'METARELEASE');
  const configured = iniValues(vfs.readFile(PROMPT_CONFIGURATION), 'DEFAULT').get('PROMPT')?.toLowerCase();
  const prompt = configured === undefined ? null : configured === 'never' || configured === 'no' ? 'never' : configured === 'lts' ? 'lts' : 'normal';
  const nothing: ReleaseNews = { prompt, newer: null, unsupported: false, complaint: null };
  if (prompt === 'never') return nothing;
  const release = vfs.readFile('/etc/lsb-release') ?? '';
  const current = /^DISTRIB_CODENAME=(.*)$/m.exec(release)?.[1] ?? '';
  const followsLts = prompt === 'lts' && /^DISTRIB_DESCRIPTION=.*LTS/m.test(release);
  const base = followsLts ? uris.get('URI_LTS') ?? 'https://changelogs.ubuntu.com/meta-release-lts' : uris.get('URI') ?? 'https://changelogs.ubuntu.com/meta-release';
  const postfix = development ? uris.get('URI_UNSTABLE_POSTFIX') ?? '-development' : proposed ? uris.get('URI_PROPOSED_POSTFIX') ?? '-proposed' : '';
  const { text, complaint } = await metaRelease(ctx, `${base}${postfix}`);
  const releases = text === null ? null : releasesIn(text);
  const running = releases?.find(({ name }) => name === current);
  if (releases === null || running === undefined) return { ...nothing, complaint };
  const newer = releases.find((candidate) => candidate.dateMs > running.dateMs && (candidate.supported || development)) ?? null;
  return { prompt, newer, unsupported: newer !== null && !running.supported, complaint };
}

function absenceOf(prompt: string | null, development: boolean): string[] {
  if (prompt === 'never') return ['In /etc/update-manager/release-upgrades Prompt ', 'is set to never so upgrading is not possible.'];
  if (prompt === 'lts') {
    return ['There is no development version of an LTS available.', 'To upgrade to the latest non-LTS development release ', 'set Prompt=normal in /etc/update-manager/release-upgrades.'];
  }
  return development ? ['Upgrades to the development release are only ', 'available from the latest supported release.'] : ['No new release found.'];
}

async function runReleaseUpgrade(ctx: LinuxCommandContext, program: string, args: string[]): Promise<{ output: string; stderr?: string; exitCode: number }> {
  const line = parseOptparse(program, args, OPTIONS);
  if (line.kind === 'refused') return { output: '', stderr: line.stderr, exitCode: 2 };
  const has = (name: (typeof OPTIONS)[number]['long'] | 'help'): boolean => line.values.has(name);
  if (has('help')) return { output: HELP.replace(PROGRAM, program), exitCode: 0 };
  if (has('version')) return { output: `${program}: version ${VERSION}\n`, exitCode: 0 };
  if (has('devel-release') && has('proposed')) return { output: 'The options --devel-release and --proposed are\nmutually exclusive. Please use only one of them.\n', exitCode: 1 };
  const lines: string[] = [];
  const say = (...texts: string[]): void => { if (!has('quiet')) lines.push(...texts); };
  const leave = (exitCode: number): { output: string; exitCode: number } => ({ output: lines.map((text) => `${text}\n`).join(''), exitCode });
  say('Checking for a new Ubuntu release');
  const { prompt, newer, unsupported, complaint } = await releaseNews(ctx, has('devel-release'), has('proposed'));
  if (complaint !== null) lines.push(complaint);
  if (unsupported) lines.push('Your Ubuntu release is not supported anymore.', 'For upgrade information, please visit:\nhttp://www.ubuntu.com/releaseendoflife\n');
  if (newer === null) {
    say(...absenceOf(prompt, has('devel-release')));
    return leave(NO_RELEASE_AVAILABLE);
  }
  if (newer.broken !== null) {
    say('Release upgrade not possible right now', `The release upgrade can not be performed currently, please try again later. The server reported: '${newer.broken}'`);
    return leave(NO_RELEASE_AVAILABLE);
  }
  if (program === CHECK_NEW_RELEASE || has('check-dist-upgrade-only')) {
    lines.push(`New release '${newer.version}' available.`, "Run 'do-release-upgrade' to upgrade to it.");
    return leave(RELEASE_AVAILABLE);
  }
  if (countUpdates(packageHostOf(ctx)).names.length > 0) {
    say('Please install all available updates for your release before upgrading.');
    return leave(1);
  }
  const awaitingReboot = (ctx.executor.vfs.readFile(REBOOT_PACKAGES) ?? '').split('\n').some((name) => name === 'libc6' || name === 'linux-base' || name.startsWith('linux-image-'));
  if (awaitingReboot) say('You have not rebooted after updating a package which requires a reboot. Please reboot before upgrading.');
  return leave(awaitingReboot ? 1 : 0);
}

const releaseUpgradeCommand = (name: string, help: string): LinuxCommand => ({
  name,
  package: 'ubuntu-release-upgrader-core',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: `${name} [options]`,
  help,
  run: async (ctx, args) => (await runReleaseUpgrade(ctx, name, args)).output,
  runWithStatus: (ctx, args) => runReleaseUpgrade(ctx, name, args),
});

export const doReleaseUpgradeCommand = releaseUpgradeCommand(PROGRAM, 'Upgrade the operating system to the latest release.');
export const checkNewReleaseCommand = releaseUpgradeCommand(CHECK_NEW_RELEASE, 'Check whether a new release of Ubuntu is available.');
