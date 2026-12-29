## Notre premier tunnel

Cinq chapitres sans avoir creusé le moindre mètre : je sais, vous commencez à trouver le temps long. Mais regardez le chemin parcouru. Vous savez ce que voit un espion, vous savez chiffrer, sceller, vous mettre d'accord en public et prouver qui vous êtes. Vous avez même fabriqué un paquet ESP à la main. Le terrain est prêt.

Aujourd'hui, on relie deux moulins. **Kermaric**, qui envoie le froment, et **Ancelin**, qui envoie le petit épeautre. Un Cisco d'un côté, un Huawei de l'autre. Deux marques, deux accents, un seul tunnel : autant commencer par le vrai test.

À la fin du chapitre, `PC-KERMARIC` parlera à `PC-ANCELIN` comme s'ils étaient dans la même pièce, et `ECOUTE` n'y comprendra plus rien.

### Le cahier des charges

Un tunnel se prépare sur le papier. Les deux passerelles doivent être d'accord sur **tout**, et l'expérience montre que deux personnes qui configurent chacune leur côté « de tête » ne sont d'accord sur rien. Voici donc notre feuille, celle que l'on remplit *avant* d'ouvrir un terminal :

| | Kermaric | Ancelin |
|---|---|---|
| Passerelle | `203.0.113.10` | `203.0.113.14` |
| Réseau à protéger | `10.20.0.0/24` | `10.30.0.0/24` |
| **Phase 1** (le bureau) | IKEv1, mode principal | *idem* |
| Chiffrement, hachage | AES-256, SHA-256 | *idem* |
| Diffie-Hellman | groupe 14 | *idem* |
| Authentification | clé pré-partagée `Meule-Bise-1187` | *idem* |
| Durée de vie | 28 800 s (8 h) | *idem* |
| **Phase 2** (le tunnel) | ESP, mode tunnel | *idem* |
| Chiffrement, sceau | AES-256, HMAC-SHA-256 | *idem* |

La colonne de droite est ennuyeuse à mourir. C'est la preuve que la feuille est bonne : tout ce qui n'est pas une adresse doit être **identique**, et les adresses doivent être **en miroir**.

::: question
IKEv1 ? Vous disiez au chapitre précédent qu'il fallait préférer IKEv2 !
:::

Et je le maintiens. Mais IKEv1 est encore dans la moitié des locaux techniques du monde, et surtout, il **montre** mieux son travail : deux phases bien séparées, des états qui portent un nom. C'est la voiture à boîte manuelle de l'auto-école. Nous passerons à IKEv2 au chapitre 8, et vous apprécierez d'autant plus.

### Kermaric : la phase 1

Ouvrez `R-KERMARIC`. Chez Cisco, les réglages de la phase 1 forment une **politique ISAKMP** (*ISAKMP policy*) :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto isakmp policy 10
R-KERMARIC(config-isakmp)#encryption aes 256
R-KERMARIC(config-isakmp)#hash sha256
R-KERMARIC(config-isakmp)#authentication pre-share
R-KERMARIC(config-isakmp)#group 14
R-KERMARIC(config-isakmp)#lifetime 28800
R-KERMARIC(config-isakmp)#exit
R-KERMARIC(config)#crypto isakmp key Meule-Bise-1187 address 203.0.113.14
R-KERMARIC(config)#end
*Dec 28 08:01:08.005: %SYS-5-CONFIG_I: Configured from console by console
```

Vous reconnaissez la feuille, ligne par ligne :

- `crypto isakmp policy 10` ouvre la politique numéro 10. Un routeur peut en avoir plusieurs ; il les propose de la plus petite à la plus grande, et l'autre côté choisit la première qui lui convient. Numérotez de dix en dix, vous serez content de pouvoir en glisser une au milieu ;
- `encryption aes 256`, `hash sha256`, `group 14`, `lifetime 28800` : le chiffrement, le hachage, le groupe Diffie-Hellman, la durée ;
- `authentication pre-share` : on se reconnaîtra grâce à une clé pré-partagée ;
- `crypto isakmp key … address …` : la clé, et **pour qui**. Elle est rangée à part, hors de la politique, parce qu'elle dépend du correspondant.

```ios
R-KERMARIC#show crypto isakmp policy
Global IKE policy
Protection suite of priority 10
	encryption algorithm:   AES - Advanced Encryption Standard (256 bit keys).
	hash algorithm:         Secure Hash Standard 2 (256 bit)
	authentication method:  Pre-Shared Key
	Diffie-Hellman group:   #14 (2048 bit)
	lifetime:               28800 seconds, no volume limit
