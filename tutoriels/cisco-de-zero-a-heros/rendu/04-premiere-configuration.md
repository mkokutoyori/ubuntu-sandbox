## La première configuration

Quand Basile a branché les commutateurs, il y a six ans, il n'a rien configuré. « Ça marchait ! » se défend-il, une tête de poupée mécanique dans chaque main. Personne n'a donc jamais donné à ces machines ce que l'on donne à un nouveau collègue le premier jour : un nom, une clé, et un carnet pour se souvenir.

Commençons par `R-ORVALLE`. Il a déjà son nom : c'est ce qui s'affiche dans l'invite, et cela se change avec `hostname`. Occupons-nous du reste.

### Des noms que personne ne connaît

Avant d'installer une serrure, un bon réflexe consiste à regarder **qui a déjà une clé** :

```ios
R-ORVALLE#show running-config | include username
username alice secret 5 $1$5a3bb267$GMxzH3cixF6IBk2wvBsiA1
username bob secret 5 $1$b46a6ab6$mOIfvoax7TqBCSzdcnncZ.
username carl secret 5 $1$9e421dba$7DehpKiTNXGDP3RxcTmwi/
username dave secret 5 $1$d282c41a$cdLE1LSI3zOsXfoyQcdtv/
```

Quatre comptes : `alice`, `bob`, `carl`, `dave`. Vous demandez à Adèle. Elle n'a jamais employé d'Alice. Basile n'a jamais entendu parler de Bob. Ce sont sans doute les comptes d'essai de la personne qui a préparé les routeurs avant de les expédier.

::: warning
Un compte dont personne ne sait à qui il appartient n'est pas un détail : c'est une porte. On appelle cela un **compte fantôme**, et c'est l'un des premiers constats de tout audit. Une machine sortie du carton, reconditionnée ou « préparée » par un prestataire en contient presque toujours.
:::

Dehors :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#no username alice
R-ORVALLE(config)#no username bob
R-ORVALLE(config)#no username carl
R-ORVALLE(config)#no username dave
R-ORVALLE(config)#end
*Jan  4 07:30:05.615: %SYS-5-CONFIG_I: Configured from console by console
```

Notez la grammaire : `no` devant la commande qui les avait créés. (Nous créerons de vrais comptes, un par personne, au chapitre 19.)

### Une serrure, puis une bonne serrure

Protégeons maintenant `enable`, la porte des pleins pouvoirs. La commande qui vient naturellement à l'esprit est celle-ci :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#enable password orvalle
R-ORVALLE(config)#end
*Jan  4 07:30:05.615: %SYS-5-CONFIG_I: Configured from console by console
```

C'est fait ! Vraiment ? Regardons ce que le routeur a écrit dans son carnet :

```ios
R-ORVALLE#show running-config | include enable
enable password orvalle
```

Le mot de passe est **en clair**. Quiconque passe derrière votre épaule, lit une sauvegarde, ou reçoit cette configuration par courriel connaît le mot de passe. Il existe bien une commande qui promet d'arranger cela :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#service password-encryption
R-ORVALLE(config)#end
*Jan  4 07:30:05.615: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-ORVALLE#show running-config | include enable
enable password 7 000B011005570703
```

::: question
Voilà, `000B011005570703`, c'est illisible. Problème réglé ?
:::

Hélas, non. Ce `7` désigne un procédé de brouillage vieux de plusieurs décennies, dont la clé est la même sur tous les équipements Cisco du monde. N'importe quel moteur de recherche vous proposera un site qui le défait en un clic. C'est un paravent, pas une serrure : il protège du regard par-dessus l'épaule, et de rien d'autre.

La vraie serrure s'appelle `enable secret` :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#no enable password
R-ORVALLE(config)#enable secret Automate-1874
R-ORVALLE(config)#end
*Jan  4 07:30:05.615: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-ORVALLE#show running-config | include enable
enable secret 5 $1$97377efa$NpOU71zTYg.IacgPnDG2s0
```

