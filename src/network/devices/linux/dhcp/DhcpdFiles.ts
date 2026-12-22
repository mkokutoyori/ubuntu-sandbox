export const DHCPD_CONF_PATH = '/etc/dhcp/dhcpd.conf';
export const DHCPD_DEFAULTS_PATH = '/etc/default/isc-dhcp-server';
export const DHCPD_LEASES_PATH = '/var/lib/dhcp/dhcpd.leases';
export const DHCPD_PID_PATH = '/run/dhcp-server/dhcpd.pid';
export const DHCPD6_CONF_PATH = '/etc/dhcp/dhcpd6.conf';
export const DHCPD6_LEASES_PATH = '/var/lib/dhcp/dhcpd6.leases';
export const DHCPD6_PID_PATH = '/run/dhcp-server/dhcpd6.pid';
export const DHCPD_BINARY = '/usr/sbin/dhcpd';

export const DHCPD_VERSION = '4.4.1';

export const DHCPD_BANNER: readonly string[] = [
  `Internet Systems Consortium DHCP Server ${DHCPD_VERSION}`,
  'Copyright 2004-2018 Internet Systems Consortium.',
  'All rights reserved.',
  'For info, please visit https://www.isc.org/software/dhcp/',
];

export const DHCPD_CONF_DEFAULT = `# dhcpd.conf
#
# Sample configuration file for ISC dhcpd
#
# Attention: If /etc/ltsp/dhcpd.conf exists, that will be used as
# configuration file instead of this file.
#

# option definitions common to all supported networks...
option domain-name "example.org";
option domain-name-servers ns1.example.org, ns2.example.org;

default-lease-time 600;
max-lease-time 7200;

# The ddns-updates-style parameter controls whether or not the server will
# attempt to do a DNS update when a lease is confirmed. We default to the
# behavior of the version 2 packages ('none', since DHCP v2 didn't
# have support for DDNS.)
ddns-update-style none;

# If this DHCP server is the official DHCP server for the local
# network, the authoritative directive should be uncommented.
#authoritative;

# Use this to send dhcp log messages to a different log file (you also
# have to hack syslog.conf to complete the redirection).
#log-facility local7;

# No service will be given on this subnet, but declaring it helps the 
# DHCP server to understand the network topology.

#subnet 10.152.187.0 netmask 255.255.255.0 {
#}

# This is a very basic subnet declaration.

#subnet 10.254.239.0 netmask 255.255.255.224 {
#  range 10.254.239.10 10.254.239.20;
#  option routers rtr-239-0-1.example.org, rtr-239-0-2.example.org;
#}

# This declaration allows BOOTP clients to get dynamic addresses,
# which we don't really recommend.

#subnet 10.254.239.32 netmask 255.255.255.224 {
#  range dynamic-bootp 10.254.239.40 10.254.239.60;
#  option broadcast-address 10.254.239.31;
#  option routers rtr-239-32-1.example.org;
#}

# A slightly different configuration for an internal subnet.
#subnet 10.5.5.0 netmask 255.255.255.224 {
#  range 10.5.5.26 10.5.5.30;
#  option domain-name-servers ns1.internal.example.org;
#  option domain-name "internal.example.org";
#  option subnet-mask 255.255.255.224;
#  option routers 10.5.5.1;
#  option broadcast-address 10.5.5.31;
#  default-lease-time 600;
#  max-lease-time 7200;
#}

# Hosts which require special configuration options can be listed in
# host statements.   If no address is specified, the address will be
# allocated dynamically (if possible), but the host-specific information
# will still come from the host declaration.

#host passacaglia {
#  hardware ethernet 0:0:c0:5d:bd:95;
#  filename "vmunix.passacaglia";
#  server-name "toccata.example.com";
#}

# Fixed IP addresses can also be specified for hosts.   These addresses
# should not also be listed as being available for dynamic assignment.
# Hosts for which fixed IP addresses have been specified can boot using
# BOOTP or DHCP.   Hosts for which no fixed address is specified can only
# be booted with DHCP, unless there is an address range on the subnet
# to which a BOOTP client is connected which has the dynamic-bootp flag
# set.
#host fantasia {
#  hardware ethernet 08:00:07:26:c0:a5;
#  fixed-address fantasia.example.com;
#}

# You can declare a class of clients and then do address allocation
# based on that.   The example below shows a case where all clients
# in a certain class get addresses on the 10.17.224/24 subnet, and all
# other clients get addresses on the 10.0.29/24 subnet.

#class "foo" {
#  match if substring (option vendor-class-identifier, 0, 4) = "SUNW";
#}

#shared-network 224-29 {
#  subnet 10.17.224.0 netmask 255.255.255.0 {
#    option routers rtr-224.example.org;
#  }
#  subnet 10.0.29.0 netmask 255.255.255.0 {
#    option routers rtr-29.example.org;
#  }
#  pool {
#    allow members of "foo";
#    range 10.17.224.10 10.17.224.250;
#  }
#  pool {
#    deny members of "foo";
#    range 10.0.29.10 10.0.29.230;
#  }
#}
`;

