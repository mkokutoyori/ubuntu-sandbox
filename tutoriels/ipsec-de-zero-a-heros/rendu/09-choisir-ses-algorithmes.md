## Choisir ses algorithmes

Jusqu'ici, je vous ai dicté les algorithmes : AES-256, SHA-256, groupe 14, et vous avez recopié sans protester. C'est très mal. La prochaine fois, ce ne sera pas moi qui dicterai, mais un partenaire pressé, un tutoriel de 2009 ou un équipement qui propose tout ce qu'il connaît. Il faut que **vous** sachiez dire non.

### Le menu, avec les plats périmés

Demandons à Kermaric ce qu'il sait faire. Le `?` d'IOS liste les choix possibles :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto isakmp policy 99
R-KERMARIC(config-isakmp)#encryption ?
  3des  Three key triple DES
  aes   AES - Advanced Encryption Standard
  des   DES - Data Encryption Standard (56 bit keys)
R-KERMARIC(config-isakmp)#hash ?
  md5     Message Digest 5
  sha     Secure Hash Standard
  sha256  Secure Hash Standard 2 (256 bit)
  sha384  Secure Hash Standard 2 (384 bit)
  sha512  Secure Hash Standard 2 (512 bit)
R-KERMARIC(config-isakmp)#group ?
  1   Diffie-Hellman group 1 (768 bit)
  14  Diffie-Hellman group 14 (2048 bit)
  15  Diffie-Hellman group 15 (3072 bit)
  16  Diffie-Hellman group 16 (4096 bit)
  19  Diffie-Hellman group 19 (256 bit ECP)
  2   Diffie-Hellman group 2 (1024 bit)
  20  Diffie-Hellman group 20 (384 bit ECP)
  21  Diffie-Hellman group 21 (521 bit ECP)
  24  Diffie-Hellman group 24 (2048 bit, 256 bit subgroup)
  5   Diffie-Hellman group 5 (1536 bit)
