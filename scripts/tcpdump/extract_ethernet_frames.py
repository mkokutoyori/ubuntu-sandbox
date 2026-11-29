import json
import re
import struct
import sys


def packets(path):
    data = open(path, 'rb').read()
    end = '<' if data[:4] == b'\xd4\xc3\xb2\xa1' else '>'
    snaplen = struct.unpack(end + 'I', data[16:20])[0]
    link = struct.unpack(end + 'I', data[20:24])[0]
    at = 24
    while at < len(data):
        _, _, captured, _ = struct.unpack(end + 'IIII', data[at:at + 16])
        at += 16
        packet = data[at:at + min(captured, snaplen)]
        if link == 113:
            packet = bytes(6) + packet[6:12] + packet[14:16] + packet[16:]
        yield packet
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


capture, label = sys.argv[1], sys.argv[2]
outputs = {name: list(records(path)) for name, path in (arg.split('=', 1) for arg in sys.argv[3:])}
result = []
for index, packet in enumerate(packets(capture)):
    result.append({'capture': label, 'hex': packet.hex(), 'texts': {name: texts[index] for name, texts in outputs.items()}})
json.dump(result, sys.stdout, indent=1)
