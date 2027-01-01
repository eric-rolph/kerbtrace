// test_water.c — water on the road, the weather and the rain tyres
// (docs/DRIVING-NEXT.md §9 and §10, packages 8 and 9), on a level road of
// 14 m with a crown, through the kernel's public calls; section 1 holds the
// grip law alone.
#include "gen3.h"
#include "make_test_track.h"
#include "sim/sim.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int g_fail, g_checks;
#define CHECK( cond, ... )                                                                                             \
	do                                                                                                                 \
	{                                                                                                                  \
		g_checks++;                                                                                                    \
		if ( !( cond ) )                                                                                               \
		{                                                                                                              \
			g_fail++;                                                                                                  \
			printf( "FAIL " __VA_ARGS__ );                                                                             \
			printf( "\n" );                                                                                            \
		}                                                                                                              \
	} while ( 0 )

#define SAMPLES 1984u // about 2.5 m apart
#define HALF 7.0f
#define MAP ( SIM_FEATURE_SURFACE | SIM_FEATURE_CONTROLS | SIM_FEATURE_CAR2 | SIM_FEATURE_TYRE2 )
#define DRY ( MAP | SIM_FEATURE_ROADSTATE | SIM_FEATURE_TYRELIFE )
#define WATER ( DRY | SIM_FEATURE_WATER )

static void put16( uint8_t* p, int v )
{
	int16_t s = (int16_t)v;
	memcpy( p, &s, 2 );
}

static void put32( uint8_t* p, uint32_t v )
{
	memcpy( p, &v, 4 );
}

// The body of an SRF1 chunk: 7 m of asphalt each side, then `beside`.
static uint8_t* body_of( uint32_t features, int rubber, int dust, uint8_t beside, uint32_t* len )
{
	const uint32_t nx = 360, nz = 90;
	uint8_t* b = (uint8_t*)calloc( 1, 8 + 32 + (size_t)SAMPLES * 24 + nx * nz );
	uint8_t* p = b;
	put16( p, 2 );
	put16( p + 2, 1 );
	put32( p + 4, features );
	put16( p + 8, 250 );
	put16( p + 10, 300 );
	p[12] = (uint8_t)rubber;
	p[13] = (uint8_t)dust;
	put32( p + 16, SAMPLES );
	float x0 = -1440.0f, z0 = -360.0f;
	memcpy( p + 24, &x0, 4 );
	memcpy( p + 28, &z0, 4 );
	put16( p + 32, (int)nx );
	put16( p + 34, (int)nz );
	put16( p + 36, 800 );
	p += 40;
	for ( uint32_t i = 0; i < SAMPLES; ++i, p += 24 )
	{
		p[0] = 3;
		put16( p + 2, 1500 );
		put16( p + 4, 700 );
		put16( p + 6, 700 );
		put16( p + 12, 700 );
		p[14] = beside;
		put16( p + 16, -700 );
		p[18] = SURFACE_MAT_ASPHALT;
		put16( p + 20, -1500 );
		p[22] = beside;
	}
	memset( p, beside, nx * nz );
	*len = (uint32_t)( p - b ) + nx * nz;
	return b;
}

static int32_t load( uint32_t features, int rubber, int dust, uint8_t beside )
{
	size_t n = 0;
	uint32_t body_len = 0;
	uint8_t* v1 = make_test_track_ex( &n, 1200.0f, 200.0f, SAMPLES, 2.0f * HALF, 60.0f );
	uint8_t* body = body_of( features, rubber, dust, beside, &body_len );
	uint8_t* b = (uint8_t*)malloc( n + 12 + body_len );
	memcpy( b, v1, n );
	b[4] = 3;
	put32( b + n, 0 );
	put32( b + n + 4, 0x31465253u );
	put32( b + n + 8, body_len );
	memcpy( b + n + 12, body, body_len );
	int32_t rc = sim_load_track( (sim_ptr_t)b, (uint32_t)( n + 12 + body_len ) );
	free( v1 );
	free( body );
	free( b );
	return rc;
}

static int32_t weather( const SimWeatherPoint* p, uint32_t n )
{
	return sim_set_weather( (sim_ptr_t)p, n );
}

static void run( float seconds )
{
	for ( int t = 0; t < (int)( 400.0f * seconds ); ++t )
	{
		sim_step( 0, 0u, 65535u, 0u );
	}
}

static uint64_t state_hash( void )
{
	return ( (uint64_t)sim_state_hash_hi() << 32 ) | sim_state_hash_lo();
}

static float line( void )
{
	return sim_weather( SIM_WEATHER_LINE );
}

