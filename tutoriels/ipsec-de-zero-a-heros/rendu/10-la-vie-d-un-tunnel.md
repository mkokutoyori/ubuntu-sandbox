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
*Dec 28 08:58:17.309: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

Nous n'avons rien touché à Ancelin. Chaque côté annonce sa durée, et la plus **courte** l'emporte.

```console
root@ecoute:~# tcpdump -i eth0 -n -w vie.pcap host 203.0.113.14 &
[1] 95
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
     current outbound spi: 0x49A75E68(1235705448)
        sa timing: remaining key lifetime (k/sec): (1843199/599)
        sa timing: remaining key lifetime (k/sec): (1843199/599)
```

599 secondes devant elle. Notez le SPI, et avancez la montre de près de dix minutes :

```ios
R-KERMARIC#show crypto ipsec sa peer 203.0.113.14 | include outbound spi|remaining|encaps
    #pkts encaps: 2, #pkts encrypt: 2, #pkts digest: 2
     current outbound spi: 0x49A75E68(1235705448)
        sa timing: remaining key lifetime (k/sec): (1843199/9)
        sa timing: remaining key lifetime (k/sec): (1843199/9)
```

Le même SPI, et **neuf secondes** à vivre. Encore vingt secondes :

```ios
R-KERMARIC#show crypto ipsec sa peer 203.0.113.14 | include outbound spi|remaining|encaps
    #pkts encaps: 0, #pkts encrypt: 0, #pkts digest: 0
     current outbound spi: 0xF0AE8222(4037968418)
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
08:58:57.309922 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0x49a75e68,seq=0x1), length 104
08:58:57.309929 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0x7cdfbf6b,seq=0x1), length 104
08:58:57.309935 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0x49a75e68,seq=0x2), length 104
08:58:57.309941 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0x7cdfbf6b,seq=0x2), length 104
09:08:57.610148 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I oakley-quick[E]
09:08:57.610164 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R oakley-quick[E]
09:08:57.610171 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I oakley-quick[E]
09:09:28.360176 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0xf0ae8222,seq=0x1), length 104
09:09:28.360183 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0x01948804,seq=0x1), length 104
09:09:28.360190 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0xf0ae8222,seq=0x2), length 104
09:09:28.360196 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0x01948804,seq=0x2), length 104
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

On remet la durée d'origine :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto map MOULINS 10 ipsec-isakmp
R-KERMARIC(config-crypto-map)#no set security-association lifetime seconds
R-KERMARIC(config-crypto-map)#end
*Dec 28 09:10:08.360: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

### L'autre compteur

Vous avez peut-être remarqué que Kermaric affiche toujours **deux** nombres : `(k/sec)`. Le second est le temps, et nous venons de le regarder fondre. Le premier est un volume, en kilo-octets. Une SA expire quand l'un **ou** l'autre arrive à zéro, comme une révision de voiture : un an ou quinze mille kilomètres, au premier des deux termes.

```ios
R-KERMARIC#show crypto map | include Peer|lifetime
	Peer = 203.0.113.14
	Security association lifetime: 4608000 kilobytes/3600 seconds
	Peer = 203.0.113.2
	Security association lifetime: 4608000 kilobytes/3600 seconds
```

Voici les valeurs d'usine : 3 600 secondes, ou 4 608 000 kilo-octets. Quatre gigaoctets et demi, cela paraît confortable. Posons tout de même la division : un lien à 1 Gbit/s fait passer 125 millions d'octets par seconde, et les avale donc en… **38 secondes**. Une nuit de sauvegarde entre deux centres de données, et le tunnel change de clés deux fois par minute. Ce n'est pas une panne, mais c'est du travail pour rien, et un routeur modeste le sent passer.

Pourquoi compter les octets ? Parce que ce qui use une clé, ce n'est pas l'horloge, c'est l'usage. Plus on chiffre de blocs avec la même clé, plus on offre de matière à celui qui voudrait en tirer quelque chose. Avec les clés AES de 256 bits de nos tunnels, les volumes en jeu à Tréval n'inquiètent personne ; avec les petits blocs de 3DES, en revanche, la limite est basse, et c'est une raison de plus de l'avoir mis à la retraite au chapitre 9.

Le réglage se fait au même endroit que la durée. Descendons au minimum accepté, 2 560 kilo-octets, juste pour voir bouger l'aiguille :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto map MOULINS 10 ipsec-isakmp
R-KERMARIC(config-crypto-map)#set security-association lifetime kilobytes 2560
R-KERMARIC(config-crypto-map)#end
*Dec 28 09:10:48.360: %SYS-5-CONFIG_I: Configured from console by console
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

```ios
R-KERMARIC#show crypto ipsec sa peer 203.0.113.14 | include remaining
        sa timing: remaining key lifetime (k/sec): (2559/3599)
        sa timing: remaining key lifetime (k/sec): (2559/3599)
