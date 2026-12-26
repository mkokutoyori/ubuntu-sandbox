export type ProviderName = 'default' | 'legacy' | 'base' | 'null';

export type ProvidedAlgorithms = Partial<Readonly<Record<ProviderName, readonly string[]>>>;

export const NAMED_DIGESTS: readonly string[] = [
  'RSA-MD4 => MD4', 'RSA-MD5 => MD5', 'RSA-RIPEMD160 => RIPEMD160', 'RSA-SHA1 => SHA1', 'RSA-SHA1-2 => RSA-SHA1', 'RSA-SHA224 => SHA224',
  'RSA-SHA256 => SHA256', 'RSA-SHA3-224 => SHA3-224', 'RSA-SHA3-256 => SHA3-256', 'RSA-SHA3-384 => SHA3-384', 'RSA-SHA3-512 => SHA3-512',
  'RSA-SHA384 => SHA384', 'RSA-SHA512 => SHA512', 'RSA-SHA512/224 => SHA512-224', 'RSA-SHA512/256 => SHA512-256', 'RSA-SM3 => SM3', 'BLAKE2b512',
  'BLAKE2s256', 'id-rsassa-pkcs1-v1_5-with-sha3-224 => SHA3-224', 'id-rsassa-pkcs1-v1_5-with-sha3-256 => SHA3-256',
  'id-rsassa-pkcs1-v1_5-with-sha3-384 => SHA3-384', 'id-rsassa-pkcs1-v1_5-with-sha3-512 => SHA3-512', 'MD4', 'md4WithRSAEncryption => MD4', 'MD5',
  'MD5-SHA1', 'md5WithRSAEncryption => MD5', 'ripemd => RIPEMD160', 'RIPEMD160', 'ripemd160WithRSA => RIPEMD160', 'rmd160 => RIPEMD160', 'SHA1',
  'sha1WithRSAEncryption => SHA1', 'SHA224', 'sha224WithRSAEncryption => SHA224', 'SHA256', 'sha256WithRSAEncryption => SHA256', 'SHA3-224',
  'SHA3-256', 'SHA3-384', 'SHA3-512', 'SHA384', 'sha384WithRSAEncryption => SHA384', 'SHA512', 'SHA512-224',
  'sha512-224WithRSAEncryption => SHA512-224', 'SHA512-256', 'sha512-256WithRSAEncryption => SHA512-256', 'sha512WithRSAEncryption => SHA512',
  'SHAKE128', 'SHAKE256', 'SM3', 'sm3WithRSAEncryption => SM3', 'ssl3-md5 => MD5', 'ssl3-sha1 => SHA1', 'whirlpool',
];

