const NEVER_READS: ReadonlySet<string> = new Set(['rand', 'version', 'ciphers', 'list', 'errstr', 'prime']);
const GENERATES_KEYS: ReadonlySet<string> = new Set(['genpkey', 'genrsa', 'ecparam']);
const READS_ONLY_PUBLIC_FILES: ReadonlySet<string> = new Set(['x509', 'crl', 'req', 'asn1parse']);
const SIGNING_KEY = /^-(?:CA|CAkey|key|signkey|sign|new|newkey|x509|vfyopt)$/;
const KEY_ENCRYPTION = /^-(?:aes|aria|camellia|des|sm4|cipher|pass)/;

const names = (args: readonly string[], option: string): boolean => args.includes(option);

export function opensslIgnoresStandardInput([subcommand = '', ...args]: readonly string[]): boolean {
  if (args.some((word) => word === 'stdin' || word === '-' || word === '/dev/stdin' || word.startsWith('fd:'))) return false;
  if (NEVER_READS.has(subcommand)) return true;
  if (GENERATES_KEYS.has(subcommand)) return !names(args, '-in') && (subcommand !== 'ecparam' || names(args, '-name')) && !args.some((word) => KEY_ENCRYPTION.test(word));
  if (READS_ONLY_PUBLIC_FILES.has(subcommand)) {
    if (names(args, '-passin')) return names(args, '-in') || names(args, '-new');
    if (subcommand === 'req' && names(args, '-newkey') && (names(args, '-noenc') || names(args, '-nodes'))) return names(args, '-subj');
    return names(args, '-in') && !args.some((word) => SIGNING_KEY.test(word));
  }
  return subcommand === 'ca' && names(args, '-batch') && names(args, '-passin') && (names(args, '-in') || names(args, '-gencrl'));
}