```

`#14 (2048 bit)`, `AES (256 bit keys)`. Une minute de relecture ici en épargne trente plus tard.

::: warning
Si vous oubliez une ligne, IOS ne dit rien : il prend une valeur par défaut. Et les siennes datent du siècle dernier : DES, SHA-1, groupe 1. Écrivez **toujours** toutes les lignes, même celles que vous croyez connaître.
:::

### Kermaric : la phase 2

Pour la phase 2, il faut trois pièces, et une quatrième pour les tenir ensemble.

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto ipsec transform-set AES256-SHA256 esp-aes 256 esp-sha256-hmac
R-KERMARIC(cfg-crypto-trans)#mode tunnel
R-KERMARIC(cfg-crypto-trans)#exit
R-KERMARIC(config)#ip access-list extended KERMARIC-ANCELIN
R-KERMARIC(config-ext-nacl)#permit ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#exit
```

- Le **transform-set** dit *comment* protéger : ESP, AES-256 (`esp-aes 256`) et un sceau HMAC-SHA-256 (`esp-sha256-hmac`), en mode tunnel. C'est un simple nom donné à une recette ;
- la **liste d'accès** (*access-list*, ou ACL) dit *quoi* protéger : de `10.20.0.0` vers `10.30.0.0`. C'est notre **sélecteur** du chapitre 5, une ligne du règlement, la SPD. Le `0.0.0.255` est un masque à l'envers, une coquetterie de Cisco : lisez « les 256 adresses de ce réseau ».

::: question
Une liste d'accès, ce n'est pas fait pour bloquer du trafic ?
:::

D'habitude, si. Mais ici elle change de métier. `permit` ne veut pas dire « laisse passer », il veut dire « **protège** ». Ce qui n'est pas dans la liste n'est pas bloqué : il part en clair, comme avant. On l'appelle la **crypto ACL**, pour ne pas la confondre avec sa sœur.

Et maintenant, la pièce qui assemble les autres, la **crypto map** :

```ios
R-KERMARIC(config)#crypto map MOULINS 10 ipsec-isakmp
R-KERMARIC(config-crypto-map)#set peer 203.0.113.14
R-KERMARIC(config-crypto-map)#set transform-set AES256-SHA256
R-KERMARIC(config-crypto-map)#match address KERMARIC-ANCELIN
R-KERMARIC(config-crypto-map)#exit
R-KERMARIC(config)#interface GigabitEthernet0/0
R-KERMARIC(config-if)#crypto map MOULINS
R-KERMARIC(config-if)#end
*Dec 28 08:02:08.005: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
```

Lisez-la comme une phrase : « dans la carte `MOULINS`, à la ligne 10, pour parler à `203.0.113.14`, utilise la recette `AES256-SHA256`, et protège ce que décrit `KERMARIC-ANCELIN` ». Puis on la **pose sur l'interface** qui regarde Internet. C'est ce dernier geste qui met tout en service.

```ios
R-KERMARIC#show crypto map
Crypto Map "MOULINS" 10 ipsec-isakmp
	Peer = 203.0.113.14
	Extended IP access list KERMARIC-ANCELIN
	    access-list KERMARIC-ANCELIN permit ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255
	Current peer: 203.0.113.14
	Security association lifetime: 4608000 kilobytes/3600 seconds
	PFS (Y/N): N
	Transform sets={
		AES256-SHA256: { esp-aes 256 esp-sha256-hmac } ,
	}
	Interfaces using crypto map MOULINS:
		GigabitEthernet0/0
```

::: remember
Une crypto map qui n'est posée sur aucune interface est parfaite, relue, sauvegardée, et ne sert à rien. Vérifiez toujours la dernière ligne : `Interfaces using crypto map`.
:::

### Ancelin : la même chose, avec l'accent

Ouvrez `R-ANCELIN`, et gardez la feuille sous les yeux. La phase 1 :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike proposal 10
[R-ANCELIN-ike-proposal-10]encryption-algorithm aes-256
[R-ANCELIN-ike-proposal-10]authentication-algorithm sha2-256
[R-ANCELIN-ike-proposal-10]authentication-method pre-share
[R-ANCELIN-ike-proposal-10]dh group14
[R-ANCELIN-ike-proposal-10]sa duration 28800
[R-ANCELIN-ike-proposal-10]quit
[R-ANCELIN]ike peer KERMARIC
[R-ANCELIN-ike-peer-KERMARIC]undo version 2
[R-ANCELIN-ike-peer-KERMARIC]exchange-mode main
[R-ANCELIN-ike-peer-KERMARIC]pre-shared-key cipher Meule-Bise-1187
[R-ANCELIN-ike-peer-KERMARIC]ike-proposal 10
[R-ANCELIN-ike-peer-KERMARIC]remote-address 203.0.113.10
[R-ANCELIN-ike-peer-KERMARIC]quit
```

