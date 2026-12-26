## Verrouiller les prises : spanning-tree, trunks et prises vides

L'intrus avait noté une troisième ligne : la prise de la galerie parle à ses visiteurs le langage des commutateurs. Pourquoi s'en inquiéter ?

### Trois portes dérobées

**Devenir la racine.** Au chapitre 10, l'élection se gagnait avec le plus petit numéro. Rien n'interdit à une machine de la galerie de se présenter avec un numéro plus petit encore. Elle devient la racine, et l'arbre se redessine **autour d'elle** : le trafic du musée passe par la chaise pliante.

**Devenir un trunk.** DTP propose à qui le demande de transformer la prise en trunk. Et un trunk, c'est *toutes* les pièces d'un coup.

**La double étiquette.** Un message peut porter deux étiquettes, l'une dans l'autre, comme deux enveloppes. Si l'enveloppe extérieure est celle du VLAN **natif**, le premier commutateur l'ôte sans réfléchir, et le second lit celle de dedans. Vous avez déjà la parade : au chapitre 9, nous avons fait du 999, une pièce vide, le VLAN natif. Aucun poste n'y habite, aucune enveloppe ne peut donc partir de là.

Et la plus bête de toutes : **une prise libre, allumée**, dans le VLAN 1, au fond d'un couloir.

```ios
SW-ACCUEIL#show interfaces status | include notconnect
Fa0/4                        notconnect   1            auto   auto 10/100BaseTX
Fa0/5                        notconnect   1            auto   auto 10/100BaseTX
Fa0/6                        notconnect   1            auto   auto 10/100BaseTX
[... 17 lignes omises ...]
```

### On ferme

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#interface range FastEthernet0/1 - 3
SW-ACCUEIL(config-if-range)#spanning-tree bpduguard enable
SW-ACCUEIL(config-if-range)#switchport nonegotiate
SW-ACCUEIL(config-if-range)#no cdp enable
SW-ACCUEIL(config-if-range)#exit
SW-ACCUEIL(config)#interface range FastEthernet0/4 - 20
SW-ACCUEIL(config-if-range)#switchport mode access
SW-ACCUEIL(config-if-range)#switchport access vlan 999
SW-ACCUEIL(config-if-range)#shutdown
SW-ACCUEIL(config-if-range)#exit
SW-ACCUEIL(config)#interface range GigabitEthernet0/1 - 2
SW-ACCUEIL(config-if-range)#switchport mode access
SW-ACCUEIL(config-if-range)#switchport access vlan 999
SW-ACCUEIL(config-if-range)#shutdown
SW-ACCUEIL(config-if-range)#exit
SW-ACCUEIL(config)#errdisable recovery cause bpduguard
SW-ACCUEIL(config)#end
```

- `bpduguard enable` : si un commutateur se présente ici, la prise s'éteint. Un poste n'envoie jamais de BPDU ;
- `switchport nonegotiate` : la prise cesse de proposer DTP. Elle est en accès, elle le reste, et elle n'en discute plus ;
- `no cdp enable` : elle ne crie plus son nom, son modèle et sa version aux visiteurs ;
- les prises vides : en accès, rangées dans la pièce vide, **éteintes**. Trois précautions pour une seule prise, car un jour quelqu'un en rallumera une sans réfléchir.

```ios
SW-ACCUEIL#show interfaces FastEthernet0/3 switchport | include Mode|Negotiation
Administrative Mode: static access
Operational Mode: static access
Negotiation of Trunking: Off
Access Mode VLAN: 40 (VISITEURS)
Trunking Native Mode VLAN: 1 (default)
SW-ACCUEIL#show interfaces status | include disabled
[... 20 lignes omises ...]
```

L'intrus repose son oreille, une minute entière :

```console
root@pc-intrus:~# timeout 65 tcpdump -n -i eth0 "ether host 01:00:0c:cc:cc:cc" 2>&1 | tail -3
0 packets captured
0 packets received by filter
0 packets dropped by kernel
```

Plus un mot de CDP ni de DTP.

### Une répétition générale

::: question
Comment savoir que BPDU Guard marche, sans attendre un vrai pirate ?
:::

Comme pour un exercice d'incendie : on choisit le moment, et on tire la sonnette. Le câble de secours entre l'atelier et l'accueil est parfait. Il est en réserve, personne ne s'en sert, et **un commutateur** se trouve au bout. Faisons comme si c'était la prise d'un poste :

```ios
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#interface FastEthernet0/24
SW-ATELIER(config-if)#spanning-tree bpduguard enable
SW-ATELIER(config-if)#end
```

```ios
SW-ATELIER#show interfaces status | include err
Fa0/24    Vers SW-ACCUEIL    err-disabled trunk        auto   auto 10/100BaseTX
SW-ATELIER#show logging | include BPDUGUARD|ERR_DISABLE
*Jan  4 10:05:56.611 CET: %SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port FastEthernet0/24 with BPDU Guard enabled. Disabling port.
*Jan  4 10:05:56.611 CET: %PM-4-ERR_DISABLE: bpduguard error detected on Fa0/24, putting Fa0/24 in err-disable state
```

Deux secondes, un BPDU, et la prise est éteinte. Voilà ce qui arrivera au petit commutateur à neuf euros que quelqu'un glissera un jour sous son bureau. On remet tout en place :

```ios
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#interface FastEthernet0/24
SW-ATELIER(config-if)#no spanning-tree bpduguard enable
SW-ATELIER(config-if)#shutdown
SW-ATELIER(config-if)#no shutdown
*Jan  4 10:06:01.111 CET: %LINK-3-UPDOWN: Interface FastEthernet0/24, changed state to up
SW-ATELIER(config-if)#end
```

```ios
SW-ATELIER#show spanning-tree vlan 99 | include Fa0
Fa0/2               Desg FWD 19        128.2    P2p Edge
Fa0/23              Root FWD 19        128.23   P2p
Fa0/24              Altn BLK 19        128.24   P2p
```

`Altn BLK` : le câble de secours a repris sa place.

### Garder sa couronne

Reste le cœur. Il est la racine parce que nous l'avons choisi, et il ne doit jamais accepter qu'un commutateur en dessous de lui prétende mieux faire :

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#interface Port-channel1
SW-COEUR(config-if)#spanning-tree guard root
SW-COEUR(config-if)#exit
SW-COEUR(config)#interface FastEthernet0/23
SW-COEUR(config-if)#spanning-tree guard root
SW-COEUR(config-if)#end
```

