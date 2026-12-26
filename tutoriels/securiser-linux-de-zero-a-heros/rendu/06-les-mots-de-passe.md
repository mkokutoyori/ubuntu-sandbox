## Les mots de passe

Un mot de passe, c'est la clé de la porte. Et à la clinique, les clés ressemblent à ceci : `tilleuls` pour `root`, `chaton` pour Julien, `stagiaire` pour le stagiaire. Autant dire que les portes sont fermées avec un trombone.

Dans ce chapitre, nous allons comprendre comment Linux garde les mots de passe, pourquoi un mot de passe court se devine en quelques secondes, ce qui fait un bon mot de passe, et comment obliger tout le monde à en choisir un. Nous verrons aussi comment faire expirer les mots de passe et comment bloquer un compte après trop d'essais ratés. Mais commençons par nous mettre, une fois encore, dans la peau de l'attaquant.

### Deviner un mot de passe

Au chapitre 1, nous avons deviné le mot de passe de `root` du premier coup. C'était un peu de la triche : je connaissais la réponse. Un attaquant, lui, ne la connaît pas. Il dispose en revanche de **listes** de mots de passe : les millions de mots de passe réels publiés après des fuites de données, triés du plus fréquent au plus rare. En tête de ces listes, année après année, on trouve les mêmes : `123456`, `password`, `azerty`, `qwerty`, `admin`, des prénoms, des noms d'animaux…

Faisons l'expérience depuis `PC-PIRATE`, avec une toute petite liste de cinq mots de passe très courants, que nous allons essayer un par un sur le compte de Julien. La boucle `for` du shell répète une commande pour chaque mot de la liste ; `sshpass` fournit le mot de passe à `ssh`, et `&& echo` n'affiche le message que si la connexion a réussi :

```console
root@pc-pirate:~# for p in 123456 password azerty admin chaton; do sshpass -p "$p" ssh -o StrictHostKeyChecking=no julien@192.168.20.10 true && echo "Trouvé : $p"; done
Permission denied, please try again.
Permission denied, please try again.
Permission denied, please try again.
Permission denied, please try again.
Trouvé : chaton
```

Quatre refus, puis un succès : le mot de passe de Julien était `chaton`, cinquième et dernier mot de notre liste. Un robot qui dispose d'une liste d'un million de mots de passe et qui en essaie quelques-uns par seconde finit toujours par tomber sur les mots de passe faibles. C'est ce qu'on appelle une attaque par **force brute** (ou, quand on utilise une liste de mots réels, par **dictionnaire**).

Et les traces de cette attaque sont bien là, dans le journal du serveur :

```console
root@srv-tilleuls:~# grep julien /var/log/auth.log | grep -E 'Failed password|Accepted password'
Dec 23 14:00:11 srv-tilleuls sshd[106]: Failed password for julien from 203.0.113.66 port 56430 ssh2
Dec 23 14:00:11 srv-tilleuls sshd[107]: Failed password for julien from 203.0.113.66 port 56442 ssh2
Dec 23 14:00:11 srv-tilleuls sshd[108]: Failed password for julien from 203.0.113.66 port 56444 ssh2
Dec 23 14:00:11 srv-tilleuls sshd[109]: Failed password for julien from 203.0.113.66 port 56450 ssh2
Dec 23 14:00:11 srv-tilleuls sshd[110]: Accepted password for julien from 203.0.113.66 port 56458 ssh2
```

Quatre `Failed password for julien`, puis `Accepted password for julien`, depuis l'adresse de l'attaquant. Si quelqu'un avait regardé ce journal, il aurait compris. Nous apprendrons à le surveiller automatiquement dans la partie 3.

### Comment Linux garde les mots de passe

Au chapitre précédent, je vous ai dit que les mots de passe ne sont pas dans `/etc/passwd`, mais dans `/etc/shadow`, que seul `root` peut lire. Ouvrons-le :

```console
root@srv-tilleuls:~# grep -E '^(root|julien|daemon):' /etc/shadow
root:$6$Ij4XjZGjOOYF9fgr$V7fQPsyKs/dJN70oui3b.CrEiKsKfVc/b5HJ9WUUU0rotks1mJP0vWo.0mrTIbQIto/BmT/C9TzBzdb0ufeWS1:20810:0:99999:7:::
daemon:*:20810:0:99999:7:::
julien:$6$AF/l7TCPTdK72Lck$3fUG7ugcujBM11CTCsm6c29LvTae95iFPv6eIWV4yM.WJJbdiTl1RAviA8IUZxKGkz4vAc0LL7rILTG0x3rG0/:20810:0:99999:7:::
```