```

`2559` : deux petits paquets ont suffi à entamer le premier kilo-octet. Au rythme d'un `ping` de Clotilde, nous avons le temps. Au rythme d'une copie de fichiers, cette SA vivrait quelques dixièmes de seconde : on n'emploie donc jamais ce réglage en production. On le défait tout de suite :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto map MOULINS 10 ipsec-isakmp
R-KERMARIC(config-crypto-map)#no set security-association lifetime kilobytes
R-KERMARIC(config-crypto-map)#end
*Dec 28 09:11:10.410: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

::: info
Un tunnel qui renouvelle ses clés « trop souvent, mais seulement la nuit » n'a pas un problème de durée : c'est le compteur de **volume** qui déborde pendant les sauvegardes. Regardez le premier nombre, pas le second.
:::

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
203.0.113.14    203.0.113.10    QM_IDLE        1014    ACTIVE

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
*Dec 28 09:14:46.610: %SYS-5-CONFIG_I: Configured from console by console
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
[1] 96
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
*Dec 28 09:16:34.610: %CRYPTO-4-IKE_DPD_TIMEOUT: DPD: peer 203.0.113.14 declared dead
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
09:15:56.610833 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R inf[E]
09:16:06.610838 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:16:06.610843 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R inf[E]
09:16:16.610848 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:16:19.610854 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:16:22.610860 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:16:25.610866 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:16:28.610872 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:16:31.610878 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:18:26.610925 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
09:18:26.610931 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident
09:18:26.610943 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
09:18:26.610956 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident
09:18:26.610963 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident[E]
09:18:26.610967 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident[E]
09:18:26.610980 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I oakley-quick[E]
09:18:26.610996 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R oakley-quick[E]
09:18:26.611003 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I oakley-quick[E]
09:18:36.611034 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:18:36.611039 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R inf[E]
09:18:46.611063 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I inf[E]
09:18:46.611068 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R inf[E]
[1]+  Done                    tcpdump -i eth0 -n -w mort.pcap udp port 500 and host 203.0.113.14
```

Les messages `inf` (*informational*) sont les « Tu es là ? ». Le premier resté sans réponse, un `I` que ne suit aucun `R`, part après dix secondes de silence. Le routeur s'inquiète, et change de rythme : cinq relances, une toutes les **trois** secondes. Il attend encore trois secondes, au cas où, puis signe l'acte de décès. Faites le compte : 10 + 3 + 5 × 3, soit 28 secondes entre la panne et le constat. Le « 3 » de `keepalive 10 3` est donc un **délai**, et non un nombre d'essais ; beaucoup de gens s'y trompent, et le nombre d'essais, cinq, ne se règle pas. Plus tard, au premier trafic, une phase 1 toute neuve, une phase 2, et la routine reprend.

### Demander, mais seulement quand on s'inquiète

Il existe deux tempéraments. Le **périodique**, que nous venons de voir, demande toutes les dix secondes quoi qu'il arrive : il découvre vite les décès, au prix d'un peu de bavardage. L'autre travaille **à la demande** (*on-demand*) : il ne s'inquiète que lorsqu'il a parlé et que personne n'a répondu. Tant que des paquets arrivent, le correspondant est vivant, à quoi bon le lui demander ? Et tant qu'on n'a rien à dire, peu importe qu'il soit mort.

C'est le réglage d'origine du FortiGate :

```fortios
FGT-TREVAL # show full-configuration vpn ipsec phase1-interface VPN-KERMARIC | grep dpd
        set dpd on-demand
        set dpd-retryinterval 15
        set dpd-retrycount 3
```

Personne n'a tapé ces trois lignes, et `show` tout court ne les montre pas : un FortiGate n'affiche que ce qui **diffère** de ses valeurs par défaut. `show full-configuration` montre tout. Retenez-la, elle resservira au chapitre 12.

Passons à l'expérience. Le tunnel entre Tréval et Kermaric est debout, `ECOUTE` écoute, et c'est maintenant Kermaric qui perd le courant.

