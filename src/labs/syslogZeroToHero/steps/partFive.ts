import type { TutorialStep } from '@/labs/tutorial/engine';
import { BRULERIE } from '../plan';
import { administrator, dotted, linux, powershell } from './builders';

const { offices: o } = BRULERIE;
const ISO_STAMP = '\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d[.\\d]*\\+00:00';
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const CONFIG_VALID = /^rsyslogd: End of config validation run\. Bye\.$/m;
const CHECK_AND_RESTART = 'rsyslogd -N1\nsystemctl restart rsyslog';
const VISIT = (path: string): string => `curl -s -o /dev/null http://srv-web${path}`;
const HOURS_WITH_BARS = [
  "zgrep -h '^20' */messages.log* | cut -c1-13 | sort | uniq -c | tail -n 12 |",
  '  awk \'{ printf "%s h %4d ", $2, $1; for (i = 0; i < $1 / 5; i++) printf "#"; print "" }\'',
].join('\n');
const BUSIEST_HOUR = [
  "pointe=$(zgrep -h '^20' */messages.log* | cut -c1-13 | sort | uniq -c | sort -rn | awk 'NR == 1 { print $2 }')",
  'echo $pointe',
  "zgrep -h \"^$pointe\" */messages.log* | awk '{ print $4 }' | sort | uniq -c | sort -rn | head -n 5",
].join('\n');
const SHARE_OF_ANSWERS = [
  "grep -v repeated /var/log/boutique.log |",
  "  awk '{ n[$9]++ } END { for (code in n) printf \"%s : %d visites, %d %%\\n\", code, n[code], 100 * n[code] / NR }'",
].join('\n');
const JSON_COPY = [
  "sed -i '/call securite/a\\    action(type=\"omfile\" template=\"EnJson\" file=\"/var/log/journal.json\"\\n           fileCreateMode=\"0640\" fileGroup=\"adm\")' /etc/rsyslog.d/25-machines.conf",
  CHECK_AND_RESTART,
].join('\n');

