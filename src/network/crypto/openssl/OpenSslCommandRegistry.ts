import { PKCS8_TABLE, runPkcs8 } from './OpenSslPkcs8';
import { runDsa, runDsaparam, runGendsa } from './OpenSslDsa';
import { ASN1PARSE_OPTIONS, CRL2PKCS7_OPTIONS, CRL_OPTIONS, NSEQ_OPTIONS, PKCS12_OPTIONS, PKCS7_OPTIONS, STOREUTL_OPTIONS } from './ContainerOptionTables';
import { OCSP_OPTIONS } from './OcspOptionTable';
import { runAsn1Parse } from './OpenSslAsn1Parse';
import { CA_OPTIONS, runCa } from './OpenSslCa';
import { runCiphers } from './OpenSslCipherSuites';
import { runCrl } from './OpenSslCrl';
import { digestTable, RAND_TABLE, runDgst, runRand } from './OpenSslDgst';
import { ENC_OPTIONS, runEnc } from './OpenSslEnc';
import { runEngine } from './OpenSslEngineCommand';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { runErrstr, runInfo, runVersion } from './OpenSslInformation';
import { runKdf } from './OpenSslKdf';
import {
  EC_TABLE, ECPARAM_TABLE, GENPKEY_TABLE, GENRSA_TABLE, PKEY_TABLE, RSA_TABLE, runEc, runEcparam, runGenpkey, runGenRsa, runPkey, runRsa,
} from './OpenSslKeyCommands';
import { runList } from './OpenSslList';
import { CMS_OPTIONS, SMIME_OPTIONS, TS_OPTIONS } from './MessageOptionTables';
import { runMac } from './OpenSslMac';
import { runSrp } from './OpenSslSrp';
import { runOcsp } from './OpenSslOcsp';
import type { OptionTable } from './OpenSslOptions';
import { runDhparam, runPkeyparam } from './OpenSslParameters';
import { runPasswd } from './OpenSslPasswd';
import { runPkcs12 } from './OpenSslPkcs12';
import { runCrl2Pkcs7, runNseq, runPkcs7 } from './OpenSslPkcs7';
import { PKEYUTL_TABLE, RSAUTL_TABLE, runPkeyutl, runRsautl } from './OpenSslPkeyutl';
import { runPrime } from './OpenSslPrime';
import { runRehash } from './OpenSslRehash';
import { REQ_TABLE, runReq } from './OpenSslReq';
import { runSessId } from './OpenSslSessionFile';
import { runCms } from './OpenSslCms';
import { runSmime } from './OpenSslSmime';
import { runSpkac } from './OpenSslSpkac';
import { runStoreUtility } from './OpenSslStoreUtility';
import { runTs } from './OpenSslTs';
import { runSClient, type TlsToolOptions } from './OpenSslSClient';
import { runSServer } from './OpenSslSServer';
import { S_CLIENT_TABLE, S_SERVER_TABLE } from './TlsOptionTables';
import { runVerify, VERIFY_TABLE } from './OpenSslVerify';
import { runX509, X509_TABLE } from './OpenSslX509';
import {
  CIPHERS_OPTIONS, DHPARAM_OPTIONS, DSA_OPTIONS, DSAPARAM_OPTIONS, ENGINE_OPTIONS, GENDSA_OPTIONS, ERRSTR_OPTIONS, INFO_OPTIONS, KDF_OPTIONS, LIST_OPTIONS, MAC_OPTIONS, PASSWD_OPTIONS, PKEYPARAM_OPTIONS,
  PRIME_OPTIONS, REHASH_OPTIONS, SESS_ID_OPTIONS, SPKAC_OPTIONS, SRP_OPTIONS, VERSION_OPTIONS,
} from './UtilityOptionTables';
import { ownEntry } from './ownEntry';

export interface OpenSslCommand {
  readonly table: OptionTable | null;
  run(host: OpenSslHost, argv: readonly string[], options: TlsToolOptions): OpenSslResult;
}

