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
[1] 57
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
08:12:58.606800 IP (tos 0x0, ttl 63, id 43079, offset 0, flags [DF], proto UDP (17), length 152)
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid 00000000: phase 1 I ident:
    (sa: doi=ipsec situation=identity
        (p: #1 protoid=isakmp transform=1
            (t: #1 id=ike (type=enc value=aes)(type=hash value=sha2-256)(type=group desc value=modp2048)(type=auth value=preshared)(type=lifetype value=sec)(type=lifeduration value=7080)(type=keylen value=0100))))
    (vid: len=16)
    (vid: len=16)
08:12:58.606806 IP (tos 0x0, ttl 63, id 44691, offset 0, flags [DF], proto UDP (17), length 152)
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid 00000000: phase 1 R ident:
    (sa: doi=ipsec situation=identity
        (p: #1 protoid=isakmp transform=1
            (t: #1 id=ike (type=enc value=aes)(type=hash value=sha2-256)(type=group desc value=modp2048)(type=auth value=preshared)(type=lifetype value=sec)(type=lifeduration value=7080)(type=keylen value=0100))))
    (vid: len=16)
    (vid: len=16)
08:12:58.606818 IP (tos 0x0, ttl 63, id 43080, offset 0, flags [DF], proto UDP (17), length 400)
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid 00000000: phase 1 I ident:
    (ke: key len=256)
    (nonce: n len=32)
    (pay20)
    (pay20)
08:12:58.606832 IP (tos 0x0, ttl 63, id 44692, offset 0, flags [DF], proto UDP (17), length 400)
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid 00000000: phase 1 R ident:
    (ke: key len=256)
    (nonce: n len=32)
    (pay20)
    (pay20)
08:12:58.606839 IP (tos 0x0, ttl 63, id 43081, offset 0, flags [DF], proto UDP (17), length 104)
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid 00000000: phase 1 I ident[E]: [encrypted id]
08:12:58.606843 IP (tos 0x0, ttl 63, id 44693, offset 0, flags [DF], proto UDP (17), length 104)
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid 00000000: phase 1 R ident[E]: [encrypted id]
08:12:58.606850 IP (tos 0x0, ttl 63, id 43082, offset 0, flags [DF], proto UDP (17), length 216)
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid cf8eebd1: phase 2/others I oakley-quick[E]: [encrypted hash]
08:12:58.606857 IP (tos 0x0, ttl 63, id 44694, offset 0, flags [DF], proto UDP (17), length 216)
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid cf8eebd1: phase 2/others R oakley-quick[E]: [encrypted hash]
08:12:58.606862 IP (tos 0x0, ttl 63, id 43083, offset 0, flags [DF], proto UDP (17), length 104)
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid cf8eebd1: phase 2/others I oakley-quick[E]: [encrypted hash]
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
    203.0.113.10.500 > 203.0.113.14.500: [no cksum] isakmp 1.0 msgid 00000000 cookie 9421e43efd93f77e->0000000000000000: phase 1 I ident:
    203.0.113.14.500 > 203.0.113.10.500: [no cksum] isakmp 1.0 msgid 00000000 cookie 9421e43efd93f77e->769bf12a34a98bf8: phase 1 R ident:
```

Le **cookie** est un numéro de dossier de huit octets. Dans le premier message, la moitié droite est à zéro : Ancelin n'a pas encore ouvert le sien. Dans la réponse, elle est remplie. Voilà comment deux passerelles qui mènent cinquante négociations de front ne les mélangent pas.

### Ce que pense le routeur

L'autre oreille, maintenant. On éteint le débogage et on relit le journal, en ne gardant que les changements d'**état** :

```ios
R-KERMARIC#undebug all
All possible debugging has been turned off
R-KERMARIC#show logging | include State
*Dec 28 08:12:58.606: ISAKMP:(1001): Old State = IKE_I_MM_NO_STATE  New State = IKE_I_MM_SA_SETUP
*Dec 28 08:12:58.606: ISAKMP:(1001): Old State = IKE_I_MM_SA_SETUP  New State = IKE_I_MM_KEY_EXCH
*Dec 28 08:12:58.606: ISAKMP:(1001): Old State = IKE_I_MM_KEY_EXCH  New State = IKE_P1_COMPLETE, QM_IDLE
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

Le journal contient aussi l'examen de la proposition, critère par critère :

```ios
R-KERMARIC#show logging | include encryption|keylength|hash|auth|group|atts
*Dec 28 08:12:58.606: ISAKMP:      encryption AES-CBC
*Dec 28 08:12:58.606: ISAKMP:      keylength of 256
*Dec 28 08:12:58.606: ISAKMP:      hash SHA256
*Dec 28 08:12:58.606: ISAKMP:      auth pre-share
*Dec 28 08:12:58.606: ISAKMP:      default group 14
*Dec 28 08:12:58.606: ISAKMP:(0): atts are acceptable. Next payload is 0
*Dec 28 08:12:58.606: ISAKMP:(1001): SA has been authenticated with 203.0.113.14
```

`atts are acceptable` : les attributs me conviennent. Et, quatre messages plus loin, `SA has been authenticated`.

### Casser pour apprendre : la mauvaise clé

La théorie est belle, mais rien ne vaut une panne que l'on a soi-même provoquée. Une lettre de trop dans la clé, `Brise` au lieu de `Bise` :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto isakmp key Meule-Brise-1187 address 203.0.113.14
R-KERMARIC(config)#end
*Dec 28 08:14:38.606: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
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
203.0.113.14    203.0.113.10    MM_KEY_EXCH    1001    ACTIVE

IPv6 Crypto ISAKMP SA
```

`MM_KEY_EXCH`. Lisez le tableau : les algorithmes sont bons, Diffie-Hellman est passé, mais personne n'a reconnu personne. C'est **la signature de la mauvaise clé pré-partagée**. Vous la reverrez.

### Casser pour apprendre : le mauvais algorithme

On remet la bonne clé, et on change le hachage d'un seul côté :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto isakmp key Meule-Bise-1187 address 203.0.113.14
R-KERMARIC(config)#crypto isakmp policy 10
R-KERMARIC(config-isakmp)#hash sha384
R-KERMARIC(config-isakmp)#end
*Dec 28 08:15:42.606: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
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
203.0.113.14    203.0.113.10    MM_NO_STATE    1002    ACTIVE

IPv6 Crypto ISAKMP SA
```

`MM_NO_STATE` : la conversation est morte à la première phrase. Soit personne n'a répondu, soit la réponse était « rien de tout cela ne me convient ».

::: question
Comment distinguer les deux ? Un correspondant éteint, et un correspondant qui refuse ?
:::

En sortant l'oreille, justement. Un correspondant éteint ne renvoie aucun paquet ; un correspondant qui refuse en renvoie un. Et avant même la capture, un simple `ping` de son adresse publique vous met sur la voie.

On répare :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto isakmp policy 10
R-KERMARIC(config-isakmp)#hash sha256
R-KERMARIC(config-isakmp)#end
*Dec 28 08:16:46.607: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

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
[1] 61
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
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid d54624bc: phase 2/others I oakley-quick[E]: [encrypted hash]
    203.0.113.10.500 > 203.0.113.14.500: isakmp 1.0 msgid d54624bc: phase 2/others R oakley-quick[E]: [encrypted hash]
    203.0.113.14.500 > 203.0.113.10.500: isakmp 1.0 msgid d54624bc: phase 2/others I oakley-quick[E]: [encrypted hash]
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
*Dec 28 08:18:26.607: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
R-KERMARIC#clear crypto session
```

Ancelin, lui, n'a pas changé d'avis, et réessaie en mode agressif :

```console
root@ecoute:~# tcpdump -i eth0 -n -w refus-agressif.pcap udp port 500 &
[1] 62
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
08:19:06.607159 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 I agg
08:19:07.607175 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 I agg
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

Pendant que vous lisiez, Gaspard a voulu « renforcer un peu la sécurité » à Ancelin. Tapez ceci sans chercher à comprendre :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike proposal 10
[R-ANCELIN-ike-proposal-10]dh group19
[R-ANCELIN-ike-proposal-10]quit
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

1. À Kermaric, quel est l'état de la phase 1 ? Que pouvez-vous en déduire, et que pouvez-vous **écarter** ?
2. Trouvez ce que Gaspard a changé, sans lui demander.
3. Réparez, et prouvez-le.
4. La modification de Gaspard était-elle une mauvaise idée ?

#### Correction

**1.** L'état :

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
203.0.113.14    203.0.113.10    MM_NO_STATE    1003    ACTIVE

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

**3.** La réparation, puis la preuve :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike proposal 10
[R-ANCELIN-ike-proposal-10]dh group14
[R-ANCELIN-ike-proposal-10]quit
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

**4.** L'idée était excellente : le groupe 19 est plus rapide que le 14, et au moins aussi solide. C'est la **méthode** qui était mauvaise. Un tunnel a deux bouts ; on ne modifie pas l'un sans l'autre, et on ne le fait pas un matin de livraison.

::: summary
- IKEv1 en mode principal : **six** messages pour la phase 1, **trois** pour la phase 2.
- 1-2 : les algorithmes. 3-4 : Diffie-Hellman. 5-6 : les identités, chiffrées. 7-8-9 : le tunnel.
- `tcpdump -v` déplie les messages ; `[E]` marque ceux qui sont chiffrés.
- `MM_NO_STATE` : pas d'accord sur la phase 1, ou personne au bout. `MM_KEY_EXCH` : **mauvaise clé**. `QM_IDLE` : phase 1 réussie.
- `debug crypto isakmp`, puis `undebug all` ; `show logging | include State` donne l'essentiel.
- Le **mode agressif** expose une empreinte de la clé pré-partagée : on ne l'utilise pas.
:::
