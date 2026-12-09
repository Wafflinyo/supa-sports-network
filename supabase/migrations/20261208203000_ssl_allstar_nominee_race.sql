-- All-Star race, snapshot and independent per-account conference ballots.
-- Uses existing authoritative season JSON and actual public release timestamps.
create table league_private.ssl_allstar_windows (
 season uuid primary key references league_private.ssl_season_states(id) on delete cascade,
 opened_at timestamptz not null,
 closes_at timestamptz not null,
 nominees jsonb not null,
 check (closes_at = opened_at + interval '48 hours')
);
create table league_private.ssl_allstar_votes (
 season uuid not null references league_private.ssl_allstar_windows(season) on delete cascade,
 voter uuid not null references auth.users(id) on delete cascade,
 conference text not null check (conference in ('supa','galaxy')),
 choices integer[] not null default '{}',
 primary key(season,voter,conference),
 check(cardinality(choices)<=18)
);
alter table league_private.ssl_allstar_windows enable row level security;
alter table league_private.ssl_allstar_votes enable row level security;
revoke all on league_private.ssl_allstar_windows,league_private.ssl_allstar_votes from public,anon,authenticated;

-- Reproduce the official game-points.js calculation, including MVP allocation.
create function league_private.ssl_allstar_points(p jsonb)
returns numeric[] language plpgsql immutable set search_path='' as $$
declare
 s jsonb:=coalesce(p->'stats','{}'::jsonb);
 keys text[][]:=array[
 array['hits','runs','rbi','homeRuns','doubles','triples','twoHr','threeHr','grandSlams','totalBases','hitlessAtBats','batStrikeouts','stolenBases','caughtStealing','doublePlaysHitInto','triplePlaysHitInto'],
 array['putouts','assists','buddyJumpPutouts','doublePlays','triplePlays','bobbles',null,null,null,null,null,null,null,null,null,null],
 array['pitchStrikeouts','outs','strikes','pitches','earnedRuns','hitsAllowed','pitchWalks','beanBalls','zeroOutRemoval','completeGames','hrAllowed',null,null,null,null,null]];
 weights numeric[][]:=array[
 array[4,6,8,15,4,6,2,4,6,4,-2,-10,4,-4,-6,-10]::numeric[],
 array[5,4,15,8,18,-6,0,0,0,0,0,0,0,0,0,0]::numeric[],
 array[15,1,.5,.25,-3,-.25,-2,-2,-10,20,-8,0,0,0,0,0]::numeric[]];
 raw numeric[]:=array[0,0,0]::numeric[];
 w numeric[]:=array[0,0,0]::numeric[];
 exact numeric[]:=array[0,0,0]::numeric[];
 cents integer[]:=array[0,0,0];
 k text; n numeric; bonus numeric; item numeric; awards integer; eligible integer:=2;
 i integer; j integer; minval numeric; total numeric; remaining integer; chosen integer; ordering integer[];
