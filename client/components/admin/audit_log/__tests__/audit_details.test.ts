import {flatValue, parseAuditDetails} from '../audit_details';

describe('parseAuditDetails', () => {
	it('is empty for no details or broken JSON', () => {
		expect(parseAuditDetails(null)).toEqual([]);
		expect(parseAuditDetails('{oops')).toEqual([]);
		expect(parseAuditDetails('[1,2]')).toEqual([]);
	});

	it('lists plain values in order', () => {
		expect(parseAuditDetails('{"reason":"spam","minutes":60,"forever":false}')).toEqual([
			{key: 'reason', value: 'spam'},
			{key: 'minutes', value: 60},
			{key: 'forever', value: false},
		]);
	});

	it('reads site setting changes as from and to', () => {
		expect(parseAuditDetails('{"maintenance_mode":{"from":false,"to":true}}')).toEqual([
			{key: 'maintenance_mode', from: false, to: true},
		]);
	});

	it('reads a feature access change as one row', () => {
		const json = JSON.stringify({from: {mode: 'ALL', users: []}, to: {mode: 'ALLOWLIST', users: ['a', 'b']}});
		expect(parseAuditDetails(json)).toEqual([{key: 'change', from: 'ALL', to: 'ALLOWLIST (2)'}]);
	});
});

describe('flatValue', () => {
	it('shortens arrays and objects', () => {
		expect(flatValue([1, 2, 3])).toBe('3');
		expect(flatValue({a: 1})).toBe('{"a":1}');
		expect(flatValue(undefined)).toBeNull();
	});
});
