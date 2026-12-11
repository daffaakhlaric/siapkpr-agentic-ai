-- Titik peta proyek perumahan (lintang, bujur, label) di master proyek. Dipakai agen untuk titik proyek semua nasabah proyek itu,
-- supaya nasabah tidak ditanya lokasi proyek. Diisi admin sekali lewat peta. Kosong berarti titik proyek belum diketahui.
alter table public.property_project add column if not exists point jsonb check (point is null or (jsonb_typeof(point) = 'object' and (point->>'lat') is not null and (point->>'lng') is not null));
