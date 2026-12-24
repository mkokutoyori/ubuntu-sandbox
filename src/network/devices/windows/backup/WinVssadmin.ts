import { formatDotNetDate } from '@/powershell/runtime/dotnetDateFormat';
import { interfaceGuidFor } from '@/network/devices/host/hardware/HardwareIdentity';
import { askLine } from '../WinCommandInput';
import type { WinFileCommandContext } from '../WinFileCommands';
import type { ShadowCopy, ShadowCopyStore } from './ShadowCopyStore';

export interface VssadminMachine {
  readonly shadows: ShadowCopyStore;
  readonly isAdmin: boolean;
  readonly isServer: boolean;
  readonly volumes: readonly string[];
  localTime(ms: number): Date;
}

const BANNER = 'vssadmin 1.1 - Volume Shadow Copy Service administrative command-line tool\n(C) Copyright 2001-2013 Microsoft Corp.\n';
const NOT_ELEVATED = `Error: You don't have the correct permissions to run this command.  Please run this utility from a command\nwindow that has elevated administrator privileges.`;
const NOTHING_FOUND = 'No items found that satisfy the query.';
const PROVIDER = 'Microsoft Software Shadow Copy provider 1.0';
const PROVIDER_VIEW = `Provider name: '${PROVIDER}'\n   Provider type: System\n   Provider Id: {b5946137-7b9f-4925-af80-51abd60b20d5}\n   Version: 1.0.0.7\n`;
const FOREIGN_CONTEXT = 'Error: Snapshots were found, but they were outside of your allowed context.  Try removing them with the\nbackup application which created them.';

const HELP: readonly (readonly [string, string])[] = [
  ['Delete Shadows', 'Delete volume shadow copies'],
  ['List Providers', 'List registered volume shadow copy providers'],
  ['List Shadows', 'List existing volume shadow copies'],
  ['List ShadowStorage', 'List volume shadow copy storage associations'],
  ['List Volumes', 'List volumes eligible for shadow copies'],
  ['Resize ShadowStorage', 'Resize a volume shadow copy storage association'],
];

const DELETE_SYNTAX = 'Delete Shadows /For=ForVolumeSpec [/Oldest] [/Quiet]\nDelete Shadows /Shadow=ShadowId [/Quiet]\nDelete Shadows /All';

const UNITS: Readonly<Record<string, number>> = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 };

