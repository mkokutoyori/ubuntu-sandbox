import type { DpkgRecord } from './PackageState';
import { statusField } from './PackageState';
import { JAMMY_CONTROL, UBUNTU_MAINTAINER } from './PackageControl';

export type ControlField = readonly [name: string, value: string];

const DECLARED_MAINTAINERS: Readonly<Record<string, string>> = {
  ufw: 'Jamie Strandboge <jdstrand@ubuntu.com>',
};

export function controlFields(record: DpkgRecord): ControlField[] {
  const { entry, version, conffiles, state } = record;
  const control = JAMMY_CONTROL[entry.name];
  const fields: Array<readonly [string, string | undefined]> = [
    ['Package', entry.name],
    ['Essential', control?.essential === true ? 'yes' : undefined],
    ['Status', statusField(record)],
    ['Priority', control?.priority],
    ['Section', control?.section],
    ['Installed-Size', control === undefined ? undefined : String(control.installedSize)],
    ['Maintainer', control === undefined ? undefined : DECLARED_MAINTAINERS[entry.name] ?? UBUNTU_MAINTAINER],
    ['Architecture', entry.arch],
    ['Multi-Arch', control?.multiArch],
    ['Source', control?.source],
    ['Version', version],
    ['Config-Version', state === 'installed' ? undefined : version],
    ['Depends', control?.depends],
    ['Pre-Depends', control?.preDepends],
    ['Conffiles', conffiles.length === 0 ? undefined : conffiles.map((file) => `\n ${file.path} ${file.md5}`).join('')],
    ['Description', entry.summary],
    ['Homepage', control?.homepage],
    ['Original-Maintainer', control?.originalMaintainer],
  ];
  return fields.filter((field): field is ControlField => field[1] !== undefined);
}

export function paragraph(fields: readonly ControlField[]): string {
  return fields.map(([name, value]) => (value.startsWith('\n') ? `${name}:${value}\n` : `${name}: ${value}\n`)).join('');
}