R-KERMARIC(config-isakmp)#exit
R-KERMARIC(config)#no crypto isakmp policy 99
R-KERMARIC(config)#end
*Dec 28 08:32:53.908: %SYS-5-CONFIG_I: Configured from console by console
```

Tout est là, le meilleur et le pire, sans la moindre étiquette. `des` y figure à côté d'`aes`, comme si l'un valait l'autre. Un routeur est un serveur de restaurant très poli : il vous apportera le poisson de la semaine dernière sans sourciller, si c'est ce que vous commandez.

### Ce que l'on jette

**DES** (1977). Une clé de 56 bits. En 1998, une machine construite pour l'occasion l'a cassée en 56 heures. Aujourd'hui, c'est l'affaire d'une location à l'heure. À jeter.

**3DES.** Trois fois DES à la suite. Plus solide, mais lent, et surtout il chiffre par petits blocs de 8 octets : au bout de quelques dizaines de gigaoctets sous une même clé, des blocs identiques finissent par apparaître et trahissent le contenu. À jeter.

**MD5** (1992). On sait fabriquer deux fichiers différents qui ont la même empreinte. Dans un HMAC, l'attaque ne s'applique pas directement, mais personne ne vous félicitera de l'avoir gardé. À jeter.

**SHA-1** (1995). Même maladie, déclarée en 2017 par une démonstration publique. On le tolère encore dans un HMAC, le temps de s'en débarrasser. À remplacer.

**Groupes Diffie-Hellman 1, 2 et 5.** Des nombres premiers de 768, 1 024 et 1 536 bits. Le premier a été cassé, le deuxième est à la portée d'un État, le troisième n'a plus de marge. À jeter. Le **24** s'annonce en 2 048 bits, mais sa construction a perdu la confiance des cryptographes ; laissez-le aussi.

::: error
Le pire n'est pas de *choisir* un algorithme périmé : c'est de le **laisser dans la liste** « au cas où ». Une négociation retient ce que les deux côtés acceptent. Ce que vous n'avez pas retiré peut, un jour, être retenu.
:::

### Ce que l'on garde

| Rôle | Très bien | Acceptable | À bannir |
|---|---|---|---|
| Chiffrement | AES-GCM (128 ou 256) | AES-CBC (128 ou 256) + HMAC | DES, 3DES |
| Intégrité | incluse dans GCM, HMAC-SHA-256, 384, 512 | — | MD5, SHA-1 |
| Diffie-Hellman | 19, 20, 21 (courbes), 15, 16 | 14 | 1, 2, 5, 24 |
| Version | IKEv2 | IKEv1 mode principal | IKEv1 mode agressif |

Ne me croyez pas sur parole. Trois documents font autorité, et vous pourrez les citer en réunion :

- la **RFC 8221** dit quels algorithmes ESP doit, devrait ou ne doit plus utiliser ;
- la **RFC 8247** fait la même chose pour IKEv2 ;
- en France, l'**ANSSI** publie des *Recommandations de sécurité relatives à IPsec*. C'est court, c'est en français, et c'est ce que l'auditeur aura sous le bras.

### Quel groupe Diffie-Hellman ?

Une chaîne vaut son maillon le plus faible. Chiffrer en AES-256 avec une clé négociée en groupe 2, c'est mettre une porte de coffre-fort sur une cabane. Voici la solidité approximative de chaque groupe, comparée à celle d'une clé symétrique :

| Groupe | Nature | Octets envoyés | Équivaut à une clé de |
|---|---|---|---|
| 2 | premier de 1 024 bits | 128 | 80 bits |
| 14 | premier de 2 048 bits | 256 | 112 bits |
| 15 | premier de 3 072 bits | 384 | 128 bits |
| 19 | courbe elliptique, 256 bits | 64 | 128 bits |
| 20 | courbe elliptique, 384 bits | 96 | 192 bits |

La ligne 19 vaut le détour : **plus solide** que le groupe 14, avec quatre fois moins d'octets et beaucoup moins de calcul. C'est la magie des **courbes elliptiques**. Le principe est celui de nos farines mélangées, facile dans un sens et désespérant dans l'autre ; seul le mélangeur a changé.

Le groupe 14 reste honorable, mais les 2 048 bits ne sont plus recommandés au-delà de 2030. Un tunnel vit souvent dix ans. Faites le calcul.

### PFS : ne pas mettre tous ses œufs dans la même négociation

Rappelez-vous : la phase 1 fait un Diffie-Hellman, et la phase 2 tire ses clés du secret obtenu. Pendant huit heures, tous les tunnels découlent donc du **même** secret. Si quelqu'un met la main dessus un jour, il ouvre les huit heures.

Le **PFS** (*Perfect Forward Secrecy*, « confidentialité persistante ») corrige cela en refaisant un Diffie-Hellman **à chaque phase 2**. Chaque tunnel a son propre secret, sans parenté avec les autres. Le prix : quelques millisecondes par heure. Activons-le entre Kermaric et Ancelin, d'abord à Kermaric :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto map MOULINS 10 ipsec-isakmp
R-KERMARIC(config-crypto-map)#set pfs group14
R-KERMARIC(config-crypto-map)#end
*Dec 28 08:33:13.908: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
R-KERMARIC#clear crypto session
*Dec 28 08:33:13.908: %CRYPTO-5-IKMP_SA_NOT_AUTH: IKE SA deleted with peer 203.0.113.2 (manual)
```

Tentons alors un appel depuis Ancelin, qui n'est au courant de rien :

