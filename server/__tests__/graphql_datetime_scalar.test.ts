import 'reflect-metadata';
import {mergeSchemas} from '@graphql-tools/schema';
import {GraphQLScalarType} from 'graphql';
import {buildSchema, Query, Resolver} from 'type-graphql';
import {baseResolvers, baseScalars} from '../graphql';

@Resolver()
class ClockResolver {
	@Query(() => Date)
	now() {
		return new Date(0);
	}
}

// Merged as in server/app.ts: both sides define DateTime, and which one wins has changed
// between @graphql-tools/schema versions without a type or build error.
describe('the merged DateTime scalar', () => {
	it('reads a plain day and a full timestamp, and writes ISO strings', async () => {
		const merged = mergeSchemas({
			schemas: [await buildSchema({resolvers: [ClockResolver]})],
			typeDefs: baseScalars,
			resolvers: baseResolvers,
		});
		const dateTime = merged.getType('DateTime') as GraphQLScalarType;

		expect(dateTime.parseValue('2026-12-23')).toEqual(new Date('2026-12-23'));
		expect(dateTime.parseValue('2026-12-23T01:02:03.456+03:00')).toEqual(new Date('2026-12-22T22:02:03.456Z'));
		expect(dateTime.serialize(new Date(0))).toBe('1970-01-01T00:00:00.000Z');
	});
});
