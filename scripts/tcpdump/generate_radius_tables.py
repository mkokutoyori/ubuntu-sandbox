import re
import sys

source = open(sys.argv[1], encoding='utf-8').read()
smi_source = open(sys.argv[2], encoding='utf-8').read()
smi_defines = dict(re.findall(r'#define\s+(SMI_\w+)\s+(\d+)', open(sys.argv[3], encoding='utf-8').read()))


def string_arrays(text):
    arrays = {}
    for match in re.finditer(r'static const char \*(\w+)\[\]\s*=\s*\{(.*?)\};', text, re.S):
        body = re.sub(r'/\*.*?\*/', '', match.group(2), flags=re.S)
        items = []
        for item in re.finditer(r'NULL|"((?:[^"\\]|\\.)*)"', body):
            items.append(None if item.group(0) == 'NULL' else item.group(1))
        arrays[match.group(1)] = items
    return arrays


def token_table(text, name):
    match = re.search(r'const struct tok ' + name + r'\[\]\s*=\s*\{(.*?)\};', text, re.S)
    defines = dict((k, v) for k, v in re.findall(r'#define\s+(\w+)\s+(\S+)', text))
    rows = []
    for key, label in re.findall(r'\{\s*([\w]+)\s*,\s*"((?:[^"\\]|\\.)*)"\s*\}', match.group(1)):
        value = defines.get(key, key)
        rows.append((int(value, 0), label))
    return rows


def attribute_rows(text):
    match = re.search(r'attr_type\[\]\s*=\s*\{(.*?)\n  \};', text, re.S)
    rows = []
    for line in match.group(1).split('\n'):
        row = re.match(r'\s*\{\s*(NULL|"[^"]*")\s*,\s*(\w+)\s*,\s*([^,]+),\s*(\d+)\s*,\s*(\w+)\s*\}', line)
        if row:
            rows.append(row.groups())
    return rows


arrays = string_arrays(source)
out = []
out.append('export const SUBTYPE_TABLES: Readonly<Record<string, ReadonlyArray<string | null>>> = {')
for name, items in arrays.items():
    rendered = ', '.join('null' if item is None else "'" + item.replace("'", "\\'") + "'" for item in items)
    out.append(f'  {name}: [{rendered}],')
out.append('};')
out.append('')
out.append('export interface RadiusAttributeRow {')
out.append('  readonly name: string | null;')
out.append('  readonly table: string | null;')
out.append('  readonly size: number;')
out.append('  readonly first: number;')
out.append('  readonly printer: string | null;')
out.append('}')
out.append('')
out.append('export const RADIUS_ATTRIBUTES: readonly RadiusAttributeRow[] = [')
for name, table, size, first, printer in attribute_rows(source):
    table = None if table == 'NULL' else table
    if table is None:
        count = 0
    else:
        minus = re.search(r'TAM_SIZE\(' + table + r'\)\s*-\s*1', size) is not None
        count = len(arrays[table]) - (1 if minus else 0)
    rendered_name = 'null' if name == 'NULL' else name.replace('"', "'")
    rendered_table = 'null' if table is None else f"'{table}'"
    rendered_printer = 'null' if printer == 'NULL' else f"'{printer}'"
    out.append(f'  {{ name: {rendered_name}, table: {rendered_table}, size: {count}, first: {first}, printer: {rendered_printer} }},')
out.append('];')
out.append('')
for table in ['radius_command_values', 'rfc4675_tagged', 'errorcausetype', 'operator_name_vector', 'location_information_code_vector', 'location_information_entity_vector', 'blpr_bm']:
    rows = token_table(source, table)
    constant = table.upper()
    out.append(f'export const {constant}: Readonly<Record<number, string>> = {{')
    for value, label in rows:
        out.append(f"  {value}: '{label}',")
    out.append('};')
    out.append('')
smi = re.search(r'smi_values\[\]\s*=\s*\{(.*?)\};', smi_source, re.S)
out.append('export const SMI_VENDORS: Readonly<Record<number, string>> = {')
for key, label in re.findall(r'\{\s*(\w+)\s*,\s*"((?:[^"\\]|\\.)*)"\s*\}', smi.group(1)):
    out.append(f"  {smi_defines[key]}: '{label}',")
out.append('};')
print('\n'.join(out))