```console
root@pc-ancelin:~# ping -c 2 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.

--- 10.20.0.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

::: question
Encore une demi-panne ?
:::

Encore une, et de la même famille que l'énigme du matin. Kermaric **exige** désormais le PFS ; Ancelin ne le propose pas ; Kermaric refuse. Dans l'autre sens, Kermaric le proposerait et Ancelin s'en accommoderait. Conclusion : le PFS, comme tout le reste, se règle **des deux côtés**.

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ipsec policy MOULINS 10 isakmp
[R-ANCELIN-ipsec-policy-MOULINS-10]pfs dh-group14
[R-ANCELIN-ipsec-policy-MOULINS-10]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

```ios
R-KERMARIC#clear crypto session
*Dec 28 08:34:15.408: %CRYPTO-5-IKMP_SA_NOT_AUTH: IKE SA deleted with peer 203.0.113.14 (manual)
```

Que voit-on passer ? Comparons les tailles des neuf messages :

```console
root@ecoute:~# tcpdump -i eth0 -n -w pfs.pcap udp port 500 &
[1] 68
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> ping -n 1 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 10.30.0.10: bytes=32 time=<1ms TTL=62

Ping statistics for 10.30.0.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 9 packets captured
9 packets received by filter
0 packets dropped by kernel
tcpdump -n -v -r pfs.pcap | grep -o 'length [0-9]*' | tail -n 9 | nl
reading from file pfs.pcap, link-type EN10MB (Ethernet), snapshot length 262144
     1	length 152
     2	length 152
     3	length 400
     4	length 400
     5	length 104
     6	length 104
     7	length 472
     8	length 472
     9	length 104
[1]+  Done                    tcpdump -i eth0 -n -w pfs.pcap udp port 500
```

Les messages 7 et 8, ceux du mode rapide, faisaient 216 octets au chapitre 7. Ils en font **472** : exactement 256 de plus, une valeur Diffie-Hellman du groupe 14. Même chiffré, un message en dit long par sa taille.

```ios
R-KERMARIC#show crypto ipsec sa peer 203.0.113.14 | include PFS
     PFS (Y/N): Y, DH group: group14
```

### GCM : chiffrer et sceller d'un seul geste

Avec AES-CBC, chaque paquet est traité deux fois : une fois pour chiffrer, une fois pour sceller. **AES-GCM** fait les deux en une seule passe. C'est plus rapide, les processeurs l'accélèrent, et il y a moins d'octets à transporter. On parle de chiffrement **authentifié** (AEAD, *Authenticated Encryption with Associated Data*).

Offrons-le au tunnel Tréval – Kermaric, avec le groupe 19 et le PFS. D'abord Tréval :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-KERMARIC"
FGT-TREVAL (VPN-KERMARIC) # set proposal aes256-sha384
FGT-TREVAL (VPN-KERMARIC) # set dhgrp 19
FGT-TREVAL (VPN-KERMARIC) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-KERMARIC-P2"
FGT-TREVAL (VPN-KERMARIC-P2) # set proposal aes256gcm
FGT-TREVAL (VPN-KERMARIC-P2) # set pfs enable
FGT-TREVAL (VPN-KERMARIC-P2) # set dhgrp 19
FGT-TREVAL (VPN-KERMARIC-P2) # next
FGT-TREVAL (phase2-interface) # end
```