export const NAMED_CIPHERS: readonly string[] = [
  'AES-128-CBC', 'AES-128-CBC-HMAC-SHA1', 'AES-128-CBC-HMAC-SHA256', 'id-aes128-CCM', 'AES-128-CFB', 'AES-128-CFB1', 'AES-128-CFB8', 'AES-128-CTR',
  'AES-128-ECB', 'id-aes128-GCM', 'AES-128-OCB', 'AES-128-OFB', 'AES-128-XTS', 'AES-192-CBC', 'id-aes192-CCM', 'AES-192-CFB', 'AES-192-CFB1',
  'AES-192-CFB8', 'AES-192-CTR', 'AES-192-ECB', 'id-aes192-GCM', 'AES-192-OCB', 'AES-192-OFB', 'AES-256-CBC', 'AES-256-CBC-HMAC-SHA1',
  'AES-256-CBC-HMAC-SHA256', 'id-aes256-CCM', 'AES-256-CFB', 'AES-256-CFB1', 'AES-256-CFB8', 'AES-256-CTR', 'AES-256-ECB', 'id-aes256-GCM',
  'AES-256-OCB', 'AES-256-OFB', 'AES-256-XTS', 'aes128 => AES-128-CBC', 'aes128-wrap => id-aes128-wrap', 'aes192 => AES-192-CBC',
  'aes192-wrap => id-aes192-wrap', 'aes256 => AES-256-CBC', 'aes256-wrap => id-aes256-wrap', 'ARIA-128-CBC', 'ARIA-128-CCM', 'ARIA-128-CFB',
  'ARIA-128-CFB1', 'ARIA-128-CFB8', 'ARIA-128-CTR', 'ARIA-128-ECB', 'ARIA-128-GCM', 'ARIA-128-OFB', 'ARIA-192-CBC', 'ARIA-192-CCM', 'ARIA-192-CFB',
  'ARIA-192-CFB1', 'ARIA-192-CFB8', 'ARIA-192-CTR', 'ARIA-192-ECB', 'ARIA-192-GCM', 'ARIA-192-OFB', 'ARIA-256-CBC', 'ARIA-256-CCM', 'ARIA-256-CFB',
  'ARIA-256-CFB1', 'ARIA-256-CFB8', 'ARIA-256-CTR', 'ARIA-256-ECB', 'ARIA-256-GCM', 'ARIA-256-OFB', 'aria128 => ARIA-128-CBC',
  'aria192 => ARIA-192-CBC', 'aria256 => ARIA-256-CBC', 'bf => BF-CBC', 'BF-CBC', 'BF-CFB', 'BF-ECB', 'BF-OFB', 'blowfish => BF-CBC',
  'CAMELLIA-128-CBC', 'CAMELLIA-128-CFB', 'CAMELLIA-128-CFB1', 'CAMELLIA-128-CFB8', 'CAMELLIA-128-CTR', 'CAMELLIA-128-ECB', 'CAMELLIA-128-OFB',
  'CAMELLIA-192-CBC', 'CAMELLIA-192-CFB', 'CAMELLIA-192-CFB1', 'CAMELLIA-192-CFB8', 'CAMELLIA-192-CTR', 'CAMELLIA-192-ECB', 'CAMELLIA-192-OFB',
  'CAMELLIA-256-CBC', 'CAMELLIA-256-CFB', 'CAMELLIA-256-CFB1', 'CAMELLIA-256-CFB8', 'CAMELLIA-256-CTR', 'CAMELLIA-256-ECB', 'CAMELLIA-256-OFB',
  'camellia128 => CAMELLIA-128-CBC', 'camellia192 => CAMELLIA-192-CBC', 'camellia256 => CAMELLIA-256-CBC', 'cast => CAST5-CBC',
  'cast-cbc => CAST5-CBC', 'CAST5-CBC', 'CAST5-CFB', 'CAST5-ECB', 'CAST5-OFB', 'ChaCha20', 'ChaCha20-Poly1305', 'des => DES-CBC', 'DES-CBC', 'DES-CFB',
  'DES-CFB1', 'DES-CFB8', 'DES-ECB', 'DES-EDE', 'DES-EDE-CBC', 'DES-EDE-CFB', 'des-ede-ecb => DES-EDE', 'DES-EDE-OFB', 'DES-EDE3', 'DES-EDE3-CBC',
  'DES-EDE3-CFB', 'DES-EDE3-CFB1', 'DES-EDE3-CFB8', 'des-ede3-ecb => DES-EDE3', 'DES-EDE3-OFB', 'DES-OFB', 'des3 => DES-EDE3-CBC',
  'des3-wrap => id-smime-alg-CMS3DESwrap', 'desx => DESX-CBC', 'DESX-CBC', 'id-aes128-CCM', 'id-aes128-GCM', 'id-aes128-wrap', 'id-aes128-wrap-pad',
  'id-aes192-CCM', 'id-aes192-GCM', 'id-aes192-wrap', 'id-aes192-wrap-pad', 'id-aes256-CCM', 'id-aes256-GCM', 'id-aes256-wrap', 'id-aes256-wrap-pad',
  'id-smime-alg-CMS3DESwrap', 'rc2 => RC2-CBC', 'rc2-128 => RC2-CBC', 'rc2-40 => RC2-40-CBC', 'RC2-40-CBC', 'rc2-64 => RC2-64-CBC', 'RC2-64-CBC',
  'RC2-CBC', 'RC2-CFB', 'RC2-ECB', 'RC2-OFB', 'RC4', 'RC4-40', 'RC4-HMAC-MD5', 'seed => SEED-CBC', 'SEED-CBC', 'SEED-CFB', 'SEED-ECB', 'SEED-OFB',
  'sm4 => SM4-CBC', 'SM4-CBC', 'SM4-CFB', 'SM4-CTR', 'SM4-ECB', 'SM4-OFB',
];

