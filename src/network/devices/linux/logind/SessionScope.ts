import { privateSetting, transientUnitText, unitSetting } from '../systemd/TransientUnit';

export interface ScopedSession {
  readonly id: string;
  readonly user: string;
  readonly uid: number;
  readonly home: string;
}

const SESSION_SCOPE = /^session-(.+)\.scope$/;

export const sessionScopeOf = (id: string): string => `session-${id}.scope`;

export const sessionOfScope = (scope: string): string | null => SESSION_SCOPE.exec(scope)?.[1] ?? null;

export function sessionScopeText({ id, user, uid, home }: ScopedSession): string {
  const userServices = [`user-runtime-dir@${uid}.service`, `user@${uid}.service`];
  return transientUnitText('scope', [
    privateSetting('Slice', `user-${uid}.slice`),
    unitSetting('Description', `Session ${id} of User ${user}`),
    ...userServices.map((service) => unitSetting('Wants', service)),
    ...['systemd-logind.service', 'systemd-user-sessions.service', ...userServices].map((service) => unitSetting('After', service)),
    ...(home === '' || home === '/' ? [] : [unitSetting('RequiresMountsFor', home)]),
    privateSetting('SendSIGHUP', 'yes'),
    privateSetting('TasksMax', 'infinity'),
  ]);
}
