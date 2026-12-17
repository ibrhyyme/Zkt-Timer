const SERVICE_UUID = '0000aadb-0000-1000-8000-00805f9b34fb';
const CHARACTERISTIC_UUID = '0000aadc-0000-1000-8000-00805f9b34fb';

const SYSTEM_SERVICE_UUID = '0000aaaa-0000-1000-8000-00805f9b34fb';
const SYSTEM_READ_UUID = '0000aaab-0000-1000-8000-00805f9b34fb';
const SYSTEM_WRITE_UUID = '0000aaac-0000-1000-8000-00805f9b34fb';

// face indices
const B = 0;
const D = 1;
const L = 2;
const U = 3;
const R = 4;
const F = 5;

const faces = ['B', 'D', 'L', 'U', 'R', 'F'];

// color indices
const b = 0;
const y = 1;
const o = 2;
const w = 3;
const r = 4;
const g = 5;

const colors = ['blue', 'yellow', 'orange', 'white', 'red', 'green'];

const lookup = [
	176, 81, 104, 224, 86, 137, 237, 119, 38, 26, 193, 161, 210, 126, 150, 81, 93, 13, 236, 249, 89, 235, 88, 24, 113,
	81, 214, 131, 130, 199, 2, 169, 39, 165, 171, 41,
];

const turns = {
	0: 1,
	1: 2,
	2: -1,
	8: -2,
};

const cornerColors = [
	[y, r, g],
	[r, w, g],
	[w, o, g],
	[o, y, g],
	[r, y, b],
	[w, r, b],
	[o, w, b],
	[y, o, b],
];

const cornerLocations = [
	[D, R, F],
	[R, U, F],
	[U, L, F],
	[L, D, F],
	[R, D, B],
	[U, R, B],
	[L, U, B],
	[D, L, B],
];

const edgeLocations = [
	[F, D],
	[F, R],
	[F, U],
	[F, L],
	[D, R],
	[U, R],
	[U, L],
	[D, L],
	[B, D],
	[B, R],
	[B, U],
	[B, L],
];

const edgeColors = [
	[g, y],
	[g, r],
	[g, w],
	[g, o],
	[y, r],
	[w, r],
	[w, o],
	[y, o],
	[b, y],
	[b, r],
	[b, w],
	[b, o],
];

const MESSAGE_LENGTH = 20;

class EventEmitter {
	constructor() {
		this.listeners = {};
	}

	on(label, callback) {
		if (!this.listeners[label]) {
			this.listeners[label] = [];
		}
		this.listeners[label].push(callback);
	}

	off(label, callback) {
		let listeners = this.listeners[label];

		if (listeners && listeners.length > 0) {
			let index = listeners.indexOf(callback);
			if (index > -1) {
				listeners.splice(index, 1);
				this.listeners[label] = listeners;
				return true;
			}
		}
		return false;
	}

	emit(label, ...args) {
		let listeners = this.listeners[label];

		if (listeners && listeners.length > 0) {
			listeners.forEach((listener) => {
				listener(...args);
			});
			return true;
		}
		return false;
	}
}

export default class GiikerUtil extends EventEmitter {
	_device;
	_adapter;

	constructor(device, adapter) {
		super();

		this._device = device;
		this._adapter = adapter;
		this._onCharacteristicValueChanged = this._onCharacteristicValueChanged.bind(this);
		this._onDisconnected = this._onDisconnected.bind(this);
	}

	async connect() {
		await this._adapter.connect(this._device, this._onDisconnected);

		await this._adapter.startNotifications(
			this._device,
			SERVICE_UUID,
			CHARACTERISTIC_UUID,
			this._onCharacteristicValueChanged
		);

		const value = await this._adapter.readCharacteristic(
			this._device,
			SERVICE_UUID,
			CHARACTERISTIC_UUID
		);

		this._state = (await this._parseCubeValue(value)).state;

		const dummyServer = {
			device: {
				name: this._device.name,
				id: this._device.deviceId,
			},
		};

		setTimeout(() => {
			this.emit('connected', dummyServer);
		}, 250);
	}

	disconnect() {
		if (!this._device) {
			return;
		}
		this._adapter.disconnect(this._device);
	}

	_onDisconnected() {
		this._device = null;
		this.emit('disconnected');
	}

