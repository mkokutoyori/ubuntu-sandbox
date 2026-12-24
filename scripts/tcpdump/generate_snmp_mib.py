import re
import sys

source = open(sys.argv[1], encoding='utf-8').read()
nodes = {}
for match in re.finditer(r'(_(\w+)_obj)\s*=\s*\{\s*"([^"]*)",\s*(\d+),\s*(\d+),\s*(NULL|&_\w+_obj),\s*(NULL|&_\w+_obj)\s*\}', source):
    name = match.group(2)
    child = None if match.group(6) == 'NULL' else match.group(6)[2:-4]
    sibling = None if match.group(7) == 'NULL' else match.group(7)[2:-4]
    nodes[name] = (match.group(3), int(match.group(4)), child, sibling)
root = re.search(r'\*mibroot\s*=\s*&_(\w+)_obj', source).group(1)
print('export interface MibNode {')
print('  readonly description: string;')
print('  readonly subidentifier: number;')
print('  readonly child: string | null;')
print('  readonly next: string | null;')
print('}')
print('')
print(f"export const MIB_ROOT = '{root}';")
print('')
print('export const MIB_NODES: Readonly<Record<string, MibNode>> = {')
for name, (description, subidentifier, child, sibling) in nodes.items():
    key = "'" + name + "'"
    child_text = 'null' if child is None else "'" + child + "'"
    sibling_text = 'null' if sibling is None else "'" + sibling + "'"
    print(f"  {key}: {{ description: '{description}', subidentifier: {subidentifier}, child: {child_text}, next: {sibling_text} }},")
print('};')
