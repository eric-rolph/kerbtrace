// water.c — water on the road and the weather that brings it (package 8 and
// the first half of 9; docs/DRIVING-NEXT.md §9 and §10), behind
// SIM_FEATURE_WATER.
//
// One number per place: the mean depth of the water in mm, counted from the
// bottom of the surface's texture, on the same grid as roadstate.c (a row per
// centreline sample, 40 columns). Grip, drag, steering feel, tyre cooling,
// picture, spray, sound and display all read it; nothing else says how wet the
// road is.
//
// The weather is a list of points the host gives before the start
// (sim_set_weather). Without one the module is off: nothing is swept, nothing
// enters the hash, and the circuit drives bit for bit as without the feature.
// Ranked laps never have one.
//
// Rain fills each cell toward the depth its slope lets run off, hollows hold
// more; when the rain ends the film drains to what the texture holds, and that
// dries by wind and a warm road, faster where tyres pass. The same laws in
// both directions, so a road gets wet and dries without any other rule.
//
// No random numbers, no clock but the tick. sqrtf is the only root, so native
// and wasm builds agree.

#include "gen3.h"

#include <stdlib.h>
#include <string.h>

#define W_COLUMNS ROADSTATE_COLUMNS
#define W_BEYOND 3.0f // as roadstate.c

// Depth of a film that runs off as fast as it rains:
//   mm = 0.01485 texture^0.11 path^0.43 (mm/h)^0.59 / slope^0.42
// [S: Gallaway and others, FHWA-RD-79-30, 1979, the usual metric form], with a
// texture of 0.7 mm [E]. The formula takes the texture off again; here it
// stays in, because the water between the stones wets a tyre too. Exponents
// are rounded to sixteenths and thirty-seconds: 7/16 and 19/32.
#define W_GALLAWAY 0.01428f
#define W_SLOPE_MIN 0.012f // what laying and wear leave even where the drawing is level [E]
#define W_PATH_MAX 60.0f
#define W_HELD 0.25f  // mm the texture holds when everything has run off [E]
#define W_DRAIN 45.0f // e-length of running off (s) [E]
// Hollows of the living road, against its mean over 15 m by 3 m.
#define W_POCKET_MIN 1.5f  // mm below that mean: less is the texture of the laying [E]
#define W_POCKET_MAX 5.0f  // mm
#define W_POCKET_RAIN 6.0f // mm/h from which a hollow gets its fill
#define W_GATHER 3.0f	   // it fills from around: so much faster than by its own rain

// Drying in mm/h: a damp road under a breeze of 3 m/s at 30 degrees of road
// loses 0.9, so the 0.25 mm of the texture last a quarter of an hour where
// nobody drives [E: the usual ten to thirty minutes of a circuit].
#define W_DRY 0.35f
#define W_DRY_WIND 0.05f
#define W_DRY_WARM 0.05f // per degree of road above 15, at most +100 %

// A tyre throws this share of the water under it away as it passes, more of
// what stands on the stones (from 0.5 mm the whole of it) than of what sits
// between them; three tenths land in the next column outward, the rest is
// spray [C: with the cars of a race wandering over a line of a metre and a
// half, it dries in three to five laps].
#define W_THROW 0.05f
#define W_THROW_FREE 0.07f
#define W_BESIDE 0.3f

// Road temperature: air plus what the sun adds, with a lag of ten minutes [E].
#define W_ROAD_LAG 600.0f

