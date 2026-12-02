import json
import re
import struct
import sys


def packets(path):
    data = open(path, 'rb').read()
    little = data[:4] in (b'\xd4\xc3\xb2\xa1', b'\x4d\x3c\xb2\xa1')
    end = '<' if little else '>'
    snaplen = struct.unpack(end + 'I', data[16:20])[0]
    link = struct.unpack(end + 'I', data[20:24])[0]
    at = 24
    while at < len(data):
        _, _, captured, _ = struct.unpack(end + 'IIII', data[at:at + 16])
        at += 16
        yield link, data[at:at + min(captured, snaplen)]
        at += captured


def records(path):
    lines = open(path, encoding='utf-8', errors='replace').read().split('\n')
    starts = [i for i, line in enumerate(lines) if re.match(r'^\s+\d+\s+\d\d:\d\d:\d\d', line)]
    for index, start in enumerate(starts):
        stop = starts[index + 1] if index + 1 < len(starts) else len(lines)
        body = lines[start:stop]
        while body and body[-1] == '':
            body.pop()
        body[0] = re.sub(r'^\s+\d+\s+\d\d:\d\d:\d\d\.\d+ ', '', body[0])
        yield '\n'.join(body)


def address(raw):
    return ':'.join('%x' % struct.unpack('>H', raw[i:i + 2])[0] for i in range(0, 16, 2))


capture, output, label, protocol = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
result = []
for (link, packet), text in zip(packets(capture), records(output)):
    offset = {1: 14, 9: 4, 101: 0, 113: 16}.get(link, 14)
    if packet[offset] >> 4 != 6 or packet[offset + 6] != protocol:
        continue
    length = struct.unpack('>H', packet[offset + 4:offset + 6])[0]
    result.append({
        'capture': label, 'hex': packet[offset + 40:offset + 40 + length].hex(), 'length': length,
        'source': address(packet[offset + 8:offset + 24]), 'destination': address(packet[offset + 24:offset + 40]), 'text': text,
    })
json.dump(result, sys.stdout, indent=1)
