## Durcir le pare-feu et sauvegarder sa configuration

Un pare-feu est l'équipement de sécurité de l'entreprise… et lui-même une cible de choix. Si un attaquant en prend le contrôle, il dispose de la clé de toutes les portes. **Durcir** (*hardening*) un équipement, c'est réduire sa surface d'attaque et renforcer ses défenses : désactiver ce qui n'est pas nécessaire, restreindre qui peut l'administrer, exiger des mots de passe solides, journaliser. Ce chapitre rassemble les réglages qui comptent vraiment.

### 1. Qui peut administrer, depuis où ?

Le premier contrôle est celui de l'**accès d'administration** : sur quelles interfaces le pare-feu répond-il à `https` et `ssh` ? Relisons notre WAN et notre LAN :

```fortios
FGT-01 # show system interface wan1
config system interface
    edit "wan1"
        set vdom "root"
        set ip 203.0.113.2 255.255.255.252
        set allowaccess ping
        set type physical
        set alias "INTERNET"
        set role wan
        set snmp-index 8
    next
end
FGT-01 # show system interface port1
config system interface
    edit "port1"
        set vdom "root"
        set ip 192.168.10.1 255.255.255.0
        set allowaccess ping https ssh
        set type physical
        set alias "LAN"
        set role lan
        set snmp-index 1
    next
end
```

Le WAN n'accepte que `ping` : personne d'Internet ne peut tenter de se connecter à l'administration. Le LAN accepte `https` et `ssh`, c'est le minimum utile. Aucun `http` (en clair) ni `telnet` (en clair, obsolète) n'est ouvert nulle part : un mot de passe d'administrateur ne doit jamais transiter en clair.

::: warning
La règle : on n'ouvre `https`/`ssh` que sur une interface **interne**, et idéalement depuis un **réseau de gestion** dédié. Un administrateur qui ouvre l'administration sur `wan1` « juste cinq minutes pour dépanner » est, statistiquement, à l'origine d'une partie des compromissions de pare-feu.
:::

### 2. Des mots de passe solides

Par défaut, un compte administrateur peut avoir un mot de passe d'un seul caractère. La **politique de mots de passe** met fin à cela :

```fortios
FGT-01 # config system password-policy
FGT-01 (password-policy) # set status enable
FGT-01 (password-policy) # set apply-to admin-password
FGT-01 (password-policy) # set minimum-length 12
FGT-01 (password-policy) # set min-lower-case-letter 1
FGT-01 (password-policy) # set min-upper-case-letter 1
FGT-01 (password-policy) # set min-non-alphanumeric 1
FGT-01 (password-policy) # set min-number 1
FGT-01 (password-policy) # end
FGT-01 # show system password-policy
config system password-policy
    set status enable
    set minimum-length 12
    set min-lower-case-letter 1
    set min-upper-case-letter 1
    set min-non-alphanumeric 1
    set min-number 1
end
```

Elle exige douze caractères au minimum, avec minuscule, majuscule, chiffre et caractère spécial. Vérifions qu'elle est réellement appliquée : on tente de créer un compte avec le mot de passe `1234` :

```fortios
FGT-01 # config system admin
FGT-01 (admin) # edit "stagiaire"
new entry 'stagiaire' added
FGT-01 (stagiaire) # set password "1234"
value parse error before '1234'
Command fail. Return code -61
NOTE: the password policy asks for at least 12 characters.
FGT-01 (stagiaire) # abort
```

Le pare-feu **refuse** (`the password policy asks for at least 12 characters`), et la commande `abort` annule la création du compte `stagiaire`. Le contrôle fait ce qu'il annonce ; un contrôle qu'on n'a pas testé n'est qu'une promesse.

### 3. Chacun son rôle : des profils d'administrateur

Le compte `admin` d'usine a **tous les droits**. Donner ce compte à tout le monde, c'est comme donner le passe-partout de l'immeuble à chaque locataire. On crée donc des comptes **nominatifs**, avec un **profil** qui limite ce qu'ils peuvent faire. Voici un profil en **lecture seule**, et un compte pour l'auditeur, utilisable **uniquement depuis un poste précis** (`trusthost1`) :

