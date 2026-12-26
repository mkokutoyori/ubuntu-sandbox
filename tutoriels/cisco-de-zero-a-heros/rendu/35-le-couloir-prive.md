## Le couloir privé : un VPN vers les Réserves

La fibre des Réserves traverse la ville dans une gaine louée. Elle passe sous une rue, dans une cave, par un coffret dont vous n'avez pas la clé. Qui en a la clé ?

Vous ne savez pas. C'est la bonne raison de chiffrer.

### Écouter la fibre

`R-ORVALLE` sait photographier les paquets qui le traversent. Posons l'oreille sur `Gi0/2` :

```ios
R-ORVALLE#monitor capture buffer FIBRE size 512 max-size 512 linear
R-ORVALLE#monitor capture point ip cef OREILLE GigabitEthernet0/2 both
R-ORVALLE#monitor capture point associate OREILLE FIBRE
R-ORVALLE#monitor capture point start OREILLE
```

Aux Réserves, on consulte la caisse, comme tous les jours :

```console
root@pc-reserves:~# curl -s http://10.1.50.20/ | head -1
<html><body><h1>Musee des Automates - caisse et reservations</h1></body></html>
```

Relevons la pellicule :

```ios
R-ORVALLE#monitor capture point stop OREILLE
R-ORVALLE#show monitor capture buffer FIBRE dump | include GET|Host|html|caisse|reserv
0F7CF900: 0059A2E0 47455420 2F204854 54502F31  .Y..GET / HTTP/1
0F7CF910: 2E310D0A 486F7374 3A203130 2E312E35  .1..Host: 10.1.5
0F7CFA60: 78742F68 746D6C0D 0A436F6E 74656E74  xt/html..Content
0F7CFAF0: 3C68746D 6C3E3C62 6F64793E 3C68313E  <html><body><h1>
0F7CFB10: 74657320 2D206361 69737365 20657420  tes - caisse et
0F7CFB20: 72657365 72766174 696F6E73 3C2F6831  reservations</h1
0F7CFB30: 3E3C2F62 6F64793E 3C2F6874 6D6C3E0A  ></body></html>.
```

Dans la colonne de droite, la page se lit à l'œil nu. Quiconque ouvre le coffret lit les réservations du musée.

### Deux négociations

**IPsec** construit un couloir privé en deux temps, comme on ouvre un compte à la banque :

