# Rapport de contrôle — Facturation v17.16.0

## Travaux de fin d’exercice
- Ajout d'une section dans le Journal des écritures pour préparer des écritures OD d'inventaire et de régularisation.
- Natures disponibles : inventaire/variation des stocks, amortissements, provisions, CCA, PCA, FNP, FAE et autre régularisation/correction.
- Saisie de l'exercice, date, entreprise, référence justificative, libellé, compte débité, compte crédité et montant.
- Création en brouillon avec deux lignes équilibrées débit/crédit.
- Liste filtrée par exercice et entreprise ; suppression permise uniquement pour les brouillons créés par ce module.
- Les écritures apparaissent dans le Journal, le Grand Livre, la Balance générale, le Bilan et le CPC selon les filtres de statut habituels.
- Aide mise à jour ; version et cache du service worker passés à 17.16.0.

## Protections
- Aucune écriture validée n'est modifiée ou supprimée par ce module.
- Aucun changement de schéma Supabase/SQL.
- Aucune fermeture définitive ni report automatique des soldes : la clôture/réouverture est volontairement séparée.
- Les montants de stock, amortissements, provisions et régularisations sont saisis après calcul et justification par l'utilisateur/comptable ; l'application ne prétend pas les calculer automatiquement.
- Les comptes sont à créer/choisir selon le PCGE applicable et à faire confirmer par le comptable.

## Vérifications exécutées
- `node --check` sur tous les fichiers JavaScript de l'application et le service worker.
- Contrôle des versions dans `js/version.js` et `service-worker.js`.
- Contrôle d'intégrité de l'archive ZIP (`unzip -t`).

## Limites des tests
- Pas de test navigateur interactif ni de test E2E avec données Supabase réelles dans cet environnement.