	async getBatteryLevel() {
		return new Promise((resolve, reject) => {
			const listener = (value) => {
				this._adapter.stopNotifications(this._device, SYSTEM_SERVICE_UUID, SYSTEM_READ_UUID);
				resolve(value.getUint8(1));
			};

			this._adapter.startNotifications(
				this._device,
				SYSTEM_SERVICE_UUID,
				SYSTEM_READ_UUID,
				listener
			).then(() => {
				const data = new Uint8Array([0xb5]).buffer;
				return this._adapter.writeCharacteristic(
					this._device,
					SYSTEM_SERVICE_UUID,
					SYSTEM_WRITE_UUID,
					data
				);
			}).catch(reject); // a dropped link refuses the request; the answer would never come
		});
	}

	get state() {
		const state = {
			corners: [],
			edges: [],
		};

		this._state.cornerPositions.forEach((cp, index) => {
			const mappedColors = this._mapCornerColors(
				cornerColors[cp - 1],
				this._state.cornerOrientations[index],
				index
			);
			state.corners.push({
				position: cornerLocations[index].map((f) => faces[f]),
				colors: mappedColors.map((c) => colors[c]),
			});
		});
		this._state.edgePositions.forEach((ep, index) => {
			const mappedColors = this._mapEdgeColors(edgeColors[ep - 1], this._state.edgeOrientations[index]);
			state.edges.push({
				position: edgeLocations[index].map((f) => faces[f]),
				colors: mappedColors.map((c) => colors[c]),
			});
		});
		return state;
	}

	get stateString() {
		const cornerFaceIndices = [
			[29, 15, 26],
			[9, 8, 20],
			[6, 38, 18],
			[44, 27, 24],
			[17, 35, 51],
			[2, 11, 45],
			[36, 0, 47],
			[33, 42, 53],
		];

		const edgeFaceIndices = [
			[25, 28],
			[23, 12],
			[19, 7],
			[21, 41],
			[32, 16],
			[5, 10],
			[3, 37],
			[30, 43],
			[52, 34],
			[48, 14],
			[46, 1],
			[50, 39],
		];

		const colorFaceMapping = {
			blue: 'B',
			yellow: 'D',
			orange: 'L',
			white: 'U',
			red: 'R',
			green: 'F',
		};

		const state = this.state;
		const faces = [];

		state.corners.forEach((corner, cornerIndex) => {
			corner.position.forEach((face, faceIndex) => {
				faces[cornerFaceIndices[cornerIndex][faceIndex]] = colorFaceMapping[corner.colors[faceIndex]];
			});
		});

		state.edges.forEach((edge, edgeIndex) => {
			edge.position.forEach((face, faceIndex) => {
				faces[edgeFaceIndices[edgeIndex][faceIndex]] = colorFaceMapping[edge.colors[faceIndex]];
			});
		});

		faces[4] = 'U';
		faces[13] = 'R';
		faces[22] = 'F';
		faces[31] = 'D';
		faces[40] = 'L';
		faces[49] = 'B';

		return faces.join('');
	}

	/**
	 * Every Giiker packet carries the cube's complete state, not just the turn that caused
	 * it. That state used to be stored and thrown away, leaving the app to track the cube
	 * from the move stream alone — so a single dropped packet put the two permanently out
	 * of step, with nothing to correct it. Publishing the state alongside the move is what
	 * makes a Giiker self-healing, the way cstimer has always treated it.
	 *
	 * Both travel in one event on purpose: the timer applies them in a single update, and a
	 * state that arrives before the move that produced it makes the last scramble turn look
	 * like the first turn of the solve.
	 */
	_onCharacteristicValueChanged = async (value) => {
		const {state, move} = await this._parseCubeValue(value);

		const before = this._state ? this.stateString : null;
		this._state = state;
		const after = this.stateString;

		// A packet that repeats the state already held carries no new turn: the cube re-sent
		// it. Its move field still names the last turn, and passing that on put the same turn
		// in the stream twice (smartcube-web-bluetooth only reports a move on a state change).
		this.emit('move', {move: before === after ? '' : move, facelets: after});
	};

	/**
	 * Make the cube treat its current position as solved (command 0xA1 on the control
	 * characteristic, as smartcube-web-bluetooth sends for REQUEST_RESET).
	 */
	async resetState() {
		await this._adapter.writeCharacteristic(
			this._device,
			SYSTEM_SERVICE_UUID,
			SYSTEM_WRITE_UUID,
			new Uint8Array([0xa1]).buffer
		);
	}

