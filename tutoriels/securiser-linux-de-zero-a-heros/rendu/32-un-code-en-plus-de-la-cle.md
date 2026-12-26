## Un code en plus de la clé

Faisons le compte de ce qu'il faut voler à Camille pour entrer sur le serveur depuis Internet : la clé du tunnel, la clé SSH, et sa phrase de passe. Cela fait beaucoup. Mais les deux clés sont **sur le même ordinateur**, et la phrase de passe, elle la tape sur ce même clavier. Un logiciel espion installé sur ce portable récolterait tout d'un coup.

Il manque quelque chose qui se trouve **ailleurs**. C'est l'idée de l'authentification à deux facteurs.

### Ce que je sais, ce que j'ai

On classe les preuves d'identité en trois familles :

- ce que je **sais** : un mot de passe, une phrase de passe ;
- ce que j'**ai** : une clé, une carte bancaire, un téléphone ;
- ce que je **suis** : une empreinte digitale, un visage.

Deux preuves de la même famille n'en valent guère plus d'une : le voleur de deux mots de passe s'y prend de la même façon. On parle de **double facteur** (ou *2FA*) quand les preuves viennent de familles différentes, ou au moins d'objets différents. Vous l'utilisez déjà : la banque vous demande votre mot de passe, puis un code affiché sur votre téléphone.

### Comment un téléphone sans réseau connaît-il le bon code ?

Les applications qui affichent six chiffres toutes les trente secondes ne sont reliées à rien. Coupez le réseau, le code est toujours juste. Comment font-elles ?

Le serveur et le téléphone ont partagé **une fois** un secret. Ensuite, chacun de son côté, ils font le même calcul :

```
  code = les 6 derniers chiffres de  HMAC(secret, nombre de tranches de 30 secondes depuis 1970)
```

`HMAC` est une empreinte à clé, cousine de celles du chapitre 24. Même secret, même heure : même code. Et comme l'empreinte ne se remonte pas, voir passer un code n'apprend rien sur le secret, ni sur le code suivant. Ce calcul s'appelle **TOTP** (*Time-based One-Time Password*, mot de passe à usage unique fondé sur l'heure). C'est une norme publique, la RFC 6238 : n'importe quelle application convient.

::: warning
« Même heure » n'est pas un détail. Un serveur dont l'horloge a dérivé de deux minutes refuse tous les codes. Si un jour plus personne n'entre, regardez `timedatectl` avant d'accuser les téléphones.
:::

### Préparer le secret

Sous Linux, cela se branche dans PAM, le système de modules du chapitre 6. Le module s'installe comme le reste :

```console
root@srv-tilleuls:~# apt-get install -y libpam-google-authenticator | tail -n 2
Setting up libqrencode4 (4.1.1-1) ...
Setting up libpam-google-authenticator (20191231-2) ...
```

Chaque utilisateur prépare **son** secret, sous **son** compte. Camille, sur le serveur :

```console
camille@srv-tilleuls:~$ google-authenticator -t -d -f -r 3 -R 30 -W -C
Warning: pasting the following URL into your browser exposes the OTP secret to Google:
  https://www.google.com/chart?chs=200x200&chld=M|0&cht=qr&chl=otpauth://totp/camille@srv-tilleuls%3Fsecret%3DEQWXB4M26AUCUK4C7G6QKVQU6I%26issuer%3Dsrv-tilleuls
Your new secret key is: EQWXB4M26AUCUK4C7G6QKVQU6I
Your verification code for code 1 is 197302
Your emergency scratch codes are:
  80179080
  50454467
  64761488
  38306596
  64835976
```

Sans option, le programme pose cinq questions. Autant y répondre d'avance :

| Option | Réponse |
|--------|---------|
| `-t` | des codes fondés sur l'heure (TOTP) |
| `-d` | un code déjà utilisé est refusé, même dans ses trente secondes |
| `-r 3 -R 30` | trois essais au plus par tranche de trente secondes |
| `-W` | ne pas élargir la tolérance sur l'heure |
| `-f`, `-C` | écrire le fichier et ne pas demander de code de confirmation |