begin
 for i in 1..3 loop
  for j in 1..16 loop
   k:=keys[i][j]; if k is null then continue; end if;
   n:=case when k='hitlessAtBats' then greatest(0,coalesce((s->>'atBats')::numeric,0)-coalesce((s->>'hits')::numeric,0)) else coalesce((s->>k)::numeric,0) end;
   raw[i]:=raw[i]+n*weights[i][j];
  end loop;
 end loop;
 bonus:=coalesce((p->>'shutoutBonus')::numeric,(s->>'shutoutBonus')::numeric,0);
 item:=coalesce((p->>'itemScore')::numeric,(s->>'itemScore')::numeric,0);
 raw[1]:=raw[1]+item;
 raw[3]:=raw[3]+bonus;
 if bonus=30 then raw[3]:=raw[3]-20*coalesce((s->>'completeGames')::numeric,0); end if;
 if coalesce((s->>'outs')::integer,0)>=9 and coalesce((s->>'earnedRuns')::integer,0) between 0 and 3 then
  raw[3]:=raw[3]+12-2*coalesce((s->>'earnedRuns')::integer,0);
 end if;
 awards:=coalesce((s->>'mvps')::integer,0);
 if awards>0 then
  if exists(select 1 from unnest(array['outs','pitches','strikes','battersFaced','inningsPitched','pitchStrikeouts','pitchWalks','beanBalls','hitsAllowed','runsAllowed','earnedRuns','completeGames','hrAllowed','inheritedRuns','pickoffs','pickoffAttempts']) as f where coalesce((s->>f)::numeric,0)>0) then eligible:=3; end if;
  for i in 1..eligible loop w[i]:=greatest(0,raw[i]); end loop;
  total:=(select sum(x) from unnest(w) x);
  if total=0 then
   minval:=(select min(raw[g]) from generate_series(1,eligible) g);
   for i in 1..eligible loop w[i]:=raw[i]-minval; end loop;
   total:=(select sum(x) from unnest(w) x);
  end if;
  if total=0 then for i in 1..eligible loop w[i]:=1; end loop; total:=eligible; end if;
  for i in 1..eligible loop
   exact[i]:=(1000*awards-eligible*awards)*w[i]/total;
   cents[i]:=floor(exact[i])::integer+awards;
  end loop;
  remaining:=1000*awards-(select sum(x) from unnest(cents) x);
  ordering:=array(select g from generate_series(1,eligible) g order by exact[g]-floor(exact[g]) desc,raw[g] desc,g);
  if remaining>0 then for j in 1..remaining loop chosen:=ordering[1+mod(j-1,eligible)]; cents[chosen]:=cents[chosen]+1; end loop; end if;
  ordering:=array(select g from generate_series(1,eligible) g order by raw[g] desc,g);
  i:=ordering[1];j:=ordering[2];
  if raw[i]>raw[j] and cents[i]<=cents[j] and cents[j]>awards then cents[i]:=cents[i]+1;cents[j]:=cents[j]-1;end if;
  for i in 1..eligible loop raw[i]:=raw[i]+cents[i]/100.0;end loop;
 end if;
 return array[round(raw[1],2),round(raw[2],2),round(raw[3],2),round(raw[1]+raw[2]+raw[3],2)];
end $$;

create function league_private.ssl_allstar_rankings(s jsonb, cutoff timestamptz default null)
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
  select player,count(*)::int gp,avg(points[1]) ogp,avg(points[2]) dgp,avg(points[3]) pgp,avg(points[4]) agp from reports group by player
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

create function league_private.ssl_allstar_open_if_ready(sid uuid,s jsonb)
returns void language plpgsql set search_path='' as $$
declare total int; released int; opened timestamptz;
begin
 if coalesce((s->>'schedulePublished')::boolean,false) is not true then return; end if;
 if exists(select 1 from league_private.ssl_allstar_windows where season=sid) then return; end if;
 select count(*),count(*) filter(where g->>'stage'='final' and g->>'releasedAt' is not null),
 max((g->>'releasedAt')::timestamptz) filter(where g->>'stage'='final')
 into total,released,opened
 from jsonb_array_elements(coalesce(s->'games','[]')) g where g->>'phase'='regular' and g->>'week'='11';
 if total>0 and total=released and opened is not null and opened<=clock_timestamp() then
  insert into league_private.ssl_allstar_windows(season,opened_at,closes_at,nominees)
  values(sid,opened,opened+interval '48 hours',league_private.ssl_allstar_rankings(s,opened))
  on conflict(season) do nothing;
 end if;
end $$;

create function league_private.ssl_allstar_state_trigger()
returns trigger language plpgsql security definer set search_path='' as $$
begin perform league_private.ssl_allstar_open_if_ready(new.id,new.state);return new;end $$;
create trigger ssl_allstar_open_after_publication after insert or update of state on league_private.ssl_season_states
for each row execute function league_private.ssl_allstar_state_trigger();

