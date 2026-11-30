import json
import re
import struct
import sys


def packets(path):
    data = open(path, 'rb').read()
    little = data[:4] in (b'\xd4\xc3\xb2\xa1', b'\x4d\x3c\xb2\xa1')
    end = '<' if little else '>'
    snaplen = struct.unpack(end + 'I', data[16:20])[0]
    at = 24
    while at < len(data):
        _, _, captured, _ = struct.unpack(end + 'IIII', data[at:at + 16])
        at += 16
        yield data[at:at + min(captured, snaplen)]
        at += captured


def records(path):
    lines = open(path, encoding='utf-8', errors='replace').read().split('\n')
    starts = [i for i, line in enumerate(lines) if re.match(r'^\s+\d+\s+\d\d:\d\d:\d\d', line)]
    for index, start in enumerate(starts):
        stop = starts[index + 1] if index + 1 < len(starts) else len(lines)
        body = lines[start:stop]
        while body and body[-1] == '':
            body.pop()
        head = re.sub(r'^\s+\d+\s+\d\d:\d\d:\d\d\.\d+ ', '', body[0])
        found = re.search(r', length \d+: ', head)
        yield '\n'.join([head[found.end():]] + body[1:])


capture, output, label, ethertype = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4], 16)
result = []
for packet, text in zip(packets(capture), records(output)):
    if struct.unpack('>H', packet[12:14])[0] != ethertype:
        continue
    result.append({'capture': label, 'destination': packet[0:6].hex(), 'source': packet[6:12].hex(), 'hex': packet[14:].hex(), 'text': text})
json.dump(result, sys.stdout, indent=1)
