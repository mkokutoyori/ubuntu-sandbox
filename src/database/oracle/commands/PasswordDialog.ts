export type PasswordAnswer =
  | { readonly kind: 'ask' }
  | { readonly kind: 'mismatch' }
  | { readonly kind: 'empty' }
  | { readonly kind: 'change'; readonly newPassword: string; readonly oldPassword?: string };

const QUESTIONS = { old: 'Old password: ', fresh: 'New password: ', again: 'Retype new password: ' } as const;

export class PasswordDialog {
  private readonly asked: (keyof typeof QUESTIONS)[];
  private readonly answers = new Map<keyof typeof QUESTIONS, string>();

  constructor(readonly username: string, asksOldPassword: boolean) {
    this.asked = asksOldPassword ? ['old', 'fresh', 'again'] : ['fresh', 'again'];
  }

  question(): string {
    return QUESTIONS[this.asked[0]];
  }

  accept(line: string): PasswordAnswer {
    this.answers.set(this.asked.shift()!, line);
    if (this.asked.length > 0) return { kind: 'ask' };
    const fresh = this.answers.get('fresh')!;
    if (fresh !== this.answers.get('again')) return { kind: 'mismatch' };
    return fresh === '' ? { kind: 'empty' } : { kind: 'change', newPassword: fresh, oldPassword: this.answers.get('old') };
  }
}
