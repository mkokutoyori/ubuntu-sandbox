# Conclusion {.frontmatter}

Le samedi suivant, au marché de Lons-le-Saunier, la vieille dame est revenue. Elle a sorti son téléphone, a ouvert l'adresse imprimée sur l'étiquette, sans protester contre aucun avertissement, puisqu'il n'y en avait pas. « C'est bien le vôtre », a-t-elle dit à Anselme. Puis elle a acheté un très beau morceau.

Elle ne sait pas ce qu'est une émettrice. Elle ne sait pas qu'il y a une cave, un ordinateur sans câble, une phrase à propos de sonnailles et une liste de numéros rayés que l'on republie à heure fixe. Elle n'a pas à le savoir. **Une bonne PKI est une chose à laquelle personne ne pense.**

Vous, si. Regardez le chemin.

Vous avez commencé par hacher un fichier texte. Vous avez signé une étiquette, et découvert que la signature la plus parfaite ne dit rien tant qu'on ne sait pas à qui est la clé. Alors vous avez inventé quelqu'un pour le dire : une autorité. Vous l'avez bâtie, octet par octet, vous l'avez mise au coffre. Vous lui avez appris à dire oui, puis à dire non, puis à se dédire. Et le jour où elle est tombée, vous en aviez une autre à onze heures.

### Ce qui restera

Les commandes changeront. `openssl` aura d'autres options, les certificats dureront quarante-sept jours, les clés seront peut-être vingt fois plus grosses. Ces cinq idées, elles, ne bougeront pas :

1. **Une clé ne dit pas à qui elle est.** Il faut toujours quelqu'un pour l'affirmer, et la vraie question est : pourquoi le croire ?
2. **La vérification vaut la signature.** Un guichet distrait ruine la meilleure des clés.
3. **Ce que l'on ne sait pas retirer, il ne faut pas le donner.** Révoquer se prépare avant d'émettre.
4. **Une date est une promesse d'incident.** Soit un robot s'en occupe, soit un samedi soir s'en chargera.
5. **On ne protège bien que ce que l'on a inventorié.**

### Et maintenant ?

- **Refaites-la.** Repartez de `labs/00-fruitiere.json`, fermez le livre, et bâtissez votre PKI de mémoire. Vous bloquerez trois fois. Ces trois endroits sont ce qu'il vous reste à apprendre.
- **Cassez-la.** Confiez le lab final à un collègue, demandez-lui d'introduire une panne, et trouvez-la. Puis échangez les rôles.
- **Regardez autour de vous.** Combien de certificats dans votre entreprise ? Qui le sait ? Commencez l'inventaire lundi : c'est la tâche la moins glorieuse, et la plus utile.
- **Continuez dans la collection.** Le livre sur IPsec utilise des certificats entre routeurs, celui sur la sécurité de Linux durcit les serveurs qui portent vos clés, et celui sur Windows Server montre ce qui entoure une autorité dans un domaine.

La prochaine fois qu'un écran vous proposera d'« accepter le risque et poursuivre », vous saurez exactement quel risque, et qui vous demande de l'accepter.

Quelqu'un a levé la main, ce lundi-là. C'était vous.
