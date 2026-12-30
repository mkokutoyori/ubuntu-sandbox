# Partie 6 : Valider comme une machine {.part}

::: part-intro
Jusqu'ici, nous avons surtout **fabriqué**. Passons de l'autre côté du comptoir. Un inconnu tend un certificat, et un programme a une milliseconde pour dire oui ou non. Que regarde-t-il, et dans quel ordre ? Celui qui sait répondre ne craint plus aucun message d'erreur.
:::

## Remonter la chaîne

« Vérifier la signature », disions-nous au chapitre 5. C'est vrai, et c'est la partie facile. Un client reçoit un certificat, quelques autres en vrac, et possède ses racines. Il doit d'abord **construire un chemin**, puis **juger chaque maillon**.

### Trouver le bon parent

Dans le certificat de la boutique, il est écrit « émis par Combelune Emettrice E1 ». Un nom. Or rien n'empêche deux autorités de porter le même nom, et le Faussaire ne s'en privera pas. Les certificats portent donc aussi l'empreinte des clés :

```console
root@srv-ac:~/emettrice# for nom in boutique emettrice racine; do
  echo "== $nom"
  openssl x509 -in $nom.crt -noout -ext subjectKeyIdentifier,authorityKeyIdentifier
done
== boutique
X509v3 Subject Key Identifier:
    CA:BC:F4:4B:B7:E3:5E:3B:6D:C5:79:42:07:61:57:77:E0:F3:D4:87
X509v3 Authority Key Identifier:
    04:F6:11:9B:B7:14:D3:DA:60:66:E6:B8:81:2D:16:BF:36:CD:47:C9
== emettrice
X509v3 Subject Key Identifier:
    04:F6:11:9B:B7:14:D3:DA:60:66:E6:B8:81:2D:16:BF:36:CD:47:C9
X509v3 Authority Key Identifier:
    84:7F:8B:74:7D:3B:8F:07:DE:A0:20:EA:E5:DC:B5:74:16:49:14:70
== racine
X509v3 Subject Key Identifier:
    84:7F:8B:74:7D:3B:8F:07:DE:A0:20:EA:E5:DC:B5:74:16:49:14:70
```

Lisez en escalier. L'identifiant d'**autorité** de la boutique est l'identifiant de **sujet** de l'émettrice. Celui de l'autorité de l'émettrice est celui de la racine. Des pièces de puzzle. La racine n'a pas de parent : elle n'en montre pas.

`openssl` peut nous dire le chemin qu'il a trouvé :

```console
root@srv-ac:~/emettrice# openssl verify -no-CApath -CAfile racine.crt -untrusted emettrice.crt -show_chain boutique.crt
boutique.crt: OK
Chain:
depth=0: C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example (untrusted)
depth=1: C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1 (untrusted)
depth=2: C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R1
```

Le mot `untrusted` n'est pas une insulte. Il veut dire : « celui-ci m'a été fourni, je ne le crois pas sur parole ». Seule la dernière ligne ne l'a pas : la racine vient de **chez nous**.

::: info
`-no-CApath` demande à `openssl` d'oublier le magasin de la machine, où notre racine est installée depuis le chapitre 16. Sans cela, il irait la chercher là, et nos expériences ne prouveraient rien.
:::

### L'homonyme

Le Faussaire fabrique une autorité du même nom, à la lettre près :

```console
root@srv-ac:~/emettrice# mkdir -p /root/essais
root@srv-ac:~/emettrice# openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-384 -noenc -keyout /root/essais/faux.key -out /root/essais/homonyme.crt -days 30 -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune Emettrice E1' 2> /dev/null
root@srv-ac:~/emettrice# openssl verify -no-CApath -CAfile /root/essais/homonyme.crt boutique.crt
C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
error 30 at 0 depth lookup: authority and subject key identifier mismatch
error boutique.crt: verification failed
```

Le nom convient, la clé non. Avec une version plus récente d'`openssl`, vous lirez plutôt `error 20 … unable to get local issuer certificate` : elle écarte l'homonyme en silence, et se plaint de n'avoir trouvé personne. Le refus est le même.

::: warning
Cet identifiant sert à **trouver**, pas à **prouver**. Le Faussaire peut recopier l'empreinte de notre clé dans son certificat : il sera choisi, puis la signature ne correspondra pas. C'est elle qui juge, toujours.
:::

### Juger, maillon par maillon

Le chemin est trouvé. Commence l'interrogatoire. Essayons de faire échouer chaque question, l'une après l'autre.

**La signature est-elle bonne ?** Changeons le dernier octet du certificat :

```console
root@srv-ac:~/emettrice# openssl x509 -in boutique.crt -outform DER -out /root/essais/abime.der
root@srv-ac:~/emettrice# printf '\x00' | dd of=/root/essais/abime.der bs=1 seek=$(($(stat -c %s /root/essais/abime.der) - 1)) conv=notrunc 2> /dev/null
root@srv-ac:~/emettrice# openssl x509 -inform DER -in /root/essais/abime.der -out /root/essais/abime.crt
root@srv-ac:~/emettrice# openssl verify -no-CApath -CAfile racine.crt -untrusted emettrice.crt /root/essais/abime.crt
C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
error 7 at 0 depth lookup: certificate signature failure
error /root/essais/abime.crt: verification failed
4077B66B007F0000:error:06880006:asn1 encoding routines:ASN1_item_verify_ctx:EVP lib:../crypto/asn1/a_verify.c:217:
```

