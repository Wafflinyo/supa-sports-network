-- Only a tie that crosses the nine-player roster boundary may trigger a revote.
-- Keep the rank-specific RPC compatible with existing clients, but enforce
-- the cutoff on the server, under the same lock as the original start RPC.
create or replace function league_private.ssl_allstar_start_rank_runoff(target_season uuid,target_conference text,target_player integer)
returns integer language plpgsql security definer set search_path='' as $$
declare win league_private.ssl_allstar_windows%rowtype;
begin
 perform league_private.ssl_allstar_require_voter();
 if coalesce(league_private.current_access()->>'role','')<>'commissioner' then raise exception 'Only the commissioner can start a revote';end if;
 if target_conference is null or target_conference not in ('supa','galaxy') or target_player is null then raise exception 'Invalid conference or candidate';end if;
 select * into win from league_private.ssl_allstar_windows where season=target_season for update;
 if not found or clock_timestamp()<win.closes_at then raise exception 'Initial voting has not closed';end if;
 if not exists(select 1 from league_private.ssl_allstar_result_rows(target_season,target_conference,clock_timestamp()) r where r.player=target_player and r.cutoff_tie) then
  raise exception 'Only a tie for the final All-Star roster spot(s) can trigger a revote';
 end if;
 return league_private.ssl_allstar_start_runoff(target_season,target_conference);
end $$;
