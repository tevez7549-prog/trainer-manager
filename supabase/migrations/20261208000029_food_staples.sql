-- "โควตาที่เหลือ": the foods someone eats again and again (separate from favourites).
-- The food page shows, for each macro still left today, how much of each one fills it.
create table public.food_staples (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name       text not null check (length(name) between 1 and 80),
  unit       text not null default 'g' check (length(unit) between 1 and 20),  -- 'g' or a piece: ฟอง แผ่น สกู๊ป
  per_qty    numeric(7,1) not null default 100 check (per_qty > 0),          -- values below are for this many units
  kcal       numeric(7,1) not null default 0 check (kcal >= 0),
  protein_g  numeric(6,1) not null default 0 check (protein_g >= 0),
  carb_g     numeric(6,1) not null default 0 check (carb_g >= 0),
  fat_g      numeric(6,1) not null default 0 check (fat_g >= 0),
  cat        text check (cat in ('carb','protein','fat')),                   -- null = by the biggest macro
  position   smallint not null default 0,
  created_at timestamptz not null default now()
);
create index food_staples_user on public.food_staples (user_id, position);
alter table public.food_staples enable row level security;
create policy own_staples on public.food_staples for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy super_admin_all on public.food_staples for all to authenticated using (private.is_super_admin()) with check (private.is_super_admin());
grant select, insert, update, delete on public.food_staples to authenticated;

-- starter list for everyone already here (edit or delete freely)
insert into public.food_staples (user_id, name, unit, per_qty, kcal, protein_g, carb_g, fat_g, position)
select p.id, s.name, s.unit, s.per_qty, s.kcal, s.p, s.c, s.f, s.pos
from public.profiles p
cross join (values
  ('ข้าวสวย', 'g', 100, 130, 2.7, 28.2, 0.3, 1),
  ('ขนมปังโฮลวีท', 'แผ่น', 1, 80, 3.5, 14, 1, 2),
  ('สันนอกหมู (ดิบ)', 'g', 100, 143, 21.4, 0, 5.7, 3),
  ('อกไก่ (ดิบ)', 'g', 100, 120, 22.5, 0, 2.6, 4),
  ('ไข่ไก่', 'ฟอง', 1, 72, 6.3, 0.4, 4.8, 5),
  ('เวย์โปรตีน', 'สกู๊ป', 1, 120, 24, 3, 1.5, 6),
  ('น้ำมันพืช', 'ช้อนโต๊ะ', 1, 120, 0, 0, 13.6, 7)
) as s(name, unit, per_qty, kcal, p, c, f, pos);
