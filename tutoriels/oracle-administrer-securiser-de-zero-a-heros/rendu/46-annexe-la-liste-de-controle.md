# Annexes {.part}

::: part-intro
Quatre aide-mémoire, à garder près du clavier : une liste de contrôle, les vues, les messages d'erreur et un glossaire. On ne les lit pas d'une traite, on y revient. Le numéro entre parenthèses, ou dans la dernière colonne, vous renvoie au chapitre qui explique.
:::

## Annexe A : la liste de contrôle d'une base sûre

Les pilotes d'avion la récitent avant chaque décollage, même après vingt ans de métier. Ce n'est pas qu'ils ont oublié. C'est qu'ils savent qu'un jour, ils oublieront.

Imprimez ces pages. Cochez-les le premier jour sur une nouvelle base, puis une fois par trimestre.

### Les comptes

- [ ] Aucun compte livré avec Oracle n'a gardé son mot de passe d'usine : `DBA_USERS_WITH_DEFPWD` ne rend que des comptes verrouillés (24).
- [ ] Chaque personne a **son** compte. Aucun compte n'est partagé (24).
- [ ] Les comptes des personnes parties sont verrouillés, puis supprimés (24, 30).
- [ ] Le propriétaire des tables n'a pas de mot de passe : personne ne se connecte avec (24).
- [ ] Chaque compte a un profil choisi, avec un nombre d'essais limité et une règle de mot de passe (25).
- [ ] `/ as sysdba` est réservé aux gestes qui l'exigent. Le groupe `dba` du serveur ne contient que des administrateurs (28).

### Les droits

- [ ] Aucun compte d'application ni d'employé n'a le rôle `DBA` (27).
- [ ] Aucun privilège `ANY` ne traîne dans `DBA_SYS_PRIVS`, sauf raison écrite (26).
- [ ] `PUBLIC` n'a reçu aucun droit sur vos tables (26, 36).
- [ ] Les droits passent par des rôles de métier, un par fonction (27).
- [ ] Les privilèges jamais utilisés ont été cherchés, puis retirés (29).

### Les données

- [ ] Vous savez où sont les données sensibles, et où sont leurs **copies** (36).
- [ ] Qui n'a pas besoin d'une colonne ne la voit pas du tout : une vue sans elle vaut mieux qu'un masque (31, 45).
- [ ] Les masques et les politiques de lignes complètent les vues, sans les remplacer (32, 33).
- [ ] Les tablespaces sont chiffrés, et les nouveaux le seront d'office (34).
- [ ] Le keystore est sauvegardé, **ailleurs** que les sauvegardes de la base (34).
- [ ] Aucune procédure ne fabrique du SQL en collant du texte reçu (35).

### Le réseau

- [ ] Le listener n'accepte que les machines attendues (37).
- [ ] Seules les bases prévues peuvent s'y inscrire (37).
- [ ] Les échanges sont chiffrés, et le serveur **exige** qu'ils le soient (38).
- [ ] Aucun mot de passe ne figure en clair dans un script (38).
- [ ] La base ne peut appeler vers l'extérieur que les adresses autorisées (39).
- [ ] Les liens vers d'autres bases sont connus, utiles, et n'emploient pas un compte puissant (39).

### La surveillance

- [ ] Les connexions ratées et les gestes de l'administrateur sont audités (41).
- [ ] Les lectures des données les plus précieuses le sont aussi (41, 42).
- [ ] La piste part, au fil de l'eau, sur une autre machine (43).
- [ ] Sa durée de conservation est décidée, et son ménage est automatique (43).
- [ ] **Quelqu'un lit** les alarmes, et vous savez qui (45).

### L'entretien

- [ ] Le journal d'alerte est lu tous les jours, par vous ou par un script (14).
- [ ] Les correctifs de sécurité du trimestre sont posés, programmes **et** dictionnaire (44).
- [ ] Une sauvegarde existe, et elle a été **restaurée pour de vrai** cette année.
- [ ] Le poste de l'administrateur se verrouille tout seul (45).

::: remember
**Une case non cochée n'est pas une honte.** C'est une décision à prendre, avec un nom et une date en face. La honte, c'est la case cochée sans avoir vérifié.
:::
