## TP : le grand ménage des comptes

Vous connaissez maintenant les comptes, les groupes, les mots de passe, les droits et `sudo`. Il est temps de mettre tout cela au service de la clinique, en faisant un grand ménage dans les comptes du serveur. Comme pour le premier TP, je vous donne d'abord la liste de ce qu'il faut obtenir, sans les commandes ; à vous de les retrouver. La correction suit.

### Le cahier des charges

À la fin de ce TP, le serveur `SRV-TILLEULS` doit respecter les règles suivantes :

1. **Plus aucun compte inutile.** Le compte `stagiaire` doit disparaître, ainsi que tout ce qu'il possède sur le disque, après avoir vérifié qu'il ne possède rien d'important ailleurs que dans son dossier personnel.
2. **Aucun compte sans mot de passe.** Aucun compte capable de se connecter ne doit avoir un mot de passe vide.
3. **Un seul `root`.** Aucun autre compte que `root` ne doit avoir l'UID 0 (nous l'avons vérifié au chapitre 4, mais un ménage digne de ce nom recommence toujours tout).
4. **Plus de connexion directe en `root` par mot de passe.** Le mot de passe de `root` doit être verrouillé, **après** avoir vérifié que Camille peut toujours administrer la machine avec `sudo`.
5. **Des fichiers privés par défaut.** Les fichiers créés par les utilisateurs ne doivent plus être lisibles par les « autres » : l'umask par défaut doit passer à `027`.

*Pistes : `find / -user`, `userdel -r`, la deuxième colonne de `/etc/shadow`, `sudo -l -U`, `passwd -l`, et le fichier `/etc/login.defs`.*

Prenez votre temps, et surtout, **gardez un terminal `root` ouvert** pendant toute la durée du TP. Le point 4 est exactement le genre d'opération qui peut vous enfermer dehors.

### Correction

#### 1. Le compte du stagiaire

Avant de supprimer un compte, on cherche **tout** ce qu'il possède sur le disque, et pas seulement dans son dossier personnel. La commande `find` sait chercher les fichiers d'un utilisateur donné avec `-user` :

```console
root@srv-tilleuls:/srv/dossiers# find / -user stagiaire 2>/dev/null
/home/stagiaire
/home/stagiaire/.bash_logout
/home/stagiaire/.bashrc
/home/stagiaire/.profile
```

Le stagiaire ne possède que son dossier personnel et les fichiers du squelette. Rien d'important, rien ailleurs : on peut supprimer. Commençons par vérifier qu'il n'a aucune session ouverte (on ne supprime pas un compte en cours d'utilisation), puis supprimons-le avec `userdel -r`, qui efface aussi son dossier personnel et sa boîte aux lettres :

```console
root@srv-tilleuls:/srv/dossiers# who
root     tty1         2026-12-23 14:00
root@srv-tilleuls:/srv/dossiers# userdel -r stagiaire
userdel: stagiaire mail spool (/var/mail/stagiaire) not found
root@srv-tilleuls:/srv/dossiers# id stagiaire
id: ‘stagiaire’: no such user
root@srv-tilleuls:/srv/dossiers# find / -nouser 2>/dev/null
/u01/app
/u01/app/oracle
/u01/app/oracle/product
/u01/app/oracle/product/19c
/u01/app/oracle/product/19c/dbhome_1
/u01/app/oracle/product/19c/dbhome_1/bin
/u01/app/oracle/product/19c/dbhome_1/bin/lsnrctl
```

`who` ne montre que notre propre session : le stagiaire n'est pas connecté. `userdel` nous prévient qu'il n'a pas trouvé de boîte aux lettres à effacer : c'est normal, Ubuntu n'en crée pas pour les nouveaux comptes (la ligne `CREATE_MAIL_SPOOL` du fichier `/etc/default/useradd` est en commentaire), rien d'inquiétant. `id` ne connaît plus `stagiaire`, et `find -nouser`, qui cherche les fichiers dont le propriétaire n'a plus de nom, ne trouve rien : le compte a disparu sans laisser de fichiers « orphelins ».

