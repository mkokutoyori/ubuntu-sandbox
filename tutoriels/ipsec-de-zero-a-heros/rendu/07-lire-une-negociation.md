# Partie 2 : Construire comme un pro {.part}

::: part-intro
Un tunnel tient debout, et vous savez dire s'il va bien. Il s'agit maintenant de comprendre **pourquoi** il tient, et surtout pourquoi, un jour, il ne tiendra plus. Nous allons lire les négociations mot à mot, passer à IKEv2, choisir des algorithmes que l'on n'aura pas honte de montrer à un auditeur, regarder un tunnel vieillir et mourir, et relier les trois premiers moulins entre eux. À la fin de cette partie, vous ne copierez plus des configurations : vous les écrirez.
:::

## Lire une négociation

Le tunnel de Kermaric fonctionne depuis une heure. C'est le moment idéal pour le démonter.

Il y a deux sortes de personnes devant un tunnel en panne. Les premières changent un réglage, essaient, en changent un autre, et finissent par ne plus savoir ce qui était juste au départ. Les secondes regardent **à quel message la conversation s'est arrêtée**, et savent aussitôt où chercher. Ce chapitre vous fait passer dans le second camp.

### Neuf messages, deux temps

Rappel du chapitre 5 : la phase 1 ouvre le bureau, la phase 2 négocie le tunnel. En IKEv1, le **mode principal** (*Main Mode*) prend six messages, le **mode rapide** (*Quick Mode*) en prend trois. Vous les avez vus défiler ; nous allons les ouvrir.

Repartons d'un tunnel éteint, et branchons deux oreilles à la fois : la capture d'`ECOUTE`, et le **débogage** (*debug*) du routeur, qui raconte ce qu'il pense pendant qu'il négocie.

```ios
R-KERMARIC>enable
R-KERMARIC#clear crypto session
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w ikev1.pcap udp port 500 &
[1] 58
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```ios
R-KERMARIC#debug crypto isakmp
Crypto ISAKMP debugging is on
```

```powershell
PS C:\Users\User> ping -n 1 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62

Ping statistics for 10.30.0.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

::: warning
Sur un routeur de production chargé, un `debug` peut coûter cher en processeur. On l'allume, on provoque **une** négociation, on l'éteint. Et on préfère `debug crypto isakmp` à `debug all`, qui a déjà mis fin à quelques carrières.
:::

### Ce que l'espion peut lire

L'option `-v` demande à `tcpdump` de déplier chaque message :

```console
root@ecoute:~# kill %1
root@ecoute:~# 9 packets captured
9 packets received by filter
0 packets dropped by kernel
tcpdump -n -v -r ikev1.pcap
reading from file ikev1.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:12:58.712800 IP (tos 0x0, ttl 63, id 43079, offset 0, flags [DF], proto UDP (17), length 152)
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid 00000000: phase 1 I ident:
    (sa: doi=ipsec situation=identity
        (p: #1 protoid=isakmp transform=1
            (t: #1 id=ike (type=enc value=aes)(type=hash value=sha2-256)(type=group desc value=modp2048)(type=auth value=preshared)(type=lifetype value=sec)(type=lifeduration value=7080)(type=keylen value=0100))))
    (vid: len=16)
    (vid: len=16)
08:12:58.712806 IP (tos 0x0, ttl 63, id 44691, offset 0, flags [DF], proto UDP (17), length 152)
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid 00000000: phase 1 R ident:
    (sa: doi=ipsec situation=identity
        (p: #1 protoid=isakmp transform=1
            (t: #1 id=ike (type=enc value=aes)(type=hash value=sha2-256)(type=group desc value=modp2048)(type=auth value=preshared)(type=lifetype value=sec)(type=lifeduration value=7080)(type=keylen value=0100))))
    (vid: len=16)
    (vid: len=16)
08:12:58.712818 IP (tos 0x0, ttl 63, id 43080, offset 0, flags [DF], proto UDP (17), length 400)
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid 00000000: phase 1 I ident:
    (ke: key len=256)
    (nonce: n len=32)
    (pay20)
    (pay20)
08:12:58.712832 IP (tos 0x0, ttl 63, id 44692, offset 0, flags [DF], proto UDP (17), length 400)
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid 00000000: phase 1 R ident:
    (ke: key len=256)
    (nonce: n len=32)
    (pay20)
    (pay20)
08:12:58.712839 IP (tos 0x0, ttl 63, id 43081, offset 0, flags [DF], proto UDP (17), length 104)
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid 00000000: phase 1 I ident[E]: [encrypted id]
08:12:58.712843 IP (tos 0x0, ttl 63, id 44693, offset 0, flags [DF], proto UDP (17), length 104)
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid 00000000: phase 1 R ident[E]: [encrypted id]
08:12:58.712850 IP (tos 0x0, ttl 63, id 43082, offset 0, flags [DF], proto UDP (17), length 216)
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid 04a81539: phase 2/others I oakley-quick[E]: [encrypted hash]
08:12:58.712858 IP (tos 0x0, ttl 63, id 44694, offset 0, flags [DF], proto UDP (17), length 216)
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid 04a81539: phase 2/others R oakley-quick[E]: [encrypted hash]
08:12:58.712862 IP (tos 0x0, ttl 63, id 43083, offset 0, flags [DF], proto UDP (17), length 104)
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid 04a81539: phase 2/others I oakley-quick[E]: [encrypted hash]
[1]+  Done                    tcpdump -i eth0 -n -w ikev1.pcap udp port 500
```

