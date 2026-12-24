## La vie d'un tunnel

Un tunnel naît, vieillit, change de clés, tombe malade, et meurt. Parfois il meurt sans prévenir, et son correspondant continue de lui parler comme si de rien n'était. C'est un peu triste, et c'est la cause d'une bonne partie des appels au support.

Ce chapitre se joue avec une montre. Dans le laboratoire, vous pouvez accélérer le temps ; nous n'allons pas nous en priver.

### Le renouvellement des clés

Une SA a une **durée de vie**. Passé ce délai, on ne la prolonge pas : on en fabrique une nouvelle, avec des clés neuves. C'est le **renouvellement** (*rekey*). Une heure, c'est long pour un livre ; descendons à dix minutes entre Kermaric et Ancelin :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto map MOULINS 10 ipsec-isakmp
R-KERMARIC(config-crypto-map)#set security-association lifetime seconds 600
R-KERMARIC(config-crypto-map)#end
*Dec 28 08:49:33.459: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

Nous n'avons rien touché à Ancelin. Chaque côté annonce sa durée, et la plus **courte** l'emporte.

```console
root@ecoute:~# tcpdump -i eth0 -n -w vie.pcap host 203.0.113.14 &
[1] 87
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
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

Une seconde après la naissance :

```ios
R-KERMARIC#show crypto ipsec sa peer 203.0.113.14 | include outbound spi|remaining|encaps
    #pkts encaps: 2, #pkts encrypt: 2, #pkts digest: 2
     current outbound spi: 0x1B7E5923(461265187)
        sa timing: remaining key lifetime (k/sec): (1843199/599)
        sa timing: remaining key lifetime (k/sec): (1843199/599)
```

599 secondes devant elle. Notez le SPI, et avancez la montre de près de dix minutes :

```ios
R-KERMARIC#show crypto ipsec sa peer 203.0.113.14 | include outbound spi|remaining|encaps
    #pkts encaps: 2, #pkts encrypt: 2, #pkts digest: 2
     current outbound spi: 0x1B7E5923(461265187)
        sa timing: remaining key lifetime (k/sec): (1843199/9)
        sa timing: remaining key lifetime (k/sec): (1843199/9)
```

Le même SPI, et **neuf secondes** à vivre. Encore vingt secondes :

```ios
R-KERMARIC#show crypto ipsec sa peer 203.0.113.14 | include outbound spi|remaining|encaps
    #pkts encaps: 0, #pkts encrypt: 0, #pkts digest: 0
     current outbound spi: 0xAEB53EB4(2931113652)
        sa timing: remaining key lifetime (k/sec): (1843200/590)
        sa timing: remaining key lifetime (k/sec): (1843200/590)