create function league_private.ssl_allstar_read(target_season uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb; win league_private.ssl_allstar_windows%rowtype; my jsonb; totals jsonb; total int; released int; now_at timestamptz:=clock_timestamp();
begin
 select state into s from league_private.ssl_season_states where id=target_season;
 if not found then return null; end if;
 select * into win from league_private.ssl_allstar_windows where season=target_season;
 select count(*),count(*) filter(where g->>'stage'='final' and g->>'releasedAt' is not null) into total,released
 from jsonb_array_elements(coalesce(s->'games','[]')) g where g->>'phase'='regular' and g->>'week'='11';
 select coalesce(jsonb_object_agg(conference,to_jsonb(choices)),'{}') into my from league_private.ssl_allstar_votes where season=target_season and voter=auth.uid();
 if win.season is not null and now_at>=win.closes_at then
  select coalesce(jsonb_object_agg(conference||':'||player,n),'{}') into totals from (
   select conference,player,count(*) n from league_private.ssl_allstar_votes cross join lateral unnest(choices) player where season=target_season group by conference,player
  ) q;
 end if;
 return jsonb_build_object('serverNow',now_at,'openedAt',win.opened_at,'closesAt',win.closes_at,'released',released,'scheduled',total,
 'nominees',coalesce(win.nominees,league_private.ssl_allstar_rankings(s)), 'myChoices',my,'totals',coalesce(totals,'{}'::jsonb));
end $$;

create function league_private.ssl_allstar_vote(target_season uuid,target_conference text,target_player integer,selected boolean)
returns integer[] language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); win league_private.ssl_allstar_windows%rowtype; picks integer[];
begin
 if uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) or not exists(select 1 from public.league_profiles where user_id=uid) then raise exception 'Sign in with a league account';end if;
 if not exists(select 1 from auth.sessions where id=nullif(auth.jwt()->>'session_id','')::uuid and user_id=uid and (not_after is null or not_after>clock_timestamp())) then raise exception 'Session expired';end if;
 if target_conference is null or target_conference not in ('supa','galaxy') or target_player is null or selected is null then raise exception 'Invalid vote';end if;
 select * into win from league_private.ssl_allstar_windows where season=target_season;
 if not found or clock_timestamp()<win.opened_at or clock_timestamp()>=win.closes_at then raise exception 'All-Star voting is not open';end if;
 if not exists(select 1 from jsonb_array_elements(win.nominees) n where n->>'conference'=target_conference and (n->>'player')::int=target_player) then raise exception 'Not a nominee in this conference';end if;
 insert into league_private.ssl_allstar_votes(season,voter,conference) values(target_season,uid,target_conference) on conflict do nothing;
 select choices into picks from league_private.ssl_allstar_votes where season=target_season and voter=uid and conference=target_conference for update;
 if clock_timestamp()>=win.closes_at then raise exception 'All-Star voting has closed';end if;
 if selected and not(target_player=any(picks)) then
  if cardinality(picks)>=18 then raise exception '18-vote conference limit reached';end if;
  picks:=array_append(picks,target_player);
 elsif not selected then picks:=array_remove(picks,target_player);end if;
 update league_private.ssl_allstar_votes set choices=picks where season=target_season and voter=uid and conference=target_conference;
 return picks;
end $$;

revoke all on function league_private.ssl_allstar_points(jsonb),league_private.ssl_allstar_rankings(jsonb,timestamptz),league_private.ssl_allstar_open_if_ready(uuid,jsonb),league_private.ssl_allstar_state_trigger(),league_private.ssl_allstar_read(uuid),league_private.ssl_allstar_vote(uuid,text,integer,boolean) from public,anon,authenticated;
grant execute on function league_private.ssl_allstar_read(uuid) to anon,authenticated;
grant execute on function league_private.ssl_allstar_vote(uuid,text,integer,boolean) to authenticated;
create function public.ssl_allstar_read(target_season uuid) returns jsonb language sql set search_path='' as $$select league_private.ssl_allstar_read(target_season)$$;
create function public.ssl_allstar_vote(target_season uuid,target_conference text,target_player integer,selected boolean) returns integer[] language sql set search_path='' as $$select league_private.ssl_allstar_vote(target_season,target_conference,target_player,selected)$$;
revoke all on function public.ssl_allstar_read(uuid),public.ssl_allstar_vote(uuid,text,integer,boolean) from public,anon,authenticated;
grant execute on function public.ssl_allstar_read(uuid) to anon,authenticated;
grant execute on function public.ssl_allstar_vote(uuid,text,integer,boolean) to authenticated;
-- Backfill only from actual persisted release timestamps, never migration time.
select league_private.ssl_allstar_open_if_ready(id,state) from league_private.ssl_season_states;

create or replace function public.ssl_manage(operation text, season uuid default null, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql set search_path='' as $$
begin
 if operation in ('open_ballot','close_ballot','ballot') and payload->>'kind'='allstar' then
  raise exception 'All-Star voting is managed automatically by the Week 11 publication window';
 end if;
 return league_private.ssl_manage(operation,season,payload);
end $$;