```powershell
PS C:\Users\User> ping -n 1 10.20.0.10
Pinging 10.20.0.10 with 32 bytes of data:
Reply from 10.20.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.20.0.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w demande.pcap udp port 500 and host 203.0.113.2 &
[1] 100
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```ios
R-KERMARIC#show clock
% Device is powered off
```

Une minute s'écoule. Qu'a dit le FortiGate ?

```console
root@ecoute:~# tcpdump -n -r demande.pcap
reading from file demande.pcap, link-type EN10MB (Ethernet), snapshot length 262144
```

Rien. Pas un message. Et que croit-il ?

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary | grep KERMARIC
'VPN-KERMARIC' 203.0.113.10:0  selectors(total,up): 1/1  rx(pkt,err): 18/0  tx(pkt,err): 17/0
```

`1/1`. Le tunnel est annoncé en pleine santé, alors que le routeur d'en face est froid depuis une minute.

::: warning
Avec DPD à la demande, **`1/1` ne prouve pas que l'autre est vivant**. Cela prouve que personne n'a encore eu de raison d'en douter. Un tableau de bord tout vert à sept heures du matin ne dit rien des tunnels qui n'ont pas servi de la nuit. La seule preuve de vie, c'est un paquet qui revient.
:::

Donnons-lui donc une raison de douter :

```powershell
PS C:\Users\User> ping -n 3 10.20.0.10
Pinging 10.20.0.10 with 32 bytes of data:
Request timed out.
Request timed out.
Request timed out.

Ping statistics for 10.20.0.10:
    Packets: Sent = 3, Received = 0, Lost = 3 (100% loss),
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 3 packets captured
3 packets received by filter
0 packets dropped by kernel
tcpdump -n -r demande.pcap
reading from file demande.pcap, link-type EN10MB (Ethernet), snapshot length 262144
09:21:47.611332 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: child_sa  inf2[I]
09:22:02.611351 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: child_sa  inf2[I]
09:22:17.611356 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: child_sa  inf2[I]
[1]+  Done                    tcpdump -i eth0 -n -w demande.pcap udp port 500 and host 203.0.113.2
```

Trois `inf2[I]`, à quinze secondes d'écart, et aucun `[R]`. C'est exactement `retryinterval 15` et `retrycount 3`. Attention, le « 3 » est cette fois un **nombre d'essais**, alors que le « 3 » de Cisco était un délai. Deux marques, le même chiffre, deux sens : on ne recopie jamais un réglage de DPD d'une marque à l'autre sans relire la documentation.

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary | grep KERMARIC
'VPN-KERMARIC' 203.0.113.10:0  selectors(total,up): 1/0  rx(pkt,err): 18/0  tx(pkt,err): 20/0
```

`1/0` : un sélecteur configuré, aucun debout. Le FortiGate a compris. Il ne reste qu'à voir ce qu'il en a gardé par écrit.

::: info
En IKEv2, DPD n'est pas une option ajoutée après coup : c'est un simple message `INFORMATIONAL` vide, que tout le monde doit savoir honorer. Voilà pourquoi rien n'a été négocié à ce sujet, et pourquoi la capture montre des `inf2`, comme au chapitre 8. En IKEv1, il a fallu un ajout au protocole, que les deux côtés annoncent dans un `VID` au premier échange.
:::

### Le journal du FortiGate

Un FortiGate note tout dans son journal d'événements : à ce stade du livre, le nôtre contient plus de cent lignes, la plupart sans rapport. Tout l'art est de filtrer. Trois filtres suffisent, chacun plus étroit que le précédent : la catégorie, la famille VPN, et l'action `dpd`.

```fortios
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter field action dpd
FGT-TREVAL # execute log display
1 logs found.
1 logs returned.
100.0% of logs has been searched.

1: date=2026-12-28 time=10:22:17 eventtime=1798449737611358200 logid="0101037136" type="event" subtype="vpn" level="error" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec DPD failed" msg="IPsec DPD failure" action="dpd" remip=203.0.113.10 locip=203.0.113.2 remport=500 locport=500 outintf="wan1" cookies="a3725f4e851f3700/9912625694832fc2" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-KERMARIC" status="dpd_failure"
```

Une seule ligne, mais une ligne de près de cinq cents signes. Ne la lisez pas de gauche à droite, piochez :

- `level="error"` : c'est lui qui juge que c'est grave, et il a raison ;
- `remip` et `vpntunnel` disent **qui** ;
- `cookies` donne les deux SPI d'IKE, ceux qui ouvrent tous les messages de la conversation : de quoi rapprocher cette ligne d'une capture ;
- `status="dpd_failure"` dit **pourquoi**. Un tunnel fermé poliment n'écrit jamais cette ligne-là.

Et `time` ? Comparez avec la capture : même minute, même seconde que la troisième question, mais une heure d'écart. Le FortiGate écrit l'heure locale de Tréval, `ECOUTE` et les routeurs l'heure universelle. C'est banal, et c'est ainsi que l'on cherche pendant une demi-heure un événement au mauvais endroit. Le champ `eventtime`, lui, ne connaît pas les fuseaux.

La mort du tunnel laisse une seconde trace, plus comptable :

```fortios
FGT-TREVAL # execute log filter reset
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter field action tunnel-down
FGT-TREVAL # execute log filter start-line 10
FGT-TREVAL # execute log display
10 logs found.
1 logs returned.
100.0% of logs has been searched.