export const PROVIDED: Readonly<Record<string, ProvidedAlgorithms>> = {
  'digest-algorithms': {
    default: [
      '{ 2.16.840.1.101.3.4.2.10, SHA3-512 }', '{ 1.3.6.1.4.1.1722.12.2.2.8, BLAKE2S-256, BLAKE2s256 }', '{ 1.2.156.10197.1.401, SM3 }',
      '{ 2.16.840.1.101.3.4.2.8, SHA3-256 }', '{ 2.16.840.1.101.3.4.2.7, SHA3-224 }', '{ 2.16.840.1.101.3.4.2.2, SHA-384, SHA2-384, SHA384 }',
      '{ 2.16.840.1.101.3.4.2.3, SHA-512, SHA2-512, SHA512 }', '{ 2.16.840.1.101.3.4.2.5, SHA-512/224, SHA2-512/224, SHA512-224 }',
      '{ 2.16.840.1.101.3.4.2.12, SHAKE-256, SHAKE256 }', '{ 2.16.840.1.101.3.4.2.1, SHA-256, SHA2-256, SHA256 }',
      '{ 1.3.14.3.2.26, SHA-1, SHA1, SSL3-SHA1 }', '{ 2.16.840.1.101.3.4.2.9, SHA3-384 }', '{ 2.16.840.1.101.3.4.2.11, SHAKE-128, SHAKE128 }',
      'MD5-SHA1', '{ 1.2.840.113549.2.5, MD5, SSL3-MD5 }',
      '{ 2.16.840.1.101.3.4.2.4, SHA-224, SHA2-224, SHA224 }', '{ 1.3.6.1.4.1.1722.12.2.1.16, BLAKE2B-512, BLAKE2b512 }',
      '{ 2.16.840.1.101.3.4.2.6, SHA-512/256, SHA2-512/256, SHA512-256 }', '{ KECCAK-KMAC-128, KECCAK-KMAC128 }',
      '{ KECCAK-KMAC-256, KECCAK-KMAC256 }', 'NULL',
    ],
    legacy: [
      '{ 1.2.840.113549.2.4, MD4 }', '{ 1.0.10118.3.0.55, whirlpool }', '{ 1.3.36.3.2.1, RIPEMD, RIPEMD-160, RIPEMD160, RMD160 }',
    ],
  },
  'cipher-algorithms': {
    default: [
      '{ 2.16.840.1.101.3.4.1.47, aes-256-ccm, id-aes256-CCM }', '{ 2.16.840.1.101.3.4.1.3, AES-128-OFB }', '{ 2.16.840.1.101.3.4.1.1, AES-128-ECB }',
      '{ 1.2.410.200046.1.1.12, ARIA-256-CBC, ARIA256 }', '{ 2.16.840.1.101.3.4.1.46, aes-256-gcm, id-aes256-GCM }',
      '{ 1.2.410.200046.1.1.34, ARIA-128-GCM }', '{ 1.2.156.10197.1.104.1, SM4-ECB }', '{ 2.16.840.1.101.3.4.1.24, AES-192-CFB }',
      '{ 1.2.410.200046.1.1.11, ARIA-256-ECB }', '{ 1.2.392.200011.61.1.1.1.2, CAMELLIA-128-CBC, CAMELLIA128 }',
      '{ 2.16.840.1.101.3.4.1.5, AES-128-WRAP, AES128-WRAP, id-aes128-wrap }', '{ 1.2.840.113549.1.9.16.3.6, DES3-WRAP, id-smime-alg-CMS3DESwrap }',
      '{ 0.3.4401.5.3.1.9.9, CAMELLIA-128-CTR }', '{ 1.2.156.10197.1.104.3, SM4-OFB, SM4-OFB128 }', '{ 0.3.4401.5.3.1.9.24, CAMELLIA-192-CFB }',
      '{ 1.2.410.200046.1.1.39, ARIA-256-CCM }', '{ 1.3.111.2.1619.0.1.1, AES-128-XTS }', '{ 1.2.410.200046.1.1.36, ARIA-256-GCM }',
      '{ 2.16.840.1.101.3.4.1.4, AES-128-CFB }', '{ 2.16.840.1.101.3.4.1.6, aes-128-gcm, id-aes128-GCM }',
      '{ 2.16.840.1.101.3.4.1.42, AES-256-CBC, AES256 }', '{ 1.2.840.113549.3.7, DES-EDE3-CBC, DES3 }', '{ 0.3.4401.5.3.1.9.44, CAMELLIA-256-CFB }',
      '{ 0.3.4401.5.3.1.9.4, CAMELLIA-128-CFB }', '{ 0.3.4401.5.3.1.9.21, CAMELLIA-192-ECB }',
      '{ 2.16.840.1.101.3.4.1.45, AES-256-WRAP, AES256-WRAP, id-aes256-wrap }', '{ 2.16.840.1.101.3.4.1.27, aes-192-ccm, id-aes192-CCM }',
      '{ 1.2.410.200046.1.1.6, ARIA-192-ECB }', '{ 2.16.840.1.101.3.4.1.43, AES-256-OFB }', '{ 0.3.4401.5.3.1.9.29, CAMELLIA-192-CTR }',
      '{ 2.16.840.1.101.3.4.1.44, AES-256-CFB }', '{ 2.16.840.1.101.3.4.1.7, aes-128-ccm, id-aes128-CCM }',
      '{ 2.16.840.1.101.3.4.1.26, aes-192-gcm, id-aes192-GCM }', '{ 2.16.840.1.101.3.4.1.8, AES-128-WRAP-PAD, AES128-WRAP-PAD, id-aes128-wrap-pad }',
      '{ 1.2.410.200046.1.1.5, ARIA-128-CTR }', '{ 2.16.840.1.101.3.4.1.41, AES-256-ECB }', '{ 1.2.410.200046.1.1.4, ARIA-128-OFB }',
      '{ 1.2.410.200046.1.1.13, ARIA-256-CFB }', '{ 1.2.410.200046.1.1.35, ARIA-192-GCM }', '{ 0.3.4401.5.3.1.9.1, CAMELLIA-128-ECB }',
      '{ 1.2.392.200011.61.1.1.1.3, CAMELLIA-192-CBC, CAMELLIA192 }', '{ 2.16.840.1.101.3.4.1.22, AES-192-CBC, AES192 }',
      '{ 1.2.410.200046.1.1.7, ARIA-192-CBC, ARIA192 }', '{ 2.16.840.1.101.3.4.1.21, AES-192-ECB }', '{ 1.2.410.200046.1.1.3, ARIA-128-CFB }',
      '{ 1.2.410.200046.1.1.15, ARIA-256-CTR }', '{ 1.2.156.10197.1.104.2, SM4, SM4-CBC }',
      '{ 2.16.840.1.101.3.4.1.48, AES-256-WRAP-PAD, AES256-WRAP-PAD, id-aes256-wrap-pad }',
      '{ 2.16.840.1.101.3.4.1.25, AES-192-WRAP, AES192-WRAP, id-aes192-wrap }', '{ 1.2.156.10197.1.104.7, SM4-CTR }',
      '{ 0.3.4401.5.3.1.9.23, CAMELLIA-192-OFB }', '{ 2.16.840.1.101.3.4.1.2, AES-128-CBC, AES128 }', '{ 0.3.4401.5.3.1.9.43, CAMELLIA-256-OFB }',
      '{ 1.2.392.200011.61.1.1.1.4, CAMELLIA-256-CBC, CAMELLIA256 }', '{ 1.2.156.10197.1.104.4, SM4-CFB, SM4-CFB128 }',
      '{ 1.2.410.200046.1.1.2, ARIA-128-CBC, ARIA128 }', '{ 0.3.4401.5.3.1.9.3, CAMELLIA-128-OFB }', '{ 1.2.410.200046.1.1.38, ARIA-192-CCM }',
      '{ 1.2.410.200046.1.1.14, ARIA-256-OFB }', '{ 0.3.4401.5.3.1.9.49, CAMELLIA-256-CTR }', '{ 1.3.14.3.2.17, DES-EDE, DES-EDE-ECB }',
      '{ 2.16.840.1.101.3.4.1.23, AES-192-OFB }', '{ 1.2.410.200046.1.1.10, ARIA-192-CTR }', '{ 0.3.4401.5.3.1.9.41, CAMELLIA-256-ECB }',
      '{ 1.2.410.200046.1.1.1, ARIA-128-ECB }', '{ 1.2.410.200046.1.1.8, ARIA-192-CFB }', '{ 1.2.410.200046.1.1.9, ARIA-192-OFB }',
      '{ 1.2.410.200046.1.1.37, ARIA-128-CCM }', '{ 1.3.111.2.1619.0.1.2, AES-256-XTS }',
      '{ 2.16.840.1.101.3.4.1.28, AES-192-WRAP-PAD, AES192-WRAP-PAD, id-aes192-wrap-pad }', 'NULL', 'AES-128-CBC-CTS', 'AES-192-CBC-CTS',
      'AES-256-CBC-CTS', 'AES-256-CFB1', 'AES-192-CFB1', 'AES-128-CFB1', 'AES-256-CFB8', 'AES-192-CFB8', 'AES-128-CFB8', 'AES-256-CTR', 'AES-192-CTR',
      'AES-128-CTR', 'AES-256-OCB', 'AES-192-OCB', 'AES-128-OCB', 'AES-128-SIV', 'AES-192-SIV', 'AES-256-SIV', '{ AES-256-WRAP-INV, AES256-WRAP-INV }',
      '{ AES-192-WRAP-INV, AES192-WRAP-INV }', '{ AES-128-WRAP-INV, AES128-WRAP-INV }', '{ AES-256-WRAP-PAD-INV, AES256-WRAP-PAD-INV }',
      '{ AES-192-WRAP-PAD-INV, AES192-WRAP-PAD-INV }', '{ AES-128-WRAP-PAD-INV, AES128-WRAP-PAD-INV }', 'AES-128-CBC-HMAC-SHA1',
      'AES-256-CBC-HMAC-SHA1', 'AES-128-CBC-HMAC-SHA256', 'AES-256-CBC-HMAC-SHA256', 'ARIA-256-CFB1', 'ARIA-192-CFB1', 'ARIA-128-CFB1',
      'ARIA-256-CFB8', 'ARIA-192-CFB8', 'ARIA-128-CFB8', 'CAMELLIA-128-CBC-CTS', 'CAMELLIA-192-CBC-CTS', 'CAMELLIA-256-CBC-CTS', 'CAMELLIA-256-CFB1',
      'CAMELLIA-192-CFB1', 'CAMELLIA-128-CFB1', 'CAMELLIA-256-CFB8', 'CAMELLIA-192-CFB8', 'CAMELLIA-128-CFB8', '{ DES-EDE3, DES-EDE3-ECB }',
      'DES-EDE3-OFB', 'DES-EDE3-CFB', 'DES-EDE3-CFB8', 'DES-EDE3-CFB1', 'DES-EDE-CBC', 'DES-EDE-OFB', 'DES-EDE-CFB', 'ChaCha20', 'ChaCha20-Poly1305',
    ],
    legacy: [
      '{ 1.3.14.3.2.6, DES-ECB }', '{ 1.2.840.113549.3.2, RC2, RC2-128, RC2-CBC }', '{ 1.3.14.3.2.7, DES, DES-CBC }',
      '{ 1.3.6.1.4.1.3029.1.2, BF, BF-CBC, BLOWFISH }', '{ 1.2.840.113533.7.66.10, CAST, CAST-CBC, CAST5-CBC }', '{ 1.2.840.113549.3.4, RC4 }',
      '{ 1.3.14.3.2.9, DES-CFB }', '{ 1.2.410.200004.1.5, SEED-CFB, SEED-CFB128 }', '{ 1.2.410.200004.1.4, SEED, SEED-CBC }',
      '{ 1.2.410.200004.1.6, SEED-OFB, SEED-OFB128 }', '{ 1.3.14.3.2.8, DES-OFB }', '{ 1.2.410.200004.1.3, SEED-ECB }', 'CAST5-ECB', 'CAST5-OFB',
      'CAST5-CFB', 'BF-ECB', 'BF-OFB', 'BF-CFB', 'RC2-ECB', '{ RC2-40, RC2-40-CBC }', '{ RC2-64, RC2-64-CBC }', 'RC2-CFB', 'RC2-OFB', 'RC4-40',
      'RC4-HMAC-MD5', '{ DESX, DESX-CBC }', 'DES-CFB1', 'DES-CFB8',
    ],
  },
  'kdf-algorithms': {
    default: [
      'HKDF', 'TLS13-KDF', 'SSKDF', '{ 1.2.840.113549.1.5.12, PBKDF2 }', 'PKCS12KDF', 'SSHKDF', '{ X942KDF-CONCAT, X963KDF }', 'TLS1-PRF', 'KBKDF',
      '{ X942KDF, X942KDF-ASN1 }', '{ 1.3.6.1.4.1.11591.4.11, id-scrypt, SCRYPT }', 'KRB5KDF',
    ],
    legacy: [
      'PBKDF1',
    ],
  },
  'random-generators': {
    default: [
      'CTR-DRBG', 'HASH-DRBG', 'HMAC-DRBG', 'SEED-SRC', 'TEST-RAND',
    ],
  },
  'mac-algorithms': {
    default: [
      '{ 1.3.6.1.4.1.1722.12.2.1, BLAKE2BMAC }', '{ 1.3.6.1.4.1.1722.12.2.2, BLAKE2SMAC }', 'CMAC', '{ 1.0.9797.3.4, GMAC }', 'HMAC',
      '{ 2.16.840.1.101.3.4.2.19, KMAC-128, KMAC128 }', '{ 2.16.840.1.101.3.4.2.20, KMAC-256, KMAC256 }', 'SIPHASH', 'POLY1305',
    ],
  },
  'key-exchange-algorithms': {
    default: [
      '{ 1.2.840.113549.1.3.1, DH, dhKeyAgreement }', '{ 1.3.101.110, X25519 }', '{ 1.3.101.111, X448 }', 'ECDH', 'TLS1-PRF', 'HKDF',
      '{ 1.3.6.1.4.1.11591.4.11, id-scrypt, SCRYPT }',
    ],
  },
  'kem-algorithms': {
    default: [
      '{ 1.2.840.113549.1.1.1, 2.5.8.1.1, RSA, rsaEncryption }',
    ],
  },
  'signature-algorithms': {
    default: [
      '{ 1.2.840.113549.1.1.1, 2.5.8.1.1, RSA, rsaEncryption }',
      '{ 1.2.840.10040.4.1, 1.2.840.10040.4.3, 1.3.14.3.2.12, 1.3.14.3.2.13, 1.3.14.3.2.27, DSA, DSA-old, DSA-SHA, DSA-SHA1, DSA-SHA1-old, dsaEncryption, dsaEncryption-old, dsaWithSHA, dsaWithSHA1, dsaWithSHA1-old }',
      '{ 1.3.101.112, ED25519 }', '{ 1.3.101.113, ED448 }', '{ 1.2.156.10197.1.301, SM2 }', 'ECDSA', 'HMAC', 'SIPHASH', 'POLY1305', 'CMAC',
    ],
  },
  'asymcipher-algorithms': {
    default: [
      '{ 1.2.840.113549.1.1.1, 2.5.8.1.1, RSA, rsaEncryption }', '{ 1.2.156.10197.1.301, SM2 }',
    ],
  },
  'store-loaders': {
    default: [
      'file',
    ],
    base: [
      'file',
    ],
  },
};

