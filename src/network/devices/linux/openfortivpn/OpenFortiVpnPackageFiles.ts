import type { PackagedFile } from '../netfilter/NetfilterPersistentPackageFiles';

export const OPENFORTIVPN_CONFIG_PATH = '/etc/openfortivpn/config';

export const OPENFORTIVPN_PACKAGE_FILES: readonly PackagedFile[] = [
  { path: OPENFORTIVPN_CONFIG_PATH, mode: 0o644, content: `### configuration file for openfortivpn, see man openfortivpn(1) ###

# host = vpn.example.org
# port = 443
# username = vpnuser
# password = VPNpassw0rd
` },
  { path: '/lib/systemd/system/openfortivpn@.service', mode: 0o644, content: `[Unit]
Description=OpenFortiVPN for %I
After=network-online.target
Documentation=man:openfortivpn(1)

[Service]
Type=simple
PrivateTmp=true
ExecStart=/usr/bin/openfortivpn -c /etc/openfortivpn/%I.conf
OOMScoreAdjust=-100

[Install]
WantedBy=multi-user.target
` },
  { path: '/usr/share/openfortivpn/config.template', mode: 0o644, content: `### configuration file for openfortivpn, see man openfortivpn(1) ###

host = vpn.example.org
port = 443
username = vpnuser
password = VPNpassw0rd
` },
];
