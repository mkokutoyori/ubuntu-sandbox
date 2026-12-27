# Partie 1 : Comprendre avant de protéger {.part}

::: part-intro
On ne protège bien que ce que l'on comprend. Dans cette première partie, nous allons découvrir ce que veut dire « sécuriser » un serveur Windows et ce qui le menace vraiment, installer notre laboratoire, apprendre à survivre dans PowerShell, puis dresser un premier état des lieux de notre serveur, exactement comme le ferait un attaquant. Vous allez voir : le tableau n'est pas joli.
:::

## Pourquoi sécuriser un serveur ?

Imaginez que vous venez de reprendre un petit immeuble de bureaux. Avant même de poser vos affaires, vous faites le tour : la porte d'entrée ferme-t-elle à clé ? Et la porte de service ? Cette fenêtre du sous-sol, qui ne ferme plus depuis des années ? Qui possède un double des clés ? Le précédent gestionnaire en a-t-il laissé un sous le paillasson ?

Sécuriser un serveur, c'est exactement la même démarche. Un serveur est un immeuble qui a beaucoup de portes et de fenêtres, que des inconnus essaient d'ouvrir **jour et nuit**, et dont l'ancien gestionnaire a souvent laissé des doubles des clés un peu partout.

### Qu'est-ce qu'un serveur ?

Un **serveur** est un ordinateur dont le rôle est de **rendre un service** à d'autres ordinateurs, les **clients** : leur fournir des fichiers, des pages web, des comptes de connexion, des adresses IP, l'accès à une base de données… Il tourne jour et nuit, souvent sans personne devant. Un serveur Windows, c'est tout simplement une machine qui fait tourner *Windows Server*, une version de Windows prévue pour cela : même noyau que le Windows de votre poste de travail, mais avec des **rôles** en plus (serveur de fichiers, annuaire d'entreprise, serveur web…), des outils d'administration à distance, et des attentes très différentes sur la disponibilité.

Notre serveur à nous s'appelle `SRV-ARPEGE`. Il héberge le dossier partagé de la comptabilité : c'est là que se trouvent les fichiers de tous les clients du cabinet. Si ce serveur tombe, ou s'il parle à n'importe qui, le cabinet est en danger.

### Les trois piliers

En sécurité informatique, on protège toujours trois choses, qu'on désigne par trois initiales (les Anglo-Saxons disent *CIA*, ce qui prête à confusion ; nous dirons **CID**) :

| Pilier | Question | Exemple d'atteinte |
|--------|----------|--------------------|
| **C**onfidentialité | Seuls ceux qui en ont le droit peuvent-ils **lire** ? | Un inconnu télécharge le fichier des clients |
| **I**ntégrité | Seuls ceux qui en ont le droit peuvent-ils **modifier** ? | Quelqu'un change un solde dans un fichier |
| **D**isponibilité | Les données et le service sont-ils **là quand on en a besoin** ? | Un rançongiciel chiffre tous les fichiers |

À ces trois piliers, on en ajoute un quatrième, que nous verrons beaucoup dans la partie sur les journaux : la **traçabilité**. Savoir **qui a fait quoi, et quand**, pour comprendre ce qui s'est passé après coup, et pour pouvoir le prouver.

::: remember
Sécuriser, ce n'est pas « tout bloquer ». Un serveur éteint et débranché est parfaitement sûr, et parfaitement inutile. Sécuriser, c'est **ouvrir exactement ce qui est nécessaire, à exactement ceux qui en ont besoin, et surveiller le reste**.
:::

### La surface d'attaque

Chaque service qui répond sur le réseau est une porte. Plus il y en a, plus il y a de chances qu'une soit mal fermée. L'ensemble de ces portes s'appelle la **surface d'attaque**. Un Windows Server qui sort de l'installation en expose déjà plusieurs : le partage de fichiers (SMB), les appels de procédure distante (RPC), parfois le Bureau à distance (RDP)… Un bon administrateur passe son temps à **réduire** cette surface : fermer ce qui ne sert pas, restreindre ce qui reste.

### Qui attaque, et comment ?

Il y a deux idées reçues, et elles sont fausses toutes les deux.

**« Je suis trop petit pour intéresser les pirates. »** Faux. La grande majorité des attaques sont menées par des **robots** qui balayent Internet entier, adresse après adresse, à la recherche de n'importe quelle machine mal protégée. Le robot ne sait pas qui vous êtes et s'en moque : il cherche une porte ouverte, pas une cible.

**« Les pirates utilisent des techniques ultra-sophistiquées. »** Faux, aussi. Les rapports d'incidents le répètent d'année en année : les attaques réussissent presque toujours grâce à des **mots de passe faibles ou réutilisés**, à des **services exposés sans nécessité**, à des **correctifs non installés** et à des **droits trop larges**. Pas de génie là-dedans : de la négligence.

Un attaquant suit, en général, la même séquence :

1. la **reconnaissance** : quelles machines, quels ports ouverts, quels services ?
2. l'**accès initial** : deviner un mot de passe, exploiter une faille ;
3. l'**élévation de privilèges** : devenir administrateur ;
4. les **mouvements latéraux** : passer d'une machine à l'autre ;
5. l'**action sur l'objectif** : voler, chiffrer, détruire.

Notre cours suit la logique inverse : nous allons **couper chaque maillon** de cette chaîne.

### Deux principes à graver

