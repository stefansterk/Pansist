alter table public.off_contributions drop constraint off_contributions_status_check;
alter table public.off_contributions add constraint off_contributions_status_check check (status in ('toegevoegd','bestond_al','mislukt','foto','foto_mislukt'));
