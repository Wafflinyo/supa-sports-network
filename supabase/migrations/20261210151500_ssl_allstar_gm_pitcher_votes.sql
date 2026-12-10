-- Two of every account's existing 18 votes per conference are reserved for PGP nominees.
alter table league_private.ssl_allstar_votes add column pitcher_choices integer[] not null default '{}',
 add constraint ssl_allstar_pitcher_limit check(cardinality(pitcher_choices)<=2),
 add constraint ssl_allstar_combined_budget check(cardinality(choices)+cardinality(pitcher_choices)<=18),
 add constraint ssl_allstar_combined_player_cap check(league_private.ssl_allstar_valid_votes(choices||pitcher_choices)),
 add constraint ssl_allstar_general_limit check(cardinality(choices)<=16);
create or replace function league_private.ssl_allstar_set_votes(target_season uuid,target_conference text,target_player integer,vote_count integer)
returns integer[] language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); win league_private.ssl_allstar_windows%rowtype; picks integer[]; current_count integer; pitcher integer[]; 
begin
 if uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) or not exists(select 1 from public.league_profiles where user_id=uid) then raise exception 'Sign in with a league account';end if;
 if not exists(select 1 from auth.sessions where id=nullif(auth.jwt()->>'session_id','')::uuid and user_id=uid and (not_after is null or not_after>clock_timestamp())) then raise exception 'Session expired';end if;
 if target_conference is null or target_conference not in ('supa','galaxy') or target_player is null or vote_count is null or vote_count not between 0 and 2 then raise exception 'Invalid vote';end if;
 select * into win from league_private.ssl_allstar_windows where season=target_season for share;
 if not found or clock_timestamp()<win.opened_at or clock_timestamp()>=win.closes_at then raise exception 'All-Star voting is not open';end if;
 if not exists(select 1 from jsonb_array_elements(win.nominees) n where n->>'conference'=target_conference and (n->>'player')::int=target_player) then raise exception 'Not a nominee in this conference';end if;
 insert into league_private.ssl_allstar_votes(season,voter,conference) values(target_season,uid,target_conference) on conflict do nothing;
 select choices,pitcher_choices into picks,pitcher from league_private.ssl_allstar_votes where season=target_season and voter=uid and conference=target_conference for update;
 if clock_timestamp()>=win.closes_at then raise exception 'All-Star voting has closed';end if;
 current_count:=cardinality(array_positions(picks,target_player));
 if cardinality(picks)-current_count+vote_count>16 then raise exception '16 General vote limit reached; 2 votes reserved for pitchers';end if;
 if vote_count+cardinality(array_positions(pitcher,target_player))>2 then raise exception 'Maximum 2 votes per player across all categories';end if;
 picks:=array_remove(picks,target_player)||array_fill(target_player,array[vote_count]);
 update league_private.ssl_allstar_votes set choices=picks where season=target_season and voter=uid and conference=target_conference;
 return picks;
end $$;