Rassurez-vous : vous ne verrez jamais `chaton` écrit en toutes lettres. Ce qui est stocké, c'est une **empreinte** du mot de passe (on dit aussi un **hachage**, ou *hash*). Une empreinte, c'est le résultat d'un calcul mathématique à **sens unique** : à partir du mot de passe, on calcule facilement l'empreinte, mais à partir de l'empreinte, il est impossible de retrouver le mot de passe.

::: question
Mais alors, comment le système vérifie-t-il mon mot de passe, s'il ne le connaît pas ?
:::

Il refait le calcul ! Quand vous tapez votre mot de passe, le système calcule son empreinte et la compare à celle qui est stockée. Si les deux empreintes sont identiques, c'est que vous avez tapé le bon mot de passe. C'est un peu comme un videur de boîte de nuit qui ne connaît pas votre visage, mais qui a votre empreinte digitale : il vous demande de poser le doigt, et compare.

L'empreinte de Julien se découpe en trois morceaux séparés par des `$` :

| Morceau | Exemple | Signification |
|---------|---------|---------------|
| algorithme | `6` | `SHA-512`, l'algorithme en usage quand ce compte a été créé |
| sel | `AF/l7TCPTdK72Lck` | une valeur aléatoire, différente pour chaque compte |
| empreinte | `3fUG7ugc…` | le résultat du calcul |

Le **sel** (*salt*) est une valeur aléatoire mélangée au mot de passe avant le calcul. Grâce à lui, deux comptes qui ont le même mot de passe ont des empreintes **différentes**, et un attaquant ne peut pas préparer à l'avance un grand catalogue « mot de passe → empreinte ». La commande `openssl passwd` permet de calculer une empreinte nous-mêmes ; calculons deux fois celle de `chaton`, avec deux sels différents :

```console
root@srv-tilleuls:~# openssl passwd -6 -salt Ab3dEf9h chaton
$6$Ab3dEf9h$Dkr3Hp2ofvQGJSgNYkJvb5BepWm64gsDVh1zxLo0JJcTlLprM6bif6SxFwLx2yhxspvgjRSTaSJRTLVcYVHh5.
root@srv-tilleuls:~# openssl passwd -6 -salt Q7rTz2Lp chaton
$6$Q7rTz2Lp$QFjZpbB/GB4LnTQryj7mdyxZESuXowPwdyuiS6gidnM5Avahl//otRwCfW2Twc1626Y8SHevHtpVyjK0RASJ91
root@srv-tilleuls:~# openssl passwd -6 -salt AF/l7TCPTdK72Lck chaton
$6$AF/l7TCPTdK72Lck$3fUG7ugcujBM11CTCsm6c29LvTae95iFPv6eIWV4yM.WJJbdiTl1RAviA8IUZxKGkz4vAc0LL7rILTG0x3rG0/
```

Même mot de passe, deux empreintes qui n'ont rien à voir. Et si on refait le calcul avec le sel de Julien, on retombe exactement sur l'empreinte stockée dans `/etc/shadow` : c'est ainsi que le système vérifie le mot de passe.

::: warning
Une empreinte ne se « déchiffre » pas, mais elle se **devine** : un attaquant qui a volé `/etc/shadow` peut calculer, chez lui, l'empreinte de chaque mot de sa liste avec le sel de Julien, jusqu'à en trouver une identique. Avec une carte graphique moderne, cela représente des millions d'essais par seconde, sans aucune trace sur le serveur. C'est pourquoi `/etc/shadow` doit rester lisible par `root` seul, et pourquoi même un mot de passe stocké en empreinte doit être **long**.
:::

Les champs suivants de la ligne concernent la **durée de vie** du mot de passe ; nous y viendrons plus loin dans ce chapitre.

### Qu'est-ce qu'un bon mot de passe ?

