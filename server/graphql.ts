import {
	DateResolver,
	TimeResolver,
	DurationResolver,
	UtcOffsetResolver,
	LocalDateResolver,
	LocalTimeResolver,
	LocalEndTimeResolver,
	EmailAddressResolver,
	NegativeFloatResolver,
	NegativeIntResolver,
	NonEmptyStringResolver,
	NonNegativeFloatResolver,
	NonNegativeIntResolver,
	NonPositiveFloatResolver,
	NonPositiveIntResolver,
	PositiveFloatResolver,
	PositiveIntResolver,
	PostalCodeResolver,
	UnsignedFloatResolver,
	UnsignedIntResolver,
	URLResolver,
	BigIntResolver,
	LongResolver,
	SafeIntResolver,
	UUIDResolver,
	GUIDResolver,
	HexColorCodeResolver,
	HSLResolver,
	HSLAResolver,
	IPv4Resolver,
	IPv6Resolver,
	ISBNResolver,
	JWTResolver,
	LatitudeResolver,
	LongitudeResolver,
	MACResolver,
	PortResolver,
	RGBResolver,
	RGBAResolver,
	USCurrencyResolver,
	CurrencyResolver,
	JSONResolver,
	JSONObjectResolver,
	ObjectIDResolver,
	ByteResolver,
	VoidResolver,
} from 'graphql-scalars';
import {GraphQLISODateTime} from 'type-graphql';

export const baseScalars = `
	scalar Date
	scalar Time
	scalar DateTime
	scalar Duration
	scalar UtcOffset
	scalar LocalDate
	scalar LocalTime
	scalar LocalEndTime
	scalar EmailAddress
	scalar NegativeFloat
	scalar NegativeInt
	scalar NonEmptyString
	scalar NonNegativeFloat
	scalar NonNegativeInt
	scalar NonPositiveFloat
	scalar NonPositiveInt
	scalar PositiveFloat
	scalar PositiveInt
	scalar PostalCode
	scalar UnsignedFloat
	scalar UnsignedInt
	scalar URL
	scalar ObjectID
	scalar BigInt
	scalar Long
	scalar SafeInt
	scalar UUID
	scalar GUID
	scalar HexColorCode
	scalar HSL
	scalar HSLA
	scalar IPv4
	scalar IPv6
	scalar ISBN
	scalar JWT
	scalar Latitude
	scalar Longitude
	scalar MAC
	scalar Port
	scalar RGB
	scalar RGBA
	scalar USCurrency
	scalar Currency
	scalar JSON
	scalar JSONObject
	scalar Byte
	scalar Void
	
	scalar Upload

	type File {
		filename: String!
		mimetype: String!
		encoding: String!
	}
`;

export const baseResolvers = {
	ObjectID: ObjectIDResolver,

	Date: DateResolver,
	Time: TimeResolver,
	// type-graphql's scalar, the one every Date field is declared with. graphql-scalars' DateTime
	// is stricter (it refuses a plain day such as "2026-12-23").
	DateTime: GraphQLISODateTime,
	Duration: DurationResolver,
	UtcOffset: UtcOffsetResolver,
	LocalDate: LocalDateResolver,
	LocalTime: LocalTimeResolver,
	LocalEndTime: LocalEndTimeResolver,

	NonPositiveInt: NonPositiveIntResolver,
	PositiveInt: PositiveIntResolver,
	NonNegativeInt: NonNegativeIntResolver,
	NegativeInt: NegativeIntResolver,
	NonPositiveFloat: NonPositiveFloatResolver,
	PositiveFloat: PositiveFloatResolver,
	NonNegativeFloat: NonNegativeFloatResolver,
	NegativeFloat: NegativeFloatResolver,
	UnsignedFloat: UnsignedFloatResolver,
	UnsignedInt: UnsignedIntResolver,
	BigInt: BigIntResolver,
	Long: LongResolver,
	SafeInt: SafeIntResolver,

	EmailAddress: EmailAddressResolver,
	URL: URLResolver,
	PostalCode: PostalCodeResolver,
	NonEmptyString: NonEmptyStringResolver,

	UUID: UUIDResolver,
	GUID: GUIDResolver,

	HexColorCode: HexColorCodeResolver,
	HSL: HSLResolver,
	HSLA: HSLAResolver,
	RGB: RGBResolver,
	RGBA: RGBAResolver,

	IPv4: IPv4Resolver,
	IPv6: IPv6Resolver,
	MAC: MACResolver,
	Port: PortResolver,

	ISBN: ISBNResolver,

	JWT: JWTResolver,

	Latitude: LatitudeResolver,
	Longitude: LongitudeResolver,

	USCurrency: USCurrencyResolver,
	Currency: CurrencyResolver,
	JSON: JSONResolver,
	JSONObject: JSONObjectResolver,
	Byte: ByteResolver,
	Void: VoidResolver,
};
