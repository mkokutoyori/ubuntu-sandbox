import type { AtTyping } from './at/AtCommand';
import type { DialogStep } from './apparmor/utils/PromptDialog';
import type { SClientDialogue } from '@/network/crypto/openssl/SClientDialogue';
import type { SServerConsole } from '@/network/crypto/openssl/SServerConsole';

export interface TlsClientHandoff {
  readonly kind: 'tls-client';
  readonly dialogue: SClientDialogue;
}

export interface TlsServerHandoff {
  readonly kind: 'tls-server';
  readonly console: SServerConsole;
}

export interface AtHandoff {
  readonly kind: 'at';
  readonly typing: AtTyping;
}

export interface KeyedDialogHandoff {
  readonly kind: 'keyed-dialog';
  readonly first: DialogStep;
  answer(typed: string): DialogStep;
  pagerFile(text: string): string;
  leave(): void;
}

export interface VpnClientHandoff {
  readonly kind: 'vpn-client';
  onQuestion(listener: (prompt: string, hidden: boolean) => void): void;
  onLine(listener: (line: string) => void): void;
  onEnd(listener: (exitCode: number) => void): void;
  start(): void;
  answer(typed: string): void;
  interrupt(): void;
}

export type InteractiveHandoff = VpnClientHandoff | TlsClientHandoff | TlsServerHandoff | AtHandoff | KeyedDialogHandoff;

export interface InteractiveHandoffPort {
  interactiveTerminal: boolean;
  interactiveOutput: ((line: string) => void) | null;
  takeInteractiveHandoff(): InteractiveHandoff | null;
}
