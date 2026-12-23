export interface FortiFirmwareImage {
  readonly build: string;
  readonly buildDate: string;
  readonly branch: string;
  readonly branchSuffix: string;
  readonly x86_64: boolean;
}

export const FORTI_FIRMWARE: FortiFirmwareImage = Object.freeze({
  build: '3462',
  buildDate: '250127',
  branch: 'GA',
  branchSuffix: 'F',
  x86_64: true,
});

export interface FortiFirmwareIdentity {
  readonly version: string;
  readonly build: string;
  readonly buildDate: string;
  readonly versionSuffix: string;
}

export function fortiFirmwareVersion(identity: FortiFirmwareIdentity): string {
  return `v${identity.version},build${identity.build},${identity.buildDate} (${identity.versionSuffix})`;
}

export function fortiVersionSuffix(image: FortiFirmwareImage): string {
  return image.branchSuffix === ''
    ? image.branch : `${image.branch}.${image.branchSuffix}`;
}

const MULTI_VDOM_HEADER = /^#config-version=\S*:vdom=1:/;

export function multiVdomConfigHeader({ version, build, buildDate }: FortiFirmwareIdentity): string {
  return `#config-version=FGVMK6-${version}-FW-build${build}-${buildDate}:opmode=0:vdom=1:user=admin`;
}

export function configLinesToReplay(text: string): readonly string[] {
  return text.split('\n').map((line) => line.trim()).flatMap((line) => {
    if (MULTI_VDOM_HEADER.test(line)) return ['config system global', 'set vdom-mode multi-vdom', 'end'];
    return line === '' || line.startsWith('#') ? [] : [line];
  });
}