export const KEY_MANAGERS: readonly string[] = [
  'OpenSSL RSA implementation|{ 1.2.840.113549.1.1.1, 2.5.8.1.1, RSA, rsaEncryption }',
  'OpenSSL PKCS#3 DH implementation|{ 1.2.840.113549.1.3.1, DH, dhKeyAgreement }',
  'OpenSSL DSA implementation|{ 1.2.840.10040.4.1, 1.2.840.10040.4.3, 1.3.14.3.2.12, 1.3.14.3.2.13, 1.3.14.3.2.27, DSA, DSA-old, DSA-SHA, DSA-SHA1, DSA-SHA1-old, dsaEncryption, dsaEncryption-old, dsaWithSHA, dsaWithSHA1, dsaWithSHA1-old }',
  'OpenSSL EC implementation|{ 1.2.840.10045.2.1, EC, id-ecPublicKey }',
  'OpenSSL RSA-PSS implementation|{ 1.2.840.113549.1.1.10, RSA-PSS, RSASSA-PSS, rsassaPss }',
  'OpenSSL X9.42 DH implementation|{ 1.2.840.10046.2.1, dhpublicnumber, DHX, X9.42 DH }', 'OpenSSL X25519 implementation|{ 1.3.101.110, X25519 }',
  'OpenSSL X448 implementation|{ 1.3.101.111, X448 }', 'OpenSSL ED25519 implementation|{ 1.3.101.112, ED25519 }',
  'OpenSSL ED448 implementation|{ 1.3.101.113, ED448 }', 'OpenSSL SM2 implementation|{ 1.2.156.10197.1.301, SM2 }',
  'OpenSSL TLS1_PRF via EVP_PKEY implementation|TLS1-PRF', 'OpenSSL HKDF via EVP_PKEY implementation|HKDF',
  'OpenSSL SCRYPT via EVP_PKEY implementation|{ 1.3.6.1.4.1.11591.4.11, id-scrypt, SCRYPT }', 'OpenSSL HMAC via EVP_PKEY implementation|HMAC',
  'OpenSSL SIPHASH via EVP_PKEY implementation|SIPHASH', 'OpenSSL POLY1305 via EVP_PKEY implementation|POLY1305',
  'OpenSSL CMAC via EVP_PKEY implementation|CMAC',
];