export const DHCPD_DEFAULTS_CONTENT = `# Defaults for isc-dhcp-server (sourced by /etc/init.d/isc-dhcp-server)

# Path to dhcpd's config file (default: /etc/dhcp/dhcpd.conf).
#DHCPDv4_CONF=/etc/dhcp/dhcpd.conf
#DHCPDv6_CONF=/etc/dhcp/dhcpd6.conf

# Path to dhcpd's PID file (default: /var/run/dhcpd.pid).
#DHCPDv4_PID=/var/run/dhcpd.pid
#DHCPDv6_PID=/var/run/dhcpd6.pid

# Additional options to start dhcpd with.
#OPTIONS=""

# On what interfaces should the DHCP server (dhcpd) serve DHCP requests?
INTERFACESv4=""
INTERFACESv6=""
`;

export const DHCPD6_CONF_DEFAULT = `# Sample configuration file for ISC dhcpd for DHCPv6
#

default-lease-time 2592000;
preferred-lifetime 604800;
option dhcp-renewal-time 3600;
option dhcp-rebinding-time 7200;
option dhcp6.name-servers 2001:db8:0:1::1;
option dhcp6.domain-search "example.org";

# subnet6 2001:db8:0:1::/64 {
#   range6 2001:db8:0:1::129 2001:db8:0:1::254;
# }
`;

export const DHCPD_LEASES_HEADER = `# The format of this file is documented in the dhcpd.leases(5) manual page.
# This lease file was written by isc-dhcp-${DHCPD_VERSION}
`;

export interface DhcpdSeedFs {
  exists(path: string): boolean;
  mkdirp(path: string): void;
  write(path: string, content: string): void;
}

export function seedDhcpdFiles(fs: DhcpdSeedFs): void {
  fs.mkdirp('/etc/dhcp');
  fs.mkdirp('/etc/default');
  fs.mkdirp('/var/lib/dhcp');
  if (!fs.exists(DHCPD_CONF_PATH)) fs.write(DHCPD_CONF_PATH, DHCPD_CONF_DEFAULT);
  if (!fs.exists(DHCPD_DEFAULTS_PATH)) fs.write(DHCPD_DEFAULTS_PATH, DHCPD_DEFAULTS_CONTENT);
  if (!fs.exists(DHCPD_LEASES_PATH)) fs.write(DHCPD_LEASES_PATH, DHCPD_LEASES_HEADER);
  if (!fs.exists(DHCPD6_CONF_PATH)) fs.write(DHCPD6_CONF_PATH, DHCPD6_CONF_DEFAULT);
  if (!fs.exists(DHCPD6_LEASES_PATH)) fs.write(DHCPD6_LEASES_PATH, DHCPD_LEASES_HEADER);
}
