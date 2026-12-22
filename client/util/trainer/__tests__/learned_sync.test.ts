import {
	confirmLearnedUpload,
	mergeLearnedMarks,
	pendingLearnedMarks,
	recordLearnedChange,
	setLearnedOwner,
} from '../learned_sync';

class MemoryStore {
	data = new Map<string, string>();
	get length() {
		return this.data.size;
	}
	key(i: number) {
		return [...this.data.keys()][i] ?? null;
	}
	getItem(key: string) {
		return this.data.get(key) ?? null;
	}
	setItem(key: string, value: string) {
		this.data.set(key, value);
	}
	removeItem(key: string) {
		this.data.delete(key);
	}
}

const learned = (store: MemoryStore, algId: string) => store.getItem('trainer_Learned-' + algId);

function change(store: MemoryStore, user: string | null, algId: string, status: 0 | 1 | 2, ts: number) {
	store.setItem('trainer_Learned-' + algId, String(status));
	recordLearnedChange(store, user, algId, status, ts);
}

/** The server's rule, in memory (TrainerLearned.resolver.ts). */
class Server {
	rows = new Map<string, {alg_id: string; status: number; changed_at: number}>();
	list = () => [...this.rows.values()];
	save(marks: {alg_id: string; status: number; changed_at: number}[]) {
		for (const mark of marks) {
			const row = this.rows.get(mark.alg_id);
			const newer = !row || mark.changed_at > row.changed_at;
			if (newer || (mark.changed_at === row.changed_at && mark.status > row.status)) this.rows.set(mark.alg_id, mark);
		}
	}
}

function sync(store: MemoryStore, user: string, server: Server) {
	const {upload, changed} = mergeLearnedMarks(store, user, server.list());
	server.save(upload);
	confirmLearnedUpload(store, user, upload);
	setLearnedOwner(store, user);
	return changed;
}

describe('trainer learning marks across devices', () => {
	it('brings the marks of a tablet from before the sync to a phone', () => {
		const server = new Server();
		const tablet = new MemoryStore();
		const phone = new MemoryStore();
		tablet.setItem('trainer_Learned-T', '2');
		tablet.setItem('trainer_Learned-Y', '1');
		phone.setItem('trainer_Learned-Y', '2');

		sync(tablet, 'mert', server);
		expect(sync(phone, 'mert', server)).toBe(true);
		sync(tablet, 'mert', server);

		for (const device of [tablet, phone]) {
			expect(learned(device, 'T')).toBe('2');
			expect(learned(device, 'Y')).toBe('2');
		}
		expect(sync(phone, 'mert', server)).toBe(false);
	});

	it('carries a cleared mark to the other device instead of bringing it back', () => {
		const server = new Server();
		const tablet = new MemoryStore();
		const phone = new MemoryStore();
		tablet.setItem('trainer_Learned-T', '2');
		sync(tablet, 'mert', server);
		sync(phone, 'mert', server);

		change(phone, 'mert', 'T', 0, 1000);
		sync(phone, 'mert', server);
		sync(tablet, 'mert', server);

		expect(learned(tablet, 'T')).toBe('0');
		expect(server.rows.get('T').status).toBe(0);
	});

	it('keeps the newest change when an offline one arrives late', () => {
		const server = new Server();
		const tablet = new MemoryStore();
		const phone = new MemoryStore();
		change(tablet, 'mert', 'T', 1, 1000);
		change(phone, 'mert', 'T', 2, 2000);
		sync(phone, 'mert', server);
		sync(tablet, 'mert', server);

		expect(learned(tablet, 'T')).toBe('2');
		expect(server.rows.get('T').status).toBe(2);
		expect(pendingLearnedMarks(tablet, 'mert')).toEqual([]);
	});

	it('does not confirm a change made while the upload was on its way', () => {
		const store = new MemoryStore();
		change(store, 'mert', 'T', 1, 1000);
		const sent = pendingLearnedMarks(store, 'mert');
		change(store, 'mert', 'T', 2, 1500);
		confirmLearnedUpload(store, 'mert', sent);
		expect(pendingLearnedMarks(store, 'mert')).toEqual([{alg_id: 'T', status: 2, changed_at: 1500}]);
	});

	it('gives signed out changes to the account that signs in', () => {
		const server = new Server();
		const store = new MemoryStore();
		change(store, null, 'T', 2, 1000);
		sync(store, 'mert', server);
		expect(server.rows.get('T')).toEqual({alg_id: 'T', status: 2, changed_at: 1000});
	});

	it('never mixes the marks of two accounts on one device', () => {
		const server = {mert: new Server(), other: new Server()};
		const store = new MemoryStore();
		store.setItem('trainer_Learned-T', '2');
		sync(store, 'mert', server.mert);
		change(store, 'mert', 'Y', 1, 1000); // not uploaded yet

		sync(store, 'other', server.other);
		expect(learned(store, 'T')).toBeNull();
		expect(learned(store, 'Y')).toBeNull();
		expect(server.other.list()).toEqual([]);

		sync(store, 'mert', server.mert);
		expect(learned(store, 'T')).toBe('2');
		expect(learned(store, 'Y')).toBe('1');
	});
});
