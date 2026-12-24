import { isLocalAddress, isLocalRoute, localOnly } from '../phone/signal';

describe('isLocalAddress', () => {
	it.each(['10.0.0.7', '172.16.0.1', '172.20.10.2', '172.31.255.254', '192.168.1.107', '169.254.3.4', 'fd7a:115c:a1e0::1', 'FC00::1', 'fe80::1', '3f2a9c1e-77aa-4c55-9d2b-0a1b2c3d4e5f.local'])('takes %s', (a) => {
		expect(isLocalAddress(a)).toBe(true);
	});

	it.each([
		'8.8.8.8', '172.15.0.1', '172.32.0.1', '192.169.1.1', '100.64.0.1', '100.102.3.4', '127.0.0.1', '0.0.0.0',
		'2001:db8::1', '::ffff:8.8.8.8', '::ffff:192.168.0.21', '::1', 'fec0::1', 'ff02::1',
		'10.example.com', '10.0.0', '10.0.0.0.1', '10.0.0.256', '010.0.0.1', '10.0.0.1 ', '192.168.0.21:80', 'fd00::zz', 'fd00', 'fd00:', '[fd00::1]', 'fd00::1]/@x',
		'example.com', 'a.b.local', 'x.local.example.com', '.local', 'local', '',
	])('refuses %s', (a) => {
		expect(isLocalAddress(a)).toBe(false);
	});
});

describe('localOnly', () => {
	it('keeps local candidates and drops the rest, address line included', () => {
		const sdp = ['v=0', 'c=IN IP6 2001:db8::1', 'a=candidate:1 1 udp 1 2001:db8::1 5 typ host', 'a=candidate:2 1 udp 1 192.168.1.7 5 typ host', 'a=ice-ufrag:x', ''].join('\r\n');
		expect(localOnly(sdp)).toEqual({ sdp: ['v=0', 'c=IN IP4 0.0.0.0', 'a=candidate:2 1 udp 1 192.168.1.7 5 typ host', 'a=ice-ufrag:x', ''].join('\r\n'), candidates: 1 });
		expect(localOnly('').candidates).toBe(0);
	});
});

describe('isLocalRoute', () => {
	const route = (remote: any, local: any) =>
		isLocalRoute({
			getStats: async () =>
				new Map<string, any>([
					['T', { id: 'T', type: 'transport', selectedCandidatePairId: 'P' }],
					['P', { id: 'P', type: 'candidate-pair', localCandidateId: 'L', remoteCandidateId: 'R' }],
					['L', { id: 'L', candidateType: 'host', ...local }],
					['R', { id: 'R', ...remote }],
				]),
		} as any);

	it('takes a local address and a .local name, whichever address the phone itself uses', async () => {
		expect(await route({ candidateType: 'host', address: '192.168.0.21' }, { address: '192.168.1.7' })).toBe(true);
		expect(await route({ candidateType: 'host', address: '' }, { address: '2001:db8::7' })).toBe(true);
	});

	it('judges an address that was never offered', async () => {
		expect(await route({ candidateType: 'prflx', address: '' }, { address: '192.168.1.7' })).toBe(true);
		expect(await route({ candidateType: 'prflx', address: '' }, { address: '2001:db8::7' })).toBe(false);
		expect(await route({ candidateType: 'prflx', address: '203.0.113.9' }, { address: '192.168.1.7' })).toBe(false);
	});

	it('does not refuse when the browser says nothing', async () => {
		expect(await isLocalRoute({ getStats: async () => new Map() } as any)).toBe(true);
	});
});
