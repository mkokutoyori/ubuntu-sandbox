const SYSTEMD_ARCHITECTURE: Readonly<Record<string, string>> = {
  x86_64: 'x86-64', i386: 'x86', i486: 'x86', i586: 'x86', i686: 'x86', aarch64: 'arm64', armv7l: 'arm', armv6l: 'arm', ppc64le: 'ppc64-le', ppc64: 'ppc64', s390x: 's390x', riscv64: 'riscv64',
};

export function systemdArchitecture(machine: string): string {
  return SYSTEMD_ARCHITECTURE[machine] ?? machine;
}
