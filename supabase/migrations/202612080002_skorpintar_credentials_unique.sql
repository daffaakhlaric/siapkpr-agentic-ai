-- Satu akun SkorPintar hanya untuk satu organisasi.
create unique index skorpintar_credentials_email on public.skorpintar_credentials (lower(email), origin);