Prenons-les deux par deux. Une négociation IKE, c'est toujours une question et une réponse.

**Messages 1 et 2 : « voici ce que je sais faire ».** Dans `sa`, Kermaric énumère sa politique : `enc value=aes`, `hash value=sha2-256`, `group desc value=modp2048`, `auth value=preshared`. Les nombres sont en hexadécimal : `lifeduration value=7080` fait 28 800 secondes, `keylen value=0100` fait 256 bits. Votre feuille du chapitre 6, à la lettre près. Ancelin répond en répétant la proposition qu'il a retenue. Et tout cela en clair : rien de secret, après tout, dans le nom d'un algorithme.

**Messages 3 et 4 : Diffie-Hellman.** `ke: key len=256` est la valeur publique, 256 octets, soit 2 048 bits : le groupe 14. `nonce` est un nombre tiré au hasard, qui garantit que deux négociations ne se ressemblent jamais. Quant aux deux `pay20`, `tcpdump` ne connaît que leur numéro : ce sont les empreintes d'adresses qui servent à **détecter un NAT** en chemin. Retenez leur existence, elles auront leur heure de gloire dans la partie 3.

**Messages 5 et 6 : « et maintenant, prouvons-nous qui nous sommes ».** `[E]`, `encrypted id` : le bureau est fermé à clé, l'espion est dehors. À l'intérieur, chacun envoie son identité et une empreinte calculée avec la clé pré-partagée. La clé elle-même ne voyage **jamais**.

**Messages 7, 8 et 9 : le mode rapide.** Trois messages chiffrés, qui portent un nouveau numéro, le `msgid`. Il y est question de sélecteurs, d'ESP et de SPI, mais l'espion n'en saura rien.

Une dernière curiosité, avec `-vv` :

```console
root@ecoute:~# tcpdump -n -vv -c 2 -r ikev1.pcap | grep cookie
reading from file ikev1.pcap, link-type EN10MB (Ethernet), snapshot length 262144
    203.0.113.10.500 > 203.0.113.14.500: [no cksum] isakmp 1.0 msgid 00000000 cookie 483cc8036173dfd2->0000000000000000: phase 1 I ident:
    203.0.113.14.500 > 203.0.113.10.500: [no cksum] isakmp 1.0 msgid 00000000 cookie 483cc8036173dfd2->f29e6dea121fe226: phase 1 R ident:
```

Le **cookie** est un numéro de dossier de huit octets. Dans le premier message, la moitié droite est à zéro : Ancelin n'a pas encore ouvert le sien. Dans la réponse, elle est remplie. Voilà comment deux passerelles qui mènent cinquante négociations de front ne les mélangent pas.

### L'enveloppe, octet par octet

`tcpdump` nous mâche le travail, et c'est très bien. Mais il faut l'avoir fait une fois soi-même, comme on a fait un jour une division à la main. L'option `-X` affiche les octets bruts. Prenons le premier message, et lui seul :

```console
root@ecoute:~# tcpdump -n -X -c 1 -r ikev1.pcap
reading from file ikev1.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:12:58.712800 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
	0x0000:  4500 0098 a847 4000 3f11 1af4 cb00 710a  E....G@.?.....q.
	0x0010:  cb00 710e 01f4 01f4 0084 0000 483c c803  ..q.........H<..
	0x0020:  6173 dfd2 0000 0000 0000 0000 0110 0200  as..............
	0x0030:  0000 0000 0000 007c 0d00 0038 0000 0001  .......|...8....
	0x0040:  0000 0001 0000 002c 0101 0001 0000 0024  .......,.......$
	0x0050:  0101 0000 8001 0007 8002 0004 8004 000e  ................
	0x0060:  8003 0001 800b 0001 800c 7080 800e 0100  ..........p.....
	0x0070:  0d00 0014 4a13 1c81 0703 5845 5c57 28f2  ....J.....XE\W(.
	0x0080:  0e95 452f 0000 0014 afca d713 68a1 f1c9  ..E/........h...
	0x0090:  6b86 96fc 7757 0100                      k...wW..
```

Pas de panique. Chaque ligne porte seize octets, groupés par deux, et le nombre de gauche (`0x0010`, `0x0020`…) dit où elle commence. Les vingt premiers octets, `4500 0098…`, sont l'en-tête IP que vous connaissez : `45` pour IPv4, et `0098`, soit 152, la longueur totale. `cb00 710a` vaut `203.0.113.10` : `cb` = 203, `00` = 0, `71` = 113, `0a` = 10. Suivent huit octets d'UDP, `01f4 01f4 0084 0000`, où `01f4` est le port 500, deux fois.

