export type FtpActivityKind =
  | 'connect' | 'login' | 'download' | 'upload' | 'mkdir' | 'rmdir' | 'delete' | 'rename' | 'command' | 'response';

export interface FtpActivity {
  readonly kind: FtpActivityKind;
  readonly succeeded: boolean;
  readonly peer: string;
  readonly username: string | null;
  readonly authenticated: boolean;
  readonly password?: string;
  readonly subject?: string;
  readonly bytes?: number;
  readonly ascii: boolean;
}

export type FtpActivityLog = (activity: FtpActivity) => void;
