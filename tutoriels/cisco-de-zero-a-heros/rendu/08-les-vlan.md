# Partie 2 : Construire {.part}

::: part-intro
Mardi, jour de fermeture. Le musée est à nous jusqu'à ce soir. Nous allons bâtir les murs entre les pièces, percer des couloirs entre les bâtiments, installer un standard qui distribue les adresses, ouvrir la porte vers Internet, et doubler tout ce qui peut tomber en panne.
:::

## Des murs dans l'air : les VLAN

« J'ai vu des tarifs, dit Adèle en posant une brochure. Un commutateur pour la billetterie, un pour les visiteurs, un pour les bureaux, un pour le serveur, le tout en double. Il y en a pour le prix d'un automate. »

Rangez la brochure. Nous avons déjà tout ce qu'il faut.

### Un commutateur en plusieurs

Le problème, vous vous en souvenez, est que tout le monde habite la même rue. Le remède évident serait d'acheter un commutateur par rue. Le remède intelligent consiste à demander à un seul commutateur de **se comporter comme plusieurs**.

C'est ce qu'on appelle des **VLAN** (*Virtual LAN*, réseau local virtuel). Chaque prise reçoit un numéro, et le commutateur obéit à une règle d'une simplicité absolue : **une trame ne sort jamais que par des prises qui portent le même numéro que celle par où elle est entrée**. Pas même quand elle est destinée à tout le monde. Surtout pas quand elle est destinée à tout le monde.

Vous vous rappelez la colonne `Vlan` du chapitre 2, et tous ces `1` ? Toutes les prises portaient le même numéro. Voilà le réseau à plat.

### Le plan

Avant de taper quoi que ce soit, on décide. Voici le découpage du musée :

| VLAN | Nom | Qui | Réseau |
|---|---|---|---|
| 10 | `BILLETTERIE` | Nour | `10.1.10.0/24` |
| 20 | `DIRECTION` | Adèle | `10.1.20.0/24` |
| 40 | `VISITEURS` | les prises de la galerie | `10.1.40.0/24` |
| 50 | `SERVEURS` | la caisse | `10.1.50.0/24` |
| 99 | `ADMIN` | vous, et les équipements eux-mêmes | `10.1.99.0/24` |
| 999 | `PARKING` | personne, volontairement | aucun |

Trois remarques. D'abord, le numéro du VLAN se retrouve dans l'adresse : `10.1.40.x`, c'est forcément un visiteur. Votre cerveau vous remerciera. Ensuite, nous abandonnons `192.168.1.x`, qui est aussi le réseau de la moitié des box du pays, donc celui de vos collègues le jour où ils se connecteront de chez eux. Enfin, le VLAN 1 n'est pas dans la liste, et c'est exprès : c'est celui où tombe tout ce qu'on oublie de configurer. **On n'y met personne.**

::: question
Pourquoi 10, 20, 40, et pas 1, 2, 3 ?
:::

Pour laisser de la place. Le 30 attend déjà l'atelier de Basile, le jour où ses machines à commande numérique voudront parler à quelqu'un. Un VLAN peut porter n'importe quel numéro de 1 à 4094 ; seuls les numéros 1002 à 1005 sont réservés, un vieux souvenir de technologies que vous ne rencontrerez jamais.

### Première pièce : la galerie

Ouvrez `SW-ACCUEIL`. Vous venez d'importer ou de rouvrir le laboratoire ? Alors chaque équipement vous attend derrière son `>` : tapez `enable` et le mot de passe, comme nous l'avons voulu.

On crée d'abord les VLAN, en leur donnant un nom :

```ios
SW-ACCUEIL>enable
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#vlan 10
SW-ACCUEIL(config-vlan)#name BILLETTERIE
SW-ACCUEIL(config-vlan)#vlan 40
SW-ACCUEIL(config-vlan)#name VISITEURS
SW-ACCUEIL(config-vlan)#end
*Jan  4 07:30:19.517: %SYS-5-CONFIG_I: Configured from console by console
```

Puis on y range les prises :

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#interface FastEthernet0/1
SW-ACCUEIL(config-if)#switchport mode access
SW-ACCUEIL(config-if)#switchport access vlan 10
SW-ACCUEIL(config-if)#interface range FastEthernet0/2 - 3
SW-ACCUEIL(config-if-range)#switchport mode access
SW-ACCUEIL(config-if-range)#switchport access vlan 40
SW-ACCUEIL(config-if-range)#end
*Jan  4 07:30:19.518: %SYS-5-CONFIG_I: Configured from console by console
```

- `switchport mode access` déclare que cette prise mène à **un poste**, et à un seul VLAN. Nous verrons l'autre mode au prochain chapitre ;
- `switchport access vlan 10` dit lequel ;
- `interface range` applique la suite à plusieurs prises d'un coup.

La commande de contrôle, que vous taperez mille fois :

```ios
SW-ACCUEIL#show vlan brief
VLAN Name                             Status    Ports
---- -------------------------------- --------- -------------------------------
1    default                          active    Fa0/4, Fa0/5, Fa0/6, Fa0/7
                                                Fa0/8, Fa0/9, Fa0/10, Fa0/11
                                                Fa0/12, Fa0/13, Fa0/14, Fa0/15
                                                Fa0/16, Fa0/17, Fa0/18, Fa0/19
                                                Fa0/20, Fa0/21, Fa0/22, Fa0/23
                                                Fa0/24, Gi0/1, Gi0/2
