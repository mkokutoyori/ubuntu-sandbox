## Regarder dans les paquets : filtrage web et filtrage de fichiers

Jusqu'à présent, notre pare-feu décide d'après les enveloppes extérieures du courrier : qui parle, à qui, sur quel port. Mais souvenez-vous du chapitre 1 : le web passe par le port 443 (ou 80), et **tout** peut passer par le port 443. Pour aller plus loin, il faut ouvrir l'enveloppe et lire la lettre. C'est le travail des **profils de sécurité**.

### Le principe : un profil attaché à une politique

La logique est toujours la même, quel que soit le type d'inspection :

1. on crée un **profil** qui décrit *ce que l'on cherche* (une liste d'URL interdites, des types de fichiers, des signatures de virus…) ;
2. on **attache** ce profil à une politique de sécurité ;
3. les paquets autorisés par la politique sont alors **analysés** avant d'être transmis.

Autrement dit, la politique décide si la conversation a le droit d'exister ; le profil décide si ce qu'elle contient a le droit de passer. Une politique sans profil ne regarde pas le contenu.

### Deux modes d'inspection : flow et proxy

FortiOS sait analyser le contenu de deux manières :

| Mode | Principe | Atouts | Limites |
|------|----------|--------|---------|
| **flow** (par flux) | analyse les paquets **au fil de l'eau**, sans les stocker | rapide, peu de mémoire | moins de fonctions, décision en cours de transfert |
| **proxy** | le FortiGate **reçoit** toute la conversation, la reconstitue, l'analyse, puis la transmet | analyse complète, fonctions avancées | plus lent, plus gourmand |

Dans ce cours, nous utilisons le mode **flow** (`set inspection-mode flow`), qui suffit pour l'essentiel.

### Filtrer des sites web

Le **filtrage web** (*web filter*) bloque des sites selon leur adresse (URL) ou leur catégorie. Nous commençons par l'approche la plus simple et la plus sûre : une **liste d'URL** que nous maîtrisons nous-mêmes.

```fortios
FGT-01 # config webfilter urlfilter
FGT-01 (urlfilter) # edit 1
new entry '1' added
FGT-01 (1) # set name "Sites-interdits"
FGT-01 (1) # config entries
FGT-01 (entries) # edit 1
new entry '1' added
FGT-01 (1) # set url "example.com"
FGT-01 (1) # set type simple
FGT-01 (1) # set action block
FGT-01 (1) # next
FGT-01 (entries) # edit 2
new entry '2' added
FGT-01 (2) # set url "*.example.org"
FGT-01 (2) # set type wildcard
FGT-01 (2) # set action block
FGT-01 (2) # next
FGT-01 (entries) # end
FGT-01 (1) # next
FGT-01 (urlfilter) # end
FGT-01 # show webfilter urlfilter
config webfilter urlfilter
    edit 1
        set name "Sites-interdits"
        config entries
            edit 1
                set url "example.com"
                set action block
            next
            edit 2
                set url "*.example.org"
                set type wildcard
                set action block
            next
        end
    next
end
```

Deux types d'entrées : `simple` (le nom exact) et `wildcard` (avec un joker, ici n'importe quel sous-domaine de `example.org`). L'`action` est `block`, mais on pourrait aussi choisir `allow` (laisser passer, les autres contrôles du profil s'appliquant encore), `monitor` (laisser passer en journalisant) ou `exempt` (laisser passer sans plus rien inspecter : à réserver à des sites de toute confiance).

Ensuite, un **profil web** qui utilise cette liste. Notez qu'on la désigne par son **numéro** (`urlfilter-table 1`) et non par son nom :

```fortios
FGT-01 # config webfilter profile
FGT-01 (profile) # edit "WEB-Agence"
new entry 'WEB-Agence' added
FGT-01 (WEB-Agence) # set feature-set flow
FGT-01 (WEB-Agence) # set comment "Filtrage web de la Caisse"
FGT-01 (WEB-Agence) # config web
FGT-01 (web) # set urlfilter-table 1
FGT-01 (web) # end
FGT-01 (WEB-Agence) # set log-all-url enable
FGT-01 (WEB-Agence) # next
FGT-01 (profile) # end
FGT-01 # show webfilter profile "WEB-Agence"
config webfilter profile
    edit "WEB-Agence"
        set comment "Filtrage web de la Caisse"
        config web
            set urlfilter-table 1
        end
        config ftgd-wf
            unset options
            config filters
                edit 1
                    set category 2
                    set action warning
                next
                edit 2
                    set category 7
                    set action warning
[... 116 lignes omises ...]
                next
                edit 34
                    set category 6
                next
            end
        end
        set log-all-url enable
    next
end
```

