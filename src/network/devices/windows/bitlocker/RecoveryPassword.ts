const GROUPS = 8;
const DIVISOR = 11;
const GROUP_CEILING = 0x10000;

export class RecoveryPassword {
  private constructor(private readonly text: string) {}

  static tryParse(text: string): RecoveryPassword | null {
    const groups = text.trim().split('-');
    const wellFormed = groups.length === GROUPS && groups.every(group =>
      /^\d{6}$/.test(group) && Number(group) % DIVISOR === 0 && Number(group) / DIVISOR < GROUP_CEILING);
    return wellFormed ? new RecoveryPassword(groups.join('-')) : null;
  }

  static generate(random: () => number = Math.random): RecoveryPassword {
    const groups = Array.from({ length: GROUPS }, () => String(Math.floor(random() * GROUP_CEILING) * DIVISOR).padStart(6, '0'));
    return new RecoveryPassword(groups.join('-'));
  }

  equals(other: RecoveryPassword): boolean { return this.text === other.text; }

  toString(): string { return this.text; }
}
