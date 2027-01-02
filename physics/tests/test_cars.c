// test_cars.c — several cars on one road (docs/SEVERAL-CARS.md): each drives
// bit for bit as in a kernel of its own, dry and wet; the player notices
// nothing of the others unless they may mark the road; a reset, a hit or a new
// order touches one car alone.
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

#define SAMPLES 1985u // about 2.5 m apart, and no multiple of 16: the rows a car keeps go over the line
#define HALF 7.0f
#define LONG 1200.0f
#define WIDE 200.0f
#define ALL                                                                                                            \
	( SIM_FEATURE_SURFACE | SIM_FEATURE_CONTROLS | SIM_FEATURE_CAR2 | SIM_FEATURE_TYRE2 | SIM_FEATURE_ROADSTATE |      \
	  SIM_FEATURE_TYRELIFE | SIM_FEATURE_WATER )
#define CARS 22u
#define TICKS 6000u // 15 s, some 500 m
#define MARKS ( TICKS / 400u )

typedef struct Input
{
	int16_t steer;
	uint16_t throttle, brake, flags;
} Input;

static Input g_in[CARS][TICKS];
static uint64_t g_alone[CARS][MARKS];

static void put16( uint8_t* p, int v )
{
	int16_t s = (int16_t)v;
	memcpy( p, &s, 2 );
}

static void put32( uint8_t* p, uint32_t v )
{
	memcpy( p, &v, 4 );
}

// Asphalt 7 m to each side, gravel beside it; marbles and dust on the road.
static int32_t load( uint32_t features )
{
	const uint32_t nx = 360, nz = 90, body = 8 + 32 + SAMPLES * 24 + nx * nz;
	size_t n = 0;
	uint8_t* v1 = make_test_track_ex( &n, LONG, WIDE, SAMPLES, 2.0f * HALF, 60.0f );
	uint8_t* b = (uint8_t*)calloc( 1, n + 12 + body );
	memcpy( b, v1, n );
	b[4] = 3;
	put32( b + n + 4, 0x31465253u );
	put32( b + n + 8, body );
	uint8_t* p = b + n + 12;
	put16( p, 2 );
	put16( p + 2, 1 );
	put32( p + 4, features );
	put16( p + 8, 250 );
	put16( p + 10, 300 );
	p[12] = 148;
	p[13] = 60;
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
		p[14] = SURFACE_MAT_GRAVEL;
		put16( p + 16, -700 );
		p[18] = SURFACE_MAT_ASPHALT;
		put16( p + 20, -1500 );
		p[22] = SURFACE_MAT_GRAVEL;
	}
	memset( p, SURFACE_MAT_GRASS, nx * nz );
	int32_t rc = sim_load_track( (sim_ptr_t)b, (uint32_t)( n + 12 + body ) );
	free( v1 );
	free( b );
	return rc;
}

static float angle_of( const SimStateV1* s )
{
	return atan2f( s->pos[2] / WIDE, s->pos[0] / LONG );
}

// Which way the circuit goes round: +1 or -1, from the spawn heading.
static float way( void )
{
	sim_reset();
	const SimStateV1* s = sim_state();
	float fx = 2.0f * ( s->quat[0] * s->quat[2] + s->quat[3] * s->quat[1] );
	float fz = 1.0f - 2.0f * ( s->quat[0] * s->quat[0] + s->quat[1] * s->quat[1] );
	float a = angle_of( s );
	return -LONG * sinf( a ) * fx + WIDE * cosf( a ) * fz > 0.0f ? 1.0f : -1.0f;
}

// Its place on the grid, 20 to 75 m before the line, left and right in turns.
static void place( uint32_t car )
{
	static float round;
	if ( round == 0.0f )
	{
		round = way();
	}
	float a = 1.5708f - round * ( 0.017f + 0.002f * (float)car ), side = ( car & 1u ) ? 3.0f : -3.0f;
	float tx = -LONG * sinf( a ) * round, tz = WIDE * cosf( a ) * round, l = sqrtf( tx * tx + tz * tz );
	tx /= l;
	tz /= l;
	sim_set_grid_pose( LONG * cosf( a ) + side * tz, 0.9f, WIDE * sinf( a ) - side * tx, atan2f( tx, tz ) );
	sim_set_compound( car % 3u );
}