Cette fois, le `5` désigne une **empreinte** (*hash*) : un calcul à sens unique. Le routeur ne connaît pas votre mot de passe ; il connaît seulement de quoi vérifier que vous, vous le connaissez. Et `service password-encryption` reste utile pour les autres mots de passe de la configuration, ceux qui n'ont pas mieux que le type 7.

::: remember
`enable password` : jamais. `enable secret` : toujours. Si une configuration contient les deux, c'est `enable secret` qui compte, et l'autre n'est plus qu'une information offerte à un attaquant.
:::

::: info
Le type `5` repose sur MD5, qui a vieilli : une machine moderne essaie beaucoup de mots de passe par seconde contre lui. Les versions récentes d'IOS proposent mieux, avec `enable algorithm-type scrypt secret`, qui produit un type `9`. Nous y reviendrons au chapitre 36, en regardant le musée avec l'œil d'un auditeur. En attendant, un mot de passe long vaut toutes les options du monde.
:::

Essayons la serrure. On sort, on revient, et on tape le mot de passe quand le routeur dit `Password:` (rien ne s'affiche pendant la frappe, c'est voulu) :

```ios
R-ORVALLE#disable
R-ORVALLE>enable
R-ORVALLE#show privilege
Current privilege level is 15
```

Dans ce livre, le mot de passe d'`enable` sera `Automate-1874` sur tous les équipements du musée. 1874, c'est l'année d'ouverture du musée, gravée au-dessus de la porte. Dans la vraie vie, choisissez-en un qui ne soit pas gravé dans la pierre de la façade.

### Une faute de frappe qui coûte une minute

Tout le monde la fait :

```ios
R-ORVALLE#shwo clock
Translating "shwo"...domain server (255.255.255.255)
% Unknown command or computer name, or unable to find computer address
```

::: error
`Translating "shwo"...domain server (255.255.255.255)` : voilà la quatrième plainte d'IOS. Le routeur n'a pas reconnu `shwo` comme une commande. Il s'est dit que c'était peut-être **le nom d'une machine** à laquelle vous vouliez vous connecter, et il est parti demander son adresse à la cantonade. Sur un vrai routeur, vous restez planté là une bonne trentaine de secondes. (Pour l'interrompre : `Ctrl` + `Maj` + `6`.)
:::

On lui fait passer cette lubie, et on règle deux ou trois choses de confort par la même occasion :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#no ip domain-lookup
R-ORVALLE(config)#banner motd #Musee des Automates - acces reserve au personnel autorise#
R-ORVALLE(config)#line console 0
R-ORVALLE(config-line)#logging synchronous
R-ORVALLE(config-line)#exec-timeout 10 0
R-ORVALLE(config-line)#end
*Jan  4 07:30:05.615: %SYS-5-CONFIG_I: Configured from console by console
```

- `no ip domain-lookup` : ne cherche pas à traduire mes fautes de frappe ;
- `banner motd` affiche un message à quiconque se présente. Le `#` n'en fait pas partie : c'est vous qui choisissez le caractère qui ouvre et ferme le texte ;
- `line console 0` ouvre le tiroir du câble console ;
- `logging synchronous` empêche les messages du journal de couper votre phrase en deux pendant que vous tapez ;
- `exec-timeout 10 0` ferme la session au bout de dix minutes sans frappe. Le portable oublié ouvert sur l'armoire est un grand classique.

::: question
Une bannière, ça sert vraiment à quelque chose ? Ça n'arrête personne.
:::

Cela n'arrête personne, mais cela empêche de dire « je ne savais pas ». Dans beaucoup de pays, il est plus facile de poursuivre quelqu'un qui a passé une porte marquée « privé ». Pour cette raison, on n'y écrit **jamais** « Bienvenue », et on n'y donne aucun renseignement : ni modèle, ni version, ni numéro de téléphone du service informatique.

