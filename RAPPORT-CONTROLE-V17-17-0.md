# Rapport de contrôle — v17.17.0 Gestion des immobilisations

## Modifications
- Ajout d'un registre des immobilisations stocké dans `settings` sous `accounting_fixed_assets`.
- Fiche : entreprise, désignation, référence, date d'acquisition, date de mise en service, valeur d'origine, valeur résiduelle, durée, compte d'actif, compte de dotation et compte d'amortissements cumulés.
- Plan d'amortissement linéaire indicatif avec prorata temporis, cumul et VNC.
- Création d'une OD de dotation en brouillon au 31/12 de l'exercice, une fois par immobilisation et exercice.
- Aide mise à jour ; version et cache service worker incrémentés.

## Contrôles effectués
- `node --check` sur les fichiers JavaScript et le service worker : réussi.
- Contrôle de l'archive ZIP : à effectuer après création.

## Limites
- Pas de méthode dégressive, cession/sortie, composants, réévaluation ou calcul fiscal.
- Pas de modification automatique d'une OD existante si la fiche immobilisation change.
- Les comptes sont choisis dans le plan existant ; leur conformité au PCGE de l'entreprise doit être vérifiée.
- Pas de test navigateur/Supabase réel effectué.