// --- Tyres on water -----------------------------------------------------------
//
// Grip against the same tyre on a dry road by depth (mm), everything but
// floating in it. The lab's water scale 0..1 is taken as 0 to 2.5 mm [C]: the
// slick keeps 0.79, 0.70 and 0.52 at 0.2, 0.4 and 1 [lab], the rain tyre 0.73
// at 1 [lab], and with the dry grip of compounds.inc the two cross at 0.2, 0.5
// mm [lab]. The intermediate lies between them [C]: it passes the slick at
// about 0.2 mm and gives way to the rain tyre at about 1.2 mm.
#define W_STEPS 8
static const float kDepth[W_STEPS] = { 0.0f, 0.1f, 0.25f, 0.5f, 1.0f, 1.75f, 2.5f, 4.0f };
static const float kKeeps[3][W_STEPS] = {
	{ 1.0f, 0.935f, 0.86f, 0.79f, 0.70f, 0.60f, 0.52f, 0.43f },  // slick
	{ 1.0f, 0.985f, 0.965f, 0.935f, 0.865f, 0.74f, 0.63f, 0.50f }, // intermediate
	{ 1.0f, 0.975f, 0.95f, 0.92f, 0.885f, 0.81f, 0.73f, 0.62f },   // rain
};
// Floating: a tyre begins to ride up on water deeper than its tread can clear
// and is off the road 3 mm further on, by the speed against
// 6.35 sqrt(pressure in kPa) km/h [S: NASA TN D-2056, smooth tyres and water
// deeper than 2.5 mm; what a tread clears beyond that is E].
static const float kClears[3] = { 2.5f, 4.0f, 6.0f };
#define W_FLOAT_MM 3.0f
#define W_FLOAT_LEAVES 0.18f // grip of a tyre that floats [C]
#define W_SETTLE_S 0.03f	 // the contact follows the water within this time (s) [C]

typedef struct Now
{
	float rain, cloud, wind, from, air; // mm/h, 0..1, m/s, degrees, deg C
} Now;

struct Water
{
	uint32_t rows;
	uint32_t count;
	SimWeatherPoint points[SIM_MAX_WEATHER];
	uint32_t sweep;
	Now now;
	float root;	  // rain^(19/32)
	float dry;	  // mm/s
	float ground; // mm on open ground: grass, the pit lane
	float road_c;
	float line, beside;			// mean depth of the last round of the sweep: in the driest pair of wheel tracks, and 3 m and more beside the driven line
	float sum_line, sum_beside; // of this round
	uint32_t n_line, n_beside;
	WaterTyres tyres; // of the first car; the others have theirs in RoadCar
	float* film;  // mm, the state
	float* slope; // mm at 1 mm/h
	float* pocket;
};

static float sClamp( float x, float lo, float hi )
{
	return x < lo ? lo : ( x > hi ? hi : x );
}

static float sRamp( float lo, float hi, float x )
{
	float a = sClamp( ( x - lo ) / ( hi - lo ), 0.0f, 1.0f );
	return a * a * ( 3.0f - 2.0f * a );
}

static float sAbs( float x )
{
	return x < 0.0f ? -x : x;
}

// x^(7/16) and x^(19/32).
static float sPow7( float x )
{
	float h = sqrtf( x ), q = sqrtf( h ), e = sqrtf( q ), s = sqrtf( e );
	return q * e * s;
}

static float sPow19( float x )
{
	float h = sqrtf( x ), s = sqrtf( sqrtf( sqrtf( h ) ) );
	return h * s * sqrtf( s );
}

static float sLateral( float half, uint32_t column )
{
	return ( (float)column + 0.5f ) * ( 2.0f * ( half + W_BEYOND ) / (float)W_COLUMNS ) - half - W_BEYOND;
}

static float sColumn( float half, float lateral )
{
	float c = ( lateral + half + W_BEYOND ) * ( (float)W_COLUMNS / ( 2.0f * ( half + W_BEYOND ) ) ) - 0.5f;
	return sClamp( c, 0.0f, (float)( W_COLUMNS - 1u ) );
}

// The tyres of the car this struct belongs to, and a row as it meets it.
static WaterTyres* sTyres( const Road* r )
{
	return r->car != NULL ? &r->car->wet : &r->water->tyres;
}

static const float* sRow( const Road* r, uint32_t row )
{
	int32_t slot = road_car_holds( r, row );
	return slot >= 0 ? r->car->film[slot] : r->water->film + (size_t)row * W_COLUMNS;
}

int water_on( const Road* r )
{
	return r->water != NULL && r->water->count > 0u;
}

