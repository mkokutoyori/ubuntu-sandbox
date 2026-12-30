## Le laboratoire du cabinet

Pour nous entraîner, il nous faut un terrain de jeu où l'on ne risque rien. Nous allons le construire dans le simulateur : un petit réseau d'entreprise avec les mêmes éléments que dans la vraie vie, mais qui tient dans votre navigateur.

### Les machines

Le Cabinet Arpège possède huit équipements :

| Machine | Type | Adresse | Rôle |
|---------|------|---------|------|
| `R-ARPEGE` | routeur Cisco | `192.168.10.1`, `192.168.20.1`, `203.0.113.1` | relie les postes, les serveurs et Internet |
| `SW-POSTES` | commutateur Cisco | `192.168.10.2` | réseau des postes |
| `SW-SERVEURS` | commutateur Cisco | `192.168.20.2` | réseau des serveurs |
| `PC-ADMIN` | Windows 11 | `192.168.10.10` | votre poste d'administration |
| `PC-COMPTA` | Windows 11 | `192.168.10.20` | le poste de Marie, la comptable |
| `SRV-ARPEGE` | Windows Server 2022 | `192.168.20.10` | **LE serveur à sécuriser** : fichiers de la compta, Bureau à distance |
| `SRV-SAUVEGARDE` | serveur Linux | `192.168.20.20` | sauvegardes et, plus tard, journaux |
| `PC-PIRATE` | Linux | `203.0.113.66` | l'attaquant, « sur Internet » |

Et voici comment tout cela est branché :

```text
                          Internet                      PC-PIRATE
                         203.0.113.0/24                203.0.113.66
                               |
                          R-ARPEGE (Cisco)
              Gi0/0 .1 ---------+--------- Gi0/1 .1
        192.168.10.0/24                  192.168.20.0/24
               |                                |
           SW-POSTES                       SW-SERVEURS
            |      |                        |         |
        PC-ADMIN  PC-COMPTA            SRV-ARPEGE  SRV-SAUVEGARDE
         .10        .20                  .10          .20
```

Le routeur est le **point de passage obligé** entre trois réseaux : celui des postes, celui des serveurs et « Internet ». Ce découpage n'est pas innocent : séparer les postes des serveurs, c'est déjà de la sécurité. Nous en profiterons aux chapitres 16 et 23, quand il s'agira de trier les visiteurs.

### Un serveur volontairement mal tenu

Au départ, `SRV-ARPEGE` est dans l'état où un administrateur pressé l'aurait laissé :

- le mot de passe de `Administrator` est `Arpege2020` ;
- le compte de Marie fait partie du groupe **Administrateurs**, et un compte `stagiaire`, oublié depuis l'été 2023, aussi ;
- le dossier `C:\Compta` est partagé à **tout le monde** en contrôle total ;
- le Bureau à distance est activé et ouvert ;
- aucune règle de pare-feu n'a été durcie, aucun audit n'a été réglé.

Chaque chapitre corrigera un de ces défauts.

### Charger le laboratoire

Le laboratoire de départ s'appelle `labs/00-cabinet.json`. Pour le charger :

