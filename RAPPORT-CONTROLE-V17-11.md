# Rapport de contrôle — v17.11.0 Comptabilité en partie double

## Base
- Dérivée de v17.10.0 (Journal des ventes).
- Aucun changement de schéma Supabase requis.
- Les nouveaux réglages et écritures sont conservés dans le store `settings` déjà synchronisé et inclus dans les sauvegardes.

## Ajouts
- Extrait de comptes usuels du PCGE/CGNC marocain, classes 1 à 7.
- Paramétrage des comptes client, ventes et TVA.
- Génération automatique de brouillons VE à partir des factures réelles éligibles et des avoirs.
- Les documents TEST, devis, BL et factures d'acompte restent exclus.
- Avoir : sens débit/crédit inversé.
- Contrôle de l'équilibre Débit = Crédit avant validation.
- Validation manuelle avec horodatage ; une écriture validée n'est pas réécrite automatiquement.
- Détail des lignes par compte et export CSV.
- Aide mise à jour.

## Vérifications exécutées
- `node --check` sur tous les fichiers JavaScript : OK.
- Intégrité ZIP : à vérifier après assemblage.

## Limites connues
- Il s'agit d'une première automatisation des écritures de ventes, pas d'un logiciel comptable complet ni d'une certification fiscale.
- Le plan affiché est un extrait de démarrage, à compléter/adapter selon l'activité et le régime de chaque entreprise.
- Les règlements, achats, journaux de banque/caisse, grand livre complet, balance et clôture ne sont pas encore automatisés.
- Les factures historiques seront proposées comme brouillons au premier affichage. Vérifier les comptes avant validation.
- Si une facture déjà validée est corrigée ultérieurement, l'écriture validée reste inchangée ; il faut une écriture de correction appropriée, contrôlée par le comptable.