// The mean over 2 * `reach` + 1 cells of a closed (rows) or open (columns)
// line of `n` cells `stride` apart.
static void sBlur( const float* in, float* out, uint32_t n, uint32_t stride, int32_t reach, int closed )
{
	for ( int32_t i = 0; i < (int32_t)n; ++i )
	{
		float sum = 0.0f;
		for ( int32_t k = -reach; k <= reach; ++k )
		{
			int32_t j = i + k;
			j = closed ? ( j + (int32_t)n ) % (int32_t)n : ( j < 0 ? 0 : ( j >= (int32_t)n ? (int32_t)n - 1 : j ) );
			sum += in[(uint32_t)j * stride];
		}
		out[(uint32_t)i * stride] = sum / (float)( 2 * reach + 1 );
	}
}

int32_t water_load( Road* r )
{
	r->water = NULL;
	if ( ( r->features & SIM_FEATURE_WATER ) == 0u )
	{
		return 0;
	}
	const uint32_t needs = SIM_FEATURE_SURFACE | SIM_FEATURE_TYRE2 | SIM_FEATURE_ROADSTATE;
	if ( ( r->features & needs ) != needs )
	{
		return SIM_ERR_BAD_FEATURES;
	}
	struct Water* w = (struct Water*)calloc( 1, sizeof( struct Water ) );
	size_t cells = (size_t)r->count * W_COLUMNS;
	float* fields = (float*)calloc( 5u * cells, sizeof( float ) );
	if ( w == NULL || fields == NULL )
	{
		free( w );
		free( fields );
		return SIM_ERR_ALLOC;
	}
	w->rows = r->count;
	w->film = fields;
	w->slope = fields + cells;
	w->pocket = fields + 2u * cells;
	float *h = fields + 3u * cells, *mean = fields + 4u * cells;
	r->water = w;

	float total = 0.0f;
	for ( uint32_t i = 0; i < r->count; ++i )
	{
		const RoadSample* a = &r->samples[i];
		const RoadSample* b = &r->samples[i + 1u == r->count ? 0u : i + 1u];
		float half = 0.5f * a->width;
		// The ground rises by `bank` per metre to the left and by `grade`
		// forward; the crown falls off to both sides of the middle.
		float bank = b3Cross( a->up, a->tangent ).y, grade = a->tangent.y;
		float crown = 2.0f * ROAD_CROWN_M / ( half * half );
		float top = sClamp( bank / crown, -half, half ); // where the road is highest across
		for ( uint32_t k = 0; k < W_COLUMNS; ++k )
		{
			float l = sLateral( half, k ), at = sClamp( l, -half, half );
			float cross = sAbs( bank - crown * at );
			float s = sqrtf( cross * cross + grade * grade );
			float path = 1.0f + sAbs( l - top );
			path = cross * W_PATH_MAX > path * s ? path * s / cross : W_PATH_MAX;
			path = s > W_SLOPE_MIN ? path : ( path > 1.5f * half ? 1.5f * half : path );
			w->slope[(size_t)i * W_COLUMNS + k] = W_GALLAWAY * sPow7( path ) / sPow7( s > W_SLOPE_MIN ? s : W_SLOPE_MIN );
			if ( r->relief != NULL )
			{
				float ds, dl;
				relief_at( r->relief, total, l, &h[(size_t)i * W_COLUMNS + k], &ds, &dl );
			}
		}
		total += b3Distance( a->pos, b->pos );
	}
	if ( r->relief != NULL )
	{
		// A hollow is what lies below the mean around it.
		for ( uint32_t k = 0; k < W_COLUMNS; ++k )
		{
			sBlur( h + k, w->pocket + k, r->count, W_COLUMNS, 3, 1 );
		}
		for ( uint32_t i = 0; i < r->count; ++i )
		{
			sBlur( w->pocket + (size_t)i * W_COLUMNS, mean + (size_t)i * W_COLUMNS, W_COLUMNS, 1u, 3, 0 );
		}
		for ( size_t i = 0; i < cells; ++i )
		{
			w->pocket[i] = sClamp( 1000.0f * ( mean[i] - h[i] ) - W_POCKET_MIN, 0.0f, W_POCKET_MAX );
		}
	}
	water_reset( r );
	return 0;
}

void water_free( Road* r )
{
	if ( r->water != NULL )
	{
		free( r->water->film );
		free( r->water );
	}
	r->water = NULL;
}