Et à partir de l'octet `0x001c`, sur les quatre derniers de la deuxième ligne, c'est IKE qui parle. Son en-tête fait toujours **28 octets**, quoi qu'il arrive :

| Octets | Ce que vous lisez | Ce que cela veut dire |
|---|---|---|
| 8 | un nombre au hasard | le cookie de Kermaric |
| 8 | `0000 0000 0000 0000` | celui d'Ancelin, encore inconnu |
| 1 | `01` | la première charge utile sera de type 1 : une SA |
| 1 | `10` | version **1**.**0** |
| 1 | `02` | type d'échange 2 : mode principal |
| 1 | `00` | drapeaux ; le premier bit dirait « chiffré » |
| 4 | `0000 0000` | numéro de message : zéro pendant toute la phase 1 |
| 4 | `0000 007c` | longueur : 124 octets |

Vérification : 20 d'IP, 8 d'UDP, 124 d'IKE, cela fait 152. Le compte est bon.

Juste derrière viennent les **charges utiles** (*payloads*), accrochées l'une à l'autre comme des wagons. Chacune commence par quatre octets : le type du wagon *suivant*, un octet réservé, et sa propre longueur. Ici `0d00 0038` : je mesure 0x38, soit 56 octets, et derrière moi arrive un wagon de type `0d` (13), un identifiant de fabricant.

Dans ce wagon se cache toute la feuille du chapitre 6. Cherchez les groupes qui commencent par `80` : le premier nombre désigne la question, le second la réponse.

| Attribut | Question | Réponse |
|---|---|---|
| `8001 0007` | 1 : chiffrement | 7 : AES |
| `8002 0004` | 2 : hachage | 4 : SHA-256 |
| `8004 000e` | 4 : groupe | 0x0e : 14 |
| `8003 0001` | 3 : authentification | 1 : clé pré-partagée |
| `800b 0001` | 11 : unité de durée | 1 : des secondes |
| `800c 7080` | 12 : durée | 0x7080 : 28 800 |
| `800e 0100` | 14 : longueur de clé | 0x0100 : 256 bits |

Vingt-huit octets pour dire « AES-256, SHA-256, groupe 14, huit heures ». Vos équipements ne s'échangent rien de magique : ils remplissent un formulaire, avec des cases numérotées.

::: question
Et les deux derniers wagons, les fameux `vid` ?
:::

Seize octets chacun, et toujours les mêmes. Ce sont des **identifiants** (*Vendor ID*) qui annoncent une capacité, une sorte de poignée de main maçonnique. Celui qui commence par `4a13 1c81` signifie « je sais traverser un NAT » (RFC 3947), celui qui commence par `afca d713`, « je sais faire du DPD » (RFC 3706), une politesse que nous rencontrerons au chapitre 10. Un outil d'audit qui reconnaît la marque d'un équipement à distance ne fait souvent rien d'autre que lire ces wagons-là.

### Ce que pense le routeur

L'autre oreille, maintenant. On éteint le débogage, et on relit le journal. Il est long ; il fait peur la première fois ; il devient votre meilleur ami la troisième.

```ios
R-KERMARIC#undebug all
All possible debugging has been turned off
R-KERMARIC#show logging | include ISAKMP
*Dec 28 08:12:58.712: ISAKMP:(0): SA request profile is (NULL)
*Dec 28 08:12:58.712: ISAKMP: Created a peer struct for 203.0.113.14, peer port 500
*Dec 28 08:12:58.712: ISAKMP:(0): beginning Main Mode exchange
*Dec 28 08:12:58.712: ISAKMP:(0): sending packet to 203.0.113.14 my_port 500 peer_port 500 (I) MM_NO_STATE
*Dec 28 08:12:58.712: ISAKMP (0): received packet from 203.0.113.14 dport 500 sport 500 Global (I) MM_NO_STATE
*Dec 28 08:12:58.712: ISAKMP:(0): Processing SA payload.  message ID = 0
*Dec 28 08:12:58.712: ISAKMP:(0): Checking ISAKMP transform 1 against priority 10 policy
*Dec 28 08:12:58.712: ISAKMP:      encryption AES-CBC
*Dec 28 08:12:58.712: ISAKMP:      keylength of 256
*Dec 28 08:12:58.712: ISAKMP:      hash SHA256
*Dec 28 08:12:58.712: ISAKMP:      auth pre-share
*Dec 28 08:12:58.712: ISAKMP:      default group 14
*Dec 28 08:12:58.712: ISAKMP:(0): atts are acceptable. Next payload is 0
*Dec 28 08:12:58.712: ISAKMP:(1001): Old State = IKE_I_MM_NO_STATE  New State = IKE_I_MM_SA_SETUP
*Dec 28 08:12:58.712: ISAKMP:(0): sending packet to 203.0.113.14 my_port 500 peer_port 500 (I) MM_SA_SETUP
*Dec 28 08:12:58.712: ISAKMP (0): received packet from 203.0.113.14 dport 500 sport 500 Global (I) MM_SA_SETUP
*Dec 28 08:12:58.712: ISAKMP:(1001): processing KE payload
*Dec 28 08:12:58.712: ISAKMP:(1001): processing NONCE payload
*Dec 28 08:12:58.712: ISAKMP:(1001): SKEYID state generated
*Dec 28 08:12:58.712: ISAKMP:(1001): Old State = IKE_I_MM_SA_SETUP  New State = IKE_I_MM_KEY_EXCH
*Dec 28 08:12:58.712: ISAKMP:(0): sending packet to 203.0.113.14 my_port 500 peer_port 500 (I) MM_KEY_EXCH
*Dec 28 08:12:58.712: ISAKMP (0): received packet from 203.0.113.14 dport 500 sport 500 Global (I) MM_KEY_EXCH
*Dec 28 08:12:58.712: ISAKMP:(1001): SA has been authenticated with 203.0.113.14
*Dec 28 08:12:58.712: ISAKMP:(1001): Old State = IKE_I_MM_KEY_EXCH  New State = IKE_P1_COMPLETE, QM_IDLE
*Dec 28 08:12:58.712: ISAKMP:(1001): beginning Quick Mode exchange, M-ID of 4005709211
*Dec 28 08:12:58.712: ISAKMP:(0): sending packet to 203.0.113.14 my_port 500 peer_port 500 (I) QM_IDLE
*Dec 28 08:12:58.712: ISAKMP (0): received packet from 203.0.113.14 dport 500 sport 500 Global (I) QM_IDLE
*Dec 28 08:12:58.712: ISAKMP:(0): sending packet to 203.0.113.14 my_port 500 peer_port 500 (I) QM_IDLE
```