static float beside( void )
{
	return sim_weather( SIM_WEATHER_BESIDE );
}

// Grip on `mm` of water against the slick of the same circuit on a dry road.
static float grip( uint32_t kind, float mm, float kmh )
{
	static const float dry[3] = { 1.0f, 0.90f, 0.86f };
	float at = 6.35f / 3.6f * sqrtf( 155.0f );
	return dry[kind] * water_keeps( kind, mm, kmh / 3.6f, at, 1.0f );
}

static float crossing( uint32_t a, uint32_t b )
{
	float mm = 0.0f;
	while ( mm < 4.0f && grip( a, mm, 120.0f ) >= grip( b, mm, 120.0f ) )
	{
		mm += 0.01f;
	}
	return mm;
}

static void law( void )
{
	printf( "1. grip against depth (slick, intermediate, rain at 120 km/h)\n" );
	for ( float mm = 0.0f; mm <= 4.0f; mm += 0.5f )
	{
		printf( "   %.1f mm: %.2f %.2f %.2f\n", mm, grip( 0u, mm, 120.0f ), grip( 1u, mm, 120.0f ), grip( 2u, mm, 120.0f ) );
	}
	CHECK( grip( 0u, 0.0f, 250.0f ) == 1.0f, "a dry road takes nothing" );
	float damp = grip( 0u, 0.5f, 120.0f ), standing = grip( 0u, 2.5f, 120.0f ), rain = grip( 2u, 2.5f, 120.0f ) / 0.86f;
	CHECK( damp >= 0.75f && damp <= 0.80f, "slick on a damp film: %.3f", damp );
	CHECK( standing >= 0.45f && standing <= 0.55f, "slick in standing water: %.3f", standing );
	CHECK( rain >= 0.70f && rain <= 0.76f, "rain tyre in full water keeps %.3f of its dry grip", rain );
	float si = crossing( 0u, 1u ), sr = crossing( 0u, 2u ), ir = crossing( 1u, 2u );
	printf( "   slick gives way to the intermediate at %.2f mm, to the rain tyre at %.2f; intermediate to rain at %.2f\n", si, sr, ir );
	CHECK( si > 0.1f && si < 0.35f && sr > 0.4f && sr < 0.6f && ir > 0.9f && ir < 1.5f, "the crossovers lie in order" );
	CHECK( grip( 0u, 6.0f, 250.0f ) < 0.25f && grip( 2u, 6.0f, 250.0f ) > 2.0f * grip( 0u, 6.0f, 250.0f ) &&
			   grip( 0u, 6.0f, 30.0f ) > grip( 0u, 6.0f, 250.0f ) + 0.1f,
		   "deep water floats a smooth tyre at speed, not a slow one and not a rain tyre" );
	for ( uint32_t k = 0; k < 3u; ++k )
	{
		for ( float mm = 0.0f; mm < 8.0f; mm += 0.02f )
		{
			float step = grip( k, mm, 200.0f ) - grip( k, mm + 0.02f, 200.0f );
			CHECK( step > -1.0e-6f && step < 0.02f, "kind %u at %.2f mm: a step of %.4f", k, mm, step );
		}
	}
}

static void off( void )
{
	printf( "2. without a weather nothing changes\n" );
	uint64_t end[2];
	for ( int k = 0; k < 2; ++k )
	{
		CHECK( load( k ? WATER : DRY, 148, 26, SURFACE_MAT_GRASS ) == 0, "loads" );
		for ( int t = 0; t < 400 * 20; ++t )
		{
			sim_step( t > 2000 && t < 3200 ? 2500 : 0, t < 6000 ? 40000u : 0u, t < 6000 ? 0u : 30000u, 0u );
		}
		end[k] = state_hash();
		CHECK( sim_water_rows() == 0u && sim_tire_water( 0u ) == 0.0f && sim_weather( SIM_WEATHER_RAIN ) == 0.0f, "nothing to read" );
	}
	CHECK( end[0] == end[1], "the same inputs, bit for bit the same car" );
	CHECK( load( MAP | SIM_FEATURE_WATER, 148, 26, SURFACE_MAT_GRASS ) == SIM_ERR_BAD_FEATURES, "the bit needs the road's grid" );
	SimWeatherPoint p[2] = { { 0, 0, 20, 30, 0, 200 }, { 60, 100, 100, 30, 0, 180 } };
	CHECK( load( DRY, 148, 26, SURFACE_MAT_GRASS ) == 0 && weather( p, 2u ) == 0, "a track without the bit has no weather" );
	CHECK( load( WATER, 148, 26, SURFACE_MAT_GRASS ) == 0 && weather( p, 2u ) == 1, "one with it has" );
	SimWeatherPoint bad = p[1];
	CHECK( weather( &bad, 1u ) == 0, "the first point is the start" );
	p[1].second = 0;
	CHECK( weather( p, 2u ) == 0, "time goes forward" );
	p[1].second = 60;
	sim_step( 0, 0u, 0u, 0u );
	CHECK( weather( p, 2u ) == 0, "and nobody changes it under way" );
}