::: info
`find / -nouser` cherche les fichiers dont le propriétaire n'a plus de nom : ceux qu'un compte supprimé a laissés derrière lui. C'est une vérification à faire de temps en temps : le prochain compte créé pourrait recevoir le même UID, et donc hériter de ces fichiers.
:::

#### 2. Aucun compte sans mot de passe

Dans `/etc/shadow`, la deuxième colonne contient l'empreinte du mot de passe. Un compte dont cette colonne est **vide** peut se connecter… sans mot de passe du tout. Les comptes système, eux, ont un `*` ou un `!`, qui ne correspondent à aucun mot de passe possible. Cherchons les colonnes vides avec `awk` :

```console
root@srv-tilleuls:/srv/dossiers# awk -F: '$2 == ""' /etc/shadow
```

Aucune ligne : aucun compte n'a de mot de passe vide. La commande `passwd -Sa` (*status*, *all*) affiche l'état de **tous** les comptes, une ligne chacun ; filtrons ceux qui nous intéressent. `P` signale un mot de passe utilisable, `L` un compte verrouillé (les comptes système, dont le `*` ne correspond à aucun mot de passe) :

```console
root@srv-tilleuls:/srv/dossiers# passwd -Sa | grep -E '^(root|daemon|www-data|camille|julien|lea) '
root P 12/23/2026 0 99999 7 -1
daemon L 12/23/2026 0 99999 7 -1
www-data L 12/23/2026 0 99999 7 -1
camille P 12/23/2026 0 99999 7 -1
julien P 12/23/2026 0 99999 7 -1
lea P 01/01/1970 0 99999 7 -1
```

La troisième colonne est la date du dernier changement. Celle de Léa vaut `01/01/1970`, le jour zéro des dates Unix : c'est la trace du `chage -d 0` du chapitre 6, qui l'oblige à changer son mot de passe à sa prochaine connexion.

#### 3. Un seul root

Même commande qu'au chapitre 4 :

```console
root@srv-tilleuls:/srv/dossiers# awk -F: '$3 == 0' /etc/passwd
root:x:0:0:root:/root:/bin/bash
```

`root` est toujours seul. Parfait.

#### 4. Verrouiller root

Avant de verrouiller le mot de passe de `root`, vérifions qu'au moins une personne peut encore administrer la machine. `sudo -l -U camille` affiche les droits `sudo` de Camille, sans avoir besoin de se connecter avec son compte :

```console
root@srv-tilleuls:/srv/dossiers# sudo -l -U camille
Matching Defaults entries for camille on srv-tilleuls:
    env_reset, mail_badpass,
    secure_path=/usr/local/sbin\:/usr/local/bin\:/usr/sbin\:/usr/bin\:/sbin\:/bin\:/snap/bin,
    use_pty

User camille may run the following commands on srv-tilleuls:
    (ALL : ALL) ALL
```

`(ALL : ALL) ALL` : Camille peut tout faire avec `sudo`. Nous pouvons verrouiller `root` sans risque :

```console
root@srv-tilleuls:/srv/dossiers# passwd -l root
passwd: password expiry information changed.
root@srv-tilleuls:/srv/dossiers# passwd -S root
root L 12/23/2026 0 99999 7 -1
```

`passwd -S root` affiche maintenant `L` : le mot de passe de `root` est verrouillé. Vérifions depuis le pirate que notre accès du chapitre 1 ne fonctionne plus :

```console
root@pc-pirate:~# sshpass -p tilleuls ssh -o StrictHostKeyChecking=no root@192.168.20.10 hostname
Permission denied, please try again.
```

`Permission denied` : le mot de passe `tilleuls` ne sert plus à rien. Et Camille peut toujours devenir `root` avec son propre mot de passe, grâce à `sudo` :

