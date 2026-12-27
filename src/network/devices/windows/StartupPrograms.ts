import type { PSRegistryProvider, RegistryKeyInfo } from './PSRegistryProvider';

const CURRENT_VERSION = 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion';
const EVERY_USER = 'Public';

type StartupList = 'Run' | 'RunOnce';

export interface StartupProgram {
  readonly name: string;
  readonly command: string;
  readonly path: string;
  readonly list: StartupList;
}

export interface StartupCommand extends StartupProgram {
  readonly location: string;
  readonly user: string;
  readonly userSid: string;
}

const LOGON_ORDER: ReadonlyArray<readonly ['HKLM' | 'HKCU', StartupList]> = [
  ['HKLM', 'RunOnce'], ['HKLM', 'Run'], ['HKCU', 'Run'], ['HKCU', 'RunOnce'],
];

type KeyReader = Pick<PSRegistryProvider, 'keyInfo'>;

function programsOf(info: RegistryKeyInfo | null, path: string, list: StartupList): StartupProgram[] {
  return (info?.values ?? [])
    .filter((value) => value.name !== '(default)')
    .map((value) => ({ name: value.name, command: String(value.value), path, list }));
}

function programsUnder(registry: KeyReader, hive: 'HKLM' | 'HKCU', list: StartupList): StartupProgram[] {
  const path = `${hive}:\\${CURRENT_VERSION}\\${list}`;
  return programsOf(registry.keyInfo(path), path, list);
}

export function logonPrograms(registry: KeyReader): StartupProgram[] {
  return LOGON_ORDER.flatMap(([hive, list]) => programsUnder(registry, hive, list));
}

export function startupCommands(
  registry: Pick<PSRegistryProvider, 'keyInfo' | 'asUser' | 'signedInUserSids' | 'accountOfSid'>,
): StartupCommand[] {
  const listed = (hive: 'HKLM' | 'HKCU', root: string, user: string, userSid: string): StartupCommand[] =>
    (['Run', 'RunOnce'] as const).flatMap((list) => programsUnder(registry, hive, list)
      .map((program) => ({ ...program, location: `${root}\\${CURRENT_VERSION}\\${list}`, user, userSid })));
  return [
    ...registry.signedInUserSids().flatMap((sid) => registry.asUser(sid, () => listed('HKCU', `HKU\\${sid}`, registry.accountOfSid(sid), sid))),
    ...listed('HKLM', 'HKLM', EVERY_USER, ''),
  ];
}