static void shower( void )
{
	printf( "3. a shower: the road fills, runs off and dries\n" );
	// Ten minutes: dry, rain of 15 mm/h from the second to the sixth, then wind and sun.
	SimWeatherPoint p[4] = { { 0, 0, 20, 30, 0, 200 }, { 120, 150, 100, 40, 90, 170 }, { 300, 150, 100, 40, 90, 170 }, { 330, 0, 30, 50, 90, 190 } };
	CHECK( load( WATER, 148, 0, SURFACE_MAT_GRASS ) == 0 && weather( p, 4u ) == 1, "loads" );
	float road_c = sim_weather( SIM_WEATHER_ROAD ), last = 0.0f, most = 0.0f, grew = 0.0f;
	CHECK( line() == 0.0f, "dry at the start" );
	for ( int s = 10; s <= 300; s += 10 )
	{
		run( 10.0f );
		CHECK( line() >= last, "the film only grows while it rains" );
		grew = fmaxf( grew, line() - last );
		last = line();
		if ( s % 60 == 0 )
		{
			printf( "   %3d s: rain %4.1f mm/h, line %.2f mm, road %.1f C\n", s, sim_weather( SIM_WEATHER_RAIN ), line(), sim_weather( SIM_WEATHER_ROAD ) );
		}
	}
	most = line();
	CHECK( most > 0.4f && most < 1.5f && grew < 0.08f, "it takes minutes: %.2f mm, at most %.3f in ten seconds", most, grew );
	CHECK( sim_weather( SIM_WEATHER_ROAD ) < road_c - 1.0f, "the road cools" );
	CHECK( sim_tire_water( 0u ) > 0.3f, "the car stands in it" );
	// Cars on the line from now on, ten a lap of 80 seconds, one per 8 s.
	float after = 0.0f;
	for ( int s = 0; s < 900; s += 8 )
	{
		for ( uint32_t row = 0; row + 32u <= SAMPLES; row += 32u )
		{
			float wander = 0.2f * (float)( ( s / 8 ) % 5 - 2 );
			int cm = (int)( 100.0f * wander );
			sim_road_pass( row, 32u, cm, cm, 100u );
		}
		run( 8.0f );
		if ( s % 120 == 0 )
		{
			printf( "   %3d s: rain %4.1f mm/h, beside the line %.2f mm\n", 308 + s, sim_weather( SIM_WEATHER_RAIN ), beside() );
		}
		if ( s == 240 )
		{
			after = beside();
		}
	}
	const float* g = (const float*)sim_water_ptr();
	CHECK( sim_water_rows() == SAMPLES && g != NULL, "the grid is there for the picture" );
	// The cars ran in the middle of the road: columns 17 and 22 are their wheels'.
	float wheel = 0.0f, side = 0.0f;
	for ( uint32_t i = 0; i < SAMPLES; ++i )
	{
		wheel += g[40u * i + 21u] / (float)SAMPLES;
		side += g[40u * i + 32u] / (float)SAMPLES;
	}
	printf( "   at the end: %.3f mm where the wheels ran, %.3f beside\n", wheel, side );
	CHECK( after < 0.5f * most, "most of it has run off after four minutes: %.2f", after );
	CHECK( wheel < 0.02f && side > 2.0f * wheel + 0.01f, "the line dries first" );
	run( 1200.0f );
	CHECK( beside() < 0.01f, "and the rest in the end: %.3f", beside() );
}

static void start_wet( void )
{
	printf( "4. rain at the start: a wet road that dries\n" );
	SimWeatherPoint p[2] = { { 0, 120, 100, 30, 200, 170 }, { 60, 0, 40, 40, 200, 180 } };
	CHECK( load( WATER, 148, 0, SURFACE_MAT_GRASS ) == 0 && weather( p, 2u ) == 1, "loads" );
	float wet = line();
	CHECK( wet > 0.5f && sim_weather( SIM_WEATHER_OPEN ) == 1.0f, "wet from the first tick: %.2f mm", wet );
	run( 240.0f );
	CHECK( line() < 0.5f * wet, "and drying: %.2f", line() );
	uint64_t a = state_hash();
	sim_reset();
	CHECK( line() == wet, "a reset brings the rain back" );
	run( 240.0f );
	CHECK( state_hash() == a, "and the same road again" );
	sim_reset();
	sim_set_wetness( 1.0f );
	float full = line();
	sim_set_wetness( 0.3f );
	printf( "   sessions of one weather: wetness 1 is %.2f mm on the line, 0.3 is %.2f\n", full, line() );
	CHECK( full > 0.9f && full < 2.5f && line() < full, "sim_set_wetness is a weather that stays" );
	sim_set_wetness( 0.0f );
	CHECK( sim_water_rows() == 0u, "and 0 none at all" );
}

