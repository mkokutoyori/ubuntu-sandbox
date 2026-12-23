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

{{step:ch32-installer}}

Chaque utilisateur prépare **son** secret, sous **son** compte. Camille, sur le serveur :

{{step:ch32-enroler}}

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

{{step:ch32-fichier}}

Un fichier de Camille, en lecture seule pour elle, et pour personne d'autre. Il contient le secret, les règles choisies et les codes de secours restants. Qui lit ce fichier possède le téléphone.

### Le téléphone de Camille

Il nous faut un téléphone. `oathtool` fait exactement le même calcul qu'une application, en ligne de commande. Installons-le sur `PC-ADMIN`, qui jouera ce rôle : l'important est que ce **ne soit pas** le portable.

{{step:ch32-telephone}}

Six chiffres. Les vôtres seront différents, et ils auront changé dans trente secondes.

### Brancher le module

Deux fichiers à modifier. D'abord PAM, pour le service `sshd` :

{{step:ch32-pam}}

La ligne `@include common-auth` demandait le mot de passe du compte. Nous la remplaçons par le module du code. Désormais, quand `sshd` interrogera PAM, PAM demandera six chiffres.

::: question
On vient de retirer la vérification du mot de passe ?!
:::

Oui, et sans regret : nous avons coupé les mots de passe en SSH au chapitre 12, cette ligne ne servait plus. Elle n'est retirée que **pour SSH** : `sudo`, lui, a son propre fichier, et demande toujours le mot de passe de Camille.

Ensuite `sshd`, qui doit exiger les deux preuves :

{{step:ch32-sshd}}

La directive importante est `AuthenticationMethods publickey,keyboard-interactive`. La virgule se lit « **puis** » : la clé, puis les questions posées au clavier (c'est ainsi que SSH appelle le dialogue avec PAM). Avec une espace à la place de la virgule, on lirait « **ou** », et l'on aurait affaibli la porte au lieu de la renforcer.

Le bloc `Match` limite l'exigence à Camille, et seulement quand elle arrive par le tunnel. Les deux dernières commandes le confirment : `publickey,keyboard-interactive` pour l'adresse du portable, `any` pour son poste de la clinique. C'est un choix : le poste de la clinique est derrière une porte, le portable voyage.

::: error
Comme au chapitre 12, gardez une session ouverte pendant la manœuvre, et essayez depuis une seconde. Une faute dans `/etc/pam.d/sshd` peut fermer la porte à tout le monde, vous compris.
:::

### Les essais

Un coup d'œil au « téléphone » :

{{step:ch32-code}}

Et Camille se connecte :

{{step:ch32-entrer}}

La clé d'abord, donnée en silence par l'agent. Puis `Verification code:`, et la porte s'ouvre.

Quelqu'un a regardé l'écran par-dessus son épaule ? Rejouons aussitôt le même code :

{{step:ch32-rejouer}}

Refusé, bien que les trente secondes ne soient pas écoulées. Le journal est très clair :

{{step:ch32-journal}}

`Trying to reuse a previously used time-based code`, et il va jusqu'à évoquer un *man-in-the-middle*, quelqu'un qui se serait glissé au milieu. C'est l'effet de l'option `-d`.

Le téléphone est resté dans le train ? Une minute plus tard, avec un code de secours :

{{step:ch32-secours}}

Elle est entrée, et il ne reste que **quatre** codes de secours : celui-ci ne resservira pas.

À la clinique, enfin, rien ne change :

{{step:ch32-bureau}}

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
