export type ResetWay = 'resetinbound' | 'resetoutbound';

const USUAL: Readonly<Record<ResetWay, boolean>> = { resetinbound: false, resetoutbound: true };
export const RESET_WAYS: readonly ResetWay[] = ['resetinbound', 'resetoutbound'];

export class AsaResets {
  private readonly everywhere: Record<ResetWay, boolean> = { ...USUAL };
  private readonly exceptions: Record<ResetWay, Map<string, boolean>> = { resetinbound: new Map(), resetoutbound: new Map() };

  set(way: ResetWay, on: boolean, nameif?: string): void {
    if (nameif === undefined) { this.everywhere[way] = on; this.exceptions[way].clear(); return; }
    if (on === this.everywhere[way]) this.exceptions[way].delete(nameif);
    else this.exceptions[way].set(nameif, on);
  }

  sends(way: ResetWay, nameif: string): boolean { return this.exceptions[way].get(nameif) ?? this.everywhere[way]; }

  lines(): readonly string[] {
    return RESET_WAYS.flatMap((way) => [
      ...(this.everywhere[way] === USUAL[way] ? [] : [`${this.everywhere[way] ? '' : 'no '}service ${way}`]),
      ...[...this.exceptions[way]].map(([nameif, on]) => `${on ? '' : 'no '}service ${way} interface ${nameif}`),
    ]);
  }

  reset(): void { for (const way of RESET_WAYS) this.set(way, USUAL[way]); }
}