Huawei range la même chose en deux tiroirs :

- l'**`ike proposal`**, ce sont les algorithmes : l'équivalent exact de l'`isakmp policy`. Attention à `authentication-algorithm`, qui désigne ici le **hachage**, et à `authentication-method`, qui désigne la clé pré-partagée. Les deux noms se ressemblent, et tout le monde se fait avoir une fois ;
- l'**`ike peer`**, c'est le correspondant : son adresse, sa clé, la proposition à utiliser. `undo version 2` interdit IKEv2 avec lui, et `exchange-mode main` choisit le mode principal. Ne sautez pas cette ligne : laissé à lui-même, un routeur Huawei **ouvre** en IKEv2, et Kermaric, qui n'a que de l'IKEv1 à proposer aujourd'hui, ne saurait pas répondre.

Puis la phase 2, les trois mêmes pièces et leur assemblage :

```vrp
[R-ANCELIN]acl number 3000
[R-ANCELIN-acl-adv-3000]rule 5 permit ip source 10.30.0.0 0.0.0.255 destination 10.20.0.0 0.0.0.255
[R-ANCELIN-acl-adv-3000]quit
[R-ANCELIN]ipsec proposal AES256-SHA256
[R-ANCELIN-ipsec-proposal-AES256-SHA256]encapsulation-mode tunnel
[R-ANCELIN-ipsec-proposal-AES256-SHA256]transform esp
[R-ANCELIN-ipsec-proposal-AES256-SHA256]esp authentication-algorithm sha2-256
[R-ANCELIN-ipsec-proposal-AES256-SHA256]esp encryption-algorithm aes-256
[R-ANCELIN-ipsec-proposal-AES256-SHA256]quit
[R-ANCELIN]ipsec policy MOULINS 10 isakmp
[R-ANCELIN-ipsec-policy-MOULINS-10]security acl 3000
[R-ANCELIN-ipsec-policy-MOULINS-10]ike-peer KERMARIC
[R-ANCELIN-ipsec-policy-MOULINS-10]proposal AES256-SHA256
[R-ANCELIN-ipsec-policy-MOULINS-10]quit
[R-ANCELIN]interface GigabitEthernet0/0/0
[R-ANCELIN-GigabitEthernet0/0/0]ipsec policy MOULINS
[R-ANCELIN-GigabitEthernet0/0/0]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

- `acl number 3000` : le sélecteur. **En miroir** : la source est maintenant `10.30.0.0`, la destination `10.20.0.0` ;
- `ipsec proposal` : la recette, l'équivalent du transform-set ;
- `ipsec policy MOULINS 10 isakmp` : l'assemblage, l'équivalent de la crypto map. Et, là aussi, on la pose sur l'interface.

Relisons en regard de la feuille :

```vrp
<R-ANCELIN>display ike proposal number 10
Number of IKE Proposals: 1

-------------------------------------------
 IKE Proposal: 10
  Authentication method      : pre-shared
  Authentication algorithm   : SHA2-256
  Encryption algorithm       : AES-CBC-256
  DH group                   : MODP-2048
  SA duration                : 28800
  PRF                        : PRF-HMAC-SHA2-256
-------------------------------------------
<R-ANCELIN>display ipsec policy
===========================================
IPSec policy group: "MOULINS"
Using interface: GigabitEthernet0/0/0
===========================================

    Sequence number: 10
    Security data flow: 3000
    Peer name    :  KERMARIC
    Perfect forward secrecy: None
    Proposal name:  AES256-SHA256
    IPSec SA local duration(time based): 3600 seconds
    IPSec SA local duration(traffic based): 1843200 kilobytes
    Anti-replay window size     : 64
    SA trigger mode: Automatic
    Route inject: None
    Qos pre-classify: Disable
    Qos group: -
```

`MODP-2048` est l'autre nom du groupe 14 : un nombre premier de 2 048 bits. Tout concorde.

### Et… rien

Le tunnel est-il monté ? Allons voir à Kermaric :

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status

IPv6 Crypto ISAKMP SA
R-KERMARIC#show crypto ipsec sa
No IPSec SAs established.
```

Deux listes vides. Pas de panique ! Rappelez-vous le schéma du règlement : tant que personne n'a rien à dire, IKE dort. Un tunnel de ce genre ne se monte pas quand on le configure, il se monte **quand quelqu'un en a besoin**. On parle de trafic **intéressant** (*interesting traffic*) : celui qui correspond à la crypto ACL.

