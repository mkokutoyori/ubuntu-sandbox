/**
 * DBA_TYPES — every user-defined and system-supplied SQL object type.
 *
 * Native to every Oracle release; populated by `CREATE TYPE …`.
 */

import { md5Hex } from '@/crypto/hash';
import { typeSourceLines } from './dba_source';
import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const HASHCODE_BYTES = 17;
const HASHCODE_FORMAT = '61';

registerView({
  name: 'DBA_TYPE_VERSIONS',
  comment: 'Description of each type version in the database',
  query({ instance: { types } }) {
    return queryResult(
      [
        col.str('OWNER', 128), col.str('TYPE_NAME', 128), col.num('VERSION#'), col.str('TYPECODE', 128), col.str('STATUS', 7), col.num('LINE'), col.str('TEXT', 4000), col.raw('HASHCODE', HASHCODE_BYTES),
      ],
      types.getObjectTypes().filter(type => !type.predefined).flatMap(type => Array.from({ length: types.versionOf(type.owner, type.typeName) }, (_, index) => index + 1).flatMap((version) => {
        const lines = typeSourceLines(types, type.owner, type.typeName, version);
        const hashcode = `${HASHCODE_FORMAT}${md5Hex(lines.join('\n')).toUpperCase()}`;
        const status = type.incomplete && type.forward !== true ? 'INVALID' : 'VALID';
        return lines.map((text, line) => [type.owner, type.typeName, version, type.typeCode, status, line + 1, text, hashcode]);
      })),
    );
  },
});

registerView({
  name: 'DBA_TYPES',
  comment: 'Object types',
  query({ instance }) {
    return queryResult(
      [
        col.str('OWNER', 128),
        col.str('TYPE_NAME', 128),
        col.str('TYPE_OID', 32),
        col.str('TYPECODE', 30),
        col.num('ATTRIBUTES'),
        col.num('METHODS'),
        col.str('PREDEFINED', 3),
        col.str('INCOMPLETE', 3),
        col.str('FINAL', 3),
        col.str('INSTANTIABLE', 3),
        col.str('PERSISTABLE', 3),
        col.str('SUPERTYPE_OWNER', 128),
        col.str('SUPERTYPE_NAME', 128),
        col.num('LOCAL_ATTRIBUTES'),
        col.num('LOCAL_METHODS'),
        col.str('TYPEID', 32),
      ],
      instance.types.getObjectTypes().map(t => [
        t.owner, t.typeName, t.typeOid, t.typeCode,
        t.attributes.length, 0,
        t.predefined ? 'YES' : 'NO',
        t.incomplete ? 'YES' : 'NO',
        t.finalType ? 'YES' : 'NO',
        t.instantiable ? 'YES' : 'NO',
        'YES',
        t.supertypeOwner, t.supertypeName,
        t.attributes.length, 0,
        t.typeOid,
      ]),
    );
  },
});
