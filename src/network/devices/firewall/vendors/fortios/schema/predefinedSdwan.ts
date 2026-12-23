export interface FactoryHealthCheck {
  readonly name: string;
  readonly settings: Readonly<Record<string, readonly string[]>>;
  readonly packetLoss: string;
}

const everySecond = { interval: ['1000'], 'probe-timeout': ['1000'], recoverytime: ['10'] };
const everyTwoMinutes = { protocol: ['https'], interval: ['120000'], 'probe-timeout': ['120000'], recoverytime: ['10'] };

export const FACTORY_HEALTH_CHECKS: readonly FactoryHealthCheck[] = [
  { name: 'Default_DNS', settings: { 'system-dns': ['enable'], ...everySecond }, packetLoss: '5' },
  { name: 'Default_Office_365', settings: { server: ['www.office.com'], ...everyTwoMinutes }, packetLoss: '5' },
  { name: 'Default_Gmail', settings: { server: ['gmail.com'], ...everySecond }, packetLoss: '2' },
  { name: 'Default_Google Search', settings: { server: ['www.google.com'], ...everyTwoMinutes }, packetLoss: '5' },
  { name: 'Default_FortiGuard', settings: { server: ['fortiguard.com'], ...everyTwoMinutes }, packetLoss: '5' },
];