Lisons-le comme une pièce de théâtre. `(I)` signifie *Initiator* : le journal est celui du premier qui a parlé. Sur l'autre routeur, vous liriez `(R)`, pour *Responder*.

**La mise en place.** `Created a peer struct for 203.0.113.14` : le routeur ouvre un dossier au nom d'Ancelin. `beginning Main Mode exchange` : il choisit la voie polie, en six messages. `sending packet … MM_NO_STATE` : la proposition est partie, et rien n'est acquis.

**L'examen de la proposition.** La réponse arrive (`received packet`). `Checking ISAKMP transform 1 against priority 10 policy` : le routeur compare ce qu'on lui offre à sa politique numéro 10, celle que vous avez écrite. Il égrène les critères l'un après l'autre, `encryption`, `keylength`, `hash`, `auth`, `default group`, puis rend son verdict : `atts are acceptable`. Les *atts* sont les **attributs**, les cases du formulaire que nous venons de déchiffrer.

**Diffie-Hellman.** `processing KE payload`, `processing NONCE payload` : les farines sont mélangées. `SKEYID state generated` est la ligne la plus discrète et la plus importante : c'est l'instant précis où les deux routeurs possèdent le même secret. Tout ce qui suit sera chiffré.

**L'identité.** `SA has been authenticated with 203.0.113.14`. La preuve d'Ancelin est bonne ; sa clé est la même que la nôtre.

**La phase 2.** `beginning Quick Mode exchange, M-ID of …` : un nouveau numéro de message, un nouvel échange, et l'état ne quittera plus `QM_IDLE`.

::: info
Deux nombres entre parenthèses, `(0)` puis `(1001)`. Le premier signifie « je n'ai pas encore de numéro pour ce dossier », le second est le `conn-id` de l'association, celui que vous retrouverez dans la colonne du même nom. Quand dix négociations s'entremêlent dans un journal, c'est ce nombre que l'on suit du doigt.
:::

Une fois l'ensemble compris, on n'a plus besoin de tout relire. Un filtre ne garde que les changements d'**état** :

```ios
R-KERMARIC#show logging | include State
*Dec 28 08:12:58.712: ISAKMP:(1001): Old State = IKE_I_MM_NO_STATE  New State = IKE_I_MM_SA_SETUP
*Dec 28 08:12:58.712: ISAKMP:(1001): Old State = IKE_I_MM_SA_SETUP  New State = IKE_I_MM_KEY_EXCH
*Dec 28 08:12:58.712: ISAKMP:(1001): Old State = IKE_I_MM_KEY_EXCH  New State = IKE_P1_COMPLETE, QM_IDLE
```

Trois lignes, et tout le mode principal est là :

| État | Ce qui vient de se passer | Messages |
|---|---|---|
| `MM_NO_STATE` | j'ai proposé, j'attends une réponse | 1 et 2 |
| `MM_SA_SETUP` | nous sommes d'accord sur les algorithmes | 3 et 4 |
| `MM_KEY_EXCH` | nous avons échangé nos valeurs Diffie-Hellman | 5 et 6 |
| `QM_IDLE` | nous nous sommes reconnus ; phase 1 terminée | 7, 8, 9 |

`MM` pour *Main Mode*, `QM` pour *Quick Mode*. Ces quatre noms sont ceux que `show crypto isakmp sa` affiche dans sa colonne `state`.

::: remember
L'état affiché est celui de la **dernière étape réussie**. Un tunnel bloqué vous dit donc, en un mot, ce qui a marché, et par soustraction ce qui ne marche pas.
:::

Quand tout est calme, une commande résume ce qui a été convenu, sans passer par le journal :