Il nous faut donc du trafic. Mais avant cela, invitons un spectateur.

### Le moment de vérité

Sur `ECOUTE`, le magnétophone :

```console
root@ecoute:~# tcpdump -i eth0 -n -w premier.pcap ip &
[1] 80
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

À Kermaric, sur le poste Windows, on appelle Ancelin. C'est le `ping` qui échouait au chapitre 2, celui auquel l'opérateur répondait « jamais entendu parler » :

```powershell
PS C:\Users\User> ping -n 4 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62

Ping statistics for 10.30.0.10:
    Packets: Sent = 4, Received = 4, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

::: remember
Quatre réponses. Prenez le temps de savourer. Deux moulins, deux marques, un Internet hostile au milieu, et `10.20.0.10` parle à `10.30.0.10`.
:::

Aucun paquet perdu, même le premier : le routeur du simulateur le fait patienter pendant la négociation. Sur du vrai matériel, le premier `ping` est presque toujours sacrifié, parfois les deux premiers. Ne concluez jamais à une panne sur un `Request timed out` isolé.

Et l'espion ?

```console
root@ecoute:~# kill %1
root@ecoute:~# 17 packets captured
17 packets received by filter
0 packets dropped by kernel
tcpdump -n -r premier.pcap
reading from file premier.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:04:28.005990 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
08:04:28.005996 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident
08:04:28.006008 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
08:04:28.006021 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident
08:04:28.006028 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident[E]
08:04:28.006032 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident[E]
08:04:28.006039 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I oakley-quick[E]
08:04:28.006047 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 2/others R oakley-quick[E]
08:04:28.006052 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 2/others I oakley-quick[E]
08:04:28.006056 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0x454a44fd,seq=0x1), length 104
08:04:28.006065 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0xae36e3fc,seq=0x1), length 104
08:04:28.006071 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0x454a44fd,seq=0x2), length 104
08:04:28.006077 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0xae36e3fc,seq=0x2), length 104
08:04:28.006083 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0x454a44fd,seq=0x3), length 104
08:04:28.006090 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0xae36e3fc,seq=0x3), length 104
08:04:28.006096 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0x454a44fd,seq=0x4), length 104
08:04:28.006102 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0xae36e3fc,seq=0x4), length 104
[1]+  Done                    tcpdump -i eth0 -n -w premier.pcap ip
```

C'est la plus belle capture du livre jusqu'ici. Elle se lit en deux temps.

**Neuf messages `isakmp`**, sur le port 500. Six en `phase 1`, trois en `phase 2/others`. `I` désigne l'initiateur, celui qui a appelé (Kermaric) ; `R` celui qui répond (*responder*). Et regardez apparaître le petit `[E]` au cinquième message : *encrypted*. C'est l'instant précis où Diffie-Hellman a fait son œuvre. À partir de là, même la négociation est chiffrée. Le chapitre suivant est tout entier consacré à ces neuf lignes.

**Puis les paquets `ESP`.** Le SPI, le numéro de séquence qui avance d'une unité, la longueur. Vous connaissez ces huit octets par cœur, vous les avez écrits à la main. Remarquez les **deux** SPI : un pour chaque sens.

Et maintenant, cherchez dans cette capture un `ICMP`, une adresse en `10.`, le nom d'un poste. Rien. L'espion sait que Kermaric et Ancelin se parlent, à quelle heure, et avec des paquets de 104 octets. Point final.

### Lire l'état du tunnel, côté Cisco

Quatre réponses à un `ping` prouvent que ça marche. Un professionnel veut savoir *comment*. La phase 1 d'abord :

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
203.0.113.14    203.0.113.10    QM_IDLE        1001    ACTIVE

