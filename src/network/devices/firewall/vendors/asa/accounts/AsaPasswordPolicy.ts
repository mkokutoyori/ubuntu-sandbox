import { ASA_PASSWORD_MIN, matchesAsaPassword } from './AsaSecrets';

export const PASSWORD_MINIMUMS = ['length', 'changes', 'lowercase', 'uppercase', 'numeric', 'special'] as const;
export type PasswordMinimum = typeof PASSWORD_MINIMUMS[number];

export interface KeptPassword {
  readonly secret: string | null;
  readonly history?: readonly string[];
  readonly changedAt?: number;
}

const DAY_MS = 86_400_000;
const CLASSES = [['lowercase', /[a-z]/g], ['uppercase', /[A-Z]/g], ['numeric', /\d/g], ['special', /[^A-Za-z\d]/g]] as const;

const defaultMinimum = (key: PasswordMinimum): number => (key === 'length' ? ASA_PASSWORD_MIN : 0);

export class AsaPasswordPolicy {
  private readonly minimums = new Map<PasswordMinimum, number>();
  lifetimeDays = 0;
  reuseInterval?: number;
  checksUsername = false;
  protectsOwnAccount = false;

  minimum(key: PasswordMinimum): number { return this.minimums.get(key) ?? defaultMinimum(key); }

  setMinimum(key: PasswordMinimum, value: number | undefined): boolean {
    const asked = value ?? defaultMinimum(key);
    if (key === 'length' && PASSWORD_MINIMUMS.some((other) => other !== 'length' && this.minimum(other) > asked)) return false;
    this.minimums.set(key, asked);
    return true;
  }

  accepts(password: string, kept: KeptPassword | undefined, names: readonly string[], old?: string): boolean {
    if (password.length < this.minimum('length')) return false;
    if (CLASSES.some(([key, pattern]) => (password.match(pattern)?.length ?? 0) < this.minimum(key))) return false;
    if (old !== undefined && [...password].filter((letter) => !old.includes(letter)).length < this.minimum('changes')) return false;
    if (this.checksUsername && names.includes(password)) return false;
    if (this.reuseInterval === undefined) return true;
    return ![...(kept?.secret ? [kept.secret] : []), ...(kept?.history ?? [])].some((used) => matchesAsaPassword(used, password));
  }

  historyAfter(kept: KeptPassword | undefined): readonly string[] {
    if (this.reuseInterval === undefined || !kept?.secret) return kept?.history ?? [];
    return [kept.secret, ...(kept.history ?? [])].slice(0, this.reuseInterval);
  }

  expired(kept: KeptPassword | undefined, nowMs: number): boolean {
    if (this.lifetimeDays === 0 || kept?.changedAt === undefined) return false;
    return nowMs >= (Math.floor(kept.changedAt / DAY_MS) + this.lifetimeDays + 1) * DAY_MS;
  }

  lines(): string[] {
    return [
      ...(this.lifetimeDays === 0 ? [] : [`password-policy lifetime ${this.lifetimeDays}`]),
      ...PASSWORD_MINIMUMS.filter((key) => this.minimum(key) !== defaultMinimum(key)).map((key) => `password-policy minimum-${key} ${this.minimum(key)}`),
      ...(this.reuseInterval === undefined ? [] : [`password-policy reuse-interval ${this.reuseInterval}`]),
      ...(this.checksUsername ? ['password-policy username-check'] : []),
      ...(this.protectsOwnAccount ? ['password-policy authenticate enable'] : []),
    ];
  }

  clear(): void {
    this.minimums.clear();
    this.lifetimeDays = 0;
    this.reuseInterval = undefined;
    this.checksUsername = false;
    this.protectsOwnAccount = false;
  }
}