### Deux mémoires

Tout ce que vous venez de faire tient dans la mémoire vive du routeur. Voyons ce qu'il lirait s'il redémarrait maintenant :

```ios
R-ORVALLE#show startup-config
% startup-config is not present
```

*Rien.* Coupez le courant, et le routeur se réveille comme au premier jour : pas de mot de passe, et Alice, Bob, Carl et Dave de retour dans leurs fauteuils.

Un équipement Cisco a deux configurations :

| | Où | Quand s'en sert-il ? |
|---|---|---|
| `running-config` | mémoire vive | maintenant, à chaque instant |
| `startup-config` | mémoire permanente (NVRAM) | au démarrage, et seulement là |

Vous modifiez toujours la première. C'est à vous de recopier l'une dans l'autre :

```ios
R-ORVALLE#copy running-config startup-config
Destination filename [startup-config]?
Building configuration...
[OK]
```

Le routeur propose un nom de fichier entre crochets : validez avec Entrée, c'est le bon. Et maintenant :

```ios
R-ORVALLE#show startup-config | include hostname|enable|banner
hostname R-ORVALLE
enable secret 5 $1$97377efa$NpOU71zTYg.IacgPnDG2s0
banner motd ^CMusee des Automates - acces reserve au personnel autorise^C
```

::: remember
`copy running-config startup-config`, ou son raccourci `write memory`. **Pas de `[OK]`, pas de souvenir.** C'est l'oubli le plus fréquent de tout le métier, et il se révèle toujours le jour d'une coupure de courant.
:::

::: info
Cet oubli a aussi un bon côté. Vous avez tapé une bêtise et le routeur ne répond plus ? Tant que vous n'avez rien enregistré, il suffit de le redémarrer pour retrouver l'état d'avant. Des administrateurs très sérieux en ont fait une technique, que nous verrons au chapitre 24.
:::

### Exercice

Faites subir le même traitement à `SW-COEUR`, en une seule fois : supprimez les comptes fantômes, posez `enable secret`, la bannière, les réglages de la console, et enregistrez. Puis prouvez, avec une seule commande, qu'il ne reste aucun compte et que le mot de passe est bien protégé.

::: info
**Correction.**

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#no ip domain-lookup
SW-COEUR(config)#no username alice
SW-COEUR(config)#no username bob
SW-COEUR(config)#no username carl
SW-COEUR(config)#no username dave
SW-COEUR(config)#service password-encryption
SW-COEUR(config)#enable secret Automate-1874
SW-COEUR(config)#banner motd #Musee des Automates - acces reserve au personnel autorise#
SW-COEUR(config)#line console 0
SW-COEUR(config-line)#logging synchronous
SW-COEUR(config-line)#exec-timeout 10 0
SW-COEUR(config-line)#end
*Jan  4 07:30:05.615: %SYS-5-CONFIG_I: Configured from console by console
SW-COEUR#write memory
Building configuration...
[OK]
```

```ios
SW-COEUR#show running-config | include username|enable|domain
enable secret 5 $1$97377efa$NpOU71zTYg.IacgPnDG2s0
no ip domain-lookup
```

Aucune ligne `username`, un secret de type 5, et plus de traduction des fautes de frappe. Copiez ces lignes dans un fichier texte : c'est votre première **configuration de référence**, celle que tout équipement du musée recevra le jour de son arrivée. Elle ressert dès la fin de cette partie.
:::

### En résumé

- Avant d'ajouter une serrure, on regarde qui a déjà une clé : `show running-config | include username`.
- `enable secret` stocke une empreinte ; `enable password` et le type 7 ne protègent de rien.
- Une bannière avertit, elle n'accueille pas.
- `no ip domain-lookup`, `logging synchronous` et `exec-timeout` rendent la console vivable.
- La `running-config` agit, la `startup-config` se souvient, et c'est à vous de recopier l'une dans l'autre.