// Somebody at the wheel: follows the road, each with an own line, pace and bad habits.
static Input drive( uint32_t car, uint32_t t )
{
	static float round;
	const SimStateV1* s = sim_state();
	float fx = 2.0f * ( s->quat[0] * s->quat[2] + s->quat[3] * s->quat[1] );
	float fz = 1.0f - 2.0f * ( s->quat[0] * s->quat[0] + s->quat[1] * s->quat[1] );
	float a = angle_of( s );
	if ( t == 0u )
	{
		round = -LONG * sinf( a ) * fx + WIDE * cosf( a ) * fz > 0.0f ? 1.0f : -1.0f;
	}
	float r = sqrtf( LONG * LONG * sinf( a ) * sinf( a ) + WIDE * WIDE * cosf( a ) * cosf( a ) );
	float b = a + round * ( 12.0f + 0.5f * s->speed ) / r;
	float off = 1.0f + ( 4.0f * sinf( 0.002f * (float)t + (float)car ) ) / WIDE;
	float dx = LONG * cosf( b ) * off - s->pos[0], dz = WIDE * sinf( b ) * off - s->pos[2];
	float turn = atan2f( fz * dx - fx * dz, fx * dx + fz * dz ); // + = left
	float pace = 30.0f + 1.5f * (float)( car % 9u ), want = 0.25f * ( pace - s->speed );
	Input in = { 0 };
	in.steer = (int16_t)( 32767.0f * fmaxf( -1.0f, fminf( 1.0f, 2.5f * turn ) ) );
	in.throttle = (uint16_t)( 65535.0f * fmaxf( 0.0f, fminf( 1.0f, want ) ) );
	if ( ( t + 311u * car ) % 2900u < 260u )
	{
		in.throttle = 0u;
		in.brake = (uint16_t)( 20000u + 1900u * car );
	}
	in.flags = ( ( t / 700u + car ) % 3u == 0u ? SIM_FLAG_BOOST : 0u ) | ( t % 1700u == 40u * car ? SIM_FLAG_SHIFT_DOWN : 0u ) |
			   ( t % 2500u == 17u * car ? SIM_FLAG_SHIFT_UP : 0u );
	return in;
}

static uint64_t car_hash( void )
{
	return ( (uint64_t)sim_car_hash_hi() << 32 ) | sim_car_hash_lo();
}

static uint64_t state_hash( void )
{
	return ( (uint64_t)sim_state_hash_hi() << 32 ) | sim_state_hash_lo();
}

static uint32_t step( const Input* in )
{
	return sim_step( in->steer, in->throttle, in->brake, in->flags );
}

// Two walls across the way of some, boards and loose boxes along it.
static uint32_t colliders( void )
{
	SimWorldCollider c[64];
	memset( c, 0, sizeof( c ) );
	for ( uint32_t i = 0; i < 64u; ++i )
	{
		float a = 0.1f * (float)i, off = 1.0f + ( ( i % 5u ) * 2.0f - 4.0f ) / WIDE;
		c[i].id = 100u + i;
		c[i].kind = i % 3u == 0u ? SIM_COLLIDER_MOVABLE : ( i % 3u == 1u ? SIM_COLLIDER_FOAM_BOARD : SIM_COLLIDER_TIRE_STACK );
		c[i].material = i % 3u == 2u ? SIM_MAT_RUBBER : SIM_MAT_FOAM;
		c[i].half[0] = c[i].half[1] = c[i].half[2] = 0.4f;
		c[i].mass = 40.0f;
		c[i].pos[0] = LONG * cosf( a ) * off;
		c[i].pos[1] = 0.45f;
		c[i].pos[2] = WIDE * sinf( a ) * off;
	}
	return (uint32_t)sim_register_colliders( (sim_ptr_t)c, 64u );
}

static void session( uint32_t features, int rain )
{
	CHECK( load( features ) == 0, "loads" );
	SimWeatherPoint p[3] = { { 0, 60, 100, 40, 90, 170 }, { 5, 120, 100, 40, 90, 170 }, { 10, 0, 20, 90, 90, 200 } };
	CHECK( !rain || sim_set_weather( (sim_ptr_t)p, 3u ) == 1, "rain" );
	CHECK( colliders() == 64u, "objects" );
}

