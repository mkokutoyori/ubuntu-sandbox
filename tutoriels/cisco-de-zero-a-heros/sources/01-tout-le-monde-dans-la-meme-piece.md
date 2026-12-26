# Partie 1 : Les fondations {.part}

::: part-intro
Le premier jour, Adèle vous tend une clé et un trousseau de mots de passe dont aucun ne marche. Avant de construire quoi que ce soit, nous allons regarder le réseau du musée avec les yeux d'un visiteur, apprendre à parler aux équipements, et rétablir l'essentiel : un nom, une serrure, et une route vers l'extérieur.
:::

## Tout le monde dans la même pièce

Lundi 4 janvier, sept heures et demie du matin. Le musée est fermé, Firmin finit sa ronde, et vous venez de prendre votre poste d'administrateur réseau. Adèle Montreuil vous a accueilli avec un café et la capture d'écran du garçon.

« Expliquez-moi, dit-elle. Pas la solution. D'abord le problème. »

C'est une excellente demande. Allons nous asseoir à la place du garçon.

### Le visiteur

Le laboratoire contient un ordinateur nommé `PC-VISITEUR`, branché sur la même prise que lui, dans la galerie. (Si vous n'avez pas encore importé le laboratoire, lisez ce chapitre comme une histoire : nous ferons l'installation au suivant, et vous pourrez revenir taper ces commandes.)

Première question d'un curieux : *où suis-je ?*

{{step:ch01-visiteur}}

`ip -br address` affiche en bref les adresses de la machine. Ce poste a l'adresse `192.168.1.50`, suivie de `/24`.

::: question
C'est quoi, ce `/24` ?
:::

C'est le **masque**, écrit sous forme courte. Une adresse IP a deux morceaux : le début désigne le **réseau** (la rue), la fin désigne la **machine** (le numéro de la maison). Le masque dit où couper. `/24` signifie que les 24 premiers bits, c'est-à-dire les trois premiers nombres, désignent la rue. Notre visiteur habite donc au numéro 50 de la rue `192.168.1`. On écrit aussi ce masque `255.255.255.0` : c'est exactement la même information.

Et cela change tout, parce que **deux machines de la même rue se parlent directement**, sans passer par personne. Pas de gardien, pas de contrôle, pas de trace.

### Faire l'appel

Deuxième question du curieux : *qui d'autre habite ici ?*

{{step:ch01-appel}}

`nmap` est un outil de cartographie. Avec `-sn`, il se contente de demander à chaque numéro de la rue, de `.0` à `.255` : « il y a quelqu'un ? » Cinq machines ont répondu, visiteur compris. En une douzaine de secondes, il connaît leur adresse, et il lui suffit de leur poser quelques questions pour savoir qui elles sont.

Celle qui se termine par `.20`, par exemple. Il ouvre un navigateur, ou plus simplement :

{{step:ch01-caisse}}

Voilà la caisse. Le garçon n'a rien forcé. Il a demandé une page web, et on la lui a donnée, comme on l'aurait donnée à Nour à son guichet, parce que du point de vue du réseau **il n'y a aucune différence entre Nour et lui**.

### Compter les portes

Un curieux moins bien élevé continuerait :

{{step:ch01-portes}}

Une machine offre ses services derrière des **ports**, des portes numérotées. `nmap -F` toque aux cent plus courantes. Le serveur en a deux ouvertes : le site web (80), et l'administration à distance (22, SSH). Cette seconde porte est protégée par un mot de passe, soit. Mais elle est là, et le visiteur a tout son dimanche pour essayer des mots de passe.

Et ça marche aussi dans l'autre sens, bien sûr. Le poste de la billetterie voit le visiteur :

{{step:ch01-billetterie}}

Si l'ordinateur du visiteur est infecté, il peut contaminer la billetterie. Si c'est la billetterie qui l'est, elle peut contaminer les visiteurs. Tout le monde respire le même air.

### Le vrai problème

Dessinons ce que nous venons de découvrir.

<figure><img src="figures/musee-a-plat.svg" alt="Le réseau du musée le premier jour : tout le monde sur le même réseau 192.168.1.0/24"/><figcaption>Le premier jour : une seule rue, aucune porte</figcaption></figure>

Adèle regarde le dessin un moment.

« Donc le problème n'est pas la prise.

