export const LAPS_POLICY_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\LAPS';

export const BACKUP_TO_ACTIVE_DIRECTORY = 2;

export interface LapsPolicy {
  readonly administratorAccountName: string;
  readonly passwordAgeDays: number;
  readonly passwordLength: number;
  readonly passwordComplexity: number;
  readonly expirationProtection: boolean;
  readonly encryption: boolean;
  readonly encryptionPrincipal: string;
  readonly encryptedHistorySize: number;
}

type PolicyValues = Record<string, string | number> | null;

export function readLapsPolicy(values: PolicyValues): LapsPolicy | null {
  const byName = new Map(Object.entries(values ?? {}).map(([name, value]) => [name.toLowerCase(), value]));
  const text = (name: string): string => String(byName.get(name) ?? '');
  const number = (name: string, fallback: number, min: number, max: number): number => {
    const raw = byName.get(name);
    const parsed = raw === undefined ? fallback : Number(raw);
    return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
  };
  if (number('backupdirectory', 0, 0, 2) !== BACKUP_TO_ACTIVE_DIRECTORY) return null;
  return {
    administratorAccountName: text('administratoraccountname'),
    passwordAgeDays: number('passwordagedays', 30, 1, 365),
    passwordLength: number('passwordlength', 14, 8, 64),
    passwordComplexity: number('passwordcomplexity', 4, 1, 4),
    expirationProtection: number('passwordexpirationprotectionenabled', 1, 0, 1) === 1,
    encryption: number('adpasswordencryptionenabled', 1, 0, 1) === 1,
    encryptionPrincipal: text('adpasswordencryptionprincipal'),
    encryptedHistorySize: number('adencryptedpasswordhistorysize', 0, 0, 12),
  };
}

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const SPECIAL = ',.-+;!#&@{}[]()/$%=*';

function randomIndex(bound: number): number {
  const limit = Math.floor(0x1_0000_0000 / bound) * bound;
  const draw = new Uint32Array(1);
  do globalThis.crypto.getRandomValues(draw); while (draw[0] >= limit);
  return draw[0] % bound;
}

const pick = (set: string): string => set[randomIndex(set.length)];

export function generateLapsPassword(policy: Pick<LapsPolicy, 'passwordLength' | 'passwordComplexity'>): string {
  const sets = [UPPER, LOWER, DIGITS, SPECIAL].slice(0, policy.passwordComplexity);
  const alphabet = sets.join('');
  const characters = [...sets.map(pick), ...Array.from({ length: policy.passwordLength - sets.length }, () => pick(alphabet))];
  for (let i = characters.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [characters[i], characters[j]] = [characters[j], characters[i]];
  }
  return characters.join('');
}