IPv6 Crypto ISAKMP SA
```

`QM_IDLE` : *Quick Mode, idle*. Traduction : le bureau est ouvert, les négociateurs sont assis, et ils n'ont rien à faire. C'est **le bon état**, et le seul. Tous les autres noms que vous pourriez lire dans cette colonne sont des pannes, ou des négociations en cours ; nous les verrons au chapitre 7.

La phase 2 ensuite. Voici la commande que vous taperez le plus souvent de votre vie :

```ios
R-KERMARIC#show crypto ipsec sa
interface: GigabitEthernet0/0
    Crypto map tag: MOULINS, local addr 203.0.113.10

   protected vrf: (none)
   local  ident (addr/mask/prot/port): (10.20.0.0/255.255.255.0/0/0)
   remote ident (addr/mask/prot/port): (10.30.0.0/255.255.255.0/0/0)
   current_peer 203.0.113.14 port 500
     PERMIT, flags={origin_is_acl,}
    #pkts encaps: 4, #pkts encrypt: 4, #pkts digest: 4
    #pkts decaps: 4, #pkts decrypt: 4, #pkts verify: 4
    #pkts compressed: 0, #pkts decompressed: 0
    #pkts not compressed: 0, #pkts compr. failed: 0
    #pkts not decompressed: 0, #pkts decompress failed: 0
    #send errors 0, #recv errors 0

     local crypto endpt.: 203.0.113.10, remote crypto endpt.: 203.0.113.14
     plaintext mtu 1438, path mtu 1500, ip mtu 1500, ip mtu idb GigabitEthernet0/0
     current outbound spi: 0x454A44FD(1162495229)
     PFS (Y/N): N, DH group: none

     inbound esp sas:
      spi: 0xAE36E3FC(2922832892)
        transform: esp-256-aes esp-sha256-hmac ,
        in use settings ={Tunnel, }
        conn id: 1, flow_id: SW:1, sibling_flags 80000040, crypto map: MOULINS
        sa timing: remaining key lifetime (k/sec): (1843199/3540)
        IV size: 16 bytes
        replay detection support: Y
        Status: ACTIVE(ACTIVE)

     inbound ah sas:

     inbound pcp sas:

     outbound esp sas:
      spi: 0x454A44FD(1162495229)
        transform: esp-256-aes esp-sha256-hmac ,
        in use settings ={Tunnel, }
        conn id: 2, flow_id: SW:2, sibling_flags 80000040, crypto map: MOULINS
        sa timing: remaining key lifetime (k/sec): (1843199/3540)
        IV size: 16 bytes
        replay detection support: Y
        Status: ACTIVE(ACTIVE)

     outbound ah sas:

     outbound pcp sas:
```

Elle est bavarde, mais vous connaissez déjà presque tout. Lisez-la par morceaux :

- `local ident` et `remote ident` : les **sélecteurs** négociés. De tel réseau, vers tel réseau ;
- `#pkts encaps` et `#pkts decaps` : les paquets mis sous enveloppe, et ceux qu'on en a sortis. Quatre et quatre ;
- `plaintext mtu 1438` : la taille du plus gros paquet que l'on peut confier au tunnel. Pourquoi pas 1 500 ? Le chapitre 14 y est consacré ;
- `inbound esp sas`, `outbound esp sas` : nos **deux** SA, une par sens, avec leur SPI. Ce sont ceux de la capture ;
- `remaining key lifetime` : ce qu'il leur reste à vivre, en kilo-octets et en secondes. Une heure par défaut.

::: remember
Dans `show crypto ipsec sa`, regardez **d'abord** les deux compteurs. `encaps` monte et `decaps` reste à zéro : vous parlez, personne ne répond. Les deux restent à zéro : rien n'entre dans le tunnel, le problème est chez vous. Les deux montent : le tunnel va bien, cherchez ailleurs.
:::

### Lire l'état du tunnel, côté Huawei

```vrp
<R-ANCELIN>display ike sa
IKE SA information :
    Conn-ID       Peer            VPN   Flag(s)   Phase   RemoteType  RemoteID
  ----------------------------------------------------------------------------------
    1             203.0.113.10:500      RD|A      v1:2    IP          203.0.113.10
    1001          203.0.113.10:500      RD|A      v1:1    IP          203.0.113.10

   Number of IKE SA : 2
  ----------------------------------------------------------------------------------

  Flag Description:
  RD--READY   ST--STAYALIVE   RL--REPLACED   FD--FADING   TO--TIMEOUT
  HRT--HEARTBEAT   LKG--LAST KNOWN GOOD SEQ NO.   BCK--BACKED UP
  M--ACTIVE   S--STANDBY   A--ALONE  NEG--NEGOTIATING
```

Une ligne par association. Dans la colonne `Phase`, `v1:1` est la phase 1 d'IKEv1, `v1:2` la phase 2. Les drapeaux disent `RD` pour *ready*, prête, et `A` pour *alone*, seule : ce routeur n'a pas de jumeau de secours. Si vous lisez `RD`, tout va bien.

