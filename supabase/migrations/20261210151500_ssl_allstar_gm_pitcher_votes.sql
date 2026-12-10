-- Two of a GM's existing 18 votes per conference are reserved for PGP nominees.
alter table league_private.ssl_allstar_votes add column pitcher_choices integer[] not null default '{}',
 add column gm_reserved boolean not null default false,
 add constraint ssl_allstar_pitcher_limit check(cardinality(pitcher_choices)<=2),
 add constraint ssl_allstar_combined_budget check(cardinality(choices)+cardinality(pitcher_choices)<=18),
 add constraint ssl_allstar_combined_player_cap check(league_private.ssl_allstar_valid_votes(choices||pitcher_choices)),
 add constraint ssl_allstar_reserved_pitcher check(gm_reserved or cardinality(pitcher_choices)=0);
create or replace function league_private.ssl_allstar_set_votes(target_season uuid,target_conference text,target_player integer,vote_count integer)
returns integer[] language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); win league_private.ssl_allstar_windows%rowtype; picks integer[]; current_count integer; pitcher integer[]; reserved boolean; gm boolean; cap integer;
begin
 if uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) or not exists(select 1 from public.league_profiles where user_id=uid) then raise exception 'Sign in with a league account';end if;
 if not exists(select 1 from auth.sessions where id=nullif(auth.jwt()->>'session_id','')::uuid and user_id=uid and (not_after is null or not_after>clock_timestamp())) then raise exception 'Session expired';end if;
 if target_conference is null or target_conference not in ('supa','galaxy') or target_player is null or vote_count is null or vote_count not between 0 and 2 then raise exception 'Invalid vote';end if;
 select * into win from league_private.ssl_allstar_windows where season=target_season;
 if not found or clock_timestamp()<win.opened_at or clock_timestamp()>=win.closes_at then raise exception 'All-Star voting is not open';end if;
 if not exists(select 1 from jsonb_array_elements(win.nominees) n where n->>'conference'=target_conference and (n->>'player')::int=target_player) then raise exception 'Not a nominee in this conference';end if;
 insert into league_private.ssl_allstar_votes(season,voter,conference) values(target_season,uid,target_conference) on conflict do nothing;
 gm:=coalesce(league_private.current_access()->>'role'='gm',false);
 select choices,pitcher_choices,gm_reserved into picks,pitcher,reserved from league_private.ssl_allstar_votes where season=target_season and voter=uid and conference=target_conference for update;
 if clock_timestamp()>=win.closes_at then raise exception 'All-Star voting has closed';end if;
 current_count:=cardinality(array_positions(picks,target_player));
 cap:=case when gm or reserved then 16 else 18 end;
 if cardinality(picks)-current_count+vote_count>cap and vote_count>current_count then raise exception 'General vote limit reached (%; 2 votes reserved for pitchers for GMs)',cap;end if;
 if vote_count+cardinality(array_positions(pitcher,target_player))>2 then raise exception 'Maximum 2 votes per player across all categories';end if;
 picks:=array_remove(picks,target_player)||array_fill(target_player,array[vote_count]);
 update league_private.ssl_allstar_votes set choices=picks,gm_reserved=reserved or gm where season=target_season and voter=uid and conference=target_conference;
 return picks;
end $$;

create or replace function league_private.ssl_allstar_read(target_season uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb; win league_private.ssl_allstar_windows%rowtype; my jsonb; my_pitcher jsonb; reserved jsonb; totals jsonb; total int; released int; now_at timestamptz:=clock_timestamp();
begin
 select state into s from league_private.ssl_season_states where id=target_season;
 if not found then return null; end if;
 select * into win from league_private.ssl_allstar_windows where season=target_season;
 select count(*),count(*) filter(where g->>'stage'='final' and g->>'releasedAt' is not null) into total,released
 from jsonb_array_elements(coalesce(s->'games','[]')) g where g->>'phase'='regular' and g->>'week'='11';
 select coalesce(jsonb_object_agg(conference,to_jsonb(choices)),'{}') into my from league_private.ssl_allstar_votes where season=target_season and voter=auth.uid();
 select coalesce(jsonb_object_agg(conference,to_jsonb(pitcher_choices)),'{}'),coalesce(jsonb_object_agg(conference,gm_reserved),'{}') into my_pitcher,reserved from league_private.ssl_allstar_votes where season=target_season and voter=auth.uid();
 if win.season is not null and now_at>=win.closes_at then
  select coalesce(jsonb_object_agg(conference||':'||player,n),'{}') into totals from (
   select conference,player,count(*) n from league_private.ssl_allstar_votes cross join lateral unnest(choices||pitcher_choices) player where season=target_season group by conference,player
  ) q;
 end if;
 return jsonb_build_object('serverNow',now_at,'openedAt',win.opened_at,'closesAt',win.closes_at,'released',released,'scheduled',total,
 'nominees',coalesce(win.nominees,league_private.ssl_allstar_rankings(s)), 'myChoices',my,'myPitcherChoices',my_pitcher,'gmReserved',reserved,'isGM',coalesce(league_private.current_access()->>'role'='gm',false),'totals',coalesce(totals,'{}'::jsonb));
end $$;

create function league_private.ssl_allstar_set_pitcher_votes(target_season uuid,target_conference text,target_player integer,vote_count integer)
returns integer[] language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); win league_private.ssl_allstar_windows%rowtype; picks integer[]; pitcher integer[]; gm boolean; reserved boolean;
begin
 if uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) or not exists(select 1 from public.league_profiles where user_id=uid) then raise exception 'Sign in with a league account';end if;
 if not exists(select 1 from auth.sessions where id=nullif(auth.jwt()->>'session_id','')::uuid and user_id=uid and (not_after is null or not_after>clock_timestamp())) then raise exception 'Session expired';end if;
 gm:=coalesce(league_private.current_access()->>'role'='gm',false);
 if not gm then raise exception 'Pitcher Votes are reserved for GMs';end if;
 if target_conference is null or target_conference not in ('supa','galaxy') or target_player is null or vote_count is null or vote_count not between 0 and 2 then raise exception 'Invalid vote';end if;
 select * into win from league_private.ssl_allstar_windows where season=target_season;
 if not found or clock_timestamp()<win.opened_at or clock_timestamp()>=win.closes_at then raise exception 'All-Star voting is not open';end if;
 if not exists(select 1 from jsonb_array_elements(win.nominees) n where n->>'conference'=target_conference and n->>'category'='pgp' and (n->>'player')::int=target_player) then raise exception 'Not a Top 10 PGP nominee in this conference';end if;
 insert into league_private.ssl_allstar_votes(season,voter,conference,gm_reserved) values(target_season,uid,target_conference,true) on conflict do nothing;
 select choices,pitcher_choices,gm_reserved into picks,pitcher,reserved from league_private.ssl_allstar_votes where season=target_season and voter=uid and conference=target_conference for update;
 if clock_timestamp()>=win.closes_at then raise exception 'All-Star voting has closed';end if;
 pitcher:=array_remove(pitcher,target_player)||array_fill(target_player,array[vote_count]);
 if cardinality(pitcher)>2 then raise exception '2 Pitcher Vote conference limit reached';end if;
 if cardinality(picks)+cardinality(pitcher)>18 then raise exception 'Remove general votes to make room for reserved Pitcher Votes';end if;
 if not league_private.ssl_allstar_valid_votes(picks||pitcher) then raise exception 'Maximum 2 votes per player across all categories';end if;
 update league_private.ssl_allstar_votes set pitcher_choices=pitcher,gm_reserved=true where season=target_season and voter=uid and conference=target_conference;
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
