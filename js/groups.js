import { createModule } from './crud.js';
import * as db from './database.js';
export const BILLING_TYPES = [
  { v: 'mi-fin', l: 'Mi-mois et fin de mois' }, { v: 'mi', l: 'Mi-mois uniquement' },
  { v: 'fin', l: 'Fin de mois uniquement' }, { v: 'unique', l: 'Facture unique' }];
export const renderGroups = createModule({
  store: 'groups', singular: 'un groupe',
  sortOf: r => r.description || '',
  searchKeys: ['description'],
  fields: [
    { key: 'description', label: 'Description', required: true, list: true, full: true },
    { key: 'entrepreneurId', label: 'Entrepreneur concerné', required: true, list: true,
      options: async () => {
        const e = (await db.getAll('entrepreneurs')).sort((a, b) => a.nom.localeCompare(b.nom));
        return e.length ? e.map(x => ({ v: x.id, l: `${x.nom} ${x.prenom}` })) : [{ v: '', l: '— Créez d\'abord un entrepreneur —' }];
      } },
    { key: 'clientId', label: 'Client par défaut (génération en masse)', list: true,
      options: async () => [{ v: '', l: '— Aucun —' }, ...(await db.getAll('clients')).sort((a, b) => a.nom.localeCompare(b.nom)).map(c => ({ v: c.id, l: c.nom }))] },
    { key: 'type', label: 'Type de facturation', required: true, list: true, options: async () => BILLING_TYPES },
    { key: 'jours', label: 'Nombre de jours', type: 'number', step: '0.5', required: true, list: true,
      validate: v => Number(v) > 0 ? '' : 'Le nombre de jours doit être supérieur à 0.' },
    { key: 'montant', label: 'Montant (MAD)', type: 'number', step: '0.01', required: true, list: true,
      fmt: v => v === '' || v == null ? '' : Number(v).toLocaleString('fr-FR', { minimumFractionDigits: 2 }) + ' MAD',
      validate: v => Number(v) > 0 ? '' : 'Le montant doit être supérieur à 0.' },
    { key: 'actif', label: 'Actif', list: true, def: 'oui', options: async () => [{ v: 'oui', l: 'Oui' }, { v: 'non', l: 'Non' }] },
  ],
});