Pendant des années, on a conseillé des mots de passe courts mais « compliqués », comme `P@ssw0rd!`. C'était une erreur. Les programmes de devinette connaissent toutes ces petites astuces (remplacer `a` par `@`, `o` par `0`, ajouter un `!` à la fin) et les essaient en priorité. Et ces mots de passe sont surtout très difficiles à **retenir**, si bien que tout le monde les note sur un post-it.

Ce qui rend un mot de passe difficile à deviner, c'est avant tout sa **longueur**. Chaque caractère ajouté multiplie le nombre de possibilités. Comparez :

| Mot de passe | Longueur | Combinaisons à essayer | Temps pour tout essayer, à 10 milliards d'essais par seconde |
|--------------|----------|------------------------|---------------------------------------------------------------|
| `chaton` | 6 lettres minuscules | 26⁶, environ 300 millions | **moins d'une seconde** |
| `Ch@t0n!` | 7 caractères variés | 95⁷, environ 70 000 milliards | environ deux heures |
| `Chaton-Pirouette-Moka` | 21 caractères | 95²¹, un nombre à 41 chiffres | bien plus que l'âge de l'Univers |

D'où le conseil moderne, celui de l'ANSSI en France comme de la plupart des organismes de sécurité : utilisez une **phrase de passe**, faite de plusieurs mots choisis au hasard, par exemple `cerise-Trombone-gazon-42`. Elle est longue, donc impossible à deviner, et pourtant facile à retenir. Et pour tous les comptes que vous n'utilisez pas tous les jours, utilisez un **gestionnaire de mots de passe**, un logiciel qui génère et retient pour vous des mots de passe aléatoires différents pour chaque site.

::: remember
Un bon mot de passe est **long** (au moins 12 caractères, mieux 16), **unique** (jamais réutilisé ailleurs) et **imprévisible** (pas le nom de la clinique, de votre chat ou de votre ville). Une phrase de passe de quatre mots tirés au hasard coche toutes les cases.
:::

### Imposer des mots de passe solides

Expliquer, c'est bien. **Imposer**, c'est mieux. Sous Linux, c'est le rôle de **PAM** (*Pluggable Authentication Modules*), le système qui décide comment on s'authentifie. Chaque fois qu'un programme vérifie ou change un mot de passe, il demande à PAM, qui suit une liste de règles décrites dans les fichiers du dossier `/etc/pam.d`. Regardons celle qui s'applique aux **changements** de mot de passe :

```console
root@srv-tilleuls:~# grep '^password' /etc/pam.d/common-password
password	[success=1 default=ignore]	pam_unix.so obscure yescrypt
password	requisite			pam_deny.so
password	required			pam_permit.so
```

La ligne qui travaille est la première. Le module `pam_unix` enregistre l'empreinte du nouveau mot de passe, calculée avec `yescrypt`, et l'option `obscure` lui fait refuser les plus grossiers : moins de six caractères, un palindrome, l'ancien mot de passe à peine retouché, ou moins de huit caractères d'une seule sorte. C'est bien peu : `Moka2015` passerait. Et `root`, lui, n'est pas concerné du tout : c'est ainsi que Julien s'est retrouvé avec `chaton`.

Pour aller plus loin, il faut un module de plus, qu'Ubuntu Server n'installe pas d'origine : `pam_pwquality`. Installons son paquet, puis regardons de nouveau la règle :

```console
root@srv-tilleuls:~# apt-get install -y libpam-pwquality | tail -n 1
Setting up libpam-pwquality (1.4.4-1build2) ...
root@srv-tilleuls:~# grep '^password' /etc/pam.d/common-password
password	requisite			pam_pwquality.so retry=3
password	[success=1 default=ignore]	pam_unix.so obscure use_authtok try_first_pass yescrypt
password	requisite			pam_deny.so
password	required			pam_permit.so
```

Une ligne est apparue en tête, et vous n'avez rien eu à écrire : à l'installation, le paquet a lancé `pam-auth-update`, l'outil qui tient à jour les fichiers `common-*` de `/etc/pam.d`. Le module `pam_pwquality` vérifie la **qualité** des nouveaux mots de passe, avec `retry=3` (trois essais avant d'abandonner). Ses réglages se trouvent dans le fichier `/etc/security/pwquality.conf`, où tout est commenté, donc désactivé : les valeurs par défaut s'appliquent, et elles sont très laxistes (8 caractères suffisent).