// Everybody alone first, which also records the inputs.
static void alone( uint32_t features, int rain )
{
	uint32_t hits = 0u, round_line = 0u;
	for ( uint32_t car = 0; car < CARS; ++car )
	{
		session( features, rain );
		place( car );
		int before = 0;
		for ( uint32_t t = 0; t < TICKS; ++t )
		{
			g_in[car][t] = drive( car, t );
			step( &g_in[car][t] );
			hits += sim_impact_count() > 0u;
			before |= t == 0u && sim_state()->lap_progress > 0.5f;
			if ( t % 400u == 399u )
			{
				g_alone[car][t / 400u] = car_hash();
			}
		}
		round_line += before && sim_state()->lap_progress < 0.5f;
	}
	printf( "   alone: %u cars, %u ticks with a hit, %u over the line\n", CARS, hits, round_line );
	CHECK( hits > 20u, "somebody hits something" );
	CHECK( round_line > 15u, "most go over the line, where the numbers of the rows start again" );
}

// The same inputs with all on the road. `turn`: who drives in which car.
static void together( uint32_t features, int rain, uint32_t turn )
{
	session( features, rain );
	CHECK( sim_cars_create( CARS ) == (int32_t)CARS && sim_cars() == CARS, "cars" );
	uint32_t who[CARS] = { 0 };
	for ( uint32_t i = 1; i < CARS; ++i )
	{
		who[i] = 1u + ( i * turn ) % ( CARS - 1u );
		CHECK( sim_select_car( i ) == 1, "select" );
		place( who[i] );
	}
	// The player stands aside: where it has driven the others would meet its rubber.
	sim_select_car( 0u );
	sim_set_grid_pose( LONG * 0.9f, 0.9f, 0.0f, 0.0f );
	uint32_t wrong = 0u;
	Input batch[CARS];
	const Input parked = { 0, 0u, 65535u, 0u };
	for ( uint32_t t = 0; t < TICKS; ++t )
	{
		for ( uint32_t i = 1; i < CARS; ++i )
		{
			batch[i - 1u] = g_in[who[i]][t];
		}
		sim_cars_step( (sim_ptr_t)batch, CARS - 1u );
		step( &parked );
		for ( uint32_t i = 1; t % 400u == 399u && i < CARS; ++i )
		{
			sim_select_car( i );
			wrong += car_hash() != g_alone[who[i]][t / 400u];
		}
		sim_select_car( 0u );
	}
	CHECK( wrong == 0u, "%u of %u hashes differ from the car alone", wrong, MARKS * ( CARS - 1u ) );
}

// The player with and without the others, who may mark the road or not.
static uint64_t player( uint32_t others, uint32_t marks, int rain )
{
	session( ALL, rain );
	if ( others > 0u )
	{
		sim_cars_create( others + 1u );
		for ( uint32_t i = 1; i <= others; ++i )
		{
			sim_select_car( i );
			place( i );
		}
		sim_select_car( 0u );
		sim_cars_mark_road( marks );
	}
	place( 0u );
	for ( uint32_t t = 0; t < TICKS; ++t )
	{
		Input batch[CARS];
		for ( uint32_t i = 1; i <= others; ++i )
		{
			batch[i - 1u] = g_in[i][t];
		}
		sim_cars_step( (sim_ptr_t)batch, others );
		step( &g_in[0][t] );
	}
	return state_hash();
}

// Four cars, the player last because its reset lays the road again.
static void back( int grid )
{
	for ( uint32_t i = 4u; i-- > 0u; )
	{
		sim_select_car( i );
		if ( grid )
		{
			place( i );
		}
		else
		{
			sim_reset();
		}
	}
}

static void ride( uint64_t first[4], uint64_t last[4] )
{
	for ( uint32_t t = 0; t < 2000u; ++t )
	{
		Input batch[3] = { g_in[1][t], g_in[2][t], g_in[3][t] };
		sim_cars_step( (sim_ptr_t)batch, 3u );
		step( &g_in[0][t] );
		for ( uint32_t i = 4u; ( t == 0u || t == 1999u ) && i-- > 0u; )
		{
			sim_select_car( i );
			( t == 0u ? first : last )[i] = i == 0u ? state_hash() : car_hash();
		}
	}
}

static void again( void )
{
	printf( "5. after a reset every car drives as after a load\n" );
	for ( int rain = 0; rain < 2; ++rain )
	{
		for ( int grid = 0; grid < 2; ++grid )
		{
			uint64_t a[2][4], b[2][4];
			session( ALL, rain );
			CHECK( sim_cars_create( 4u ) == 4, "four cars" );
			back( grid );
			ride( a[0], a[1] );
			back( grid );
			ride( b[0], b[1] );
			for ( uint32_t i = 0; i < 4u; ++i )
			{
				CHECK( a[0][i] == b[0][i] && a[1][i] == b[1][i], "car %u, %s, %s: %s tick", i, rain ? "rain" : "dry",
					   grid ? "put on the grid" : "reset", a[0][i] != b[0][i] ? "from the first" : "by the last" );
			}
		}
	}
}

