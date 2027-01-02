# Annexes {.part}

::: part-intro
Trois aide-mémoire, à garder près du clavier : les commandes, le vocabulaire, les messages d'erreur. On ne les lit pas d'une traite, on y revient. Le numéro de chapitre vous ramène à l'explication complète.
:::

## Annexe A : quelle commande pour quelle question ?

On ne retient pas des commandes, on retient des **questions**. En voici la liste, rangée par étage, du câble jusqu'à l'application. C'est aussi l'ordre dans lequel on dépanne (chapitre 25).

### Le câble et la prise

| La question | La commande | Ce que l'on veut lire | Chap. |
|---|---|---|---|
| Quelles prises sont vivantes, sur un commutateur ? | `show interfaces status` | `connected` | 2 |
| Et sur un routeur ? | `show ip interface brief` | `up / up` | 6 |
| Cette prise souffre-t-elle ? | `show interfaces Fa0/1` | des compteurs d'erreurs à zéro | 25 |
| Qui est au bout de ce câble ? | `show cdp neighbors` | le nom et la prise d'en face | 2 |
| À quoi sert cette prise ? | `show interfaces description` | une étiquette à jour | 5 |

### Le commutateur

| La question | La commande | Ce que l'on veut lire | Chap. |
|---|---|---|---|
| Sur quelle prise est cette machine ? | `show mac address-table address …` | une seule prise | 5 |
| Dans quel VLAN est cette prise ? | `show vlan brief` | le bon numéro | 8 |
| Ce VLAN traverse-t-il ce trunk ? | `show interfaces trunk` | son numéro dans les quatre tableaux | 9 |
| Que fait vraiment cette prise ? | `show interfaces Fa0/1 switchport` | mode administratif = mode opérationnel | 9 |
| Qui est la racine, et qui est bloqué ? | `show spanning-tree vlan 10` | `This bridge is the root`, là où vous l'avez voulu | 10 |
| Mes deux câbles travaillent-ils ensemble ? | `show etherchannel summary` | `(SU)` et des `(P)` | 11 |
| Pourquoi cette prise s'est-elle éteinte seule ? | `show interfaces status err-disabled` | la raison | 28 |
| Qui a le droit d'être sur cette prise ? | `show port-security interface Fa0/1` | `Secure-up` | 28 |

### Le routage

| La question | La commande | Ce que l'on veut lire | Chap. |
|---|---|---|---|
| Où ce routeur enverrait-il ce paquet ? | `show ip route 10.2.0.10` | la bonne sortie | 14 |
| Quelle est sa sortie de secours ? | `show ip route` | `Gateway of last resort is …` | 6 |
| Mon voisin OSPF est-il là ? | `show ip ospf neighbor` | `FULL` | 14 |
| Qu'ai-je appris ? | `show ip route ospf` | les réseaux d'en face | 14 |
| Lequel des deux routeurs est en scène ? | `show standby brief` | `Active` chez le titulaire | 16 |
| Par où passe-t-on ? | `traceroute` | les étapes, dans l'ordre | 12 |
| Mon voisin BGP est-il là ? | `show ip bgp summary` | un **nombre** dans la dernière colonne, pas un mot | 38 |
| Quels chemins BGP connaît-il, et lequel a-t-il choisi ? | `show ip bgp` | le `>` là où vous le voulez | 38 |
| Qu'est-ce que j'annonce au dehors ? | `show ip bgp neighbors … advertised-routes` | mes adresses, et elles seules | 39 |
| Qui a quelle adresse ? | `show ip dhcp binding` | une ligne par poste | 13 |
| Qui sort, et sous quel nom ? | `show ip nat translations` | l'adresse de dedans, et celle de dehors | 15 |

### L'administration

| La question | La commande | Ce que l'on veut lire | Chap. |
|---|---|---|---|
| Qui est cette machine ? | `show version` | modèle, version, durée depuis le démarrage | 2 |
| Que fait-elle, en ce moment ? | `show running-config` | ce que vous croyez avoir écrit | 3 |
| Qu'ai-je oublié d'enregistrer ? | `show archive config differences nvram:startup-config system:running-config` | rien | 24 |
| Qui est connecté ? | `show users` | des noms connus | 18 |
| Est-elle à l'heure ? | `show ntp status` | `Clock is synchronized` | 21 |
| Que s'est-il passé ? | `show logging` | rien que vous ne sachiez déjà | 22 |

### Le filtrage

| La question | La commande | Ce que l'on veut lire | Chap. |
|---|---|---|---|
| Cette règle sert-elle à quelque chose ? | `show access-lists` | un compteur `matches` qui monte | 31 |
| Quelle liste est posée où ? | `show ip interface Vlan40` | `Inbound access list is …` | 31 |
| Le pare-feu laisse-t-il passer cette conversation ? | `show policy-map type inspect zone-pair sessions` | une session établie | 32 |
| Le tunnel est-il monté ? | `show crypto isakmp sa`, `show crypto ipsec sa` | `QM_IDLE`, et deux compteurs qui montent | 35 |
