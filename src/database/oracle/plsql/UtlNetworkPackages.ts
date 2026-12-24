import type { CallArg, TypeRef } from './PlsqlAst';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import type { UtlNetworkEngine } from '../network/UtlNetworkEngine';
import { PackageArguments, answered, type PackageCallSite, type PackageOutcome } from './PackageArguments';
import { PlsqlException } from './PlsqlException';
import { PlsqlRecord, type PlsqlValue } from './PlsqlValue';

type Routine = (engine: UtlNetworkEngine, args: PackageArguments) => PlsqlValue;

const REQUEST = 'R';
const DATA = 'DATA';
const HANDLE = 'PRIVATE_HNDL';

const typed = (name: string, ...args: number[]): TypeRef => ({ name, args });

function record(typeName: string, fields: Readonly<Record<string, PlsqlValue>>): PlsqlRecord {
  const built = new PlsqlRecord(typeName);
  for (const [name, value] of Object.entries(fields)) {
    built.fields.set(name, { type: typeof value === 'number' ? typed('PLS_INTEGER') : typed('VARCHAR2', 32767), value, constant: false });
  }
  return built;
}

function handleIn(value: PlsqlValue): number | null {
  const handle = value instanceof PlsqlRecord ? value.fields.get(HANDLE)?.value ?? null : null;
  return handle === null ? null : Number(handle);
}

const HTTP: Readonly<Record<string, { readonly parameters: readonly string[]; readonly run: Routine }>> = {
  REQUEST: { parameters: ['URL', 'PROXY', 'WALLET_PATH', 'WALLET_PASSWORD'], run: (engine, args) => engine.request(args.text('URL')) },
  BEGIN_REQUEST: {
    parameters: ['URL', 'METHOD', 'HTTP_VERSION'],
    run: (engine, args) => {
      const { id, url, method, httpVersion } = engine.beginRequest(args.text('URL'), args.text('METHOD'), args.text('HTTP_VERSION'));
      return record('UTL_HTTP.REQ', { URL: url, METHOD: method, HTTP_VERSION: httpVersion, [HANDLE]: id });
    },
  },
  SET_HEADER: {
    parameters: [REQUEST, 'NAME', 'VALUE'],
    run: (engine, args) => { engine.setHeader(handleIn(args.value(REQUEST)), args.text('NAME') ?? '', args.text('VALUE') ?? ''); return null; },
  },
  GET_RESPONSE: {
    parameters: [REQUEST, 'RETURN_INFO_RESPONSE'],
    run: (engine, args) => {
      const { id, answer } = engine.getResponse(handleIn(args.value(REQUEST)));
      return record('UTL_HTTP.RESP', { STATUS_CODE: answer.statusCode, REASON_PHRASE: answer.reasonPhrase, HTTP_VERSION: answer.httpVersion, [HANDLE]: id });
    },
  },
  READ_LINE: {
    parameters: [REQUEST, DATA, 'REMOVE_CRLF'],
    run: (engine, args) => { args.assign(DATA, engine.readLine(handleIn(args.value(REQUEST)), args.flag('REMOVE_CRLF')) || null); return null; },
  },
  READ_TEXT: {
    parameters: [REQUEST, DATA, 'LEN'],
    run: (engine, args) => { args.assign(DATA, engine.readText(handleIn(args.value(REQUEST)), args.number('LEN'))); return null; },
  },
  END_REQUEST: { parameters: [REQUEST], run: (engine, args) => { engine.endRequest(handleIn(args.value(REQUEST))); return null; } },
  END_RESPONSE: { parameters: [REQUEST], run: (engine, args) => { engine.endResponse(handleIn(args.value(REQUEST))); return null; } },
};

const NAMES: typeof HTTP = {
  GET_HOST_ADDRESS: { parameters: ['HOST'], run: (engine, args) => engine.hostAddress(args.text('HOST')) },
  GET_HOST_NAME: { parameters: ['IP'], run: (engine, args) => engine.nameOfAddress(args.text('IP')) },
};

const PACKAGES: Readonly<Record<string, typeof HTTP>> = { UTL_HTTP: HTTP, UTL_INADDR: NAMES };

export function callNetworkPackage(engine: UtlNetworkEngine, qualifiedName: string, given: readonly CallArg[], site: PackageCallSite): PackageOutcome {
  const [, unit, member] = /^(?:SYS\.)?(UTL_HTTP|UTL_INADDR)\.(\w+)$/.exec(qualifiedName) ?? [];
  if (unit === undefined) return { handled: false };
  if (!engine.mayExecute(unit)) throw new PlsqlException('USER_DEFINED', 6550, oracleError(ORACLE_ERRORS.PLS_00201, unit));
  const routine = PACKAGES[unit][member];
  if (routine === undefined) throw new PlsqlException('USER_DEFINED', 6550, oracleError(ORACLE_ERRORS.PLS_00302, member));
  return answered(routine.run(engine, new PackageArguments(routine.parameters, given, site)));
}
