import type { LinuxServer } from '@/network/devices/LinuxServer';

const configuration = (directory: string): string => `[ca]
default_ca=d
[d]
dir=${directory}
database=$dir/index.txt
new_certs_dir=$dir/newcerts
serial=$dir/serial
crlnumber=$dir/crlnumber
default_md=sha256
policy=p
default_days=30
default_crl_days=30
[p]
commonName=supplied
organizationName=optional
countryName=optional`;

export async function prepareAuthority(server: LinuxServer, directory: string): Promise<void> {
  await server.executeCommand(`mkdir -p ${directory}/newcerts`);
  await server.executeCommand(`sh -c 'echo 1000 > ${directory}/serial; echo 1000 > ${directory}/crlnumber; : > ${directory}/index.txt'`);
  await server.executeCommand(`cat > ca.cnf <<'EOF'\n${configuration(directory)}\nEOF`);
}

const CA_DIRECTORY = '/etc/ssl/CA';

const PERMISSIVE_CONFIGURATION = [
  '[ca]', 'default_ca=lab', '[lab]', `database=${CA_DIRECTORY}/index.txt`, `serial=${CA_DIRECTORY}/serial`, `new_certs_dir=${CA_DIRECTORY}/newcerts`,
  'default_md=default', 'default_days=365', 'default_crl_days=30', 'unique_subject=no', 'copy_extensions=copy', 'policy=anything',
  '[anything]', 'countryName=optional', 'stateOrProvinceName=optional', 'localityName=optional', 'organizationName=optional',
  'organizationalUnitName=optional', 'commonName=optional', 'emailAddress=optional',
];

export const CA_SETUP = `[ -f ${CA_DIRECTORY}/ca.cnf ] || { mkdir -p ${CA_DIRECTORY}/newcerts; touch ${CA_DIRECTORY}/index.txt; `
  + `echo 1000 > ${CA_DIRECTORY}/serial; printf '%s\\n' ${PERMISSIVE_CONFIGURATION.map((line) => `'${line}'`).join(' ')} > ${CA_DIRECTORY}/ca.cnf; }`;

export const CA_PROGRAM = `openssl ca -config ${CA_DIRECTORY}/ca.cnf`;

export const CA_COMMAND = `${CA_SETUP}; ${CA_PROGRAM}`;