```vrp
<R-ANCELIN>display ipsec sa
ipsec sa information:
===============================
Interface: GigabitEthernet0/0/0
===============================
 -----------------------------
  IPSec policy name: "MOULINS"
  Sequence number  : 10
  Acl group        : 3000
  Acl rule         : 5
  Mode             : ISAKMP
  -----------------------------
    Connection ID     : 1
    Encapsulation mode: Tunnel
    Holding time      : 0d 0h 1m 40s
    Tunnel local      : 203.0.113.14:500
    Tunnel remote     : 203.0.113.10:500
    Flow source       : 10.30.0.0/255.255.255.0 0/0
    Flow destination  : 10.20.0.0/255.255.255.0 0/0

    [Outbound ESP SAs]
      SPI: 2922832892 (0xae36e3fc)
      Proposal: ESP-ENCRYPT-AES-256 SHA2-256-128
      SA remaining key duration (kilobytes/sec): 1843199/3500
      Outpacket count       : 4
      Outpacket encap count : 4
      Outpacket drop count  : 0
      Slice Failure: 0
      Max sent sequence-number: 4
      UDP encapsulation used for NAT traversal: N

    [Inbound ESP SAs]
      SPI: 1162495229 (0x454a44fd)
      Proposal: ESP-ENCRYPT-AES-256 SHA2-256-128
      SA remaining key duration (kilobytes/sec): 1843199/3500
      Inpacket count        : 4
      Inpacket decap count  : 4
      Inpacket drop count   : 0
      Authentication Failure: 0
      Replay Failure: 0
      Decrypt Check Failure: 0
      Max received sequence-number: 4
      UDP encapsulation used for NAT traversal: N
      Anti-replay : Enable
      Anti-replay window size: 64
```

Comparez avec le Cisco. Les SPI sont les mêmes, **croisés** : ce qui est `Outbound` à Ancelin est `inbound` à Kermaric. Les compteurs concordent. Et trois lignes précieuses, `Authentication Failure`, `Replay Failure`, `Decrypt Check Failure`, vous diraient si des paquets avaient été refusés pour un mauvais sceau, un rejeu, ou un contenu illisible.

### Le piège du ping depuis le routeur

Un dernier avertissement, parce qu'il fait perdre une heure à chaque débutant. Le tunnel fonctionne, vous venez de le voir. Vérifions-le depuis le routeur lui-même :

```ios
R-KERMARIC#ping 10.30.0.10
Type escape sequence to abort.
Sending 5, 100-byte ICMP Echos to 10.30.0.10, timeout is 2 seconds:
U.U.U
Success rate is 0 percent (0/5)
R-KERMARIC#ping 10.30.0.10 source GigabitEthernet0/1
Type escape sequence to abort.
Sending 5, 100-byte ICMP Echos to 10.30.0.10, timeout is 2 seconds:
Packet sent with a source address of 10.20.0.1
!!!!!
Success rate is 100 percent (5/5), round-trip min/avg/max = 0/0/0 ms
```

Échec sur échec. Puis, avec `source GigabitEthernet0/1`, succès complet.

::: question
Le même routeur, la même destination, et deux résultats opposés ?
:::

Quand un routeur envoie un `ping`, il prend pour expéditeur l'adresse de l'interface par laquelle il sort : `203.0.113.10`, l'adresse **publique**. Or notre crypto ACL dit : « protège ce qui vient de `10.20.0.0/24` ». Ce `ping`-là n'en vient pas. Il est donc parti en clair, tout nu, vers une adresse privée, et l'opérateur l'a jeté (`U`, pour *unreachable*). Avec `source`, il porte l'adresse du moulin, et il entre dans le tunnel.

::: remember
On teste un tunnel **depuis un poste**, ou bien en précisant la source. Un `ping` tout court depuis la passerelle teste autre chose.
:::

### TP : vos premières heures de creusement

Fin de la première partie, place au TP ! Trois missions. Faites-les avant de lire la correction : dans le laboratoire, une erreur ne coûte rien.

#### Première mission : la preuve

*Difficulté : facile. Temps accordé : 10 minutes.*

Maëlle Tréval se méfie. « Votre tunnel, je veux bien. Mais je voudrais **voir** que la recette n'y est plus lisible. » Ancelin en a justement une copie. Publions-la sur un petit serveur Web, à l'intérieur du moulin :

```console
root@pc-ancelin:~# apt install -y nginx > /dev/null 2>&1
root@pc-ancelin:~# cat > /var/www/html/recette.txt <<'EOF'
FARINE DE TREVAL
Le secret : torrefier le seigle 12 minutes a 160 degres.
EOF
root@pc-ancelin:~# curl -s http://localhost/recette.txt
FARINE DE TREVAL
Le secret : torrefier le seigle 12 minutes a 160 degres.
```

