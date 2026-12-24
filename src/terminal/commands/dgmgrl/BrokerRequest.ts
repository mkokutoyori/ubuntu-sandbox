import { decodeBrokerCommand, encodeBrokerCommand } from '@/database/oracle/dataguard/BrokerCommandCodec';
import { BROKER_COMMAND_PARAMETER } from '@/database/oracle/executor/InstanceAdminExecutor';

export interface BrokerLink {
  readonly connectedTo?: string;
  readonly byOperatingSystem: boolean;
  readonly role: string;
}

export type BrokerRequest =
  | { readonly kind: 'command'; readonly typed: string; readonly link: BrokerLink }
  | { readonly kind: 'facts' }
  | { readonly kind: 'align' }
  | { readonly kind: 'observed' }
  | { readonly kind: 'lag'; readonly member: string }
  | { readonly kind: 'register'; readonly observer: string; readonly host: string }
  | { readonly kind: 'ping'; readonly observer: string; readonly targetAtMs: number }
  | { readonly kind: 'take-over'; readonly member: string };

export interface ObservedMember {
  readonly name: string;
  readonly label: string;
  readonly identifier: string;
  readonly needsReinstate: boolean;
}

export interface ObservedConfiguration {
  readonly primary: string;
  readonly primaryIdentifier: string;
  readonly failover: { readonly enabled: boolean; readonly threshold: number; readonly lagLimit: number; readonly target: string | null };
  readonly autoReinstate: boolean;
  readonly losesData: boolean;
  readonly members: readonly ObservedMember[];
}

export function brokerStatement(request: BrokerRequest): string {
  return `ALTER SYSTEM SET "${BROKER_COMMAND_PARAMETER}"='${encodeBrokerCommand(JSON.stringify(request))}'`;
}

export function decodeBrokerRequest(text: string): BrokerRequest {
  return JSON.parse(text) as BrokerRequest;
}

export function encodeAnswer(lines: readonly string[]): string {
  return JSON.stringify(lines);
}

export function answerLines(message: string): string[] {
  return JSON.parse(message.trim()) as string[];
}