**Sommes-nous dans les dates ?** Projetons-nous en 2028 :

```console
root@srv-ac:~/emettrice# openssl verify -no-CApath -CAfile racine.crt -untrusted emettrice.crt -attime $(date -d 2028-01-01 +%s) boutique.crt
C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
error 10 at 0 depth lookup: certificate has expired
error boutique.crt: verification failed
```

`-attime` est un bon ami. « Le site marchera-t-il encore dans trente jours ? » se demande ainsi, sans toucher à l'horloge.

**Est-ce le bon métier ?** Un certificat de serveur présenté comme carte de personne :

```console
root@srv-ac:~/emettrice# openssl verify -no-CApath -CAfile racine.crt -untrusted emettrice.crt -purpose sslclient boutique.crt
C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
error 26 at 0 depth lookup: unsupported certificate purpose
error boutique.crt: verification failed
```

**Est-ce le bon nom ?**

```console
root@srv-ac:~/emettrice# openssl verify -no-CApath -CAfile racine.crt -untrusted emettrice.crt -verify_hostname banque.example boutique.crt
C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
error 62 at 0 depth lookup: hostname mismatch
error boutique.crt: verification failed
root@srv-ac:~/emettrice# openssl verify -no-CApath -CAfile racine.crt -untrusted emettrice.crt -verify_hostname boutique.combelune.example boutique.crt
boutique.crt: OK
```

::: remember
Regardez bien : sans `-verify_hostname`, `openssl verify` ne vérifie **aucun nom**. Il ne peut pas deviner à qui vous vouliez parler. Un programme écrit trop vite oublie de le dire à sa bibliothèque, et accepte alors le certificat de *n'importe quel* site valable, présenté par n'importe qui. C'est un trou de sécurité classique, et il ne fait aucun bruit.
:::

Trois autres questions sont posées aux **autorités** du chemin, et elles seules :

- es-tu une autorité ? (`CA:TRUE`) ;
- as-tu le droit de signer des certificats ? (`keyCertSign`) ;
- as-tu une descendance trop longue, ou des noms interdits ? C'est le chapitre suivant.

La toute première est vitale. Sans elle, le propriétaire de n'importe quel certificat de serveur pourrait en signer d'autres. En 2002, un chercheur, Moxie Marlinspike, montra qu'Internet Explorer oubliait de la poser.

### Où s'arrête-t-on ?

```console
root@srv-ac:~/emettrice# openssl verify -no-CApath -CAfile emettrice.crt boutique.crt
C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
error 2 at 1 depth lookup: unable to get issuer certificate
error boutique.crt: verification failed
root@srv-ac:~/emettrice# openssl verify -no-CApath -CAfile emettrice.crt -partial_chain boutique.crt
boutique.crt: OK
```

Premier essai : l'émettrice est dans notre fichier de confiance, mais `openssl` continue de monter et ne trouve plus personne. Il veut finir sur un certificat auto-signé. Second essai, avec `-partial_chain` : on s'arrête dès qu'un maillon est à nous.

L'endroit où l'on s'arrête s'appelle l'**ancre de confiance**. La norme (RFC 5280) dit simplement que c'est une clé et un nom, connus d'avance, par un autre chemin. Elle ne dit pas qu'elle doit être auto-signée. C'est une habitude, pas une loi, et tous les logiciels n'ont pas la même : retenez-le le jour où deux machines ne sont pas d'accord.

### La liste complète

| Question | Pour qui | Si non |
| --- | --- | --- |
| Y a-t-il un chemin jusqu'à une ancre ? | tous | `unable to get … issuer` (2, 20) |
| La signature est-elle bonne ? | tous | `certificate signature failure` (7) |
| Est-on dans les dates ? | tous | `expired`, `not yet valid` (10, 9) |
| Est-il révoqué ? | tous, **si on le demande** | `revoked` (23) |
| Le métier convient-il ? | la feuille | `unsupported certificate purpose` (26) |
| Le nom est-il le bon ? | la feuille, **si on le demande** | `hostname mismatch` (62) |
| Est-ce une autorité ? | les parents | `invalid CA certificate` (79) |
| Longueur et noms respectés ? | tout le chemin | 25, 47, 48 |
| Une extension critique est-elle inconnue ? | tous | `unhandled critical extension` (34) |

::: summary
- Valider, c'est **construire un chemin** jusqu'à une ancre, puis **juger** chaque maillon.
- SKI et AKI, les empreintes de clés, relient les maillons. Ils aident à choisir ; seule la signature prouve.
- Deux questions ne sont posées que si on les demande : la **révocation** et le **nom**.
- L'ancre est ce que l'on croit d'avance. En général une racine, mais pas forcément.
:::
