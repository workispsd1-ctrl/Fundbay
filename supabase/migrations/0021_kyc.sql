-- KYC before investing.
-- Sign-up -> investor submits KYC (details + PAN card, address proof, photo) -> status 'pending'
-- -> admin downloads the profile and approves or rejects (with a reason) -> only approved investors can
-- place orders, bid in IPOs or take the risk assessment. Rejected investors can correct and resubmit.

-- 1. Status on the profile (the app gates on this at sign-in).
alter table public.profiles
  add column kyc_status text not null default 'not_submitted' check (kyc_status in ('not_submitted', 'pending', 'approved', 'rejected')),
  add column kyc_note text;

-- Accounts that existed before KYC was required stay usable.
update public.profiles set kyc_status = 'approved', kyc_note = 'Account opened before KYC was required' where role = 'investor';

-- 2. Every submission is kept; the latest one is the investor's KYC.
create table public.kyc_submissions (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  full_name text not null check (length(btrim(full_name)) between 2 and 120),
  pan text not null check (pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  dob date not null check (dob >= date '1900-01-01'),
  gender text not null check (gender in ('Female', 'Male', 'Other')),
  mobile text not null check (mobile ~ '^[6-9][0-9]{9}$'),
  address_line text not null check (length(btrim(address_line)) between 5 and 300),
  city text not null check (length(btrim(city)) between 2 and 80),
  state text not null check (length(btrim(state)) between 2 and 80),
  pincode text not null check (pincode ~ '^[1-9][0-9]{5}$'),
  occupation text not null check (occupation in ('Salaried', 'Self-employed', 'Business', 'Professional', 'Retired', 'Homemaker', 'Student', 'Other')),
  annual_income text not null check (annual_income in ('Below 1 lakh', '1-5 lakh', '5-10 lakh', '10-25 lakh', '25 lakh-1 crore', 'Above 1 crore')),
  bank_account_name text not null check (length(btrim(bank_account_name)) between 2 and 120),
  bank_account_number text not null check (bank_account_number ~ '^[0-9]{9,18}$'),
  ifsc text not null check (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  nominee_name text not null default '' check (length(nominee_name) <= 120),
  nominee_relation text not null default '' check (length(nominee_relation) <= 40),
  address_proof_type text not null check (address_proof_type in ('Aadhaar', 'Passport', 'Driving licence', 'Voter ID')),
  pan_doc text not null,
  address_doc text not null,
  photo_doc text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.profiles(id) on delete set null
);
create index kyc_submissions_user on public.kyc_submissions(user_id, created_at desc);
create index kyc_submissions_status on public.kyc_submissions(status, created_at);
alter table public.kyc_submissions enable row level security;
create policy kyc_read on public.kyc_submissions for select to authenticated using (user_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.kyc_submissions from anon, authenticated;

-- 3. Documents: private bucket, one folder per user. Investors upload into their own folder only;
--    files can't be changed or deleted from the app. Investors read their own, admins read all.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kyc', 'kyc', false, 5242880, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do nothing;
create policy kyc_docs_upload_own on storage.objects for insert to authenticated
  with check (bucket_id = 'kyc' and (storage.foldername(name))[1] = auth.uid()::text);
create policy kyc_docs_read_own_or_admin on storage.objects for select to authenticated
  using (bucket_id = 'kyc' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- 4. Investor submits.
create or replace function public.submit_kyc(p jsonb)
returns public.kyc_submissions
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_status text;
  v_doc text;
  v_row kyc_submissions;
begin
  if v_uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  select kyc_status into v_status from profiles where id = v_uid and role = 'investor';
  if not found then raise exception 'Only investor accounts complete KYC'; end if;
  if v_status = 'pending' then raise exception 'Your KYC is already with our team for review'; end if;
  if v_status = 'approved' then raise exception 'Your KYC is already approved'; end if;
  foreach v_doc in array array['pan_doc', 'address_doc', 'photo_doc'] loop
    if coalesce(p->>v_doc, '') = '' then raise exception 'Please upload all three documents'; end if;
    if split_part(p->>v_doc, '/', 1) <> v_uid::text
       or not exists (select 1 from storage.objects o where o.bucket_id = 'kyc' and o.name = p->>v_doc) then
      raise exception 'A document upload is missing. Please upload it again.';
    end if;
  end loop;

  begin
    insert into kyc_submissions (user_id, full_name, pan, dob, gender, mobile, address_line, city, state, pincode, occupation, annual_income,
                                 bank_account_name, bank_account_number, ifsc, nominee_name, nominee_relation, address_proof_type,
                                 pan_doc, address_doc, photo_doc)
    values (v_uid, btrim(p->>'full_name'), upper(btrim(p->>'pan')), (p->>'dob')::date, p->>'gender', btrim(p->>'mobile'),
            btrim(p->>'address_line'), btrim(p->>'city'), btrim(p->>'state'), btrim(p->>'pincode'), p->>'occupation', p->>'annual_income',
            btrim(p->>'bank_account_name'), btrim(p->>'bank_account_number'), upper(btrim(p->>'ifsc')),
            btrim(coalesce(p->>'nominee_name', '')), btrim(coalesce(p->>'nominee_relation', '')), p->>'address_proof_type',
            p->>'pan_doc', p->>'address_doc', p->>'photo_doc')
    returning * into v_row;
  exception
    when check_violation or not_null_violation then
      raise exception '%', case
        when sqlerrm like '%pan_check%' then 'PAN should look like ABCDE1234F'
        when sqlerrm like '%dob_check%' then 'Enter a valid date of birth'
        when sqlerrm like '%mobile_check%' then 'Enter a 10-digit Indian mobile number'
        when sqlerrm like '%pincode_check%' then 'Enter a 6-digit PIN code'
        when sqlerrm like '%bank_account_number_check%' then 'Bank account number should be 9 to 18 digits'
        when sqlerrm like '%ifsc_check%' then 'IFSC should look like HDFC0001234'
        else 'Please fill in every required field' end;
    when invalid_datetime_format or datetime_field_overflow then
      raise exception 'Enter a valid date of birth';
  end;
  if v_row.dob > current_date - interval '18 years' then raise exception 'You must be 18 or older to invest'; end if;
  if exists (select 1 from kyc_submissions where pan = v_row.pan and user_id <> v_uid and status <> 'rejected') then
    raise exception 'This PAN is already registered with another account';
  end if;

  update profiles set kyc_status = 'pending', kyc_note = null, name = v_row.full_name where id = v_uid;
  return v_row;
end $$;

-- 5. Admin decides.
create or replace function public.admin_decide_kyc(p_id bigint, p_decision text, p_note text default null)
returns public.kyc_submissions
language plpgsql security definer set search_path = public as $$
declare
  v_row kyc_submissions;
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_decision not in ('approved', 'rejected') then raise exception 'Decision must be approved or rejected'; end if;
  if p_decision = 'rejected' and coalesce(btrim(p_note), '') = '' then raise exception 'Give the investor a reason for rejecting'; end if;
  select * into v_row from kyc_submissions where id = p_id for update;
  if not found then raise exception 'KYC submission not found'; end if;
  if v_row.status <> 'pending' then raise exception 'This KYC was already %', v_row.status; end if;
  if v_row.id <> (select id from kyc_submissions where user_id = v_row.user_id order by created_at desc, id desc limit 1) then
    raise exception 'The investor has submitted a newer KYC';
  end if;
  update kyc_submissions set status = p_decision, admin_note = nullif(btrim(p_note), ''), decided_at = now(), decided_by = auth.uid()
   where id = p_id returning * into v_row;
  update profiles set kyc_status = p_decision, kyc_note = v_row.admin_note where id = v_row.user_id;
  return v_row;
end $$;

-- 6. Nothing happens on an investor account until KYC is approved, whichever way the request arrives.
create or replace function public.require_kyc() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'risk_assessments' and new.source = 'rescore' then return new; end if;
  if exists (select 1 from profiles where id = new.user_id and role = 'investor' and kyc_status <> 'approved') then
    raise exception 'Your KYC is not approved yet. You can invest once our team approves it.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger orders_require_kyc before insert on public.orders for each row execute function public.require_kyc();
create trigger ipo_applications_require_kyc before insert on public.ipo_applications for each row execute function public.require_kyc();
create trigger risk_assessments_require_kyc before insert on public.risk_assessments for each row execute function public.require_kyc();

revoke execute on function public.require_kyc() from public, anon, authenticated;
revoke execute on function public.submit_kyc(jsonb) from public, anon;
revoke execute on function public.admin_decide_kyc(bigint, text, text) from public, anon;
grant execute on function public.submit_kyc(jsonb) to authenticated;
grant execute on function public.admin_decide_kyc(bigint, text, text) to authenticated;