export const ENCODERS: readonly (readonly [string, readonly string[]])[] = [
  ['{ 1.2.840.113549.1.1.1, 2.5.8.1.1, RSA, rsaEncryption }', [
    'fips=yes,output=text', 'fips=yes,output=der,structure=type-specific', 'fips=yes,output=pem,structure=type-specific', 'fips=yes,output=msblob',
    'fips=yes,output=pvk', 'fips=yes,output=der,structure=EncryptedPrivateKeyInfo', 'fips=yes,output=pem,structure=EncryptedPrivateKeyInfo',
    'fips=yes,output=der,structure=PrivateKeyInfo', 'fips=yes,output=pem,structure=PrivateKeyInfo',
    'fips=yes,output=der,structure=SubjectPublicKeyInfo', 'fips=yes,output=pem,structure=SubjectPublicKeyInfo', 'fips=yes,output=der,structure=rsa',
    'fips=yes,output=pem,structure=rsa', 'fips=yes,output=der,structure=pkcs1', 'fips=yes,output=pem,structure=pkcs1',
  ]],
  ['{ 1.2.840.113549.1.3.1, DH, dhKeyAgreement }', [
    'fips=yes,output=text', 'fips=yes,output=der,structure=type-specific', 'fips=yes,output=pem,structure=type-specific',
    'fips=yes,output=der,structure=EncryptedPrivateKeyInfo', 'fips=yes,output=pem,structure=EncryptedPrivateKeyInfo',
    'fips=yes,output=der,structure=PrivateKeyInfo', 'fips=yes,output=pem,structure=PrivateKeyInfo',
    'fips=yes,output=der,structure=SubjectPublicKeyInfo', 'fips=yes,output=pem,structure=SubjectPublicKeyInfo', 'fips=yes,output=der,structure=dh',
    'fips=yes,output=pem,structure=dh', 'fips=yes,output=der,structure=pkcs3', 'fips=yes,output=pem,structure=pkcs3',
  ]],
  ['{ 1.2.840.10040.4.1, 1.2.840.10040.4.3, 1.3.14.3.2.12, 1.3.14.3.2.13, 1.3.14.3.2.27, DSA, DSA-old, DSA-SHA, DSA-SHA1, DSA-SHA1-old, dsaEncryption, dsaEncryption-old, dsaWithSHA, dsaWithSHA1, dsaWithSHA1-old }', [
    'fips=yes,output=text', 'fips=yes,output=der,structure=type-specific', 'fips=yes,output=pem,structure=type-specific', 'fips=yes,output=msblob',
    'fips=yes,output=pvk', 'fips=yes,output=der,structure=EncryptedPrivateKeyInfo', 'fips=yes,output=pem,structure=EncryptedPrivateKeyInfo',
    'fips=yes,output=der,structure=PrivateKeyInfo', 'fips=yes,output=pem,structure=PrivateKeyInfo',
    'fips=yes,output=der,structure=SubjectPublicKeyInfo', 'fips=yes,output=pem,structure=SubjectPublicKeyInfo', 'fips=yes,output=der,structure=dsa',
    'fips=yes,output=pem,structure=dsa',
  ]],
  ['{ 1.2.840.10045.2.1, EC, id-ecPublicKey }', [
    'fips=yes,output=text', 'fips=yes,output=der,structure=type-specific', 'fips=yes,output=pem,structure=type-specific', 'fips=yes,output=blob',
    'fips=yes,output=der,structure=EncryptedPrivateKeyInfo', 'fips=yes,output=pem,structure=EncryptedPrivateKeyInfo',
    'fips=yes,output=der,structure=PrivateKeyInfo', 'fips=yes,output=pem,structure=PrivateKeyInfo',
    'fips=yes,output=der,structure=SubjectPublicKeyInfo', 'fips=yes,output=pem,structure=SubjectPublicKeyInfo', 'fips=yes,output=der,structure=ec',
    'fips=yes,output=pem,structure=ec', 'fips=yes,output=der,structure=X9.62', 'fips=yes,output=pem,structure=X9.62',
  ]],
  ['{ 1.2.840.113549.1.1.10, RSA-PSS, RSASSA-PSS, rsassaPss }', [
    'fips=yes,output=text', 'fips=yes,output=der,structure=EncryptedPrivateKeyInfo', 'fips=yes,output=pem,structure=EncryptedPrivateKeyInfo',
    'fips=yes,output=der,structure=PrivateKeyInfo', 'fips=yes,output=pem,structure=PrivateKeyInfo',
    'fips=yes,output=der,structure=SubjectPublicKeyInfo', 'fips=yes,output=pem,structure=SubjectPublicKeyInfo', 'fips=yes,output=der,structure=pkcs1',
    'fips=yes,output=pem,structure=pkcs1',
  ]],
  ['{ 1.2.840.10046.2.1, dhpublicnumber, DHX, X9.42 DH }', [
    'fips=yes,output=text', 'fips=yes,output=der,structure=type-specific', 'fips=yes,output=pem,structure=type-specific',
    'fips=yes,output=der,structure=EncryptedPrivateKeyInfo', 'fips=yes,output=pem,structure=EncryptedPrivateKeyInfo',
    'fips=yes,output=der,structure=PrivateKeyInfo', 'fips=yes,output=pem,structure=PrivateKeyInfo',
    'fips=yes,output=der,structure=SubjectPublicKeyInfo', 'fips=yes,output=pem,structure=SubjectPublicKeyInfo', 'fips=yes,output=der,structure=dhx',
    'fips=yes,output=pem,structure=dhx', 'fips=yes,output=der,structure=X9.42', 'fips=yes,output=pem,structure=X9.42',
  ]],
  ['{ 1.3.101.110, X25519 }', [
    'fips=yes,output=text', 'fips=yes,output=der,structure=EncryptedPrivateKeyInfo', 'fips=yes,output=pem,structure=EncryptedPrivateKeyInfo',
    'fips=yes,output=der,structure=PrivateKeyInfo', 'fips=yes,output=pem,structure=PrivateKeyInfo',
    'fips=yes,output=der,structure=SubjectPublicKeyInfo', 'fips=yes,output=pem,structure=SubjectPublicKeyInfo',
  ]],
  ['{ 1.3.101.111, X448 }', [
    'fips=yes,output=text', 'fips=yes,output=der,structure=EncryptedPrivateKeyInfo', 'fips=yes,output=pem,structure=EncryptedPrivateKeyInfo',
    'fips=yes,output=der,structure=PrivateKeyInfo', 'fips=yes,output=pem,structure=PrivateKeyInfo',
    'fips=yes,output=der,structure=SubjectPublicKeyInfo', 'fips=yes,output=pem,structure=SubjectPublicKeyInfo',
  ]],
  ['{ 1.3.101.112, ED25519 }', [
    'fips=yes,output=text', 'fips=yes,output=der,structure=EncryptedPrivateKeyInfo', 'fips=yes,output=pem,structure=EncryptedPrivateKeyInfo',
    'fips=yes,output=der,structure=PrivateKeyInfo', 'fips=yes,output=pem,structure=PrivateKeyInfo',
    'fips=yes,output=der,structure=SubjectPublicKeyInfo', 'fips=yes,output=pem,structure=SubjectPublicKeyInfo',
  ]],
  ['{ 1.3.101.113, ED448 }', [
    'fips=yes,output=text', 'fips=yes,output=der,structure=EncryptedPrivateKeyInfo', 'fips=yes,output=pem,structure=EncryptedPrivateKeyInfo',
    'fips=yes,output=der,structure=PrivateKeyInfo', 'fips=yes,output=pem,structure=PrivateKeyInfo',
    'fips=yes,output=der,structure=SubjectPublicKeyInfo', 'fips=yes,output=pem,structure=SubjectPublicKeyInfo',
  ]],
  ['{ 1.2.156.10197.1.301, SM2 }', [
    'fips=no,output=text', 'fips=no,output=der,structure=type-specific', 'fips=no,output=pem,structure=type-specific', 'fips=no,output=blob',
    'fips=no,output=der,structure=EncryptedPrivateKeyInfo', 'fips=no,output=pem,structure=EncryptedPrivateKeyInfo',
    'fips=no,output=der,structure=PrivateKeyInfo', 'fips=no,output=pem,structure=PrivateKeyInfo', 'fips=no,output=der,structure=SubjectPublicKeyInfo',
    'fips=no,output=pem,structure=SubjectPublicKeyInfo',
  ]],
];

