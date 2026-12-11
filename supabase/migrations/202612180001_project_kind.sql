-- Jenis proyek: komersil (nabung/cicil ke developer, periode 6 atau 12 bulan) atau subsidi (menabung di bank, periode 3 atau 6 bulan).
alter table public.property_project add column if not exists kind text not null default 'commercial' check (kind in ('commercial','subsidy'));
