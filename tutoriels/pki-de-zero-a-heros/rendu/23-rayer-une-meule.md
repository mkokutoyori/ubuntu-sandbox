# Partie 5 : Révoquer {.part}

::: part-intro
Un certificat vit jusqu'à sa date de fin, même si la clé a été volée, même si l'employé est parti, même si on l'a signé par erreur. Dans cette partie, nous apprenons à dire « celui-là, non », et surtout à vérifier que quelqu'un nous écoute. À la fin, un portable disparaît dans un train.
:::

## Rayer une meule

Il traîne chez nous un certificat que personne n'aurait dû signer : celui de *Petit chef*, au chapitre 14. Il est parfaitement valide :

```console
root@pc-admin:~/atelier# scp root@srv-ac:/root/emettrice/chef.crt . > /dev/null
root@pc-admin:~/atelier# openssl verify -untrusted emettrice.crt chef.crt
chef.crt: OK
```

On ne peut pas le modifier : il est signé. On ne peut pas le reprendre : il est copié on ne sait où. On ne peut que **prévenir les autres**. C'est cela, la **révocation**.

### Le trait dans le registre

```console
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -revoke chef.crt -crl_reason cessationOfOperation
Using configuration from emettrice.cnf
Enter pass phrase for /root/emettrice/private/emettrice.key:
Revoking Certificate 7E27D2D921769210CE346B816368C8F421E190A4.
Database updated
```

La commande veut le certificat, et une **raison**. Regardons le registre :

```console
root@srv-ac:~/emettrice# grep "Petit chef" index.txt
R	270405080003Z	270105080005Z,cessationOfOperation	7E27D2D921769210CE346B816368C8F421E190A4	unknown	/C=FR/O=Fruitiere de Combelune/CN=Petit chef
```

Le `V` est devenu un `R`, suivi de deux dates : celle de la fin prévue, et celle de la révocation. La ligne ne s'efface pas. Un registre où l'on gomme n'est pas un registre.

Les raisons sont normalisées. Voici celles qui servent :

| Raison | Quand |
| --- | --- |
| `keyCompromise` | la clé est volée, ou on le soupçonne |
| `CACompromise` | la clé d'une **autorité** est volée : très mauvaise journée |
| `affiliationChanged` | la personne a changé de service ou de nom |
| `superseded` | remplacé par un autre |
| `cessationOfOperation` | le service n'existe plus |
| `privilegeWithdrawn` | on retire le droit, sans accuser la clé |

::: question
Et si je n'ai pas envie de dire pourquoi ?
:::

Vous pouvez ne rien dire. Mais `keyCompromise` change le comportement de ceux qui lisent : si la clé est volée, même ce qui a été signé *avant* devient suspect. Dites-le quand c'est le cas, et ne le dites pas pour faire l'important.

### Il ne s'est rien passé

Prévenons le monde. Ou plutôt, demandons au monde s'il est au courant :

```console
root@pc-admin:~/atelier# curl -s http://pki.combelune.example/emettrice-e1.crl | openssl crl -inform DER -out e1.crl
root@pc-admin:~/atelier# curl -s http://pki.combelune.example/racine-r1.crl | openssl crl -inform DER -out r1.crl
root@pc-admin:~/atelier# openssl verify -untrusted emettrice.crt chef.crt
chef.crt: OK
root@pc-admin:~/atelier# openssl verify -untrusted emettrice.crt -crl_check -CRLfile e1.crl chef.crt
chef.crt: OK
```

Deux fois `OK`. La première commande ne cherche même pas à savoir. La seconde vérifie la liste publiée… qui date d'avant.

::: warning
Voilà l'erreur la plus répandue de tout ce chapitre. `openssl ca -revoke` écrit dans **votre** registre, dans **votre** cave. Tant que vous n'avez pas publié une nouvelle CRL, vous avez révoqué pour vous-même.
:::

### Le grand ménage

Pendant que nous y sommes, réglons le sort des quatre certificats du TP. La phrase une seule fois, comme au chapitre 22 :

```console
root@srv-ac:~/emettrice# read -rsp "Phrase de E1 : " PHRASE
Phrase de E1 :
```

