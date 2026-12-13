create table rate_hits (
  id text primary key,
  bucket_key text not null,
  hit_ms bigint not null
);

create index rate_hits_bucket_idx on rate_hits (bucket_key, hit_ms);