```ios
R-KERMARIC#show crypto isakmp sa detail
Codes: C - IKE configuration mode, D - Dead Peer Detection
       K - Keepalives, N - NAT-traversal
       X - IKE Extended Authentication
       psk - Preshared key, rsig - RSA signature
       renc - RSA encryption
IPv4 Crypto ISAKMP SA

C-id  Local           Remote          I-VRF  Status Encr Hash   Auth DH Lifetime Cap.

1001  203.0.113.10    203.0.113.14           ACTIVE aes  sha256 psk  14 07:58:00
       Engine-id:Conn-id =  SW:1

IPv6 Crypto ISAKMP SA
```

Une ligne, et votre feuille est dedans : `aes`, `sha256`, `psk`, groupe `14`, et le temps qu'il reste à vivre à cette phase 1. Notez cette commande : c'est elle que l'on demande au téléphone, parce qu'elle se dicte.

### Casser pour apprendre : la mauvaise clé

La théorie est belle, mais rien ne vaut une panne que l'on a soi-même provoquée. Une lettre de trop dans la clé, `Brise` au lieu de `Bise` :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto isakmp key Meule-Brise-1187 address 203.0.113.14
R-KERMARIC(config)#end
*Dec 28 08:15:18.712: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w cle.pcap udp port 500 &
[1] 59
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> ping -n 1 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Request timed out.

Ping statistics for 10.30.0.10:
    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),
```

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
203.0.113.14    203.0.113.10    MM_KEY_EXCH    1002    ACTIVE

IPv6 Crypto ISAKMP SA
```

`MM_KEY_EXCH`. Lisez le tableau : les algorithmes sont bons, Diffie-Hellman est passé, mais personne n'a reconnu personne. C'est **la signature de la mauvaise clé pré-partagée**. Vous la reverrez.

Et l'espion, qu'a-t-il vu ?

```console
root@ecoute:~# kill %1
root@ecoute:~# 6 packets captured
6 packets received by filter
0 packets dropped by kernel
tcpdump -n -r cle.pcap
reading from file cle.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:15:58.712951 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
08:15:58.712956 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident
08:15:58.712968 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
08:15:58.712982 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident
08:15:58.712988 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident[E]
08:15:58.712991 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R inf
[1]+  Done                    tcpdump -i eth0 -n -w cle.pcap udp port 500
```

Comptez : cinq messages comme d'habitude, et le sixième n'est pas le bon. À la place d'une identité chiffrée, Ancelin envoie un `inf` (*informational*), sans `[E]`. Pour lui, le cinquième message est du bruit : il l'a déchiffré avec une clé tirée d'un mauvais secret, et il en est sorti n'importe quoi. Il ne peut même pas dire « ta clé est fausse » ; tout ce qu'il sait, c'est qu'il ne comprend plus rien.

::: info
Voilà pourquoi tant de routeurs journalisent une mauvaise clé sous le nom de *malformed message*, message mal formé. Ce n'est pas un problème de réseau, ni un paquet abîmé en chemin. C'est une clé.
:::

### Casser pour apprendre : le mauvais algorithme

On remet la bonne clé, et on change le hachage d'un seul côté :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto isakmp key Meule-Bise-1187 address 203.0.113.14
R-KERMARIC(config)#crypto isakmp policy 10
R-KERMARIC(config-isakmp)#hash sha384
R-KERMARIC(config-isakmp)#end
*Dec 28 08:17:02.713: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w hachage.pcap udp port 500 &
[1] 63
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> ping -n 1 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Request timed out.

Ping statistics for 10.30.0.10:
    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),
```

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
203.0.113.14    203.0.113.10    MM_NO_STATE    1003    ACTIVE

IPv6 Crypto ISAKMP SA
```

`MM_NO_STATE` : la conversation est morte à la première phrase. Soit personne n'a répondu, soit la réponse était « rien de tout cela ne me convient ».

::: question
Comment distinguer les deux ? Un correspondant éteint, et un correspondant qui refuse ?
:::

En sortant l'oreille, justement :

```console
root@ecoute:~# kill %1
root@ecoute:~# 2 packets captured
2 packets received by filter
0 packets dropped by kernel
tcpdump -n -v -r hachage.pcap | grep -E 'phase|type=hash|type=NO'
reading from file hachage.pcap, link-type EN10MB (Ethernet), snapshot length 262144
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid 00000000: phase 1 I ident:
            (t: #1 id=ike (type=enc value=aes)(type=hash value=sha2-384)(type=group desc value=modp2048)(type=auth value=preshared)(type=lifetype value=sec)(type=lifeduration value=7080)(type=keylen value=0100))))
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid 00000000: phase 1 R inf:
    (n: doi=ipsec proto=isakmp type=NO-PROPOSAL-CHOSEN)
[1]+  Done                    tcpdump -i eth0 -n -w hachage.pcap udp port 500
```

Une question, une réponse, et la réponse est `NO-PROPOSAL-CHOSEN` : « je n'ai retenu aucune de tes propositions ». Ancelin est bien vivant. Il a lu notre `sha2-384`, il ne l'aime pas, il le dit. Remarquez ce qu'il ne dit **pas** : lequel des cinq critères l'a fâché. Il vous le laisse deviner, et c'est délibéré ; on ne détaille pas sa serrure à un inconnu.