const COMMANDS: Readonly<Record<string, OpenSslCommand>> = {
  asn1parse: { table: ASN1PARSE_OPTIONS, run: runAsn1Parse },
  base64: { table: ENC_OPTIONS, run: (host, argv) => runEnc(host, argv, 'base64') },
  ca: { table: CA_OPTIONS, run: runCa },
  ciphers: { table: CIPHERS_OPTIONS, run: runCiphers },
  cms: { table: CMS_OPTIONS, run: runCms },
  crl: { table: CRL_OPTIONS, run: runCrl },
  crl2pkcs7: { table: CRL2PKCS7_OPTIONS, run: runCrl2Pkcs7 },
  dgst: { table: digestTable('dgst'), run: (host, argv) => runDgst(host, argv) },
  dhparam: { table: DHPARAM_OPTIONS, run: runDhparam },
  dsa: { table: DSA_OPTIONS, run: runDsa },
  dsaparam: { table: DSAPARAM_OPTIONS, run: runDsaparam },
  ec: { table: EC_TABLE, run: runEc },
  ecparam: { table: ECPARAM_TABLE, run: runEcparam },
  enc: { table: ENC_OPTIONS, run: (host, argv) => runEnc(host, argv) },
  engine: { table: ENGINE_OPTIONS, run: runEngine },
  errstr: { table: ERRSTR_OPTIONS, run: (_host, argv) => runErrstr(argv) },
  gendsa: { table: GENDSA_OPTIONS, run: runGendsa },
  genpkey: { table: GENPKEY_TABLE, run: runGenpkey },
  genrsa: { table: GENRSA_TABLE, run: runGenRsa },
  info: { table: INFO_OPTIONS, run: runInfo },
  kdf: { table: KDF_OPTIONS, run: runKdf },
  list: { table: LIST_OPTIONS, run: (_host, argv) => runList(argv, optionTableOf) },
  mac: { table: MAC_OPTIONS, run: runMac },
  nseq: { table: NSEQ_OPTIONS, run: runNseq },
  ocsp: { table: OCSP_OPTIONS, run: runOcsp },
  passwd: { table: PASSWD_OPTIONS, run: runPasswd },
  pkcs12: { table: PKCS12_OPTIONS, run: runPkcs12 },
  pkcs7: { table: PKCS7_OPTIONS, run: runPkcs7 },
  pkcs8: { table: PKCS8_TABLE, run: runPkcs8 },
  pkey: { table: PKEY_TABLE, run: runPkey },
  pkeyparam: { table: PKEYPARAM_OPTIONS, run: runPkeyparam },
  pkeyutl: { table: PKEYUTL_TABLE, run: runPkeyutl },
  prime: { table: PRIME_OPTIONS, run: runPrime },
  rand: { table: RAND_TABLE, run: runRand },
  rehash: { table: REHASH_OPTIONS, run: runRehash },
  req: { table: REQ_TABLE, run: runReq },
  rsa: { table: RSA_TABLE, run: runRsa },
  rsautl: { table: RSAUTL_TABLE, run: runRsautl },
  s_client: { table: S_CLIENT_TABLE, run: (host, argv, options) => runSClient(host, argv, options.interactive === true) },
  s_server: { table: S_SERVER_TABLE, run: runSServer },
  sess_id: { table: SESS_ID_OPTIONS, run: runSessId },
  smime: { table: SMIME_OPTIONS, run: runSmime },
  srp: { table: SRP_OPTIONS, run: runSrp },
  spkac: { table: SPKAC_OPTIONS, run: runSpkac },
  storeutl: { table: STOREUTL_OPTIONS, run: runStoreUtility },
  ts: { table: TS_OPTIONS, run: runTs },
  verify: { table: VERIFY_TABLE, run: runVerify },
  version: { table: VERSION_OPTIONS, run: runVersion },
  x509: { table: X509_TABLE, run: runX509 },
};

export function openSslCommandNamed(name: string): OpenSslCommand | undefined {
  return ownEntry(COMMANDS, name);
}

function optionTableOf(name: string): OptionTable | null | undefined {
  return openSslCommandNamed(name)?.table;
}