Votre mission : télécharger `http://10.30.0.10/recette.txt` depuis `PC-KERMARIC`, et prouver, par une capture sur `ECOUTE`, que ni la recette ni même le mot `HTTP` n'apparaissent sur Internet. Un seul chiffre suffira.

Un indice : `strings` et `grep` vous ont servi au premier chapitre, et `grep -c` compte les lignes. Sous Windows, `curl.exe` télécharge une page.

#### Deuxième mission : l'énigme du matin

*Difficulté : élevée. Temps accordé : 30 minutes.*

Gaspard a eu une idée. « Ancelin aura peut-être un deuxième réseau un jour, alors j'ai vu large, comme ça c'est fait. » Tapez ceci à Ancelin, sans essayer de comprendre :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]acl number 3000
[R-ANCELIN-acl-adv-3000]undo rule 5
[R-ANCELIN-acl-adv-3000]rule 5 permit ip source 10.30.0.0 0.0.255.255 destination 10.20.0.0 0.0.0.255
[R-ANCELIN-acl-adv-3000]quit
[R-ANCELIN]quit
```

Puis remettez le tunnel à zéro à Kermaric, comme le ferait une coupure pendant la nuit :

```ios
R-KERMARIC#clear crypto session
```

Le lendemain, Ancelin appelle : « Le tunnel est mort ! »

```console
root@pc-ancelin:~# ping -c 3 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.

--- 10.20.0.10 ping statistics ---
3 packets transmitted, 0 received, 100% packet loss, time 2000ms
```

Vous prenez votre café, vous allez à Kermaric, vous essayez à votre tour… et ça marche. Vous rappelez Ancelin : chez eux aussi, maintenant, ça marche. Et demain matin, ce sera de nouveau mort.

Expliquez, puis réparez.

::: info
**Indice 1.** Regardez l'état des **deux phases** au moment exact où Ancelin est en panne.

**Indice 2.** Une crypto ACL n'est pas seulement un filtre. C'est aussi ce que l'on **propose** à l'autre côté.
:::

#### Troisième mission : le quiz du gardien

*Difficulté : moyenne. Sans terminal.*

1. `show crypto isakmp sa` affiche `QM_IDLE`, mais `show crypto ipsec sa` ne montre aucune SA. Quelle phase est en cause ?
2. Dans une capture, vous voyez neuf messages `isakmp`, puis des paquets ESP dans **un seul** sens. Que soupçonnez-vous ?
3. `encaps: 250`, `decaps: 0`, de votre côté. À qui téléphonez-vous ?

### Correction du TP

#### La preuve

```console
root@ecoute:~# tcpdump -i eth0 -n -w preuve.pcap ip &
[1] 81
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> curl.exe -s http://10.30.0.10/recette.txt
FARINE DE TREVAL
Le secret : torrefier le seigle 12 minutes a 160 degres.
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 11 packets captured
11 packets received by filter
0 packets dropped by kernel
strings preuve.pcap | grep -c -E 'FARINE|secret|HTTP'
0
[1]+  Done                    tcpdump -i eth0 -n -w preuve.pcap ip
root@ecoute:~# tcpdump -n -r preuve.pcap | cut -d ' ' -f 2-5 | sort | uniq -c
reading from file preuve.pcap, link-type EN10MB (Ethernet), snapshot length 262144
      6 IP 203.0.113.10 > 203.0.113.14:
      5 IP 203.0.113.14 > 203.0.113.10:
```

`0` : zéro ligne contenant `FARINE`, `secret` ou `HTTP`. Et la seconde commande dit ce que l'espion a vu à la place : une poignée de paquets entre deux adresses publiques. Imprimez-la, posez-la sur le bureau de la directrice, à côté de la capture du premier chapitre. Rien d'autre à ajouter.

#### L'énigme du matin

Au moment de la panne, à Kermaric :

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
203.0.113.10    203.0.113.14    QM_IDLE        1002    ACTIVE

IPv6 Crypto ISAKMP SA
R-KERMARIC#show crypto ipsec sa
No IPSec SAs established.
```

La phase 1 est debout : `QM_IDLE`. La clé est bonne, les algorithmes aussi. C'est la **phase 2** qui manque. Donc on ne se dispute pas sur *qui* l'on est, mais sur *quoi* protéger.

Et maintenant, l'autre sens :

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

```console
root@pc-ancelin:~# ping -c 3 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
64 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.015 ms
64 bytes from 10.20.0.10: icmp_seq=2 ttl=126 time=0.015 ms
64 bytes from 10.20.0.10: icmp_seq=3 ttl=126 time=0.015 ms

--- 10.20.0.10 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.015/0.015/0.015/0.000 ms
```

