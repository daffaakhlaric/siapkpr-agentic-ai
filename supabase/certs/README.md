# Supabase database CA

`prod-ca-2021.crt` downloaded over HTTPS from:
https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt

The migration runner uses this CA with certificate and hostname verification enabled. This public certificate is not a credential. Supabase connection guidance: https://supabase.com/docs/guides/platform/ssl-enforcement
