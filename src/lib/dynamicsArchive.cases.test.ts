import { groupDynamicsArchive } from './dynamicsArchive';

const rows = [
  { id: 'old', created_at: '2025-11-15T12:00:00Z' },
  { id: 'oct', created_at: '2026-10-15T12:00:00Z' },
  { id: 'nov1', created_at: '2026-11-08T12:00:00Z' },
  { id: 'nov2', created_at: '2026-11-22T12:00:00Z' },
];
const grouped = groupDynamicsArchive(rows);
if (grouped.map(x => x.year).join() !== '2026,2025') throw Error('Years must descend');
if (grouped[0].months.map(x => x.month).join() !== '10,9') throw Error('Months must descend');
if (grouped[0].months[0].items.map(x => x.id).join() !== 'nov2,nov1') throw Error('Reviews must descend');
if (rows[0].id !== 'old') throw Error('Must not mutate source');
if (groupDynamicsArchive([]).length !== 0) throw Error('Empty archive');
if (groupDynamicsArchive([{ id: 'invalid', created_at: 'invalid' }]).length) throw Error('Invalid date');
