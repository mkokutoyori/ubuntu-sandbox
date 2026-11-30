# Lab — Boreal Industries (Windows Server et Active Directory)

Boreal Industries est une PME de deux sites : le **siège de Paris** et un **site de Lyon**, reliés par un routeur Cisco. Ce lab est un domaine Active Directory complet, sur lequel on apprend à construire, à explorer et à dépanner un annuaire : forêt, sites et liens de site, deux contrôleurs de domaine, DNS, DHCP avec relais, unités d'organisation, groupes, comptes, partages de fichiers avec permissions NTFS, stratégie de groupe, réplication.

Il fournit **deux fichiers** :

| Fichier | Contenu | Usage |
|---------|---------|-------|
| `topology-depart.json` | le réseau câblé et adressé, aucun rôle Windows installé | le point de départ du tutoriel |
| `topology.json` | le domaine fini (forêt, sites, `DC2`, DHCP, OU, groupes, comptes, partages, machines jointes) | explorer, casser, réparer |

Le tutoriel qui construit le domaine pas à pas est dans [`tutoriel-windows-active-directory/`](tutoriel-windows-active-directory/README.md).

## Importer

Barre d'outils → **Importer** → `topology.json` (ou `topology-depart.json`) : les 8 équipements et les 7 câbles se posent sans avertissement. Les fichiers sont générés par `src/labs/borealAd/` : chaque équipement est configuré en tapant les mêmes commandes qu'un utilisateur (PowerShell, IOS). Rien n'est injecté dans les moteurs.

## Plan d'adressage

| Zone | Réseau | Passerelle | Machines |
|------|--------|-----------|----------|
| Paris (site `Default-First-Site-Name`) | 10.30.10.0/24 | R-BOREAL `.1` | DC1 `.10`, FS1 `.20`, WS1 (DHCP `.100`–`.200`) |
| Lyon (site `LYON`) | 10.30.20.0/24 | R-BOREAL `.1` | DC2 `.10`, WS2 (DHCP relayé `.100`–`.200`) |

Domaine `boreal.local` (nom court `BOREAL`), lien de site `PARIS-LYON` (coût 100, réplication toutes les 15 minutes).

## Comptes

| Compte | Département | Mot de passe |
|--------|-------------|--------------|
| `Administrator` (domaine) | — | `DSRM@Bor3al!` |
| `acompta` (Awa Compta) | Compta | `Compta@Bor3al1!` |
| `rrh` (René Ressources) | RH | `Rh@Bor3al1234!` |
| `tit` (Tidiane Admin) | IT | `It@Bor3al12345!` |

Les partages `\\FS1\Compta` et `\\FS1\RH` donnent le droit *Modification* à `GG-Compta` et `GG-RH`, et à personne d'autre.

## Ce que vérifie le test

`src/__tests__/unit/labs/boreal-ad.test.ts` construit le lab, l'exporte, **le réimporte dans un canevas vierge**, et exige que les mêmes quinze vérifications (`src/labs/borealAd/checks.ts`) passent sur le lab neuf **et** sur le lab réimporté. `boreal-ad-tutorial.test.ts` rejoue le tutoriel sur le lab de départ et exige, à la fin, que l'annuaire construit à la main passe les mêmes vérifications.

Régénérer les fichiers après une modification du constructeur :

```bash
UPDATE_LABS=1 npx vitest run src/__tests__/unit/labs/boreal-ad.test.ts
UPDATE_LABS=1 npx vitest run src/__tests__/unit/labs/boreal-ad-tutorial.test.ts
```