1: date=2026-12-28 time=10:22:17 eventtime=1798449737611358200 logid="0101037138" type="event" subtype="vpn" level="notice" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec connection status changed" msg="IPsec connection status change" action="tunnel-down" remip=203.0.113.10 locip=203.0.113.2 remport=500 locport=500 outintf="wan1" cookies="a3725f4e851f3700/9912625694832fc2" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-KERMARIC" tunnelip=N/A tunneltype="ipsec" duration=170 sentbyte=240 rcvdbyte=60 nextstat=0
FGT-TREVAL # execute log filter reset
```

`tunnel-down` s'écrit à **chaque** fermeture, polie ou non : dix depuis le chapitre 8, et nous avons demandé à partir de la dixième, avec `start-line`. Vers la fin de la ligne se trouve un relevé de fin de contrat : `duration`, la durée de vie en secondes ; `sentbyte` et `rcvdbyte`, les octets partis et revenus. Regardez-les bien : **240 partis, 60 revenus**. Un `ping` de 60 octets a fait l'aller-retour, trois autres sont partis sans réponse. Toute l'histoire de la panne tient dans cette soustraction.

::: remember
Un tunnel mort se lit dans l'ordre : `tunnel-down` pour l'**heure**, la présence ou l'absence de `dpd_failure` pour la **cause**, `sentbyte` et `rcvdbyte` pour savoir s'il était sourd avant de mourir.
:::

Kermaric retrouve le courant :

```ios
R-KERMARIC>enable
R-KERMARIC#show crypto ikev2 sa
There are no IKEv2 SAs.
```

```powershell
PS C:\Users\User> ping -n 2 10.20.0.10
Pinging 10.20.0.10 with 32 bytes of data:
Reply from 10.20.0.10: bytes=32 time<1ms TTL=126
Reply from 10.20.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.20.0.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Aucune SA au réveil, puis un `ping`, et tout repart. Notez que Tréval n'a pas eu besoin qu'on lui efface la mémoire : DPD l'avait déjà fait.

### Partir proprement