create or replace function league_private.ssl_allstar_read(target_season uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb; win league_private.ssl_allstar_windows%rowtype; my jsonb; my_pitcher jsonb; totals jsonb; total int; released int; now_at timestamptz:=clock_timestamp();
begin
 select state into s from league_private.ssl_season_states where id=target_season;
 if not found then return null; end if;
 select * into win from league_private.ssl_allstar_windows where season=target_season;
 select count(*),count(*) filter(where g->>'stage'='final' and g->>'releasedAt' is not null) into total,released
 from jsonb_array_elements(coalesce(s->'games','[]')) g where g->>'phase'='regular' and g->>'week'='11';
 select coalesce(jsonb_object_agg(conference,to_jsonb(choices)),'{}') into my from league_private.ssl_allstar_votes where season=target_season and voter=auth.uid();
 select coalesce(jsonb_object_agg(conference,to_jsonb(pitcher_choices)),'{}') into my_pitcher from league_private.ssl_allstar_votes where season=target_season and voter=auth.uid();
 if win.season is not null and now_at>=win.closes_at then
  select coalesce(jsonb_object_agg(conference||':'||player,n),'{}') into totals from (
   select conference,player,count(*) n from league_private.ssl_allstar_votes cross join lateral unnest(choices||pitcher_choices) player where season=target_season group by conference,player
  ) q;
 end if;
 return jsonb_build_object('serverNow',now_at,'openedAt',win.opened_at,'closesAt',win.closes_at,'released',released,'scheduled',total,
 'nominees',coalesce(win.nominees,league_private.ssl_allstar_rankings(s)), 'myChoices',my,'myPitcherChoices',my_pitcher,'totals',coalesce(totals,'{}'::jsonb));
end $$;

create function league_private.ssl_allstar_set_pitcher_votes(target_season uuid,target_conference text,target_player integer,vote_count integer)
returns integer[] language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); win league_private.ssl_allstar_windows%rowtype; picks integer[]; pitcher integer[]; 
begin
 if uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) or not exists(select 1 from public.league_profiles where user_id=uid) then raise exception 'Sign in with a league account';end if;
 if not exists(select 1 from auth.sessions where id=nullif(auth.jwt()->>'session_id','')::uuid and user_id=uid and (not_after is null or not_after>clock_timestamp())) then raise exception 'Session expired';end if;
 if target_conference is null or target_conference not in ('supa','galaxy') or target_player is null or vote_count is null or vote_count not between 0 and 2 then raise exception 'Invalid vote';end if;
 select * into win from league_private.ssl_allstar_windows where season=target_season for share;
 if not found or clock_timestamp()<win.opened_at or clock_timestamp()>=win.closes_at then raise exception 'All-Star voting is not open';end if;
 if not exists(select 1 from jsonb_array_elements(win.nominees) n where n->>'conference'=target_conference and n->>'category'='pgp' and (n->>'player')::int=target_player) then raise exception 'Not a Top 10 PGP nominee in this conference';end if;
 insert into league_private.ssl_allstar_votes(season,voter,conference) values(target_season,uid,target_conference) on conflict do nothing;
 select choices,pitcher_choices into picks,pitcher from league_private.ssl_allstar_votes where season=target_season and voter=uid and conference=target_conference for update;
 if clock_timestamp()>=win.closes_at then raise exception 'All-Star voting has closed';end if;
 pitcher:=array_remove(pitcher,target_player)||array_fill(target_player,array[vote_count]);
 if cardinality(pitcher)>2 then raise exception '2 Pitcher Vote conference limit reached';end if;
 if cardinality(picks)+cardinality(pitcher)>18 then raise exception 'Remove general votes to make room for reserved Pitcher Votes';end if;
 if not league_private.ssl_allstar_valid_votes(picks||pitcher) then raise exception 'Maximum 2 votes per player across all categories';end if;
 update league_private.ssl_allstar_votes set pitcher_choices=pitcher where season=target_season and voter=uid and conference=target_conference;
 return pitcher;