export const PART_FIVE_STEPS: readonly TutorialStep[] = [
  linux('ch23-cherche', 'SRV-LOGS', "cd /var/log/machines\ngrep -r 'Commande 120' .", [/^$/m], { advanceMs: 10 * HOUR_MS, forbids: [/payee/] }),
  linux('ch23-zcherche', 'SRV-LOGS', "zgrep 'Commande 120' */messages.log*", [/^srv-web\/messages\.log-\d{8}\.gz:.*brulerie: Commande 1206 payee$/m], { forbids: [/1205/] }),
  linux('ch23-temoin', 'SRV-WEB', "zgrep -h 'Commande 120' /var/log/syslog*", [/Commande 1205 payee$[\s\S]*Commande 1206 payee$/m]),
  linux('ch23-matinee', 'SRV-WEB', 'for n in 1207 1208 1209; do logger -t brulerie "Commande $n payee"; done', [/^$/m]),
  linux('ch23-panne', 'SRV-WEB', [
    'logger -p user.warning -t brulerie "La banque met 30 secondes a repondre"',
    'logger -p user.err -t brulerie "Commande 1210 refusee: la banque ne repond pas"',
    'logger -t brulerie "Commande 1211 payee"',
  ].join('\n'), [/^$/m], { advanceMs: 40 * MINUTE_MS }),
  linux('ch23-date', 'SRV-LOGS', "date +%FT%R\ndate -d '10 minutes ago' +%FT%R", [/^\d{4}-\d\d-\d\dT\d\d:\d\d\n\d{4}-\d\d-\d\dT\d\d:\d\d$/m], { advanceMs: 4 * MINUTE_MS }),
  linux('ch23-moment', 'SRV-LOGS', "debut=$(date -d '10 minutes ago' +%FT%R)\nawk -v debut=$debut '$1 >= debut' */messages.log | sort", [
    new RegExp(`^${ISO_STAMP} srv-web warning brulerie: La banque met 30 secondes a repondre$`, 'm'), /Commande 1210 refusee/,
  ], { forbids: [/Commande 1209/] }),
  linux('ch23-autour', 'SRV-LOGS', "grep -B 1 -A 1 refusee srv-web/messages.log", [
    /30 secondes a repondre$[\s\S]*1210 refusee: la banque ne repond pas$[\s\S]*Commande 1211 payee$/m,
  ]),
  linux('ch23-colonnes', 'SRV-LOGS', "zcat -f */messages.log* | awk '{ n[$3]++ } END { for (g in n) print n[g], g }' | sort -rn", [/^\d+ info$/m, /^\d+ \d\d:\d\d:\d\d$/m], { capture: { ODDHOUR: /^\d+ (\d\d:\d\d:\d\d)$/m } }),
  linux('ch23-gravites', 'SRV-LOGS', "zgrep -h '^20' */messages.log* | awk '{ n[$3]++ } END { for (g in n) print n[g], g }' | sort -rn", [/^\d+ info$/m, /^\d+ err$/m], { forbids: [/^\d+ \d\d:/m] }),
  linux('ch23-heures', 'SRV-LOGS', HOURS_WITH_BARS, [/^\d{4}-\d\d-\d\dT\d\d h +\d+ #+$/m]),
  linux('ch23-pointe', 'SRV-LOGS', BUSIEST_HOUR, [/^\d{4}-\d\d-\d\dT\d\d\n +\d+ \S+$/m]),
  linux('ch23-visiteurs', 'PC-ADMIN', ['/', '/prix.html', '/prix.html', '/moulin.html', '/', '/prix.html', '/'].map(VISIT).join('\n'), [/^$/m]),
  powershell('ch23-comptable', 'PC-COMPTA', '1..4 | ForEach-Object { Invoke-WebRequest http://srv-web/ | Out-Null }', [/^$/m]),
  linux('ch23-visites', 'SRV-LOGS', "awk '{ print $1 }' /var/log/boutique.log | sort | uniq -c | sort -rn", [
    new RegExp(`^ +7 ${dotted(o.admin)}$`, 'm'), new RegExp(`^ +1 ${dotted(o.compta)}$`, 'm'),
  ], { advanceMs: 5_000 }),
  linux('ch23-sans-resume', 'SRV-WEB', `grep Repeated /etc/rsyslog.conf\nsed -i 's/^$RepeatedMsgReduction on/$RepeatedMsgReduction off/' /etc/rsyslog.conf\n${CHECK_AND_RESTART}`, [
    /^\$RepeatedMsgReduction on$/m, CONFIG_VALID,
  ]),
  linux('ch23-resume', 'SRV-LOGS', 'tail -n 1 /var/log/boutique.log', [new RegExp(`^message repeated 3 times: \\[ ?${dotted(o.compta)} `, 'm')], { advanceMs: 5_000 }),
  powershell('ch23-comptable-bis', 'PC-COMPTA', '1..4 | ForEach-Object { Invoke-WebRequest http://srv-web/ | Out-Null }', [/^$/m], { advanceMs: 5_000 }),
  linux('ch23-visites-bis', 'SRV-LOGS', "tail -n 4 /var/log/boutique.log | awk '{ print $1 }' | uniq -c", [new RegExp(`^ +4 ${dotted(o.compta)}$`, 'm')], { advanceMs: 5_000 }),
  linux('ch23-perdues', 'SRV-LOGS', "awk '$9 == 404 { print $7 }' /var/log/boutique.log | sort | uniq -c | sort -rn", [/^ +3 \/prix\.html$/m, /^ +1 \/moulin\.html$/m]),
  linux('ch23-parts', 'SRV-LOGS', SHARE_OF_ANSWERS, [/^200 : \d+ visites, \d+ %$/m, /^404 : 4 visites, \d+ %$/m]),
  linux('ch23-json', 'SRV-LOGS', JSON_COPY, [CONFIG_VALID], { forbids: [/error/] }),
  linux('ch23-json-rotation', 'SRV-LOGS', "sed -i 's#^/var/log/cisco.log#&\\n/var/log/journal.json#' /etc/logrotate.d/sujets\ncat /etc/logrotate.d/sujets", [/^\/var\/log\/journal\.json/m]),
  linux('ch23-json-web', 'SRV-WEB', 'logger -p user.crit -t brulerie "Fumee dans l\'atelier"\nlogger -t brulerie "Commande 1212 payee"', [/^$/m], { advanceMs: 30_000 }),
  linux('ch23-json-admin', 'PC-ADMIN', `logger -p user.err -t brulerie "L'imprimante n'a plus d'encre"\n${VISIT('/')}\n${VISIT('/prix.html')}`, [/^$/m], { advanceMs: MINUTE_MS }),
  linux('ch23-json-envoi', 'SRV-LOGS', 'head -n 2 /var/log/journal.json\nsshpass -p admin scp -o StrictHostKeyChecking=no /var/log/journal.json Administrator@srv-fichiers:', [
    /^\{"heure":".*", "machine":"[\w-]+", "gravite":"\w+", /m, /^journal\.json +100%/m,
  ], { advanceMs: 5_000 }),
  administrator('ch23-ps-lire', 'SRV-FICHIERS', '$journal = Get-Content journal.json | ConvertFrom-Json\n$journal.Count\n$journal[0]', [/^\d+$/m, /^heure +: /m, /^machine +: /m]),
  administrator('ch23-ps-compter', 'SRV-FICHIERS', '$journal | Group-Object gravite -NoElement | Sort-Object Count -Descending\n$journal | Group-Object machine, programme -NoElement', [/^ +1 crit$/m, /^ +\d+ srv-web, brulerie$/m]),
  administrator('ch23-ps-filtrer', 'SRV-FICHIERS', "$journal | Where-Object { $_.gravite -in 'err', 'crit' -and $_.programme -eq 'brulerie' } | Format-Table heure, machine, message", [/srv-web +Fumee dans l'atelier/, /pc-admin +L'imprimante n'a plus d'encre/]),
  administrator('ch23-ps-csv', 'SRV-FICHIERS', '$journal | Export-Csv journal.csv\nGet-Content journal.csv -TotalCount 2', [/^"heure","machine","gravite","programme","message"$/m]),
];