```ios
SW-COEUR#show spanning-tree vlan 10 | include root|Root ID
  Root ID    Priority    24586
             This bridge is the root
SW-COEUR#show spanning-tree inconsistentports | include Number
Number of inconsistent ports (segments) in the system : 0
```

`guard root` ne punit pas : tant que le prétendant insiste, la prise est mise en quarantaine ; dès qu'il se tait, elle revient toute seule.

| La protection | Où la poser | Ce qu'elle fait |
|---|---|---|
| BPDU Guard | sur les prises de **postes** | éteint la prise au premier BPDU |
| Root Guard | sur la racine, vers le **bas** | isole un prétendant au trône |

### Exercice

Appliquez le même traitement à `SW-ATELIER` et à la prise du serveur, sur `SW-COEUR`. Attention à ne pas éteindre un câble qui sert.

::: info
**Correction.**

```ios
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#interface range FastEthernet0/1 - 2
SW-ATELIER(config-if-range)#spanning-tree bpduguard enable
SW-ATELIER(config-if-range)#switchport nonegotiate
SW-ATELIER(config-if-range)#no cdp enable
SW-ATELIER(config-if-range)#exit
SW-ATELIER(config)#interface range FastEthernet0/3 - 22
SW-ATELIER(config-if-range)#switchport mode access
SW-ATELIER(config-if-range)#switchport access vlan 999
SW-ATELIER(config-if-range)#shutdown
SW-ATELIER(config-if-range)#exit
SW-ATELIER(config)#interface range GigabitEthernet0/1 - 2
SW-ATELIER(config-if-range)#switchport mode access
SW-ATELIER(config-if-range)#switchport access vlan 999
SW-ATELIER(config-if-range)#shutdown
SW-ATELIER(config-if-range)#exit
SW-ATELIER(config)#errdisable recovery cause bpduguard
SW-ATELIER(config)#end
```

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#interface FastEthernet0/1
SW-COEUR(config-if)#spanning-tree portfast
%Warning: portfast should only be enabled on ports connected to a single
 host. Connecting hubs, concentrators, switches, bridges, etc... to this
 interface  when portfast is enabled, can cause temporary bridging loops.
 Use with CAUTION

%Portfast has been configured on FastEthernet0/1 but will only
 have effect when the interface is in a non-trunking mode.
SW-COEUR(config-if)#spanning-tree bpduguard enable
SW-COEUR(config-if)#switchport nonegotiate
SW-COEUR(config-if)#no cdp enable
SW-COEUR(config-if)#exit
SW-COEUR(config)#errdisable recovery cause bpduguard
SW-COEUR(config)#end
```

À l'atelier, les prises 23 et 24 vont vers les autres commutateurs : on s'arrête à la 22.
:::

### En résumé

- Une prise de poste ne parle ni spanning-tree, ni DTP, ni CDP avec les gens.
- `bpduguard` éteint la prise où apparaît un commutateur ; `guard root` protège la racine.
- `nonegotiate` ne change pas le mode de la prise : il fait taire DTP.
- Une prise vide est en accès, dans une pièce vide, et éteinte.
- Une protection se teste, un jour choisi, sur un câble choisi.
