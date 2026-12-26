import type { AtTyping } from './at/AtCommand';
import type { DialogStep } from './apparmor/utils/PromptDialog';
import type { SClientDialogue } from '@/network/crypto/openssl/SClientDialogue';
import type { TlsStreamServerPort } from '@/network/crypto/openssl/OpenSslHost';

export interface TlsClientHandoff {
  readonly kind: 'tls-client';
  readonly dialogue: SClientDialogue;
}

export interface TlsServerHandoff {
  readonly kind: 'tls-server';
  readonly controller: TlsStreamServerPort;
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

export type InteractiveHandoff = TlsClientHandoff | TlsServerHandoff | AtHandoff | KeyedDialogHandoff;

export interface InteractiveHandoffPort {
  interactiveTerminal: boolean;
  interactiveOutput: ((line: string) => void) | null;
  takeInteractiveHandoff(): InteractiveHandoff | null;
}