// The weather `tick` ticks after the start, in the kernel's own arithmetic.
static void sWeather( const Road* r, struct Water* w, uint32_t tick )
{
	uint32_t second = tick / SIM_TICK_RATE;
	uint32_t i = 0;
	while ( i + 1u < w->count && second >= w->points[i + 1u].second )
	{
		++i;
	}
	const SimWeatherPoint* a = &w->points[i];
	const SimWeatherPoint* b = &w->points[i + 1u < w->count ? i + 1u : i];
	float u = 0.0f;
	if ( b->second > a->second )
	{
		u = ( (float)( second < a->second ? 0u : second - a->second ) + (float)( tick % SIM_TICK_RATE ) * SIM_DT ) /
			(float)( b->second - a->second );
	}
	int32_t turn = (int32_t)b->wind_from - (int32_t)a->wind_from; // the short way round
	turn = turn > 180 ? turn - 360 : ( turn < -180 ? turn + 360 : turn );
	Now* n = &w->now;
	n->rain = 0.1f * ( (float)a->rain + u * ( (float)b->rain - (float)a->rain ) );
	n->cloud = 0.01f * ( (float)a->cloud + u * ( (float)b->cloud - (float)a->cloud ) );
	n->wind = 0.1f * ( (float)a->wind + u * ( (float)b->wind - (float)a->wind ) );
	float from = (float)a->wind_from + u * (float)turn;
	n->from = from < 0.0f ? from + 360.0f : ( from >= 360.0f ? from - 360.0f : from );
	n->air = 0.1f * ( (float)a->air + u * ( (float)b->air - (float)a->air ) );
	w->root = n->rain > 0.0f ? sPow19( n->rain ) : 0.0f;
	float warm = sClamp( W_DRY_WARM * ( w->road_c - 15.0f ), -0.5f, 1.0f );
	w->dry = ( W_DRY + W_DRY_WIND * n->wind ) * ( 1.0f + warm ) * ( 1.0f / 3600.0f );
	(void)r;
}

// What the road would warm to: the sun of the file's day, less under cloud and
// next to nothing on a wet road.
static float sRoadWarm( const Road* r, const struct Water* w )
{
	float sun = surface_session( r, 1u ) - surface_session( r, 0u );
	return w->now.air + sun * ( 1.0f - 0.8f * w->now.cloud ) * ( 1.0f - 0.85f * sClamp( w->ground * 4.0f, 0.0f, 1.0f ) );
}

// Depth this cell goes to in this rain.
static float sFull( const struct Water* w, size_t i )
{
	float film = w->slope[i] * w->root;
	film = film > W_HELD ? film : W_HELD;
	return film + w->pocket[i] * sClamp( w->now.rain * ( 1.0f / W_POCKET_RAIN ), 0.0f, 1.0f );
}

static void sMeans( struct Water* w )
{
	w->line = w->n_line > 0u ? w->sum_line / (float)w->n_line : 0.0f;
	w->beside = w->n_beside > 0u ? w->sum_beside / (float)w->n_beside : 0.0f;
	w->sum_line = w->sum_beside = 0.0f;
	w->n_line = w->n_beside = 0u;
}

static void sCount( const Road* r, struct Water* w, uint32_t row )
{
	float half = 0.5f * r->samples[row].width;
	const float* film = w->film + (size_t)row * W_COLUMNS;
	// The line is where the cars have made it, not where the drawing has it:
	// the driest pair of wheel tracks across this row.
	uint32_t apart = (uint32_t)( 0.8f * (float)W_COLUMNS / ( 2.0f * ( half + W_BEYOND ) ) + 0.5f );
	float least = 1.0e9f;
	for ( uint32_t k = apart; k + apart < W_COLUMNS; ++k )
	{
		float pair = 0.5f * ( film[k - apart] + film[k + apart] );
		least = pair < least && sAbs( sLateral( half, k ) ) < half - 1.0f ? pair : least;
	}
	if ( least < 1.0e8f )
	{
		w->sum_line += least;
		w->n_line++;
	}
	for ( uint32_t k = 0; k < W_COLUMNS; ++k )
	{
		float l = sLateral( half, k ), off = sAbs( l - r->line[row] );
		if ( off > 3.0f && sAbs( l ) < half )
		{
			w->sum_beside += film[k];
			w->n_beside++;
		}
	}
}