1. **se reconnaître** (*IKE*, ou *ISAKMP*). Les deux routeurs prouvent qu'ils partagent un secret, et fabriquent une clé que personne n'a vue passer ;
2. **ouvrir le coffre** (*IPsec* proprement dit). Protégés par cette clé, ils conviennent de la façon de chiffrer les vrais paquets.

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#crypto isakmp policy 10
R-ORVALLE(config-isakmp)#encryption aes 256
R-ORVALLE(config-isakmp)#hash sha256
R-ORVALLE(config-isakmp)#group 14
R-ORVALLE(config-isakmp)#authentication pre-share
R-ORVALLE(config-isakmp)#lifetime 28800
R-ORVALLE(config-isakmp)#exit
R-ORVALLE(config)#crypto isakmp key Fibre-Reserves-1888 address 10.0.0.2
R-ORVALLE(config)#crypto ipsec transform-set RESERVES esp-aes 256 esp-sha256-hmac
R-ORVALLE(cfg-crypto-trans)#mode tunnel
R-ORVALLE(cfg-crypto-trans)#exit
R-ORVALLE(config)#ip access-list extended CHIFFRER-RESERVES
R-ORVALLE(config-ext-nacl)#permit ip 10.1.0.0 0.0.255.255 10.2.0.0 0.0.0.255
R-ORVALLE(config-ext-nacl)#exit
R-ORVALLE(config)#crypto map FIBRE 10 ipsec-isakmp
R-ORVALLE(config-crypto-map)#set peer 10.0.0.2
R-ORVALLE(config-crypto-map)#set transform-set RESERVES
R-ORVALLE(config-crypto-map)#match address CHIFFRER-RESERVES
R-ORVALLE(config-crypto-map)#exit
R-ORVALLE(config)#interface GigabitEthernet0/2
R-ORVALLE(config-if)#crypto map FIBRE
R-ORVALLE(config-if)#end
```

De haut en bas :

- `crypto isakmp policy` : les termes de la reconnaissance. AES 256, SHA-256, groupe 14 ;
- `crypto isakmp key … address` : le secret partagé, et avec **qui** ;
- `transform-set` : le chiffrement des paquets eux-mêmes ;
- la liste d'accès : non pas *ce qui passe*, mais **ce qui se chiffre** ;
- `crypto map` : le contrat qui réunit le tout, posé sur l'interface.

De l'autre côté, le miroir. *Le miroir* : la liste d'accès est la même, à l'envers.

```ios
R-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-RESERVES(config)#crypto isakmp policy 10
R-RESERVES(config-isakmp)#encryption aes 256
R-RESERVES(config-isakmp)#hash sha256
R-RESERVES(config-isakmp)#group 14
R-RESERVES(config-isakmp)#authentication pre-share
R-RESERVES(config-isakmp)#lifetime 28800
R-RESERVES(config-isakmp)#exit
R-RESERVES(config)#crypto isakmp key Fibre-Reserves-1888 address 10.0.0.1
R-RESERVES(config)#crypto ipsec transform-set ORVALLE esp-aes 256 esp-sha256-hmac
R-RESERVES(cfg-crypto-trans)#mode tunnel
R-RESERVES(cfg-crypto-trans)#exit
R-RESERVES(config)#ip access-list extended CHIFFRER-ORVALLE
R-RESERVES(config-ext-nacl)#permit ip 10.2.0.0 0.0.0.255 10.1.0.0 0.0.255.255
R-RESERVES(config-ext-nacl)#exit
R-RESERVES(config)#crypto map FIBRE 10 ipsec-isakmp
R-RESERVES(config-crypto-map)#set peer 10.0.0.1
R-RESERVES(config-crypto-map)#set transform-set ORVALLE
R-RESERVES(config-crypto-map)#match address CHIFFRER-ORVALLE
R-RESERVES(config-crypto-map)#exit
R-RESERVES(config)#interface GigabitEthernet0/2
R-RESERVES(config-if)#crypto map FIBRE
R-RESERVES(config-if)#end
```

::: error
La faute la plus fréquente : deux listes qui ne sont pas l'exact reflet l'une de l'autre. Le tunnel monte dans un sens, ou monte et ne transporte rien.
:::

### Le premier paquet ouvre la porte

Le couloir ne s'ouvre que lorsque quelqu'un l'emprunte :

```console
root@pc-reseau:~# ping -c 3 10.2.0.10
PING 10.2.0.10 (10.2.0.10) 56(84) bytes of data.
64 bytes from 10.2.0.10: icmp_seq=1 ttl=61 time=0.065 ms
64 bytes from 10.2.0.10: icmp_seq=2 ttl=61 time=0.065 ms
64 bytes from 10.2.0.10: icmp_seq=3 ttl=61 time=0.065 ms

--- 10.2.0.10 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.065/0.065/0.065/0.000 ms
```

```ios
R-ORVALLE#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
10.0.0.1        10.0.0.2        QM_IDLE        1001    ACTIVE

IPv6 Crypto ISAKMP SA
```

`QM_IDLE` : l'état d'un tunnel heureux. La reconnaissance est faite, il attend.

```ios
R-ORVALLE#show crypto ipsec sa | include local ident|remote ident|pkts encaps|pkts decaps|current_peer
   remote ident (addr/mask/prot/port): (10.2.0.0/255.255.255.0/0/0)
   current_peer 10.0.0.2 port 500
    #pkts encaps: 5, #pkts encrypt: 5, #pkts digest: 5
    #pkts decaps: 7, #pkts decrypt: 7, #pkts verify: 7
