## Durcir le pare-feu et sauvegarder sa configuration

Un pare-feu est l'équipement de sécurité de l'entreprise… et lui-même une cible de choix. Si un attaquant en prend le contrôle, il dispose de la clé de toutes les portes. **Durcir** (*hardening*) un équipement, c'est réduire sa surface d'attaque et renforcer ses défenses : désactiver ce qui n'est pas nécessaire, restreindre qui peut l'administrer, exiger des mots de passe solides, journaliser. Ce chapitre rassemble les réglages qui comptent vraiment.

### 1. Qui peut administrer, depuis où ?

Le premier contrôle est celui de l'**accès d'administration** : sur quelles interfaces le pare-feu répond-il à `https` et `ssh` ? Relisons notre WAN et notre LAN :

{{step:ch22-audit-acces}}

Le WAN n'accepte que `ping` : personne d'Internet ne peut tenter de se connecter à l'administration. Le LAN accepte `https` et `ssh`, c'est le minimum utile. Aucun `http` (en clair) ni `telnet` (en clair, obsolète) n'est ouvert nulle part : un mot de passe d'administrateur ne doit jamais transiter en clair.

::: warning
La règle : on n'ouvre `https`/`ssh` que sur une interface **interne**, et idéalement depuis un **réseau de gestion** dédié. Un administrateur qui ouvre l'administration sur `wan1` « juste cinq minutes pour dépanner » est, statistiquement, à l'origine d'une partie des compromissions de pare-feu.
:::

### 2. Des mots de passe solides

Par défaut, un compte administrateur peut avoir un mot de passe d'un seul caractère. La **politique de mots de passe** met fin à cela :

{{step:ch22-mots-de-passe}}

Elle exige douze caractères au minimum, avec minuscule, majuscule, chiffre et caractère spécial. Vérifions qu'elle est réellement appliquée : on tente de créer un compte avec le mot de passe `1234` :

{{step:ch22-mot-de-passe-faible}}

Le pare-feu **refuse** (`the password policy asks for at least 12 characters`), et la commande `abort` annule la création du compte `stagiaire`. Le contrôle fait ce qu'il annonce ; un contrôle qu'on n'a pas testé n'est qu'une promesse.

### 3. Chacun son rôle : des profils d'administrateur

Le compte `admin` d'usine a **tous les droits**. Donner ce compte à tout le monde, c'est comme donner le passe-partout de l'immeuble à chaque locataire. On crée donc des comptes **nominatifs**, avec un **profil** qui limite ce qu'ils peuvent faire. Voici un profil en **lecture seule**, et un compte pour l'auditeur, utilisable **uniquement depuis un poste précis** (`trusthost1`) :

{{step:ch22-profil}}

Le mot de passe est stocké chiffré (`ENC`). `accprofile "lecture-seule"` : l'auditeur peut tout **lire**, rien **modifier**. `trusthost1 192.168.10.10 255.255.255.255` : même avec le bon mot de passe, il ne peut se connecter que depuis cette adresse. Deux protections de plus qui valent mieux qu'un mot de passe seul.

::: remember
Le principe du **moindre privilège** : chacun reçoit les droits strictement nécessaires à sa mission. Un compte par personne, jamais de compte partagé, jamais de super-administrateur « par commodité ».
:::

### 4. Verrouillage et ports

Un attaquant qui essaie des mots de passe en boucle (attaque par force brute) doit être arrêté. On verrouille le compte après trois échecs, pendant cinq minutes. On peut aussi déplacer les ports d'administration, un petit obstacle qui écarte les scans automatiques les plus paresseux (ce n'est **pas** une vraie protection, juste du bruit en moins dans les journaux) :

{{step:ch22-verrouillage}}

### 5. Une bannière légale

Avant même de demander un mot de passe, le pare-feu peut afficher un avertissement. Cela n'arrête aucun pirate, mais c'est **juridiquement important** : on ne peut pas poursuivre quelqu'un pour intrusion si l'accès ne portait aucun avertissement indiquant qu'il était réservé.

{{step:ch22-banniere}}

### 6. Sauvegarder

Un durcissement qu'on perd à la première panne ne sert à rien. Il faut **sauvegarder la configuration**, régulièrement, à un endroit **externe au pare-feu**, et la **chiffrer** : une configuration contient des secrets (clés pré-partagées, comptes). FortiOS sait envoyer une sauvegarde chiffrée à un serveur **TFTP** (*Trivial File Transfer Protocol*), un protocole de transfert de fichiers minimaliste, sans authentification, sur UDP 69.

Il nous faut donc un serveur TFTP. Le poste d'administration fera l'affaire : sous Ubuntu, le serveur le plus courant est `tftpd-hpa`. Installons-le et regardons sa configuration :

{{step:ch22-tftp-installer}}

Le serveur sert le répertoire `/srv/tftp`, sous l'identité d'un utilisateur système `tftp` créé par le paquet. L'option `--secure` l'enferme dans ce répertoire : un client ne peut pas demander `../../etc/shadow`.

::: warning
Par défaut, `tftpd-hpa` **refuse de créer** un fichier qui n'existe pas encore : un client ne peut écrire que par-dessus un fichier déjà présent. C'est une protection volontaire (TFTP n'a aucune authentification : n'importe qui sur le réseau pourrait déposer des fichiers). Pour recevoir des sauvegardes sous des noms nouveaux, il faut ajouter l'option `--create`, et réserver l'accès au serveur aux seuls équipements qui sauvegardent.
:::

Ajoutons `--create` et redémarrons le service :

{{step:ch22-tftp-create}}

Le pare-feu peut maintenant envoyer sa sauvegarde. La dernière valeur de la commande est le **mot de passe de chiffrement** du fichier : sans lui, la restauration est impossible. On le conserve ailleurs que dans le fichier lui-même, dans un coffre.

{{step:ch22-sauvegarde}}

Vérifions sur le serveur que le fichier est bien arrivé, et qu'il est illisible sans le mot de passe :

{{step:ch22-fichier}}

Le fichier appartient à l'utilisateur `tftp` (c'est le serveur qui l'a écrit) et commence par l'en-tête `#FGTCONFIG-ENCRYPTED-AES256-GCM`, suivi de données chiffrées : quelqu'un qui volerait ce fichier n'y lirait ni les adresses, ni les politiques, ni les secrets. La restauration se fait par la commande symétrique, `execute restore config tftp <fichier> <serveur> <mot de passe>`, qui remplace la configuration courante par celle du fichier (un vrai boîtier redémarre pour l'appliquer).

Une bonne politique de sauvegarde, c'est : une sauvegarde **avant chaque changement important**, une sauvegarde **quotidienne automatique**, plusieurs **versions conservées** (on compare une version à la précédente pour retrouver « qui a changé quoi », en complément du journal d'événements), un **test de restauration** régulier, et une copie **hors site**.

::: summary
- Le durcissement réduit la surface d'attaque : administration seulement sur des interfaces internes, jamais `http` ni `telnet`.
- Une **politique de mots de passe** doit être **testée** (créer un compte faible doit échouer).
- Des comptes **nominatifs**, des **profils** à moindre privilège, des **hôtes de confiance**.
- Verrouillage après échecs, bannière légale.
- Sauvegarde **chiffrée**, **externe**, **versionnée**, et **restaurée** à titre d'essai.
:::
