import json
import re
import struct
import sys


def ethernet(link, packet, end):
    if link == 113:
        return bytes(6) + packet[6:12] + packet[14:16] + packet[16:]
    if link in (228, 229):
        return bytes(12) + (b'\x08\x00' if link == 228 else b'\x86\xdd') + packet
    if link == 0:
        kind = b'\x08\x00' if packet[:4] in (b'\x02\x00\x00\x00', b'\x00\x00\x00\x02') else b'\x86\xdd'
        return bytes(12) + kind + packet[4:]
    return packet


def pcapng_packets(data):
    at = 0
    link = 1
    while at + 12 <= len(data):
        kind, size = struct.unpack('<II', data[at:at + 8])
        body = data[at + 8:at + size - 4]
        if kind == 1:
            link = struct.unpack('<H', body[:2])[0]
        elif kind == 6:
            captured, original = struct.unpack('<II', body[12:20])
            packet = body[20:20 + captured]
            converted = ethernet(link, packet, '<')
            yield converted, original + len(converted) - len(packet)
        at += size


def packets(path):
    data = open(path, 'rb').read()
    if data[:4] == b'\x0a\x0d\x0d\x0a':
        yield from pcapng_packets(data)
        return
    end = '<' if data[:4] in (b'\xd4\xc3\xb2\xa1', b'\x4d\x3c\xb2\xa1') else '>'
    snaplen = struct.unpack(end + 'I', data[16:20])[0]
    link = struct.unpack(end + 'I', data[20:24])[0] & 0x0fffffff
    at = 24
    while at < len(data):
        _, _, captured, original = struct.unpack(end + 'IIII', data[at:at + 16])
        at += 16
        packet = data[at:at + min(captured, snaplen)]
        converted = ethernet(link, packet, end)
        yield converted, original + len(converted) - len(packet)
        at += captured


def records(path):
    lines = open(path, encoding='utf-8', errors='replace').read().split('\n')
    starts = [i for i, line in enumerate(lines) if re.match(r'^\s+\d+\s+(\d\d:\d\d:\d\d|\[Error converting time\]|\[Invalid header: len==0\])', line)]
    for index, start in enumerate(starts):
        stop = starts[index + 1] if index + 1 < len(starts) else len(lines)
        body = lines[start:stop]
        if index + 1 == len(starts) and body and body[-1] == '':
            body.pop()
        body[0] = re.sub(r'^\s+\d+\s+(\d\d:\d\d:\d\d\.\d+ |\[Error converting time\] )', '', body[0])
        body[0] = re.sub(r'^\s+\d+\s+(?=\[Invalid header)', '', body[0])
        yield '\n'.join(body)


capture, label = sys.argv[1], sys.argv[2]
outputs = {name: list(records(path)) for name, path in (arg.split('=', 1) for arg in sys.argv[3:])}
result = []
for index, (packet, wire) in enumerate(packets(capture)):
    entry = {'capture': label, 'hex': packet.hex(), 'texts': {name: texts[index] for name, texts in outputs.items()}}
    if wire != len(packet):
        entry['wireLength'] = wire
    result.append(entry)
json.dump(result, sys.stdout, indent=1)