Puis Kermaric :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto ikev2 proposal PROP-MOULINS
R-KERMARIC(config-ikev2-proposal)#integrity sha384
R-KERMARIC(config-ikev2-proposal)#group 19
R-KERMARIC(config-ikev2-proposal)#exit
R-KERMARIC(config)#crypto ipsec transform-set AES256-GCM esp-gcm 256
R-KERMARIC(cfg-crypto-trans)#mode tunnel
R-KERMARIC(cfg-crypto-trans)#exit
R-KERMARIC(config)#crypto map MOULINS 20 ipsec-isakmp
R-KERMARIC(config-crypto-map)#set transform-set AES256-GCM
R-KERMARIC(config-crypto-map)#set pfs group19
R-KERMARIC(config-crypto-map)#end
*Dec 28 08:36:15.408: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
R-KERMARIC#clear crypto session
*Dec 28 08:36:15.408: %CRYPTO-5-IKMP_SA_NOT_AUTH: IKE SA deleted with peer 203.0.113.14 (manual)
```

Il n'y a pas de `hmac` dans ce transform-set, et ce n'est pas un oubli : GCM porte son sceau en lui. Vous remarquerez aussi que nous gardons `aes-cbc-256` et passons à SHA-384 pour la **négociation** elle-même. Les deux choix, phase 1 et phase 2, sont indépendants.

```fortios
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-KERMARIC
```

Mettons les deux recettes côte à côte. Le même `ping`, une fois depuis Tréval (GCM), une fois depuis Ancelin (CBC) :

```console
root@ecoute:~# tcpdump -i eth0 -n -w gcm.pcap esp &
[1] 78
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@srv-erp:~# ping -c 2 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
64 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.016 ms
64 bytes from 10.20.0.10: icmp_seq=2 ttl=126 time=0.016 ms

--- 10.20.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.016/0.016/0.016/0.000 ms
```

```console
root@pc-ancelin:~# ping -c 2 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
64 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.098 ms
64 bytes from 10.20.0.10: icmp_seq=2 ttl=126 time=0.015 ms

--- 10.20.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.015/0.056/0.098/0.041 ms
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 8 packets captured
8 packets received by filter
0 packets dropped by kernel
tcpdump -n -r gcm.pcap
reading from file gcm.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:37:15.408686 IP 203.0.113.2 > 203.0.113.10: ESP(spi=0xa38e6bca,seq=0x1), length 120
08:37:15.408693 IP 203.0.113.10 > 203.0.113.2: ESP(spi=0xc073d7de,seq=0x1), length 120
08:37:16.408702 IP 203.0.113.2 > 203.0.113.10: ESP(spi=0xa38e6bca,seq=0x2), length 120
08:37:16.408709 IP 203.0.113.10 > 203.0.113.2: ESP(spi=0xc073d7de,seq=0x2), length 120
08:37:36.408820 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0xa746e27f,seq=0x1), length 136
08:37:36.408828 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0x076bea67,seq=0x1), length 136
08:37:37.408836 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0xa746e27f,seq=0x2), length 136
08:37:37.408843 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0x076bea67,seq=0x2), length 136
[1]+  Done                    tcpdump -i eth0 -n -w gcm.pcap esp
```

**120** octets contre **136**, pour un même `ping` de 84. D'où viennent les 16 octets gagnés ? D'un vecteur d'initialisation plus court (8 au lieu de 16), et d'un remplissage plus fin (GCM n'exige pas de compléter des blocs de 16 octets). Sur des petits paquets, de la voix par exemple, la différence se sent.

```ios
R-KERMARIC#show crypto ikev2 sa
 IPv4 Crypto IKEv2  SA

Tunnel-id Local                 Remote                fvrf/ivrf            Status
1         203.0.113.10/500      203.0.113.2/500       none/none            READY
      Encr: AES-CBC, keysize: 256, PRF: SHA384, Hash: SHA384, DH Grp:19, Auth sign: PSK, Auth verify: PSK
      Life/Active Time: 3600/102 sec

 IPv6 Crypto IKEv2  SA
R-KERMARIC#show crypto ipsec sa peer 203.0.113.2 | include PFS|transform|IV|mtu
     plaintext mtu 1446, path mtu 1500, ip mtu 1500, ip mtu idb GigabitEthernet0/0
     PFS (Y/N): Y, DH group: group19
        transform: esp-gcm 256 ,
        IV size: 8 bytes
        Status: ACTIVE(ACTIVE)
        transform: esp-gcm 256 ,
        IV size: 8 bytes
        Status: ACTIVE(ACTIVE)