```console
root@srv-ac:~/emettrice# export PHRASE
root@srv-ac:~/emettrice# for nom in perime voisin orphelin metier; do
  openssl ca -config emettrice.cnf -passin env:PHRASE -revoke /root/tp/$nom.crt -crl_reason superseded 2>&1 | grep Revoking
done
Revoking Certificate 2A650208714FFAB3D71493F4A0CAF385D16D869A.
Revoking Certificate 0B7A9A6F604AFDEDA09A919C676798A1FC87957C.
Revoking Certificate 4E6351541B8D04C6441BD231EA0766C5E4F7AB43.
Revoking Certificate 6913E70897D9E17B543560FBD783F1859ECCC4A6.
root@srv-ac:~/emettrice# unset PHRASE
root@srv-ac:~/emettrice# rm -r /root/tp
root@srv-ac:~/emettrice# cut -c 1-60 index.txt
V	270405080003Z		716AFC8321A187285EBEE99FAA82304E04C06468	un
R	270405080003Z	270105080005Z,cessationOfOperation	7E27D2D92
V	270405080003Z		1E617B46E62091EB07D8B020B5DC00B0F4795615	un
V	270405080004Z		4B86A4BCE6B9E93059E8FD96BD30E0D5975713FD	un
R	261130000000Z	270105080005Z,superseded	2A650208714FFAB3D71
R	270405080004Z	270105080005Z,superseded	0B7A9A6F604AFDEDA09
R	270405080004Z	270105080005Z,superseded	4E6351541B8D04C6441
R	270405080004Z	270105080005Z,superseded	6913E70897D9E17B543
```

Et le dossier disparaît, avec ses clés.

Vous remarquez que nous avons aussi révoqué `perime`, dont la date était passée depuis un mois. Ce n'est pas nécessaire : un certificat expiré est déjà refusé partout. C'est d'ailleurs ce qui empêche les listes de grandir sans fin. La norme permet de retirer un certificat de la liste une fois qu'il a expiré, à condition qu'il ait figuré sur au moins une liste publiée après sa date de fin.

### La nouvelle liste

```console
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -gencrl -out emettrice.crl
Using configuration from emettrice.cnf
Enter pass phrase for /root/emettrice/private/emettrice.key:
root@srv-ac:~/emettrice# openssl crl -in emettrice.crl -noout -text | head -n 35
Certificate Revocation List (CRL):
        Version 2 (0x1)
        Signature Algorithm: ecdsa-with-SHA256
        Issuer: C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
        Last Update: Jan  5 08:00:05 2027 GMT
        Next Update: Jan 12 08:00:05 2027 GMT
        CRL extensions:
            X509v3 CRL Number:
                2
Revoked Certificates:
    Serial Number: 0B7A9A6F604AFDEDA09A919C676798A1FC87957C
        Revocation Date: Jan  5 08:00:05 2027 GMT
        CRL entry extensions:
            X509v3 CRL Reason Code:
                Superseded
    Serial Number: 2A650208714FFAB3D71493F4A0CAF385D16D869A
        Revocation Date: Jan  5 08:00:05 2027 GMT
        CRL entry extensions:
            X509v3 CRL Reason Code:
                Superseded
    Serial Number: 4E6351541B8D04C6441BD231EA0766C5E4F7AB43
        Revocation Date: Jan  5 08:00:05 2027 GMT
        CRL entry extensions:
            X509v3 CRL Reason Code:
                Superseded
    Serial Number: 6913E70897D9E17B543560FBD783F1859ECCC4A6
        Revocation Date: Jan  5 08:00:05 2027 GMT
        CRL entry extensions:
            X509v3 CRL Reason Code:
                Superseded
    Serial Number: 7E27D2D921769210CE346B816368C8F421E190A4
        Revocation Date: Jan  5 08:00:05 2027 GMT
        CRL entry extensions:
            X509v3 CRL Reason Code:
                Cessation Of Operation
```

Prenons-la dans l'ordre :

- **le numéro** : `2`. Il monte à chaque liste, et un client sait ainsi laquelle est la plus récente ;
- **les dates** : fabriquée aujourd'hui, à remplacer dans sept jours ;
- **les révoqués** : un numéro de série, une date, une raison. Rien d'autre. Pas de nom, pas de commentaire.

::: info
Une CRL ne contient donc que des numéros. Voilà pourquoi le numéro de série doit être unique chez une même autorité, et pourquoi nous avons tenu à un registre propre dès le chapitre 14.
:::

On publie :

```console
root@srv-ac:~/emettrice# openssl crl -in emettrice.crl -outform DER -out /var/www/pki/emettrice-e1.crl
root@srv-ac:~/emettrice# ls -l /var/www/pki/emettrice-e1.crl
-rw-r--r-- 1 root root 538 Jan  5 08:00 /var/www/pki/emettrice-e1.crl
```

