-- Akun SkorPintar per organisasi. Kata sandi terenkripsi di aplikasi; hanya service role yang boleh mengakses.
create table public.skorpintar_credentials (
 organization_id uuid primary key references public.organizations on delete cascade,
 origin text not null,
 email text not null,
 password_cipher text not null,
 updated_at timestamptz not null default now()
);
alter table public.skorpintar_credentials enable row level security;
revoke all on public.skorpintar_credentials from public, anon, authenticated;
grant all on public.skorpintar_credentials to service_role;
