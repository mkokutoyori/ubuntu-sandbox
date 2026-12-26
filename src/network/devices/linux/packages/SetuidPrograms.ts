export const SETUID_ROOT_PROGRAMS: ReadonlySet<string> = new Set([
  'passwd', 'su', 'sudo', 'chsh', 'chfn', 'newgrp', 'gpasswd', 'mount', 'umount', 'newuidmap', 'newgidmap',
]);

export const programMode = (path: string): number => (SETUID_ROOT_PROGRAMS.has(path.slice(path.lastIndexOf('/') + 1)) ? 0o4755 : 0o755);