// The road as the first point of the weather has long made it: rain at the
// start means a wet road, none a dry one.
void water_reset( Road* r )
{
	struct Water* w = r->water;
	if ( w == NULL )
	{
		return;
	}
	w->sweep = 0u;
	memset( w->tyres.depth, 0, sizeof( w->tyres.depth ) );
	w->ground = 0.0f;
	w->line = w->beside = 0.0f;
	size_t cells = (size_t)w->rows * W_COLUMNS;
	if ( w->count == 0u )
	{
		memset( w->film, 0, cells * sizeof( float ) );
		return;
	}
	sWeather( r, w, 0u );
	int wet = w->now.rain > 0.0f;
	w->ground = wet ? 1.0f : 0.0f;
	w->road_c = sRoadWarm( r, w );
	sWeather( r, w, 0u );
	for ( size_t i = 0; i < cells; ++i )
	{
		w->film[i] = wet ? sFull( w, i ) : 0.0f;
	}
	sMeans( w );
	for ( uint32_t i = 0; i < w->rows; i += 4u )
	{
		sCount( r, w, i );
	}
	sMeans( w );
}

int32_t water_weather( Road* r, const SimWeatherPoint* points, uint32_t count )
{
	struct Water* w = r->water;
	if ( w == NULL || count > SIM_MAX_WEATHER )
	{
		return 0;
	}
	for ( uint32_t i = 0; i < count; ++i )
	{
		const SimWeatherPoint* p = &points[i];
		if ( ( i == 0u ? p->second != 0u : p->second <= points[i - 1u].second ) || p->rain > 1000u || p->cloud > 100u ||
			 p->wind > 300u || p->wind_from >= 360u || p->air < -200 || p->air > 500 )
		{
			return 0;
		}
	}
	memcpy( w->points, points, count * sizeof( SimWeatherPoint ) );
	w->count = count;
	return 1;
}

// Rain on a row of `film`, or its drying, since the last time round.
static void sRain( const struct Water* w, uint32_t row, float* film, float rain )
{
	float dt = (float)w->rows * SIM_DT;
	float drain = sClamp( dt * ( 1.0f / W_DRAIN ), 0.0f, 1.0f );
	const float *slope = w->slope + (size_t)row * W_COLUMNS, *pocket = w->pocket + (size_t)row * W_COLUMNS;
	// As sFull, with what is the same for the whole row taken out.
	const float root = w->root, wet = sClamp( w->now.rain * ( 1.0f / W_POCKET_RAIN ), 0.0f, 1.0f ), falls = rain * dt,
				dries = w->dry * dt;
	for ( uint32_t k = 0; k < W_COLUMNS; ++k )
	{
		float d = film[k];
		if ( rain <= 0.0f && d <= 0.0f )
		{
			continue;
		}
		float full = slope[k] * root;
		full = ( full > W_HELD ? full : W_HELD ) + pocket[k] * wet;
		if ( d < full )
		{
			if ( rain > 0.0f )
			{
				d += falls * ( 1.0f + W_GATHER * pocket[k] );
				d = d > full ? full : d;
			}
			else
			{
				d -= dries;
			}
		}
		else
		{
			// Running off. A hollow keeps its water and only dries.
			float keep = rain > 0.0f ? full : W_HELD + pocket[k];
			d -= d > keep ? ( d - keep ) * drain : 0.0f;
			d -= rain > 0.0f ? 0.0f : dries;
		}
		film[k] = d < 0.002f ? 0.0f : d;
	}
}