```

`encaps` et `decaps` montent tous les deux : on chiffre à l'aller, on déchiffre au retour. Si seul `encaps` montait, vous parleriez dans le vide, et la panne serait en face.

```ios
R-RESERVES#show crypto ipsec sa | include pkts encaps|pkts decaps
    #pkts encaps: 13, #pkts encrypt: 13, #pkts digest: 13
    #pkts decaps: 10, #pkts decrypt: 10, #pkts verify: 10
```

### La preuve par l'oreille

Même oreille, même fibre, même page :

```ios
R-ORVALLE#monitor capture buffer FIBRE clear
R-ORVALLE#monitor capture point start OREILLE
```

```console
root@pc-reserves:~# curl -s http://10.1.50.20/ | head -1
<html><body><h1>Musee des Automates - caisse et reservations</h1></body></html>
```

```ios
R-ORVALLE#monitor capture point stop OREILLE
R-ORVALLE#show monitor capture buffer FIBRE dump
10:08:29.906 CET Jan 04 2027 : IPv4 | CEF   : Gi0/2 None => None None

0F7CF5D0: 4500007C BA674000 3F326CE6 0A000002  E..|.g@.?2l.....
0F7CF5E0: 0A000001 21968B68 00000008 D770826E  ....!..h.....p.n
0F7CF5F0: 95ECE772 D25BFFD1 6F8A7D82 90D4A45A  ...r.[..o.}....Z
0F7CF600: B140300D 1BE3B4A7 5B0DC417 960C20B3  .@0.....[..... .
0F7CF610: 07D8522E 611D8AAF 27401F5A 9801D41F  ..R.a...'@.Z....
0F7CF620: 5948AB2B 7092A773 EEBE2A6E 663D984D  YH.+p..s..*nf=.M
0F7CF630: 426548F7 A14514E1 2965397F 8B83733A  BeH..E..)e9...s:
0F7CF640: 9130FA40 36162EC3 2F6B69DA           .0.@6.../ki.
[... 134 lignes omises ...]
```

Du bruit. On voit encore que `R-RESERVES` parle à `R-ORVALLE` ; on ne sait plus qui, derrière, ni de quoi. Et aux Réserves, personne n'a rien remarqué : la page s'est affichée, ni plus vite, ni moins vite.

```ios
R-ORVALLE#show crypto session
Crypto session current status

Interface: GigabitEthernet0/2
Session status: UP-ACTIVE
Peer: 10.0.0.2 port 500
  IKE SA: local 10.0.0.1/500 remote 10.0.0.2/500 Active
  IPSEC FLOW: permit ip 10.1.0.0/255.255.0.0 10.2.0.0/255.255.255.0
        Active SAs: 2, origin: crypto map
```

::: info
Ce chapitre vous donne la recette du musée. Les autres configurations (IKEv2, les certificats, les tunnels vers un FortiGate, un Huawei ou un poste Linux) ont leur propre livre : *IPsec, de zéro à héros*.
:::

### Exercice

`#pkts encaps` monte sur `R-ORVALLE`, `#pkts decaps` reste à zéro. Sur `R-RESERVES`, c'est l'inverse exact. Où chercher ?

::: info
**Correction.** Les paquets partent, arrivent, et sont déchiffrés aux Réserves. C'est la **réponse** qui ne revient pas dans le tunnel. Soit la machine d'arrivée ne répond pas (sa passerelle ?), soit la réponse ne correspond pas à la liste d'accès de `R-RESERVES` et prend un autre chemin, en clair. Dans les deux cas, on cherche en face, pas chez soi.
:::

### En résumé

- Un câble que l'on ne surveille pas de bout en bout se chiffre.
- Deux temps : se reconnaître (ISAKMP), puis protéger (IPsec).
- Politiques identiques, secret identique, listes en miroir.
- `QM_IDLE`, puis `encaps` **et** `decaps` qui montent : le tunnel vit.
