import { MemoryNoteStore } from '../src/store.js';
import { storeContract } from './store-contract.js';

storeContract('memory', async () => new MemoryNoteStore());