end $$;
revoke all on function league_private.ssl_allstar_set_pitcher_votes(uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function league_private.ssl_allstar_set_pitcher_votes(uuid,text,integer,integer) to authenticated;
create function public.ssl_allstar_set_pitcher_votes(target_season uuid,target_conference text,target_player integer,vote_count integer)
returns integer[] language sql set search_path='' as $$select league_private.ssl_allstar_set_pitcher_votes(target_season,target_conference,target_player,vote_count)$$;
revoke all on function public.ssl_allstar_set_pitcher_votes(uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function public.ssl_allstar_set_pitcher_votes(uuid,text,integer,integer) to authenticated;
-- Retire the obsolete boolean mutation so it cannot bypass the reserved quota.
revoke execute on function public.ssl_allstar_vote(uuid,text,integer,boolean),league_private.ssl_allstar_vote(uuid,text,integer,boolean) from public,anon,authenticated;

-- A runoff is independent of the initial ballot. Only a tie crossing the
-- nine-seat boundary can be opened by the commissioner. All other ties
-- retain equal displayed dense ranks.
create table league_private.ssl_allstar_runoffs(
 season uuid not null references league_private.ssl_allstar_windows(season) on delete cascade,
 conference text not null check(conference in ('supa','galaxy')),
 round_no integer not null check(round_no>0),
 candidates integer[] not null check(cardinality(candidates)>=2),
 seats integer not null check(seats>0 and seats<cardinality(candidates)),
 opened_at timestamptz not null,
 closes_at timestamptz not null check(closes_at=opened_at+interval '12 hours'),
 primary key(season,conference,round_no)
);
create table league_private.ssl_allstar_runoff_votes(
 season uuid not null, conference text not null, round_no integer not null,
 voter uuid not null references auth.users(id) on delete cascade,
 player integer not null,
 primary key(season,conference,round_no,voter),
 foreign key(season,conference,round_no) references league_private.ssl_allstar_runoffs(season,conference,round_no) on delete cascade
);
alter table league_private.ssl_allstar_runoffs enable row level security;
alter table league_private.ssl_allstar_runoff_votes enable row level security;
revoke all on league_private.ssl_allstar_runoffs,league_private.ssl_allstar_runoff_votes from public,anon,authenticated;

create function league_private.ssl_allstar_result_rows(sid uuid, conf text, at_time timestamptz)
returns table(player integer,votes bigint,rank bigint,elected boolean,cutoff_tie boolean)
language sql stable set search_path='' as $$
 with nominees as (
  select distinct (n->>'player')::int player
  from league_private.ssl_allstar_windows w cross join lateral jsonb_array_elements(w.nominees) n
  where w.season=sid and w.closes_at<=at_time and n->>'conference'=conf
 ), counts as (
  select p,count(*) n from league_private.ssl_allstar_votes v cross join lateral unnest(v.choices||v.pitcher_choices) p
  where v.season=sid and v.conference=conf group by p
 ), scored as (
  select n.player,coalesce(c.n,0::bigint) votes,
   array(select (select count(*) from league_private.ssl_allstar_runoff_votes rv
     where rv.season=r.season and rv.conference=r.conference and rv.round_no=r.round_no and rv.player=n.player)
    from league_private.ssl_allstar_runoffs r where r.season=sid and r.conference=conf and r.closes_at<=at_time order by r.round_no) scores
  from nominees n left join counts c on c.p=n.player
 ), ranked as (
  select scored.*,dense_rank() over(order by votes desc,scores desc) display_rank,
   rank() over(order by votes desc,scores desc) first_pos,
   count(*) over(partition by votes,scores) group_size
  from scored
 )
 select player,votes,display_rank,first_pos+group_size-1<=9,
  first_pos<=9 and first_pos+group_size-1>9
 from ranked order by display_rank,player
$$;

-- Reuse the existing session checks; require an authenticated league profile.
create function league_private.ssl_allstar_require_voter()
returns uuid language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) or not exists(select 1 from public.league_profiles where user_id=uid) then raise exception 'Sign in with a league account';end if;
 if not exists(select 1 from auth.sessions where id=nullif(auth.jwt()->>'session_id','')::uuid and user_id=uid and (not_after is null or not_after>clock_timestamp())) then raise exception 'Session expired';end if;
 return uid;
end $$;

create function league_private.ssl_allstar_start_runoff(target_season uuid,target_conference text)
returns integer language plpgsql security definer set search_path='' as $$
declare win league_private.ssl_allstar_windows%rowtype; contenders integer[]; seats_left integer; next_round integer; started timestamptz;
begin
 perform league_private.ssl_allstar_require_voter();
 if coalesce(league_private.current_access()->>'role','')<>'commissioner' then raise exception 'Only the commissioner can start a revote';end if;
 if target_conference is null or target_conference not in ('supa','galaxy') then raise exception 'Invalid conference';end if;
 select * into win from league_private.ssl_allstar_windows where season=target_season for update;
 if not found or clock_timestamp()<win.closes_at then raise exception 'Initial voting has not closed';end if;
 if exists(select 1 from league_private.ssl_allstar_runoffs where season=target_season and conference=target_conference and closes_at>clock_timestamp()) then raise exception 'A revote is already open';end if;
 started:=clock_timestamp();
 select array_agg(player order by player) filter(where cutoff_tie),9-count(*) filter(where elected)
 into contenders,seats_left from league_private.ssl_allstar_result_rows(target_season,target_conference,started);
 if coalesce(cardinality(contenders),0)<2 then raise exception 'No unresolved All-Star cutoff tie';end if;
 select coalesce(max(round_no),0)+1 into next_round from league_private.ssl_allstar_runoffs where season=target_season and conference=target_conference;
 insert into league_private.ssl_allstar_runoffs values(target_season,target_conference,next_round,contenders,seats_left,started,started+interval '12 hours');
 return next_round;
end $$;

create function league_private.ssl_allstar_cast_runoff(target_season uuid,target_conference text,target_round integer,target_player integer)
returns integer language plpgsql security definer set search_path='' as $$
declare uid uuid:=league_private.ssl_allstar_require_voter(); r league_private.ssl_allstar_runoffs%rowtype;
begin
 select * into r from league_private.ssl_allstar_runoffs where season=target_season and conference=target_conference and round_no=target_round for share;
 if not found or clock_timestamp()<r.opened_at or clock_timestamp()>=r.closes_at then raise exception 'Revote is not open';end if;
 if target_player is null or not(target_player=any(r.candidates)) then raise exception 'Only tied candidates may receive a revote';end if;
 insert into league_private.ssl_allstar_runoff_votes values(target_season,target_conference,target_round,uid,target_player)
 on conflict(season,conference,round_no,voter) do update set player=excluded.player;
 if clock_timestamp()>=r.closes_at then raise exception 'Revote has closed';end if;
 return target_player;
end $$;

create function league_private.ssl_allstar_runoff_state(sid uuid,conf text,at_time timestamptz)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('round',r.round_no,'candidates',r.candidates,'seats',r.seats,'openedAt',r.opened_at,'closesAt',r.closes_at,
 'myChoice',(select v.player from league_private.ssl_allstar_runoff_votes v where v.season=sid and v.conference=conf and v.round_no=r.round_no and v.voter=auth.uid()),
 'totals',case when r.closes_at<=at_time then
   (select coalesce(jsonb_object_agg(player,n),'{}'::jsonb) from (select v.player,count(*) n from league_private.ssl_allstar_runoff_votes v where v.season=sid and v.conference=conf and v.round_no=r.round_no group by v.player) q)
   else '{}'::jsonb end)
 from league_private.ssl_allstar_runoffs r where r.season=sid and r.conference=conf order by r.round_no desc limit 1
$$;

-- The original endpoint supplies initial counts and never reveals them early.
-- Add a unique overall results list and latest runoff state to that same RPC.
alter function league_private.ssl_allstar_read(uuid) rename to ssl_allstar_read_initial;
revoke all on function league_private.ssl_allstar_read_initial(uuid) from public,anon,authenticated;
create function league_private.ssl_allstar_read(target_season uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare initial jsonb; now_at timestamptz:=clock_timestamp(); standings jsonb; runoffs jsonb;
begin
 initial:=league_private.ssl_allstar_read_initial(target_season);
 if initial is null then return null;end if;
 if (initial->>'closesAt')::timestamptz<=now_at then
  select jsonb_object_agg(c,coalesce((select jsonb_agg(jsonb_build_object('player',r.player,'votes',r.votes,'rank',r.rank,'elected',r.elected,'cutoffTie',r.cutoff_tie) order by r.rank,r.player) from league_private.ssl_allstar_result_rows(target_season,c,now_at) r),'[]'::jsonb)),
   jsonb_object_agg(c,league_private.ssl_allstar_runoff_state(target_season,c,now_at))
  into standings,runoffs from unnest(array['supa','galaxy']) c;
 end if;
 return initial||jsonb_build_object('results',coalesce(standings,'{}'::jsonb),'runoffs',coalesce(runoffs,'{}'::jsonb),
  'canStartRunoff',coalesce(league_private.current_access()->>'role'='commissioner',false));
end $$;
revoke all on function league_private.ssl_allstar_result_rows(uuid,text,timestamptz),league_private.ssl_allstar_require_voter(),league_private.ssl_allstar_runoff_state(uuid,text,timestamptz),league_private.ssl_allstar_read(uuid),league_private.ssl_allstar_start_runoff(uuid,text),league_private.ssl_allstar_cast_runoff(uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function league_private.ssl_allstar_read(uuid) to anon,authenticated;
grant execute on function league_private.ssl_allstar_start_runoff(uuid,text),league_private.ssl_allstar_cast_runoff(uuid,text,integer,integer) to authenticated;
create or replace function public.ssl_allstar_read(target_season uuid) returns jsonb language sql set search_path='' as $$select league_private.ssl_allstar_read(target_season)$$;
create function public.ssl_allstar_start_runoff(target_season uuid,target_conference text) returns integer language sql set search_path='' as $$select league_private.ssl_allstar_start_runoff(target_season,target_conference)$$;
create function public.ssl_allstar_cast_runoff(target_season uuid,target_conference text,target_round integer,target_player integer) returns integer language sql set search_path='' as $$select league_private.ssl_allstar_cast_runoff(target_season,target_conference,target_round,target_player)$$;
revoke all on function public.ssl_allstar_start_runoff(uuid,text),public.ssl_allstar_cast_runoff(uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function public.ssl_allstar_start_runoff(uuid,text),public.ssl_allstar_cast_runoff(uuid,text,integer,integer) to authenticated;