La réponse est bien plus longue que ce que nous avons tapé. C'est normal : FortiOS place d'office dans **tout nouveau profil web** 34 filtres par **catégorie** (`config ftgd-wf`). Nous y revenons dans un instant. Remarquez aussi ce qui *manque* : `feature-set flow`, que nous avons pourtant saisi. C'est la valeur par défaut, et `show` n'affiche que ce qui s'en écarte (`show full-configuration` montre tout).

Enfin, on attache le profil à la politique 1, celle qui laisse sortir le LAN :

```fortios
FGT-01 # config firewall policy
FGT-01 (policy) # edit 1
FGT-01 (1) # set utm-status enable
FGT-01 (1) # set inspection-mode flow
FGT-01 (1) # set webfilter-profile "WEB-Agence"
FGT-01 (1) # set ssl-ssh-profile "certificate-inspection"
FGT-01 (1) # next
FGT-01 (policy) # end
FGT-01 # show firewall policy 1
config firewall policy
    edit 1
        set name "LAN-vers-Internet"
        set uuid 425951d8-8f9d-7513-924b-f97c3c22a186
        set srcintf "port1"
        set dstintf "wan1"
        set action accept
        set srcaddr "LAN-Postes"
        set dstaddr "all"
        set schedule "always"
        set service "ALL"
        set utm-status enable
        set ssl-ssh-profile "certificate-inspection"
        set webfilter-profile "WEB-Agence"
        set logtraffic all
        set nat enable
    next
end
```

Deux réglages comptent ici : `utm-status enable` (active l'inspection) et `webfilter-profile "WEB-Agence"` (le profil). Le mode `flow` étant celui par défaut, `show` ne le répète pas. La ligne `ssl-ssh-profile "certificate-inspection"` règle la façon dont le trafic chiffré est traité : ce sera le sujet du chapitre 24.

Testons. D'abord un site qui n'est pas sur la liste :

```console
root@pc-admin:~# curl -sS -m 5 -H "Host: autre-site.test" http://198.51.100.10/
<html><body><h1>Bienvenue sur Internet</h1></body></html>
```

La page s'affiche. Maintenant le site interdit (on simule le nom de site avec l'en-tête `Host`, car notre « Internet » est un seul serveur) :

```console
root@pc-admin:~# curl -sS -m 5 -H "Host: example.com" http://198.51.100.10/
<html><head><title>Web Page Blocked</title></head><body><h1>Web Page Blocked</h1><p>You have tried to access a web page that is in violation of your Internet usage policy.</p><p>URL: example.com/</p></body></html>
```

Ce n'est pas la page du site : c'est celle **du FortiGate**. Il a reconnu `example.com` dans la requête, l'a arrêtée, et a répondu lui-même au poste. L'employé sait donc pourquoi il est bloqué, et n'appelle pas le support pour une « panne ». Les journaux ont tout vu :

```fortios
FGT-01 # execute log filter category 3
FGT-01 # execute log filter field action "blocked"
FGT-01 # execute log display
1 logs found.
[... 2 lignes omises ...]

1: date=2026-12-23 time=12:26:41 eventtime=1798025201282399700 logid="0315012544" type="utm" subtype="webfilter" level="warning" vd="root" devname="FGT-01" devid="FGVMEV0084683554" eventtype="urlfilter" policyid=1 sessionid=1 srcip=192.168.10.10 srcport=37972 srcintf="port1" dstip=198.51.100.10 dstport=80 dstintf="wan1" proto=6 service="HTTP" hostname="example.com" profile="WEB-Agence" action="blocked" url="http://example.com/" direction="outgoing" msg="URL was blocked because it is in the URL filter list"
```

Cette fois, la catégorie est **3** : les journaux **UTM** (*Unified Threat Management*, gestion unifiée des menaces), qui enregistrent ce que les profils détectent. On y lit `subtype="webfilter"`, `action="blocked"`, le nom d'hôte (`example.com`) et le profil qui a décidé : tout ce qu'il faut pour répondre à « qui a tenté d'aller où ? ».

