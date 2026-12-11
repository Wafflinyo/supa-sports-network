import {DraftPlayers, DraftPickBoard} from './DraftPlayers.jsx';
import {PowerRankings,PreseasonTournament} from './SeasonPreseason.jsx';
import {visibleGamePointFields} from './game-point-columns.js';
import {sortTeamStatRows,teamStatColumnValue} from './team-stats-table-sort.js';
import {seasonPhaseLabel} from './season-phase.js';
import {seasonBoxScore,previewPrivateGameBoxScore} from './game-box-score-data.js';
import GameBoxScore from './GameBoxScore.jsx';
import GameStoryEditor from './GameStoryEditor.jsx';
import {inningScoringDrama} from './rio-inning-scores.js';
import RioReportDialog from './RioReportDialog.jsx';
import PreseasonStats from './PreseasonStats.jsx';
import NextSeasonDraftPicks from './NextSeasonDraftPicks.jsx';
import TradeBlockListings from './TradeBlockListings.jsx';
import {validateTradeLimits} from './trade-limit-validation.js';
import HistoryArchive from './HistoryArchive.jsx';
import {preseasonReady} from './preseason.js';
import {lotteryProgress,lotteryReplayProgress,lotteryDuration,lotteryCountdownClock} from './lottery-timing.js';
import {orderedDraftPickTeams,lotteryOrderReady,teamsInLotteryOrder} from './draft-pick-stats-order.js';
import DraftOrderBoard from './DraftOrderBoard.jsx';
import {BingoLottery} from './BingoLottery.jsx';
import {matchupDisplay} from './matchup-display.js';
import {groupScheduleWeeks,firstExpandedWeek,ScheduleWeekControls,ScheduleWeekGroup} from './ScheduleWeekGroups.jsx';
import {supportsStadiumVariant,matchupStadiumVariant} from './stadium-lighting.js';
import DraftChat from './DraftChat.jsx';
import {heatingUpForSeason,HEATING_UP_THRESHOLD} from './heating-up.js';
import {gamePointsForReport} from './game-points.js';
import {AllstarSchedule,StadiumStats} from './AllstarExhibition.jsx';

import {effectiveGameLineup,gameLineupIsEditable,teamGameLineups,savedLineupLabel,gameLineupSubmissionStatus,defaultLineupRosterView} from './roster-lineups.js';
import {
  SeasonRuleControls,
  PublicBallots,
  BroadcastControls,
  PlayoffPanel,
  conferences,
} from "./SeasonRules.jsx";
import ContractExtensions from "./ContractExtensions.jsx";
import {
  SeasonCalendar,
  ScheduleGenerator,
} from "./SeasonCalendar.jsx";
import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import pool from "./players.json";
import { teamLogo } from "./TeamIdentity.jsx";
import { ConferenceMark } from './ConferenceMark.jsx';
import {publicLeagueSeasons} from './public-league-view.js';
import {mergeLeagueSnapshot,keepIfEqual} from './league-load-state.js';
import { PlayerPortrait } from "./PlayerPortrait.jsx";
import {PlayerProfileLink} from './PlayerProfileLink.jsx';
import {HeatMark} from './HeatingUpBadge.jsx';
import {opponentScouting} from './league-alerts.js';
import playerData from "./player-data.json";
import { pitcherPriorityText } from "./player-roles.js";
import { PitcherPriorityBadge } from './PlayerData.jsx';
import {taggedName} from './PlayerPriority.jsx';
import {
  rosterOf,
  validLineup,
  positions,
  elapsed,
  clock,
  standings,
  matchupType,
  aggregate,
  readRio,
  buildReport,
  previewCustomGameScore,
  automaticReportMvp,
} from "./season-data.js";
import "./season.css";
const byPlayer = new Map(pool.map((p) => [p.id, p]));
const pitcherTag = (id) => pitcherPriorityText(byPlayer.get(Number(id)), playerData.players[Number(id)]);
const time = (v) =>
  v
    ? new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "America/New_York",
      }).format(new Date(v)) + " ET"
    : "Not set";