```console
camille@srv-tilleuls:~$ sudo whoami
root
```

::: warning
Verrouiller le mot de passe de `root` n'empêche **pas** une connexion SSH de `root` par **clé**, que nous verrons au chapitre 11. Ce n'est donc qu'une première étape : au chapitre 12, nous interdirons à `root` toute connexion SSH, quelle que soit la méthode. Défense en profondeur, toujours.
:::

#### 5. L'umask par défaut

L'umask par défaut des utilisateurs est réglé par la ligne `UMASK` du fichier `/etc/login.defs`. Remplaçons `022` par `027` :

```console
root@srv-tilleuls:/srv/dossiers# sed -i 's/^UMASK\t\t022/UMASK\t\t027/' /etc/login.defs
root@srv-tilleuls:/srv/dossiers# grep '^UMASK' /etc/login.defs
UMASK		027
```

Le réglage s'applique aux **nouvelles** sessions. Ouvrons-en une pour Julien avec `su - julien -c`, qui lance une seule commande sous son identité :

```console
root@srv-tilleuls:/srv/dossiers# su - julien -c 'umask; touch /tmp/note-julien.txt; ls -l /tmp/note-julien.txt'
0007
-rw-rw---- 1 julien julien 0 Dec 23 14:00 /tmp/note-julien.txt
```

L'umask de Julien est `007`, et non `027`. Vous souvenez-vous du chapitre 7 ? Comme son groupe principal porte son nom, Ubuntu recopie les droits du propriétaire sur ceux du groupe : le `0` du propriétaire remplace le `2` du groupe. Le résultat est celui qu'on cherchait : le fichier est en `rw-rw----`, et les autres n'ont plus **aucun** droit dessus.

### Le bilan

Reprenons la feuille de route du chapitre 4. Voici où nous en sommes :

| Problème | État |
|----------|------|
| `root` peut se connecter en SSH, avec le mot de passe `tilleuls` | **à moitié corrigé** : le mot de passe est verrouillé ; la connexion SSH elle-même sera interdite au chapitre 12 |
| connexion SSH par simple mot de passe, sans limite d'essais | **à moitié corrigé** : `pam_faillock` limite les essais ; les clés arrivent au chapitre 11 |
| aucun pare-feu, ni sur le serveur ni sur le routeur | à faire (partie 4) |
| le fichier des patients est modifiable par tous | **corrigé** au chapitre 7 |
| un compte de stagiaire oublié, avec un mot de passe faible | **corrigé** |
| un serveur FTP inutile, qui transmet les mots de passe en clair | à faire (chapitre 20) |
| le site web n'est pas chiffré | à faire (chapitre 25) |
| les versions des logiciels sont visibles de tous | à faire (chapitre 21) |

Nous avons bien avancé ! Mais vous avez sans doute remarqué que la porte d'entrée, SSH, est toujours grande ouverte au monde entier. C'est l'objet de la partie suivante.

::: info
Le laboratoire tel qu'il doit être à la fin de ce TP est fourni dans le fichier `labs/09-comptes-en-ordre.json`. Si vous vous êtes perdu en route, importez-le pour attaquer la partie 3 sur de bonnes bases.
:::

::: summary
- Avant de supprimer un compte, on cherche tout ce qu'il possède avec `find / -user nom`, puis on le supprime avec `userdel -r` ; `find / -nouser` traque les fichiers orphelins.
- Un compte dont la deuxième colonne de `/etc/shadow` est vide se connecte sans mot de passe : on les cherche avec `awk`.
- On vérifie **toujours** qu'un autre compte peut faire `sudo` (`sudo -l -U nom`) **avant** de verrouiller `root` avec `passwd -l root`.
- L'umask par défaut se règle dans `/etc/login.defs` ; `027` rend les nouveaux fichiers illisibles par les autres.
:::
