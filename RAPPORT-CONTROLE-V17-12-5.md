# Rapport de contrôle — Facturation v17.12.5

## Nouveauté
- Ajout du Grand livre dans le module Comptabilité.
- Consultation par compte comptable, avec filtres de dates et de statut (toutes les écritures, validées ou brouillons).
- Calcul du solde reporté avant la période, des mouvements débit/crédit et du solde progressif après chaque ligne.
- Export CSV du compte consulté.
- Aide mise à jour.

## Préservation des données
- Aucun changement de schéma Supabase ni de structure IndexedDB.
- Les écritures existantes ne sont ni supprimées ni modifiées par le Grand livre.
- Les brouillons sont inclus par défaut et identifiés comme brouillons ; l’utilisateur peut choisir les seules écritures validées.

## Vérifications effectuées
- `node --check` sur tous les fichiers JavaScript.
- Contrôle de cohérence du ZIP.

## Limites
- Le Grand livre exploite les écritures déjà présentes dans `accounting_entries` ; il ne corrige pas automatiquement les imputations comptables.
- Le solde reporté est calculé à partir des mouvements antérieurs enregistrés ; aucune balance d’ouverture indépendante n’est créée.
- La Balance générale n’est pas encore incluse.
- Aucune validation navigateur/Supabase de bout en bout n’a été effectuée.
- Les comptes et traitements doivent être validés par un professionnel comptable selon le PCGE/CGNC applicable.
