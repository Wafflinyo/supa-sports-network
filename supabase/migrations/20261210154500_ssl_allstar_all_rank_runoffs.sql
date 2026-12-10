-- Allow an independently timed runoff for ANY tied rank, not only the roster cutoff.
-- Original vote totals and dense ranks remain unchanged until a runoff closes.
create function league_private.ssl_allstar_start_rank_runoff(target_season uuid,target_conference text,target_player integer)
returns integer language plpgsql security definer set search_path='' as $$
declare win league_private.ssl_allstar_windows%rowtype; contenders integer[]; seats_left integer; next_round integer; started timestamptz; tied_rank bigint;
begin
 perform league_private.ssl_allstar_require_voter();
 if coalesce(league_private.current_access()->>'role','')<>'commissioner' then raise exception 'Only the commissioner can start a revote';end if;
 if target_conference is null or target_conference not in ('supa','galaxy') or target_player is null then raise exception 'Invalid conference or candidate';end if;
 select * into win from league_private.ssl_allstar_windows where season=target_season for update;
 if not found or clock_timestamp()<win.closes_at then raise exception 'Initial voting has not closed';end if;
 started:=clock_timestamp();
 select r.rank into tied_rank from league_private.ssl_allstar_result_rows(target_season,target_conference,started) r where r.player=target_player;
 select array_agg(r.player order by r.player) filter(where r.rank=tied_rank),
 greatest(0,9-count(*) filter(where r.rank<tied_rank))::integer
 into contenders,seats_left from league_private.ssl_allstar_result_rows(target_season,target_conference,started) r;
 if coalesce(cardinality(contenders),0)<2 then raise exception 'No unresolved tie at this rank';end if;
 if exists(select 1 from league_private.ssl_allstar_runoffs where season=target_season and conference=target_conference and closes_at>started and candidates&&contenders) then raise exception 'A revote for these candidates is already open';end if;
 select coalesce(max(round_no),0)+1 into next_round from league_private.ssl_allstar_runoffs where season=target_season and conference=target_conference;
 -- Legacy seats field represents the number of places contested at a cutoff,
 -- or one ordering position for a non-cutoff group. Ranking uses votes, not this field.
 seats_left:=case when seats_left between 1 and cardinality(contenders)-1 then seats_left else 1 end;
 insert into league_private.ssl_allstar_runoffs values(target_season,target_conference,next_round,contenders,seats_left,started,started+interval '12 hours');
 return next_round;
end $$;
revoke all on function league_private.ssl_allstar_start_rank_runoff(uuid,text,integer) from public,anon,authenticated;
grant execute on function league_private.ssl_allstar_start_rank_runoff(uuid,text,integer) to authenticated;
create function public.ssl_allstar_start_rank_runoff(target_season uuid,target_conference text,target_player integer)
returns integer language sql set search_path='' as $$select league_private.ssl_allstar_start_rank_runoff(target_season,target_conference,target_player)$$;
revoke all on function public.ssl_allstar_start_rank_runoff(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.ssl_allstar_start_rank_runoff(uuid,text,integer) to authenticated;

create function league_private.ssl_allstar_all_runoffs(sid uuid,conf text,at_time timestamptz)
returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('round',r.round_no,'candidates',r.candidates,'openedAt',r.opened_at,'closesAt',r.closes_at,
 'myChoice',(select v.player from league_private.ssl_allstar_runoff_votes v where v.season=sid and v.conference=conf and v.round_no=r.round_no and v.voter=auth.uid()),
 'totals',case when r.closes_at<=at_time then
   (select coalesce(jsonb_object_agg(player,n),'{}'::jsonb) from (select v.player,count(*) n from league_private.ssl_allstar_runoff_votes v where v.season=sid and v.conference=conf and v.round_no=r.round_no group by v.player) q)
   else '{}'::jsonb end) order by r.round_no),'[]'::jsonb)
 from league_private.ssl_allstar_runoffs r where r.season=sid and r.conference=conf
$$;
revoke all on function league_private.ssl_allstar_all_runoffs(uuid,text,timestamptz) from public,anon,authenticated;
create or replace function league_private.ssl_allstar_read(target_season uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare initial jsonb; now_at timestamptz:=clock_timestamp(); standings jsonb; runoffs jsonb; groups jsonb;
begin
 initial:=league_private.ssl_allstar_read_initial(target_season);
 if initial is null then return null;end if;
 if (initial->>'closesAt')::timestamptz<=now_at then
  select jsonb_object_agg(c,coalesce((select jsonb_agg(jsonb_build_object('player',r.player,'votes',r.votes,'rank',r.rank,'elected',r.elected,'cutoffTie',r.cutoff_tie) order by r.rank,r.player) from league_private.ssl_allstar_result_rows(target_season,c,now_at) r),'[]'::jsonb)),
   jsonb_object_agg(c,league_private.ssl_allstar_runoff_state(target_season,c,now_at)),
   jsonb_object_agg(c,league_private.ssl_allstar_all_runoffs(target_season,c,now_at))
  into standings,runoffs,groups from unnest(array['supa','galaxy']) c;
 end if;
 return initial||jsonb_build_object('results',coalesce(standings,'{}'::jsonb),'runoffs',coalesce(runoffs,'{}'::jsonb),'runoffGroups',coalesce(groups,'{}'::jsonb),
  'canStartRunoff',coalesce(league_private.current_access()->>'role'='commissioner',false));
end $$;
