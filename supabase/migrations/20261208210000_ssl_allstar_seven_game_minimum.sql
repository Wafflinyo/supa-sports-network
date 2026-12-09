-- Minimum seven publicly released regular-season appearances in every category.
-- Existing frozen ballots are intentionally preserved.
create or replace function league_private.ssl_allstar_rankings(s jsonb, cutoff timestamptz default null)
returns jsonb language sql stable set search_path='' as $$
 with games as (
  select g from jsonb_array_elements(coalesce(s->'games','[]')) g
  where g->>'phase'='regular' and g->>'stage'='final'
  and (g->>'week')::int between 1 and 11
  and g->>'releasedAt' is not null and (cutoff is null or (g->>'releasedAt')::timestamptz<=cutoff)
 ), reports as (
  select (p->>'player')::int player,league_private.ssl_allstar_points(p) points
  from games cross join lateral jsonb_array_elements(g->'result'->'players') p
 ), totals as (
  select player,count(*)::int gp,avg(points[1]) ogp,avg(points[2]) dgp,avg(points[3]) pgp,avg(points[4]) agp from reports group by player having count(*) >= 7
 ), roster as (
  select (r#>>'{}')::int player,t->>'id' team,t->>'name' team_name,t->>'conference' conference
  from jsonb_array_elements(coalesce(s->'teams','[]')) t
  cross join lateral jsonb_array_elements(coalesce(s->'rosters'->(t->>'id'),'[]')) r
  where t->>'conference' in ('supa','galaxy')
 ), ranks as (
  select roster.*,totals.gp,m.category,m.average,
  row_number() over(partition by conference,m.category order by m.average desc,totals.gp desc,roster.player) rank
  from roster join totals using(player)
  cross join lateral (values('agp',agp,20),('ogp',ogp,15),('dgp',dgp,15),('pgp',pgp,10)) m(category,average,cap)
 ), capped as (
  select * from ranks where rank<=case category when 'agp' then 20 when 'pgp' then 10 else 15 end
 )
 select coalesce(jsonb_agg(jsonb_build_object('player',player,'team',team,'teamName',team_name,'conference',conference,'category',category,'average',average,'gamesPlayed',gp,'rank',rank) order by conference,category,rank),'[]'::jsonb) from capped
$$;