```

Un autre SPI, des compteurs remis à zéro, et de nouveau près de dix minutes devant soi. Personne n'a rien tapé, personne n'a rien remarqué. Un `ping` pour la forme :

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

Et le film, vu d'`ECOUTE` :

```console
root@ecoute:~# kill %1
root@ecoute:~# 20 packets captured
20 packets received by filter
0 packets dropped by kernel
tcpdump -n -r vie.pcap | tail -n 11
reading from file vie.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:50:13.459264 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0x1b7e5923,seq=0x1), length 104
08:50:13.459270 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0x5388c4bf,seq=0x1), length 104
08:50:13.459276 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0x1b7e5923,seq=0x2), length 104
08:50:13.459282 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0x5388c4bf,seq=0x2), length 104
09:00:13.709489 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I oakley-quick[E]
09:00:13.709505 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R oakley-quick[E]
09:00:13.709512 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I oakley-quick[E]
09:00:44.509537 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0xaeb53eb4,seq=0x1), length 104
09:00:44.509543 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0x6cb215f4,seq=0x1), length 104
09:00:44.509549 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0xaeb53eb4,seq=0x2), length 104
09:00:44.509555 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0x6cb215f4,seq=0x2), length 104
[1]+  Done                    tcpdump -i eth0 -n -w vie.pcap host 203.0.113.14
```

Au milieu, à l'instant exact des dix minutes, trois messages `oakley-quick` : une nouvelle phase 2. Mais pas de phase 1 ! Le bureau, lui, était encore ouvert (huit heures, souvenez-vous) : on y a juste signé un nouveau contrat. Avant, un SPI ; après, un autre, et la séquence repart à `0x1`.

::: info
Sur un vrai routeur, le renouvellement commence **un peu avant** la fin, pour que la nouvelle SA soit prête quand l'ancienne expire. Pendant quelques secondes, vous verrez donc quatre SA au lieu de deux. Ce n'est pas une fuite, c'est un passage de relais.
:::

### Le numéro de séquence, ou l'art de ne pas se répéter

Ce `seq=0x1` qui repart a une raison d'être. Un espion qui ne sait pas lire un paquet peut toujours le **rejouer** : l'enregistrer à dix heures et le renvoyer à midi. Si ce paquet disait « livrez quarante tonnes », la boulangerie va manquer de place.

Le récepteur tient donc une **fenêtre anti-rejeu** (*anti-replay window*), de 64 paquets par défaut :

- un numéro déjà vu : jeté ;
- un numéro trop vieux, derrière la fenêtre : jeté ;
- un numéro nouveau : accepté, et la fenêtre avance.

Le numéro étant couvert par le sceau, l'espion ne peut pas le modifier. Et comme il tient sur 32 bits, il s'épuise au bout de quatre milliards de paquets : une raison de plus de renouveler les clés avant.

::: warning
Sur un lien rapide où la qualité de service réordonne les paquets, des paquets **légitimes** peuvent arriver derrière la fenêtre. On voit alors monter `replay failure` sans qu'il y ait le moindre pirate. Le remède est d'élargir la fenêtre, pas de la désactiver.
:::

On remet la durée d'origine, et on passe aux choses sérieuses.

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto map MOULINS 10 ipsec-isakmp
R-KERMARIC(config-crypto-map)#no set security-association lifetime seconds
R-KERMARIC(config-crypto-map)#end
*Dec 28 09:01:24.509: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

### L'amnésie

Ancelin, 14 h 12. Un aspirateur, une rallonge, une prise. Le routeur s'éteint et se rallume. Éteignez `R-ANCELIN` avec le bouton de l'équipement, puis rallumez-le. Juste avant, le tunnel marchait :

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

Pendant la coupure, l'équipement ne répond plus à rien :

```vrp
<R-ANCELIN>display clock
% Device is powered off
```

Et une fois le courant revenu :

```vrp
<R-ANCELIN>display ike sa
IKE SA information :
    Conn-ID       Peer            VPN   Flag(s)   Phase   RemoteType  RemoteID
  ----------------------------------------------------------------------------------

   Number of IKE SA : 0
  ----------------------------------------------------------------------------------

  Flag Description:
  RD--READY   ST--STAYALIVE   RL--REPLACED   FD--FADING   TO--TIMEOUT
  HRT--HEARTBEAT   LKG--LAST KNOWN GOOD SEQ NO.   BCK--BACKED UP
  M--ACTIVE   S--STANDBY   A--ALONE  NEG--NEGOTIATING
```

Zéro association. C'est normal : une SA ne vit qu'en **mémoire**, jamais sur le disque. Ancelin a tout oublié. Et Kermaric ?

```powershell
PS C:\Users\User> ping -n 4 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Request timed out.
Request timed out.
Request timed out.
Request timed out.

Ping statistics for 10.30.0.10:
    Packets: Sent = 4, Received = 0, Lost = 4 (100% loss),
```

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
203.0.113.14    203.0.113.10    QM_IDLE        1013    ACTIVE

IPv6 Crypto ISAKMP SA
R-KERMARIC#show crypto ipsec sa peer 203.0.113.14 | include caps
    #pkts encaps: 6, #pkts encrypt: 6, #pkts digest: 6
    #pkts decaps: 2, #pkts decrypt: 2, #pkts verify: 2
```

Kermaric n'est au courant de rien. Pour lui, `QM_IDLE`, tout va bien. Il chiffre consciencieusement, avec une clé que **plus personne ne possède**. Ancelin reçoit des paquets portant un SPI inconnu, et les jette. `encaps` monte, `decaps` ne bouge plus.

::: remember
Cela s'appelle un **trou noir** : un côté croit au tunnel, l'autre l'a oublié. Cela peut durer jusqu'au prochain renouvellement, soit **une heure**. Le symptôme typique au téléphone : « Ça ne marche plus, mais si on attend, ça revient. »
:::

Le remède manuel est de faire oublier l'autre côté aussi :

```ios
R-KERMARIC#clear crypto session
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

### DPD : « Tu es toujours là ? »

On ne va pas demander à quelqu'un de taper `clear crypto session` à chaque coup d'aspirateur. La réponse s'appelle **DPD** (*Dead Peer Detection*, « détection de correspondant mort »). Le principe est celui d'un couple dans une grande maison : de temps en temps, l'un crie « Tu es là ? ». Si, après plusieurs essais, rien ne vient, c'est qu'il n'y a plus personne, et l'on en tire les conséquences.

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto isakmp keepalive 10 3 periodic
R-KERMARIC(config)#end
*Dec 28 09:05:00.709: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
R-KERMARIC#clear crypto session
```

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike peer KERMARIC
[R-ANCELIN-ike-peer-KERMARIC]dpd type periodic
[R-ANCELIN-ike-peer-KERMARIC]dpd idle-time 10
[R-ANCELIN-ike-peer-KERMARIC]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