— Non. Si je bouche la prise, il reste celle du couloir, celle de la salle de conférence, et l'ordinateur portable de n'importe quel prestataire. Le problème, c'est qu'une fois entré, *on est arrivé*. »

C'est ce qu'on appelle un **réseau à plat**. Il est né sans mauvaise intention : il y a six ans, Basile, le restaurateur, a acheté des commutateurs, les a sortis de leur carton, a branché les câbles là où ça rentrait, et *ça a marché*. C'est d'ailleurs la grande qualité et le grand défaut de ces machines : elles marchent sans qu'on leur dise rien. Et tant qu'on ne leur dit rien, elles laissent tout le monde parler à tout le monde.

::: remember
Un réseau qui marche n'est pas un réseau administré. Tant que personne ne lui a donné de règles, un commutateur n'en a qu'une seule : *tout le monde peut parler à tout le monde.*
:::

### Et dehors ?

« Au moins, soupire Adèle, le reste du monde ne peut pas entrer.

— Pour l'instant, le reste du monde ne peut pas entrer parce que nous ne pouvons pas sortir. »

Démonstration depuis votre poste, `PC-RESEAU` :

{{step:ch01-dehors}}

`198.51.100.10` est un site web quelque part sur Internet. `Destination Host Unreachable` : injoignable. Le poste sait qu'il doit donner ses paquets à un certain `192.168.1.1`, sa **passerelle**, et personne ne porte cette adresse. Le musée a changé d'opérateur en décembre, les deux nouveaux routeurs sont arrivés dans leur carton, et ils y sont encore, du moins logiquement : quelqu'un les a vissés dans l'armoire et câblés, mais personne ne leur a donné la moindre configuration.

### Ce que fait un administrateur réseau

« Alors, quel est votre programme ? » demande Adèle.

Voici ce que vous écrivez sur le tableau blanc du local technique, et qui sera aussi le plan de ce livre :

| Il faut que… | On appelle ça… | Partie |
|---|---|---|
| les équipements aient un nom, une serrure et une mémoire | la configuration de base | 1 |
| chacun soit dans sa pièce, avec des couloirs entre les pièces | la segmentation et le routage | 2 |
| une panne de câble ou de routeur ne se remarque pas | la redondance | 2 |
| on sache qui a fait quoi, quand, et ce qui se passe en ce moment | l'administration | 3 |
| les gens n'entrent que là où ils ont affaire | le filtrage | 4 |
| on puisse prouver tout ce qui précède | l'audit | 4 |

Remarquez l'ordre. La sécurité arrive en dernier dans le livre, mais elle commence tout de suite : on ne met pas de serrures sur des murs qui n'existent pas.

::: question
Pourquoi Cisco ?
:::

Parce que vous avez de bonnes chances d'en croiser : la marque équipe depuis des décennies une grande partie des entreprises, des administrations et des opérateurs. Et parce que son langage de commande, **IOS**, a tellement marqué la profession que beaucoup d'autres constructeurs l'imitent. Les idées de ce livre (réseaux virtuels, routage, filtrage) valent partout ; les mots que vous allez apprendre vous serviront presque partout.

### Exercice

Vous avez vu ce que le visiteur découvre du serveur. Découvrez ce qu'il peut apprendre du poste de la directrice, `192.168.1.40`. Combien de portes ouvertes ? Et qu'en pensez-vous ?

::: info
**Correction.**

{{step:ch01-ex-direction}}

Quatre portes. `445` et `139` sont le partage de fichiers de Windows, `135` son standard téléphonique interne, et `22` une administration à distance. Aucune n'est une faute en soi : c'est ce que montre un Windows ordinaire à ses voisins. La faute, c'est que le visiteur de la galerie soit l'un de ces voisins.
:::

### En résumé

- Une adresse IP a une partie *réseau* et une partie *machine* ; le masque (`/24`, ou `255.255.255.0`) dit où couper.
- Deux machines du même réseau se parlent **directement** : aucun équipement ne contrôle ce qu'elles se disent.
- Le musée est un réseau **à plat** : la caisse, la direction et les visiteurs sont voisins.
- Pour sortir de son réseau, une machine passe par une **passerelle**. Celle du musée n'existe pas encore.
- Administrer un réseau, c'est lui donner des règles, les surveiller, et pouvoir les prouver.