::: info
Une subtilité importante : un profil inspecte une conversation depuis son début. Il ne peut pas rattraper une conversation déjà entamée au moment où vous l'activez. Si « rien ne se passe » après un changement, videz les sessions concernées avec `diagnose sys session clear`, après avoir posé un filtre : sans filtre, la commande coupe **toutes** les connexions. C'est un grand classique du dépannage.
:::

### Filtrer par catégorie

Tenir soi-même la liste de tous les sites de jeux d'argent de la planète est impossible. Fortinet classe donc les sites en **catégories** numérotées (`11` pour les jeux d'argent, `26` pour les sites malveillants, `61` pour l'hameçonnage…), et le pare-feu demande au service **FortiGuard** à quelle catégorie appartient le site visité. Chaque filtre associe une catégorie à une action :

| Action | Ce que vit l'utilisateur |
|--------|--------------------------|
| `block` | une page de blocage, sans échappatoire |
| `warning` | une page d'avertissement avec un bouton **Proceed** : il peut continuer, en connaissance de cause |
| `authenticate` | la même page, mais il doit s'identifier et appartenir à un groupe autorisé |
| `monitor` | rien : la visite est seulement journalisée |

Les filtres placés d'office bloquent les catégories dangereuses (26, 61, 86…), avertissent sur les contenus sensibles et sur les sites **non classés** (la catégorie `0`, que `show` n'écrit pas puisque c'est la valeur par défaut). Essayons un site de jeux d'argent, catégorie 11, que nous n'avons mis dans aucune liste :

```console
root@pc-admin:~# curl -sS -m 5 -H "Host: www.casino.example" http://198.51.100.10/
<html><head><title>Web Filter Block Override</title></head><body><h1>Web Page Blocked</h1><p>You have tried to access a web page which is in violation of your Internet usage policy.</p><p>Category: Gambling</p><p>URL: www.casino.example/</p><p><a href="https://192.168.10.1:8020/134e267ff1888457">Proceed</a></p></body></html>
```

L'adresse derrière **Proceed** appartient au FortiGate (port `8020`) : cliquer dessus ouvre la catégorie à ce poste pendant cinq minutes (`warn-duration`), puis l'avertissement revient.

::: info
Ce filtrage dépend du service FortiGuard, sous abonnement. Le simulateur, qui ne le joint pas, connaît seulement les catégories de quelques noms d'exemple ; les noms réservés aux laboratoires (`.test`, `.example`) et les adresses privées y sont classés « Information Technology », donc autorisés.
:::

### Filtrer des fichiers par leur vrai type

Un fichier se reconnaît à son **extension** (`.jpg`, `.exe`), mais l'extension se change en une seconde. Un malware habile s'appelle `facture.jpg`. Le **filtre de fichiers** (*file filter*) ne se laisse pas tromper : il regarde les **premiers octets** du fichier, la « signature magique » qui identifie vraiment son format. Un exécutable Windows commence toujours par les deux lettres `MZ`.

