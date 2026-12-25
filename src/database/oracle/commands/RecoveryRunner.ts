export const MEDIA_RECOVERY_COMPLETE = 'Media recovery complete.';

export interface RecoveryRunner {
  recover(rmanStatement: string): string[];
}
