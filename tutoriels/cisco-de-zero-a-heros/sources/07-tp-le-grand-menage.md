## TP : le grand ménage du lundi

Dix-sept heures. Adèle passe la tête dans le local technique : « Alors ? »

Deux équipements sur sept ont reçu leur configuration de base. Les cinq autres laissent encore entrer n'importe qui, avec les pleins pouvoirs, et Alice, Bob, Carl et Dave y ont toujours leur fauteuil. Demain mardi, jour de fermeture, nous aurons le réseau pour nous. Raison de plus pour ne pas le laisser ouvert cette nuit.

C'est le moment de travailler seul. Voici le cahier des charges.

### Le cahier des charges

**1. La configuration de référence.** Tous les équipements du musée doivent recevoir la même : `SW-ACCUEIL`, `SW-ATELIER`, `R-SECOURS`, `R-RESERVES` et `SW-RESERVES`. Aucun compte fantôme, pas de traduction des fautes de frappe, les mots de passe brouillés, `enable secret`, la bannière, et la console réglée.

**2. Une adresse pour chaque commutateur du musée.** `SW-ACCUEIL` prend `192.168.1.3` et `SW-ATELIER` prend `192.168.1.4`.

**3. Des étiquettes.** Chaque prise de `SW-COEUR`, de `SW-ACCUEIL` et de `SW-RESERVES` où un câble est branché doit dire où il va.

**4. De la mémoire.** Tout est enregistré, partout, y compris sur `R-ORVALLE` que nous avons modifié depuis.

**5. Des preuves.** Depuis `PC-RESEAU`, en une seule commande, montrez que la passerelle, les trois commutateurs et le serveur répondent.

::: question
Un commutateur a besoin d'une passerelle, lui aussi ?
:::

Bonne question, et c'est le petit piège du TP. Pour répondre à une machine de sa propre rue, non. Pour répondre à quelqu'un qui vient d'ailleurs, oui, comme n'importe quel poste. La commande est `ip default-gateway`, en configuration globale. Prenez l'habitude de la mettre dès maintenant : dans la partie 2, vos commutateurs ne seront plus dans la même rue que tout le monde.

Deux aides, et je vous laisse :

- vous avez gardé la configuration de référence dans un fichier texte ? **Collez-la** ;
- `interface range FastEthernet0/21 - 22` ouvre le tiroir de plusieurs prises à la fois.

À vous. La correction commence juste en dessous.

### Correction

#### Les commutateurs du musée

{{step:ch07-accueil}}

{{step:ch07-atelier}}

La première moitié est identique, au caractère près. C'est tout l'intérêt : dans six mois, quand un équipement se comportera bizarrement, vous saurez que ce n'est pas *cette* partie-là qui diffère.

#### Les routeurs et les Réserves

{{step:ch07-secours}}

{{step:ch07-reserves}}

{{step:ch07-sw-reserves}}

`R-SECOURS` n'a toujours aucune adresse, et c'est normal : la doublure n'entre en scène qu'au chapitre 16. Mais elle a sa serrure. Un équipement qui ne sert à rien *pour l'instant* est exactement celui qu'on oublie de protéger.

#### Les étiquettes du cœur

{{step:ch07-coeur}}

{{step:ch07-orvalle}}

#### Les preuves

{{step:ch07-ronde}}

Une boucle, cinq adresses, cinq fois `0% packet loss`. Et pour vérifier qu'un fantôme ne s'est pas caché quelque part, on demande à chaque machine :

{{step:ch07-comptes}}

Une seule ligne, le secret. Si vous voyez encore un `username`, vous savez qui a laissé la porte ouverte.

::: error
**`Success rate is 0 percent` vers un commutateur, alors que tout est branché ?** Trois suspects, dans l'ordre : l'interface `vlan 1` est restée éteinte (`no shutdown`), le masque est faux, ou deux équipements portent la même adresse. `show ip interface brief` règle les deux premiers cas d'un coup d'œil.
:::

### Point de contrôle

Votre laboratoire est maintenant dans l'état de `labs/01-fin-partie-1.json`.

Adèle relit le tableau blanc, et coche elle-même la première ligne. « Un nom, une serrure, une mémoire. Et la caisse ?

— La caisse est toujours visible depuis la galerie. Demain, on construit les murs. »

### En résumé

- La configuration de référence se **colle**, elle ne se retape pas : c'est ainsi que sept machines restent identiques.
- Un équipement en réserve se protège comme les autres.
- Un commutateur a besoin d'une passerelle (`ip default-gateway`) dès qu'on l'administre depuis un autre réseau.
- Un travail n'est fini que lorsqu'il est enregistré **et** vérifié.