On répare :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto isakmp policy 10
R-KERMARIC(config-isakmp)#hash sha256
R-KERMARIC(config-isakmp)#end
*Dec 28 08:18:46.713: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

### Casser pour apprendre : le silence

Troisième panne, la plus bête de toutes. Éteignez `R-ANCELIN` avec le bouton de l'équipement :

```vrp
<R-ANCELIN>display clock
% Device is powered off
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w silence.pcap udp port 500 &
[1] 64
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> ping -n 1 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Request timed out.

Ping statistics for 10.30.0.10:
    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),
```

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
203.0.113.14    203.0.113.10    MM_NO_STATE    1004    ACTIVE

IPv6 Crypto ISAKMP SA
```

Le même `MM_NO_STATE` que tout à l'heure ! Vu du routeur, un refus et un silence se ressemblent comme deux gouttes d'eau. Mais sur le fil :

```console
root@ecoute:~# kill %1
root@ecoute:~# 1 packet captured
1 packet received by filter
0 packets dropped by kernel
tcpdump -n -r silence.pcap
reading from file silence.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:19:46.713090 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
[1]+  Done                    tcpdump -i eth0 -n -w silence.pcap udp port 500
```

Une question, et rien. Personne n'est là, ou quelque chose, en chemin, a mangé la question ou la réponse : un pare-feu qui bloque l'UDP 500, une adresse mal recopiée, un câble.

::: info
Un vrai routeur ne se décourage pas si vite. Il répète sa question cinq fois, à dix secondes d'intervalle, avant de renoncer, et vous verriez donc plusieurs lignes identiques. Notre simulateur, lui, comprend du premier coup.
:::

Rallumez Ancelin, il a mérité sa soupe :

```vrp
<R-ANCELIN>display clock
2026-12-28 08:20:50
Monday
Time Zone(UTC) : UTC
```

### Le tableau à afficher au mur

Vous avez maintenant provoqué trois pannes, et chacune a laissé sa marque. Il en existe une quatrième, que l'exercice vous réserve. Gardez ce tableau sous la main :

| Ce que dit `show crypto isakmp sa` | Ce que montre la capture | Où chercher |
|---|---|---|
| `MM_NO_STATE` | `I`, `I`, `I`… et jamais de `R` | le chemin : adresse, câble, pare-feu sur UDP 500 |
| `MM_NO_STATE` | `I ident`, puis `R inf` | la politique de phase 1 : cinq critères à comparer |
| `MM_KEY_EXCH` | quatre `ident`, un `ident[E]`, puis `R inf` | la clé pré-partagée, ou l'identité |
| `QM_IDLE`, mais aucun trafic | tout le mode principal, puis `oakley-quick[E]` et `R inf[E]` | la phase 2 : transform-set, sélecteurs, PFS |

Trois secondes de lecture, et vous avez éliminé les trois quarts des hypothèses. C'est cela, dépanner : non pas trouver ce qui ne va pas, mais écarter, très vite, tout ce qui va.

### Le mode agressif, ou la politesse sacrifiée

Certaines configurations anciennes utilisent un autre mode de phase 1, le **mode agressif** (*aggressive mode*). Son argument de vente : trois messages au lieu de six. Essayons-le, à Ancelin :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike peer KERMARIC
[R-ANCELIN-ike-peer-KERMARIC]exchange-mode aggressive
[R-ANCELIN-ike-peer-KERMARIC]quit
[R-ANCELIN]quit
<R-ANCELIN>reset ike sa
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w agressif.pcap udp port 500 &
[1] 65
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@pc-ancelin:~# ping -c 1 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
64 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.069 ms

--- 10.20.0.10 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.069/0.069/0.069/0.000 ms
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 6 packets captured
6 packets received by filter
0 packets dropped by kernel
tcpdump -n -v -r agressif.pcap | grep -E 'phase|hash: len|nonce|ke: key'
reading from file agressif.pcap, link-type EN10MB (Ethernet), snapshot length 262144
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid 00000000: phase 1 I agg:
    (ke: key len=256)
    (nonce: n len=32)
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid 00000000: phase 1 R agg:
    (ke: key len=256)
    (nonce: n len=32)
    (hash: len=32)
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid 00000000: phase 1 I agg[E]: [encrypted hash]
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid c5e11043: phase 2/others I oakley-quick[E]: [encrypted hash]
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid c5e11043: phase 2/others R oakley-quick[E]: [encrypted hash]
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid c5e11043: phase 2/others I oakley-quick[E]: [encrypted hash]
[1]+  Done                    tcpdump -i eth0 -n -w agressif.pcap udp port 500
```

`agg` à la place de `ident`, et tout est entassé dans les deux premiers messages : la valeur Diffie-Hellman, le nombre aléatoire… et, dans la réponse, une ligne nouvelle, **sans `[E]`** : `(hash: len=32)`.