`keepalive 10 3 periodic` : une question toutes les dix secondes, des relances plus rapprochées (trois secondes) en l'absence de réponse. Mettons la maison sur écoute, montons le tunnel, et débranchons Ancelin, pour de bon cette fois :

```console
root@ecoute:~# tcpdump -i eth0 -n -w mort.pcap udp port 500 and host 203.0.113.14 &
[1] 88
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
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

```vrp
<R-ANCELIN>display clock
% Device is powered off
```

Une minute passe.

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status

IPv6 Crypto ISAKMP SA
R-KERMARIC#show logging | include DPD
*Dec 28 09:06:48.710: %CRYPTO-4-IKE_DPD_TIMEOUT: DPD: peer 203.0.113.14 declared dead
```

`declared dead`. L'acte de décès est dans le journal, et l'association a été **supprimée**. Rallumons Ancelin :

```vrp
<R-ANCELIN>display ike sa
IKE SA information :
    Conn-ID       Peer            VPN   Flag(s)   Phase   RemoteType  RemoteID
  ----------------------------------------------------------------------------------

   Number of IKE SA : 0
  ----------------------------------------------------------------------------------

  Flag Description:
  RD--READY   ST--STAYALIVE   RL--REPLACED   FD--FADING   TO--TIMEOUT
  HRT--HEARTBEAT   LKG--LAST KNOWN GOOD SEQ NO.   BCK--BACKED UP
  M--ACTIVE   S--STANDBY   A--ALONE  NEG--NEGOTIATING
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

Guéri, tout seul, sans que personne ne touche à un clavier. Voici le film complet :

```console
root@ecoute:~# kill %1
root@ecoute:~# 32 packets captured
32 packets received by filter
0 packets dropped by kernel
tcpdump -n -r mort.pcap | tail -n +11
reading from file mort.pcap, link-type EN10MB (Ethernet), snapshot length 262144
09:06:10.710035 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R inf[E]
09:06:20.710040 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:06:20.710046 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R inf[E]
09:06:30.710051 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:06:33.710057 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:06:36.710062 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:06:39.710088 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:06:42.710093 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:06:45.710099 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:08:40.710147 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
09:08:40.710153 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident
09:08:40.710164 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
09:08:40.710178 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident
09:08:40.710185 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident[E]
09:08:40.710189 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident[E]
09:08:40.710202 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I oakley-quick[E]
09:08:40.710218 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R oakley-quick[E]
09:08:40.710225 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I oakley-quick[E]
09:08:50.710255 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:08:50.710260 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R inf[E]
09:09:00.710266 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:09:00.710271 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R inf[E]
[1]+  Done                    tcpdump -i eth0 -n -w mort.pcap udp port 500 and host 203.0.113.14
```

Les messages `inf` (*informational*) sont les « Tu es là ? ». Le premier resté sans réponse, un `I` que ne suit aucun `R`, part après dix secondes de silence. Le routeur s'inquiète, et change de rythme : cinq relances, une toutes les **trois** secondes. Il attend encore trois secondes, au cas où, puis signe l'acte de décès. Faites le compte : 10 + 3 + 5 × 3, soit 28 secondes entre la panne et le constat. Le « 3 » de `keepalive 10 3` est donc un **délai**, et non un nombre d'essais ; beaucoup de gens s'y trompent, et le nombre d'essais, cinq, ne se règle pas. Plus tard, au premier trafic, une phase 1 toute neuve, une phase 2, et la routine reprend.

::: info
Il existe deux façons de faire. **Périodique** : on demande régulièrement, quoi qu'il arrive ; on découvre vite les décès, au prix d'un peu de bavardage. **À la demande** (*on-demand*) : on ne demande que si l'on a envoyé des données sans rien recevoir en retour ; c'est le réglage d'origine du FortiGate, plus économe quand on a trois cents tunnels.
:::

En IKEv2, DPD n'est pas une option ajoutée après coup : c'est un simple message `INFORMATIONAL` vide, que tout le monde doit savoir honorer. Vous l'avez aperçu au chapitre 8 sous le nom d'`inf2`.

### Partir proprement

Reste la mort élégante. Quand on ferme un tunnel volontairement, on **prévient** : c'est le message `DELETE`. Entre Tréval et Kermaric :

```console
root@ecoute:~# tcpdump -i eth0 -n -w adieu.pcap udp port 500 and host 203.0.113.2 &
[1] 89
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> ping -n 1 10.20.0.10
Pinging 10.20.0.10 with 32 bytes of data:
Reply from 10.20.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.20.0.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

