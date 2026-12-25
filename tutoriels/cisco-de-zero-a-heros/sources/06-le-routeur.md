## Le routeur, ce passeur

« Et Internet, c'est pour quand ? » demande Nour. Les réservations en ligne arrivent par courriel, elle les relève sur son téléphone depuis deux semaines, et elle les recopie à la main.

C'est pour maintenant. Enfin, presque.

### Une patte dans chaque monde

Un commutateur relie les habitants d'une même rue. Pour passer d'une rue à une autre, il faut un **routeur** : une machine qui a une interface dans chaque réseau, et qui fait passer les paquets de l'une à l'autre.

`R-ORVALLE` aura donc deux pattes. La première dans le musée. Et quelle adresse lui donner ? Celle que tous les postes attendent depuis le premier jour, `192.168.1.1` :

{{step:ch06-interne}}

Quatre lignes que vous retaperez toute votre vie :

- `interface GigabitEthernet0/1` : on ouvre le tiroir de la prise ;
- `description` : on colle l'étiquette ;
- `ip address 192.168.1.1 255.255.255.0` : l'adresse, et le masque écrit en toutes lettres ;
- `no shutdown` : on ouvre le volet.

Le journal confirme en deux temps. `%LINK-3-UPDOWN` : le courant passe, le câble est là. `%LINEPROTO-5-UPDOWN` : et on parle la même langue au bout. Ces deux étages reviennent partout, retenez-les.

La seconde patte va chez l'opérateur, qui nous a attribué l'adresse `203.0.113.2` :

{{step:ch06-externe}}

::: question
`255.255.255.248` ? C'est quoi, ce masque ?
:::

Un `/29`. Il coupe l'adresse beaucoup plus loin que `/24` : il ne reste que huit numéros dans la rue, dont six utilisables, de `203.0.113.1` à `203.0.113.6`. Les adresses publiques sont rares et chères ; l'opérateur n'en donne pas plus qu'il ne faut. La `.1` est à lui, la `.2` à nous, et il nous en reste quatre en réserve.

::: info
Comment compte-t-on ? `255.255.255.248` : le dernier nombre laisse 256 − 248 = 8 numéros. Le premier (`.0`) désigne la rue elle-même, le dernier (`.7`) désigne « tout le monde dans la rue ». Il reste donc 8 − 2 = 6 adresses pour des machines. Même calcul avec un `/24` : 256 − 0 = 256, moins 2, soit 254.
:::

Vérifions, avec *la* commande du chapitre :

{{step:ch06-verif}}

| `Status` | `Protocol` | Ce que cela veut dire |
|---|---|---|
| `up` | `up` | tout va bien |
| `administratively down` | `down` | vous avez oublié `no shutdown` |
| `down` | `down` | pas de câble, ou l'équipement d'en face est éteint |
| `up` | `down` | le câble est là, mais les deux bouts ne se comprennent pas |

### Toc toc

{{step:ch06-ping-voisin}}

`ping` avec la concision légendaire de Cisco : un `!` par réponse reçue, un `.` par silence.

::: question
Quatre sur cinq ? Le premier s'est perdu ?
:::

Oui, et vous savez déjà pourquoi. Avant d'écrire à `203.0.113.1`, le routeur a dû demander son visage avec ARP. Le temps de la question et de la réponse, le premier paquet a été abandonné. Relancez : cinq sur cinq.

### Le panneau indicateur

Le routeur décide où envoyer chaque paquet en lisant sa **table de routage** :

{{step:ch06-table}}

Le haut est une légende ; ce qui compte est en bas. `C`, pour *connected* : « cette rue est au bout de ma prise ». `L`, pour *local* : « cette adresse-là, c'est moi ». Le routeur a donc appris tout seul les deux réseaux où il a une patte. Et rien d'autre :

{{step:ch06-ping-loin}}

`198.51.100.10` n'est ni dans une rue ni dans l'autre. Aucune ligne de la table ne correspond, et un routeur qui ne trouve pas de ligne **jette le paquet**. Il ne cherche pas, il n'improvise pas, il ne transmet pas « au cas où ». La table le dit d'ailleurs elle-même : `Gateway of last resort is not set`, « aucun dernier recours ».

On ne va pas écrire une ligne pour chaque réseau d'Internet : il y en a près d'un million. On en écrit une seule, qui les couvre tous :

{{step:ch06-defaut}}