// One row per tick, the weather ten times a second.
void water_step( Road* r, uint32_t tick )
{
	struct Water* w = r->water;
	if ( w == NULL || w->count == 0u )
	{
		return;
	}
	float rain = w->now.rain * ( 1.0f / 3600.0f ); // mm/s
	if ( tick % 40u == 0u )
	{
		sWeather( r, w, tick );
		rain = w->now.rain * ( 1.0f / 3600.0f );
		const float dt = 40.0f * SIM_DT;
		w->road_c += ( sRoadWarm( r, w ) - w->road_c ) * ( dt / W_ROAD_LAG );
		// Open ground: a millimetre at most, the rest sinks in.
		w->ground = sClamp( w->ground + ( rain > 0.0f ? rain : -w->dry ) * dt, 0.0f, 1.0f );
	}
	uint32_t row = w->sweep;
	sRain( w, row, w->film + (size_t)row * W_COLUMNS, rain );
	uint32_t slot = road_car_slot( r, row );
	for ( RoadCar* c = r->cars; c != NULL; c = c->next )
	{
		if ( c->row[slot] == row + 1u )
		{
			sRain( w, row, c->film[slot], rain );
		}
	}
	if ( ( row & 3u ) == 0u )
	{
		sCount( r, w, row ); // a place every ten metres says enough of a lap
	}
	w->sweep = row + 1u;
	if ( w->sweep >= w->rows )
	{
		w->sweep = 0u;
		sMeans( w );
	}
}

// Depth at a place on the road, between four cells; beyond the grid the open
// ground's.
static float sDepth( const Road* r, const RoadQuery* q, uint32_t i, uint32_t next, float u )
{
	const struct Water* w = r->water;
	if ( q->kind != ROAD_KIND_ASPHALT )
	{
		return w->ground;
	}
	float c = sColumn( q->half_width, q->lateral );
	uint32_t k = (uint32_t)c, k1 = k + 1u < W_COLUMNS ? k + 1u : k;
	float t = c - (float)k;
	u = sClamp( u, 0.0f, 1.0f );
	const float *a = sRow( r, i ), *b = sRow( r, next );
	return ( 1.0f - u ) * ( a[k] + t * ( a[k1] - a[k] ) ) + u * ( b[k] + t * ( b[k1] - b[k] ) );
}

void water_fit( const Road* r, int wheel, uint32_t compound, float pressure_bar, float tread )
{
	WaterTyres* t = sTyres( r );
	t->fit_kind[wheel] = compound == SIM_COMPOUND_RAIN ? 2u : ( compound == SIM_COMPOUND_INTERMEDIATE ? 1u : 0u );
	t->fit_speed[wheel] = 6.35f * ( 1.0f / 3.6f ) * sqrtf( pressure_bar > 0.2f ? 100.0f * pressure_bar : 20.0f );
	t->fit_tread[wheel] = sClamp( tread, 0.0f, 1.0f );
}

float water_keeps( uint32_t kind, float mm, float speed, float float_speed, float tread )
{
	const float* y = kKeeps[kind];
	float keeps = y[W_STEPS - 1];
	for ( int i = 1; i < W_STEPS; ++i )
	{
		if ( mm < kDepth[i] )
		{
			keeps = y[i - 1] + ( y[i] - y[i - 1] ) * ( mm - kDepth[i - 1] ) / ( kDepth[i] - kDepth[i - 1] );
			break;
		}
	}
	// A worn rain tyre has less groove to carry the water off: with half its
	// tread gone it clears half as much beyond the slick's.
	if ( kind > 0u )
	{
		keeps = tread * keeps + ( 1.0f - tread ) * ( keeps < 1.0f ? keeps * keeps : keeps );
	}
	float clears = kClears[0] + ( kClears[kind] - kClears[0] ) * tread;
	float up = sRamp( clears, clears + W_FLOAT_MM, mm ) * sRamp( 0.5f * float_speed, 1.3f * float_speed, speed );
	return keeps + up * ( W_FLOAT_LEAVES - keeps );
}

float water_contact( const Road* r, const RoadQuery* q, int wheel, uint32_t i, uint32_t next, float u, float speed,
					 float* wet )
{
	float d = sDepth( r, q, i, next, u );
	WaterTyres* t = sTyres( r );
	float* under = &t->depth[wheel];
	*under += ( d - *under ) * ( SIM_DT / W_SETTLE_S );
	*wet = water_wet( *under );
	return 1.0f - water_keeps( t->fit_kind[wheel], *under, speed, t->fit_speed[wheel], t->fit_tread[wheel] );
}

