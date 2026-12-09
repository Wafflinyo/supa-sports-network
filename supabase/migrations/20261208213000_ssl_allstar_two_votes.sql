-- Keep existing integer-array ballots; repeated player IDs represent individual votes.
-- The existing read endpoint already counts each array entry in final totals.
create function league_private.ssl_allstar_valid_votes(picks integer[])
returns boolean language sql immutable set search_path='' as $$
 select array_position(picks,null) is null and not exists(
  select 1 from unnest(picks) p group by p having count(*)>2
 )
$$;
revoke all on function league_private.ssl_allstar_valid_votes(integer[]) from public,anon,authenticated;
alter table league_private.ssl_allstar_votes add constraint ssl_allstar_max_two_per_player check (league_private.ssl_allstar_valid_votes(choices));
create function league_private.ssl_allstar_set_votes(target_season uuid,target_conference text,target_player integer,vote_count integer)
returns integer[] language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); win league_private.ssl_allstar_windows%rowtype; picks integer[]; current_count integer;
begin
 if uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) or not exists(select 1 from public.league_profiles where user_id=uid) then raise exception 'Sign in with a league account';end if;
 if not exists(select 1 from auth.sessions where id=nullif(auth.jwt()->>'session_id','')::uuid and user_id=uid and (not_after is null or not_after>clock_timestamp())) then raise exception 'Session expired';end if;
 if target_conference is null or target_conference not in ('supa','galaxy') or target_player is null or vote_count is null or vote_count not between 0 and 2 then raise exception 'Invalid vote';end if;
 select * into win from league_private.ssl_allstar_windows where season=target_season;
 if not found or clock_timestamp()<win.opened_at or clock_timestamp()>=win.closes_at then raise exception 'All-Star voting is not open';end if;
 if not exists(select 1 from jsonb_array_elements(win.nominees) n where n->>'conference'=target_conference and (n->>'player')::int=target_player) then raise exception 'Not a nominee in this conference';end if;
 insert into league_private.ssl_allstar_votes(season,voter,conference) values(target_season,uid,target_conference) on conflict do nothing;
 select choices into picks from league_private.ssl_allstar_votes where season=target_season and voter=uid and conference=target_conference for update;
 if clock_timestamp()>=win.closes_at then raise exception 'All-Star voting has closed';end if;
 current_count:=cardinality(array_positions(picks,target_player));
 if cardinality(picks)-current_count+vote_count>18 then raise exception '18-vote conference limit reached';end if;
 picks:=array_remove(picks,target_player)||array_fill(target_player,array[vote_count]);
 update league_private.ssl_allstar_votes set choices=picks where season=target_season and voter=uid and conference=target_conference;
 return picks;
end $$;

revoke all on function league_private.ssl_allstar_set_votes(uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function league_private.ssl_allstar_set_votes(uuid,text,integer,integer) to authenticated;
create function public.ssl_allstar_set_votes(target_season uuid,target_conference text,target_player integer,vote_count integer)
returns integer[] language sql set search_path='' as $$select league_private.ssl_allstar_set_votes(target_season,target_conference,target_player,vote_count)$$;
revoke all on function public.ssl_allstar_set_votes(uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function public.ssl_allstar_set_votes(uuid,text,integer,integer) to authenticated;