**La défense en profondeur.** Aucune protection n'est parfaite. On en empile donc plusieurs, indépendantes : un pare-feu sur le routeur, un pare-feu sur le serveur, des mots de passe solides, des droits restreints, des journaux qui surveillent. Pour entrer, l'attaquant doit franchir **toutes** les couches, alors que vous n'avez besoin d'en réussir qu'**une**.

**Le moindre privilège.** Chaque compte, chaque programme, chaque service reçoit **uniquement** les droits dont il a besoin pour son travail. Marie, la comptable, doit pouvoir lire et modifier les fichiers de la compta. Elle n'a **aucune** raison d'être administratrice de la machine. Si son compte est un jour compromis, les dégâts s'arrêtent là où s'arrêtent ses droits.

### Voyons à quoi ça ressemble

Assez de théorie. Je vous ai promis de vous montrer à quel point il est facile, aujourd'hui, d'entrer dans le serveur du cabinet. Ne cherchez pas à comprendre les commandes qui suivent : nous les étudierons en détail dans les prochains chapitres. Contentez-vous d'observer ce que voit un attaquant.

Nous sommes sur `PC-PIRATE`, une machine branchée « sur Internet », de l'autre côté du routeur du cabinet. Première étape de toute attaque : la **reconnaissance**. On demande à un outil nommé `nmap` de frapper aux portes courantes du serveur et de nous dire lesquelles sont ouvertes :

```console
root@pc-pirate:~# nmap 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 08:10 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000036s latency).
Not shown: 995 filtered tcp ports (no-response)
PORT     STATE SERVICE
135/tcp  open  msrpc
139/tcp  open  netbios-ssn
445/tcp  open  microsoft-ds
3389/tcp open  ms-wbt-server
5985/tcp open  wsman

Nmap done: 1 IP address (1 host up) scanned in 6.00 seconds
```

Ce serveur laisse ouvertes cinq portes bien connues : `135` (les appels de procédure distante de Windows), `139` et `445` (le partage de fichiers), `5985` (l'administration à distance par PowerShell, nous y viendrons au chapitre 14) et surtout `3389`, le **Bureau à distance** : c'est la porte par laquelle un administrateur se connecte « comme s'il était devant la machine », et c'est la favorite des robots.

Deuxième étape : interroger le partage de fichiers. Il faut un compte. Dans la vraie vie, l'attaquant en trouve un par hameçonnage (un faux courriel qui pousse à le donner), par un mot de passe qui a fuité sur un autre site, ou en les essayant tous. Ici, supposons qu'il ait obtenu celui de Marie, la comptable : `marie`, mot de passe `Compta2020`. Que voit-il ?

```console
root@pc-pirate:~# smbclient -L //192.168.20.10 -U marie%Compta2020
	Sharename       Type      Comment
	---------       ----      -------
	ADMIN$          Disk      Remote Admin
	C$              Disk      Default share
	IPC$            IPC       Remote IPC
	Compta          Disk
SMB1 disabled -- no workgroup available
```

Le partage `Compta` est là, avec les partages administratifs `ADMIN$`, `C$` et `IPC$` que Windows crée tout seul (nous y reviendrons au chapitre 8). Reste à essayer le compte `Administrator`, avec le mot de passe devinable qui a causé tous les malheurs du cabinet, et à emporter le fichier des clients :

```console
root@pc-pirate:~# smbclient //192.168.20.10/Compta -U Administrator%Arpege2020 -c 'get clients.csv /tmp/clients.csv'
getting file \clients.csv of size 94 as /tmp/clients.csv (940000.0 KiloBytes/sec) (average inf KiloBytes/sec)
root@pc-pirate:~# cat /tmp/clients.csv
id;client;solde
1;Boulangerie Dupain;1250.40
2;Garage Moteur;8790.00
3;Cabinet Lumiere;430.15
```

Et voilà. Pas de génie, pas d'écran vert, pas de musique inquiétante : **une seule commande**, et l'attaquant a copié chez lui le fichier des clients, avec leurs soldes. Et comme il est administrateur, il peut tout aussi bien tout modifier, tout effacer, ou tout chiffrer.

Un robot aurait trouvé ce mot de passe en quelques minutes. Il ne nous reste plus qu'à fermer toutes ces portes, une par une. C'est l'objet de ce cours.

::: summary
- Un serveur rend des services à des clients ; un serveur Windows fait tourner *Windows Server* avec des **rôles**.
- La sécurité repose sur trois piliers : la **confidentialité**, l'**intégrité** et la **disponibilité** (CID), auxquels on ajoute la **traçabilité**.
- Sécuriser, ce n'est pas tout bloquer : c'est ouvrir exactement ce qui est nécessaire, à exactement ceux qui en ont besoin.
- Chaque service qui répond sur le réseau est une porte ; l'ensemble forme la **surface d'attaque**, qu'on cherche à réduire.
- La plupart des attaques sont menées par des **robots** qui ne choisissent pas leur cible, et exploitent des négligences banales : mots de passe faibles, services exposés, correctifs absents, droits trop larges.
- On empile plusieurs protections indépendantes : c'est la **défense en profondeur**.
- Chacun ne reçoit que les droits strictement nécessaires : c'est le **principe du moindre privilège**.
- La sécurité est un **processus**, pas un produit : vérifier, corriger, surveiller, recommencer.
:::