// The pit lane is open asphalt without a line.
float water_open( const Road* r, int wheel, float speed, float* wet )
{
	WaterTyres* t = sTyres( r );
	t->depth[wheel] += ( r->water->ground - t->depth[wheel] ) * ( SIM_DT / W_SETTLE_S );
	*wet = water_wet( t->depth[wheel] );
	return 1.0f - water_keeps( t->fit_kind[wheel], t->depth[wheel], speed, t->fit_speed[wheel], t->fit_tread[wheel] );
}

// Share of a contact that is wet: whole from the film the texture holds.
float water_wet( float mm )
{
	return sRamp( 0.0f, W_HELD, mm );
}

float water_under( const Road* r, int wheel )
{
	return water_on( r ) ? sTyres( r )->depth[wheel] : 0.0f;
}

float water_air( const Road* r )
{
	return r->water->now.air;
}

float water_road( const Road* r )
{
	return r->water->road_c;
}

static void sThrow( float* row, uint32_t k, float share, int out )
{
	float gone = row[k] * ( W_THROW + W_THROW_FREE * sClamp( 2.0f * row[k], 0.0f, 1.0f ) ) * share;
	row[k] -= gone;
	int32_t next = (int32_t)k + out;
	if ( next >= 0 && next < (int32_t)W_COLUMNS )
	{
		row[next] += W_BESIDE * gone;
	}
}

// Tyres over a part of a row, `passes` of them, at `lateral` m.
void water_pass( const Road* r, uint32_t row, float half, float lateral, float passes )
{
	struct Water* w = r->water;
	if ( w == NULL || w->count == 0u || row >= w->rows )
	{
		return;
	}
	float c = sColumn( half, lateral );
	uint32_t k = (uint32_t)c;
	float t = c - (float)k;
	int32_t slot = road_car_take( r, row );
	float* film = slot >= 0 ? r->car->film[slot] : w->film + (size_t)row * W_COLUMNS;
	// Away from the line; on it to both sides by the half the tyre runs in.
	int out = lateral < r->line[row] ? -1 : 1;
	sThrow( film, k, passes * ( 1.0f - t ), out );
	if ( t > 0.0f )
	{
		sThrow( film, k + 1u, passes * t, out );
	}
}

const float* water_cells( const Road* r, uint32_t* rows )
{
	*rows = water_on( r ) ? r->water->rows : 0u;
	return r->water != NULL ? r->water->film : NULL;
}

float water_now( const Road* r, uint32_t which )
{
	if ( !water_on( r ) )
	{
		return 0.0f;
	}
	const struct Water* w = r->water;
	switch ( which )
	{
		case SIM_WEATHER_RAIN:
			return w->now.rain;
		case SIM_WEATHER_CLOUD:
			return w->now.cloud;
		case SIM_WEATHER_WIND:
			return w->now.wind;
		case SIM_WEATHER_WIND_FROM:
			return w->now.from;
		case SIM_WEATHER_AIR:
			return w->now.air;
		case SIM_WEATHER_ROAD:
			return w->road_c;
		case SIM_WEATHER_OPEN:
			return w->ground;
		case SIM_WEATHER_LINE:
			return w->line;
		case SIM_WEATHER_BESIDE:
			return w->beside;
		default:
			return 0.0f;
	}
}

uint64_t water_tyre_hash( uint64_t h, const Road* r )
{
	return water_on( r ) ? gen3_fnv( h, sTyres( r )->depth, sizeof( r->water->tyres.depth ) ) : h;
}

uint64_t water_hash( uint64_t h, const Road* r )
{
	if ( !water_on( r ) )
	{
		return h;
	}
	const struct Water* w = r->water;
	const float slow[2] = { w->ground, w->road_c };
	h = gen3_fnv( h, w->points, w->count * sizeof( SimWeatherPoint ) );
	h = gen3_fnv( h, slow, sizeof( slow ) );
	h = water_tyre_hash( h, r );
	const unsigned char* p = (const unsigned char*)w->film;
	for ( size_t i = 0; i < (size_t)w->rows * W_COLUMNS / 2u; ++i )
	{
		uint64_t word;
		memcpy( &word, p + 8u * i, 8 );
		h ^= word;
		h *= 0x00000100000001b3ull;
	}
	return h;
}
