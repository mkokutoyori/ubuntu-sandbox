## TP : un certificat pour les artisans

À vous. Inès ouvre un espace en ligne pour les artisans qui livrent la Fruitière : `artisans.combelune.example`, sur `SRV-WEB`, à côté de la boutique.

### L'énoncé

1. Sur `SRV-WEB`, dans `/root/tls`, fabriquez une clé et une demande pour `artisans.combelune.example`. N'oubliez pas où l'on met le nom.
2. Faites-la passer au guichet, lisez-la, signez-la avec le bon profil.
3. Vérifiez le certificat **comme un client le ferait** : la chaîne, le nom, et le métier.
4. Préparez pour chacun des deux sites, la boutique et l'espace des artisans, un fichier unique qui contient **tout ce qu'un serveur doit présenter**.
5. Rapportez ces fichiers sur `SRV-WEB`, et prouvez que chaque certificat va avec sa clé.
6. Combien de certificats valides votre autorité a-t-elle émis ? Y en a-t-il un de trop ?

Si vous vous êtes perdu en route, importez `labs/16-confiance.json`, et repartez de là.

::: question
« Tout ce qu'un serveur doit présenter » : la racine aussi ?
:::

Bonne question. Réfléchissez-y : à quoi servirait-elle ? Le client l'a déjà, ou bien il ne la croira pas parce que vous la lui tendez. Un faussaire aussi peut tendre une racine. Le serveur présente donc **son certificat, puis l'émettrice**, et s'arrête là. Dans cet ordre, le sien d'abord.

Fermez le livre, et cherchez. Le corrigé est juste en dessous, il ne s'en ira pas.

### Le corrigé

**La demande**, sur `SRV-WEB` :

```console
root@srv-web:~/tls# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout artisans.key -out artisans.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=artisans.combelune.example' -addext 'subjectAltName=DNS:artisans.combelune.example'
-----
root@srv-web:~/tls# ls artisans.*
artisans.csr  artisans.key
```

Le nom est dans le `CN` pour les humains, et surtout dans `subjectAltName` pour les machines.

**Le trajet**, depuis `PC-ADMIN` :

```console
root@pc-admin:~/atelier# scp root@srv-web:/root/tls/artisans.csr .
artisans.csr                                 100%  521     0.5KB/s   00:00
root@pc-admin:~/atelier# scp artisans.csr root@srv-ac:/root/emettrice/
artisans.csr                                 100%  521     0.5KB/s   00:00
```

**Le guichet**, sur `SRV-AC` :

```console
root@srv-ac:~/emettrice# openssl req -in artisans.csr -noout -verify -subject
subject=C = FR, O = Fruitiere de Combelune, CN = artisans.combelune.example
Certificate request self-signature verify OK
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -extensions serveur -in artisans.csr -out artisans.crt -notext -batch
Using configuration from emettrice.cnf
Enter pass phrase for /root/emettrice/private/emettrice.key:
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
countryName           :PRINTABLE:'FR'
organizationName      :ASN.1 12:'Fruitiere de Combelune'
commonName            :ASN.1 12:'artisans.combelune.example'
Certificate is to be certified until Apr  5 08:00:03 2027 GMT (90 days)

Write out database with 1 new entries
Database updated
root@srv-ac:~/emettrice# openssl verify -CAfile racine.crt -untrusted emettrice.crt -verify_hostname artisans.combelune.example -purpose sslserver artisans.crt
artisans.crt: OK
root@srv-ac:~/emettrice# cat artisans.crt emettrice.crt > artisans-complet.crt
root@srv-ac:~/emettrice# cat boutique.crt emettrice.crt > boutique-complet.crt
```

La commande de vérification contient les trois questions d'un coup : `-untrusted` pour la chaîne, `-verify_hostname` pour le nom, `-purpose sslserver` pour le métier. Un `openssl verify` sans les deux dernières répond `OK` à un certificat parfaitement inutilisable.

Les deux `cat` fabriquent les fichiers à présenter, titulaire d'abord, émettrice ensuite.

**Le retour** :

```console
root@pc-admin:~/atelier# scp root@srv-ac:/root/emettrice/boutique-complet.crt root@srv-ac:/root/emettrice/artisans-complet.crt root@srv-ac:/root/emettrice/boutique.crt .
boutique-complet.crt                         100% 2197     2.2KB/s   00:00
artisans-complet.crt                         100% 2156     2.1KB/s   00:00
boutique.crt                                 100% 1176     1.2KB/s   00:00
root@pc-admin:~/atelier# scp boutique-complet.crt artisans-complet.crt boutique.crt root@srv-web:/root/tls/
boutique-complet.crt                         100% 2197     2.2KB/s   00:00
artisans-complet.crt                         100% 2156     2.1KB/s   00:00
boutique.crt                                 100% 1176     1.2KB/s   00:00
```

(Nous avons aussi emporté `boutique.crt` tout seul, sans sa chaîne. C'est exprès. Le prochain chapitre a besoin d'une bêtise à faire.)

**La preuve**, sur `SRV-WEB` :

```console
root@srv-web:~/tls# for nom in boutique artisans; do
  openssl x509 -in $nom-complet.crt -noout -pubkey | sha256sum
  openssl pkey -in $nom.key -pubout | sha256sum
done
adb92439251b6a8dc93bd74f9e8cb51972859d278012c080c0d2d9306682b26f  -
adb92439251b6a8dc93bd74f9e8cb51972859d278012c080c0d2d9306682b26f  -
39285d3ed72306f5613d3cd1158a355f64310e5869ce9bf8715f900e7630d230  -
39285d3ed72306f5613d3cd1158a355f64310e5869ce9bf8715f900e7630d230  -
root@srv-web:~/tls# grep -c BEGIN boutique-complet.crt artisans-complet.crt
boutique-complet.crt:2
artisans-complet.crt:2
```

Les empreintes vont deux par deux, et chaque fichier contient deux certificats.

**Le bilan**, au guichet :

```console
root@srv-ac:~/emettrice# grep -c ^V index.txt
3
root@srv-ac:~/emettrice# cut -f 2,4,6 index.txt
270405080003Z	716AFC8321A187285EBEE99FAA82304E04C06468	/C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example
270405080003Z	7E27D2D921769210CE346B816368C8F421E190A4	/C=FR/O=Fruitiere de Combelune/CN=Petit chef
270405080003Z	1E617B46E62091EB07D8B020B5DC00B0F4795615	/C=FR/O=Fruitiere de Combelune/CN=artisans.combelune.example
```

Trois certificats valides. Et oui, il y en a un de trop : *Petit chef* est toujours là, avec son `CA:FALSE` et ses ambitions déçues. Il est inoffensif, mais il n'a rien à faire dans le registre. Vous le recroiserez.

### Le tableau d'ensemble

Prenez du recul. Vous avez construit :

- une racine hors ligne, avec un procès-verbal ;
- une émettrice en ligne, avec un règlement et un registre ;
- une vitrine qui publie certificats et listes ;
- cinq machines qui font confiance à l'ensemble ;
- deux certificats de serveur prêts à servir.

C'est une PKI complète. Beaucoup d'entreprises en ont une moins bonne. Il est temps de la mettre au travail.

::: summary
- Un serveur présente **son certificat, puis l'intermédiaire**. Jamais la racine, jamais dans l'autre ordre.
- Une vérification sérieuse pose trois questions : la chaîne (`-untrusted`), le nom (`-verify_hostname`), le métier (`-purpose`).
- Avant de livrer, on vérifie que le certificat et la clé vont ensemble.
:::