```fortios
FGT-01 # config system accprofile
FGT-01 (accprofile) # edit "lecture-seule"
new entry 'lecture-seule' added
FGT-01 (lecture-seule) # set secfabgrp read
FGT-01 (lecture-seule) # set ftviewgrp read
FGT-01 (lecture-seule) # set authgrp read
FGT-01 (lecture-seule) # set sysgrp read
FGT-01 (lecture-seule) # set netgrp read
FGT-01 (lecture-seule) # set loggrp read
FGT-01 (lecture-seule) # set fwgrp read
FGT-01 (lecture-seule) # set vpngrp read
FGT-01 (lecture-seule) # set utmgrp read
FGT-01 (lecture-seule) # set wifi read
FGT-01 (lecture-seule) # next
FGT-01 (accprofile) # end
FGT-01 # config system admin
FGT-01 (admin) # edit "auditeur"
new entry 'auditeur' added
FGT-01 (auditeur) # set accprofile "lecture-seule"
FGT-01 (auditeur) # set password "AuditeurBrumevent#2026"
FGT-01 (auditeur) # set trusthost1 192.168.10.10 255.255.255.255
FGT-01 (auditeur) # next
FGT-01 (admin) # end
FGT-01 # show system admin auditeur
config system admin
    edit "auditeur"
        set trusthost1 192.168.10.10 255.255.255.255
        set accprofile "lecture-seule"
        set password ENC BxoWHR0qJl8xGxgYCRcRCxAOQVVRRGV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11
    next
end
```

Le mot de passe est stocké chiffré (`ENC`). `accprofile "lecture-seule"` : l'auditeur peut tout **lire**, rien **modifier**. `trusthost1 192.168.10.10 255.255.255.255` : même avec le bon mot de passe, il ne peut se connecter que depuis cette adresse. Deux protections de plus qui valent mieux qu'un mot de passe seul.

::: remember
Le principe du **moindre privilège** : chacun reçoit les droits strictement nécessaires à sa mission. Un compte par personne, jamais de compte partagé, jamais de super-administrateur « par commodité ».
:::

### 4. Verrouillage et ports

Un attaquant qui essaie des mots de passe en boucle (attaque par force brute) doit être arrêté. On verrouille le compte après trois échecs, pendant cinq minutes. On peut aussi déplacer les ports d'administration, un petit obstacle qui écarte les scans automatiques les plus paresseux (ce n'est **pas** une vraie protection, juste du bruit en moins dans les journaux) :

```fortios
FGT-01 # config system global
FGT-01 (global) # set admin-lockout-threshold 3
FGT-01 (global) # set admin-lockout-duration 300
FGT-01 (global) # set admin-sport 8443
FGT-01 (global) # set admin-ssh-port 2222
FGT-01 (global) # end
FGT-01 # show full-configuration system global
[... 4 lignes omises ...]
    set admin-lockout-duration 300
    set admin-lockout-threshold 3
[... 3 lignes omises ...]
    set admin-sport 8443
[... 1 ligne omise ...]
    set admin-ssh-port 2222
[... 44 lignes omises ...]
```

### 5. Une bannière légale

Avant même de demander un mot de passe, le pare-feu peut afficher un avertissement. Cela n'arrête aucun pirate, mais c'est **juridiquement utile** : un intrus ne pourra pas prétendre qu'il ignorait que l'accès était réservé, et vos administrateurs savent que leurs actions sont journalisées. Faites valider le texte par votre service juridique.

```fortios
FGT-01 # config system global
FGT-01 (global) # set pre-login-banner enable
FGT-01 (global) # end
FGT-01 # config system replacemsg admin "pre_admin-disclaimer-text"
new entry 'pre_admin-disclaimer-text' added
FGT-01 (pre_admin-discla~ext) # set buffer "ACCES RESERVE AUX PERSONNES AUTORISEES. TOUTE ACTION EST JOURNALISEE."
FGT-01 (pre_admin-discla~ext) # next
FGT-01 (admin) # end
```

