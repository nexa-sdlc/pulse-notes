import { PgNoteStore } from '../../src/pg-store.js';
import { storeContract } from '../store-contract.js';
import { useDatabase } from './db.js';

const { db } = useDatabase();

storeContract('postgres', async () => new PgNoteStore(db()));
