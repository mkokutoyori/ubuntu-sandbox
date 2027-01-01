import type { LongOption } from '@/network/devices/linux/commands/Getopt';

export const OPENCONNECT_VERSION = 'v8.20-1';
export const OPENCONNECT_USER_AGENT = `Open AnyConnect VPN Agent ${OPENCONNECT_VERSION}`;
export const OPENCONNECT_SHORT_OPTIONS = 'bC:c:Dde:F:g:hi:k:lm:P:p:Q:qSs:U:u:Vvx:';

const WITH_ARGUMENT = 'pid-file setuid:U csd-user csd-wrapper certificate:c sslkey:k cookie:C compression cert-expire-warning:e usergroup:g http-auth interface:i mtu:m base-mtu script:s key-password:p proxy:P proxy-auth user:u cafile config queue-len:Q xmlconfig:x reconnect-timeout dtls-ciphers dtls12-ciphers authgroup servercert resolve useragent version-string local-hostname force-dpd force-trojan dtls-local-port token-mode token-secret os protocol form-entry:F gnutls-debug gnutls-priority server';
const FLAGS = 'background:b script-tun:S syslog:l pfs allow-insecure-crypto deflate:d juniper no-deflate:D help:h timestamp passtos verbose:v version:V no-dtls authenticate cookieonly printcookie quiet:q cookie-on-stdin passwd-on-stdin no-passwd key-password-from-fsid disable-ipv6 no-proxy libproxy no-http-keepalive no-cert-check non-inter no-xmlpost dump-http-traffic no-system-trust';

const optionsIn = (list: string, takesArgument: boolean): readonly LongOption[] => list.split(' ').map((entry) => {
  const [name, letter = name] = entry.split(':');
  return { name, letter, takesArgument };
});

export const OPENCONNECT_LONG_OPTIONS: readonly LongOption[] = [...optionsIn(WITH_ARGUMENT, true), ...optionsIn(FLAGS, false)];

export const OPENCONNECT_VERSION_TEXT = `OpenConnect version v8.20-1
Using GnuTLS 3.7.3. Features present: TPMv2, PKCS#11, RSA software token, HOTP software token, TOTP software token, Yubikey OATH, System keys, DTLS, ESP
Supported protocols: anyconnect (default), nc, gp, pulse, f5, fortinet, nullppp, array
Default vpnc-script (override with --script): /usr/share/vpnc-scripts/vpnc-script
`;