### 6. Sauvegarder

Un durcissement qu'on perd à la première panne ne sert à rien. Il faut **sauvegarder la configuration**, régulièrement, à un endroit **externe au pare-feu**, et la **chiffrer** : une configuration contient des secrets (clés pré-partagées, comptes). FortiOS sait envoyer une sauvegarde chiffrée à un serveur **TFTP**, et nous en avons déjà un : celui que nous avons installé sur le poste d'administration au chapitre 16 pour échanger les certificats. Nous lui avions donné l'option `--create`, sans laquelle il refuserait un fichier au nom nouveau.

::: warning
TFTP n'authentifie personne : n'importe qui sur le réseau d'administration peut y lire et y déposer des fichiers. C'est une raison de plus pour **chiffrer** la sauvegarde, et pour réserver l'accès à ce serveur aux seuls équipements qui sauvegardent.
:::

Le pare-feu envoie sa sauvegarde. La dernière valeur de la commande est le **mot de passe de chiffrement** du fichier : sans lui, la restauration est impossible. On le conserve ailleurs que dans le fichier lui-même, dans un coffre.

```fortios
FGT-01 # execute backup config tftp brumevent-durci.conf 192.168.10.10 MotDePasseSauvegarde2026
```

Vérifions sur le serveur que le fichier est bien arrivé, et qu'il est illisible sans le mot de passe :

```console
root@pc-admin:~# ls -l /srv/tftp
total 108
-rw-r--r-- 1 root root  1269 Dec 22 07:59 brumevent-ca.crt
-rw-r--r-- 1 tftp tftp 97495 Dec 22 08:00 brumevent-durci.conf
-rw-r--r-- 1 root root  1229 Dec 22 07:59 FGT-VPN.crt
-rw-r--r-- 1 tftp tftp  1050 Dec 22 07:59 FGT-VPN.csr
root@pc-admin:~# head -c 120 /srv/tftp/brumevent-durci.conf; echo
#FGTCONFIG-ENCRYPTED-AES256-GCM
gka4XaKw+CjdmKzwUaF9eamUq+bRTu1f7von9cI2FoIBS6+YkrpHa+WMsxRwjiBa
pIoEpCg0YvjcWR/hIdb/Rkz
```

Le fichier appartient à l'utilisateur `tftp` (c'est le serveur qui l'a écrit) et commence par l'en-tête `#FGTCONFIG-ENCRYPTED-AES256-GCM`, suivi de données chiffrées : quelqu'un qui volerait ce fichier n'y lirait ni les adresses, ni les politiques, ni les secrets. La restauration se fait par la commande symétrique, `execute restore config tftp <fichier> <serveur> <mot de passe>`, qui remplace la configuration courante par celle du fichier (un vrai boîtier redémarre pour l'appliquer).

Une bonne politique de sauvegarde, c'est : une sauvegarde **avant chaque changement important**, une sauvegarde **quotidienne automatique**, plusieurs **versions conservées** (on compare une version à la précédente pour retrouver « qui a changé quoi », en complément du journal d'événements), un **test de restauration** régulier, et une copie **hors site**.

### Exercices

1. Rosalie Ménard doit pouvoir remplacer l'administrateur en son absence. Créez son compte, utilisable depuis `PC-ADMIN` seulement. Pourquoi ne pas lui donner le mot de passe de `admin` ?
2. Vos sauvegardes sont faites chaque nuit, chiffrées, sur le poste de l'administrateur. Citez deux faiblesses.
3. Un attaquant tente mille mots de passe par heure contre le compte `admin`. Quelles mesures de ce chapitre le gênent ?

::: summary
- Le durcissement réduit la surface d'attaque : administration seulement sur des interfaces internes, jamais `http` ni `telnet`.
- Une **politique de mots de passe** doit être **testée** (créer un compte faible doit échouer).
- Des comptes **nominatifs**, des **profils** à moindre privilège, des **hôtes de confiance**.
- Verrouillage après échecs, bannière légale.
- Sauvegarde **chiffrée**, **externe**, **versionnée**, et **restaurée** à titre d'essai.
:::
