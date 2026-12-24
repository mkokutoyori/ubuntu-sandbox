export const WG_BINARY = '/usr/bin/wg';
export const WG_QUICK_BINARY = '/usr/bin/wg-quick';
export const WG_CONFIG_DIRECTORY = '/etc/wireguard';

const WG_QUICK_SERVICE = [
  '[Unit]',
  'Description=WireGuard via wg-quick(8) for %I',
  'After=network-online.target nss-lookup.target',
  'Wants=network-online.target nss-lookup.target',
  'PartOf=wg-quick.target',
  'Documentation=man:wg-quick(8)',
  'Documentation=man:wg(8)',
  'Documentation=https://www.wireguard.com/',
  'Documentation=https://www.wireguard.com/quickstart/',
  'Documentation=https://git.zx2c4.com/wireguard-tools/about/src/man/wg-quick.8',
  'Documentation=https://git.zx2c4.com/wireguard-tools/about/src/man/wg.8',
  '',
  '[Service]',
  'Type=oneshot',
  'RemainAfterExit=yes',
  'ExecStart=/usr/bin/wg-quick up %i',
  'ExecStop=/usr/bin/wg-quick down %i',
  "ExecReload=/bin/bash -c 'exec /usr/bin/wg syncconf %i <(exec /usr/bin/wg-quick strip %i)'",
  'Environment=WG_ENDPOINT_RESOLUTION_RETRIES=infinity',
  '',
  '[Install]',
  'WantedBy=multi-user.target',
  '',
].join('\n');

const WG_QUICK_TARGET = [
  '[Unit]',
  'Description=WireGuard Tunnels via wg-quick(8)',
  '',
].join('\n');

const WG_QUICK_UNITS: ReadonlyArray<readonly [string, string]> = [
  ['/usr/lib/systemd/system/wg-quick@.service', WG_QUICK_SERVICE],
  ['/usr/lib/systemd/system/wg-quick.target', WG_QUICK_TARGET],
];

export interface WireGuardFiles {
  exists(path: string): boolean;
  writeFile(path: string, content: string, uid: number, gid: number, umask: number): void;
  mkdirp(path: string, mode: number, uid: number, gid: number): void;
}

export function seedWireGuardTools(files: WireGuardFiles): void {
  if (!files.exists(WG_CONFIG_DIRECTORY)) files.mkdirp(WG_CONFIG_DIRECTORY, 0o700, 0, 0);
  for (const [path, content] of WG_QUICK_UNITS) if (!files.exists(path)) files.writeFile(path, content, 0, 0, 0o022);
}