export const OPENCONNECT_USAGE = `Usage:  openconnect [options] <server>
Open client for multiple VPN protocols, version v8.20-1

Using GnuTLS 3.7.3. Features present: TPMv2, PKCS#11, RSA software token, HOTP software token, TOTP software token, Yubikey OATH, System keys, DTLS, ESP
      --config=CONFIGFILE         Read options from config file
  -V, --version                   Report version number
  -h, --help                      Display help text

Set VPN protocol:
      --protocol=anyconnect       Compatible with Cisco AnyConnect SSL VPN, as well as ocserv (default)
      --protocol=nc               Compatible with Juniper Network Connect
      --protocol=gp               Compatible with Palo Alto Networks (PAN) GlobalProtect SSL VPN
      --protocol=pulse            Compatible with Pulse Connect Secure SSL VPN
      --protocol=f5               Compatible with F5 BIG-IP SSL VPN
      --protocol=fortinet         Compatible with FortiGate SSL VPN
      --protocol=nullppp          Unauthenticated RFC1661/RFC1662 PPP over TLS, for testing
      --protocol=array            Compatible with Array Networks SSL VPN

Authentication:
  -u, --user=NAME                 Set login username
      --no-passwd                 Disable password/SecurID authentication
      --non-inter                 Do not expect user input; exit if it is required
      --passwd-on-stdin           Read password from standard input
      --authgroup=GROUP           Choose authentication login selection
  -F, --form-entry=FORM:OPT=VALUE Provide authentication form responses
  -c, --certificate=CERT          Use SSL client certificate CERT
  -k, --sslkey=KEY                Use SSL private key file KEY
  -e, --cert-expire-warning=DAYS  Warn when certificate lifetime < DAYS
  -g, --usergroup=GROUP           Set login usergroup
  -p, --key-password=PASS         Set key passphrase or TPM SRK PIN
      --key-password-from-fsid    Key passphrase is fsid of file system
      --token-mode=MODE           Software token type: rsa, totp, hotp or oidc
      --token-secret=STRING       Software token secret or oidc token

Server validation:
      --servercert=FINGERPRINT    Accept only server certificate with this fingerprint
      --no-system-trust           Disable default system certificate authorities
      --cafile=FILE               Cert file for server verification

Internet connectivity:
      --server=SERVER             Set VPN server
  -P, --proxy=URL                 Set proxy server
      --proxy-auth=METHODS        Set proxy authentication methods
      --no-proxy                  Disable proxy
      --libproxy                  Use libproxy to automatically configure proxy
      --reconnect-timeout         Connection retry timeout in seconds
      --resolve=HOST:IP           Use IP when connecting to HOST
      --passtos                   Copy TOS / TCLASS field into DTLS and ESP packets
      --dtls-local-port=PORT      Set local port for DTLS and ESP datagrams

Authentication (two-phase):
  -C, --cookie=COOKIE             Use authentication cookie COOKIE
      --cookie-on-stdin           Read cookie from standard input
      --authenticate              Authenticate only and print login info
      --cookieonly                Fetch and print cookie only; don't connect
      --printcookie               Print cookie before connecting

Process control:
  -b, --background                Continue in background after startup
      --pid-file=PIDFILE          Write the daemon's PID to this file
  -U, --setuid=USER               Drop privileges after connecting

Logging (two-phase):
  -l, --syslog                    Use syslog for progress messages
  -v, --verbose                   More output
  -q, --quiet                     Less output
      --dump-http-traffic         Dump HTTP authentication traffic (implies --verbose)
      --timestamp                 Prepend timestamp to progress messages

VPN configuration script:
  -i, --interface=IFNAME          Use IFNAME for tunnel interface
  -s, --script=SCRIPT             Shell command line for using a vpnc-compatible config script
                                  default: "/usr/share/vpnc-scripts/vpnc-script"
  -S, --script-tun                Pass traffic to 'script' program, not tun

Tunnel control:
      --disable-ipv6              Do not ask for IPv6 connectivity
  -x, --xmlconfig=CONFIG          XML config file
  -m, --mtu=MTU                   Request MTU from server (legacy servers only)
      --base-mtu=MTU              Indicate path MTU to/from server
  -d, --deflate                   Enable stateful compression (default is stateless only)
  -D, --no-deflate                Disable all compression
      --force-dpd=INTERVAL        Set Dead Peer Detection interval (in seconds)
      --pfs                       Require perfect forward secrecy
      --no-dtls                   Disable DTLS and ESP
      --dtls-ciphers=LIST         OpenSSL ciphers to support for DTLS
  -Q, --queue-len=LEN             Set packet queue limit to LEN pkts

Local system information:
      --useragent=STRING          HTTP header User-Agent: field
      --local-hostname=STRING     Local hostname to advertise to server
      --os=STRING                 OS type to report. Allowed values are the following:
                                  linux, linux-64, win, mac-intel, android, apple-ios
      --version-string=STRING     reported version string during authentication
                                  (default: v8.20-1)

Trojan binary (CSD) execution:
      --csd-user=USER             Drop privileges during trojan execution
      --csd-wrapper=SCRIPT        Run SCRIPT instead of trojan binary
      --force-trojan=INTERVAL     Set minimum interval between trojan runs (in seconds)

Server bugs:
      --no-http-keepalive         Disable HTTP connection re-use
      --no-xmlpost                Do not attempt XML POST authentication
      --allow-insecure-crypto     Allow use of the ancient, insecure 3DES and RC4 ciphers

For assistance with OpenConnect, please see the web page at
  https://www.infradead.org/openconnect/mail.html
`;

const UNIX_ONLY = ['background', 'pid-file', 'setuid', 'script-tun', 'syslog', 'csd-user', 'csd-wrapper'];
const UNIX_ONLY_LINES = new RegExp(`^.*--(?:${UNIX_ONLY.join('|')})\\b.*\\n`, 'gm');

export interface OpenConnectBuild {
  readonly version: string;
  readonly platform: string;
  readonly shortOptions: string;
  readonly longOptions: readonly LongOption[];
  readonly script: string;
  readonly versionText: string;
  readonly usage: string;
}

const JAMMY_SCRIPT = '/usr/share/vpnc-scripts/vpnc-script';

export const OPENCONNECT_JAMMY: OpenConnectBuild = {
  version: OPENCONNECT_VERSION, platform: 'linux-64', shortOptions: OPENCONNECT_SHORT_OPTIONS, longOptions: OPENCONNECT_LONG_OPTIONS, script: JAMMY_SCRIPT, versionText: OPENCONNECT_VERSION_TEXT, usage: OPENCONNECT_USAGE,
};

export function openConnectForWindows(script: string): OpenConnectBuild {
  const version = OPENCONNECT_VERSION.replace(/-.*$/, '');
  const ported = (text: string): string => text.split(OPENCONNECT_VERSION).join(version).split(JAMMY_SCRIPT).join(script);
  return {
    version, platform: 'win', script, shortOptions: 'C:c:Dde:F:g:hi:k:m:P:p:Q:qs:u:Vvx:', longOptions: OPENCONNECT_LONG_OPTIONS.filter(({ name }) => !UNIX_ONLY.includes(name)),
    versionText: ported(OPENCONNECT_VERSION_TEXT), usage: ported(OPENCONNECT_USAGE).replace(/^Process control:\n/m, '').replace(UNIX_ONLY_LINES, ''),
  };
}