Plaçons deux fichiers sur notre serveur « Internet » : un faux (`photo.jpg`, qui est en réalité un exécutable) et un vrai (`vraie.jpg`, qui commence bien par la signature d'une image JPEG) :

```console
root@internet:~# printf 'MZ\x90\x00\x03\x00\x00\x00\x04\x00' | sudo tee /var/www/site/photo.jpg >/dev/null
root@internet:~# printf '\xff\xd8\xff\xe0 vraie image' | sudo tee /var/www/site/vraie.jpg >/dev/null
root@internet:~# ls -l /var/www/site
total 12
-rw-r--r-- 1 root root 58 Dec 23 11:26 index.html
-rw-r--r-- 1 root root 10 Dec 23 11:26 photo.jpg
-rw-r--r-- 1 root root 16 Dec 23 11:26 vraie.jpg
```

Créons le profil de filtrage et attachons-le à la politique :

```fortios
FGT-01 # config file-filter profile
FGT-01 (profile) # edit "FICHIERS-Agence"
new entry 'FICHIERS-Agence' added
FGT-01 (FICHIERS-Agence) # set feature-set flow
FGT-01 (FICHIERS-Agence) # set log enable
FGT-01 (FICHIERS-Agence) # config rules
FGT-01 (rules) # edit "Pas-d-executables"
new entry 'Pas-d-executables' added
FGT-01 (Pas-d-executables) # set protocol http ftp
FGT-01 (Pas-d-executables) # set action block
FGT-01 (Pas-d-executables) # set direction any
FGT-01 (Pas-d-executables) # set file-type "exe" "msi"
FGT-01 (Pas-d-executables) # next
FGT-01 (rules) # end
FGT-01 (FICHIERS-Agence) # next
FGT-01 (profile) # end
FGT-01 # config firewall policy
FGT-01 (policy) # edit 1
FGT-01 (1) # set file-filter-profile "FICHIERS-Agence"
FGT-01 (1) # next
FGT-01 (policy) # end
```

La règle `Pas-d-executables` bloque les fichiers de type `exe` et `msi` transportés par le web (`http`) ou par le transfert de fichiers (`ftp`), à l'envoi comme au téléchargement (`direction any`). Essayons de télécharger la fausse photo :

```console
root@pc-admin:~# curl -sS -m 5 http://198.51.100.10/photo.jpg
<html><head><title>File Blocked</title></head><body><h1>File Blocked</h1><p>The file type is not permitted by the file filter.</p></body></html>
```

Pas un octet du fichier n'est livré, une page de blocage le remplace : le déguisement n'a pas trompé le pare-feu. Et la vraie image ?

```console
root@pc-admin:~# curl -sS -m 5 http://198.51.100.10/vraie.jpg
ÿØÿà vraie image
```

Elle passe sans encombre. Ce test est le **témoin** qui prouve que le blocage précédent n'est pas dû à une panne : un pare-feu qui bloque tout ne prouve pas qu'il filtre bien.

### Et les antivirus, les applications, les intrusions ?

FortiOS propose bien d'autres profils : **antivirus** (signatures de virus), **contrôle des applications** (reconnaître et bloquer une application quel que soit son port), **IPS** (détection d'attaques), **filtrage DNS**… Ils s'attachent à une politique exactement comme les deux précédents. Seulement, ils reposent sur des **bases de signatures** que Fortinet met à jour en permanence, et qui sont, elles, sous licence.

```fortios
FGT-01 # diagnose autoupdate versions
AV Engine
---------
Version: 0.00000
Contract Expiry Date: n/a
Last Updated using manual update on Wed Jan  1 01:00:00 2020
Last Update Attempt: n/a
Result: Contract Expired

Virus Definitions
[... 36 lignes omises ...]
Last Update Attempt: n/a
Result: Contract Expired
```

Dans le simulateur, les bases sont à leur version d'origine (`Version: 1.00000`, `Contract Expired`) : aucun service FortiGuard n'est joignable. C'est précisément pourquoi ce chapitre s'appuie sur ce qui ne dépend d'aucune signature (listes d'URL, types de fichiers) : un contrôle que **vous** maîtrisez fonctionne sans abonnement.

::: warning
Sur un vrai boîtier, c'est un point d'audit majeur : une protection basée sur des signatures non mises à jour ne protège plus de rien. On vérifie toujours la **date de mise à jour** des bases et l'**expiration** du contrat.
:::

### Exercices

1. Bloquez tous les sous-domaines de `jeux.example`. Pourquoi `set type simple` avec `jeux.example` ne suffit-il pas ?
2. Un employé renomme `outil.exe` en `outil.txt`, le place dans une archive chiffrée et l'envoie. Que verra le filtre de fichiers ?
3. Vous venez d'attacher un profil à une politique, et un téléchargement interdit aboutit encore. Citez deux explications avant d'accuser le profil.

::: summary
- Un **profil de sécurité** décrit ce que l'on cherche dans le contenu ; on l'**attache à une politique** (`utm-status enable` et `set <type>-profile`).
- Deux modes d'inspection : **flow** (rapide, au fil de l'eau) et **proxy** (complet, plus coûteux).
- Le **filtre web** bloque par URL (liste `urlfilter`, simple ou joker) ou par catégorie, avec quatre actions possibles (`block`, `warning`, `authenticate`, `monitor`) ; le **filtre de fichiers** reconnaît le vrai type d'un fichier à sa signature, pas à son nom.
- Les blocages se retrouvent dans les journaux **UTM** (`execute log filter category 3`).
- Les profils à signatures (antivirus, IPS, applications) dépendent des bases FortiGuard : leur fraîcheur est un point d'audit.
- Un profil n'inspecte pas une conversation entamée avant son activation : on vide les sessions concernées.
:::