1. lancez le simulateur (`npm run dev`, puis <http://localhost:8080>) ;
2. dans la barre d'outils, cliquez sur **Importer** et choisissez `00-cabinet.json` ;
3. le schéma apparaît : huit équipements et sept câbles.

Double-cliquez sur un équipement pour ouvrir son terminal : une console **PowerShell** pour les machines Windows, un **shell bash** pour les machines Linux, une **console Cisco IOS** pour le routeur et les commutateurs.

::: info
Dans ce livre, les commandes tapées sur une machine Windows s'écrivent après une invite `PS C:\Users\...>` : c'est PowerShell. Sur Linux, l'invite se termine par `#` ou `$`. Sur le routeur, elle se termine par `>` ou `#`.
:::

### Vérifier que tout fonctionne

Avant de toucher à quoi que ce soit, vérifions que le réseau est sain. Sur `PC-ADMIN`, deux commandes que nous détaillerons plus tard : `hostname` (« comment tu t'appelles ? ») et `ipconfig` (« quelle est ta configuration réseau ? ») :

{{step:ch02-pc-admin}}

Ce poste a l'adresse `192.168.10.10` et passe par `192.168.10.1`, le routeur, pour sortir de son réseau. Faisons parler au serveur, de l'autre côté du routeur, avec `ping` :

{{step:ch02-ping-serveur}}

Deux paquets envoyés, deux reçus, aucun perdu : le serveur répond. Regardons à présent le routeur avec la commande Cisco `show ip interface brief`, qui liste ses interfaces :

{{step:ch02-routeur}}

Chaque interface a son adresse, l'état `up` et le protocole `up` : les trois réseaux sont reliés. Voyons maintenant le serveur lui-même :

{{step:ch02-serveur}}

Et la machine de sauvegarde, sous Linux :

{{step:ch02-sauvegarde}}

Enfin le pirate, qui est sur un autre réseau mais qui joint le serveur sans aucun obstacle (rien ne l'en empêche, et c'est bien le problème) :

{{step:ch02-pirate}}

Terminons par la façon dont les employés utilisent le serveur : ils **montent le partage** `Compta` comme un lecteur réseau, ici le lecteur `Z:`. Depuis `PC-ADMIN`, en s'identifiant avec le compte de Marie (`/user:`, puis son mot de passe) puisque le serveur ne connaît pas l'utilisateur courant de ce poste :

{{step:ch02-partage}}

Le lecteur `Z:` pointe sur le dossier `C:\Compta` du serveur, et l'on y voit `clients.csv`. Tout est en place.

::: remember
Un laboratoire est un fichier : vous pouvez le recharger à volonté. Si vous faites une bêtise, **réimportez** `00-cabinet.json` et repartez de zéro.
:::

### À vous de jouer

Deux petits exercices, histoire de vérifier que le réseau n'est pas qu'un joli dessin. Cherchez d'abord, la correction ne s'envolera pas.

**1. Deux pings, deux chemins.** Depuis `PC-COMPTA`, le poste de Marie, vous allez faire un `ping` vers `PC-ADMIN`, puis un autre vers `SRV-SAUVEGARDE`. Avant de taper quoi que ce soit, regardez le schéma et répondez : lequel des deux passe par le routeur ? Tapez ensuite les commandes, et cherchez dans les réponses un détail qui le **prouve**.

**2. Le ping qui ment.** Un collègue doit vérifier une machine, `192.168.20.77`. Il tape ceci sur `PC-ADMIN`, et vous annonce fièrement : « Zéro pour cent de perte, elle répond ! »

{{step:ch02-exo-personne}}

Le laisseriez-vous rentrer chez lui là-dessus ?

### Correction

**1. Deux pings, deux chemins.** `PC-COMPTA` est en `192.168.10.20`. `PC-ADMIN` est en `192.168.10.10` : même réseau, ils se parlent directement, à travers le commutateur. `SRV-SAUVEGARDE` est en `192.168.20.20` : autre réseau, il faut passer par le routeur.

{{step:ch02-exo-deux-routes}}

La preuve est au bout des lignes : c'est le `TTL` (*Time To Live*, la durée de vie). Chaque machine écrit un nombre de départ sur ses paquets, et chaque routeur traversé en retire un. Un Windows part de 128, un Linux part de 64. `PC-ADMIN` nous arrive avec 128 : personne n'y a touché. `SRV-SAUVEGARDE` nous arrive avec 63 : il en manque un, donc un routeur est passé par là. Si vous aviez pensé que le `63` venait d'un réseau plus lent, regardez les temps : ils sont les mêmes.

**2. Le ping qui ment.** Votre collègue a lu la dernière ligne. Il fallait lire la première. **Qui** répond ? Pas `192.168.20.77`, mais `192.168.10.1` : le routeur. Et que dit-il ? `Destination host unreachable`, machine de destination introuvable. Il a cherché la machine sur le réseau des serveurs, personne n'a levé la main, et il vous prévient.

Pourquoi « 0 % de perte », alors ? Parce que Windows compte les **réponses**, bonnes ou mauvaises. Une lettre revenue avec la mention « inconnu à cette adresse » est bien une lettre reçue.

Et si l'on cherche une machine absente sur notre propre réseau ? Le routeur n'est plus dans l'histoire :

{{step:ch02-exo-voisin}}

Cette fois, c'est `PC-ADMIN` (`192.168.10.10`) qui se répond à lui-même. Il a appelé dans le couloir, il n'a entendu que le silence. Gardez ce réflexe : devant un `ping`, on lit d'abord **l'adresse qui répond**, ensuite seulement le pourcentage.

::: summary
- Notre terrain d'entraînement est le **réseau du Cabinet Arpège** : un routeur Cisco, deux commutateurs, deux postes Windows, un serveur Windows, un serveur Linux et un attaquant.
- `SRV-ARPEGE` est **volontairement mal tenu** : chaque chapitre corrigera un de ses défauts.
- Un laboratoire se charge avec le bouton **Importer** ; on peut le recharger autant de fois que nécessaire.
- Avant de modifier quoi que ce soit, on **vérifie que le réseau fonctionne** (`ping`, `ipconfig`, `show ip interface brief`).
:::