```

`DH Grp:19`, `PFS: Y`, `esp-gcm 256`, `IV size: 8 bytes`. Et `plaintext mtu` a gagné huit octets ; patience, le chapitre 14 arrive.

::: warning
GCM a une exigence absolue : ne **jamais** utiliser deux fois le même vecteur d'initialisation avec la même clé. Les équipements s'en chargent en utilisant un compteur. C'est une raison de plus de renouveler les clés, et de ne jamais en installer « à la main ».
:::

### Et les durées de vie ?

Les valeurs courantes, qui conviennent à presque tout le monde :

- phase 1 (IKE SA) : de 8 à 24 heures ;
- phase 2 (Child SA) : 1 heure, ou un volume de données.

Plus court n'est pas « plus sûr » : c'est plus de négociations, donc plus d'occasions de panne. Nous verrons le renouvellement à l'œuvre au prochain chapitre.

### Notre feuille, version 2

Voici la recette que je vous propose d'afficher au mur :

::: remember
**IKEv2, AES-256 et SHA-256 (ou mieux) pour la négociation, AES-256-GCM pour ESP, groupe 19 ou 20, PFS activé, une clé pré-partagée longue et aléatoire par tunnel, ou un certificat. Et rien d'autre dans la liste.**
:::

### Exercice : la fiche du partenaire

*Sans terminal.* Un transporteur veut se raccorder aux Moulins. Il envoie ceci, avec la mention « configuration standard, éprouvée depuis 2008 » :

| Paramètre | Valeur |
|---|---|
| Version | IKEv1, mode agressif |
| Phase 1 | 3DES, MD5, groupe 2, 86 400 s |
| Clé pré-partagée | `transport` |
| Phase 2 | 3DES, HMAC-MD5, 28 800 s |
| PFS | non |

1. Relevez ce qui ne va pas, du plus grave au moins grave.
2. Il répond : « De toute façon, tout cela est chiffré, personne ne peut le lire. » Que lui répondez-vous ?
3. Son matériel ne connaît pas GCM ni les courbes elliptiques. Que lui proposez-vous d'acceptable ?

#### Correction

**1.** Le plus grave est la **combinaison** mode agressif et clé `transport` : l'empreinte de la clé passe en clair, et le mot est dans tous les dictionnaires. Un curieux est entré dans l'heure, sans rien « casser ». Viennent ensuite le groupe 2, puis 3DES et MD5. L'absence de PFS aggrave le tout : un secret de phase 1 perdu ouvre 24 heures de trafic. Quant aux durées, huit heures en phase 2 avec 3DES, c'est long : beaucoup de données sous une même clé.

**2.** Qu'un enregistrement se conserve. Ce que l'on ne sait pas lire aujourd'hui se range sur un disque, et se relit dans dix ans, quand les machines auront progressé. La vraie question n'est pas « peut-on lire cela maintenant ? », mais « combien de temps cela doit-il rester secret ? ». La recette de 1902 tient depuis plus d'un siècle.

**3.** Tout matériel correct, même ancien, connaît AES-256, SHA-256 et le groupe 14. Donc : IKEv1 en mode principal si IKEv2 lui manque, AES-256, SHA-256, groupe 14, PFS en groupe 14, une heure en phase 2, et une clé de trente caractères tirée au hasard. Si même cela est impossible, ce n'est pas un problème de configuration, c'est un problème d'achat.

::: summary
- À jeter : **DES, 3DES, MD5, SHA-1**, groupes **1, 2, 5, 24**, mode agressif.
- À préférer : **AES-GCM**, SHA-256 et plus, groupes **19, 20, 21**. Le groupe 14 est acceptable, avec une date de péremption.
- Retirez de la liste ce que vous ne voulez pas : tout ce qui est proposé peut être retenu.
- **PFS** : un nouveau Diffie-Hellman à chaque phase 2. À régler des deux côtés.
- **GCM** chiffre et scelle d'un seul geste, avec moins d'octets : 120 contre 136 pour un `ping`.
- Références : RFC 8221, RFC 8247, guide IPsec de l'ANSSI.
:::