Durcissons-les. Nous exigerons au moins 14 caractères (`minlen = 14`), au moins trois sortes de caractères parmi minuscules, majuscules, chiffres et symboles (`minclass = 3`), refuserons les mots de passe qui contiennent le nom de l'utilisateur (`usercheck = 1`) ou qui figurent dans un dictionnaire (`dictcheck = 1`), et appliquerons tout cela même à `root` (`enforce_for_root`) :

```console
root@srv-tilleuls:~# sed -i -e 's/^# minlen = 8/minlen = 14/' -e 's/^# minclass = 0/minclass = 3/' -e 's/^# usercheck = 1/usercheck = 1/' -e 's/^# dictcheck = 1/dictcheck = 1/' -e 's/^# enforce_for_root/enforce_for_root/' /etc/security/pwquality.conf
root@srv-tilleuls:~# grep -v '^#' /etc/security/pwquality.conf | grep -v '^$'
minlen = 14
minclass = 3
dictcheck = 1
usercheck = 1
enforce_for_root
```

Essayons maintenant de redonner à Julien un mot de passe faible. Pour que la vérification s'applique, il faut changer le mot de passe **comme le ferait Julien lui-même**, avec la commande `passwd` lancée sous son identité. Elle lui demande d'abord son mot de passe actuel, puis le nouveau, puis encore le nouveau pour confirmer. Comme dans les exemples précédents, je fournis les réponses avec `printf`, une ligne par question (`\n` est un retour à la ligne), pour que vous voyiez tout l'échange ; vous, tapez-les au clavier, elles ne s'afficheront pas. Julien propose `Chaton2024!`, trois fois de suite :

```console
julien@srv-tilleuls:~$ printf 'chaton\nChaton2024!\nChaton2024!\nChaton2024!\n' | passwd
Changing password for julien.
Current password: New password: BAD PASSWORD: The password is shorter than 14 characters
New password: BAD PASSWORD: The password is shorter than 14 characters
New password: BAD PASSWORD: The password is shorter than 14 characters
passwd: Have exhausted maximum number of retries for service
passwd: password unchanged
```

`BAD PASSWORD: The password is shorter than 14 characters` : refusé, malgré la majuscule, les chiffres et le point d'exclamation. PAM laisse trois essais (le `retry=3` de tout à l'heure), puis abandonne : `Have exhausted maximum number of retries for service`, « nombre maximal d'essais épuisé », et le mot de passe reste inchangé. Avec une vraie phrase de passe, en revanche :

```console
julien@srv-tilleuls:~$ printf 'chaton\nVelo-Orange-Mardi-Parapluie\nVelo-Orange-Mardi-Parapluie\n' | passwd
Changing password for julien.
Current password: New password: Retype new password: passwd: password updated successfully
```

`passwd: password updated successfully`. Julien a enfin un mot de passe digne de ce nom.

Retournons voir son empreinte dans `/etc/shadow` :

```console
root@srv-tilleuls:~# grep '^julien:' /etc/shadow
julien:$y$j9T$8xsbAZ12SoHHGzCSbCpsw/$ItjDsakLrLE00hDXsTxsqJqdPTY1Nk/LbXWd.8wP5h4:20810:0:99999:7:::
```

Elle a changé, bien sûr, mais regardez son début : le `6` est devenu un `y`. Le compte de Julien date de l'ancien serveur, et son mot de passe était resté haché avec `SHA-512`. Le nouveau, lui, est passé par la ligne `yescrypt` de `common-password`. `yescrypt` est l'algorithme par défaut d'Ubuntu 22.04 : il réclame volontairement beaucoup de **mémoire** à chaque calcul, ce qui ne gêne personne à la connexion, mais ruine l'avantage des cartes graphiques. `j9T` décrit ce réglage de coût ; viennent ensuite, comme avant, le sel et l'empreinte.

Retenez-en une règle utile : changer d'algorithme ne protège que les mots de passe choisis **après** le changement. Le système ne peut pas convertir les anciennes empreintes, puisqu'il ne connaît pas les mots de passe.

::: info
Les messages de PAM sont en anglais, car le laboratoire est configuré en anglais, comme la plupart des serveurs. Sur une machine réglée en français, vous liriez « MAUVAIS MOT DE PASSE : Le mot de passe comporte moins de 14 caractères ».
:::

