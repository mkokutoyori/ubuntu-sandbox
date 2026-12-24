const DES_CRYPT_LENGTH = 8;

function isPalindrome(text: string): boolean {
  return [...text].reverse().join('') === text;
}

function isSimilar(old: string, fresh: string): boolean {
  if (fresh.length >= DES_CRYPT_LENGTH) return false;
  const compared = Math.min(old.length, fresh.length);
  const shared = [...old.slice(0, compared)].filter((letter) => fresh.includes(letter)).length;
  return compared < shared * 2;
}

function isSimple(fresh: string): boolean {
  const kinds = [/[0-9]/, /[A-Z]/, /[a-z]/, /[^0-9A-Za-z]/].filter((kind) => kind.test(fresh)).length;
  return fresh.length < 9 - kinds;
}

function passwordCheck(old: string, fresh: string): string | null {
  if (fresh === old) return 'Bad: new password must be different than the old one';
  const [oldLower, freshLower] = [old.toLowerCase(), fresh.toLowerCase()];
  if (isPalindrome(freshLower)) return 'Bad: new password cannot be a palindrome';
  if (oldLower === freshLower) return 'Bad: new and old password must differ by more than just case';
  if (isSimilar(oldLower, freshLower)) return 'Bad: new and old password are too similar';
  if (isSimple(fresh)) return 'Bad: new password is too simple';
  if ((oldLower + oldLower).includes(freshLower)) return 'Bad: new password is just a wrapped version of the old one';
  return null;
}

export function obscureRemark(old: string, fresh: string, desCrypt: boolean): string | null {
  const whole = passwordCheck(old, fresh);
  if (whole !== null || !desCrypt || (old.length <= DES_CRYPT_LENGTH && fresh.length <= DES_CRYPT_LENGTH)) return whole;
  return passwordCheck(old.slice(0, DES_CRYPT_LENGTH), fresh.slice(0, DES_CRYPT_LENGTH));
}