// A skid pad of sorts: the steady side force of a car on the line of the long
// straight is no measure, so this brakes from 150 km/h and counts metres.
static float stop( uint32_t compound, uint16_t rain, float* slip )
{
	SimWeatherPoint p = { 0, rain, 100, 30, 0, 180 };
	CHECK( load( WATER, 148, 0, SURFACE_MAT_GRASS ) == 0, "loads" );
	CHECK( weather( &p, 1u ) == 1, "weather" );
	sim_set_compound( compound );
	sim_pit_repair();
	const SimStateV1* s = sim_state();
	int t = 0;
	uint32_t gear = 0u;
	float foot = 0.3f;
	while ( s->speed < 150.0f / 3.6f && t++ < 400 * 40 )
	{
		gear = sim_rpm() > 6500.0f && gear == 0u && t % 200 == 0 ? SIM_FLAG_SHIFT_UP : 0u;
		float spin = fmaxf( s->wheels[2].slip_ratio, s->wheels[3].slip_ratio );
		foot = fmaxf( 0.1f, fminf( 1.0f, foot + ( spin > 0.06f ? -0.01f : 0.001f ) ) );
		sim_step( 0, (uint32_t)( 65535.0f * foot ), 0u, gear );
	}
	CHECK( s->speed > 41.0f, "compound %u in %u: got to %.1f m/s", compound, rain, s->speed );
	float from[3] = { s->pos[0], s->pos[1], s->pos[2] };
	// The pedal by the slip of the worst tyre, as a good foot does it.
	float pedal = 0.5f;
	*slip = 0.0f;
	for ( t = 0; s->speed > 10.0f && t < 400 * 30; ++t )
	{
		float worst = 0.0f;
		for ( int i = 0; i < 4; ++i )
		{
			worst = fminf( worst, s->wheels[i].slip_ratio );
		}
		pedal += worst < -0.07f ? -0.01f : 0.002f;
		pedal = fmaxf( 0.05f, fminf( 1.0f, pedal ) );
		sim_step( 0, 0u, (uint32_t)( 65535.0f * pedal ), 0u );
	}
	return sqrtf( ( s->pos[0] - from[0] ) * ( s->pos[0] - from[0] ) + ( s->pos[2] - from[2] ) * ( s->pos[2] - from[2] ) );
}

static void tyres( void )
{
	printf( "5. stopping from 150 km/h (m): medium, intermediate, rain tyre\n" );
	static const uint16_t rain[4] = { 0, 10, 250, 1000 };
	float m[4][3], slip;
	for ( int r = 0; r < 4; ++r )
	{
		for ( uint32_t c = 0; c < 3u; ++c )
		{
			m[r][c] = stop( c == 0u ? SIM_COMPOUND_MEDIUM : SIM_COMPOUND_INTERMEDIATE + c - 1u, rain[r], &slip );
		}
		printf( "   rain %4.1f mm/h (%.2f mm): %.0f %.0f %.0f\n", 0.1f * (float)rain[r], line(), m[r][0], m[r][1], m[r][2] );
	}
	CHECK( m[0][0] < m[0][1] && m[0][1] < m[0][2], "dry: the slick, then the intermediate" );
	CHECK( m[1][1] < m[1][0], "a film: the intermediate" );
	CHECK( m[2][1] < m[2][0] && m[2][2] < m[2][0], "rain: either before the slick" );
	CHECK( m[3][2] < m[3][1] && m[3][1] < m[3][0], "heavy rain: the rain tyre" );
	CHECK( load( DRY, 148, 0, SURFACE_MAT_GRASS ) == 0, "loads" );
	sim_step( 0, 0u, 0u, 0u );
	uint64_t before = state_hash();
	sim_set_compound( SIM_COMPOUND_RAIN );
	CHECK( state_hash() == before, "an older track has no rain tyres" );
}

int main( void )
{
	law();
	off();
	shower();
	start_wet();
	tyres();
	printf( "%d checks, %d failed\n", g_checks, g_fail );
	return g_fail != 0;
}
