import type { VirtualFileSystem } from '../VirtualFileSystem';

const PLUGIN_CONF_DIR = '/etc/strongswan.d/charon';

const COMPILED_ORDER: readonly string[] = [
  'test-vectors', 'unbound', 'ldap', 'pkcs11', 'tpm', 'aesni', 'aes', 'des', 'blowfish', 'rc2', 'sha2', 'sha3',
  'sha1', 'md4', 'md5', 'mgf1', 'rdrand', 'random', 'nonce', 'x509', 'revocation', 'constraints', 'acert',
  'pubkey', 'pkcs1', 'pkcs7', 'pkcs8', 'pkcs12', 'pgp', 'dnskey', 'sshkey', 'dnscert', 'ipseckey', 'pem',
  'padlock', 'openssl', 'wolfssl', 'gcrypt', 'botan', 'af-alg', 'fips-prf', 'gmp', 'curve25519', 'agent',
  'keychain', 'chapoly', 'xcbc', 'cmac', 'hmac', 'ctr', 'ccm', 'gcm', 'ntru', 'drbg', 'newhope', 'bliss',
  'curl', 'files', 'winhttp', 'soup', 'mysql', 'sqlite', 'attr', 'attr-sql', 'load-tester', 'kernel-libipsec',
  'kernel-wfp', 'kernel-iph', 'kernel-pfkey', 'kernel-pfroute', 'kernel-netlink', 'resolve', 'socket-default',
  'socket-dynamic', 'socket-win', 'bypass-lan', 'connmark', 'forecast', 'farp', 'stroke', 'vici', 'smp', 'sql',
  'updown', 'eap-identity', 'eap-sim', 'eap-sim-file', 'eap-sim-pcsc', 'eap-aka', 'eap-aka-3gpp',
  'eap-aka-3gpp2', 'eap-simaka-sql', 'eap-simaka-pseudonym', 'eap-simaka-reauth', 'eap-md5', 'eap-gtc',
  'eap-mschapv2', 'eap-dynamic', 'eap-radius', 'eap-tls', 'eap-ttls', 'eap-peap', 'eap-tnc', 'xauth-generic',
  'xauth-eap', 'xauth-pam', 'xauth-noauth', 'tnc-ifmap', 'tnc-pdp', 'tnc-imc', 'tnc-imv', 'tnc-tnccs',
  'tnccs-20', 'tnccs-11', 'tnccs-dynamic', 'medsrv', 'medcli', 'dhcp', 'osx-attr', 'p-cscf', 'android-dns',
  'android-log', 'ha', 'whitelist', 'ext-auth', 'lookip', 'error-notify', 'certexpire', 'systime-fix', 'led',
  'duplicheck', 'coupling', 'radattr', 'uci', 'addrblock', 'unity', 'counters',
];

const CPU_FEATURE_OF: Readonly<Record<string, string>> = { aesni: 'aes', rdrand: 'rdrand' };

interface PluginPriority {
  readonly name: string;
  readonly prio: number;
  readonly def: number;
}

function loadValue(text: string): number {
  const raw = /^\s*load\s*=\s*(\S+)/m.exec(text)?.[1]?.toLowerCase();
  if (raw === undefined) return 0;
  const numeric = Number.parseInt(raw, 10);
  if (Number.isFinite(numeric)) return numeric;
  return ['yes', 'true', 'enabled', 'on', '1'].includes(raw) ? 1 : 0;
}

function sectionName(text: string, fallback: string): string {
  return /^\s*([A-Za-z0-9_-]+)\s*\{/m.exec(text)?.[1] ?? fallback;
}

export function loadedCharonPlugins(vfs: VirtualFileSystem, cpuFlags: readonly string[]): string[] {
  const maxPrio = COMPILED_ORDER.length + 1;
  const configured: PluginPriority[] = [];
  for (const entry of vfs.listDirectory(PLUGIN_CONF_DIR) ?? []) {
    if (!entry.name.endsWith('.conf')) continue;
    const text = vfs.readFile(`${PLUGIN_CONF_DIR}/${entry.name}`) ?? '';
    const name = sectionName(text, entry.name.slice(0, -'.conf'.length));
    const prio = loadValue(text);
    if (prio <= 0) continue;
    const position = COMPILED_ORDER.indexOf(name);
    configured.push({ name, prio, def: position === -1 ? maxPrio : maxPrio - position });
  }
  configured.sort((a, b) => (b.prio - a.prio) || (b.def - a.def) || a.name.localeCompare(b.name));
  return configured
    .filter(plugin => CPU_FEATURE_OF[plugin.name] === undefined || cpuFlags.includes(CPU_FEATURE_OF[plugin.name]))
    .map(plugin => plugin.name);
}