Quand c'est Kermaric qui appelle, le tunnel se monte. Et une fois qu'il est monté, il sert dans les deux sens. Comparons donc les deux règlements :

```vrp
<R-ANCELIN>display acl 3000
Advanced ACL 3000, 1 rule(s)
ACL's step is 5
 rule 5 permit ip source 10.30.0.0 0.0.255.255 destination 10.20.0.0 0.0.0.255 (8 matches)
```

```ios
R-KERMARIC#show access-lists KERMARIC-ANCELIN
Extended IP access list KERMARIC-ANCELIN
    10 permit ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255 (20 matches)
```

Voilà le coupable. Ancelin dit `0.0.255.255` : tout `10.30.0.0/16`. Kermaric dit `0.0.0.255` : le seul `10.30.0.0/24`. Les deux ne sont plus en miroir. Et tout s'explique :

- quand **Ancelin** appelle, il propose « de `10.30.0.0/16` vers `10.20.0.0/24` ». Kermaric consulte son règlement : jamais entendu parler d'un si grand réseau. Refusé ;
- quand **Kermaric** appelle, il propose « de `10.20.0.0/24` vers `10.30.0.0/24` ». Ancelin regarde : c'est **contenu** dans ce qu'il autorise. Accepté.

Le tunnel ne marche donc que si c'est le côté le plus **étroit** qui frappe à la porte le premier. Cette panne-là, vous la rencontrerez dans la vraie vie, et on l'attribuera successivement à l'opérateur, à la météo, et à la mise à jour de Windows.

La réparation tient en deux lignes :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]acl number 3000
[R-ANCELIN-acl-adv-3000]undo rule 5
[R-ANCELIN-acl-adv-3000]rule 5 permit ip source 10.30.0.0 0.0.0.255 destination 10.20.0.0 0.0.0.255
[R-ANCELIN-acl-adv-3000]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

```ios
R-KERMARIC#clear crypto session
```

Et surtout, on vérifie **dans le sens qui échouait** :

```console
root@pc-ancelin:~# ping -c 3 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
64 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.082 ms
64 bytes from 10.20.0.10: icmp_seq=2 ttl=126 time=0.015 ms
64 bytes from 10.20.0.10: icmp_seq=3 ttl=126 time=0.015 ms

--- 10.20.0.10 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.015/0.037/0.082/0.031 ms
```

::: warning
Une panne de tunnel se teste dans **les deux sens**, et à chaque fois en repartant de zéro (`clear crypto session`). Un tunnel déjà monté cache le défaut de celui qui n'a pas su le monter.
:::

#### Le quiz

1. La **phase 2**. Le bureau est ouvert, mais on n'est pas d'accord sur la marchandise : sélecteurs, algorithmes ESP, ou PFS.
2. Un problème de **retour** : le destinataire reçoit, mais ne répond pas dans le tunnel. Une route qui manque chez lui, une politique de pare-feu, ou un poste qui n'a pas la bonne passerelle.
3. À la personne qui tient l'**autre** côté. Vos paquets partent bien ; rien ne revient. Mais demandez-lui d'abord ses propres compteurs : si son `decaps` monte, c'est sa réponse qui se perd ; s'il reste à zéro, ce sont vos paquets.

Votre laboratoire est maintenant dans l'état du fichier `01-fin-partie-1.json`. Si vous vous êtes perdu en route, importez-le : vous repartirez exactement d'ici.

::: summary
- Un tunnel commence par une **feuille** : mêmes algorithmes, même clé, réseaux **en miroir**.
- Chez **Cisco** : `crypto isakmp policy` et `crypto isakmp key` pour la phase 1 ; `transform-set`, crypto ACL et `crypto map` pour la phase 2. La crypto map se pose sur l'interface.
- Chez **Huawei** : `ike proposal` et `ike peer` ; `acl`, `ipsec proposal` et `ipsec policy`. Mêmes idées, mêmes pièces.
- Dans une crypto ACL, `permit` veut dire **protège**.
- Le tunnel se monte au premier trafic **intéressant**, pas avant ; le premier paquet est souvent perdu.
- `show crypto isakmp sa` : `QM_IDLE` est le bon état. `show crypto ipsec sa` : `encaps` et `decaps` doivent monter **tous les deux**.
- `display ike sa` et `display ipsec sa` disent la même chose à Ancelin.
- On teste depuis un poste, ou avec `source`, et dans **les deux sens**.
- Des sélecteurs qui ne sont pas en miroir donnent un tunnel qui ne se monte que d'un côté.
:::
