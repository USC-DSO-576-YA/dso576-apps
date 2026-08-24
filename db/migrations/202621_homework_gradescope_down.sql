begin;

alter table hw_weeks
  drop constraint if exists hw_weeks_gradescope_url_check;

alter table hw_weeks
  drop column if exists gradescope_url;

commit;
