-- All-Star exhibition venue is drawn once, independently of roster runoffs.
create table league_private.ssl_allstar_venues(
 season uuid primary key references league_private.ssl_season_states(id) on delete cascade,
 stadium text not null, host_team text not null, host_name text not null,
 drawn_at timestamptz not null, eligible_count integer not null check(eligible_count>0)
);
alter table league_private.ssl_allstar_venues enable row level security;
revoke all on league_private.ssl_allstar_venues from public,anon,authenticated;

create function league_private.ssl_allstar_draw_due_venues()
returns integer language plpgsql security definer set search_path='' as $$
declare w record; chosen record; added integer; total integer:=0;
begin
 for w in select s.id,s.state from league_private.ssl_season_states s
 join league_private.ssl_allstar_windows a on a.season=s.id
 where a.closes_at+interval '30 minutes'<=clock_timestamp()
 and not exists(select 1 from league_private.ssl_allstar_venues v where v.season=s.id)
 for update of s skip locked
 loop
  with drafted as (
   select p->>'team' team,trim(p->>'stage') stadium
   from jsonb_array_elements(coalesce(w.state->'picks','[]'::jsonb)) p
   where p->>'kind'='stage' and nullif(trim(p->>'stage'),'') is not null
  ), retained as (
   select e.key team,trim(v#>>'{}') stadium
   from jsonb_each(coalesce(w.state->'retainedStadiums','{}'::jsonb)) e
   cross join lateral jsonb_array_elements(case when jsonb_typeof(e.value)='array' then e.value else '[]'::jsonb end) v
   where nullif(trim(v#>>'{}'),'') is not null
   and not exists(select 1 from drafted d where d.team=e.key)
  ), assigned as (
   select distinct on (a.stadium) a.stadium,a.team,t->>'name' host_name
   from (select * from drafted union all select * from retained) a
   join lateral jsonb_array_elements(coalesce(w.state->'teams','[]'::jsonb)) t on t->>'id'=a.team
   order by a.stadium,a.team
  )
  select assigned.*,count(*) over() eligible_count into chosen from assigned order by random() limit 1;
  if found then
   insert into league_private.ssl_allstar_venues(season,stadium,host_team,host_name,drawn_at,eligible_count)
   values(w.id,chosen.stadium,chosen.team,chosen.host_name,clock_timestamp(),chosen.eligible_count)
   on conflict(season) do nothing;
   get diagnostics added=row_count;total:=total+added;
  end if;
 end loop;
 return total;
end $$;
revoke all on function league_private.ssl_allstar_draw_due_venues() from public,anon,authenticated;

-- Public read model deliberately exposes only event milestones, selected
-- players and the fixed venue; never account votes or private reports.
create function league_private.ssl_allstar_event_states()
returns jsonb language sql stable security definer set search_path='' as $$
 with source as (
 select s.id,s.number,a.opened_at,a.closes_at,v.stadium,v.host_team,v.host_name,v.drawn_at,v.eligible_count,
 (select max(r.closes_at) from league_private.ssl_allstar_runoffs r where r.season=s.id) last_runoff,
 case when a.closes_at<=now() then
 (select coalesce(jsonb_object_agg(c,coalesce((select jsonb_agg(jsonb_build_object('player',q.player,'votes',q.votes,'rank',q.rank) order by q.rank,q.player)
 from league_private.ssl_allstar_result_rows(s.id,c,now()) q where q.elected),'[]'::jsonb)),'{}'::jsonb)
 from unnest(array['supa','galaxy']) c) else '{}'::jsonb end rosters
 from league_private.ssl_season_states s
 left join league_private.ssl_allstar_windows a on a.season=s.id
 left join league_private.ssl_allstar_venues v on v.season=s.id
 where s.state->>'schedulePublished'='true'
 ), ready as (
 select *,coalesce(jsonb_array_length(rosters->'supa'),0)=9 and coalesce(jsonb_array_length(rosters->'galaxy'),0)=9
 and (last_runoff is null or last_runoff<=now()) as confirmed from source
 )
 select coalesce(jsonb_agg(jsonb_build_object('seasonId',id,'seasonNumber',number,'openedAt',opened_at,'closesAt',closes_at,
 'drawAt',closes_at+interval '30 minutes','stadium',stadium,'hostTeam',host_team,'hostName',host_name,
 'drawnAt',drawn_at,'eligibleCount',eligible_count,
 'finalizedAt',case when confirmed then greatest(closes_at,last_runoff) else null end,
 'rosters',case when confirmed then rosters else '{}'::jsonb end) order by number),'[]'::jsonb)
 from ready
$$;
revoke all on function league_private.ssl_allstar_event_states() from public,anon,authenticated;
grant execute on function league_private.ssl_allstar_event_states() to anon,authenticated;
create function public.ssl_allstar_events() returns jsonb language sql set search_path='' as $$select league_private.ssl_allstar_event_states()$$;
revoke all on function public.ssl_allstar_events() from public,anon,authenticated;
grant execute on function public.ssl_allstar_events() to anon,authenticated;