### Cette fois, on nous entend

```console
root@pc-admin:~/atelier# curl -s http://pki.combelune.example/emettrice-e1.crl | openssl crl -inform DER -out e1.crl
root@pc-admin:~/atelier# openssl verify -untrusted emettrice.crt chef.crt
chef.crt: OK
root@pc-admin:~/atelier# openssl verify -untrusted emettrice.crt -crl_check -CRLfile e1.crl chef.crt
C = FR, O = Fruitiere de Combelune, CN = Petit chef
error 23 at 0 depth lookup: certificate revoked
error chef.crt: verification failed
```

`certificate revoked`, à la profondeur 0 : c'est le certificat lui-même.

Mais regardez la première ligne. Sans `-crl_check`, `openssl` répond toujours `OK`. **Il ne vous prévient pas qu'il n'a pas vérifié.** C'est le comportement par défaut de presque tous les logiciels, et nous allons y revenir.

### Toute la chaîne

`-crl_check` regarde le dernier maillon. `-crl_check_all` les regarde tous :

```console
root@pc-admin:~/atelier# openssl verify -untrusted emettrice.crt -crl_check_all -CRLfile e1.crl boutique.crt
C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
error 3 at 1 depth lookup: unable to get certificate CRL
error boutique.crt: verification failed
root@pc-admin:~/atelier# cat e1.crl r1.crl > listes.pem
root@pc-admin:~/atelier# openssl verify -untrusted emettrice.crt -crl_check_all -CRLfile listes.pem boutique.crt
boutique.crt: OK
```

Premier essai : `unable to get certificate CRL`, à la profondeur 1. Pour savoir si l'**émettrice** est révoquée, il faut la liste de celui qui l'a signée : la racine. C'est à cela que sert la petite liste vide que nous avons remontée de la cave. Avec les deux, tout va bien.

`curl` fonctionne de la même façon, avec les mêmes exigences :

```console
root@pc-admin:~/atelier# curl -s --crlfile e1.crl https://boutique.combelune.example/ || curl -sS --crlfile e1.crl https://boutique.combelune.example/ 2>&1 | head -n 1
curl: (60) SSL certificate problem: unable to get certificate CRL
root@pc-admin:~/atelier# curl -s --crlfile listes.pem https://boutique.combelune.example/
<html><body><h1>Fruitiere de Combelune - la boutique</h1></body></html>
```

### La liste de la semaine dernière

Que se passe-t-il si l'on oublie de republier ? Attendre une semaine serait long. Fabriquons une liste qui ne vit qu'une minute, sans la publier :

```console
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -gencrl -crlsec 60 -out /tmp/courte.crl
Using configuration from emettrice.cnf
Enter pass phrase for /root/emettrice/private/emettrice.key:
root@srv-ac:~/emettrice# openssl crl -in /tmp/courte.crl -noout -lastupdate -nextupdate
lastUpdate=Jan  5 08:00:05 2027 GMT
nextUpdate=Jan  5 08:01:05 2027 GMT
```

On va se servir un café. Deux minutes plus tard :

```console
root@srv-ac:~/emettrice# date
Tue Jan  5 08:02:05 UTC 2027
root@srv-ac:~/emettrice# openssl verify -CAfile racine.crt -untrusted emettrice.crt -crl_check -CRLfile /tmp/courte.crl boutique.crt
C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
error 12 at 0 depth lookup: CRL has expired
error boutique.crt: verification failed
root@srv-ac:~/emettrice# rm /tmp/courte.crl
```

`CRL has expired`. Le certificat de la boutique n'a **rien**. Personne ne l'a révoqué. Il est refusé quand même, comme tous ceux de l'émettrice, parce que la liste est trop vieille pour qu'on la croie.

::: question
C'est absurde ! Pourquoi ne pas se contenter de la vieille ?
:::

Parce qu'un voleur vous la servirait. Il lui suffirait de garder une copie de la liste d'avant le vol, et de vous la présenter indéfiniment. La date de péremption limite cette attaque à la durée de vie de la liste.

De là vient tout le réglage. Une liste **courte** prévient vite, mais tombe en panne au premier incident. Une liste **longue** laisse le temps de réparer, mais laisse aussi le temps au voleur. Une pratique raisonnable : publier **chaque jour** une liste valable **sept jours**. Cela laisse six jours pour s'apercevoir que la machine ne publie plus.

### Que la machine s'en charge