::: error
Cette empreinte est calculée à partir de la clé pré-partagée, et elle vient de passer **en clair**. L'espion ne peut pas la « déchiffrer », mais il peut rentrer chez lui, essayer un milliard de clés, refaire le calcul pour chacune, et comparer. Sans jamais vous envoyer un paquet, donc sans que vous le sachiez.
:::

Si votre clé est `moulin2024`, elle ne tiendra pas la soirée. Si elle est longue et tirée au hasard, l'attaque est sans espoir ; mais qui parierait là-dessus ? Et ce n'est pas tout : il suffit à n'importe qui de **demander** une négociation agressive pour recevoir l'empreinte à domicile.

En mode principal, la même empreinte existe, mais elle voyage dans les messages 5 et 6, sous enveloppe. Les trois messages économisés coûtent décidément très cher.

Il ne suffit pas de ne pas s'en servir : encore faut-il ne pas **répondre** à ceux qui le demandent. Kermaric, jusqu'ici, a joué le jeu sans protester. Une ligne lui apprend à dire non :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto isakmp aggressive-mode disable
R-KERMARIC(config)#end
*Dec 28 08:22:30.713: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
R-KERMARIC#clear crypto session
```

Ancelin, lui, n'a pas changé d'avis, et réessaie en mode agressif :

```console
root@ecoute:~# tcpdump -i eth0 -n -w refus-agressif.pcap udp port 500 &
[1] 66
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@pc-ancelin:~# ping -c 2 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.

--- 10.20.0.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 2 packets captured
2 packets received by filter
0 packets dropped by kernel
tcpdump -n -r refus-agressif.pcap
reading from file refus-agressif.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:23:10.713245 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 I agg
08:23:11.713262 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 I agg
[1]+  Done                    tcpdump -i eth0 -n -w refus-agressif.pcap udp port 500
```

Ancelin parle, et parle seul. Kermaric n'a pas renvoyé de message `agg` : l'empreinte n'est pas sortie du moulin. Nous garderons cette ligne jusqu'à la fin du livre. Elle ne coûte rien, et elle ferme une porte que beaucoup de routeurs laissent entrouverte sans le savoir.

::: warning
Pas de mode agressif avec une clé pré-partagée, ni pour appeler, ni pour répondre. Si un partenaire vous l'impose, proposez-lui IKEv2, qui rend toute la question caduque.
:::

Revenons à la civilité, et vérifions :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike peer KERMARIC
[R-ANCELIN-ike-peer-KERMARIC]exchange-mode main
[R-ANCELIN-ike-peer-KERMARIC]quit
[R-ANCELIN]quit
<R-ANCELIN>reset ike sa
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

```console
root@pc-ancelin:~# ping -c 2 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
64 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.082 ms
64 bytes from 10.20.0.10: icmp_seq=2 ttl=126 time=0.015 ms

--- 10.20.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.015/0.048/0.082/0.033 ms
```

### Exercez-vous

Pendant que vous lisiez, Gaspard a voulu « renforcer un peu la sécurité » à Ancelin. Il a touché à plusieurs choses, il ne sait plus très bien lesquelles. Tapez ceci sans chercher à comprendre :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike proposal 10
[R-ANCELIN-ike-proposal-10]dh group19
[R-ANCELIN-ike-proposal-10]quit
[R-ANCELIN]ipsec proposal AES256-SHA256
[R-ANCELIN-ipsec-proposal-AES256-SHA256]esp authentication-algorithm sha2-384
[R-ANCELIN-ipsec-proposal-AES256-SHA256]quit
[R-ANCELIN]quit
<R-ANCELIN>reset ike sa
```

```ios
R-KERMARIC#clear crypto session
```

Et voilà le tunnel par terre :

```powershell
PS C:\Users\User> ping -n 2 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Request timed out.
Request timed out.

Ping statistics for 10.30.0.10:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

### Exercice : l'autopsie

Travaillez comme avec un vrai client : une hypothèse à la fois, et une preuve pour chacune.

1. À Kermaric, quel est l'état de la phase 1 ? Que pouvez-vous en déduire, et que pouvez-vous **écarter** ?
2. Trouvez la première chose que Gaspard a changée, sans lui demander, et réparez-la.
3. Le tunnel ne remonte toujours pas. Refaites le diagnostic **depuis le début**. L'état a-t-il changé ?
4. Trouvez la seconde modification, réparez, prouvez.
5. Ces deux changements étaient-ils de mauvaises idées ?

#### Correction

**1.** L'état :

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
203.0.113.14    203.0.113.10    MM_NO_STATE    1005    ACTIVE

IPv6 Crypto ISAKMP SA
```

`MM_NO_STATE` : l'accord sur les algorithmes n'a pas eu lieu. On **écarte** donc la clé pré-partagée (il faudrait `MM_KEY_EXCH`), et toute la phase 2, que l'on n'a pas encore abordée : inutile d'aller relire les ACL.

**2.** Reste la politique de phase 1. On la relit à Ancelin, en regard de la feuille :