```ios
R-KERMARIC#clear crypto ikev2 sa
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 8 packets captured
8 packets received by filter
0 packets dropped by kernel
tcpdump -n -r adieu.pcap
reading from file adieu.pcap, link-type EN10MB (Ethernet), snapshot length 262144
09:09:21.810301 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: parent_sa ikev2_init[I]
09:09:21.810311 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: parent_sa ikev2_init[R]
09:09:21.810319 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: child_sa  ikev2_auth[I]
09:09:21.810328 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: child_sa  ikev2_auth[R]
09:09:22.810350 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: parent_sa inf2
09:09:22.810355 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: parent_sa inf2[IR]
09:09:22.810364 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: child_sa  inf2
09:09:22.810369 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: child_sa  inf2[IR]
[1]+  Done                    tcpdump -i eth0 -n -w adieu.pcap udp port 500 and host 203.0.113.2
```

Après la naissance en quatre messages, Kermaric envoie ses adieux (`inf2`), Tréval en accuse réception, et l'oubli est réciproque :

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary
'VPN-KERMARIC' 203.0.113.10:0  selectors(total,up): 1/0  rx(pkt,err): 16/0  tx(pkt,err): 15/0
```

`selectors(total,up): 1/0`. Pas de trou noir cette fois : chacun sait que c'est fini. Et le prochain qui aura quelque chose à dire relancera la machine.

```powershell
PS C:\Users\User> ping -n 1 10.20.0.10
Pinging 10.20.0.10 with 32 bytes of data:
Reply from 10.20.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.20.0.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

### Les trois gommes

| Équipement | Tout effacer | Détail |
|---|---|---|
| Cisco | `clear crypto session` | phases 1 et 2 ; `clear crypto isakmp`, `clear crypto ikev2 sa`, `clear crypto sa` pour une seule famille |
| Huawei | `reset ike sa` | `reset ipsec sa` pour la seule phase 2 |
| FortiGate | `diagnose vpn ike gateway clear name …` | sans `name`, **tous** les tunnels y passent |

::: warning
Ces commandes effacent des **associations**, pas de la configuration : le tunnel repart au prochain paquet. Mais il est coupé entre-temps, et sans argument, elles coupent *tout le monde*. À Tréval, un lundi matin, choisissez bien votre nom.
:::

### Exercice : lire un tunnel malade

*Sans terminal.* Trois tunnels, trois bulletins de santé. Posez un diagnostic, et dites ce que vous feriez.

1. `encaps: 4 812`, `decaps: 4 790`, SPI différent toutes les heures.
2. `encaps: 96`, `decaps: 0`, état `QM_IDLE`, DPD non configuré. Le site d'en face a eu une coupure de courant il y a dix minutes.
3. Le tunnel tombe toutes les huit heures, et repart au bout d'une minute.

#### Correction

1. En pleine forme. Les compteurs ne sont jamais strictement égaux, et le SPI change parce que les clés sont renouvelées. Rien à faire.
2. Un trou noir. `clear crypto session` pour maintenant ; DPD **des deux côtés** pour toujours.
3. Huit heures, c'est la durée de vie de la **phase 1**. Son renouvellement échoue, puis un nouveau départ réussit. On compare les deux côtés : durées, algorithmes, et surtout si chacun est capable d'**initier** (souvenez-vous des demi-pannes : celui qui renouvelle n'est pas forcément celui qui avait appelé). Le journal de l'instant du renouvellement donnera le coupable.

::: summary
- Une SA a une durée de vie ; au **renouvellement**, nouvelles clés, nouveaux SPI, séquence à 1. La durée la plus courte l'emporte.
- La **fenêtre anti-rejeu** jette les paquets déjà vus ou trop vieux.
- Les SA vivent en mémoire : un redémarrage crée un **trou noir** si l'autre côté n'est pas prévenu.
- **DPD** pose la question « tu es là ? » et supprime les associations mortes.
- `DELETE` est l'au revoir d'un tunnel fermé volontairement.
- `clear crypto session`, `reset ike sa`, `diagnose vpn ike gateway clear` : effacer les associations, pas la configuration.
:::
