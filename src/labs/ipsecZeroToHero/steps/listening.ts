import type { TutorialStep } from '@/labs/tutorial/engine';
import { linux } from '@/labs/tutorial/deviceSteps';

export const IOS_CONFIGURED = /^Enter configuration commands, one per line\./m;
export const VRP_CONFIGURED = /^Enter system view, return user view with return command\.$/m;

export const SILENT = [/^\s*$/];
export const REFUSED = { forbids: [/^%/m] };
export const VRP_REFUSED = { forbids: [/^Error/m] };
export const FORTIOS_REFUSED = { forbids: [/Command fail|command parse error|Unknown action/i] };

export const listen = (id: string, file: string, filter: string): TutorialStep =>
  linux(id, 'ECOUTE', `tcpdump -i eth0 -n -w ${file} ${filter} &`, [/^tcpdump: listening on eth0/m]);

export const stopAndRead = (id: string, reading: string, expects: readonly RegExp[], forbids: readonly RegExp[] = []): TutorialStep =>
  linux(id, 'ECOUTE', `kill %1\n${reading}`, expects, { forbids: [/no such job/, ...forbids] });