export const DECODERS: readonly (readonly [string, readonly string[]])[] = [
  ['{ 1.2.840.113549.1.1.1, 2.5.8.1.1, RSA, rsaEncryption }', [
    'fips=yes,input=der,structure=PrivateKeyInfo', 'fips=yes,input=der,structure=SubjectPublicKeyInfo', 'fips=yes,input=der,structure=type-specific',
    'fips=yes,input=der,structure=rsa', 'fips=yes,input=msblob', 'fips=yes,input=pvk',
  ]],
  ['{ 1.2.840.113549.1.3.1, DH, dhKeyAgreement }', [
    'fips=yes,input=der,structure=PrivateKeyInfo', 'fips=yes,input=der,structure=SubjectPublicKeyInfo', 'fips=yes,input=der,structure=type-specific',
    'fips=yes,input=der,structure=dh',
  ]],
  ['{ 1.2.840.10040.4.1, 1.2.840.10040.4.3, 1.3.14.3.2.12, 1.3.14.3.2.13, 1.3.14.3.2.27, DSA, DSA-old, DSA-SHA, DSA-SHA1, DSA-SHA1-old, dsaEncryption, dsaEncryption-old, dsaWithSHA, dsaWithSHA1, dsaWithSHA1-old }', [
    'fips=yes,input=der,structure=PrivateKeyInfo', 'fips=yes,input=der,structure=SubjectPublicKeyInfo', 'fips=yes,input=der,structure=type-specific',
    'fips=yes,input=der,structure=dsa', 'fips=yes,input=msblob', 'fips=yes,input=pvk',
  ]],
  ['{ 1.2.840.10045.2.1, EC, id-ecPublicKey }', [
    'fips=yes,input=der,structure=PrivateKeyInfo', 'fips=yes,input=der,structure=SubjectPublicKeyInfo', 'fips=yes,input=der,structure=type-specific',
    'fips=yes,input=der,structure=ec',
  ]],
  ['{ 1.2.840.113549.1.1.10, RSA-PSS, RSASSA-PSS, rsassaPss }', [
    'fips=yes,input=der,structure=PrivateKeyInfo', 'fips=yes,input=der,structure=SubjectPublicKeyInfo',
  ]],
  ['{ 1.2.840.10046.2.1, dhpublicnumber, DHX, X9.42 DH }', [
    'fips=yes,input=der,structure=PrivateKeyInfo', 'fips=yes,input=der,structure=SubjectPublicKeyInfo', 'fips=yes,input=der,structure=type-specific',
    'fips=yes,input=der,structure=dhx',
  ]],
  ['{ 1.3.101.110, X25519 }', [
    'fips=yes,input=der,structure=PrivateKeyInfo', 'fips=yes,input=der,structure=SubjectPublicKeyInfo',
  ]],
  ['{ 1.3.101.111, X448 }', [
    'fips=yes,input=der,structure=PrivateKeyInfo', 'fips=yes,input=der,structure=SubjectPublicKeyInfo',
  ]],
  ['{ 1.3.101.112, ED25519 }', [
    'fips=yes,input=der,structure=PrivateKeyInfo', 'fips=yes,input=der,structure=SubjectPublicKeyInfo',
  ]],
  ['{ 1.3.101.113, ED448 }', [
    'fips=yes,input=der,structure=PrivateKeyInfo', 'fips=yes,input=der,structure=SubjectPublicKeyInfo',
  ]],
  ['{ 1.2.156.10197.1.301, SM2 }', [
    'fips=no,input=der,structure=PrivateKeyInfo', 'fips=no,input=der,structure=SubjectPublicKeyInfo',
  ]],
  ['DER', [
    'fips=yes,input=der,structure=SubjectPublicKeyInfo', 'fips=yes,input=pem', 'fips=yes,input=der,structure=EncryptedPrivateKeyInfo',
  ]],
];