### La durée de vie des mots de passe

Revenons aux derniers champs de `/etc/shadow`. Ils indiquent quand le mot de passe a été changé pour la dernière fois, et combien de temps il reste valable. La commande `chage` (*change age*) les affiche de façon lisible avec `-l` :

```console
root@srv-tilleuls:~# chage -l julien
Last password change					: Dec 23, 2026
Password expires					: never
Password inactive					: never
Account expires						: never
Minimum number of days between password change		: 0
Maximum number of days between password change		: 99999
Number of days of warning before password expires	: 7
```

| Ligne | Signification |
|-------|---------------|
| `Last password change` | dernier changement de mot de passe |
| `Password expires` | date à laquelle il devra être changé (`never` : jamais) |
| `Password inactive` | date à partir de laquelle un mot de passe expiré et non changé bloque le compte |
| `Account expires` | date à laquelle le compte entier expire (nous l'avons utilisée au chapitre 5) |
| `Minimum number of days` | délai minimal entre deux changements |
| `Maximum number of days` | durée de validité d'un mot de passe |
| `Number of days of warning` | combien de jours à l'avance on prévient l'utilisateur |

Faut-il obliger les gens à changer de mot de passe tous les trois mois ? Les recommandations ont changé : l'ANSSI comme le NIST américain déconseillent aujourd'hui les changements **systématiques**, qui poussent les utilisateurs à choisir `Chaton2024`, puis `Chaton2025`, puis `Chaton2026`… On recommande plutôt un **bon** mot de passe, changé **quand il y a une raison** de le faire (une fuite, un départ, un soupçon).

En revanche, il est une situation où l'expiration est précieuse : le **premier** mot de passe d'un nouveau compte. Celui de Léa, que nous avons choisi pour elle au chapitre précédent, n'est connu que de nous : il ne doit servir qu'une fois. `chage -d 0` fixe la date du dernier changement à « jamais », ce qui oblige Léa à choisir un nouveau mot de passe dès sa première connexion :

```console
root@srv-tilleuls:~# chage -d 0 lea
root@srv-tilleuls:~# chage -l lea | head -n 1
Last password change					: password must be changed
```

`password must be changed` : à sa première connexion, Léa devra choisir son propre mot de passe, et il devra respecter nos nouvelles règles.

### Verrouiller après trop d'échecs

Dernière protection : empêcher un attaquant d'essayer des milliers de mots de passe. C'est le rôle du module `pam_faillock`, qui compte les échecs de connexion de chaque compte et le **bloque** temporairement après un certain nombre d'essais ratés, exactement comme une carte bancaire après trois codes faux.

Ses réglages se trouvent dans `/etc/security/faillock.conf`. Nous voulons bloquer un compte pendant quinze minutes (`unlock_time = 900` secondes) après cinq échecs (`deny = 5`) :

```console
root@srv-tilleuls:~# sed -i -e 's/^# deny = 3/deny = 5/' -e 's/^# unlock_time = 600/unlock_time = 900/' /etc/security/faillock.conf
root@srv-tilleuls:~# grep -E '^(deny|unlock_time)' /etc/security/faillock.conf
deny = 5
unlock_time = 900
```

Il faut ensuite insérer le module dans la liste des règles d'**authentification**, le fichier `/etc/pam.d/common-auth`, en deux endroits : avant la vérification du mot de passe (`preauth`, pour refuser d'emblée un compte bloqué) et juste après (`authfail`, pour compter un échec). Sur Ubuntu, la façon la plus sûre est de réécrire le fichier entier :

```console
root@srv-tilleuls:~# cat > /etc/pam.d/common-auth <<'EOF'
auth    requisite                       pam_faillock.so preauth
auth    [success=2 default=ignore]      pam_unix.so nullok
auth    [default=die]                   pam_faillock.so authfail
auth    requisite                       pam_deny.so
auth    required                        pam_permit.so
auth    optional                        pam_cap.so
EOF
root@srv-tilleuls:~# grep -c faillock /etc/pam.d/common-auth
2
```