static void one_at_a_time( void )
{
	printf( "4. a reset, a hit and a pit stop touch one car alone\n" );
	session( ALL, 0 );
	CHECK( sim_cars_create( 4u ) == 4, "four cars" );
	for ( uint32_t i = 1; i < 4u; ++i )
	{
		sim_select_car( i );
		place( i );
	}
	sim_select_car( 0u );
	sim_set_grid_pose( LONG * 0.9f, 0.9f, 0.0f, 0.0f );
	const Input parked = { 0, 0u, 65535u, 0u };
	for ( uint32_t t = 0; t < 4000u; ++t )
	{
		Input batch[3] = { g_in[1][t], g_in[2][t], g_in[3][t] };
		if ( t == 1000u )
		{
			sim_select_car( 1u );
			sim_reset();
			sim_select_car( 3u );
			sim_apply_car_contact( sim_state()->pos[0], sim_state()->pos[1], sim_state()->pos[2], 1.0f, 0.0f, 0.0f, 12.0f, 9000.0f, 2u );
			sim_select_car( 0u );
		}
		if ( t == 2000u )
		{
			sim_select_car( 3u );
			sim_pit_repair();
			sim_select_car( 0u );
		}
		sim_cars_step( (sim_ptr_t)batch, 3u );
		step( &parked );
	}
	sim_select_car( 2u );
	CHECK( car_hash() == g_alone[2][9], "car 2 has not noticed" );
	sim_select_car( 1u );
	CHECK( sim_state()->tick == 3000u && car_hash() != g_alone[1][9], "car 1 started again" );
	sim_select_car( 3u );
	CHECK( sim_state()->tick == 4000u && car_hash() != g_alone[3][9], "car 3 was hit" );
	CHECK( sim_set_weather( 0, 0u ) == 0, "only the player's car sets the weather" );

	CHECK( sim_select_car( 4u ) == 0 && sim_state()->tick == 4000u, "no such car, and the choice stays" );
	CHECK( sim_cars_step( 0, 1u ) == SIM_STATUS_ERROR && sim_car_status( 4u ) == SIM_STATUS_ERROR, "refused" );
	Input many[8] = { { 0 } };
	CHECK( sim_cars_step( (sim_ptr_t)many, 4u ) == SIM_STATUS_ERROR, "more than there are" );
	CHECK( sim_cars_create( 0u ) < 0 && sim_cars_create( SIM_MAX_CARS + 1u ) < 0 && sim_cars() == 4u, "numbers it does not take" );
	CHECK( sim_cars_create( SIM_MAX_CARS ) == (int32_t)SIM_MAX_CARS, "the full field" );
	CHECK( colliders() == 64u, "objects for a field that stands already" );
	sim_select_car( 5u );
	CHECK( load( ALL ) == 0 && sim_cars() == 1u && sim_state()->tick == 0u, "a new circuit has one car" );
	CHECK( sim_cars_create( 3u ) == 3 && sim_load_track( 0, 0u ) != 0 && sim_cars() == 1u && sim_cars_create( 2u ) < 0, "no circuit, no cars" );
}

int main( void )
{
	static const struct
	{
		const char* name;
		uint32_t features;
		int rain;
	} kinds[3] = { { "dry, every feature", ALL, 0 }, { "a shower", ALL, 1 }, { "the older car", SIM_FEATURE_SURFACE, 0 } };
	for ( int i = 2; i >= 0; --i )
	{
		printf( "%d. %s: among 21 as alone\n", 3 - i, kinds[i].name );
		alone( kinds[i].features, kinds[i].rain );
		together( kinds[i].features, kinds[i].rain, 5u );
		if ( kinds[i].features == ALL )
		{
			uint64_t h = player( 0u, 0u, kinds[i].rain );
			CHECK( player( 21u, 0u, kinds[i].rain ) == h, "the player notices nothing" );
			uint64_t marked = player( 21u, 1u, kinds[i].rain );
			CHECK( marked != h, "unless the others may mark the road" );
			CHECK( player( 21u, 1u, kinds[i].rain ) == marked, "and then the same each time" );
		}
	}
	together( ALL, 0, 1u ); // in the order of their numbers
	one_at_a_time();
	again();
	printf( "%d checks, %d failed\n", g_checks, g_fail );
	return g_fail != 0;
}