Personne ne tapera une phrase secrète tous les matins à six heures. Il faut un script :

```console
root@srv-ac:~/emettrice# cat > /usr/local/sbin/publier-crl <<'FIN'
#!/bin/bash
set -e
cd /root/emettrice
openssl ca -config emettrice.cnf -gencrl -out emettrice.crl -passin file:private/phrase 2> /dev/null
openssl crl -in emettrice.crl -noout -CAfile emettrice.crt 2>&1 | grep -q "verify OK"
openssl crl -in emettrice.crl -outform DER -out /var/www/pki/.nouvelle
chmod 644 /var/www/pki/.nouvelle
mv /var/www/pki/.nouvelle /var/www/pki/emettrice-e1.crl
openssl crl -in emettrice.crl -noout -crlnumber -nextupdate
FIN
root@srv-ac:~/emettrice# chmod 700 /usr/local/sbin/publier-crl
```

```console
root@srv-ac:~/emettrice# read -rsp "Phrase de E1 : " PHRASE
Phrase de E1 :
```

```console
root@srv-ac:~/emettrice# echo "$PHRASE" > private/phrase
root@srv-ac:~/emettrice# unset PHRASE
root@srv-ac:~/emettrice# ls -l private
total 8
-rw------- 1 root root 464 Jan  5 08:00 emettrice.key
-rw------- 1 root root  39 Jan  5 08:02 phrase
```

```console
root@srv-ac:~/emettrice# publier-crl
crlNumber=0x04
nextUpdate=Jan 12 08:02:05 2027 GMT
root@srv-ac:~/emettrice# echo "0 6 * * * root /usr/local/sbin/publier-crl | logger -t crl" > /etc/cron.d/crl
root@srv-ac:~/emettrice# chmod 644 /etc/cron.d/crl
root@srv-ac:~/emettrice# cat /etc/cron.d/crl
0 6 * * * root /usr/local/sbin/publier-crl | logger -t crl
```

Quelques détails qui comptent :

- `set -e` : à la première erreur, on s'arrête. Plutôt garder la liste d'hier que publier un fichier vide ;
- on **vérifie** la signature de la nouvelle liste avant de la montrer, en cherchant les mots `verify OK` ;
- on écrit à côté, puis `mv` : le remplacement est instantané, personne ne télécharge une moitié de liste ;
- `logger` laisse une trace dans le journal, que quelqu'un devrait lire.

::: question
Pourquoi ce `grep` ? `openssl` ne rend-il pas un code d'erreur, comme tout le monde ?
:::

Essayons avec une autorité qui porte le même nom, mais pas la même clé :

```console
root@srv-ac:~/emettrice# openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-384 -noenc -keyout /tmp/faux.key -out /tmp/faux.crt -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune Emettrice E1' 2> /dev/null
root@srv-ac:~/emettrice# openssl crl -in emettrice.crl -noout -CAfile /tmp/faux.crt; echo "code $?"
verify failure
code 0
root@srv-ac:~/emettrice# rm /tmp/faux.key /tmp/faux.crt
```

`verify failure`… et **code 0**, « tout va bien ». Un script qui se fierait au code de retour publierait n'importe quoi, la conscience tranquille. C'est un trait de caractère de cette commande, et j'y suis tombé moi-même : la première version de ce livre ne lisait que le code. Avant de confier une vérification à un script, faites-la **échouer** une fois, et regardez ce qu'il en fait.

::: warning
Et la phrase secrète est maintenant dans un fichier, à côté de la clé qu'elle protège. Autant accrocher la clé du coffre à la poignée. Ne nous racontons pas d'histoires : ce fichier n'arrête plus un voleur devenu `root` sur `SRV-AC`. Il protège encore les sauvegardes, à condition de ne pas les sauvegarder ensemble. C'est le prix de l'automatisme pour une autorité en ligne, et la vraie réponse est un matériel dédié (chapitre 38). La racine, elle, n'a pas ce problème : elle ne fait rien toute seule.
:::

::: summary
- Révoquer, c'est **trois** gestes : `ca -revoke`, `ca -gencrl`, **publier**. Avec le premier seulement, il ne s'est rien passé.
- La CRL contient des numéros de série, des dates et des raisons, signés par l'autorité qui a émis les certificats.
- Chaque maillon se vérifie avec la liste de **son** émetteur.
- Une CRL périmée fait refuser tout le monde. On publie bien plus souvent qu'elle ne périme.
- La plupart des logiciels ne vérifient rien si on ne le leur demande pas.
:::
