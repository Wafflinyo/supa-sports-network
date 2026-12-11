-- Real server-side draw, even when nobody has the website open.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('ssl-allstar-stadium-draw','10 seconds','select league_private.ssl_allstar_draw_due_venues()');
