import type { IDataObject } from 'n8n-workflow';

import {
	parseColumnHeadings,
	shapeRestSavedSearchRows,
	uniqueKeys,
} from '../nodes/NetSuite/GenericFunctions';

/** A row as REST web services returns it: keys sorted alphabetically, each with its column position. */
const restRow = (overrides: IDataObject = {}): IDataObject => ({
	links: [],
	'CUSTRECORD_CELIGO_SHPF_SIIM_NSID.custrecord_celigo_shpf_siim_variantid[7]': '46768163979308',
	'displayname[1]': '263397-0570-36',
	'formulacurrency[3]': 219.99,
	'formulatext[4]': 'Child',
	'formulatext[6]': 'FXR',
	'internalid[0]': { links: [], id: '296376', refName: '296376' },
	'isinactive[5]': false,
	'pricing.currency[2]': { links: [], id: '1', refName: 'CAN' },
	...overrides,
});

const HEADINGS = [
	'Internal ID',
	'Display Name',
	'Currency',
	'Retail Price',
	'Parent/Child/NonMatrix',
	'Inactive',
	'Vendor',
	'VariantID',
];

describe('shapeRestSavedSearchRows with field IDs', () => {
	it('puts the values in column order and keys them by field ID', () => {
		const [row] = shapeRestSavedSearchRows([restRow()], { keys: 'fieldIds' });

		expect(Object.keys(row)).toEqual([
			'internalid',
			'displayname',
			'pricing.currency',
			'formulacurrency',
			'formulatext',
			'isinactive',
			'formulatext (2)',
			'CUSTRECORD_CELIGO_SHPF_SIIM_NSID.custrecord_celigo_shpf_siim_variantid',
		]);
		expect(Object.values(row)).toEqual([
			'296376',
			'263397-0570-36',
			'CAN',
			219.99,
			'Child',
			false,
			'FXR',
			'46768163979308',
		]);
	});

	it('keeps keys without a column position as NetSuite returns them, without links', () => {
		const rows = shapeRestSavedSearchRows(
			[
				{
					links: [],
					internalid: '21',
					subsidiary: { links: [], id: '1', refName: 'Parent Company' },
				},
			],
			{ keys: 'fieldIds' },
		);

		expect(rows).toEqual([{ internalid: '21', subsidiary: 'Parent Company' }]);
	});
});

describe('shapeRestSavedSearchRows with entered headings', () => {
	it('keys the values by the entered headings, in column order', () => {
		const [row] = shapeRestSavedSearchRows([restRow()], {
			keys: 'enteredHeadings',
			headings: HEADINGS,
		});

		expect(row).toEqual({
			'Internal ID': '296376',
			'Display Name': '263397-0570-36',
			Currency: 'CAN',
			'Retail Price': 219.99,
			'Parent/Child/NonMatrix': 'Child',
			Inactive: false,
			Vendor: 'FXR',
			VariantID: '46768163979308',
		});
		expect(Object.keys(row)).toEqual(HEADINGS);
	});

	it('numbers a heading that occurs again', () => {
		const headings = [...HEADINGS];
		headings[6] = 'Parent/Child/NonMatrix';

		const [row] = shapeRestSavedSearchRows([restRow()], { keys: 'enteredHeadings', headings });

		expect(row['Parent/Child/NonMatrix']).toBe('Child');
		expect(row['Parent/Child/NonMatrix (2)']).toBe('FXR');
	});

	it('stops when the number of headings does not match the number of columns', () => {
		const tooFew = () =>
			shapeRestSavedSearchRows([restRow()], {
				keys: 'enteredHeadings',
				headings: HEADINGS.slice(0, 7),
			});
		const tooMany = () =>
			shapeRestSavedSearchRows([restRow()], {
				keys: 'enteredHeadings',
				headings: [...HEADINGS, 'Extra'],
			});

		expect(tooFew).toThrow('The saved search has 8 columns, but Column Headings has 7 headings.');
		expect(tooMany).toThrow('The saved search has 8 columns, but Column Headings has 9 headings.');
	});

	it('stops when NetSuite returns no column positions', () => {
		const run = () =>
			shapeRestSavedSearchRows([{ internalid: '21' }], {
				keys: 'enteredHeadings',
				headings: ['Internal ID'],
			});

		expect(run).toThrow(/did not return the column positions/);
	});
});

describe('shapeRestSavedSearchRows values', () => {
	it('returns list values as display text, internal ID, or both', () => {
		const shape = (listValues: 'text' | 'id' | 'both') =>
			shapeRestSavedSearchRows([restRow()], {
				keys: 'enteredHeadings',
				headings: HEADINGS,
				listValues,
			})[0].Currency;

		expect(shape('text')).toBe('CAN');
		expect(shape('id')).toBe('1');
		expect(shape('both')).toEqual({ value: '1', text: 'CAN' });
	});

	it('gives every row the same keys, with null for a value that a row does not have', () => {
		const second = restRow();
		delete second['formulatext[6]'];

		const rows = shapeRestSavedSearchRows([restRow(), second], {
			keys: 'enteredHeadings',
			headings: HEADINGS,
		});

		expect(Object.keys(rows[1])).toEqual(HEADINGS);
		expect(rows[1].Vendor).toBeNull();
	});

	it('returns no rows for an empty result', () => {
		expect(shapeRestSavedSearchRows([], { keys: 'enteredHeadings', headings: HEADINGS })).toEqual(
			[],
		);
	});
});

describe('column heading helpers', () => {
	it('reads one heading on each line, trims it, and skips blank lines', () => {
		expect(parseColumnHeadings('Internal ID\r\n  Display Name  \n\nName\n')).toEqual([
			'Internal ID',
			'Display Name',
			'Name',
		]);
		expect(parseColumnHeadings('   ')).toEqual([]);
	});

	it('numbers names that occur again, in order', () => {
		expect(uniqueKeys(['a', 'b', 'a', 'a', 'a (2)'])).toEqual([
			'a',
			'b',
			'a (2)',
			'a (3)',
			'a (2) (2)',
		]);
	});
});