	probablyEncrypted(data) {
		return data[18] === 0xa7;
	}

	decryptState(data) {
		const offset1 = this.getNibble(data, 38);
		const offset2 = this.getNibble(data, 39);
		const output = new Uint8Array(MESSAGE_LENGTH);
		for (let i = 0; i < MESSAGE_LENGTH; i++) {
			output[i] = data[i] + lookup[offset1 + i] + lookup[offset2 + i];
		}
		return output;
	}

	getNibble = (val, i) => {
		if (i % 2 === 1) {
			return val[(i / 2) | 0] % 16;
		}
		return 0 | (val[(i / 2) | 0] / 16);
	};

	_parseCubeValue = async (value) => {
		// The view's own window: a DataView can sit at an offset inside a larger buffer.
		const utin = new Uint8Array(value.buffer, value.byteOffset || 0, value.byteLength ?? value.length);

		// Decrypted exactly once. The move decoder below used to run the "encrypted?" test
		// again on the already decrypted bytes, and one packet in 256 decrypts to 0xA7 at
		// byte 18, which decrypted it a second time into a wrong move.
		const decrypted = this.probablyEncrypted(utin) ? this.decryptState(utin) : utin;
		value = decrypted;

		const state = {
			cornerPositions: [],
			cornerOrientations: [],
			edgePositions: [],
			edgeOrientations: [],
		};

		for (let i = 0; i < MESSAGE_LENGTH; i++) {
			const move = value[i];
			const highNibble = move >> 4;
			const lowNibble = move & 0b1111;
			if (i < 4) {
				state.cornerPositions.push(highNibble, lowNibble);
			} else if (i < 8) {
				state.cornerOrientations.push(highNibble, lowNibble);
			} else if (i < 14) {
				state.edgePositions.push(highNibble, lowNibble);
			} else if (i < 16) {
				state.edgeOrientations.push(!!(move & 0b10000000));
				state.edgeOrientations.push(!!(move & 0b01000000));
				state.edgeOrientations.push(!!(move & 0b00100000));
				state.edgeOrientations.push(!!(move & 0b00010000));
				if (i === 14) {
					state.edgeOrientations.push(!!(move & 0b00001000));
					state.edgeOrientations.push(!!(move & 0b00000100));
					state.edgeOrientations.push(!!(move & 0b00000010));
					state.edgeOrientations.push(!!(move & 0b00000001));
				}
			}
		}

		const val = decrypted;

		const giikerState = [];
		for (let i = 0; i < MESSAGE_LENGTH; i++) {
			giikerState.push(Math.floor(val[i] / 16));
			giikerState.push(val[i] % 16);
		}

		const move = this.giikerMoveToAlgMove(giikerState[32], giikerState[33]);

		return {state, move};
	};

	/**
	 * cstimer `giikercube.js` move decoding — 1:1 port.
	 *
	 * The previous version collapsed the amount to a sign, so a half turn came through as a
	 * quarter turn: amount 2 read as "B" instead of "B2", and amount 9 as "B'" instead of
	 * "B2". Every double turn on a Giiker was therefore recorded as half of itself, which
	 * put the tracker one turn away from the cube for the rest of the solve.
	 */
	giikerMoveToAlgMove = (face, amount) => {
		const family = 'BDLURF'.charAt(face - 1);
		if (!family) {
			return '';
		}
		const suffix = " 2'".charAt((amount - 1) % 7);
		return (family + suffix).trim();
	};

	_mapCornerColors(colors, orientation, position) {
		const actualColors = [];

		if (orientation !== 3) {
			if (position === 0 || position === 2 || position === 5 || position === 7) {
				orientation = 3 - orientation;
			}
		}

		switch (orientation) {
			case 1:
				actualColors[0] = colors[1];
				actualColors[1] = colors[2];
				actualColors[2] = colors[0];
				break;
			case 2:
				actualColors[0] = colors[2];
				actualColors[1] = colors[0];
				actualColors[2] = colors[1];
				break;
			case 3:
				actualColors[0] = colors[0];
				actualColors[1] = colors[1];
				actualColors[2] = colors[2];
				break;
		}

		return actualColors;
	}

	_mapEdgeColors(colors, orientation) {
		const actualColors = [...colors];
		if (orientation) {
			actualColors.reverse();
		}
		return actualColors;
	}
}
