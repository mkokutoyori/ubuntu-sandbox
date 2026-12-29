import { sha512Crypt } from '@/crypto/passwords';
import { remembering } from '@/network/core/Remembered';

const SALT_LENGTH = 16;

export const FACTORY_HASHES: Readonly<Record<string, string>> = {
  'Ub2204Sandbox001admin': '$6$Ub2204Sandbox001$dgFP9ggd3W2OWp9whytCKUmUEpSrJTqWz5soBjpS9lP7RXvIc8S.mJNb2tnHeAioCf5hYZXXi9rXca8BTtyx//',
  'Ub2204user000000admin': '$6$Ub2204user000000$7YM9DX39ecaA7fp60PGyNwBpF74dbUi32OZuYFxR.JsJKrrMJKAKxfIIEkv0pc2MgtcoqNEyj6J2yQDxE1GKd.',
  'Ub2204alice00000alice': '$6$Ub2204alice00000$DwczG0Qyq9foKbpcEFcWJDuAHH0AOmfKwWwTGjqh4Ax.wPHO/sSb4YIMFP7bCAy2Avy7EDvMQ76FHR1SfWIA4.',
  'Ub2204bob0000000bob': '$6$Ub2204bob0000000$uPz1b5hhvgoHmTSdWbtnZDMP7IaM5lId/jQXXwTHgjs059Yet6iSuu9.nC75DZNF.G5qqDN.Zm8GGnWmHJ0jS.',
  'Ub2204carl000000carl': '$6$Ub2204carl000000$6IIKSsnONlXzlQUy7oMKW9w79kQjvDf45lXI/cXNc6FlDIZaQYKIZUKFg29sZ0wX6EAJtjbI7ROXFoNSb.Qri0',
  'Ub2204dave000000dave': '$6$Ub2204dave000000$BJCHPrn3ulqsPjVS8V2pQ5S3WYvwFimY5C8lipmF6Ql8HMSfWN8tcSChdTHQnn8UJHB.UUtULXhvvar.i/GHW/',
};

const computed = remembering((saltThenPassword: string) => sha512Crypt(saltThenPassword.slice(SALT_LENGTH), saltThenPassword.slice(0, SALT_LENGTH)));

export function shippedPasswordHash(salt: string, password: string): string {
  return FACTORY_HASHES[salt + password] ?? computed(salt + password);
}
