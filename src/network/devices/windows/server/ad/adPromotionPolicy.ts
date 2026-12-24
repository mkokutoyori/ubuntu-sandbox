let administratorTakesSafeModePassword = false;
let promotionCompletesInPlace = false;

export function __setPromotionLeniencies(enabled: boolean): void {
  administratorTakesSafeModePassword = enabled;
  promotionCompletesInPlace = enabled;
}

export function firstAdministratorPassword(localPassword: string | null, safeModePassword: string): string {
  return administratorTakesSafeModePassword ? safeModePassword : localPassword ?? '';
}

export function promotionRestartsComputer(noRebootOnCompletion: boolean): boolean {
  return !promotionCompletesInPlace && !noRebootOnCompletion;
}