`ip route` *réseau* *masque* *voisin* : « pour aller vers ce réseau, donne à ce voisin ». Et `0.0.0.0 0.0.0.0` se lit « n'importe quelle adresse, avec n'importe quel masque ». C'est la **route par défaut** :

{{step:ch06-defaut-ping}}

`S` pour *statique*, une route écrite à la main ; `*` pour *candidate au rôle de route par défaut*. Et cette fois, Internet répond.

::: remember
Un routeur choisit toujours la ligne **la plus précise** qui correspond à la destination. La route par défaut est la moins précise de toutes : elle ne sert que lorsque rien d'autre ne convient. C'est exactement ce qu'on attend d'un dernier recours.
:::

### Et depuis un poste ?

Retournez sur `PC-RESEAU`. Le moment de vérité :

{{step:ch06-poste}}

La passerelle répond. Internet, non. Nour attend derrière vous.

::: question
Mais… le routeur y arrive, lui ! Et le poste joint le routeur !
:::

C'est la situation la plus instructive de tout le chapitre, et la plus fréquente dans la vraie vie. Ne devinons pas : **regardons**. Le laboratoire nous offre un luxe rare, celui de pouvoir nous asseoir de l'autre côté. Sur `SRV-INTERNET`, on lance une capture :

{{step:ch06-ecoute}}

Depuis votre poste, un seul `ping` :

{{step:ch06-ecoute-ping}}

Et on relit la capture :

{{step:ch06-ecoute-lecture}}

Prenez le temps de lire ces trois lignes, elles contiennent toute l'histoire.

1. La question de `192.168.1.10` **est arrivée**. L'aller fonctionne parfaitement.
2. Le serveur **a répondu**, à `192.168.1.10`.
3. Et `198.51.100.1`, le routeur de l'opérateur, lui a dit : `net 192.168.1.10 unreachable`. « Je ne sais pas où c'est. »

Évidemment ! `192.168.1.0/24` est un réseau **privé**. Des millions de maisons et de bureaux portent la même adresse que votre poste. L'opérateur n'a aucune idée de la rue dont vous parlez, et il a raison. L'aller marche, **le retour n'a pas de chemin**.

::: remember
Un `ping` est un **aller-retour**. « Ça ne répond pas » veut dire « l'aller *ou* le retour a échoué ». Quand vous ne savez pas lequel des deux, écoutez à l'arrivée.
:::

Le remède consiste à remplacer, à la sortie du musée, l'adresse privée de l'expéditeur par notre adresse publique. Cela s'appelle le NAT, et c'est l'affaire du chapitre 15. Nous pourrions le faire tout de suite. Mais ce serait offrir Internet à la prise de la galerie en même temps qu'à la billetterie. D'abord les murs, ensuite la porte.

« Encore quelques jours, Nour.

— Je garde mon téléphone », répond Nour.

En attendant, sa passerelle lui répond déjà, et c'est nouveau :

{{step:ch06-billetterie}}

### Exercice

Aux Réserves, `R-RESERVES` est lui aussi neuf. Son opérateur lui a donné l'adresse `203.0.113.18`, masque `255.255.255.252`, et se trouve lui-même en `203.0.113.17`. Côté filature, le réseau est `10.2.0.0/24`, et `PC-RESERVES` attend sa passerelle en `10.2.0.1`. Mettez ce routeur en service. Puis, depuis lui, joignez `R-ORVALLE`.

::: info
**Correction.**

{{step:ch06-ex-reserves}}

{{step:ch06-ex-ping}}

{{step:ch06-ex-poste}}

Les deux routeurs se joignent à travers l'opérateur : il connaît nos deux adresses **publiques**, puisque c'est lui qui les a données. `PC-RESERVES` joint sa passerelle. Mais si vous essayez d'aller de `PC-RESERVES` à la billetterie, vous n'obtiendrez rien, et vous savez maintenant expliquer pourquoi sans même écouter.
:::

### En résumé

- Un routeur a une interface dans chaque réseau qu'il relie, et sa table de routage dit où envoyer chaque paquet.
- `ip address`, puis `no shutdown`, puis `show ip interface brief`.
- Le routeur connaît tout seul ses réseaux raccordés (`C`) ; les autres, il faut les lui dire (`S`), ou les lui faire apprendre (chapitre 14).
- Sans ligne qui corresponde, le paquet est jeté. La **route par défaut** `0.0.0.0 0.0.0.0` est le dernier recours.
- Une communication est un aller-retour, et les adresses privées n'ont pas de chemin de retour sur Internet.