const iso = (v) => new Date(v).toISOString();
const name = (id) => byPlayer.has(Number(id)) ? taggedName(byPlayer.get(Number(id))) : "Unknown player";
function Player({ id, seasons=[] }) {
  const p = byPlayer.get(Number(id));
  return <PlayerProfileLink player={p} className="portrait-label" showHeatMark={false}>
    <PlayerPortrait player={p} />
    {p?.name || 'Unknown player'}
    {p&&<HeatMark playerId={p.id} inline/>}
    {p&&<PitcherPriorityBadge player={p} record={playerData.players[p.id]}/>}
  </PlayerProfileLink>;
}
function Title({ children, detail }) {
  return (
    <div className="page-heading">
      <span className="eyebrow dark">SLUGGERS SUPA LEAGUE</span>
      <h1>{children}</h1>
      {detail && <p>{detail}</p>}
    </div>
  );
}
function Box({ title, children }) {
  return (
    <section className="panel season-box">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
export function useSeasonLeague(supabase, access, publicSupabase = null) {
  const [seasons, setSeasons] = useState([]),
    [selected, setSelected] = useState(null),
    [inbox, setInbox] = useState([]),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [ballotVoters, setBallotVoters] = useState(null),
    [ballotVotersError, setBallotVotersError] = useState(""),
    [preseasonPrivateReports,setPreseasonPrivateReports] = useState([]),
    [potw,setPotw] = useState({rounds:[],cabinet:[]}),
    [now, setNow] = useState(Date.now());
  const serverOffsetMs = useRef(0);
  // A signed-out viewer must never see private game reports retained in memory
  // from a previous commissioner session while the anonymous refresh completes.
  const guestSeasons = useMemo(() => publicLeagueSeasons(seasons), [seasons]);
  const visibleSeasons = access.signedIn ? seasons : guestSeasons;
  const season = visibleSeasons.find(s => s.id === selected) || visibleSeasons[0] || null;
  const refreshToken = useRef(0);
  const flight = useRef(null);
  const refresh = useCallback((options={}) => {
    // A slow mobile connection must not have its response discarded every
    // eight seconds. Ordinary polls share the in-flight request; writes
    // explicitly request a new snapshot after their transaction commits.
    if(flight.current&&!options.force)return flight.current.promise;
    const reader = access.signedIn ? supabase : (publicSupabase || supabase);
    if(!reader)return Promise.resolve();
    const token=++refreshToken.current;
    const current=()=>token===refreshToken.current;
    const run=async()=>{
      try{
        const r=await reader.rpc("ssl_seasons");
        if(!current())return;
        if(r.error){setError(r.error.message);return;}
        const rawSeasons=Array.isArray(r.data)?r.data:[];
        const ids=rawSeasons.map(s=>s.id).filter(Boolean);
        const targetSeason=selected||rawSeasons[0]?.id;
        const serverTime=Date.parse(rawSeasons[0]?.serverNow||'');
        if(Number.isFinite(serverTime)){
          serverOffsetMs.current=serverTime-Date.now();
          setNow(Date.now()+serverOffsetMs.current);
        }
        // Render the core schedule, standings and scores immediately.
        // Keep prior PUBLIC auxiliary data until its independent refresh.
        setSeasons(prev=>mergeLeagueSnapshot(prev,rawSeasons));
        setError('');
        const fallback={data:[],error:null};
        const safe=async fn=>{try{return await fn()}catch(e){return {error:{message:e.message||'Request failed'}}}};
        const publicErrors=[];
        const publicTask=(async()=>{
          const [tournament,reports,eventResponse]=await Promise.all([
            ids.length?safe(()=>reader.from('ssl_preseason_results')
              .select('season_id,match_key,team_a,team_b,score_a,score_b,recorded_at').in('season_id',ids)):fallback,
            ids.length?safe(()=>reader.rpc('ssl_preseason_published_reports',{target_season:null})):fallback,
            safe(()=>reader.rpc('ssl_allstar_events')),
          ]);
          if(!current())return;
          const aux={};
          if(tournament.error)publicErrors.push('Preseason bracket: '+tournament.error.message);
          else{
            const map=new Map(ids.map(id=>[String(id),[]]));
            for(const row of tournament.data||[])map.get(String(row.season_id))?.push(row);
            aux.preseasonResults=map;
          }
          if(reports.error)publicErrors.push('Released preseason box scores: '+reports.error.message);
          else{
            const map=new Map(ids.map(id=>[String(id),[]]));
            for(const row of Array.isArray(reports.data)?reports.data:[]){
              if(row.compact?.players)map.get(String(row.seasonId))?.push(row.compact);
            }
            aux.preseasonReports=map;
          }
          if(eventResponse.error)publicErrors.push('All-Star events: '+eventResponse.error.message);
          else{
            const map=new Map(ids.map(id=>[String(id),null]));
            for(const event of Array.isArray(eventResponse.data)?eventResponse.data:[])map.set(String(event.seasonId),event);
            aux.allstarEvent=map;
          }
          setSeasons(prev=>mergeLeagueSnapshot(prev,rawSeasons,aux));
        })();
        const awardsTask=(async()=>{
          const response=targetSeason?await safe(()=>reader.rpc('ssl_potw_read',{target_season:targetSeason})):fallback;
          if(current()&&!response.error)setPotw(prev=>keepIfEqual(prev,targetSeason&&response.data?response.data:{rounds:[],cabinet:[]}));
        })();
        const privateTask=(async()=>{
          if(!(access.signedIn&&access.role==="commissioner"&&targetSeason)){
            if(current()){setPreseasonPrivateReports(prev=>keepIfEqual(prev,[]));setBallotVoters(null);setBallotVotersError('');}
            return;
          }
          const [staged,v]=await Promise.all([
            safe(()=>supabase.rpc('ssl_preseason_report_action',{target_season:targetSeason,target_match:null,operation:'list'})),
            safe(()=>supabase.rpc("ssl_commissioner_ballot_voters",{target_season:targetSeason})),
          ]);
          if(!current())return;
          setPreseasonPrivateReports(prev=>keepIfEqual(prev,!staged.error&&Array.isArray(staged.data)?staged.data:[]));
          setBallotVoters(prev=>keepIfEqual(prev,v.error?null:v.data||{}));
          setBallotVotersError(v.error?v.error.message:'');
        })();
        const inboxTask=(async()=>{
          if(!(access.signedIn&&["gm","commissioner"].includes(access.role)&&targetSeason)){
            if(current())setInbox(prev=>keepIfEqual(prev,[]));
            return;
          }
          const m=await safe(()=>supabase.rpc("ssl_inbox",{season:targetSeason}));
          if(!current())return;
          if(m.error)publicErrors.push(m.error.message);
          else setInbox(prev=>keepIfEqual(prev,m.data||[]));
        })();
        await Promise.all([publicTask,awardsTask,privateTask,inboxTask]);
        if(current())setError(publicErrors.join(' '));
      }catch(e){if(current())setError(e.message||'Unable to refresh league data');}
    };
    const promise=run().finally(()=>{if(flight.current?.token===token)flight.current=null;});
    flight.current={token,promise};
    return promise;
  },[supabase,publicSupabase,access.signedIn,access.role,access.slot,selected]);
  useEffect(() => {
    refresh();
    const poll=()=>{if(document.visibilityState!=='hidden')refresh();};
    const t=setInterval(poll,8000);
    document.addEventListener('visibilitychange',poll);
    return () => {clearInterval(t);document.removeEventListener('visibilitychange',poll);refreshToken.current++;flight.current=null;};
  }, [refresh]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + serverOffsetMs.current), 1000);
    return () => clearInterval(t);
  }, []);
  async function act(operation, payload = {}, {onError} = {}) {
    if (busy) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await supabase.rpc("ssl_manage", {
        operation,
        season: season?.id || null,
        payload,
      });
      if (r.error) throw r.error;
      if (operation === "create") setSelected(r.data.id);
      await refresh({force:true});
      setNotice(
        operation === "result"
          ? "Project Rio report saved PRIVATELY. Lineups locked. Preview the saved box score, then choose RELEASE RESULTS PUBLICLY when ready."
          : operation === "add_player"
            ? "Player successfully added. Update your default lineup."
            : "Saved.",
      );
      return r.data || true;
    } catch (e) {
      setError(e.message);
      onError?.(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function savePreseasonReport(matchKey,report){
    if(busy||!season||access.role!=='commissioner')return false;
    setBusy(true);setError('');setNotice('');
    try{
      const r=await supabase.rpc('ssl_preseason_report_action',{
        target_season:season.id,target_match:matchKey,operation:'save',game_report:report});
      if(r.error)throw r.error;
      await refresh({force:true});setNotice('Preseason Project Rio report saved privately. The bracket and public statistics have NOT changed.');
      return true;
    }catch(e){setError(e.message);return false;}finally{setBusy(false);}
  }
  async function releasePreseasonReport(matchKey){
    if(busy||!season||access.role!=='commissioner')return false;
    setBusy(true);setError('');setNotice('');
    try{
      const r=await supabase.rpc('ssl_preseason_report_action',{
        target_season:season.id,target_match:matchKey,operation:'release'});
      if(r.error)throw r.error;
      await refresh({force:true});setNotice('Preseason game RELEASED. The bracket and player/team preseason stats are now public.');
      return true;
    }catch(e){setError(e.message);return false;}finally{setBusy(false);}
  }
  async function recordPreseasonResult(matchKey,scoreA,scoreB){
    if(busy||!season||access.role!=='commissioner')return false;
    setBusy(true);setError('');setNotice('');
    try{
      const r=await supabase.rpc('ssl_preseason_record',{
        target_season:season.id,target_match:matchKey,a_score:scoreA,b_score:scoreB
      });
      if(r.error)throw r.error;
      await refresh({force:true});setNotice('Preseason tournament result saved. The bracket has been reseeded.');
      return true;
    }catch(e){setError(e.message);return false;}finally{setBusy(false);}
  }
  async function clearPreseasonResult(matchKey){
    if(busy||!season||access.role!=='commissioner')return false;
    setBusy(true);setError('');setNotice('');
    try{
      const r=await supabase.rpc('ssl_preseason_clear',{target_season:season.id,target_match:matchKey});
      if(r.error)throw r.error;
      await refresh({force:true});setNotice('Preseason result cleared.');
      return true;
    }catch(e){setError(e.message);return false;}finally{setBusy(false);}
  }
  const myTeam = season?.teams?.find((t) => t.slot === Number(access.slot));
  return {
    seasons: visibleSeasons,
    season,
    selected,
    setSelected,
    inbox: access.signedIn ? inbox : [],
    error,
    notice,
    busy,
    ballotVoters,
    ballotVotersError,
    potw,
    now,
    act,
    refresh,
    recordPreseasonResult,
    clearPreseasonResult,
    preseasonPrivateReports: access.signedIn ? preseasonPrivateReports : [],
    savePreseasonReport,
    releasePreseasonReport,
    access: access.signedIn ? access : {role:'viewer',signedIn:false},
    myTeam,
    supabase,
    publicSupabase,
  };
}
export function SeasonSelector({ league }) {
  const { seasons, season, setSelected } = league;
  return seasons.length ? (
    <div className="season-selector">
      <label>
        SSL SEASON{" "}
        <select
          aria-label="SSL season"
          value={season?.id || ""}
          onChange={(e) => setSelected(e.target.value)}
        >
          {seasons.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {seasonPhaseLabel(s.status)}
            </option>
          ))}
        </select>
      </label>
    </div>
  ) : null;
}
export function SeasonFeedback({ league }) {
  return (
    <>
      {league.error && (
        <p className="inline-message season-error" role="alert">
          {league.error}
        </p>
      )}
      {league.notice && (
        <p className="season-saved" role="status">
          {league.notice}
        </p>
      )}
    </>
  );
}
export function SeasonWorkspace({ league, registeredTeams }) {
  const l = league,
    s = l.season,
    [newName, setNewName] = useState(""),
    [slots, setSlots] = useState([]),
    [draft, setDraft] = useState(""),
    [lotteryMins, setLotteryMins] = useState(20),
    [finish, setFinish] = useState({ champion: "", finalist: "" }),
    [tab, setTab] = useState("Season Setup");
  useEffect(
    () => setSlots(s?.teams?.map((t) => t.slot) || []),
    [s?.id, s?.teams?.length],
  );
  // Commissioner scheduling follows the current persisted league draft date.
  // The local input is prefilled for convenient adjustments, but is never
  // itself authoritative for the public Draft Room banner.
  useEffect(()=>{
    if (!s?.draftAt) {setDraft("");return;}
    const date=new Date(s.draftAt);
    if(!Number.isFinite(date.getTime()))return;
    const localDate=new Date(date.getTime()-date.getTimezoneOffset()*60000);
    setDraft(localDate.toISOString().slice(0,16));
    // Retain the saved lottery lead time when editing an existing date.
    const lottery=Date.parse(s.lotteryAt);
    if(Number.isFinite(lottery)){
      const minutes=Math.round((date.getTime()-lottery)/60000);
      if(minutes>=15&&minutes<=30)setLotteryMins(minutes);
    }
  },[s?.id,s?.draftAt,s?.lotteryAt]);
  const tabs = [
    "Season Setup",
    "Draft",
    "Schedule & Results",
    "Team Rosters",
    "Trades",
    "Extensions",
  ];
  return (
    <>
      <div className="subnav">
        {tabs.map((t) => (
          <button
            key={t}
            className={tab === t ? "active" : ""}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      <SeasonSelector league={l} />
      <SeasonFeedback league={l} />
      {tab === "Season Setup" && (
        <>
          <SeasonRuleControls league={l} />
          <Box title="SET UP A SEASON">
            <p>
              Creates the next season in preparation. Games do not start until
              you explicitly start the regular season.
            </p>
            <form
              className="season-form"
              onSubmit={async (e) => {
                e.preventDefault();
                if (
                  await l.act("create", {
                    name: newName || "S" + ((l.seasons[0]?.number || 0) + 1),
                  })
                )
                  setNewName("");
              }}
            >
              <label>
                Season name
                <input
                  maxLength={60}
                  value={newName}
                  placeholder={"S" + ((l.seasons[0]?.number || 0) + 1)}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </label>
              <button
                className="red-btn"
                disabled={
                  l.busy ||
                  l.seasons.some(
                    (s) => !["offseason", "archived"].includes(s.status),
                  )
                }
              >
                SET UP SEASON
              </button>
            </form>
          </Box>
          {s && (
            <>
              <Box title={`${s.name} · ${seasonPhaseLabel(s.status)}`}>
                <p>
                  Registered teams are managed in Team Setup. All 12 need a team name, home location, logo, and conference selection before you can schedule the draft.
                </p>
                <p role="status"><strong>{registeredTeams.length}/12 teams registered.</strong> {registeredTeams.length < 12 ? `Waiting on ${12-registeredTeams.length} more team${12-registeredTeams.length===1?'':'s'} before the commissioner can schedule the draft.` : 'All teams registered! Select all twelve and schedule the draft directly below.'}</p>
                {["setup", "poll"].includes(s.status) ? (
                  <>
                    <div className="season-team-checks">
                      {registeredTeams.map((t) => (
                        <label key={t.slot}>
                          <input
                            type="checkbox"
                            checked={slots.includes(t.slot)}
                            onChange={() =>
                              setSlots((x) =>
                                x.includes(t.slot)
                                  ? x.filter((i) => i !== t.slot)
                                  : [...x, t.slot],
                              )
                            }
                          />
                          {t.name}
                        </label>
                      ))}
                    </div>
                    <p>{slots.length}/12 selected · Supa: {registeredTeams.filter(t=>slots.includes(t.slot)&&t.conference==='supa').length}/6 · Galaxy: {registeredTeams.filter(t=>slots.includes(t.slot)&&t.conference==='galaxy').length}/6</p>
                    <button
                      className="red-btn"
                      disabled={l.busy}
                      onClick={() => l.act("teams", { slots })}
                    >
                      SAVE SEASON TEAMS
                    </button>
                  </>
                ) : (
                  <p>
                    {s.teams.length} teams · {s.baseDraftRounds || 12}-round
                    snake draft
                  </p>
                )}
              </Box>
              {["setup", "poll", "scheduled"].includes(s.status) && (
                <Box title="OFFICIAL DRAFT DATE & TIME">
                  <p>Only the commissioner chooses or changes the draft time. No franchise voting or poll is required.</p>
                  {s.draftAt && <p className="ssl-commissioner-scheduled-date">CURRENTLY SCHEDULED: <strong>{time(s.draftAt)}</strong></p>}
                  <form className="season-form" onSubmit={(e)=>{
                    e.preventDefault();
                    if(!draft)return;
                    l.act("schedule_draft",{
                      draftAt:iso(draft),
                      lotteryAt:new Date(new Date(draft).getTime()-lotteryMins*60000).toISOString(),
                    });
                  }}>
                    <label>
                      Official draft date and time
                      <input type="datetime-local" required value={draft} onChange={e=>setDraft(e.target.value)}/>
                    </label>
                    <label>
                      Lottery minutes before draft
                      <input type="number" min={15} max={30} required value={lotteryMins}
                        onChange={e=>setLotteryMins(Number(e.target.value))}/>
                    </label>
                    <button className="red-btn" disabled={l.busy || !draft || s.teams.length!==12 || !s.conferencesSet}>
                      {s.draftAt ? "UPDATE DRAFT DATE" : "SET DRAFT DATE"}
                    </button>
                    <p>The Draft Room displays your saved date and a countdown. Entry opens one hour before draft time; the lottery runs at its scheduled start and its official draw is never rerolled on refresh.</p>
                  </form>
                </Box>
              )}
              {s.status === "preseason" && (
                <Box title="PRESEASON">
                  <p>Complete the preseason tournament and publish the regular-season schedule. When all 11 preseason results are officially released and every team has a saved default lineup, SSL automatically begins the regular season. No dates or times are needed.</p>
                </Box>
              )}
              {s.status === "regular" && (
                <Box title="REGULAR SEASON">
                  <p>Upload Project Rio reports privately in Schedule &amp; Results, preview them, then release them when ready. After all 132 regular-season results are public, SSL moves to the postseason automatically.</p>
                </Box>
              )}
              {s.status === "postseason" && (
                <Box title="FINISH CHAMPIONSHIP SERIES">
                  <p>
                    Confirm only after the final championship game. This opens
                    the one-month extension window for player and Stadium
                    contracts. Each team shares three contracts across both.
                  </p>
                  <form
                    className="season-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      l.act("finish", {
                        ...finish,
                        endedAt: finish.endedAt
                          ? iso(finish.endedAt)
                          : undefined,
                      });
                    }}
                  >
                    {["champion", "finalist"].map((k) => (
                      <label key={k}>
                        {k === "champion" ? "Champion" : "Runner-up"}
                        <select
                          required
                          value={finish[k]}
                          onChange={(e) =>
                            setFinish({ ...finish, [k]: e.target.value })
                          }
                        >
                          <option value="">Choose team</option>
                          {teamsInLotteryOrder(s,s?.serverNow).map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                    <label>
                      Championship series end time (optional; defaults to latest
                      result posting)
                      <input
                        type="datetime-local"
                        value={finish.endedAt || ""}
                        onChange={(e) =>
                          setFinish({ ...finish, endedAt: e.target.value })
                        }
                      />
                    </label>
                    <button className="red-btn" disabled={l.busy}>
                      CONFIRM CHAMPIONSHIP END
                    </button>
                  </form>
                </Box>
              )}
              {["retention", "offseason"].includes(s.status) && (
                <SeasonCalendar league={l} />
              )}
            </>
          )}
        </>
      )}
      {tab === "Draft" && <Draft league={l} />}
      {tab === "Schedule & Results" && <Schedule league={l} commissioner />}
      {tab === "Team Rosters" && <RosterManager league={l} />}
      {tab === "Trades" && <Trades league={l} commissionerTools />}
      {tab === "Extensions" && <Extensions league={l} />}
    </>
  );
}
function TeamChooser({ s, value, onChange, label = "Team" }) {
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Choose team</option>
        {teamsInLotteryOrder(s,s?.serverNow).map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
}
function useActingTeam(l) {
  const [t, setT] = useState("");
  useEffect(() => setT(l.myTeam?.id || ""), [l.season?.id, l.myTeam?.id]);
  return [l.access.role === "commissioner" ? t : l.myTeam?.id, setT];
}
function draftCountdown(startsAt,now){
  const stamp=Date.parse(startsAt);
  if(!Number.isFinite(stamp))return null;
  const ms=Math.max(0,stamp-now);
  const seconds=Math.ceil(ms/1000);
  const days=Math.floor(seconds/86400);
  const hours=Math.floor((seconds%86400)/3600);
  const minutes=Math.floor((seconds%3600)/60);
  const secs=seconds%60;
  return {days,hours,minutes,seconds:secs,remaining:ms,
    display:[days?String(days)+'d':null,String(hours).padStart(2,'0'),String(minutes).padStart(2,'0'),String(secs).padStart(2,'0')].filter(Boolean).join(':')};
}
function DraftRoomEntrance({season,now,open,entered,onEnter,onLeave}){
  const remaining=draftCountdown(season?.draftAt,now);
  const lotteryStatus=lotteryProgress(season?.order?.length||0,season?.lotteryAt,now);
  const lotterySoon=['countdown','curtain-opening','final-countdown'].includes(lotteryStatus.phase);
  const lotteryDate=season?.lotteryAt;
  const hasDate=Boolean(season?.draftAt && remaining);
  const finished=Boolean(season && ['preseason','regular','postseason','retention','offseason','archived'].includes(season.status));
  const started=hasDate&&remaining.remaining===0;
  const status=!hasDate?'DATE NOT SCHEDULED':finished?'DRAFT COMPLETED':started?'DRAFT IN PROGRESS':'COUNTDOWN TO THE DRAFT';
  return <section className={'ssl-draft-room-gateway'+(entered?' ssl-gateway-inside':'')} aria-label="Official draft date and entry">
    <div className="ssl-draft-room-header">
      <span className="ssl-draft-room-kicker">SLUGGERS SUPA LEAGUE · OFFICIAL DRAFT ROOM</span>
      <h2>{status}</h2>
      <time className="ssl-draft-date-large" dateTime={season?.draftAt||undefined}>
        {hasDate?time(season.draftAt):'DATE AND TIME TO BE ANNOUNCED'}
      </time>
      {!entered&&<p>{open
        ? 'The Draft Room is open. Enter to view the live lottery, draft board and commissioner/GM chat.'
        : hasDate
          ? 'The room opens one hour before the scheduled draft. The live draft and chat are available after you enter.'
          : 'The commissioner will set the official draft date and time in Commissioner Tools.'}</p>}
    </div>
    <div className="ssl-draft-clock-section">
      {lotterySoon&&<div className="ssl-lottery-lobby-alert" role="status">
        <strong>LOTTERY STARTING SOON!</strong>
        <span>{lotteryStatus.phase==='countdown'
          ? lotteryCountdownClock(lotteryStatus.secondsToNext)+' TO LOTTERY TIME'
          :lotteryStatus.phase==='curtain-opening'?'CURTAINS OPENING…'
            :'3–2–1 · LOTTERY ABOUT TO BEGIN'}</span>
        {!entered&&<small>ENTER DRAFT ROOM TO WATCH THE LIVE SHOW</small>}
      </div>}
      {!lotterySoon&&lotteryDate&&!entered&&<span className="ssl-lottery-lobby-date">
        LOTTERY SHOW · {time(lotteryDate)}
      </span>}
      {hasDate&&remaining.remaining>0
        ? <><span className="ssl-draft-clock-caption">DRAFT BEGINS IN</span><strong className="ssl-draft-clock-count" role="timer">{remaining.display}</strong></>
        : <strong className="ssl-draft-clock-status">{finished?'DRAFT FINISHED':started?'DRAFT TIME':'AWAITING DATE'}</strong>}
      {!entered
        ? <button className="ssl-enter-draft-button" type="button" disabled={!open} onClick={onEnter}>
            {open?'ENTER DRAFT ROOM':'DRAFT ROOM LOCKED'}
          </button>
        : <button className="ssl-leave-draft-button" type="button" onClick={onLeave}>LEAVE DRAFT ROOM</button>}
    </div>
  </section>;
}
function Draft({ league: l }) {
  const s = l.season;
  const [enteredRoom,setEnteredRoom] = useState(false);
  useEffect(()=>{setEnteredRoom(false);},[s?.id]);
  // The official lottery is always derived from the shared server clock.
  // Arriving mid-draw joins the current ball, never starts a new simulation.
  const liveLottery = lotteryProgress(s?.order?.length || 0, s?.lotteryAt, l.now);
  // The scheduled lottery draw is performed server-side at lotteryAt. During
  // the opening ceremony, synchronize sooner than the normal 8-second poll
  // so everyone gets the real persisted ball order before the cage mixes.
  const needsDrawSync=Boolean(s?.id&&s?.lotteryAt&&!s?.order?.length&&
    Date.parse(s.lotteryAt)-l.now<=6000&&Date.parse(s.lotteryAt)-l.now>=-30000);
  useEffect(()=>{
    if(!needsDrawSync)return;
    l.refresh();
    const timer=setInterval(()=>l.refresh(),2500);
    return()=>clearInterval(timer);
  },[needsDrawSync,s?.id]);
  const [localReplay,setLocalReplay] = useState(null);
  const [replayElapsed,setReplayElapsed] = useState(0);
  const lotteryDetailsRef = useRef(null);
  const orderKey = (s?.order || []).join('|');
  // Replay is LOCAL only; it reads the persisted official order. No write,
  // draw, RNG, RPC or broadcast occurs when a user presses this button.
  const isReplaying = Boolean(localReplay && localReplay.seasonId === s?.id &&
    localReplay.lotteryAt === s?.lotteryAt && localReplay.orderKey === orderKey);
  const replayDuration = lotteryDuration(s?.order?.length || 0);
  useEffect(()=>{
    if(!isReplaying)return;
    const tick=()=>setReplayElapsed(Math.min(replayDuration,
      Math.max(0,performance.now()-localReplay.startPerf)));
    tick();
    const interval=setInterval(tick,75);
    return()=>clearInterval(interval);
  },[isReplaying,localReplay?.startPerf,replayDuration]);
  const lottery = isReplaying
    ? lotteryReplayProgress(s.order.length,replayElapsed)
    : liveLottery;
  const canReplay = s?.order?.length > 0 && liveLottery.phase === 'complete';
  const replayFinished = isReplaying && replayElapsed >= replayDuration;
  useEffect(()=>{
    if(!enteredRoom||!lotteryDetailsRef.current)return;
    if(['countdown','curtain-opening','final-countdown'].includes(liveLottery.phase))
      lotteryDetailsRef.current.open=true;
  },[enteredRoom,liveLottery.phase]);
  const beginReplay=()=>{
    if(!canReplay)return;
    if(lotteryDetailsRef.current)lotteryDetailsRef.current.open=true;
    setReplayElapsed(0);
    setLocalReplay({seasonId:s.id,lotteryAt:s.lotteryAt,orderKey,
      startPerf:performance.now()});
  };
  const stopReplay=()=>{setLocalReplay(null);setReplayElapsed(0);};
  const reveal = lottery.revealed;
  const resultsShown = lottery.phase === 'rolling' ? Math.max(0,reveal-1) : reveal;
  const drawRevealed=lotteryOrderReady(s,l.now); // Always use LIVE time; never the private replay time.
  const pickTimeTeams=orderedDraftPickTeams(s,l.now);
  // The pick clock and order are server-owned; this listener only catches a
  // returning GM up immediately instead of waiting for the 8s regular poll.
  useEffect(()=>{
    if(!s?.id)return;
    const catchUp=()=>{if(document.visibilityState==='visible' && typeof l.refresh==='function')l.refresh();};
    catchUp();
    document.addEventListener('visibilitychange',catchUp);
    window.addEventListener('focus',catchUp);
    return ()=>{
      document.removeEventListener('visibilitychange',catchUp);
      window.removeEventListener('focus',catchUp);
    };
  },[s?.id]);
  if (!s)
    return <section className="panel season-box">
      <h2>DRAFT DATE TO BE ANNOUNCED</h2>
      <p>The commissioner will set the season and official draft date in Commissioner Tools.</p>
    </section>;
  const open = ['drafting','preseason','regular','postseason','retention','offseason','archived'].includes(s.status) ||
    (s.draftAt && l.now >= new Date(s.draftAt).getTime() - 3600000),
    next = s.picks.length,
    owner = s.nextPick?.team,
    t = s.teams.find((t) => t.id === owner),
    mine = l.access.role === "commissioner" || l.myTeam?.id === owner;
  // The tab is only a waiting/entry page. No chat, picks or live lottery
  // are shown until the user explicitly enters during the open window.
  if(!open || !enteredRoom)return <DraftRoomEntrance season={s} now={l.now}
    open={Boolean(open)} entered={false} onEnter={()=>setEnteredRoom(true)}/>;
  return (
    <>
      <DraftRoomEntrance season={s} now={l.now} open={Boolean(open)}
        entered onLeave={()=>{setEnteredRoom(false);stopReplay();}}/>
      <DraftChat supabase={l.supabase} season={s} access={l.access}/>
      {s.status === 'drafting' && <div className="ssl-draft-rejoin" role="status">
        <div><strong>LIVE DRAFT · LEAVE AND REENTER ANYTIME</strong>
          <p>Your picks and the current turn are saved on the league server. There is no automatic pick timer. Return through Draft Room whenever your next pick comes up; the room reconnects to the latest selection.</p>
        </div>
        <button type="button" disabled={l.busy} onClick={()=>l.refresh()}>SYNC LIVE DRAFT</button>
      </div>}
      <Box
        title={
          s.status === "drafting"
            ? `ON THE CLOCK: ${t?.name || ""}`
            : [
                  "preseason",
                  "regular",
                  "postseason",
                  "retention",
                  "offseason",
                  "archived",
                ].includes(s.status)
              ? "DRAFT SUMMARY"
              : "DRAFT LOTTERY"
        }
      >
        <p>
          Draft begins {time(s.draftAt)} · lottery {time(s.lotteryAt)} ·{" "}
          {s.baseDraftRounds || 12} rounds · snake order (11 tradable player turns + one nontradable Stadium Pick unless the team retained its Stadium). Supplemental rounds
          fill teams below 11, skipping full teams.
        </p>
        {s.number===1&&<p className="ssl-lottery-fairness"><strong>Season 1: Equal odds for all 12 franchises.</strong> Every team begins with a 1-in-12 (8.3333%) chance of being drawn first. A drawn ball is removed, so each remaining team then has a 1-in-11 (9.0909%) chance for second. No franchise appears twice.</p>}
        {s.number>1 && <p>Returning-season lottery: 12th seed 55% · 11th 25% · 10th 15% · 9th 5% for first pick. Winners are removed before the next weighted draw. Seeds 8 through 1 receive picks 5 through 12, then the order snakes.</p>}
        {Boolean(s.lotteryAt) && <div className="ssl-lottery-playback-controls" aria-label="Official lottery playback">
          {!canReplay
            ? <div className="ssl-lottery-live-indicator"><span className="ssl-lottery-live-dot"/> {['waiting','countdown'].includes(liveLottery.phase)?'OFFICIAL LOTTERY PRE-SHOW · CURTAINS CLOSED': 'LIVE OFFICIAL LOTTERY'} · Synchronized to the server clock.</div>
            : <>
              <div className="ssl-lottery-playback-description">
                <strong>{isReplaying?'PERSONAL LOTTERY REPLAY':'OFFICIAL LOTTERY COMPLETE'}</strong>
                <span>{isReplaying
                  ? 'Watching the original saved draw from the beginning. This replay is visible only to you; everyone else stays on the official live results.'
                  : 'All 12 balls have been drawn. Replay the exact same result from the beginning on your own screen.'}</span>
              </div>
              <div className="ssl-lottery-playback-buttons">
                <button type="button" className="ssl-lottery-replay-button" onClick={beginReplay}>
                  {replayFinished?'REPLAY LOTTERY AGAIN':'REPLAY LOTTERY'}
                </button>
                {isReplaying&&<button type="button" className="ssl-lottery-return-button" onClick={stopReplay}>RETURN TO OFFICIAL RESULTS</button>}
              </div>
            </>}
        </div>}
        <details ref={lotteryDetailsRef} className="draft-order-details" defaultOpen={Boolean(s.order.length)>0 || ['scheduled','drafting'].includes(s.status)}>
          <summary>DRAFT ORDER · {s.order.length || 12} TEAMS</summary>
          {!s.lotteryAt||!s.teams?.length ? <p>Waiting for the commissioner to schedule the official lottery.</p> : <>
            <BingoLottery
              teams={s.teams}
              order={s.order}
              lottery={lottery}
              logoFor={path=>teamLogo(l.supabase,path)}
            />
            <div className="season-draft-order" aria-label="Official lottery order already announced">
              {s.order.slice(0,resultsShown).map((id,i)=>{
                const team=s.teams.find(t=>t.id===id);
                return <span key={id} className="lottery-result-team">
                  {team?.logoPath&&<img alt="" src={teamLogo(l.supabase,team.logoPath)}/>}
                  {i+1}. {team?.name}
                </span>;
              })}
            </div>
          </>}
        </details>
        {drawRevealed&&<DraftOrderBoard league={l}/>}
        {s.status === "drafting" && (
          <>
            <div className="pick-clock" aria-live="off">
              {clock(elapsed(s, l.now))}
              <small>{s.paused ? "TIMER PAUSED · PICKS STILL OPEN" : "PICK TIMER RUNNING · NO PICK DEADLINE"}</small>
            </div>
            <p>
              Round {s.nextPick?.round} · Pick {next + 1}
              {s.nextPick?.supplemental
                ? " · ROSTER FILL"
                : ` / ${12 * (s.baseDraftRounds || 12) - Object.values(s.retainedStadiums || {}).filter(v => v?.length).length} main-round picks${s.nextPick?.mustStage ? ' · STADIUM PICK REQUIRED' : ''}`}
            </p>
            {!mine && <p>Waiting for {t?.name} to pick. Browse the player pool below.</p>}
            {l.access.role === "commissioner" && (
              <button
                className="outline-btn"
                disabled={l.busy}
                onClick={() => l.act("pause")}
              >
                {s.paused ? "RESUME" : "PAUSE"} TIMER
              </button>
            )}
          </>
        )}
        {l.access.role === "commissioner" &&
          s.picks.length > 0 &&
          !s.tradingOpen &&
          ["drafting", "preseason"].includes(s.status) && (
            <button
              className="outline-btn"
              disabled={l.busy}
              onClick={() => {
                if (confirm("Undo the last pick so it can be corrected?"))
                  l.act("undo_pick");
              }}
            >
              CORRECT LAST PICK
            </button>
          )}
        {[
          "preseason",
          "regular",
          "postseason",
          "retention",
          "offseason",
          "archived",
        ].includes(s.status) && (
          <p>
            Draft complete. Review each roster below, then open GM Tools to
            save your starting nine, batting order, positions and bench.
          </p>
        )}
        <DraftPlayers league={l} />
      </Box>
      <DraftPickBoard season={s} />
      <Box title="PICK TIMES & RESULTS">
        <p className="ssl-lottery-pick-times-note">{drawRevealed
          ? 'Teams are ranked by their official Round 1 lottery positions. Pick counts and average times update live.'
          : 'The team list will reorder to the official lottery result once the final ball has been announced.'}</p>
        <div className="season-table">
          <table>
            <thead>
              <tr>
                <th>Team</th>
                <th>Picks</th>
                <th>Average pick time</th>
              </tr>
            </thead>
            <tbody>
              {pickTimeTeams.map(({team:t,lotteryPosition}) => {
                const p = s.picks.filter((p) => p.team === t.id);
                return (
                  <tr key={t.id}>
                    <td>{lotteryPosition&&<span className="ssl-lottery-ordinal" aria-label={'Lottery position '+lotteryPosition}>{lotteryPosition}</span>}{t.name}</td>
                    <td>{p.length}</td>
                    <td>
                      {p.length
                        ? clock(
                            p.reduce((n, p) => n + Number(p.seconds), 0) /
                              p.length,
                          )
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

      </Box>
      <Teams league={l} />
    </>
  );
}

function HeatingStatus({season,game,team,includeRecorded=false}) {
  const ids=heatingUpForSeason(season,{includeRecorded}).byGame[game.id]?.[team]||[];
  return <p className="heating-up-status"><strong>🔥 HEATING UP · Next-game players:</strong> {ids.length?ids.map(id=><span key={id}>{name(id)} <HeatMark playerId={id} inline/> · </span>):'None earned yet'} <small>Activated only after an officially released Game Score of {HEATING_UP_THRESHOLD}+.</small></p>;
}
function LineupEditor({ league: l, team, game, onDone }) {
  const s = l.season,
    initial = game?.lineups?.[team] || s.defaults?.[team],
    roster = rosterOf(s, team),
    normalizedSlots = () => positions.map((pos,i)=>{
      const saved=initial?.starters?.[i];
      const player=saved?.player==null?null:Number(saved.player);
      return {
        player:player!=null&&roster.includes(player)?player:"",
        position:saved?.position||pos,
      };
    }),
    [slots, setSlots] = useState(normalizedSlots);
  useEffect(
    () => setSlots(normalizedSlots()),
    [team, game?.id, JSON.stringify(initial), JSON.stringify(roster)],
  );
  const lineup = {
      starters: slots.map((x) => ({ ...x, player: Number(x.player) })),
      bench: roster.filter((p) => !slots.some((x) => Number(x.player) === p)),
    },
    valid = validLineup(s, team, lineup);
  return (
    <form
      className="season-lineup"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          await l.act(game ? "game_lineup" : "default_lineup", {
            team,
            game: game?.id,
            lineup,
          })
        )
          onDone?.();
      }}
    >
      <h3>{game ? "GAME LINEUP" : "DEFAULT LINEUP"}</h3>
      <p>Rows are the batting order. Assign every fielding position once.</p>
      <p className="priority-lineup-help"><strong>Pitcher change priority:</strong> P1P captains first, eligible P2P pitchers next, otherwise random. This is an SSL planning guide; this website does not change Dolphin AI.</p>
      {slots.map((x, i) => (
        <div className="lineup-row" key={i}>
          <b>{i + 1}</b>
          <select
            aria-label={`Batter ${i + 1}`}
            required
            value={x.player ?? ""}
            onChange={(e) =>
              setSlots((a) =>
                a.map((v, j) =>
                  j === i ? { ...v, player: Number(e.target.value) } : v,
                ),
              )
            }
          >
            <option value="">Choose player</option>
            {roster.map((p) => (
              <option key={p} value={p}>
                {name(p)}
              </option>
            ))}
          </select>
          {x.player!==""&&x.player!=null&&<HeatMark playerId={x.player} inline/>}
          <select
            aria-label={`Position ${i + 1}`}
            value={x.position}
            onChange={(e) =>
              setSlots((a) =>
                a.map((v, j) =>
                  j === i ? { ...v, position: e.target.value } : v,
                ),
              )
            }
          >
            {positions.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </div>
      ))}
      {game ? <HeatingStatus season={s} game={game} team={team} includeRecorded={false}/> : <p className="heating-up-help">Players become starred automatically for their next team game after earning an SSL custom Game Score of {HEATING_UP_THRESHOLD} or higher. No coins, tiers, or manual star selection.</p>}
      <h4>BENCH</h4>
      <p>
        {lineup.bench.length
          ?lineup.bench.map((id,i)=><React.Fragment key={id}>{i>0?' · ':''}{name(id)} <HeatMark playerId={id} inline/></React.Fragment>)
          :"Choose all nine starters first."}
      </p>
      <button className="red-btn" disabled={l.busy || !valid}>
        SAVE {game ? "GAME" : "DEFAULT"} LINEUP
      </button>
      {game && (
        <button
          type="button"
          className="outline-btn"
          disabled={l.busy || !validLineup(s, team, s.defaults?.[team])}
          onClick={async () => {
            if (
              await l.act("game_lineup", {
                team,
                game: game.id,
                useDefault: true,
              })
            )
              onDone?.();
          }}
        >
          USE DEFAULT LINEUP
        </button>
      )}
    </form>
  );
}

function OpponentScout({season,team,game}){
  const other=String(game.home)===String(team)?game.away:game.home;
  const opponent=season.teams.find(t=>String(t.id)===String(other));
  const opponentName=opponent?.name||'Opponent';
  const match=matchupDisplay(season,game);
  const scouting=opponentScouting(season,game,other);
  const prior=scouting?.previous;
  const confirmed=scouting?.lineup;
  const roster=rosterOf(season,other);
  return <aside className="ssl-scouting-panel" aria-label={'Matchup scouting for '+opponentName}>
    <h4>YOUR UPCOMING MATCHUP</h4>
    <p className="ssl-scouting-context">{match.awayName} @ {match.homeName}</p>
    <p><strong>{String(game.home)===String(team)?'HOME':'AWAY'} GAME</strong> · {match.stadium || 'Stadium TBD'}{game.week?' · WEEK '+game.week:''}</p>
    <p>Your opponent is <strong>{opponentName}</strong>. Their planned lineup for this upcoming game stays private.</p>
    <h4>{opponentName.toUpperCase()} · CURRENT ROSTER ({roster.length})</h4>
    <div className="ssl-scouting-roster">{roster.map(id=><span key={id}>{name(id)}</span>)}</div>
    <h4>LAST LINEUP USED</h4>
    {prior&&confirmed?<><p>From their most recently completed match against {season.teams.find(t=>String(t.id)===String(prior.home===other?prior.away:prior.home))?.name||'an opponent'}.</p>
      <ol className="ssl-scouting-lineup">{confirmed.starters.map((p,i)=><li key={i}>{name(p.player)} · {p.position}</li>)}</ol>
      <p><strong>Bench:</strong> {(confirmed.bench||[]).map(name).join(' · ')||'None recorded'}</p>
    </>:<p>No confirmed previous-game lineup is available yet. A future submitted lineup is never shown here.</p>}
  </aside>;
}

export function RosterManager({ league: l, focus=null }) {
  const s=l.season;
  const [team,setTeam]=useActingTeam(l);
  const [editDefault,setEditDefault]=useState(false);
  const [editingGame,setEditingGame]=useState(null);
  const fixtureWeeksRef=useRef(null);
  useEffect(()=>{setEditDefault(false);setEditingGame(null)},[s?.id,team]);
  useEffect(()=>{
    if(!focus||!team||!s)return;
    if(focus.focus==='game'&&teamGameLineups(s,team).some(g=>String(g.id)===String(focus.gameId))){setEditingGame(focus.gameId);setEditDefault(false)}
    if(focus.focus==='default'){setEditDefault(true);setEditingGame(null)}
    const id=focus.focus==='game'?'ssl-game-lineup-'+focus.gameId:focus.focus==='default'?'ssl-default-lineup':'ssl-roster-players';
    const frame=requestAnimationFrame(()=>{
      const target=document.getElementById(id);
      target?.closest('details.ssl-collapsible-week')?.setAttribute('open','');
      target?.scrollIntoView({behavior:'smooth',block:'start'});
    });
    return ()=>cancelAnimationFrame(frame);
  },[focus?.requestId,team,s?.id]);
  if(!s)return <Box title="ROSTER"><p>No season has been created yet. Team rosters will appear after the draft starts.</p></Box>;
  const chosen=s.teams.find(t=>t.id===team);
  const roster=team?rosterOf(s,team):[];
  const playable=['preseason','regular','postseason','retention'].includes(s.status)&&!s.offseasonTrading;
  const canEditDefault=playable && roster.length>=11;
  const hasDefault=team&&validLineup(s,team,s.defaults?.[team]);
  const fixtures=team?teamGameLineups(s,team):[];
  const fixtureWeeks=groupScheduleWeeks(fixtures.filter(g=>g.stage!=='cancelled'));
  const firstFixtureWeek=firstExpandedWeek(fixtureWeeks,g=>gameLineupIsEditable(s,team,g));
  const ready=fixtures.filter(g=>gameLineupIsEditable(s,team,g));
  const defaultLineup=s.defaults?.[team];
  const defaultView=team?defaultLineupRosterView(s,team):null;
  return <>
    {l.access.role==='commissioner'&&<Box title="COMMISSIONER · ALL TEAM LINEUPS">
      <p>Select any franchise to edit its default lineup or one of its upcoming game lineups. Your changes use the same Schedule records as GM submissions.</p>
      <TeamChooser s={s} value={team} onChange={setTeam} label="Manage franchise roster"/>
    </Box>}
    {!chosen?<Box title="ROSTER"><p>{l.access.role==='commissioner'?'Choose a team above to manage its roster.':'Your franchise will appear once the commissioner adds it to Season 1.'}</p></Box>:<>
      <div id="ssl-roster-players" className="ssl-roster-notification-focus"><Box title={`${chosen.name.toUpperCase()} · ROSTER`}>
        <p><strong>{roster.length} players</strong> · {hasDefault?'Default lineup saved':'Default lineup not saved yet'} · {seasonPhaseLabel(s.status)}</p>
        {roster.length===0?<p>Players will appear as they are drafted.</p>:<div className="roster-manager-players">{roster.map(id=><div key={id} className="roster-manager-player"><Player id={id} seasons={l.seasons}/></div>)}</div>}
      </Box></div>
      <Box title="NEXT SEASON DRAFT PICKS">
        <NextSeasonDraftPicks season={s} teamId={team} supabase={l.supabase}/>
      </Box>
      <div id="ssl-default-lineup" className="ssl-roster-notification-focus"><Box title="DEFAULT LINEUP">
        <p>This lineup is the fallback for every game until you submit a specific game lineup. Changes here do not overwrite a game lineup already submitted.</p>
        {roster.length<11?<p><strong>Draft or acquire at least 11 players before saving a default lineup.</strong></p>:<>
          {defaultLineup&&!editDefault&&<div className="roster-lineup-summary">
            <h3>{hasDefault?"CURRENT DEFAULT BATTING ORDER":"DEFAULT LINEUP INCOMPLETE — UPDATE REQUIRED"}</h3>
            {defaultView.starters.map((p,i)=><p key={i}><strong>{i+1}.</strong> {p.player==null?<strong>OPEN — SELECT PLAYER</strong>:<Player id={p.player} seasons={l.seasons}/>} · {p.position}</p>)}
            <p><strong>Bench:</strong> {defaultView.bench.map(name).join(" · ")||"None"}</p>
            {!!defaultView.unassigned.length&&<p><strong>Unassigned players:</strong> {defaultView.unassigned.map(name).join(" · ")}</p>}
            {!hasDefault&&<p>Roster changes have left positions open. A new complete default lineup must be saved before it can be used.</p>}
          </div>}
          {!canEditDefault?<p>Default-lineup editing opens after the draft and closes during the offseason.</p>:<>
            <button type="button" className="outline-btn" onClick={()=>setEditDefault(v=>!v)} aria-expanded={editDefault}>{editDefault?'CANCEL DEFAULT LINEUP EDIT':l.access.role==='commissioner'?'EDIT TEAM DEFAULT LINEUP':'EDIT MY DEFAULT LINEUP'}</button>
            {!hasDefault&&!editDefault&&<p>Click the button above to create the required default lineup.</p>}
            {editDefault&&<LineupEditor key={s.id+':'+team+':default'} league={l} team={team} onDone={()=>setEditDefault(false)}/>}
          </>}
        </>}
      </Box></div>
      <Box title="UPCOMING GAME LINEUPS">
        <p>Select a scheduled game, then submit the nine starters, batting order, defensive positions and bench. Your saved lineup appears automatically in Schedule and replaces the default for that matchup only. You may edit it again until the game is locked by its result upload.</p>
        {!s.schedulePublished?<p><strong>The commissioner must publish the schedule before game-specific lineups can be submitted.</strong></p>:!fixtures.length?<p>No scheduled games for this franchise yet.</p>:<>
          <div className="ssl-week-collection" ref={fixtureWeeksRef}>
            <ScheduleWeekControls containerRef={fixtureWeeksRef}/>
            {fixtureWeeks.map(group=><ScheduleWeekGroup key={group.key} group={group} initiallyOpen={group.key===firstFixtureWeek}>
              {group.games.map(g=>{
            const editable=gameLineupIsEditable(s,team,g);
            const opponent=s.teams.find(t=>t.id===(g.away===team?g.home:g.away));
            const existing=effectiveGameLineup(s,team,g);
            const active=editingGame===g.id;
            return <section className="roster-fixture ssl-roster-notification-focus" id={'ssl-game-lineup-'+g.id} key={g.id}>
              <div className="roster-fixture-heading">
                <div><h3>{g.away===team?'VS':'AT'} {opponent?.name||'Opponent'}</h3>
                <p>{g.week?'WEEK '+g.week+' · ':''}{g.stage.toUpperCase()} · <strong>{gameLineupSubmissionStatus(s,team,g).label}</strong></p></div>
                {editable&&<button type="button" className="outline-btn" aria-expanded={active} onClick={()=>setEditingGame(active?null:g.id)}>{active?'CLOSE EDITOR':g.lineups?.[team]?'EDIT GAME LINEUP':'SUBMIT GAME LINEUP'}</button>}
              </div>
              {!active&&existing?.starters?.length>0&&<details><summary>VIEW LINEUP ON SCHEDULE</summary>{existing.starters.map((p,i)=><p key={i}>{i+1}. {name(p.player)} · {p.position}</p>)}<p><strong>Bench:</strong> {existing.bench?.map(name).join(' · ')||'None'}</p></details>}
              {active&&editable&&<><OpponentScout season={s} team={team} game={g}/><LineupEditor key={s.id+':'+team+':'+g.id} league={l} team={team} game={g} onDone={()=>setEditingGame(null)}/></>}
              {!editable&&<p className="roster-lock-status">{g.stage==='recorded'||g.stage==='final'||g.lockedAt?'Lineup locked after result upload.':'Lineup edits are unavailable for this game.'}</p>}
            </section>;
              })}
            </ScheduleWeekGroup>)}
          </div>
        </>}
      </Box>
    </>}
  </>;
}
function MyTeam({league:l}){
  return <RosterManager league={l}/>;
}

function Teams({ league: l, initialTab='Franchises' }) {
  const s = l.season;
  const [tab,setTab]=useState(initialTab==='Power Rankings'?'Power Rankings':'Franchises');
  const rankingsVisible=preseasonReady(s);
  const records = new Map(standings(s).map(t=>[t.id,t]));
  return (<>
    {rankingsVisible&&<div className="subnav" role="tablist" aria-label="Team tabs">
      {['Franchises','Power Rankings'].map(t=><button type="button" key={t}
        role="tab" aria-selected={tab===t} className={tab===t?'active':''}
        onClick={()=>setTab(t)}>{t}</button>)}
    </div>}
    {rankingsVisible&&tab==='Power Rankings'?<PowerRankings season={s} supabase={l.supabase}/>:
    <div className="season-team-columns">
      {[0, 1].map((col) => (
        <div key={col}>
          {teamsInLotteryOrder(s,s?.serverNow)
            .filter((_,i)=>i%2===col)
            .map((t)=>{
              const view=defaultLineupRosterView(s,t.id);
              return (
                <details className="panel season-team" key={t.id}>
                  <summary>
                    <span className="season-team-head">
                      <span className="season-team-identity">
                        {t.logoPath&&<img alt="" width="35" height="35"
                          style={{objectFit:"contain"}} src={teamLogo(l.supabase,t.logoPath)}/>}
                        <span className="season-team-name">{t.name}</span>
                      </span>
                      <span className="season-team-record" title="Overall regular-season wins and losses">
                        RECORD · {records.get(t.id)?.wins??0}–{records.get(t.id)?.losses??0}
                      </span>
                    </span>
                    <small><ConferenceMark id={t.conference} size={29}/>
                      {conferences[t.conference]||"Conference pending"} · {rosterOf(s,t.id).length} players
                      {" · "}{view.valid?"DEFAULT READY":"DEFAULT REQUIRED"}
                    </small>
                  </summary>
                  {(s.defaults?.[t.id]?.starters?.length>0||rosterOf(s,t.id).length>=11)&&
                    view.starters.map((entry,index)=>(
                    <div className="roster-line" key={index}>
                      <b>{index+1}</b>
                      {entry.player==null?<strong>OPEN — SELECT PLAYER</strong>:
                        <Player id={entry.player} seasons={l.seasons}/>}
                      <span>{entry.position}</span>
                    </div>
                  ))}
                  <h4>BENCH</h4>
                  {view.bench.map(id=><div key={id}><Player id={id} seasons={l.seasons}/></div>)}
                  {!!view.unassigned.length&&<>
                    <h4>UNASSIGNED PLAYERS</h4>
                    {view.unassigned.map(id=><div key={id}><Player id={id} seasons={l.seasons}/></div>)}
                  </>}
                  {!view.valid&&rosterOf(s,t.id).length>=11&&
                    <p className="season-lineup-warning">Default lineup incomplete — the GM must save a new one.</p>}
                </details>
              );
            })}
        </div>
      ))}
    </div>}
  </>);
}
function ScheduleMatchupHeading({season,game}){
  const display=matchupDisplay(season,game);
  return <div className="ssl-matchup-card">
    <h3 className="ssl-matchup-heading" aria-label={display.awayName+" at "+display.homeName}>
      <span className="ssl-matchup-side ssl-matchup-away">
        <span className="ssl-matchup-team-name">{display.awayName}</span>
        <span className="ssl-matchup-side-label">AWAY</span>
      </span>
      <span className="ssl-matchup-at" aria-hidden="true">@</span>
      <span className="ssl-matchup-side ssl-matchup-home">
        <span className="ssl-matchup-team-name">{display.homeName}</span>
        <span className="ssl-matchup-side-label">HOME</span>
      </span>
    </h3>
    <p className="ssl-matchup-venue-line">
      <span className="ssl-matchup-stadium">{display.stadium || "HOME STADIUM TBD"}</span>
      {supportsStadiumVariant(display.stadium)&&<>
        <span className="ssl-matchup-separator" aria-hidden="true">•</span>
        <span className={matchupStadiumVariant(season,game)?'ssl-matchup-variant':'ssl-matchup-variant unset'}>
          {matchupStadiumVariant(season,game)?.toUpperCase()||'DAY/NIGHT TBD'}
        </span>
      </>}

    </p>
  </div>;
}
function Schedule({ league: l, commissioner = false }) {
  const s = l.season,
    [form, setForm] = useState({ away: "", home: "", label: "" }),
    [editing, setEditing] = useState(null),
    [reportGame, setReportGame] = useState(null),
    [boxGameId, setBoxGameId] = useState(null),
    [team, setTeam] = useActingTeam(l);
  const weekListRef=useRef(null);
  const closeBox=useCallback(()=>setBoxGameId(null),[]);
  if (!s)
    return (
      <Box title="SCHEDULE">
        <p>No season has been set up.</p>
      </Box>
    );
  const admin = commissioner && l.access.role === "commissioner",
    games = [...s.games].sort((a,b)=>
      (a.phase==='regular'?0:1)-(b.phase==='regular'?0:1)||
      Number(a.week||999)-Number(b.week||999)||
      (a.startsAt?new Date(a.startsAt).getTime():0)-(b.startsAt?new Date(b.startsAt).getTime():0)||
      String(a.id).localeCompare(String(b.id))
    );
  const weekGroups=groupScheduleWeeks(games);
  const expandedWeek=firstExpandedWeek(weekGroups);
  const selectedBoxGame=boxGameId==null?null:s.games.find(g=>String(g.id)===String(boxGameId));
  const currentBoxScore=selectedBoxGame?seasonBoxScore(s,selectedBoxGame.stage==='recorded'&&admin
    ?{...selectedBoxGame,stage:'final',label:'COMMISSIONER PRIVATE PREVIEW · '+(selectedBoxGame.label||'GAME REPORT')}
    :selectedBoxGame):null;
  const selectedReportGame=reportGame==null?null:s.games.find(g=>String(g.id)===String(reportGame));
  return (
    <>
      <SeasonCalendar league={l} />
      {admin && <ScheduleGenerator league={l} />}
      {admin && s.status === "postseason" && <PlayoffPanel league={l} />}
      {admin && (
        <Box title="ENTER & PUBLISH SCHEDULE">
          <form
            className="season-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await l.act("schedule", {
                  ...form,
                  startsAt: null,
                })
              )
                setForm({ ...form, label: "" });
            }}
          >
            {s.status === "postseason" && (
              <label>
                Playoff series
                <select
                  required
                  value={form.seriesId || ""}
                  onChange={(e) => {
                    const x = s.playoffSeries.find(
                      (x) => x.id === e.target.value,
                    );
                    const number =
                      s.games.filter((g) => g.seriesId === x?.id).length + 1;
                    setForm({
                      ...form,
                      seriesId: x?.id || "",
                      playoffRound: x?.round,
                      home: number % 2 ? x?.high : x?.low,
                      away: number % 2 ? x?.low : x?.high,
                      label: `${x?.round} · Game ${number}`,
                    });
                  }}
                >
                  <option value="">Choose series</option>
                  {(s.playoffSeries || [])
                    .filter((x) => !x.winner)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {s.teams.find((t) => t.id === x.high)?.name} vs{" "}
                        {s.teams.find((t) => t.id === x.low)?.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <div className="season-inline">
              <TeamChooser
                s={s}
                value={form.away}
                onChange={(v) => setForm({ ...form, away: v })}
                label="Away team"
              />
              <TeamChooser
                s={s}
                value={form.home}
                onChange={(v) => setForm({ ...form, home: v })}
                label="Home team"
              />
            </div>

            {s.status === "postseason" && (
              <label>
                Playoff round
                <select
                  aria-label="Playoff round"
                  value={form.playoffRound || "quarterfinal"}
                  onChange={(e) =>
                    setForm({ ...form, playoffRound: e.target.value })
                  }
                >
                  <option value="quarterfinal">Quarterfinals · top 8</option>
                  <option value="semifinal">Semifinals</option>
                  <option value="final">Finals</option>
                </select>
              </label>
            )}
            <label>
              Series / game label
              <input
                value={form.label}
                maxLength={80}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                placeholder="Week 1 · Game 1 / Championship Game 3"
              />
            </label>
            <button
              className="red-btn"
              disabled={l.busy || !form.away || !form.home}
            >
              ADD GAME
            </button>
            <button
              type="button"
              className="outline-btn"
              disabled={l.busy || !s.games.length || s.schedulePublished}
              onClick={() => l.act("publish_schedule")}
            >
              {s.schedulePublished?'SCHEDULE PUBLISHED':'PUBLISH MATCHUPS PUBLICLY'}
            </button>
          </form>
          <p>
            {s.schedulePublished
              ? "The weekly matchups are public. Uploaded game reports stay private until officially released."
              : "Publish the weekly matchups without any dates or times."}
          </p>
        </Box>
      )}
      {admin && (
        <TeamChooser
          s={s}
          value={team}
          onChange={setTeam}
          label="Manage lineup on behalf of team"
        />
      )}
      {!s.schedulePublished && !admin ? (
        <Box title="SCHEDULE NOT PUBLISHED">
          <p>The commissioner is preparing the schedule.</p>
        </Box>
      ) : (
        <div className="ssl-week-collection" ref={weekListRef}>
          <ScheduleWeekControls containerRef={weekListRef}/>
          {weekGroups.map(group=><ScheduleWeekGroup key={group.key} group={group} initiallyOpen={group.key===expandedWeek} after={group.key==='regular:11'?<AllstarSchedule season={s}/>:null}>
            {group.games.map(g=><section key={g.id} className="panel season-game" id={'ssl-schedule-game-'+g.id} style={{scrollMarginTop:125}}>
            <div>
              <small className="ssl-matchup-week-label">
                {g.postponed ? "POSTPONED · " : ""}
                {g.label || g.phase}
              </small>
              {g.stage === "final" ? (
                <button type="button" className="ssl-schedule-box-trigger"
                  aria-label={'Open full box score for '+(s.teams.find(t=>t.id===g.away)?.name||'away')+' at '+(s.teams.find(t=>t.id===g.home)?.name||'home')}
                  onClick={()=>setBoxGameId(g.id)}>
                  <ScheduleMatchupHeading season={s} game={g}/>
                  <p className="matchup-conference"><ConferenceMark id={s.teams.find(t=>t.id===g.home)?.conference} size={19}/> {matchupType(s,g)}</p>
                  <strong className="ssl-schedule-final-score">FINAL · {g.result.scores[g.away]} – {g.result.scores[g.home]}</strong>
                  <span className="ssl-schedule-box-hint">VIEW FULL BOX SCORE ›</span>
                </button>
              ):(
                <>
                  <ScheduleMatchupHeading season={s} game={g} />
                  <p className="matchup-conference"><ConferenceMark id={s.teams.find(t=>t.id===g.home)?.conference} size={19}/> {matchupType(s,g)}</p>
                  <strong>{g.stage === "recorded"
                    ? "PRIVATE REPORT SAVED · NOT RELEASED · LINEUPS LOCKED"
                    : g.stage.toUpperCase()}</strong>
                </>
              )}
              {g.announcement && <p>{g.announcement}</p>}
              {g.youtubeUrl && (
                <a href={g.youtubeUrl} target="_blank" rel="noreferrer">
                  Watch on Supa League TV
                </a>
              )}
            </div>
            {team &&
              [g.away, g.home].includes(team) &&
              (g.stage === "scheduled" || g.stage === "live") &&
              !g.lockedAt && (
                <button
                  className="outline-btn"
                  onClick={() => setEditing(editing === g.id ? null : g.id)}
                >
                  {g.lineups[team] ? "EDIT SUBMITTED" : "SUBMIT"} LINEUP
                </button>
              )}

            {admin && (
              <div className="season-inline">
                <button
                  className="red-btn"
                  disabled={
                    l.busy || !["regular", "postseason"].includes(s.status)
                  }
                  onClick={() =>
                    setReportGame(reportGame === g.id ? null : g.id)
                  }
                >
                  {g.stage==="recorded"
                    ? "REPLACE PRIVATE REPORT"
                    : g.stage==="final"
                      ? "CORRECT RELEASED REPORT"
                      : "UPLOAD PROJECT RIO XLSX / ODS"}
                </button>
                {g.stage==='recorded'&&g.result?.scores&&<>
                  <button type="button" className="outline-btn" onClick={()=>setBoxGameId(g.id)}>
                    PREVIEW SAVED PRIVATE BOX SCORE
                  </button>
                  <button type="button" className="red-btn" disabled={l.busy}
                    onClick={()=>{if(confirm("Release this saved Project Rio game report publicly? This updates standings, player stats and Heating Up."))l.act("release_result",{game:g.id})}}>
                    RELEASE RESULTS PUBLICLY
                  </button>
                </>}
                {!["final", "cancelled"].includes(g.stage) && (
                  <BroadcastControls league={l} game={g} />
                )}
                {['recorded','final'].includes(g.stage)&&
                  <GameStoryEditor key={g.id} league={l} game={g}/>}
                <details>
                  <summary>VIEW LINEUPS & SUBMISSION STATUS</summary>
                  {[g.away, g.home].map((id) => {
                    const status=gameLineupSubmissionStatus(s,id,g);
                    const lineup=effectiveGameLineup(s,id,g);
                    return <section key={id} className="ssl-commissioner-lineup-team">
                      <h4>{s.teams.find((t) => t.id === id)?.name}</h4>
                      <div className={'ssl-lineup-submission-status ssl-lineup-status-'+status.kind} role="status">
                        <strong>{status.label}</strong>
                        <p>{status.detail}</p>
                        {status.at&&<small>Recorded: {time(status.at)}</small>}
                      </div>
                      <HeatingStatus season={s} game={g} team={id} includeRecorded={false}/>
                      {lineup?.starters?.map((p,i)=><p key={i}>{i+1}. {name(p.player)} · {p.position}</p>)}
                      <p><strong>Bench:</strong> {lineup?.bench?.map(name).join(' · ')||'No bench players'}</p>
                    </section>;
                  })}
                </details>
              </div>
            )}
            {editing === g.id && team && (
              <LineupEditor
                key={g.id + team}
                league={l}
                team={team}
                game={g}
                onDone={() => setEditing(null)}
              />
            )}
            </section>)}
          </ScheduleWeekGroup>)}
        </div>
      )}
      {admin&&selectedReportGame&&<RioReportDialog title="PROJECT RIO · GAME FILE REVIEW"
        subtitle={(s.teams.find(t=>t.id===selectedReportGame.away)?.name||'Away')+' @ '+(s.teams.find(t=>t.id===selectedReportGame.home)?.name||'Home')}
        onClose={()=>setReportGame(null)}>
        <ReportImport key={selectedReportGame.id} league={l} game={selectedReportGame}
          onDone={()=>setReportGame(null)}/>
      </RioReportDialog>}
      {currentBoxScore&&<GameBoxScore key={currentBoxScore.id} game={currentBoxScore} onClose={closeBox}/>}
    </>
  );
}
function ReportImport({ league: l, game, onDone }) {
  const [preview, setPreview] = useState(null),
    [awayLabel, setAwayLabel] = useState(""),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  const autoMvp = useMemo(()=>{
    try{return preview&&automaticReportMvp(preview,awayLabel)}catch{return null}
  },[preview,awayLabel]);
  // Build the exact outgoing report once, before permitting submission.
  // The same report powers the fully tabbed private box-score preview.
  const review=useMemo(()=>{
    if(!preview?.rows?.length||!autoMvp ||
      preview.rows.some(r=>!r.chosen)||preview.pitch.some(r=>!r.chosen))
      return {report:null,box:null,error:null};
    try{
      const report=buildReport(preview,awayLabel,
        {...l.season,rosters:game.frozenRosters||l.season.rosters},game,pool,autoMvp);
      return {report,box:previewPrivateGameBoxScore(l.season,game,report),error:null};
    }catch(e){return {report:null,box:null,error:e.message};}
  },[preview,awayLabel,autoMvp,l.season,game]);
  return (
    <div className="report-import">
      <h3>PROJECT RIO RESULT REVIEW</h3>
      <p>
        Upload an ODS or XLSX Project Rio file. The 12 generic in-game logos/team names
        automatically identify their SSL franchises. Review ambiguous player/Mii rows.
        Add an "Item Score" column to the Stats worksheet. The site
        automatically scores batting, defense and pitching, adds Item Score
        (blank means 0), automatically awards +10 MVP points to the highest-scoring player on the winning team, and grants
        Heating Up at {HEATING_UP_THRESHOLD}+. Pitching receives +3 per
        inning pitched (including partial innings), +15 per strikeout,
        +0.5 per strike, +0.25 per pitch, -3 per earned run, -8 per
        HR allowed, -0.25 per hit allowed, -2 per walk allowed, -2 per
        bean ball, and +20 for a complete game without a solo shutout.
        Pitchers with 3+ innings earn a nonstacking bonus for earned
        runs allowed: 0 = +12, 1 = +10, 2 = +8, 3 = +6.
        A solo-pitcher shutout earns +30 pitching Game Points instead
        of the +20 complete-game points; a combined shutout shares
        the same 30 points proportionally by innings pitched.
        Solo and combined shutouts are recorded separately under Pitching Stats.
        Rio provides innings and strikes automatically. Corrected reports
        replace prior totals and hot streak results.
      </p>
      <input
        type="file"
        accept=".ods,.xlsx"
        aria-label="Project Rio ODS or XLSX"
        disabled={loading}
        onChange={async (e) => {
          if (!e.target.files[0]) return;
          setLoading(true);
          setError("");
          try {
            const p = await readRio(
              e.target.files[0],
              { ...l.season, rosters: game.frozenRosters || l.season.rosters },
              game,
              pool,
            );
            setPreview(p);
            setAwayLabel(p.labels[0]);
          } catch (e) {
            setError(e.message);
          } finally {
            setLoading(false);
          }
        }}
      />
      {loading && <p>Reading report…</p>}
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <label>
            Away team’s label in the report
            <select
              value={awayLabel}
              onChange={(e) => setAwayLabel(e.target.value)}
            >
              {preview.labels.map((label) => (
                <option key={label}>{label}</option>
              ))}
            </select>
          </label>
          <div className="season-table">
            <table>
              <thead>
                <tr>
                  <th>Rio player</th>
                  <th>Report team</th>
                  <th>Item Score</th><th>Calculated Game Score</th>
                  <th>SSL player</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r, i) => {
                  const team = r.label === awayLabel ? game.away : game.home;
                  return (
                    <tr key={i}>
                      <td>{r.player}</td>
                      <td>{r.label}</td>
                      <td>{r.itemscore === '' ? 0 : r.itemscore ?? 0}</td>
                      <td>{(() => {try{const score=previewCustomGameScore(preview,r,autoMvp);
                        return <><strong>{score.gameScore}</strong>{score.heatingUp?' ★':''}</>;
                      }catch(e){return <span title={e.message}>Check stats</span>}})()}</td>
                      <td>
                        <select
                          aria-label={`Map ${r.player} row ${r.row}`}
                          value={r.chosen}
                          onChange={(e) =>
                            setPreview((p) => ({
                              ...p,
                              rows: p.rows.map((x, j) =>
                                j === i
                                  ? { ...x, chosen: Number(e.target.value) }
                                  : x,
                              ),
                            }))
                          }
                        >
                          <option value="">Choose player</option>
                          {(
                            game.frozenRosters?.[team] ||
                            rosterOf(l.season, team)
                          ).map((id) => (
                            <option key={id} value={id}>
                              {name(id)}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <h4>REVIEW PITCHERS</h4>
          <p>
            Assign each pitching row to one player. Two Miis with the same
            report name must be mapped separately. The Pitching worksheet
            supplies innings pitched and total strikes automatically. Mark
            Complete Game only if that pitcher finished the entire game
            without relief pitching.
          </p>
          <div className="season-table">
            <table>
              <thead>
                <tr>
                  <th>Rio pitcher</th>
                  <th>Team</th>
                  <th>IP</th>
                  <th>K</th>
                  <th>Strikes</th>
                  <th>ER</th>
                  <th>HR allowed</th>
                  <th>Complete game</th>
                  <th>SSL player</th>
                </tr>
              </thead>
              <tbody>
                {preview.pitch.map((r, i) => {
                  const team = r.label === awayLabel ? game.away : game.home;
                  return (
                    <tr key={i}>
                      <td>{r.player}</td>
                      <td>{r.label}</td>
                      <td>{Number(r.inningspitched).toFixed(2)}</td>
                      <td>{r.strikeouts || 0}</td>
                      <td>{r.strikes || 0}</td>
                      <td>{r.earnedruns || 0}</td>
                      <td>{r.hrallowed || 0}</td>
                      <td><input type="checkbox"
                        aria-label={`Complete game by ${r.player}`}
                        checked={Number(r.completegames)===1}
                        disabled={preview.pitch.filter(v=>v.label===r.label).length!==1}
                        onChange={e=>setPreview(p=>({...p,
                          pitch:p.pitch.map((v,j)=>i===j?{...v,completegames:e.target.checked?1:0}:v)
                        }))}/></td>
                      <td>
                        <select
                          aria-label={`Map pitcher row ${r.row}`}
                          value={r.chosen}
                          onChange={(e) =>
                            setPreview((p) => ({
                              ...p,
                              pitch: p.pitch.map((v, j) =>
                                i === j
                                  ? { ...v, chosen: Number(e.target.value) }
                                  : v,
                              ),
                            }))
                          }
                        >
                          <option value="">Choose pitcher</option>
                          {(
                            game.frozenRosters?.[team] ||
                            rosterOf(l.season, team)
                          ).map((id) => (
                            <option key={id} value={id}>
                              {name(id)}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <h4>FINAL SCORE REVIEW</h4>
          {preview.inningScores?
            <p role="status"><strong>Game Info inning scores imported:</strong>
              {' '}{preview.inningScores.away.length} innings ·
              {' '}{inningScoringDrama(preview.inningScores)?.leadChanges??0} lead changes ·
              {' '}{inningScoringDrama(preview.inningScores)?.lateFinish==='walkoff'
                ?'Walk-off finish'
                :inningScoringDrama(preview.inningScores)?.lateFinish==='late-comeback'
                  ?'Late comeback':'Final score confirmed by innings'}.
              The full inning scoreboard appears below.</p>:
            <p className="season-info">No recognizable inning-by-inning line score was found in Game Info.
              The stats report can still be saved, but the site will not invent inning scores or lead changes.</p>}
          {preview.labels.map((label) => (
            <p key={label}>
              {label}:{" "}
              {preview.rows
                .filter((r) => r.label === label)
                .reduce((n, r) => n + Number(r.runs || 0), 0)}{" "}
              runs ·{" "}
              {preview.rows
                .filter((r) => r.label === label)
                .reduce((n, r) => n + Number(r.hits || 0), 0)}{" "}
              hits
            </p>
          ))}
          <p><strong>Automatic Match MVP:</strong> {autoMvp ? name(autoMvp) : 'Map both teams to determine MVP (no tied game)'}</p>
          {review.error&&<p className="season-error" role="alert">{review.error}</p>}
          {review.box&&<>
            <h4>FULL BOX SCORE · PRIVATE PREVIEW</h4>
            <p>Review the <strong>Batting, Fielding, Pitching and Game Points</strong> tabs for both teams. Nothing is public until you save and later release this report.</p>
            <GameBoxScore game={review.box} inline/>
          </>}
          <button
            className="red-btn"
            disabled={
              l.busy ||
              preview.rows.some((r) => !r.chosen) ||
              preview.pitch.some((r) => !r.chosen) || !autoMvp || !review.report
            }
            onClick={async () => {
              setError("");
              try {
                const saved=await l.act("result",{game:game.id,report:review.report},
                  {onError:message=>setError(message)});
                if(saved)onDone();
              }catch(e){setError(e.message);}
            }}
          >
            {l.busy?"SAVING PRIVATE REPORT…":"SAVE PRIVATE REPORT & LOCK LINEUPS"}
          </button>
          {error&&<p className="season-error" role="alert">{error}</p>}
        </>
      )}
    </div>
  );
}
function CommissionerTradeOverview({league:l,teamName,showMoves}){
  const allOffers=(l.inbox||[]).filter(o=>Array.isArray(o.body?.teams));
  const openOffers=allOffers.filter(o=>['pending','ready'].includes(o.status));
  const pastOffers=allOffers.filter(o=>!['pending','ready'].includes(o.status));
  const offerCard=(o)=>(
    <article className="season-offer commissioner-trade-offer"
      id={'ssl-trade-'+o.id} key={o.id} style={{scrollMarginTop:125}}>
      <h3>{o.body.teams.map(teamName).join(' / ')}</h3>
      <p className="commissioner-trade-meta">
        <strong>{o.status.toUpperCase()}</strong>
        {' · '}{Number(o.body.revision)>0
          ? 'REVISED PROPOSAL · VERSION '+(Number(o.body.revision)+1)
          : 'ORIGINAL PROPOSAL'}
      </p>
      <small>Originally submitted {time(o.createdAt)} · Sent by {teamName(o.body.sender)}</small>
      {showMoves(o.body)}
      {o.body.note&&<p><strong>Proposal note:</strong> {o.body.note}</p>}
      <p><strong>Accepted by:</strong>{' '}
        {o.accepted?.length?o.accepted.map(teamName).join(', '):'No teams yet'}
      </p>
      {o.status==='ready'&&<button className="red-btn"
        disabled={l.busy}
        onClick={()=>l.act('approve_trade',{offer:o.id})}>
        APPROVE & PROCESS TRADE
      </button>}
    </article>
  );
  return <Box title="ALL TEAM TRADE PROPOSALS">
    <p>Review offers submitted by every team, including their latest edited terms. Private GM negotiation messages are not displayed here.</p>
    <p><strong>{openOffers.length} open proposal{openOffers.length===1?'':'s'}</strong>
      {' · '}{pastOffers.length} closed or previous proposal{pastOffers.length===1?'':'s'}</p>
    {!openOffers.length&&<p>No active proposals have been submitted.</p>}
    {openOffers.map(offerCard)}
    {!!pastOffers.length&&<details className="commissioner-trade-history">
      <summary>VIEW PREVIOUS / CLOSED PROPOSALS ({pastOffers.length})</summary>
      {pastOffers.map(offerCard)}
    </details>}
  </Box>;
}
function TradeConversation({league:l,offer,teamName}){
  const [expanded,setExpanded]=useState(false);
  const [history,setHistory]=useState([]);
  const [message,setMessage]=useState('');
  const [problem,setProblem]=useState('');
  const [sending,setSending]=useState(false);
  const seasonId=l.season?.id;
  async function loadThread(){
    if(!seasonId||!l.supabase)return;
    const r=await l.supabase.rpc('ssl_trade_thread',{
      target_season:seasonId,target_offer:offer.id
    });
    if(r.error){setProblem(r.error.message);return;}
    setHistory(Array.isArray(r.data)?r.data:[]);
    setProblem('');
  }
  useEffect(()=>{
    if(!expanded||!seasonId||!l.supabase)return;
    let active=true;
    const refreshThread=async()=>{
      const r=await l.supabase.rpc('ssl_trade_thread',{
        target_season:seasonId,target_offer:offer.id
      });
      if(!active)return;
      if(r.error){setProblem(r.error.message);return;}
      setHistory(Array.isArray(r.data)?r.data:[]);
      setProblem('');
    };
    refreshThread();
    const timer=setInterval(refreshThread,5000);
    return ()=>{active=false;clearInterval(timer);};
  },[expanded,seasonId,l.supabase,offer.id]);
  const active=['pending','ready'].includes(offer.status);
  return <section className="trade-conversation">
    <button type="button" className="outline-btn"
      aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>
      {expanded?'HIDE NEGOTIATION MESSAGES':'OPEN PRIVATE TRADE NEGOTIATION'}
    </button>
    {expanded&&<>
      <p className="trade-chat-note">Only participating GMs and the commissioner can read these messages. The discussion stays with the proposal when the terms change.</p>
      <div className="trade-message-history" aria-live="polite">
        {!history.length&&<p>No messages yet. Discuss players and picks before accepting.</p>}
        {history.map(m=><div key={m.id} className={'trade-message '+(m.kind==='revision'?'trade-message-revision':'')}>
          <strong>{m.commissioner?'Commissioner':teamName(m.senderTeam)}</strong>
          <small> · {time(m.sentAt)}</small>
          <p>{m.text}</p>
        </div>)}
      </div>
      {problem&&<p className="inline-message season-error" role="alert">{problem}</p>}
      {active&&<form className="trade-message-form" onSubmit={async e=>{
        e.preventDefault();
        if(!message.trim()||sending||l.busy)return;
        setSending(true);
        try{
          const ok=await l.act('trade_message',{offer:offer.id,message:message.trim()});
          if(ok){setMessage('');await loadThread();}
        }finally{setSending(false);}
      }}>
        <label>Message the other GM
          <textarea rows={3} maxLength={1000} value={message}
            placeholder="Discuss the players, picks or changes you want…"
            onChange={e=>setMessage(e.target.value)}/>
        </label>
        <button type="submit" className="red-btn"
          disabled={sending||l.busy||!message.trim()}>
          {sending?'SENDING…':'SEND MESSAGE'}
        </button>
      </form>}
    </>}
  </section>;
}
function Trades({ league: l, messages = false, commissionerTools = false, view = 'all', initialOffer = null }) {
  const s = l.season,
    [team, setTeam] = useActingTeam(l),
    [participants, setParticipants] = useState([]),
    [moves, setMoves] = useState([]),
    [move, setMove] = useState({
      from: "",
      to: "",
      kind: "player",
      id: "",
      quantity: 1,
    }),
    [note, setNote] = useState(""),
    [counter, setCounter] = useState(null),
    [tradeError, setTradeError] = useState("");
  useEffect(() => {
    setParticipants(team ? [team] : []);
    setMoves([]);
    setCounter(null);
    setTradeError("");
  }, [team, s?.id]);
  useEffect(()=>{
    if(!initialOffer||!s||team!==initialOffer.team)return;
    setParticipants(initialOffer.teams);
    setMoves(initialOffer.moves);
    setNote('');
    setCounter(null);
  },[initialOffer?.version,team,s?.id]);
  useEffect(()=>{
    if(initialOffer?.team&&l.access.role==='commissioner'&&initialOffer.team!==team)setTeam(initialOffer.team);
  },[initialOffer?.version]);
  if (!s)
    return (
      <Box title="TRADE PROPOSALS">
        <p>No season yet.</p>
      </Box>
    );
  const tradePickAssets = (s.offseasonTrading || Number(s.tradePickSeason)===Number(s.number)) &&
    Array.isArray(s.currentPickAssets) ? s.currentPickAssets : (s.pickAssets||[]);
  const tradeLimits = validateTradeLimits(s, participants, moves, team);
  const admin = l.access.role === "commissioner",
    can = admin || l.access.role === "gm",
    teamName = (id) => s.teams.find((t) => t.id === id)?.name || "Team",
    description = (m) =>
      m.kind === "player"
        ? name(m.id)
        : m.kind === "coin"
          ? 'Legacy coin transfer (retired)'
          : (() => {
              const a = tradePickAssets.find((p) => p.id === m.id);
              return `S${s.tradePickSeason || s.number + 1} · Round ${a?.round || "?"} · ${teamName(a?.originalTeam)}`;
            })(),
    showMoves = (body) => (
      <ul>
        {body.moves.map((m, i) => (
          <li key={i}>
            <strong>
              {teamName(m.from)} → {teamName(m.to)}:
            </strong>{" "}
            {description(m)}
          </li>
        ))}
      </ul>
    );
  return (
    <>
      {commissionerTools && admin &&
        <CommissionerTradeOverview league={l} teamName={teamName} showMoves={showMoves}/>}
      {can && view!=='transactions' && (
        <>
          <details className={`trade-composer ${messages ? "inbox-composer" : "new-trade-composer"}`}
            open={(!messages && !commissionerTools) || !!counter || !!initialOffer}>
            <summary>{commissionerTools
              ? "COMMISSIONER · CREATE A TRADE FOR A TEAM"
              : counter?"EDIT EXISTING PROPOSAL":"WRITE A NEW TRADE OFFER"}</summary>
            <Box title={messages ? "TRADE NEGOTIATIONS" : "PROPOSE A TRADE"}>
            {admin && (
              <TeamChooser
                s={s}
                value={team}
                onChange={setTeam}
                label="Act on behalf of team"
              />
            )}
            {s.tradingOpen && team ? (
              <>
                <p>
                  GMs can discuss and revise a proposal privately. All teams must accept the final terms before commissioner approval. Keep at least nine tradable next-season player picks. Without a retained Stadium, the team also receives a nontradable Stadium Pick (ten turns minimum); teams retaining a Stadium get no new Stadium Pick. Stadium Picks can never be traded.
                  Every participating team must finish the trade with 11–14 characters and at least nine tradable next-season player picks.
                </p>
                <details className="trade-participants"><summary>PARTICIPATING TEAMS ({participants.length})</summary><div className="season-team-checks">
                  {teamsInLotteryOrder(s,s?.serverNow).map((t) => (
                    <label key={t.id}>
                      <input
                        type="checkbox"
                        checked={participants.includes(t.id)}
                        disabled={t.id === team || !!counter}
                        onChange={() => {
                          setMoves([]);
                          setParticipants((a) =>
                            a.includes(t.id)
                              ? a.filter((x) => x !== t.id)
                              : [...a, t.id],
                          );
                        }}
                      />
                      {t.name}
                    </label>
                  ))}
                </div>
                </details><p>{participants.map(teamName).join(" · ")}</p>
                <div className="trade-compose">
                  <label>
                    From
                    <select
                      aria-label="From"
                      value={move.from}
                      onChange={(e) =>
                        setMove({ ...move, from: e.target.value, id: "" })
                      }
                    >
                      <option value="">Choose team</option>
                      {participants.map((id) => (
                        <option key={id} value={id}>
                          {teamName(id)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    To
                    <select
                      aria-label="To"
                      value={move.to}
                      onChange={(e) => setMove({ ...move, to: e.target.value })}
                    >
                      <option value="">Choose team</option>
                      {participants
                        .filter((id) => id !== move.from)
                        .map((id) => (
                          <option key={id} value={id}>
                            {teamName(id)}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Asset
                    <select
                      aria-label="Trade asset type"
                      value={move.kind}
                      onChange={(e) =>
                        setMove({ ...move, kind: e.target.value, id: "" })
                      }
                    >
                      <option value="player">Player</option>
                      <option value="pick">Next-season draft pick</option>
                    </select>
                  </label>
                  <label>
                      {move.kind === "player" ? "Player" : "Pick"}
                      <select
                        aria-label={move.kind === "player" ? "Player" : "Pick"}
                        value={move.id}
                        onChange={(e) =>
                          setMove({ ...move, id: e.target.value })
                        }
                      >
                        <option value="">Choose asset</option>
                        {move.kind === "player"
                          ? rosterOf(s, move.from).map((id) => (
                              <option key={id} value={id}>
                                {name(id)}
                              </option>
                            ))
                          : tradePickAssets
                              .filter((p) => p.owner === move.from)
                              .map((p) => (
                                <option key={p.id} value={p.id}>
                                  Round {p.round} · {teamName(p.originalTeam)}
                                </option>
                              ))}
                      </select>
                    </label>
                  <button
                    className="outline-btn"
                    disabled={
                      !move.from ||
                      !move.to ||
                      move.from === move.to ||
                      !move.id
                    }
                    onClick={() => {
                      setMoves((a) => [
                        ...a,
                        {
                          ...move,
                          id:
                            move.kind === "player" ? Number(move.id) : move.id,
                        },
                      ]);
                      setMove({ ...move, id: "" });
                    }}
                  >
                    ADD TO OFFER
                  </button>
                </div>
                {moves.map((m, i) => (
                  <div className="trade-asset" key={i}>
                    <span>
                      {teamName(m.from)} → {teamName(m.to)}: {description(m)}
                    </span>
                    <button
                      aria-label={`Remove trade asset ${i + 1}`}
                      onClick={() =>
                        setMoves((a) => a.filter((_, j) => i !== j))
                      }
                    >
                      REMOVE
                    </button>
                  </div>
                ))}
                <label>
                  Message to all participating teams (optional)
                  <textarea
                    maxLength={1000}
                    aria-label="Trade note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
                {moves.length>0 && participants.length>=2 && <>
                  <div className="trade-limit-preview" aria-label="Projected team totals after this trade">
                    <strong>TEAM TOTALS AFTER THIS TRADE</strong>
                    {tradeLimits.projections.map(p=>
                      <p key={p.id}>{p.name}: {p.characters} characters · {p.picks} tradable next-season picks</p>)}
                  </div>
                  {tradeLimits.issues.length>0 && <div className="season-error trade-limit-errors" role="alert">
                    <strong>THIS TRADE CANNOT BE SUBMITTED</strong>
                    <ul>{tradeLimits.issues.map(error=><li key={error}>{error}</li>)}</ul>
                  </div>}
                </>}
                {tradeError && <p className="season-error" role="alert">{tradeError}</p>}
                {counter && (
                  <p>
                    Editing proposal {counter.id.slice(0, 8)}. Saving new terms preserves the conversation and automatically accepts for the revising team. Every other team must accept the revision again.
                  </p>
                )}
                <button
                  className="red-btn"
                  disabled={l.busy || participants.length < 2 || !moves.length || tradeLimits.issues.length>0}
                  onClick={async () => {
                    if (tradeLimits.issues.length) {
                      setTradeError('Correct the listed team limits before submitting this proposal.');
                      return;
                    }
                    setTradeError('');
                    if (
                      await l.act(counter ? "edit_trade" : "submit_trade", counter
                        ? {offer:counter.id,expectedRevision:counter.revision,moves,note}
                        : {team,teams:participants,moves,note}, {onError:setTradeError})
                    ) {
                      setMoves([]);
                      setNote("");
                      setCounter(null);
                    }
                  }}
                >
                  {counter ? "SAVE REVISED PROPOSAL" : "SUBMIT TRADE PROPOSAL"}
                </button>
              </>
            ) : (
              <p>
                Regular-season trades close after Week 12. Offseason trades
                reopen after extensions close and stay open through next-season
                preparation until the draft begins.
              </p>
            )}
          </Box>
          </details>
          {!commissionerTools && <Box title="YOUR TRADE PROPOSALS & NEGOTIATIONS">
            {!l.inbox.length && <p>No offers yet.</p>}
            {l.inbox.map((o) => (
              <article className="season-offer" id={'ssl-trade-'+o.id} style={{scrollMarginTop:125}} key={o.id}>
                <h3>
                  {o.body.teams.map(teamName).join(" / ")} ·{" "}
                  {o.status.toUpperCase()}
                </h3>
                <small>{time(o.createdAt)}</small>
                {showMoves(o.body)}
                {o.body.note && <p>{o.body.note}</p>}
                {!admin && <TradeConversation league={l} offer={o} teamName={teamName}/>}
                <p>Accepted: {o.accepted.map(teamName).join(", ")}</p>
                {["pending", "ready"].includes(o.status) && (
                  <div className="season-inline">
                    {team &&
                      o.body.teams.includes(team) &&
                      !o.accepted.includes(team) && (
                        <button
                          disabled={l.busy}
                          className="red-btn"
                          onClick={() =>
                            l.act("accept_trade", { team, offer: o.id })
                          }
                        >
                          ACCEPT EXACT OFFER
                        </button>
                      )}
                    {(admin || o.body.teams.includes(team)) && (
                      <>
                        <button
                          disabled={l.busy}
                          className="outline-btn"
                          onClick={() =>
                            l.act("reject_trade", { team, offer: o.id })
                          }
                        >
                          REJECT
                        </button>
                        <button
                          className="outline-btn"
                          onClick={() => {
                            setParticipants(o.body.teams);
                            setMoves(o.body.moves);
                            setNote(o.body.note || "");
                            setCounter({id:o.id,revision:Number(o.body.revision)||0});
                            document.querySelector(".trade-composer")?.scrollIntoView({behavior:"smooth"});
                          }}
                        >
                          EDIT PROPOSAL
                        </button>
                      </>
                    )}
                    {(admin || o.body.teams.includes(team)) && (
                      <button
                        disabled={l.busy}
                        className="outline-btn"
                        onClick={() =>
                          l.act("cancel_trade", { team, offer: o.id })
                        }
                      >
                        CANCEL PROPOSAL
                      </button>
                    )}
                    {admin && o.status === "ready" && (
                      <button
                        disabled={l.busy}
                        className="red-btn"
                        onClick={() => l.act("approve_trade", { offer: o.id })}
                      >
                        APPROVE & PROCESS
                      </button>
                    )}
                  </div>
                )}
              </article>
            ))}
          </Box>}
        </>
      )}
      {(view!=='proposals'||commissionerTools)&&<Box title="COMPLETED TRANSACTIONS">
        {!(s.transactions || []).length && <p>No approved trades yet.</p>}
        {(s.transactions || []).map((o) => (
          <article className="season-offer" key={o.id}>
            <small>{time(o.createdAt)}</small>
            {showMoves(o.body)}
          </article>
        ))}
      </Box>}
    </>
  );
}
function Extensions({ league }) {
  return <ContractExtensions league={league} />;
}
function FreeAgency({ league: l }) {
  const [signing, setSigning] = useState(null),
    [drop, setDrop] = useState("");
  const s = l.season,
    [team, setTeam] = useActingTeam(l),
    [query, setQuery] = useState("");
  const used = new Set(Object.values(s?.rosters || {}).flat()),
    can =
      ["gm", "commissioner"].includes(l.access.role) &&
      team &&
      s &&
      ["preseason", "regular", "postseason", "retention"].includes(s.status);
  return (
    <>
      <Box title="FREE AGENCY">
        {l.access.role === "commissioner" && (
          <TeamChooser s={s} value={team} onChange={setTeam} />
        )}
        <p>
          Roster size: 11–14 players. Free agents are first come, first served.
          At 14, select a player to drop in the same signing. Following a trade
          that leaves fewer than 11, sign free agents or randomly fill the exact
          number needed, then update your default lineup.
        </p>
        {can && (
          <>
            <p>{rosterOf(s, team).length} rostered</p>
            <button
              className="outline-btn"
              disabled={l.busy || rosterOf(s, team).length >= 11}
              onClick={() => l.act("random_fill", { team })}
            >
              RANDOM FILL TO 11
            </button>
            <details>
              <summary>YOUR ROSTER · DROP PLAYERS</summary>
              {rosterOf(s, team).map((id) => (
                <div className="roster-line" key={id}>
                  <Player id={id} seasons={l.seasons} />
                  <button
                    className="outline-btn"
                    disabled={l.busy || rosterOf(s, team).length <= 11}
                    onClick={() => l.act("drop_player", { team, player: id })}
                  >
                    DROP
                  </button>
                </div>
              ))}
            </details>
          </>
        )}
        {signing && (
          <div
            role="dialog"
            aria-label="Swap free agent into full roster"
            className="report-import"
          >
            <h3>ROSTER FULL · SIGN {name(signing)}</h3>
            <p>
              Select one player to drop. The drop and signing happen together.
            </p>
            <select
              aria-label="Player to drop"
              value={drop}
              onChange={(e) => setDrop(e.target.value)}
            >
              <option value="">Select player to drop</option>
              {rosterOf(s, team).map((id) => (
                <option key={id} value={id}>
                  {name(id)}
                </option>
              ))}
            </select>
            <button
              className="red-btn"
              disabled={l.busy || !drop}
              onClick={async () => {
                if (
                  await l.act("add_player", {
                    team,
                    player: signing,
                    dropPlayer: Number(drop),
                  })
                ) {
                  setSigning(null);
                  setDrop("");
                }
              }}
            >
              DROP & SIGN
            </button>
            <button className="outline-btn" onClick={() => setSigning(null)}>
              CANCEL
            </button>
          </div>
        )}
        <input
          aria-label="Search free agents"
          placeholder="Search available players"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="season-player-list">
          {pool
            .filter(
              (p) =>
                !used.has(p.id) &&
                p.name.toLowerCase().includes(query.toLowerCase()),
            )
            .map((p) => (
              <div key={p.id}>
                <Player id={p.id} seasons={l.seasons} />
                <span>{p.class}</span>
                {can && (
                  <button
                    className="outline-btn"
                    disabled={l.busy}
                    onClick={() => {
                      if (rosterOf(s, team).length >= 14) setSigning(p.id);
                      else l.act("add_player", { team, player: p.id });
                    }}
                  >
                    SIGN PLAYER
                  </button>
                )}
              </div>
            ))}
        </div>
      </Box>
    </>
  );
}
function Standings({ league: l }) {
  const [view, setView] = useState("overall");
  const name = view === "overall" ? "League Overall" : conferences[view];
  const champ = view !== "overall" && l.season?.conferenceChampions?.[view]
    ? l.season.teams.find(t=>t.id===l.season.conferenceChampions[view])?.name
    : null;
  const rows = standings(l.season).filter(t=>view==="overall"||t.conference===view);
  return (
    <Box title="REGULAR-SEASON STANDINGS">
      <div className="standings-conference-nav" role="group" aria-label="Select standings conference">
        <button type="button" className={view==="overall"?"active":""} aria-pressed={view==="overall"} onClick={()=>setView("overall")}>
          <img className="ssl-standings-logo" src={import.meta.env.BASE_URL + "sluggers-supa-league-logo.svg"} width={60} height={60} alt="Sluggers Supa League logo"/><strong>Overall</strong>
        </button>
        {(["supa","galaxy"]).map(k=>(
          <button type="button" key={k} className={view===k?"active":""} aria-pressed={view===k} onClick={()=>setView(k)}>
            <ConferenceMark id={k} size={60}/><strong>{conferences[k]}</strong>
          </button>
        ))}
      </div>
      <div className="standings-conference-banner" aria-live="polite">
        {view === "overall" ? (
          <img className="ssl-standings-logo" src={import.meta.env.BASE_URL + "sluggers-supa-league-logo.svg"} width={118} height={118} alt="Sluggers Supa League logo"/>
        ) : <ConferenceMark id={view} size={118}/>}
        <div>
          <span className="eyebrow dark">{view === "overall" ? "BOTH CONFERENCES" : "SIX TEAMS · ONE CHAMPION"}</span>
          <h3>{name}</h3>
          <p>{view==="overall" ? "All twelve SSL teams in one table."
            : champ ? `Conference Champions: ${champ}`
            : "Conference champion awarded at regular-season end"}
          </p>
        </div>
      </div>
      <div className="season-table">
        <table>
          <thead>
            <tr>{["Team","GP","W","L","Win %","RF","RA","Diff"].map(x=><th key={x}>{x}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(t=>(
              <tr key={t.id}>
                <td>
                  <span className="standings-team-name">
                    {t.logoPath&&l.supabase
                      ?<img className="standings-team-logo" src={teamLogo(l.supabase,t.logoPath)}
                        width={40} height={40} alt={t.name+' logo'}/>
                      :<span className="standings-team-logo-fallback" aria-hidden="true"/>}
                    <span className="standings-team-details">
                      <span className="standings-team-title">{t.name}</span>
                      <small className="standings-team-conference">
                        <ConferenceMark id={t.conference} size={15}/>
                        <span>{conferences[t.conference]||"Conference pending"}</span>
                      </small>
                    </span>
                  </span>
                </td>
                <td>{t.wins+t.losses}</td><td>{t.wins}</td><td>{t.losses}</td>
                <td>{t.pct.toFixed(3)}</td><td>{t.runsFor}</td><td>{t.runsAgainst}</td>
                <td>{t.runsFor-t.runsAgainst}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="standings-empty">
              {l.season ? "No teams assigned to this conference yet." : "Teams will appear here after GM registration and season setup."}
            </td></tr>}
          </tbody>
        </table>
      </div>
      <p>Ordered by winning percentage, then run differential, then fewer runs allowed. The top eight overall teams qualify for playoffs.</p>
    </Box>
  );
}
function TeamStats({ league: l }) {
  const [statTab,setStatTab]=useState('Team Stats');
  const [view, setView] = useState("Totals");
  // The default mirrors the standings, and each header toggles its direction.
  const [sort,setSort] = useState({key:'record',direction:'desc'});
  const isAverage = view === "Averages per Game";
  const allKeys = [
    "atBats", "hits", "runs", "homeRuns", "rbi",
    "putouts", "assists", "bobbles", "pitchStrikeouts", "shutouts",
    "tgp", "agp", "ogp", "dgp", "pgp",
  ];
  // Use one overall Game Points column: TGP in Totals, AGP in Averages.
  const keys=visibleGamePointFields(allKeys,view);
  const s = l.season;
  const rankedTeams = standings(s);
  const statLabel = k => ({tgp:'TGP',agp:'AGP',ogp:'OGP',dgp:'DGP',pgp:'PGP',
    shutouts:'Shutouts'})[k] || k.replace(/([A-Z])/g, " $1");
  const columns=[
    ['name','Team'],['gp','GP'],['record','Record (W–L)'],
    ['homeRecord','Home Record (W–L)'],['awayRecord','Away Record (W–L)'],
    ...keys.map(k=>[k,statLabel(k)+(isAverage&&k!=='agp'?' / G':'')]),
  ];
  const teamRows=rankedTeams.map(team=>{
    const games=(s?.games||[]).filter(g=>g.stage==='final'&&[g.away,g.home].includes(team.id));
    const players=games.flatMap(g=>(g.result?.players||[]).filter(p=>p.team===team.id));
    const totals=Object.fromEntries(allKeys.filter(k=>k!=='agp'&&k!=='shutouts').map(k=>[
      k,players.reduce((sum,p)=>sum+(Number(['ogp','dgp','pgp','tgp'].includes(k)
        ?gamePointsForReport(p)[k]:p.stats?.[k])||0),0),
    ]));
    // A shutout is counted once per scoreless win, not once per pitcher.
    totals.shutouts=games.filter(g=>Number(g.result?.scores?.[team.id]??-1)>0&&
      Number(g.result?.scores?.[g.away===team.id?g.home:g.away]??-1)===0).length;
    const agp=games.length?totals.tgp/games.length:null;
    return {...team,gp:games.length,totals,agp};
  });
  const rows=sortTeamStatRows(teamRows,sort,view);
  const toggleSort=key=>setSort(previous=>previous.key===key
    ?{key,direction:previous.direction==='desc'?'asc':'desc'}
    :{key,direction:key==='name'?'asc':'desc'});
  const heading=([key,label])=><th key={key} scope="col"
    aria-sort={sort.key===key?(sort.direction==='desc'?'descending':'ascending'):'none'}>
    <button type="button" className="team-stats-sort" onClick={()=>toggleSort(key)}
      aria-label={'Sort by '+label}>
      {label}<span className="team-stats-sort-arrow" aria-hidden="true">
        {sort.key===key?(sort.direction==='desc'?'▼':'▲'):'↕'}
      </span>
    </button>
  </th>;
  const selectedLabel=columns.find(([key])=>key===sort.key)?.[1]||'Record (W–L)';
  return (
    <><div className="subnav" role="tablist" aria-label="Team statistics sections">{['Team Stats','Stadium Stats'].map(t=><button key={t} type="button" role="tab" aria-selected={statTab===t} className={statTab===t?'active':''} onClick={()=>setStatTab(t)}>{t}</button>)}</div>{statTab==='Stadium Stats'?<StadiumStats season={s}/>:<Box title={isAverage ? "TEAM STAT AVERAGES" : "TEAM STAT TOTALS"}>
      <div className="stat-view-switch" role="group" aria-label="Team stat display">
        {["Totals", "Averages per Game"].map(option => (
          <button key={option} type="button" className={view === option ? "active" : ""}
            aria-pressed={view === option} onClick={() => setView(option)}>{option}</button>
        ))}
      </div>
      <div className="season-table" role="region"
        aria-label={isAverage ? "Team averages per game" : "Team stat totals"} tabIndex={0}>
        <table className="ssl-team-stats-table">
          <caption className="team-stats-caption">
            {isAverage ? "Team averages per completed game" : "Team season totals"}
            {' · Sorted by '+selectedLabel+' ('+(sort.direction==='desc'?'descending':'ascending')+')'}
          </caption>
          <thead><tr>{columns.map(heading)}</tr></thead>
          <tbody>{rows.map(team=><tr key={team.id}>
            <td>{team.name}</td>
            <td>{team.gp}</td>
            <td><strong>{team.wins}–{team.losses}</strong></td>
            <td>{team.homeWins}–{team.homeLosses}</td>
            <td>{team.awayWins}–{team.awayLosses}</td>
            {keys.map(k=><td key={k} className="team-stats-number">
              {isAverage
                ?team.gp?teamStatColumnValue(team,k,view).toFixed(2):'—'
                :['ogp','dgp','pgp','tgp'].includes(k)?team.totals[k].toFixed(2):team.totals[k]}
            </td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <p className="team-stats-explainer">
        Tap any column heading to sort, then tap again to reverse the order. By default,
        teams follow the regular-season win–loss standings. Totals combine player stats from
        released games; averages divide counting stats by completed games. GP and W–L
        records remain totals. Shutouts count once per scoreless win. AGP is
        total team Game Points divided by completed team games. TGP = OGP + DGP + PGP.
        Item Score counts inside OGP; the 10-point MVP bonus is distributed among
        the player's eligible categories in proportion to those category scores.
        Private reports do not change public standings.
      </p>
    </Box>}</>
  );
}
function History({ league: l }) {
  const [tab, setTab] = useState("Past Seasons"),
    records = Object.entries(
      l.seasons.reduce((all, s) => {
        for (const [id, stats] of Object.entries(aggregate(s))) {
          const row = all[id] || {
            gamesPlayed: 0,
            hits: 0,
            homeRuns: 0,
            rbi: 0,
            pitchStrikeouts: 0,
            gameScore: 0,
          };
          for (const k of Object.keys(row)) row[k] += stats[k] || 0;
          all[id] = row;
        }
        return all;
      }, {}),
    );
  return (
    <>
      <div className="subnav">
        {["Past Seasons", "League Records"].map((t) => (
          <button
            className={t === tab ? "active" : ""}
            key={t}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Past Seasons" ? (
        <HistoryArchive seasons={l.seasons} supabase={l.supabase}/>
      ) : (
        <Box title="CAREER LEAGUE RECORDS">
          {["gamesPlayed", "hits", "homeRuns", "rbi", "pitchStrikeouts", "gameScore"].map(
            (k) => (
              <section key={k}>
                <h3>{k.replace(/([A-Z])/g, " $1").toUpperCase()}</h3>
                {records.length ? (
                  [...records]
                    .sort((a, b) => b[1][k] - a[1][k])
                    .slice(0, 5)
                    .map(([id, st]) => (
                      <p key={id}>
                        {name(id)} · {st[k]}
                      </p>
                    ))
                ) : (
                  <p>No verified results yet.</p>
                )}
              </section>
            ),
          )}
        </Box>
      )}
    </>
  );
}

function TradeBlockHub({league:l}){
  const [tab,setTab]=useState('Trade Block');
  const [initialOffer,setInitialOffer]=useState(null);
  const propose=(rows,actingTeam)=>{
    if(!rows.length||!actingTeam)return;
    const otherTeams=[...new Set(rows.map(row=>row.team).filter(id=>id!==actingTeam))];
    if(!otherTeams.length)return;
    const moves=rows.map(row=>({kind:'player',id:Number(row.player),from:row.team,to:actingTeam,quantity:1}));
    setInitialOffer(previous=>({
      version:(previous?.version||0)+1,
      team:actingTeam,
      teams:[actingTeam,...otherTeams],
      moves
    }));
    setTab('Trade Proposal');
  };
  return <>
    <div className="subnav trade-block-tabs" role="tablist" aria-label="Trade Block sections">
      {['Trade Proposal','Trade Block','Transactions'].map(name=><button type="button"
        role="tab" aria-selected={tab===name} className={tab===name?'active':''}
        key={name} onClick={()=>setTab(name)}>{name}</button>)}
    </div>
    {tab==='Trade Block'?<TradeBlockListings league={l} onPropose={propose}/>:
     tab==='Trade Proposal'?<Trades league={l} view="proposals" initialOffer={initialOffer}/>:
     <Trades league={l} view="transactions"/>}
  </>;
}

function PlayoffBracketSections({league:l,initialTab='Pre-season'}){
  const s=l.season;
  const [tab,setTab]=useState(initialTab);
  const [preseasonTab,setPreseasonTab]=useState('Bracket');
  useEffect(()=>{setTab(initialTab)},[initialTab]);
  // These are display-only tabs; preseason results remain in their dedicated
  // table, while the existing official playoff bracket remains unchanged.
  return <>
    <div className="subnav" role="tablist" aria-label="Playoff bracket sections">
      {['Playoffs','Pre-season'].map(section=><button
        key={section} type="button" role="tab" aria-selected={tab===section}
        className={tab===section?'active':''}
        onClick={()=>setTab(section)}>{section}</button>)}
    </div>
    {tab==='Pre-season'?<>
      <div className="subnav" role="tablist" aria-label="Preseason sections">
        {['Bracket','Preseason Stats'].map(section=><button key={section} type="button" role="tab" aria-selected={preseasonTab===section} className={preseasonTab===section?'active':''} onClick={()=>setPreseasonTab(section)}>{section}</button>)}
      </div>
      {preseasonTab==='Bracket'?<PreseasonTournament league={l}/>:<PreseasonStats season={s}/>}
    </>:
      s&&['postseason','retention','offseason','archived'].includes(s.status)?<>
        <PlayoffPanel league={l}/>
        <Schedule league={{...l,season:{...s,games:s.games.filter(g=>g.phase==='playoffs')}}}/>
      </>:<Box title="PLAYOFFS CLOSED"><p>Opens after the regular season.</p></Box>}
  </>;
}
export const seasonPages = [
  "Schedule",
  "Standings",
  "Teams",
  "Team Stats",
  "Trade Block",
  "Playoff Bracket",
  "Voting",
  "SSL History",
  "Draft Room",
  "Preseason Tournament",
  "Free Agency",
  "Messages",
];
export function SeasonPage({ page, league: l, section=null }) {
  return (
    <>
      <Title>{page.toUpperCase()}</Title>
      <SeasonSelector league={l} />
      <SeasonFeedback league={l} />
      {page === "Schedule" ? (
        <Schedule league={l} />
      ) : page === "Standings" ? (
        <Standings league={l} />
      ) : page === "Teams" ? (
        <Teams league={l} initialTab={section}/>
      ) : page === "Preseason Tournament" ? (
        <PreseasonTournament league={l} />
      ) : page === "Team Stats" ? (
        <TeamStats league={l} />
      ) : page === "Voting" ? (
        <PublicBallots league={l} />
      ) : page === "Draft Room" ? (
        <Draft league={l} />
      ) : page === "Trade Block" ? (
        <TradeBlockHub league={l} />
      ) : page === "Free Agency" ? (
        <FreeAgency league={l} />
      ) : page === "SSL History" ? (
        <History league={l} />
      ) : page === "Playoff Bracket" ? (
        section?<PlayoffBracketSections league={l} initialTab={section}/>:<PlayoffBracketSections league={l}/>
      ) : (
        <Trades league={l} messages={page === "Messages"} />
      )}
    </>
  );
}
export function SeasonTeamTools({ league, section='Roster', focus=null }) {
  return <>
    <SeasonSelector league={league}/>
    <SeasonFeedback league={league}/>
    {section==='Roster'&&<RosterManager league={league} focus={focus}/>}
    {section==='Extensions'&&<Extensions league={league}/>}
  </>;
}
export function SeasonHome({ league: l, go }) {
  const s = l.season;
  if (!s) return null;
  const finals = s.games.filter((g) => g.stage === "final").slice(-3),
    upcoming = s.games.filter((g) => g.stage !== "final").slice(0, 3);
  return (
    <div className="season-home">
      <Box title={`${s.name} · ${seasonPhaseLabel(s.status)}`}>
        <p>
          {s.teams.length} teams · {s.picks.length} draft picks ·{" "}
          {s.baseDraftRounds || 12} main rounds
        </p>
        <button
          className="outline-btn"
          onClick={() =>
            go(s.status === "drafting" ? "Draft Room" : "Schedule")
          }
        >
          OPEN {s.status === "drafting" ? "DRAFT ROOM" : "SCHEDULE"}
        </button>
        {s.awardsAnnouncement && (
          <p style={{ whiteSpace: "pre-wrap" }}>{s.awardsAnnouncement}</p>
        )}
        {s.games
          .filter((g) => g.announcement)
          .map((g) => (
            <p key={"news" + g.id}>
              <strong>{g.postponed ? "POSTPONED: " : "LEAGUE UPDATE: "}</strong>
              {g.announcement}
            </p>
          ))}
        {upcoming.map((g) => (
          <p key={g.id}>
            {s.teams.find((t) => t.id === g.away)?.name} at{" "}
            {s.teams.find((t) => t.id === g.home)?.name}{g.week?' · Week '+g.week:''}
          </p>
        ))}
        {finals.map((g) => (
          <p key={g.id}>
            {s.teams.find((t) => t.id === g.away)?.name}{" "}
            {g.result.scores[g.away]} – {g.result.scores[g.home]}{" "}
            {s.teams.find((t) => t.id === g.home)?.name}
          </p>
        ))}
      </Box>
      {preseasonReady(s)&&<>
        <PowerRankings season={s} supabase={l.supabase}/>
        <PreseasonTournament league={l} compact/>
        <button type="button" className="outline-btn ssl-pre-home-link"
          onClick={()=>go('Playoff Bracket')}>OPEN FULL PRE-SEASON BRACKET</button>
      </>}
    </div>
  );
}