Dans un vrai terminal, un grand carré noir et blanc s'affiche aussi, à photographier avec l'application du téléphone. Le simulateur n'a pas d'appareil photo ; on tape alors à la main le secret de la ligne `Your new secret key is`.

Les cinq nombres de la fin sont des **codes de secours** : chacun ouvre la porte une fois, sans téléphone. Imprimez-les et rangez-les dans un tiroir fermé, à la clinique. Pas dans le téléphone !

::: warning
La première ligne de la réponse est un avertissement sérieux : l'adresse proposée afficherait le carré en envoyant votre secret à un site extérieur. Ne l'ouvrez pas.
:::

Où est rangé tout cela ?

```console
camille@srv-tilleuls:~$ ls -l ~/.google_authenticator
-r-------- 1 camille camille 135 Dec 23 17:27 /home/camille/.google_authenticator
camille@srv-tilleuls:~$ grep '^"' ~/.google_authenticator
" RATE_LIMIT 3 30
" WINDOW_SIZE 3
" DISALLOW_REUSE
" TOTP_AUTH
```

Un fichier de Camille, en lecture seule pour elle, et pour personne d'autre. Il contient le secret, les règles choisies et les codes de secours restants. Qui lit ce fichier possède le téléphone.

### Le téléphone de Camille

Il nous faut un téléphone. `oathtool` fait exactement le même calcul qu'une application, en ligne de commande. Installons-le sur `PC-ADMIN`, qui jouera ce rôle : l'important est que ce **ne soit pas** le portable.

```console
root@pc-admin:~# apt-get install -y oathtool | tail -n 1
Setting up oathtool (2.6.7-3ubuntu0.1) ...
root@pc-admin:~# oathtool --totp -b EQWXB4M26AUCUK4C7G6QKVQU6I
001780
```

Six chiffres. Les vôtres seront différents, et ils auront changé dans trente secondes.

### Brancher le module

Deux fichiers à modifier. D'abord PAM, pour le service `sshd` :

```console
root@srv-tilleuls:~# sed -i 's/^@include common-auth/auth       required     pam_google_authenticator.so/' /etc/pam.d/sshd
root@srv-tilleuls:~# grep -n '^auth' /etc/pam.d/sshd
4:auth       required     pam_google_authenticator.so
```

La ligne `@include common-auth` demandait le mot de passe du compte. Nous la remplaçons par le module du code. Désormais, quand `sshd` interrogera PAM, PAM demandera six chiffres.

::: question
On vient de retirer la vérification du mot de passe ?!
:::

Oui, et sans regret : nous avons coupé les mots de passe en SSH au chapitre 12, cette ligne ne servait plus. Elle n'est retirée que **pour SSH** : `sudo`, lui, a son propre fichier, et demande toujours le mot de passe de Camille.

Ensuite `sshd`, qui doit exiger les deux preuves :

```console
root@srv-tilleuls:~# cat > /etc/ssh/sshd_config.d/30-code.conf <<'FIN'
Match User camille Address 10.8.0.0/24
    KbdInteractiveAuthentication yes
    AuthenticationMethods publickey,keyboard-interactive
FIN
root@srv-tilleuls:~# sshd -t && systemctl reload ssh
root@srv-tilleuls:~# sshd -T -C user=camille,host=portable,addr=10.8.0.2 | grep -i authenticationmethods
authenticationmethods publickey,keyboard-interactive
root@srv-tilleuls:~# sshd -T -C user=camille,host=pc-admin,addr=192.168.10.10 | grep -i authenticationmethods
authenticationmethods any
```

