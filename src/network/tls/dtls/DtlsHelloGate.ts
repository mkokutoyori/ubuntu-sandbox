import { bytesToHex, hexToBytes, utf8ToBytes, concatBytes } from '@/crypto/encoding';
import { SHA256 } from '@/crypto/hash';
import { hmac } from '@/crypto/mac';
import { randomHex } from '../legacy/LegacyHandshake';
import { TlsDecodeError } from '../wire/TlsBytes';
import { decodeDtlsRecords, DTLS_1_0, encodeDtlsRecord } from './DtlsRecords';
import { decodeDtlsHandshake, encodeDtlsHandshake, HANDSHAKE_TYPE, HELLO_VERIFY_REQUEST, helloVerifyBody, offersDtls12, readClientHello, type DtlsClientHello } from './DtlsHandshakeMessages';

export type HelloVerdict = { readonly kind: 'proven'; readonly hello: DtlsClientHello } | { readonly kind: 'challenge'; readonly datagram: Uint8Array };

export class DtlsHelloGate {
  private readonly secret = hexToBytes(randomHex(32));

  judge(datagram: Uint8Array, peer: string): HelloVerdict | null {
    const [record] = decodeDtlsRecords(datagram);
    if (record === undefined || record.contentType !== 'handshake' || record.epoch !== 0) return null;
    try {
      const [message] = decodeDtlsHandshake(record.fragment);
      if (message?.type !== HANDSHAKE_TYPE.clientHello) return null;
      const hello = readClientHello(message.body);
      if (!offersDtls12(hello)) return null;
      const cookie = bytesToHex(hmac(SHA256, this.secret, concatBytes([utf8ToBytes(peer), hexToBytes(hello.random)]))).slice(0, 40);
      if (hello.cookie === cookie) return { kind: 'proven', hello };
      const challenge = encodeDtlsHandshake({ type: HELLO_VERIFY_REQUEST, sequence: 0, body: helloVerifyBody(cookie) });
      return { kind: 'challenge', datagram: encodeDtlsRecord({ contentType: 'handshake', version: DTLS_1_0, epoch: 0, sequence: record.sequence, fragment: challenge }) };
    } catch (failure) {
      if (!(failure instanceof TlsDecodeError)) throw failure;
      return null;
    }
  }
}