function threeDigits(bytes: number): string {
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  if (unit === 0) return `${value} ${units[0]}`;
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[unit]}`;
}

export async function cmdVssadmin(ctx: WinFileCommandContext, machine: VssadminMachine, args: string[]): Promise<string> {
  const refuse = (text: string): string => { ctx.setExitCode(2); return `${BANNER}\n${text}`; };
  const verb = args.slice(0, 2).join(' ').toLowerCase();
  if (args.length === 0 || args[0] === '/?') {
    const listed = machine.isServer ? [['Create Shadow', 'Create a new volume shadow copy'] as const, ...HELP] : HELP;
    return `${BANNER}\n---- Commands Supported ----\n\n${listed.map(([name, text]) => `${name.padEnd(22)}- ${text}`).join('\n')}\n`;
  }
  if (!machine.isAdmin) return refuse(NOT_ELEVATED);
  const options = new Map<string, string>();
  for (const word of args.slice(2)) {
    const parsed = /^\/([a-z]+)(?:=(.*))?$/i.exec(word);
    if (parsed === null) return refuse('Error: Invalid option value.');
    options.set(parsed[1].toLowerCase(), parsed[2] ?? '');
  }
  const volume = options.has('for') ? /^([a-z]):\\?$/i.exec(options.get('for') ?? '')?.[1].toUpperCase() : undefined;
  if (options.has('for') && (volume === undefined || !machine.volumes.includes(`${volume}:`))) return refuse('Error: Either the specified volume was not found or it is not a local volume.');
  const volumeName = (letter: string): string => `\\\\?\\Volume${interfaceGuidFor(ctx.hostname, `volume:${letter}`).toLowerCase()}\\`;
  const matching = (): ShadowCopy[] => machine.shadows.copies()
    .filter(shadow => volume === undefined || shadow.volume === `${volume}:`)
    .filter(shadow => !options.has('shadow') || shadow.id.toLowerCase() === (options.get('shadow') ?? '').toLowerCase());

  switch (verb) {
    case 'create shadow': {
      if (!machine.isServer) return refuse('Error: Invalid command.');
      if (volume === undefined) return refuse('Error: Invalid command.');
      const shadow = machine.shadows.create(`${volume}:`);
      if (shadow === null) return refuse('Error: Either the specified volume was not found or it is not a local volume.');
      return `${BANNER}\nSuccessfully created shadow copy for '${volume}:\\'\n    Shadow Copy ID: ${shadow.id}\n    Shadow Copy Volume Name: ${machine.shadows.devicePathOf(shadow)}\n`;
    }
    case 'list shadows': {
      const found = matching();
      if (found.length === 0) return `${BANNER}\n${NOTHING_FOUND}\n`;
      return `${BANNER}\n${found.map(shadow => describe(shadow, machine, volumeName(shadow.volume), ctx.hostname)).join('\n')}`;
    }
    case 'list volumes':
      return `${BANNER}\n${machine.volumes.map(letter => `Volume path: ${letter}\\\n    Volume name: ${volumeName(letter)}`).join('\n')}\n`;
    case 'list providers':
      return `${BANNER}\n${PROVIDER_VIEW}`;
    case 'list shadowstorage': {
      const held = machine.volumes.filter(letter => (volume === undefined || letter === `${volume}:`) && machine.shadows.copies().some(shadow => shadow.volume === letter));
      if (held.length === 0) return `${BANNER}\n${NOTHING_FOUND}\n`;
      return `${BANNER}\n${held.map(letter => {
        const { usedBytes, maximumBytes, capacityBytes } = machine.shadows.storageOf(letter);
        const size = (bytes: number): string => `${threeDigits(bytes)} (${Math.floor((bytes * 100) / capacityBytes)}%)`;
        const name = `(${letter})${volumeName(letter)}`;
        return `Shadow Copy Storage association\n   For volume: ${name}\n   Shadow Copy Storage volume: ${name}\n   Used Shadow Copy Storage space: ${size(usedBytes)}\n   Allocated Shadow Copy Storage space: ${size(usedBytes)}\n   Maximum Shadow Copy Storage space: ${size(maximumBytes)}\n`;
      }).join('\n')}`;
    }
    case 'resize shadowstorage': {
      if (volume === undefined || (options.get('on') ?? '').toUpperCase().replace(/\\$/, '') !== `${volume}:`) return refuse('Error: Invalid option value.');
      const { capacityBytes } = machine.shadows.storageOf(`${volume}:`);
      const wanted = (options.get('maxsize') ?? 'UNBOUNDED').toUpperCase();
      const share = /^(\d+)%$/.exec(wanted);
      const size = /^(\d+)(B|KB|MB|GB|TB)$/.exec(wanted);
      if (wanted !== 'UNBOUNDED' && share === null && size === null) return refuse('Error: Invalid option value.');
      machine.shadows.limitStorage(`${volume}:`, wanted === 'UNBOUNDED' ? Number.POSITIVE_INFINITY : share !== null ? Math.floor((capacityBytes * Number(share[1])) / 100) : Number(size![1]) * UNITS[size![2]]);
      return `${BANNER}\nSuccessfully resized the shadow copy storage association\n`;
    }
    case 'delete shadows': {
      if (volume === undefined && !options.has('all') && !options.has('shadow')) return refuse(`Error: Invalid command.\n\n${DELETE_SYNTAX}`);
      const found = matching();
      const visible = found.filter(shadow => shadow.kind === 'ClientAccessible').slice(0, options.has('oldest') ? 1 : undefined);
      if (found.length === 0) return `${BANNER}\n${NOTHING_FOUND}\n`;
      if (visible.length === 0) return refuse(FOREIGN_CONTEXT);
      const output = [BANNER];
      if (!options.has('quiet')) {
        const answer = await askLine(ctx, output, `Do you really want to delete ${visible.length} shadow copies (Y/N): [N]? `);
        if ((answer ?? '').trim().toLowerCase() !== 'y') return output.join('\n');
      }
      for (const shadow of visible) machine.shadows.release(shadow);
      return [...output, ...(options.has('quiet') ? [] : ['', `Successfully deleted ${visible.length} shadow copies.`, ''])].join('\n');
    }
    default:
      return refuse('Error: Invalid command.');
  }
}

function describe(shadow: ShadowCopy, machine: VssadminMachine, volumeName: string, hostname: string): string {
  return [
    `Contents of shadow copy set ID: ${shadow.setId}`,
    `   Contained 1 shadow copies at creation time: ${formatDotNetDate(machine.localTime(shadow.createdMs), 'M/d/yyyy h:mm:ss tt')}`,
    `      Shadow Copy ID: ${shadow.id}`,
    `         Original Volume: (${shadow.volume})${volumeName}`,
    `         Shadow Copy Volume: ${machine.shadows.devicePathOf(shadow)}`,
    `         Originating Machine: ${hostname}`,
    `         Service Machine: ${hostname}`,
    `         Provider: '${PROVIDER}'`,
    `         Type: ${shadow.kind}`,
    '         Attributes: Persistent, Client-accessible, No auto release, No writers, Differential',
    '',
  ].join('\n');
}