::: warning
Les fichiers de `/etc/pam.d` sont **critiques** : une erreur dans `common-auth` peut empêcher **tout le monde** de se connecter, `root` compris. Avant de les modifier, gardez **toujours** un terminal `root` ouvert à côté, et ne le fermez qu'après avoir vérifié, dans un autre terminal, que les connexions fonctionnent encore. Et bien sûr, faites une copie du fichier avant d'y toucher.
:::

Retournons sur `PC-PIRATE` et relançons notre attaque, cette fois avec dix mots de passe faux contre le compte de Julien, suivis… du vrai mot de passe :

```console
root@pc-pirate:~# for p in a1 b2 c3 d4 e5 f6 g7 h8 i9 j0 Velo-Orange-Mardi-Parapluie; do sshpass -p "$p" ssh -o StrictHostKeyChecking=no julien@192.168.20.10 true && echo "Trouvé : $p" || echo "Refusé : $p"; done
Permission denied, please try again.
Refusé : a1
Permission denied, please try again.
Refusé : b2
Permission denied, please try again.
Refusé : c3
Permission denied, please try again.
Refusé : d4
Permission denied, please try again.
Refusé : e5
Permission denied, please try again.
Refusé : f6
Permission denied, please try again.
Refusé : g7
Permission denied, please try again.
Refusé : h8
Permission denied, please try again.
Refusé : i9
Permission denied, please try again.
Refusé : j0
Permission denied, please try again.
Refusé : Velo-Orange-Mardi-Parapluie
```

Tout est refusé, y compris la dernière tentative, qui utilisait pourtant le bon mot de passe ! Après cinq échecs, le compte est bloqué, et le restera pendant quinze minutes, même pour celui qui connaît le mot de passe. Pour un robot qui espérait essayer un million de mots de passe, c'est la fin du rêve : à ce rythme, il lui faudrait plus de cinq ans.

Côté serveur, la commande `faillock` montre les échecs enregistrés pour Julien, et permet de débloquer son compte avant la fin du délai, avec `--reset` (le vrai Julien, lui, risque de ne pas apprécier d'attendre) :

```console
root@srv-tilleuls:~# faillock --user julien
julien:
When                Type  Source                                           Valid
2026-12-23 14:00:12 RHOST 203.0.113.66                                         V
2026-12-23 14:00:12 RHOST 203.0.113.66                                         V
2026-12-23 14:00:12 RHOST 203.0.113.66                                         V
2026-12-23 14:00:12 RHOST 203.0.113.66                                         V
2026-12-23 14:00:12 RHOST 203.0.113.66                                         V
root@srv-tilleuls:~# faillock --user julien --reset
root@srv-tilleuls:~# faillock --user julien
julien:
When                Type  Source                                           Valid
```

::: question
Mais alors, un attaquant peut bloquer le compte de Julien exprès, juste en ratant cinq fois son mot de passe ?
:::

Tout à fait : c'est le revers de la médaille, qu'on appelle un **déni de service**. C'est pour cela qu'on ne bloque que **temporairement** (quinze minutes, pas pour toujours), et c'est surtout pour cela que, dans la partie 3, nous allons empêcher les inconnus d'Internet d'**atteindre** la page de connexion, avec les clés SSH et Fail2ban. Le blocage des comptes est une ceinture ; nous ajouterons des bretelles.

::: summary
- Une attaque par **force brute** ou par **dictionnaire** essaie des listes de mots de passe courants : `chaton` tombe en quelques essais.
- `/etc/shadow`, lisible par `root` seul, stocke des **empreintes** (hachages) salées des mots de passe, jamais les mots de passe eux-mêmes.
- Un bon mot de passe est d'abord **long** : une phrase de passe de plusieurs mots tirés au hasard vaut mieux qu'un mot court « compliqué ».
- `pam_pwquality`, réglé dans `/etc/security/pwquality.conf`, impose une longueur et une variété minimales (`minlen`, `minclass`, `enforce_for_root`).
- `chage -l` affiche la durée de vie d'un mot de passe ; `chage -d 0` oblige à le changer à la prochaine connexion.
- `pam_faillock`, réglé dans `/etc/security/faillock.conf` et inséré dans `/etc/pam.d/common-auth`, bloque un compte après trop d'échecs ; `faillock --user nom --reset` le débloque.
- On garde toujours un terminal `root` ouvert pendant qu'on modifie la configuration de PAM.
:::