10   BILLETTERIE                      active    Fa0/1
40   VISITEURS                        active    Fa0/2, Fa0/3
1002 fddi-default                     act/unsup
1003 token-ring-default               act/unsup
1004 fddinet-default                  act/unsup
1005 trnet-default                    act/unsup
```

`Fa0/1` est chez la billetterie, `Fa0/2` et `Fa0/3` chez les visiteurs, et toutes les autres attendent encore dans le VLAN 1.

### L'épreuve de la prise

Retournons nous asseoir à la place du garçon, dans la galerie :

```console
root@pc-visiteur:~# curl -s -m 3 http://192.168.1.20/ || echo "la caisse ne repond pas"
la caisse ne repond pas
root@pc-visiteur:~# nmap -sn 192.168.1.0/24 | tail -n 1
Nmap done: 256 IP addresses (1 host up) scanned in 11.40 seconds
```

La caisse ne répond plus. Et l'appel général, qui trouvait hier cinq machines, n'en trouve plus qu'**une seule : lui-même**. Aucun message d'erreur, aucun « accès refusé » : pour ce poste, le reste du musée a cessé d'exister.

Adèle, qui regardait par-dessus votre épaule, fait un drôle de bruit. « C'est… c'est tout ? Trois lignes ?

— Trois lignes. »

### Et le revers

```powershell
PS C:\Users\User> ping -n 1 192.168.1.20
Pinging 192.168.1.20 with 32 bytes of data:
Reply from 192.168.1.30: Destination host unreachable.

Ping statistics for 192.168.1.20:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
```

Oups. Nour non plus ne joint plus le serveur. C'est parfaitement logique : elle est dans la pièce 10, et le serveur est resté dans la pièce 1. Un mur sépare, il ne choisit pas.

Ne vous laissez pas rassurer par le « 0 % de perte » : Windows compte toutes les réponses, y compris celles qui disent non. C'est la phrase qui compte, pas le pourcentage.

::: remember
Deux machines dans deux VLAN différents ne se parlent **plus du tout**, même branchées sur deux prises voisines du même commutateur. Pour qu'elles se reparlent, il faudra un routeur, c'est-à-dire un endroit où l'on *décide* qui passe.
:::

C'est pour cette raison que nous travaillons un mardi. Il nous reste quatre choses à faire pour que tout reparte : faire voyager les VLAN d'un commutateur à l'autre, s'assurer que les câbles en double ne nous jouent pas de tour, relier les VLAN entre eux, et redonner des adresses à tout le monde.

::: error
**Un poste a l'adresse d'un VLAN, mais sa prise est dans un autre.** C'est la panne numéro un, et elle ne produit aucun message : le poste est `connected`, son adresse a l'air bonne, et il ne joint personne. Comparez toujours les deux : `show vlan brief` pour la prise, `ipconfig` ou `ip address` pour le poste.
:::

### Exercice

Sur `SW-ATELIER`, installez Adèle (`Fa0/1`) dans le VLAN `DIRECTION` et votre propre poste (`Fa0/2`) dans le VLAN `ADMIN`. Vérifiez en n'affichant que les VLAN actifs.

::: info
**Correction.**

```ios
SW-ATELIER>enable
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#vlan 20
SW-ATELIER(config-vlan)#name DIRECTION
SW-ATELIER(config-vlan)#vlan 99
SW-ATELIER(config-vlan)#name ADMIN
SW-ATELIER(config-vlan)#interface FastEthernet0/1
SW-ATELIER(config-if)#switchport mode access
SW-ATELIER(config-if)#switchport access vlan 20
SW-ATELIER(config-if)#interface FastEthernet0/2
SW-ATELIER(config-if)#switchport mode access
SW-ATELIER(config-if)#switchport access vlan 99
SW-ATELIER(config-if)#end
*Jan  4 07:30:26.521: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
SW-ATELIER#show vlan brief | include active
1    default                          active    Fa0/3, Fa0/4, Fa0/5, Fa0/6
20   DIRECTION                        active    Fa0/1
99   ADMIN                            active    Fa0/2
```

Vous venez de vous couper vous-même du réseau, puisque votre adresse est encore en `192.168.1.10`. Ce n'est pas grave : la console, elle, ne passe pas par le réseau. Retenez tout de même la sensation. Le jour où vous ferez la même chose *à distance*, vous serez moins détendu, et le chapitre 24 vous apprendra à garder une corde de rappel.
:::

### En résumé

- Un VLAN est un commutateur dans le commutateur : les trames ne sortent que par des prises du même numéro.
- `vlan 10`, `name …` le crée ; `switchport mode access` et `switchport access vlan 10` y rangent une prise.
- `show vlan brief` montre qui est où.
- On ne met personne dans le VLAN 1, et on fait correspondre numéros de VLAN et adresses.
- Un VLAN isole complètement : sans routeur, rien ne passe d'une pièce à l'autre.