Reste la mort élégante. Quand on ferme un tunnel volontairement, on **prévient** : c'est le message `DELETE`. Avant de l'observer, demandons à Kermaric de tenir lui aussi un registre. Par défaut, un routeur Cisco n'écrit **rien** quand un tunnel monte ou tombe ; une ligne suffit à changer cela :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto logging session
R-KERMARIC(config)#end
*Dec 28 09:25:38.811: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
*Dec 28 09:25:38.811: %CRYPTO-5-SESSION_STATUS: Crypto tunnel is DOWN.  Peer 203.0.113.2:500       Id: 203.0.113.2
```

Puis, entre Tréval et Kermaric :

```console
root@ecoute:~# tcpdump -i eth0 -n -w adieu.pcap udp port 500 and host 203.0.113.2 &
[1] 101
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
*Dec 28 09:26:00.811: %CRYPTO-5-SESSION_STATUS: Crypto tunnel is DOWN.  Peer 203.0.113.2:500       Id: 203.0.113.2
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 8 packets captured
8 packets received by filter
0 packets dropped by kernel
tcpdump -n -r adieu.pcap
reading from file adieu.pcap, link-type EN10MB (Ethernet), snapshot length 262144
09:25:59.811519 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: parent_sa ikev2_init[I]
09:25:59.811528 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: parent_sa ikev2_init[R]
09:25:59.811537 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: child_sa  ikev2_auth[I]
09:25:59.811546 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: child_sa  ikev2_auth[R]
09:26:00.811563 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: parent_sa inf2
09:26:00.811567 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: parent_sa inf2[IR]
09:26:00.811571 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: child_sa  inf2
09:26:00.811576 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: child_sa  inf2[IR]
[1]+  Done                    tcpdump -i eth0 -n -w adieu.pcap udp port 500 and host 203.0.113.2
```

Après la naissance en quatre messages, Kermaric envoie ses adieux (`inf2`), Tréval en accuse réception, et l'oubli est réciproque :

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary
'VPN-KERMARIC' 203.0.113.10:0  selectors(total,up): 1/0  rx(pkt,err): 21/0  tx(pkt,err): 23/0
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

Que dit le registre de Kermaric ?

```ios
R-KERMARIC#show logging | include SESSION_STATUS
*Dec 28 09:25:38.811: %CRYPTO-5-SESSION_STATUS: Crypto tunnel is DOWN.  Peer 203.0.113.2:500       Id: 203.0.113.2
*Dec 28 09:25:59.811: %CRYPTO-5-SESSION_STATUS: Crypto tunnel is UP  .  Peer 203.0.113.2:500       Id: 203.0.113.2
*Dec 28 09:26:00.811: %CRYPTO-5-SESSION_STATUS: Crypto tunnel is DOWN.  Peer 203.0.113.2:500       Id: 203.0.113.2
*Dec 28 09:27:00.811: %CRYPTO-5-SESSION_STATUS: Crypto tunnel is UP  .  Peer 203.0.113.2:500       Id: 203.0.113.2
```

Une ligne par changement d'état, avec l'heure et le correspondant : `UP`, `DOWN`, et `UP` de nouveau. C'est peu, mais c'est tout ce qu'il faut pour répondre à la question que l'on vous posera, « depuis quand ? ». Envoyées à un serveur de journaux, ces lignes font une surveillance de tunnel très honnête.

Pourquoi ce n'est pas le réglage d'origine ? Parce qu'un concentrateur de trois cents télétravailleurs écrirait des milliers de lignes par jour. Pour une poignée de sites, la question ne se pose guère. Pour l'instant, on remet le routeur comme on l'a trouvé :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#no crypto logging session
R-KERMARIC(config)#end
*Dec 28 09:27:40.811: %SYS-5-CONFIG_I: Configured from console by console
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

*Sans terminal.* Cinq tunnels, cinq bulletins de santé. Posez un diagnostic, et dites ce que vous feriez.

1. `encaps: 4 812`, `decaps: 4 790`, SPI différent toutes les heures.
2. `encaps: 96`, `decaps: 0`, état `QM_IDLE`, DPD non configuré. Le site d'en face a eu une coupure de courant il y a dix minutes.
3. Le tunnel tombe toutes les huit heures, et repart au bout d'une minute.
4. Le FortiGate écrit `tunnel-down` à 18 h 04, avec `sentbyte=84000 rcvdbyte=79200`, et **aucune** ligne `dpd_failure`.
5. Dans le tableau de bord, un tunnel est à `1/1` depuis trois jours. Le site d'en face vient d'appeler : il n'a plus de courant depuis hier.

#### Correction

1. En pleine forme. Les compteurs ne sont jamais strictement égaux, et le SPI change parce que les clés sont renouvelées. Rien à faire.
2. Un trou noir. `clear crypto session` pour maintenant ; DPD **des deux côtés** pour toujours.
3. Huit heures, c'est la durée de vie de la **phase 1**. Son renouvellement échoue, puis un nouveau départ réussit. On compare les deux côtés : durées, algorithmes, et surtout si chacun est capable d'**initier** (souvenez-vous des demi-pannes : celui qui renouvelle n'est pas forcément celui qui avait appelé). Le journal de l'instant du renouvellement donnera le coupable.
4. Une fermeture polie. Les deux sens fonctionnaient, et personne n'est mort : quelqu'un a envoyé un `DELETE`. À 18 h 04, on cherche une intervention humaine, ou une configuration modifiée, plutôt qu'une panne de réseau.
5. Rien d'anormal, hélas : DPD à la demande, et aucun trafic depuis hier. Un `ping` à travers le tunnel, et trois quarts de minute plus tard le tableau dira la vérité.

::: summary
- Une SA a une durée de vie ; au **renouvellement**, nouvelles clés, nouveaux SPI, séquence à 1. La durée la plus courte l'emporte.
- Elle expire au **temps** ou au **volume**, au premier des deux : le compteur `(k/sec)` montre les deux.
- La **fenêtre anti-rejeu** jette les paquets déjà vus ou trop vieux.
- Les SA vivent en mémoire : un redémarrage crée un **trou noir** si l'autre côté n'est pas prévenu.
- **DPD** pose la question « tu es là ? » et supprime les associations mortes. **Périodique**, il veille toujours ; **à la demande**, il attend qu'un paquet reste sans réponse, et `1/1` n'est alors pas une preuve de vie.
- FortiGate : `execute log filter`, puis `execute log display` ; `dpd_failure` pour la cause, `tunnel-down` pour le bilan. Cisco : `crypto logging session`.
- `DELETE` est l'au revoir d'un tunnel fermé volontairement.
- `clear crypto session`, `reset ike sa`, `diagnose vpn ike gateway clear` : effacer les associations, pas la configuration.
:::