```vrp
<R-ANCELIN>display ike proposal number 10
Number of IKE Proposals: 1

-------------------------------------------
 IKE Proposal: 10
  Authentication method      : pre-shared
  Authentication algorithm   : SHA2-256
  Encryption algorithm       : AES-CBC-256
  DH group                   : ECP-256
  SA duration                : 28800
  PRF                        : PRF-HMAC-SHA2-256
-------------------------------------------
```

`DH group : ECP-256`. C'est le groupe 19, une courbe elliptique. À Kermaric, on attend le groupe 14.

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike proposal 10
[R-ANCELIN-ike-proposal-10]dh group14
[R-ANCELIN-ike-proposal-10]quit
[R-ANCELIN]quit
```

```ios
R-KERMARIC#clear crypto session
```

**3.** On branche l'oreille avant d'essayer, cette fois :

```console
root@ecoute:~# tcpdump -i eth0 -n -w autopsie.pcap udp port 500 &
[1] 67
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> ping -n 1 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Request timed out.

Ping statistics for 10.30.0.10:
    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),
```

Toujours rien. La tentation est grande d'annuler sa réparation, puisqu'elle « n'a rien changé ». Surtout pas ! Regardez l'état :

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
203.0.113.14    203.0.113.10    QM_IDLE        1006    ACTIVE

IPv6 Crypto ISAKMP SA
R-KERMARIC#show crypto ipsec sa peer 203.0.113.14 | include spi
```

Il **a** changé. `QM_IDLE` : la phase 1 est montée, la première réparation était donc la bonne. Mais la seconde commande ne trouve aucun SPI : il n'y a pas de phase 2. La capture le confirme :

```console
root@ecoute:~# kill %1
root@ecoute:~# 8 packets captured
8 packets received by filter
0 packets dropped by kernel
tcpdump -n -r autopsie.pcap
reading from file autopsie.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:27:21.213476 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
08:27:21.213482 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident
08:27:21.213493 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
08:27:21.213507 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident
08:27:21.213514 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident[E]
08:27:21.213518 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident[E]
08:27:21.213525 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I oakley-quick[E]
08:27:21.213530 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R inf[E]
[1]+  Done                    tcpdump -i eth0 -n -w autopsie.pcap udp port 500
```

Six messages d'identité au complet, une proposition de mode rapide, et un `inf[E]` pour toute réponse. C'est la quatrième ligne du tableau. Le refus est chiffré, cette fois : l'espion ne saura pas qu'il s'agit d'un refus, mais nous, si, à la place qu'il occupe.

::: warning
`QM_IDLE` ne veut **pas** dire « le tunnel marche ». Il veut dire « le bureau est ouvert ». Beaucoup de gens s'arrêtent à cette ligne, annoncent que « côté VPN tout est vert », et raccrochent. Après `show crypto isakmp sa`, il y a **toujours** `show crypto ipsec sa`.
:::

**4.** La phase 2, à Ancelin, c'est l'`ipsec proposal` :

```vrp
<R-ANCELIN>display ipsec proposal name AES256-SHA256
Number of proposals: 1

IPSec proposal name: AES256-SHA256
 Encapsulation mode: Tunnel
 Transform         : esp-new
 ESP protocol      : Authentication SHA2-HMAC-384
                     Encryption     AES-256
```

`SHA2-HMAC-384`, là où la feuille dit SHA-256.

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ipsec proposal AES256-SHA256
[R-ANCELIN-ipsec-proposal-AES256-SHA256]esp authentication-algorithm sha2-256
[R-ANCELIN-ipsec-proposal-AES256-SHA256]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

```ios
R-KERMARIC#clear crypto session
R-KERMARIC#write memory
Building configuration...
[OK]
```

```powershell
PS C:\Users\User> ping -n 2 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62

Ping statistics for 10.30.0.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

**5.** Les deux idées étaient excellentes ! Le groupe 19 est plus rapide que le 14 et au moins aussi solide, et SHA-384 vaut bien SHA-256. C'est la **méthode** qui était mauvaise. Un tunnel a deux bouts ; on ne modifie pas l'un sans l'autre. On ne change pas deux choses à la fois. Et on ne fait rien de tout cela un matin de livraison.

::: summary
- IKEv1 en mode principal : **six** messages pour la phase 1, **trois** pour la phase 2.
- 1-2 : les algorithmes. 3-4 : Diffie-Hellman. 5-6 : les identités, chiffrées. 7-8-9 : le tunnel.
- `tcpdump -v` déplie les messages, `-X` montre les octets ; `[E]` marque ceux qui sont chiffrés.
- L'en-tête IKE fait 28 octets : deux cookies, un type d'échange, un numéro de message, une longueur. Les charges utiles s'accrochent derrière.
- `MM_NO_STATE` : pas d'accord sur la phase 1, ou personne au bout. `MM_KEY_EXCH` : **mauvaise clé**. `QM_IDLE` : phase 1 réussie, et rien de plus.
- Un refus et un silence donnent le même état ; seule la **capture** les distingue.
- `debug crypto isakmp`, puis `undebug all` ; `show logging | include State` donne l'essentiel.
- Le **mode agressif** expose une empreinte de la clé pré-partagée : on ne l'utilise pas.
:::