La directive importante est `AuthenticationMethods publickey,keyboard-interactive`. La virgule se lit « **puis** » : la clé, puis les questions posées au clavier (c'est ainsi que SSH appelle le dialogue avec PAM). Avec une espace à la place de la virgule, on lirait « **ou** », et l'on aurait affaibli la porte au lieu de la renforcer.

Le bloc `Match` limite l'exigence à Camille, et seulement quand elle arrive par le tunnel. Les deux dernières commandes le confirment : `publickey,keyboard-interactive` pour l'adresse du portable, `any` pour son poste de la clinique. C'est un choix : le poste de la clinique est derrière une porte, le portable voyage.

::: error
Comme au chapitre 12, gardez une session ouverte pendant la manœuvre, et essayez depuis une seconde. Une faute dans `/etc/pam.d/sshd` peut fermer la porte à tout le monde, vous compris.
:::

### Les essais

Un coup d'œil au « téléphone » :

```console
root@pc-admin:~# oathtool --totp -b EQWXB4M26AUCUK4C7G6QKVQU6I
001780
```

Et Camille se connecte :

```console
user@portable-camille:~$ ssh clinique hostname
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
(camille@10.8.0.1) Verification code:
srv-tilleuls
```

La clé d'abord, donnée en silence par l'agent. Puis `Verification code:`, et la porte s'ouvre.

Quelqu'un a regardé l'écran par-dessus son épaule ? Rejouons aussitôt le même code :

```console
user@portable-camille:~$ ssh clinique hostname
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
(camille@10.8.0.1) Verification code:
camille@10.8.0.1: Permission denied (keyboard-interactive).
```

Refusé, bien que les trente secondes ne soient pas écoulées. Le journal est très clair :

```console
root@srv-tilleuls:~# grep google_authenticator /var/log/auth.log | tail -n 3
Dec 23 17:27:35 srv-tilleuls sshd(pam_google_authenticator)[554]: Accepted google_authenticator for camille
Dec 23 17:27:35 srv-tilleuls sshd(pam_google_authenticator)[601]: Trying to reuse a previously used time-based code. ("/home/camille/.google_authenticator")Retry again in 30 seconds. Warning! This might mean, you are currently subject to a man-in-the-middle attack.
Dec 23 17:27:35 srv-tilleuls sshd(pam_google_authenticator)[601]: Invalid verification code for camille
```

`Trying to reuse a previously used time-based code`, et il va jusqu'à évoquer un *man-in-the-middle*, quelqu'un qui se serait glissé au milieu. C'est l'effet de l'option `-d`.

Le téléphone est resté dans le train ? Une minute plus tard, avec un code de secours :

```console
user@portable-camille:~$ ssh clinique "grep -cE '^[0-9]{8}$' ~/.google_authenticator"
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
(camille@10.8.0.1) Verification code:
4
```

Elle est entrée, et il ne reste que **quatre** codes de secours : celui-ci ne resservira pas.

À la clinique, enfin, rien ne change :

```console
user@pc-admin:~$ ssh camille@srv-tilleuls hostname
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
Enter passphrase for key '/home/user/.ssh/id_ed25519':
srv-tilleuls
```

La phrase de passe de la clé, et c'est tout.

### Ce que le code ne protège pas

Soyons honnêtes sur les limites :

- **l'hameçonnage** : si un faux site demande le code et le rejoue dans la seconde sur le vrai, il entre. Les clés matérielles (de petits objets USB, *FIDO2*) règlent ce cas, et OpenSSH les accepte : `ssh-keygen -t ed25519-sk` ;
- **un serveur compromis** : un intrus devenu `root` lit `~/.google_authenticator` ;
- **le tiroir** : les codes de secours valent le téléphone. On les range comme de l'argent.

Un second facteur ne rend pas invulnérable. Il transforme un vol silencieux, à distance, en deux vols, dont un que l'on remarque en cherchant son téléphone.

::: summary
- Deux facteurs : deux preuves de **natures** différentes, rangées à deux endroits différents.
- TOTP calcule un code à partir d'un secret partagé et de l'heure ; les horloges doivent être justes.
- `google-authenticator -t -d -r 3 -R 30` prépare le secret d'un utilisateur ; ses codes de secours s'impriment et s'enferment.
- `pam_google_authenticator.so` dans `/etc/pam.d/sshd` pose la question ; `KbdInteractiveAuthentication yes` autorise `sshd` à la transmettre.
- `AuthenticationMethods publickey,keyboard-interactive` : la virgule veut dire **et**, l'espace veut dire **ou**.
- Un bloc `Match` réserve l'exigence aux accès risqués.
- Un code sert une seule fois ; `auth.log` signale ceux que l'on rejoue.
:::
